import { getDb } from '../db';
import { ApiError } from '../lib/http';
import { AuthUser, writeAudit } from '../lib/audit';
import { computeDocument, RawItem } from '../lib/calc';
import { nextNumber } from '../lib/numbering';
import { addDays, isDateString, todayISO } from '../lib/dates';
import { amountInWords } from '../lib/money';
import { stateName } from '../lib/states';
import { applyStock, assertStockAvailable } from './stock';
import { insertPayment, recalcInvoice, PaymentInput } from './payments';

export interface DocItemInput {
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

export interface InvoiceInput {
  invoice_date?: string;
  due_date?: string;
  customer_id: number;
  is_gst?: boolean;
  reverse_charge?: boolean;
  place_of_supply_code?: string;
  payment_terms?: string;
  notes?: string;
  terms?: string;
  items: DocItemInput[];
  overall_discount?: number;
  additional_charges?: number;
  charges_gst_rate?: number;
  payments?: Array<PaymentInput & { amount: number }>;
}

function resolveItems(items: DocItemInput[], gstDefault: number) {
  const db = getDb();
  if (!Array.isArray(items) || items.length === 0) throw new ApiError(400, 'Add at least one product to the invoice');
  if (items.length > 200) throw new ApiError(400, 'Maximum 200 line items per invoice');
  return items.map((it, idx) => {
    if (!(Number(it.quantity) > 0)) throw new ApiError(400, `Quantity must be greater than zero (line ${idx + 1})`);
    if (!(Number(it.rate) >= 0)) throw new ApiError(400, `Rate cannot be negative (line ${idx + 1})`);
    if (it.product_id) {
      const p = db.prepare('SELECT * FROM products WHERE id = ?').get(it.product_id) as any;
      if (!p) throw new ApiError(404, `Product on line ${idx + 1} no longer exists`);
      if (p.status === 'archived') throw new ApiError(409, `${p.name} is archived and cannot be sold`);
      return {
        product_id: p.id,
        product_name: p.name,
        product_code: p.code,
        hsn_code: p.hsn_code,
        quantity: Number(it.quantity),
        unit: p.unit,
        rate: Math.round(Number(it.rate)),
        discount_type: it.discount_type || 'percent',
        discount_value: Number(it.discount_value || 0),
        gst_rate: Number(p.gst_rate),
        avg_cost: Number(p.avg_cost || p.purchase_price || 0),
      } as RawItem;
    }
    if (!it.product_name || !it.product_name.trim()) throw new ApiError(400, `Product name is required on line ${idx + 1}`);
    const rate = Number(it.gst_rate ?? gstDefault);
    if (rate < 0 || rate > 50) throw new ApiError(400, 'GST rate must be between 0 and 50%');
    return {
      product_id: null,
      product_name: it.product_name.trim(),
      product_code: it.product_code || 'CUSTOM',
      hsn_code: it.hsn_code || '',
      quantity: Number(it.quantity),
      unit: it.unit || 'PCS',
      rate: Math.round(Number(it.rate)),
      discount_type: it.discount_type || 'percent',
      discount_value: Number(it.discount_value || 0),
      gst_rate: Number(rate),
      avg_cost: 0,
    } as RawItem;
  });
}

function createInvoiceInternal(payload: InvoiceInput, user: AuthUser, amendedFrom?: number) {
  const db = getDb();
  const company = db.prepare('SELECT * FROM company WHERE id = 1').get() as any;
  const customer = db.prepare('SELECT * FROM customers WHERE id = ?').get(payload.customer_id) as any;
  if (!customer) throw new ApiError(404, 'Customer not found. Create the customer first.');
  if (customer.status === 'archived') throw new ApiError(409, 'This customer is archived');

  const invoiceDate = isDateString(payload.invoice_date) ? payload.invoice_date : todayISO();
  const dueDate = isDateString(payload.due_date) ? payload.due_date : addDays(invoiceDate, Number(customer.payment_terms_days ?? company.due_days ?? 15));

  const placeCode = payload.place_of_supply_code || customer.state_code || company.state_code;
  const place = stateName(placeCode) || customer.state || company.state;
  const isGst = payload.is_gst !== false;
  const reverseCharge = !!payload.reverse_charge;
  const intraState = String(company.state_code) === String(placeCode);
  const items = resolveItems(payload.items, Number(company.default_gst_rate || 18));

  if (isGst && !reverseCharge) assertStockAvailable(items as any);

  const calc = computeDocument(items, {
    overallDiscount: payload.overall_discount,
    additionalCharges: payload.additional_charges,
    chargesGstRate: payload.charges_gst_rate,
    isGst,
    reverseCharge,
    intraState,
  });

  const invoiceNo = nextNumber('invoice', invoiceDate);
  const info = db.prepare(`INSERT INTO invoices
    (invoice_no, invoice_date, due_date, customer_id, customer_name, customer_gstin, billing_address, shipping_address,
     state, state_code, place_of_supply, place_of_supply_code, is_gst, reverse_charge, payment_terms,
     subtotal, discount_total, overall_discount, additional_charges, charges_gst_rate, taxable_amount, cgst, sgst, igst, round_off, grand_total,
     amount_paid, credited_amount, payment_status, status, notes, terms, created_by, amended_from_invoice_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 'unpaid', 'finalized', ?, ?, ?, ?)`).run(
    invoiceNo, invoiceDate, dueDate, customer.id, customer.name, customer.gstin, customer.billing_address, customer.shipping_address || customer.billing_address,
    customer.state || company.state, customer.state_code || company.state_code, place, placeCode, isGst ? 1 : 0, reverseCharge ? 1 : 0,
    payload.payment_terms || (customer.payment_terms_days ? `${customer.payment_terms_days} days` : `${company.due_days || 15} days`),
    calc.subtotal, calc.discount_total, calc.overall_discount, calc.additional_charges, Number(payload.charges_gst_rate || 0),
    calc.taxable_amount, calc.cgst, calc.sgst, calc.igst, calc.round_off, calc.grand_total,
    payload.notes || null, payload.terms || company.invoice_terms || null, user.id, amendedFrom || null
  );
  const invoiceId = Number(info.lastInsertRowid);

  const insertItem = db.prepare(`INSERT INTO invoice_items
    (invoice_id, product_id, product_name, product_code, hsn_code, quantity, unit, rate, discount_type, discount_value, discount_amount,
     taxable_amount, gst_rate, gst_amount, cgst, sgst, igst, total, cost_amount, sort_order)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  for (const it of calc.items) {
    insertItem.run(invoiceId, it.product_id ?? null, it.product_name, it.product_code || null, it.hsn_code || null, it.quantity, it.unit || 'PCS',
      it.rate, it.discount_type || 'percent', it.discount_value || 0, it.discount_amount, it.taxable_amount, it.gst_rate,
      it.gst_amount, it.cgst, it.sgst, it.igst, it.total, it.cost_amount, it.sort_order ?? 0);
  }

  if (isGst && !reverseCharge) {
    for (const it of calc.items) {
      if (!it.product_id) continue;
      applyStock({
        productId: it.product_id,
        quantity: it.quantity,
        direction: 'out',
        type: 'sale',
        date: invoiceDate,
        unitCost: Math.round((it.avg_cost || 0)),
        reason: `Sale invoice ${invoiceNo}`,
        refType: 'invoice',
        refId: invoiceId,
        refNo: invoiceNo,
        userId: user.id,
        updateCost: false,
      });
    }
  } else {
    // Non-GST / RCM invoices still move stock
    for (const it of calc.items) {
      if (!it.product_id) continue;
      applyStock({
        productId: it.product_id,
        quantity: it.quantity,
        direction: 'out',
        type: 'sale',
        date: invoiceDate,
        unitCost: Math.round((it.avg_cost || 0)),
        reason: `Sale invoice ${invoiceNo}`,
        refType: 'invoice',
        refId: invoiceId,
        refNo: invoiceNo,
        userId: user.id,
        updateCost: false,
      });
    }
  }

  if (payload.payments?.length) {
    const totalPaid = payload.payments.reduce((a, p) => a + Math.round(Number(p.amount) || 0), 0);
    if (totalPaid > calc.grand_total) throw new ApiError(400, 'Payment total cannot exceed the invoice total');
    for (const p of payload.payments) {
      if (Number(p.amount) <= 0) continue;
      insertPayment({
        invoice_id: invoiceId,
        amount: Math.round(Number(p.amount)),
        mode: p.mode,
        payment_date: p.payment_date || invoiceDate,
        reference: p.reference,
        notes: p.notes,
      }, user);
    }
  }

  recalcInvoice(invoiceId);
  writeAudit(user, amendedFrom ? 'invoice.amend' : 'invoice.create', 'invoice', invoiceId,
    `${amendedFrom ? 'Amended' : 'Created'} invoice ${invoiceNo} for ${customer.name} — ₹${(calc.grand_total / 100).toFixed(2)}`,
    undefined, { invoice_no: invoiceNo, grand_total: calc.grand_total, items: calc.items.length, amendedFrom });

  return getInvoiceById(invoiceId)!;
}

export function createInvoice(payload: InvoiceInput, user: AuthUser) {
  return getDb().transaction(() => createInvoiceInternal(payload, user))();
}

export function getInvoiceById(id: number) {
  const db = getDb();
  const invoice = db.prepare(`SELECT i.*, c.mobile as customer_mobile, c.email as customer_email, c.company_name as customer_company,
      u.name as created_by_name
    FROM invoices i LEFT JOIN customers c ON c.id = i.customer_id LEFT JOIN users u ON u.id = i.created_by WHERE i.id = ?`).get(id) as any;
  if (!invoice) return null;
  invoice.items = db.prepare('SELECT * FROM invoice_items WHERE invoice_id = ? ORDER BY sort_order, id').all(id);
  invoice.payments = db.prepare('SELECT p.*, u.name as created_by_name FROM payments p LEFT JOIN users u ON u.id = p.created_by WHERE p.invoice_id = ? AND p.voided_at IS NULL ORDER BY p.payment_date, p.id').all(id);
  invoice.returns = db.prepare('SELECT * FROM returns WHERE invoice_id = ? ORDER BY id').all(id);
  invoice.balance = invoice.grand_total - invoice.amount_paid - invoice.credited_amount;
  invoice.amount_in_words = amountInWords(invoice.grand_total);
  invoice.tax_type = invoice.igst > 0 ? 'IGST' : (invoice.cgst > 0 || invoice.sgst > 0) ? 'CGST+SGST' : 'NONE';
  return invoice;
}

export function invoiceList(params: any) {
  const db = getDb();
  const where: string[] = [];
  const args: any[] = [];
  if (params.status && params.status !== 'all') { where.push('i.status = ?'); args.push(params.status); }
  if (params.payment_status && params.payment_status !== 'all') { where.push('i.payment_status = ?'); args.push(params.payment_status); }
  if (params.customer_id) { where.push('i.customer_id = ?'); args.push(Number(params.customer_id)); }
  if (params.from) { where.push('i.invoice_date >= ?'); args.push(params.from); }
  if (params.to) { where.push('i.invoice_date <= ?'); args.push(params.to); }
  if (params.q) {
    where.push('(i.invoice_no LIKE ? OR i.customer_name LIKE ? OR i.customer_gstin LIKE ? OR EXISTS (SELECT 1 FROM invoice_items ii WHERE ii.invoice_id = i.id AND (ii.product_name LIKE ? OR ii.product_code LIKE ?)))');
    const q = `%${params.q}%`; args.push(q, q, q, q, q);
  }
  const whereSql = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const page = Math.max(1, Number(params.page || 1));
  const limit = Math.min(100, Math.max(1, Number(params.limit || 20)));
  const total = (db.prepare(`SELECT COUNT(*) as c FROM invoices i ${whereSql}`).get(...args) as any).c;
  const rows = db.prepare(`SELECT i.id, i.invoice_no, i.invoice_date, i.due_date, i.customer_id, i.customer_name, i.customer_gstin,
      i.grand_total, i.taxable_amount, i.amount_paid, i.credited_amount, (i.grand_total - i.amount_paid - i.credited_amount) as balance,
      i.payment_status, i.status, i.is_gst, i.print_count, i.created_at, c.mobile as customer_mobile
    FROM invoices i LEFT JOIN customers c ON c.id = i.customer_id
    ${whereSql} ORDER BY i.invoice_date DESC, i.id DESC LIMIT ? OFFSET ?`).all(...args, limit, (page - 1) * limit);
  const summaryWhere = ['i.status != ?', ...where];
  const summary = db.prepare(`SELECT COALESCE(SUM(i.grand_total),0) as total, COALESCE(SUM(i.grand_total - i.amount_paid - i.credited_amount),0) as outstanding
    FROM invoices i WHERE ${summaryWhere.join(' AND ')}`).get('cancelled', ...args) as any;
  return { rows, total, page, limit, pages: Math.ceil(total / limit), summary };
}

export function updateInvoiceMeta(id: number, fields: any, user: AuthUser) {
  const db = getDb();
  const inv = db.prepare('SELECT * FROM invoices WHERE id = ?').get(id) as any;
  if (!inv) throw new ApiError(404, 'Invoice not found');
  if (inv.status === 'cancelled') throw new ApiError(409, 'Cancelled invoices cannot be edited');
  const allowed = ['due_date', 'payment_terms', 'notes', 'terms', 'shipping_address'];
  const updates: string[] = [];
  const args: any[] = [];
  for (const key of allowed) {
    if (fields[key] !== undefined) { updates.push(`${key} = ?`); args.push(fields[key]); }
  }
  if (!updates.length) throw new ApiError(400, 'No editable fields supplied. Line items cannot be changed after finalization — use Amend.');
  if (fields.due_date !== undefined && !isDateString(fields.due_date)) throw new ApiError(400, 'Invalid due date');
  args.push(id);
  db.prepare(`UPDATE invoices SET ${updates.join(', ')}, updated_at = datetime('now') WHERE id = ?`).run(...args);
  writeAudit(user, 'invoice.update', 'invoice', id, `Updated invoice ${inv.invoice_no} metadata`, inv, fields);
  return getInvoiceById(id);
}

export function cancelInvoice(id: number, reason: string, user: AuthUser) {
  if (!reason || reason.trim().length < 3) throw new ApiError(400, 'Cancellation reason is required');
  const db = getDb();
  return db.transaction(() => {
    const inv = db.prepare('SELECT * FROM invoices WHERE id = ?').get(id) as any;
    if (!inv) throw new ApiError(404, 'Invoice not found');
    if (inv.status !== 'finalized') throw new ApiError(409, `Only finalized invoices can be cancelled (current status: ${inv.status})`);
    const paymentCount = (db.prepare('SELECT COUNT(*) as c FROM payments WHERE invoice_id = ? AND voided_at IS NULL').get(id) as any).c;
    const returnCount = (db.prepare('SELECT COUNT(*) as c FROM returns WHERE invoice_id = ?').get(id) as any).c;
    if (paymentCount > 0) throw new ApiError(409, 'This invoice has payments recorded. Void the payments first (Payments → Void) before cancelling.');
    if (returnCount > 0) throw new ApiError(409, 'This invoice has sales returns. A cancelled invoice cannot have returns — issue a credit note workflow instead.');
    const items = db.prepare('SELECT * FROM invoice_items WHERE invoice_id = ?').all(id) as any[];
    for (const it of items) {
      if (!it.product_id) continue;
      applyStock({
        productId: it.product_id, quantity: it.quantity, direction: 'in', type: 'cancellation',
        date: todayISO(), unitCost: 0, reason: `Invoice ${inv.invoice_no} cancelled`,
        refType: 'invoice_cancel', refId: id, refNo: inv.invoice_no, userId: user.id, updateCost: false,
      });
    }
    db.prepare('UPDATE invoices SET status = \'cancelled\', cancelled_at = datetime(\'now\'), cancel_reason = ?, updated_at = datetime(\'now\') WHERE id = ?').run(reason.trim(), id);
    writeAudit(user, 'invoice.cancel', 'invoice', id, `Cancelled invoice ${inv.invoice_no}. Reason: ${reason}`, inv, { status: 'cancelled', reason });
    return getInvoiceById(id);
  })();
}

export function amendInvoice(id: number, payload: InvoiceInput, user: AuthUser) {
  const db = getDb();
  return db.transaction(() => {
    const inv = db.prepare('SELECT * FROM invoices WHERE id = ?').get(id) as any;
    if (!inv) throw new ApiError(404, 'Invoice not found');
    if (inv.status !== 'finalized') throw new ApiError(409, 'Only finalized invoices can be amended');
    const paymentCount = (db.prepare('SELECT COUNT(*) as c FROM payments WHERE invoice_id = ? AND voided_at IS NULL').get(id) as any).c;
    const returnCount = (db.prepare('SELECT COUNT(*) as c FROM returns WHERE invoice_id = ?').get(id) as any).c;
    if (paymentCount > 0) throw new ApiError(409, 'Payments exist on this invoice. Void payments before amending so balances stay reconciled.');
    if (returnCount > 0) throw new ApiError(409, 'Returns exist on this invoice. It cannot be amended.');
    const items = db.prepare('SELECT * FROM invoice_items WHERE invoice_id = ?').all(id) as any[];
    for (const it of items) {
      if (!it.product_id) continue;
      applyStock({
        productId: it.product_id, quantity: it.quantity, direction: 'in', type: 'amendment_reversal', date: todayISO(), unitCost: 0,
        reason: `Reversal for amendment of ${inv.invoice_no}`, refType: 'invoice_amend', refId: id, refNo: inv.invoice_no, userId: user.id, updateCost: false,
      });
    }
    const amended = createInvoiceInternal({ ...payload, customer_id: payload.customer_id || inv.customer_id }, user, id);
    db.prepare('UPDATE invoices SET status = \'amended\', amended_by_invoice_id = ?, updated_at = datetime(\'now\') WHERE id = ?').run(amended.id, id);
    writeAudit(user, 'invoice.amended', 'invoice', id, `Invoice ${inv.invoice_no} amended by ${amended.invoice_no}`, inv, { new_invoice_id: amended.id, new_invoice_no: amended.invoice_no });
    return { original: getInvoiceById(id), invoice: amended };
  })();
}

export function logPrint(id: number, user: AuthUser, size: string) {
  const db = getDb();
  const inv = db.prepare('SELECT invoice_no FROM invoices WHERE id = ?').get(id) as any;
  if (!inv) throw new ApiError(404, 'Invoice not found');
  db.prepare('UPDATE invoices SET print_count = print_count + 1, last_printed_at = datetime(\'now\') WHERE id = ?').run(id);
  writeAudit(user, 'invoice.print', 'invoice', id, `Printed invoice ${inv.invoice_no} (${size})`);
  return { ok: true };
}

export function invoiceForDuplicate(id: number) {
  const inv = getInvoiceById(id);
  if (!inv) throw new ApiError(404, 'Invoice not found');
  return {
    customer_id: inv.customer_id,
    customer_name: inv.customer_name,
    is_gst: inv.is_gst,
    reverse_charge: inv.reverse_charge,
    place_of_supply_code: inv.place_of_supply_code,
    payment_terms: inv.payment_terms,
    notes: inv.notes,
    terms: inv.terms,
    overall_discount: inv.overall_discount,
    additional_charges: inv.additional_charges,
    charges_gst_rate: inv.charges_gst_rate,
    items: inv.items.map((i: any) => ({
      product_id: i.product_id, product_name: i.product_name, product_code: i.product_code, hsn_code: i.hsn_code,
      quantity: i.quantity, unit: i.unit, rate: i.rate, discount_type: i.discount_type, discount_value: i.discount_value, gst_rate: i.gst_rate,
    })),
  };
}
