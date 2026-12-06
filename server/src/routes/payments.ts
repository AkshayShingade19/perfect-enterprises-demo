import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db';
import { authRequired, requirePerm } from '../auth';
import { ApiError, ah, intParam, parse } from '../lib/http';
import { createPayment, voidPayment } from '../services/payments';
import { streamReceiptPdf } from '../pdf/receipt';
import { amountInWords } from '../lib/money';

const router = Router();
router.use(authRequired);

const paymentSchema = z.object({
  party_type: z.enum(['customer', 'supplier']).optional(),
  party_id: z.number().int().positive().optional(),
  invoice_id: z.number().int().positive().nullable().optional(),
  purchase_id: z.number().int().positive().nullable().optional(),
  amount: z.number().int().positive(),
  mode: z.string().optional(),
  payment_date: z.string().optional(),
  reference: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
  kind: z.enum(['payment', 'advance']).optional(),
});

router.get('/', requirePerm('payments.view', 'invoices.view'), ah((req, res) => {
  const db = getDb();
  const where: string[] = ['p.voided_at IS NULL'];
  const args: any[] = [];
  if (req.query.party_type && req.query.party_type !== 'all') { where.push('p.party_type = ?'); args.push(req.query.party_type); }
  if (req.query.party_id) { where.push('p.party_id = ?'); args.push(Number(req.query.party_id)); }
  if (req.query.mode && req.query.mode !== 'all') { where.push('p.mode = ?'); args.push(req.query.mode); }
  if (req.query.from) { where.push('p.payment_date >= ?'); args.push(req.query.from); }
  if (req.query.to) { where.push('p.payment_date <= ?'); args.push(req.query.to); }
  if (req.query.q) {
    where.push('(p.receipt_no LIKE ? OR p.party_name LIKE ? OR p.reference LIKE ? OR i.invoice_no LIKE ? OR pu.purchase_no LIKE ?)');
    const q = `%${req.query.q}%`; args.push(q, q, q, q, q);
  }
  if (req.query.include_void === '1') where.shift();
  const whereSql = 'WHERE ' + where.join(' AND ');
  const page = Math.max(1, Number(req.query.page || 1));
  const limit = Math.min(100, Math.max(1, Number(req.query.limit || 20)));
  const total = (db.prepare(`SELECT COUNT(*) as c FROM payments p LEFT JOIN invoices i ON i.id = p.invoice_id LEFT JOIN purchases pu ON pu.id = p.purchase_id ${whereSql}`).get(...args) as any).c;
  const rows = db.prepare(`SELECT p.*, i.invoice_no, pu.purchase_no, u.name as created_by_name
    FROM payments p LEFT JOIN invoices i ON i.id = p.invoice_id LEFT JOIN purchases pu ON pu.id = p.purchase_id
    LEFT JOIN users u ON u.id = p.created_by ${whereSql} ORDER BY p.payment_date DESC, p.id DESC LIMIT ? OFFSET ?`)
    .all(...args, limit, (page - 1) * limit);
  const summary = db.prepare(`SELECT COALESCE(SUM(CASE WHEN p.party_type='customer' AND p.voided_at IS NULL THEN p.amount ELSE 0 END),0) as received,
      COALESCE(SUM(CASE WHEN p.party_type='supplier' AND p.voided_at IS NULL THEN p.amount ELSE 0 END),0) as paid
    FROM payments p LEFT JOIN invoices i ON i.id = p.invoice_id LEFT JOIN purchases pu ON pu.id = p.purchase_id ${whereSql}`).get(...args) as any;
  res.json({ rows, total, page, limit, pages: Math.ceil(total / limit), summary });
}));

router.get('/open-invoices', ah((req, res) => {
  const db = getDb();
  const customerId = Number(req.query.customer_id);
  if (!customerId) throw new ApiError(400, 'customer_id is required');
  const rows = db.prepare(`SELECT id, invoice_no, invoice_date, due_date, grand_total, amount_paid, credited_amount,
      (grand_total - amount_paid - credited_amount) as balance, payment_status
    FROM invoices WHERE customer_id = ? AND status = 'finalized' AND (grand_total - amount_paid - credited_amount) > 0
    ORDER BY invoice_date, id`).all(customerId);
  res.json({ rows });
}));

router.get('/open-purchases', ah((req, res) => {
  const db = getDb();
  const supplierId = Number(req.query.supplier_id);
  if (!supplierId) throw new ApiError(400, 'supplier_id is required');
  const rows = db.prepare(`SELECT id, purchase_no, purchase_date, due_date, grand_total, amount_paid, debited_amount,
      (grand_total - amount_paid - debited_amount) as balance, payment_status
    FROM purchases WHERE supplier_id = ? AND status = 'finalized' AND (grand_total - amount_paid - debited_amount) > 0
    ORDER BY purchase_date, id`).all(supplierId);
  res.json({ rows });
}));

router.get('/:id', requirePerm('payments.view', 'invoices.view'), ah((req, res) => {
  const db = getDb();
  const payment = db.prepare(`SELECT p.*, i.invoice_no, pu.purchase_no, u.name as created_by_name,
      i.grand_total as invoice_total, pu.grand_total as purchase_total,
      CASE WHEN p.invoice_id IS NOT NULL THEN (i.grand_total - i.amount_paid - i.credited_amount)
           WHEN p.purchase_id IS NOT NULL THEN (pu.grand_total - pu.amount_paid - pu.debited_amount) ELSE NULL END as balance
    FROM payments p LEFT JOIN invoices i ON i.id = p.invoice_id LEFT JOIN purchases pu ON pu.id = p.purchase_id
    LEFT JOIN users u ON u.id = p.created_by WHERE p.id = ?`).get(intParam(req)) as any;
  if (!payment) throw new ApiError(404, 'Payment not found');
  payment.amount_in_words = amountInWords(payment.amount);
  res.json({ payment });
}));

router.get('/:id/pdf', requirePerm('payments.view', 'invoices.view'), ah((req, res) => {
  const db = getDb();
  const payment = db.prepare(`SELECT p.*, i.invoice_no, pu.purchase_no,
      CASE WHEN p.invoice_id IS NOT NULL THEN i.grand_total WHEN p.purchase_id IS NOT NULL THEN pu.grand_total ELSE NULL END as document_total,
      CASE WHEN p.invoice_id IS NOT NULL THEN (i.grand_total - i.amount_paid - i.credited_amount)
           WHEN p.purchase_id IS NOT NULL THEN (pu.grand_total - pu.amount_paid - pu.debited_amount) ELSE NULL END as balance
    FROM payments p LEFT JOIN invoices i ON i.id = p.invoice_id LEFT JOIN purchases pu ON pu.id = p.purchase_id WHERE p.id = ?`).get(intParam(req)) as any;
  if (!payment) throw new ApiError(404, 'Payment not found');
  const company = db.prepare('SELECT * FROM company WHERE id = 1').get();
  let party: any = null;
  if (payment.party_type === 'customer') party = db.prepare('SELECT * FROM customers WHERE id = ?').get(payment.party_id);
  else party = db.prepare('SELECT * FROM suppliers WHERE id = ?').get(payment.party_id);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `${req.query.download === '1' ? 'attachment' : 'inline'}; filename="${payment.receipt_no}.pdf"`);
  streamReceiptPdf({
    receipt_no: payment.receipt_no,
    date: payment.payment_date,
    party_label: payment.party_type === 'customer' ? 'Received From' : 'Paid To',
    party_name: payment.party_name,
    amount: payment.amount,
    amount_in_words: amountInWords(payment.amount),
    mode: payment.mode,
    reference: payment.reference,
    notes: payment.notes,
    against: payment.invoice_no || payment.purchase_no || null,
    party_address: party?.billing_address,
    party_gstin: party?.gstin,
    balance: payment.balance,
    document_total: payment.document_total,
  }, company, res);
}));

router.post('/', requirePerm('payments.write'), ah((req, res) => {
  const payload = parse(paymentSchema, req.body);
  const result = createPayment(payload as any, req.user!);
  res.status(201).json({ payment: result });
}));

router.post('/:id/void', requirePerm('payments.write'), ah((req, res) => {
  res.json(voidPayment(intParam(req), String(req.body?.reason || ''), req.user!));
}));

export default router;
