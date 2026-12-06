import { Router } from 'express';
import ExcelJS from 'exceljs';
import { getDb } from '../db';
import { authRequired, requirePerm } from '../auth';
import { ApiError, ah, intParam } from '../lib/http';
import { writeAudit } from '../lib/audit';

const router = Router();
router.use(authRequired);

const OUTSTANDING = `(c.opening_balance
  + COALESCE((SELECT SUM(i.grand_total - i.credited_amount) FROM invoices i WHERE i.customer_id = c.id AND i.status = 'finalized'), 0)
  - COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.party_type = 'customer' AND p.party_id = c.id AND p.voided_at IS NULL), 0))`;

function validateCustomer(body: any, existing?: any) {
  const name = body.name !== undefined ? String(body.name).trim() : existing?.name;
  if (!name) throw new ApiError(400, 'Customer name is required');
  const gstin = body.gstin !== undefined ? String(body.gstin || '').trim().toUpperCase() : existing?.gstin;
  if (gstin && !/^[0-9A-Z]{15}$/.test(gstin)) throw new ApiError(400, 'GSTIN must be exactly 15 characters (letters and digits)');
  if (body.credit_limit !== undefined && Number(body.credit_limit) < 0) throw new ApiError(400, 'Credit limit cannot be negative');
  if (body.opening_balance !== undefined && !Number.isFinite(Number(body.opening_balance))) throw new ApiError(400, 'Invalid opening balance');
  return { name, gstin };
}

router.get('/', ah((req, res) => {
  const db = getDb();
  const where: string[] = [];
  const args: any[] = [];
  if (req.query.q) {
    where.push('(c.name LIKE ? OR c.company_name LIKE ? OR c.mobile LIKE ? OR c.gstin LIKE ? OR c.email LIKE ?)');
    const q = `%${req.query.q}%`; args.push(q, q, q, q, q);
  }
  if (req.query.status && req.query.status !== 'all') { where.push('c.status = ?'); args.push(req.query.status); }
  else { where.push("c.status != 'archived'"); }
  if (req.query.outstanding === '1') where.push(`${OUTSTANDING} > 0`);
  const whereSql = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const page = Math.max(1, Number(req.query.page || 1));
  const limit = Math.min(200, Math.max(1, Number(req.query.limit || 20)));
  const total = (db.prepare(`SELECT COUNT(*) as c FROM customers c ${whereSql}`).get(...args) as any).c;
  const rows = db.prepare(`SELECT c.*, ${OUTSTANDING} as outstanding,
      (SELECT COUNT(*) FROM invoices i WHERE i.customer_id = c.id AND i.status = 'finalized') as invoice_count,
      (SELECT MAX(i.invoice_date) FROM invoices i WHERE i.customer_id = c.id AND i.status = 'finalized') as last_invoice_date
    FROM customers c ${whereSql} ORDER BY c.name ASC LIMIT ? OFFSET ?`).all(...args, limit, (page - 1) * limit);
  const summary = db.prepare(`SELECT COUNT(*) as customers, COALESCE(SUM(${OUTSTANDING}),0) as outstanding,
      SUM(CASE WHEN ${OUTSTANDING} > 0 THEN 1 ELSE 0 END) as with_dues FROM customers c WHERE c.status != 'archived'`).get();
  res.json({ rows, total, page, limit, pages: Math.ceil(total / limit), summary });
}));

router.get('/export', ah(async (_req, res) => {
  const rows = getDb().prepare(`SELECT c.*, ${OUTSTANDING} as outstanding FROM customers c WHERE c.status != 'archived' ORDER BY c.name`).all() as any[];
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Customers');
  ws.columns = [
    { header: 'Customer Name', key: 'name', width: 28 }, { header: 'Company', key: 'company', width: 26 },
    { header: 'Mobile', key: 'mobile', width: 15 }, { header: 'Email', key: 'email', width: 28 },
    { header: 'GSTIN', key: 'gstin', width: 18 }, { header: 'Billing Address', key: 'billing', width: 40 },
    { header: 'City', key: 'city', width: 14 }, { header: 'State', key: 'state', width: 20 },
    { header: 'State Code', key: 'state_code', width: 10 }, { header: 'Type', key: 'type', width: 12 },
    { header: 'Opening Balance', key: 'opening', width: 15 }, { header: 'Credit Limit', key: 'credit', width: 14 },
    { header: 'Outstanding', key: 'outstanding', width: 15 }, { header: 'Status', key: 'status', width: 10 },
  ];
  rows.forEach((c) => ws.addRow({
    name: c.name, company: c.company_name, mobile: c.mobile, email: c.email, gstin: c.gstin, billing: c.billing_address,
    city: c.city, state: c.state, state_code: c.state_code, type: c.customer_type, opening: c.opening_balance / 100,
    credit: c.credit_limit / 100, outstanding: c.outstanding / 100, status: c.status,
  }));
  ws.getRow(1).font = { bold: true };
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', 'attachment; filename="customers.xlsx"');
  await wb.xlsx.write(res);
  res.end();
}));

router.get('/:id', ah((req, res) => {
  const id = intParam(req);
  const db = getDb();
  const customer = db.prepare(`SELECT c.*, ${OUTSTANDING} as outstanding,
      (SELECT COUNT(*) FROM invoices i WHERE i.customer_id = c.id AND i.status = 'finalized') as invoice_count,
      (SELECT COALESCE(SUM(i.grand_total),0) FROM invoices i WHERE i.customer_id = c.id AND i.status = 'finalized') as total_sales,
      (SELECT COALESCE(SUM(i.taxable_amount),0) FROM invoices i WHERE i.customer_id = c.id AND i.status = 'finalized') as total_taxable,
      (SELECT COALESCE(SUM(i.amount_paid),0) FROM invoices i WHERE i.customer_id = c.id AND i.status = 'finalized') as total_paid,
      (SELECT COALESCE(SUM(i.credited_amount),0) FROM invoices i WHERE i.customer_id = c.id) as total_credited,
      (SELECT COALESCE(SUM(p.amount),0) FROM payments p WHERE p.party_type = 'customer' AND p.party_id = c.id AND p.voided_at IS NULL) as total_received
    FROM customers c WHERE c.id = ?`).get(id) as any;
  if (!customer) throw new ApiError(404, 'Customer not found');
  const invoices = db.prepare(`SELECT id, invoice_no, invoice_date, due_date, grand_total, amount_paid, credited_amount,
      (grand_total - amount_paid - credited_amount) as balance, payment_status, status FROM invoices WHERE customer_id = ? ORDER BY invoice_date DESC, id DESC`).all(id);
  const payments = db.prepare(`SELECT p.*, i.invoice_no FROM payments p LEFT JOIN invoices i ON i.id = p.invoice_id
    WHERE p.party_type = 'customer' AND p.party_id = ? AND p.voided_at IS NULL ORDER BY p.payment_date DESC, p.id DESC`).all(id);
  const returns = db.prepare('SELECT * FROM returns WHERE kind = \'sales_return\' AND party_id = ? ORDER BY return_date DESC').all(id);
  type LedgerRow = { date: string; type: string; ref: string; description: string; debit: number; credit: number; balance: number };
  const entries: Array<{ date: string; type: string; ref: string; description: string; debit: number; credit: number; sort: number }> = [];
  if (Number(customer.opening_balance) !== 0) {
    entries.push({ date: customer.created_at.slice(0, 10), type: 'Opening', ref: '—', description: 'Opening balance', debit: Math.max(customer.opening_balance, 0), credit: Math.max(-customer.opening_balance, 0), sort: 0 });
  }
  for (const inv of invoices as any[]) {
    if (inv.status !== 'finalized') continue;
    entries.push({ date: inv.invoice_date, type: 'Invoice', ref: inv.invoice_no, description: `Sales invoice${inv.due_date ? ` (due ${inv.due_date})` : ''}`, debit: inv.grand_total, credit: 0, sort: 1 });
  }
  for (const ret of returns as any[]) entries.push({ date: ret.return_date, type: 'Credit Note', ref: ret.return_no, description: ret.reason || 'Sales return', debit: 0, credit: ret.total, sort: 2 });
  for (const pay of payments as any[]) entries.push({ date: pay.payment_date, type: 'Payment', ref: pay.receipt_no, description: `${pay.mode.toUpperCase()}${pay.reference ? ' · ' + pay.reference : ''}${pay.invoice_no ? ' · ' + pay.invoice_no : ' · On account'}`, debit: 0, credit: pay.amount, sort: 3 });
  entries.sort((a, b) => a.date.localeCompare(b.date) || a.sort - b.sort);
  let running = 0;
  const ledger: LedgerRow[] = entries.map((e) => {
    running += e.debit - e.credit;
    return { date: e.date, type: e.type, ref: e.ref, description: e.description, debit: e.debit, credit: e.credit, balance: running };
  });
  res.json({ customer, invoices, payments, returns, ledger });
}));

router.post('/', requirePerm('customers.write'), ah((req, res) => {
  const { name, gstin } = validateCustomer(req.body);
  const b = req.body;
  const db = getDb();
  const info = db.prepare(`INSERT INTO customers (name, company_name, mobile, email, gstin, billing_address, shipping_address, city, state, state_code,
    pincode, customer_type, opening_balance, credit_limit, payment_terms_days, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
    name, b.company_name || null, b.mobile || null, b.email || null, gstin || null, b.billing_address || null,
    b.shipping_address || b.billing_address || null, b.city || null, b.state || null, b.state_code || null, b.pincode || null,
    b.customer_type || 'retail', Math.round(Number(b.opening_balance || 0)), Math.round(Number(b.credit_limit || 0)),
    Number(b.payment_terms_days ?? 15), b.notes || null
  );
  const id = Number(info.lastInsertRowid);
  writeAudit(req.user, 'customer.create', 'customer', id, `Created customer ${name}`, undefined, req.body);
  res.status(201).json({ customer: db.prepare('SELECT * FROM customers WHERE id = ?').get(id) });
}));

router.patch('/:id', requirePerm('customers.write'), ah((req, res) => {
  const id = intParam(req);
  const db = getDb();
  const existing = db.prepare('SELECT * FROM customers WHERE id = ?').get(id) as any;
  if (!existing) throw new ApiError(404, 'Customer not found');
  const { name, gstin } = validateCustomer(req.body, existing);
  const b = req.body;
  db.prepare(`UPDATE customers SET name=?, company_name=?, mobile=?, email=?, gstin=?, billing_address=?, shipping_address=?, city=?, state=?,
    state_code=?, pincode=?, customer_type=?, opening_balance=?, credit_limit=?, payment_terms_days=?, status=?, notes=?, updated_at=datetime('now')
    WHERE id=?`).run(
    name, b.company_name !== undefined ? b.company_name : existing.company_name,
    b.mobile !== undefined ? b.mobile : existing.mobile, b.email !== undefined ? b.email : existing.email,
    gstin !== undefined ? gstin || null : existing.gstin,
    b.billing_address !== undefined ? b.billing_address : existing.billing_address,
    b.shipping_address !== undefined ? b.shipping_address : existing.shipping_address,
    b.city !== undefined ? b.city : existing.city, b.state !== undefined ? b.state : existing.state,
    b.state_code !== undefined ? b.state_code : existing.state_code, b.pincode !== undefined ? b.pincode : existing.pincode,
    b.customer_type || existing.customer_type,
    b.opening_balance !== undefined ? Math.round(Number(b.opening_balance)) : existing.opening_balance,
    b.credit_limit !== undefined ? Math.round(Number(b.credit_limit)) : existing.credit_limit,
    b.payment_terms_days !== undefined ? Number(b.payment_terms_days) : existing.payment_terms_days,
    b.status || existing.status, b.notes !== undefined ? b.notes : existing.notes, id
  );
  const after = db.prepare('SELECT * FROM customers WHERE id = ?').get(id);
  writeAudit(req.user, 'customer.update', 'customer', id, `Updated customer ${name}`, existing, after);
  res.json({ customer: after });
}));

router.delete('/:id', requirePerm('customers.write'), ah((req, res) => {
  const id = intParam(req);
  const db = getDb();
  const c = db.prepare('SELECT * FROM customers WHERE id = ?').get(id) as any;
  if (!c) throw new ApiError(404, 'Customer not found');
  const used = (db.prepare('SELECT COUNT(*) as c FROM invoices WHERE customer_id = ?').get(id) as any).c +
    (db.prepare("SELECT COUNT(*) as c FROM payments WHERE party_type = 'customer' AND party_id = ?").get(id) as any).c;
  if (used > 0) {
    db.prepare("UPDATE customers SET status = 'archived', updated_at = datetime('now') WHERE id = ?").run(id);
    writeAudit(req.user, 'customer.archive', 'customer', id, `Archived customer ${c.name}`);
    return res.json({ archived: true, message: 'Customer has transaction history and was archived instead of deleted.' });
  }
  db.prepare('DELETE FROM customers WHERE id = ?').run(id);
  writeAudit(req.user, 'customer.delete', 'customer', id, `Deleted customer ${c.name}`, c);
  res.json({ deleted: true });
}));

export default router;
