import { getDb } from '../db';
import { ApiError } from '../lib/http';
import { nextNumber } from '../lib/numbering';
import { AuthUser, writeAudit } from '../lib/audit';

export function recalcInvoice(id: number) {
  const db = getDb();
  const inv = db.prepare('SELECT grand_total, amount_paid, credited_amount FROM invoices WHERE id = ?').get(id) as any;
  if (!inv) return;
  const balance = inv.grand_total - inv.amount_paid - inv.credited_amount;
  const status = balance <= 0 ? 'paid' : (inv.amount_paid > 0 || inv.credited_amount > 0) ? 'partial' : 'unpaid';
  db.prepare('UPDATE invoices SET payment_status = ?, updated_at = datetime(\'now\') WHERE id = ?').run(status, id);
  return { balance, status };
}

export function recalcPurchase(id: number) {
  const db = getDb();
  const pur = db.prepare('SELECT grand_total, amount_paid, debited_amount FROM purchases WHERE id = ?').get(id) as any;
  if (!pur) return;
  const balance = pur.grand_total - pur.amount_paid - pur.debited_amount;
  const status = balance <= 0 ? 'paid' : (pur.amount_paid > 0 || pur.debited_amount > 0) ? 'partial' : 'unpaid';
  db.prepare('UPDATE purchases SET payment_status = ?, updated_at = datetime(\'now\') WHERE id = ?').run(status, id);
  return { balance, status };
}

export interface PaymentInput {
  party_type?: 'customer' | 'supplier';
  party_id?: number;
  invoice_id?: number | null;
  purchase_id?: number | null;
  amount: number;
  mode?: string;
  payment_date?: string;
  reference?: string | null;
  notes?: string | null;
  kind?: 'payment' | 'advance';
  date?: string;
}

const MODES = ['cash', 'upi', 'bank', 'cheque', 'card', 'credit', 'other'];

/** Must be called inside a transaction. */
export function insertPayment(payload: PaymentInput, user: AuthUser) {
  const db = getDb();
  const amount = Math.round(Number(payload.amount));
  if (!(amount > 0)) throw new ApiError(400, 'Payment amount must be greater than zero');
  const mode = String(payload.mode || 'cash').toLowerCase();
  if (!MODES.includes(mode)) throw new ApiError(400, 'Invalid payment mode');
  const date = payload.payment_date || payload.date || new Date().toISOString().slice(0, 10);

  let partyType = payload.party_type;
  let partyId = payload.party_id;
  let invoiceId: number | null = payload.invoice_id || null;
  let purchaseId: number | null = payload.purchase_id || null;
  let partyName = '';
  let kind: 'payment' | 'advance' = payload.kind || 'payment';

  if (invoiceId) {
    const inv = db.prepare('SELECT * FROM invoices WHERE id = ?').get(invoiceId) as any;
    if (!inv) throw new ApiError(404, 'Invoice not found');
    if (inv.status !== 'finalized') throw new ApiError(409, `Payments can only be recorded against finalized invoices (this one is ${inv.status}).`);
    const balance = inv.grand_total - inv.amount_paid - inv.credited_amount;
    if (amount > balance) throw new ApiError(400, `Payment exceeds outstanding balance of ₹${(balance / 100).toFixed(2)}.`);
    partyType = 'customer'; partyId = inv.customer_id; partyName = inv.customer_name; purchaseId = null;
  } else if (purchaseId) {
    const pur = db.prepare('SELECT * FROM purchases WHERE id = ?').get(purchaseId) as any;
    if (!pur) throw new ApiError(404, 'Purchase not found');
    if (pur.status !== 'finalized') throw new ApiError(409, 'Cannot pay a cancelled purchase.');
    const balance = pur.grand_total - pur.amount_paid - pur.debited_amount;
    if (amount > balance) throw new ApiError(400, `Payment exceeds outstanding balance of ₹${(balance / 100).toFixed(2)}.`);
    partyType = 'supplier'; partyId = pur.supplier_id; partyName = pur.supplier_name; invoiceId = null;
  } else {
    if (!partyType || !partyId) throw new ApiError(400, 'Select a customer/supplier or invoice for this payment');
    kind = 'advance';
  }

  const table = partyType === 'customer' ? 'customers' : 'suppliers';
  const party = db.prepare(`SELECT id, name, status FROM ${table} WHERE id = ?`).get(partyId) as any;
  if (!party) throw new ApiError(404, 'Party not found');
  if (party.status === 'archived') throw new ApiError(409, 'Cannot record payment for an archived party');
  if (!partyName) partyName = party.name;

  const receiptNo = nextNumber(partyType === 'customer' ? 'receipt' : 'payment', date);
  const info = db.prepare(`INSERT INTO payments
    (receipt_no, party_type, party_id, party_name, invoice_id, purchase_id, payment_date, amount, mode, reference, notes, kind, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
    receiptNo, partyType, partyId, partyName, invoiceId, purchaseId, date, amount, mode,
    payload.reference || null, payload.notes || null, kind, user.id
  );

  if (invoiceId) db.prepare('UPDATE invoices SET amount_paid = amount_paid + ?, updated_at = datetime(\'now\') WHERE id = ?').run(amount, invoiceId);
  if (purchaseId) db.prepare('UPDATE purchases SET amount_paid = amount_paid + ?, updated_at = datetime(\'now\') WHERE id = ?').run(amount, purchaseId);
  if (invoiceId) recalcInvoice(invoiceId);
  if (purchaseId) recalcPurchase(purchaseId);

  writeAudit(user, 'payment.create', 'payment', Number(info.lastInsertRowid),
    `${partyType === 'customer' ? 'Received' : 'Made'} payment ${receiptNo} of ₹${(amount / 100).toFixed(2)} ${partyType === 'customer' ? 'from' : 'to'} ${partyName}`,
    undefined, { receiptNo, amount, mode, invoiceId, purchaseId });

  return { id: Number(info.lastInsertRowid), receiptNo, partyName, partyType, amount };
}

export function createPayment(payload: PaymentInput, user: AuthUser) {
  const db = getDb();
  return db.transaction(() => insertPayment(payload, user))();
}

export function voidPayment(id: number, reason: string, user: AuthUser) {
  if (!reason || !reason.trim()) throw new ApiError(400, 'A reason is required to void a payment');
  const db = getDb();
  const payment = db.prepare('SELECT * FROM payments WHERE id = ?').get(id) as any;
  if (!payment) throw new ApiError(404, 'Payment not found');
  if (payment.voided_at) throw new ApiError(409, 'Payment is already voided');
  if (!payment.invoice_id && !payment.purchase_id && payment.kind === 'advance') {
    // advance: just void
  }
  const tx = db.transaction(() => {
    db.prepare('UPDATE payments SET voided_at = datetime(\'now\'), void_reason = ?, voided_by = ? WHERE id = ?').run(reason.trim(), user.id, id);
    if (payment.invoice_id) {
      db.prepare('UPDATE invoices SET amount_paid = MAX(amount_paid - ?, 0), updated_at = datetime(\'now\') WHERE id = ?').run(payment.amount, payment.invoice_id);
      recalcInvoice(payment.invoice_id);
    }
    if (payment.purchase_id) {
      db.prepare('UPDATE purchases SET amount_paid = MAX(amount_paid - ?, 0), updated_at = datetime(\'now\') WHERE id = ?').run(payment.amount, payment.purchase_id);
      recalcPurchase(payment.purchase_id);
    }
    writeAudit(user, 'payment.void', 'payment', id, `Voided payment ${payment.receipt_no} of ₹${(payment.amount / 100).toFixed(2)}`, payment, { reason });
  });
  tx();
  return { ok: true };
}
