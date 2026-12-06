import { getDb } from '../db';
import { ApiError } from '../lib/http';
import { AuthUser, writeAudit } from '../lib/audit';
import { nextNumber } from '../lib/numbering';
import { isDateString, todayISO } from '../lib/dates';
import { amountInWords } from '../lib/money';
import { applyStock } from './stock';
import { recalcInvoice, recalcPurchase } from './payments';

export interface ReturnInput {
  kind: 'sales_return' | 'purchase_return';
  invoice_id?: number;
  purchase_id?: number;
  return_date?: string;
  reason?: string;
  restock?: boolean;
  items: Array<{ item_id: number; quantity: number }>;
}

export function createReturn(payload: ReturnInput, user: AuthUser) {
  const db = getDb();
  return db.transaction(() => {
    const date = isDateString(payload.return_date) ? payload.return_date : todayISO();
    const restock = payload.restock !== false;
    if (!Array.isArray(payload.items) || !payload.items.length) throw new ApiError(400, 'Select at least one item to return');

    let partyName = '', partyId: number | null = null;
    let invoice: any = null, purchase: any = null;
    let sourceItems: any[] = [];
    if (payload.kind === 'sales_return') {
      invoice = db.prepare('SELECT * FROM invoices WHERE id = ?').get(payload.invoice_id) as any;
      if (!invoice) throw new ApiError(404, 'Invoice not found');
      if (invoice.status !== 'finalized') throw new ApiError(409, 'Returns can only be recorded against finalized invoices');
      sourceItems = db.prepare('SELECT * FROM invoice_items WHERE invoice_id = ?').all(invoice.id) as any[];
      partyName = invoice.customer_name; partyId = invoice.customer_id;
    } else {
      purchase = db.prepare('SELECT * FROM purchases WHERE id = ?').get(payload.purchase_id) as any;
      if (!purchase) throw new ApiError(404, 'Purchase not found');
      if (purchase.status !== 'finalized') throw new ApiError(409, 'Returns can only be recorded against finalized purchases');
      sourceItems = db.prepare('SELECT * FROM purchase_items WHERE purchase_id = ?').all(purchase.id) as any[];
      partyName = purchase.supplier_name; partyId = purchase.supplier_id;
    }

    const isIntra = invoice ? invoice.igst === 0 : purchase.igst === 0;
    const lines: any[] = [];
    for (const input of payload.items) {
      const src = sourceItems.find((s) => s.id === Number(input.item_id));
      if (!src) throw new ApiError(400, 'One of the selected items does not belong to this document');
      const qty = Math.round(Number(input.quantity) * 1000) / 1000;
      if (!(qty > 0)) throw new ApiError(400, `Return quantity must be greater than zero for ${src.product_name}`);
      const remaining = Number(src.quantity) - Number(src.returned_quantity || 0);
      if (qty > remaining + 0.0001) throw new ApiError(400, `Cannot return ${qty} of ${src.product_name}; only ${remaining} remaining on this document`);
      const ratio = qty / Number(src.quantity);
      const taxable = Math.min(Math.round(src.taxable_amount * ratio), src.taxable_amount);
      const gstAmount = Math.min(Math.round(src.gst_amount * ratio), src.gst_amount);
      const cgst = isIntra ? Math.min(Math.round(src.cgst * ratio), src.cgst) : 0;
      const sgst = isIntra ? Math.min(Math.round(src.sgst * ratio), src.sgst) : 0;
      const igst = isIntra ? 0 : gstAmount;
      lines.push({
        src, quantity: qty, taxable,
        gst_rate: src.gst_rate, gst_amount: cgst + sgst + igst,
        cgst, sgst, igst, total: taxable + gstAmount,
      });
    }

    const subtotal = lines.reduce((a, l) => a + l.taxable, 0);
    const total = lines.reduce((a, l) => a + l.total, 0);
    const cgst = lines.reduce((a, l) => a + l.cgst, 0);
    const sgst = lines.reduce((a, l) => a + l.sgst, 0);
    const igst = lines.reduce((a, l) => a + l.igst, 0);

    const returnNo = nextNumber(payload.kind === 'sales_return' ? 'credit_note' : 'debit_note', date);
    const info = db.prepare(`INSERT INTO returns (return_no, kind, invoice_id, purchase_id, party_id, party_name, return_date, reason,
      subtotal, taxable_amount, cgst, sgst, igst, total, restock, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      returnNo, payload.kind, invoice?.id ?? null, purchase?.id ?? null, partyId, partyName, date, payload.reason || null,
      subtotal, subtotal, cgst, sgst, igst, total, restock ? 1 : 0, user.id
    );
    const returnId = Number(info.lastInsertRowid);
    const insertItem = db.prepare(`INSERT INTO return_items (return_id, product_id, product_name, product_code, hsn_code, quantity, unit, rate,
      taxable_amount, gst_rate, gst_amount, cgst, sgst, igst, total) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    for (const line of lines) {
      insertItem.run(returnId, line.src.product_id, line.src.product_name, line.src.product_code, line.src.hsn_code, line.quantity, line.src.unit,
        line.src.rate, line.taxable, line.gst_rate, line.gst_amount, line.cgst, line.sgst, line.igst, line.total);
      if (payload.kind === 'sales_return') {
        db.prepare('UPDATE invoice_items SET returned_quantity = returned_quantity + ? WHERE id = ?').run(line.quantity, line.src.id);
        if (restock && line.src.product_id) {
          applyStock({
            productId: line.src.product_id, quantity: line.quantity, direction: 'in', type: 'sales_return', date,
            unitCost: line.src.quantity > 0 ? Math.round(line.src.cost_amount / line.src.quantity) : 0,
            reason: `Sales return ${returnNo}`, refType: 'return', refId: returnId, refNo: returnNo, userId: user.id, updateCost: false,
          });
        }
      } else {
        db.prepare('UPDATE purchase_items SET returned_quantity = returned_quantity + ? WHERE id = ?').run(line.quantity, line.src.id);
        if (line.src.product_id) {
          applyStock({
            productId: line.src.product_id, quantity: line.quantity, direction: 'out', type: 'purchase_return', date,
            unitCost: 0, reason: `Purchase return ${returnNo}`, refType: 'return', refId: returnId, refNo: returnNo, userId: user.id, updateCost: false,
          });
        }
      }
    }

    if (invoice) {
      db.prepare('UPDATE invoices SET credited_amount = credited_amount + ?, updated_at = datetime(\'now\') WHERE id = ?').run(total, invoice.id);
      recalcInvoice(invoice.id);
    }
    if (purchase) {
      db.prepare('UPDATE purchases SET debited_amount = debited_amount + ?, updated_at = datetime(\'now\') WHERE id = ?').run(total, purchase.id);
      recalcPurchase(purchase.id);
    }

    writeAudit(user, payload.kind === 'sales_return' ? 'credit_note.create' : 'debit_note.create', 'return', returnId,
      `${payload.kind === 'sales_return' ? 'Sales return' : 'Purchase return'} ${returnNo} for ${partyName} — ₹${(total / 100).toFixed(2)}`,
      undefined, { return_no: returnNo, total, invoice_id: invoice?.id, purchase_id: purchase?.id });
    return getReturnById(returnId);
  })();
}

export function getReturnById(id: number) {
  const db = getDb();
  const ret = db.prepare(`SELECT r.*, i.invoice_no, p.purchase_no, u.name as created_by_name FROM returns r
    LEFT JOIN invoices i ON i.id = r.invoice_id LEFT JOIN purchases p ON p.id = r.purchase_id
    LEFT JOIN users u ON u.id = r.created_by WHERE r.id = ?`).get(id) as any;
  if (!ret) return null;
  ret.items = db.prepare('SELECT * FROM return_items WHERE return_id = ?').all(id);
  ret.amount_in_words = amountInWords(ret.total);
  return ret;
}

export function returnList(params: any) {
  const db = getDb();
  const where: string[] = [];
  const args: any[] = [];
  if (params.kind && params.kind !== 'all') { where.push('r.kind = ?'); args.push(params.kind); }
  if (params.from) { where.push('r.return_date >= ?'); args.push(params.from); }
  if (params.to) { where.push('r.return_date <= ?'); args.push(params.to); }
  if (params.q) {
    where.push('(r.return_no LIKE ? OR r.party_name LIKE ? OR i.invoice_no LIKE ? OR p.purchase_no LIKE ?)');
    const q = `%${params.q}%`; args.push(q, q, q, q);
  }
  const whereSql = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const page = Math.max(1, Number(params.page || 1));
  const limit = Math.min(100, Math.max(1, Number(params.limit || 20)));
  const total = (db.prepare(`SELECT COUNT(*) as c FROM returns r LEFT JOIN invoices i ON i.id = r.invoice_id LEFT JOIN purchases p ON p.id = r.purchase_id ${whereSql}`).get(...args) as any).c;
  const rows = db.prepare(`SELECT r.*, i.invoice_no, p.purchase_no FROM returns r
    LEFT JOIN invoices i ON i.id = r.invoice_id LEFT JOIN purchases p ON p.id = r.purchase_id
    ${whereSql} ORDER BY r.return_date DESC, r.id DESC LIMIT ? OFFSET ?`).all(...args, limit, (page - 1) * limit);
  return { rows, total, page, limit, pages: Math.ceil(total / limit) };
}
