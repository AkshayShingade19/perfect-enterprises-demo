import { getDb } from '../db';
import { ApiError } from '../lib/http';
import { AuthUser, writeAudit } from '../lib/audit';
import { computeDocument, RawItem } from '../lib/calc';
import { nextNumber } from '../lib/numbering';
import { addDays, isDateString, todayISO } from '../lib/dates';
import { amountInWords } from '../lib/money';
import { applyStock } from './stock';
import { insertPayment, recalcPurchase, PaymentInput } from './payments';

export interface PurchaseItemInput {
  product_id?: number | null;
  product_name?: string;
  product_code?: string | null;
  hsn_code?: string | null;
  quantity: number;
  unit?: string;
  rate: number;
  discount_type?: 'percent' | 'amount';
  discount_value?: number;
  gst_rate?: number;
}

export interface PurchaseInput {
  supplier_id: number;
  supplier_bill_no?: string | null;
  purchase_date?: string;
  due_date?: string;
  payment_terms?: string;
  is_gst?: boolean;
  reverse_charge?: boolean;
  notes?: string;
  items: PurchaseItemInput[];
  overall_discount?: number;
  additional_charges?: number;
  charges_gst_rate?: number;
  payments?: Array<PaymentInput & { amount: number }>;
}

function resolveItems(items: PurchaseItemInput[], gstDefault: number): RawItem[] {
  const db = getDb();
  if (!Array.isArray(items) || items.length === 0) throw new ApiError(400, 'Add at least one item to the purchase');
  return items.map((it, idx) => {
    if (!(Number(it.quantity) > 0)) throw new ApiError(400, `Quantity must be greater than zero (line ${idx + 1})`);
    if (!(Number(it.rate) >= 0)) throw new ApiError(400, `Rate cannot be negative (line ${idx + 1})`);
    if (it.product_id) {
      const p = db.prepare('SELECT * FROM products WHERE id = ?').get(it.product_id) as any;
      if (!p) throw new ApiError(404, `Product on line ${idx + 1} was not found`);
      return {
        product_id: p.id, product_name: p.name, product_code: p.code, hsn_code: p.hsn_code,
        quantity: Number(it.quantity), unit: p.unit, rate: Math.round(Number(it.rate)),
        discount_type: it.discount_type || 'percent', discount_value: Number(it.discount_value || 0),
        gst_rate: Number(p.gst_rate), avg_cost: 0,
      } as RawItem;
    }
    if (!it.product_name?.trim()) throw new ApiError(400, `Product name is required on line ${idx + 1}`);
    return {
      product_id: null, product_name: it.product_name.trim(), product_code: it.product_code || 'CUSTOM', hsn_code: it.hsn_code || '',
      quantity: Number(it.quantity), unit: it.unit || 'PCS', rate: Math.round(Number(it.rate)),
      discount_type: it.discount_type || 'percent', discount_value: Number(it.discount_value || 0),
      gst_rate: Number(it.gst_rate ?? gstDefault), avg_cost: 0,
    } as RawItem;
  });
}

function createPurchaseInternal(payload: PurchaseInput, user: AuthUser) {
  const db = getDb();
  const company = db.prepare('SELECT * FROM company WHERE id = 1').get() as any;
  const supplier = db.prepare('SELECT * FROM suppliers WHERE id = ?').get(payload.supplier_id) as any;
  if (!supplier) throw new ApiError(404, 'Supplier not found. Create the supplier first.');
  if (supplier.status === 'archived') throw new ApiError(409, 'This supplier is archived');

  const purchaseDate = isDateString(payload.purchase_date) ? payload.purchase_date : todayISO();
  const dueDate = isDateString(payload.due_date) ? payload.due_date : addDays(purchaseDate, Number(supplier.payment_terms_days ?? company.due_days ?? 15));
  const isGst = payload.is_gst !== false;
  const reverseCharge = !!payload.reverse_charge;
  const intraState = String(company.state_code) === String(supplier.state_code || company.state_code);
  const items = resolveItems(payload.items, Number(company.default_gst_rate || 18));
  const calc = computeDocument(items, {
    overallDiscount: payload.overall_discount,
    additionalCharges: payload.additional_charges,
    chargesGstRate: payload.charges_gst_rate,
    isGst, reverseCharge, intraState,
  });

  const purchaseNo = nextNumber('purchase', purchaseDate);
  const info = db.prepare(`INSERT INTO purchases
    (purchase_no, supplier_bill_no, supplier_id, supplier_name, supplier_gstin, purchase_date, due_date, payment_terms,
     is_gst, reverse_charge, subtotal, discount_total, overall_discount, additional_charges, charges_gst_rate,
     taxable_amount, cgst, sgst, igst, round_off, grand_total, amount_paid, debited_amount, payment_status, status, notes, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 'unpaid', 'finalized', ?, ?)`).run(
    purchaseNo, payload.supplier_bill_no || null, supplier.id, supplier.name, supplier.gstin, purchaseDate, dueDate,
    payload.payment_terms || (supplier.payment_terms_days ? `${supplier.payment_terms_days} days` : `${company.due_days || 15} days`),
    isGst ? 1 : 0, reverseCharge ? 1 : 0, calc.subtotal, calc.discount_total, calc.overall_discount, calc.additional_charges,
    Number(payload.charges_gst_rate || 0), calc.taxable_amount, calc.cgst, calc.sgst, calc.igst, calc.round_off, calc.grand_total,
    payload.notes || null, user.id
  );
  const purchaseId = Number(info.lastInsertRowid);

  const insertItem = db.prepare(`INSERT INTO purchase_items
    (purchase_id, product_id, product_name, product_code, hsn_code, quantity, unit, rate, discount_type, discount_value, discount_amount,
     taxable_amount, gst_rate, gst_amount, cgst, sgst, igst, total, sort_order)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  for (const it of calc.items) {
    insertItem.run(purchaseId, it.product_id ?? null, it.product_name, it.product_code || null, it.hsn_code || null, it.quantity, it.unit || 'PCS',
      it.rate, it.discount_type || 'percent', it.discount_value || 0, it.discount_amount, it.taxable_amount, it.gst_rate,
      it.gst_amount, it.cgst, it.sgst, it.igst, it.total, it.sort_order ?? 0);
    if (it.product_id) {
      const unitCost = it.quantity > 0 ? Math.round(it.taxable_amount / it.quantity) : it.rate;
      applyStock({
        productId: it.product_id, quantity: it.quantity, direction: 'in', type: 'purchase', date: purchaseDate,
        unitCost, reason: `Purchase ${purchaseNo}`, refType: 'purchase', refId: purchaseId, refNo: purchaseNo,
        userId: user.id, updateCost: true,
      });
    }
  }

  if (payload.payments?.length) {
    const total = payload.payments.reduce((a, p) => a + Math.round(Number(p.amount) || 0), 0);
    if (total > calc.grand_total) throw new ApiError(400, 'Payment total cannot exceed the purchase total');
    for (const p of payload.payments) {
      if (Number(p.amount) <= 0) continue;
      insertPayment({ purchase_id: purchaseId, amount: Math.round(Number(p.amount)), mode: p.mode, payment_date: p.payment_date || purchaseDate, reference: p.reference, notes: p.notes }, user);
    }
  }

  recalcPurchase(purchaseId);
  writeAudit(user, 'purchase.create', 'purchase', purchaseId,
    `Created purchase ${purchaseNo} from ${supplier.name} — ₹${(calc.grand_total / 100).toFixed(2)}`,
    undefined, { purchase_no: purchaseNo, grand_total: calc.grand_total, items: calc.items.length });
  return getPurchaseById(purchaseId)!;
}

export function createPurchase(payload: PurchaseInput, user: AuthUser) {
  return getDb().transaction(() => createPurchaseInternal(payload, user))();
}

export function getPurchaseById(id: number) {
  const db = getDb();
  const purchase = db.prepare(`SELECT p.*, s.mobile as supplier_mobile, s.email as supplier_email, s.company_name as supplier_company,
      u.name as created_by_name
    FROM purchases p LEFT JOIN suppliers s ON s.id = p.supplier_id LEFT JOIN users u ON u.id = p.created_by WHERE p.id = ?`).get(id) as any;
  if (!purchase) return null;
  purchase.items = db.prepare('SELECT * FROM purchase_items WHERE purchase_id = ? ORDER BY sort_order, id').all(id);
  purchase.payments = db.prepare('SELECT p.*, u.name as created_by_name FROM payments p LEFT JOIN users u ON u.id = p.created_by WHERE p.purchase_id = ? AND p.voided_at IS NULL ORDER BY p.payment_date, p.id').all(id);
  purchase.returns = db.prepare('SELECT * FROM returns WHERE purchase_id = ? ORDER BY id').all(id);
  purchase.balance = purchase.grand_total - purchase.amount_paid - purchase.debited_amount;
  purchase.amount_in_words = amountInWords(purchase.grand_total);
  purchase.tax_type = purchase.igst > 0 ? 'IGST' : (purchase.cgst > 0 || purchase.sgst > 0) ? 'CGST+SGST' : 'NONE';
  return purchase;
}

export function purchaseList(params: any) {
  const db = getDb();
  const where: string[] = [];
  const args: any[] = [];
  if (params.status && params.status !== 'all') { where.push('p.status = ?'); args.push(params.status); }
  if (params.payment_status && params.payment_status !== 'all') { where.push('p.payment_status = ?'); args.push(params.payment_status); }
  if (params.supplier_id) { where.push('p.supplier_id = ?'); args.push(Number(params.supplier_id)); }
  if (params.from) { where.push('p.purchase_date >= ?'); args.push(params.from); }
  if (params.to) { where.push('p.purchase_date <= ?'); args.push(params.to); }
  if (params.q) {
    where.push('(p.purchase_no LIKE ? OR p.supplier_name LIKE ? OR p.supplier_bill_no LIKE ? OR EXISTS (SELECT 1 FROM purchase_items pi WHERE pi.purchase_id = p.id AND (pi.product_name LIKE ? OR pi.product_code LIKE ?)))');
    const q = `%${params.q}%`; args.push(q, q, q, q, q);
  }
  const whereSql = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const page = Math.max(1, Number(params.page || 1));
  const limit = Math.min(100, Math.max(1, Number(params.limit || 20)));
  const total = (db.prepare(`SELECT COUNT(*) as c FROM purchases p ${whereSql}`).get(...args) as any).c;
  const rows = db.prepare(`SELECT p.id, p.purchase_no, p.supplier_bill_no, p.supplier_id, p.supplier_name, p.purchase_date, p.due_date,
      p.grand_total, p.taxable_amount, p.amount_paid, p.debited_amount, (p.grand_total - p.amount_paid - p.debited_amount) as balance,
      p.payment_status, p.status, p.is_gst, p.created_at, s.mobile as supplier_mobile
    FROM purchases p LEFT JOIN suppliers s ON s.id = p.supplier_id
    ${whereSql} ORDER BY p.purchase_date DESC, p.id DESC LIMIT ? OFFSET ?`).all(...args, limit, (page - 1) * limit);
  const summaryWhere = ['p.status != ?', ...where];
  const summary = db.prepare(`SELECT COALESCE(SUM(p.grand_total),0) as total, COALESCE(SUM(p.grand_total - p.amount_paid - p.debited_amount),0) as outstanding
    FROM purchases p WHERE ${summaryWhere.join(' AND ')}`).get('cancelled', ...args) as any;
  return { rows, total, page, limit, pages: Math.ceil(total / limit), summary };
}

export function updatePurchase(id: number, payload: PurchaseInput, user: AuthUser) {
  const db = getDb();
  return db.transaction(() => {
    const existing = db.prepare('SELECT * FROM purchases WHERE id = ?').get(id) as any;
    if (!existing) throw new ApiError(404, 'Purchase not found');
    if (existing.status !== 'finalized') throw new ApiError(409, 'Cancelled purchases cannot be edited');
    const payments = (db.prepare('SELECT COUNT(*) as c FROM payments WHERE purchase_id = ? AND voided_at IS NULL').get(id) as any).c;
    const returns = (db.prepare('SELECT COUNT(*) as c FROM returns WHERE purchase_id = ?').get(id) as any).c;
    if (payments > 0) throw new ApiError(409, 'Payments exist on this purchase. Void them before editing.');
    if (returns > 0) throw new ApiError(409, 'Purchase returns exist. This purchase cannot be edited.');

    const supplier = db.prepare('SELECT * FROM suppliers WHERE id = ?').get(payload.supplier_id) as any;
    if (!supplier) throw new ApiError(404, 'Supplier not found');
    const company = db.prepare('SELECT * FROM company WHERE id = 1').get() as any;
    const purchaseDate = isDateString(payload.purchase_date) ? payload.purchase_date : existing.purchase_date;
    const items = resolveItems(payload.items, Number(company.default_gst_rate || 18));
    const calc = computeDocument(items, {
      overallDiscount: payload.overall_discount, additionalCharges: payload.additional_charges,
      chargesGstRate: payload.charges_gst_rate, isGst: payload.is_gst !== false, reverseCharge: !!payload.reverse_charge,
      intraState: String(company.state_code) === String(supplier.state_code || company.state_code),
    });

    const oldItems = db.prepare('SELECT * FROM purchase_items WHERE purchase_id = ?').all(id) as any[];
    for (const it of oldItems) {
      if (!it.product_id) continue;
      applyStock({
        productId: it.product_id, quantity: it.quantity, direction: 'out', type: 'purchase_edit_reversal', date: todayISO(), unitCost: 0,
        reason: `Purchase ${existing.purchase_no} edited`, refType: 'purchase_edit', refId: id, refNo: existing.purchase_no, userId: user.id, updateCost: false,
      });
    }
    db.prepare('DELETE FROM purchase_items WHERE purchase_id = ?').run(id);
    const insertItem = db.prepare(`INSERT INTO purchase_items
      (purchase_id, product_id, product_name, product_code, hsn_code, quantity, unit, rate, discount_type, discount_value, discount_amount,
       taxable_amount, gst_rate, gst_amount, cgst, sgst, igst, total, sort_order)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    for (const it of calc.items) {
      insertItem.run(id, it.product_id ?? null, it.product_name, it.product_code || null, it.hsn_code || null, it.quantity, it.unit || 'PCS',
        it.rate, it.discount_type || 'percent', it.discount_value || 0, it.discount_amount, it.taxable_amount, it.gst_rate,
        it.gst_amount, it.cgst, it.sgst, it.igst, it.total, it.sort_order ?? 0);
      if (it.product_id) {
        const unitCost = it.quantity > 0 ? Math.round(it.taxable_amount / it.quantity) : it.rate;
        applyStock({
          productId: it.product_id, quantity: it.quantity, direction: 'in', type: 'purchase_edit', date: purchaseDate,
          unitCost, reason: `Purchase ${existing.purchase_no} edited`, refType: 'purchase', refId: id, refNo: existing.purchase_no,
          userId: user.id, updateCost: true,
        });
      }
    }
    db.prepare(`UPDATE purchases SET supplier_id = ?, supplier_name = ?, supplier_gstin = ?, supplier_bill_no = ?, purchase_date = ?, due_date = ?,
      payment_terms = ?, is_gst = ?, reverse_charge = ?, subtotal = ?, discount_total = ?, overall_discount = ?, additional_charges = ?, charges_gst_rate = ?,
      taxable_amount = ?, cgst = ?, sgst = ?, igst = ?, round_off = ?, grand_total = ?, notes = ?, updated_at = datetime('now') WHERE id = ?`).run(
      supplier.id, supplier.name, supplier.gstin, payload.supplier_bill_no || null, purchaseDate,
      isDateString(payload.due_date) ? payload.due_date : existing.due_date,
      payload.payment_terms || existing.payment_terms, payload.is_gst !== false ? 1 : 0, payload.reverse_charge ? 1 : 0,
      calc.subtotal, calc.discount_total, calc.overall_discount, calc.additional_charges, Number(payload.charges_gst_rate || 0),
      calc.taxable_amount, calc.cgst, calc.sgst, calc.igst, calc.round_off, calc.grand_total, payload.notes || existing.notes, id
    );
    recalcPurchase(id);
    const after = getPurchaseById(id);
    writeAudit(user, 'purchase.update', 'purchase', id, `Edited purchase ${existing.purchase_no}`, existing, after);
    return after;
  })();
}

export function cancelPurchase(id: number, reason: string, user: AuthUser) {
  if (!reason || reason.trim().length < 3) throw new ApiError(400, 'Cancellation reason is required');
  const db = getDb();
  return db.transaction(() => {
    const pur = db.prepare('SELECT * FROM purchases WHERE id = ?').get(id) as any;
    if (!pur) throw new ApiError(404, 'Purchase not found');
    if (pur.status !== 'finalized') throw new ApiError(409, 'Purchase is already cancelled');
    const payments = (db.prepare('SELECT COUNT(*) as c FROM payments WHERE purchase_id = ? AND voided_at IS NULL').get(id) as any).c;
    const returns = (db.prepare('SELECT COUNT(*) as c FROM returns WHERE purchase_id = ?').get(id) as any).c;
    if (payments > 0) throw new ApiError(409, 'Void supplier payments before cancelling this purchase.');
    if (returns > 0) throw new ApiError(409, 'Purchase returns exist; this purchase cannot be cancelled.');
    const items = db.prepare('SELECT * FROM purchase_items WHERE purchase_id = ?').all(id) as any[];
    for (const it of items) {
      if (!it.product_id) continue;
      applyStock({
        productId: it.product_id, quantity: it.quantity, direction: 'out', type: 'purchase_cancel', date: todayISO(), unitCost: 0,
        reason: `Purchase ${pur.purchase_no} cancelled`, refType: 'purchase_cancel', refId: id, refNo: pur.purchase_no, userId: user.id, updateCost: false,
      });
    }
    db.prepare('UPDATE purchases SET status = \'cancelled\', cancelled_at = datetime(\'now\'), cancel_reason = ?, updated_at = datetime(\'now\') WHERE id = ?').run(reason.trim(), id);
    writeAudit(user, 'purchase.cancel', 'purchase', id, `Cancelled purchase ${pur.purchase_no}: ${reason}`, pur, { status: 'cancelled' });
    return getPurchaseById(id);
  })();
}
