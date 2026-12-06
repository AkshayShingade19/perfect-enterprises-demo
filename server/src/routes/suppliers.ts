import { Router } from 'express';
import ExcelJS from 'exceljs';
import { getDb } from '../db';
import { authRequired, requirePerm } from '../auth';
import { ApiError, ah, intParam } from '../lib/http';
import { writeAudit } from '../lib/audit';

const router = Router();
router.use(authRequired);

const OUTSTANDING = `(s.opening_balance
  + COALESCE((SELECT SUM(p.grand_total - p.debited_amount) FROM purchases p WHERE p.supplier_id = s.id AND p.status = 'finalized'), 0)
  - COALESCE((SELECT SUM(pm.amount) FROM payments pm WHERE pm.party_type = 'supplier' AND pm.party_id = s.id AND pm.voided_at IS NULL), 0))`;

function validateSupplier(body: any, existing?: any) {
  const name = body.name !== undefined ? String(body.name).trim() : existing?.name;
  if (!name) throw new ApiError(400, 'Supplier name is required');
  const gstin = body.gstin !== undefined ? String(body.gstin || '').trim().toUpperCase() : existing?.gstin;
  if (gstin && !/^[0-9A-Z]{15}$/.test(gstin)) throw new ApiError(400, 'GSTIN must be exactly 15 characters');
  return { name, gstin };
}

router.get('/', ah((req, res) => {
  const db = getDb();
  const where: string[] = [];
  const args: any[] = [];
  if (req.query.q) {
    where.push('(s.name LIKE ? OR s.company_name LIKE ? OR s.mobile LIKE ? OR s.gstin LIKE ? OR s.email LIKE ?)');
    const q = `%${req.query.q}%`; args.push(q, q, q, q, q);
  }
  if (req.query.status && req.query.status !== 'all') { where.push('s.status = ?'); args.push(req.query.status); }
  else { where.push("s.status != 'archived'"); }
  const whereSql = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const page = Math.max(1, Number(req.query.page || 1));
  const limit = Math.min(200, Math.max(1, Number(req.query.limit || 20)));
  const total = (db.prepare(`SELECT COUNT(*) as c FROM suppliers s ${whereSql}`).get(...args) as any).c;
  const rows = db.prepare(`SELECT s.*, ${OUTSTANDING} as outstanding,
      (SELECT COUNT(*) FROM purchases p WHERE p.supplier_id = s.id AND p.status = 'finalized') as purchase_count,
      (SELECT MAX(p.purchase_date) FROM purchases p WHERE p.supplier_id = s.id AND p.status = 'finalized') as last_purchase_date
    FROM suppliers s ${whereSql} ORDER BY s.name ASC LIMIT ? OFFSET ?`).all(...args, limit, (page - 1) * limit);
  const summary = db.prepare(`SELECT COUNT(*) as suppliers, COALESCE(SUM(${OUTSTANDING}),0) as outstanding FROM suppliers s WHERE s.status != 'archived'`).get();
  res.json({ rows, total, page, limit, pages: Math.ceil(total / limit), summary });
}));

router.get('/export', ah(async (_req, res) => {
  const rows = getDb().prepare(`SELECT s.*, ${OUTSTANDING} as outstanding FROM suppliers s WHERE s.status != 'archived' ORDER BY s.name`).all() as any[];
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Suppliers');
  ws.columns = [
    { header: 'Supplier Name', key: 'name', width: 28 }, { header: 'Company', key: 'company', width: 26 },
    { header: 'Mobile', key: 'mobile', width: 15 }, { header: 'Email', key: 'email', width: 28 },
    { header: 'GSTIN', key: 'gstin', width: 18 }, { header: 'Address', key: 'address', width: 40 },
    { header: 'City', key: 'city', width: 14 }, { header: 'State', key: 'state', width: 20 },
    { header: 'Opening Balance', key: 'opening', width: 15 }, { header: 'Outstanding', key: 'outstanding', width: 15 },
    { header: 'Status', key: 'status', width: 10 },
  ];
  rows.forEach((s) => ws.addRow({
    name: s.name, company: s.company_name, mobile: s.mobile, email: s.email, gstin: s.gstin, address: s.billing_address,
    city: s.city, state: s.state, opening: s.opening_balance / 100, outstanding: s.outstanding / 100, status: s.status,
  }));
  ws.getRow(1).font = { bold: true };
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', 'attachment; filename="suppliers.xlsx"');
  await wb.xlsx.write(res);
  res.end();
}));

router.get('/:id', ah((req, res) => {
  const id = intParam(req);
  const db = getDb();
  const supplier = db.prepare(`SELECT s.*, ${OUTSTANDING} as outstanding,
      (SELECT COUNT(*) FROM purchases p WHERE p.supplier_id = s.id AND p.status = 'finalized') as purchase_count,
      (SELECT COALESCE(SUM(p.grand_total),0) FROM purchases p WHERE p.supplier_id = s.id AND p.status = 'finalized') as total_purchases,
      (SELECT COALESCE(SUM(p.amount_paid),0) FROM purchases p WHERE p.supplier_id = s.id AND p.status = 'finalized') as total_paid,
      (SELECT COALESCE(SUM(pm.amount),0) FROM payments pm WHERE pm.party_type = 'supplier' AND pm.party_id = s.id AND pm.voided_at IS NULL) as total_payments
    FROM suppliers s WHERE s.id = ?`).get(id) as any;
  if (!supplier) throw new ApiError(404, 'Supplier not found');
  const purchases = db.prepare(`SELECT id, purchase_no, supplier_bill_no, purchase_date, due_date, grand_total, amount_paid, debited_amount,
      (grand_total - amount_paid - debited_amount) as balance, payment_status, status FROM purchases WHERE supplier_id = ? ORDER BY purchase_date DESC, id DESC`).all(id);
  const payments = db.prepare(`SELECT p.*, pu.purchase_no FROM payments p LEFT JOIN purchases pu ON pu.id = p.purchase_id
    WHERE p.party_type = 'supplier' AND p.party_id = ? AND p.voided_at IS NULL ORDER BY p.payment_date DESC, p.id DESC`).all(id);
  const returns = db.prepare("SELECT * FROM returns WHERE kind = 'purchase_return' AND party_id = ? ORDER BY return_date DESC").all(id);
  const entries: Array<{ date: string; type: string; ref: string; description: string; debit: number; credit: number; sort: number }> = [];
  if (Number(supplier.opening_balance) !== 0) entries.push({ date: supplier.created_at.slice(0, 10), type: 'Opening', ref: '—', description: 'Opening balance', debit: 0, credit: Math.max(supplier.opening_balance, 0), sort: 0 });
  for (const p of purchases as any[]) {
    if (p.status !== 'finalized') continue;
    entries.push({ date: p.purchase_date, type: 'Purchase', ref: p.purchase_no, description: `Purchase${p.supplier_bill_no ? ' · bill ' + p.supplier_bill_no : ''}`, debit: 0, credit: p.grand_total, sort: 1 });
  }
  for (const r of returns as any[]) entries.push({ date: r.return_date, type: 'Debit Note', ref: r.return_no, description: r.reason || 'Purchase return', debit: r.total, credit: 0, sort: 2 });
  for (const p of payments as any[]) entries.push({ date: p.payment_date, type: 'Payment', ref: p.receipt_no, description: `${p.mode.toUpperCase()}${p.reference ? ' · ' + p.reference : ''}${p.purchase_no ? ' · ' + p.purchase_no : ''}`, debit: p.amount, credit: 0, sort: 3 });
  entries.sort((a, b) => a.date.localeCompare(b.date) || a.sort - b.sort);
  let running = 0;
  const ledger = entries.map((e) => {
    running += e.credit - e.debit;
    return { date: e.date, type: e.type, ref: e.ref, description: e.description, debit: e.debit, credit: e.credit, balance: running };
  });
  res.json({ supplier, purchases, payments, returns, ledger });
}));

router.post('/', requirePerm('suppliers.write'), ah((req, res) => {
  const { name, gstin } = validateSupplier(req.body);
  const b = req.body;
  const db = getDb();
  const info = db.prepare(`INSERT INTO suppliers (name, company_name, mobile, email, gstin, billing_address, city, state, state_code, pincode,
    supplier_type, opening_balance, payment_terms_days, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
    name, b.company_name || null, b.mobile || null, b.email || null, gstin || null, b.billing_address || null,
    b.city || null, b.state || null, b.state_code || null, b.pincode || null, b.supplier_type || 'goods',
    Math.round(Number(b.opening_balance || 0)), Number(b.payment_terms_days ?? 15), b.notes || null
  );
  const id = Number(info.lastInsertRowid);
  writeAudit(req.user, 'supplier.create', 'supplier', id, `Created supplier ${name}`, undefined, req.body);
  res.status(201).json({ supplier: db.prepare('SELECT * FROM suppliers WHERE id = ?').get(id) });
}));

router.patch('/:id', requirePerm('suppliers.write'), ah((req, res) => {
  const id = intParam(req);
  const db = getDb();
  const existing = db.prepare('SELECT * FROM suppliers WHERE id = ?').get(id) as any;
  if (!existing) throw new ApiError(404, 'Supplier not found');
  const { name, gstin } = validateSupplier(req.body, existing);
  const b = req.body;
  db.prepare(`UPDATE suppliers SET name=?, company_name=?, mobile=?, email=?, gstin=?, billing_address=?, city=?, state=?, state_code=?,
    pincode=?, supplier_type=?, opening_balance=?, payment_terms_days=?, status=?, notes=?, updated_at=datetime('now') WHERE id=?`).run(
    name, b.company_name !== undefined ? b.company_name : existing.company_name,
    b.mobile !== undefined ? b.mobile : existing.mobile, b.email !== undefined ? b.email : existing.email,
    gstin !== undefined ? gstin || null : existing.gstin,
    b.billing_address !== undefined ? b.billing_address : existing.billing_address,
    b.city !== undefined ? b.city : existing.city, b.state !== undefined ? b.state : existing.state,
    b.state_code !== undefined ? b.state_code : existing.state_code, b.pincode !== undefined ? b.pincode : existing.pincode,
    b.supplier_type || existing.supplier_type,
    b.opening_balance !== undefined ? Math.round(Number(b.opening_balance)) : existing.opening_balance,
    b.payment_terms_days !== undefined ? Number(b.payment_terms_days) : existing.payment_terms_days,
    b.status || existing.status, b.notes !== undefined ? b.notes : existing.notes, id
  );
  const after = db.prepare('SELECT * FROM suppliers WHERE id = ?').get(id);
  writeAudit(req.user, 'supplier.update', 'supplier', id, `Updated supplier ${name}`, existing, after);
  res.json({ supplier: after });
}));

router.delete('/:id', requirePerm('suppliers.write'), ah((req, res) => {
  const id = intParam(req);
  const db = getDb();
  const s = db.prepare('SELECT * FROM suppliers WHERE id = ?').get(id) as any;
  if (!s) throw new ApiError(404, 'Supplier not found');
  const used = (db.prepare('SELECT COUNT(*) as c FROM purchases WHERE supplier_id = ?').get(id) as any).c +
    (db.prepare("SELECT COUNT(*) as c FROM payments WHERE party_type = 'supplier' AND party_id = ?").get(id) as any).c;
  if (used > 0) {
    db.prepare("UPDATE suppliers SET status = 'archived', updated_at = datetime('now') WHERE id = ?").run(id);
    writeAudit(req.user, 'supplier.archive', 'supplier', id, `Archived supplier ${s.name}`);
    return res.json({ archived: true, message: 'Supplier has transaction history and was archived instead of deleted.' });
  }
  db.prepare('DELETE FROM suppliers WHERE id = ?').run(id);
  writeAudit(req.user, 'supplier.delete', 'supplier', id, `Deleted supplier ${s.name}`, s);
  res.json({ deleted: true });
}));

export default router;
