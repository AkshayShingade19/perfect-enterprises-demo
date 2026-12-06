import { getDb } from '../db';
import { ApiError } from '../lib/http';
import { AuthUser, writeAudit } from '../lib/audit';
import { nextNumber } from '../lib/numbering';
import { isDateString, todayISO } from '../lib/dates';

export const EXPENSE_CATEGORIES = [
  'Rent', 'Electricity', 'Transportation', 'Salary', 'Maintenance', 'Office Expenses',
  'Manufacturing Expenses', 'Packaging', 'Other Expenses',
];

export function createExpense(payload: any, user: AuthUser) {
  const db = getDb();
  const date = isDateString(payload.expense_date) ? payload.expense_date : todayISO();
  const amount = Math.round(Number(payload.amount));
  if (!(amount > 0)) throw new ApiError(400, 'Expense amount must be greater than zero');
  if (!payload.category?.trim()) throw new ApiError(400, 'Expense category is required');
  const no = nextNumber('expense', date);
  const info = db.prepare(`INSERT INTO expenses (expense_no, expense_date, category, amount, payment_mode, reference, vendor, description, receipt_path, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
    no, date, payload.category.trim(), amount, payload.payment_mode || 'cash', payload.reference || null,
    payload.vendor || null, payload.description || null, payload.receipt_path || null, user.id
  );
  const id = Number(info.lastInsertRowid);
  writeAudit(user, 'expense.create', 'expense', id, `Recorded expense ${no} (${payload.category}) — ₹${(amount / 100).toFixed(2)}`, undefined, payload);
  return db.prepare('SELECT * FROM expenses WHERE id = ?').get(id);
}

export function updateExpense(id: number, payload: any, user: AuthUser) {
  const db = getDb();
  const existing = db.prepare('SELECT * FROM expenses WHERE id = ?').get(id) as any;
  if (!existing) throw new ApiError(404, 'Expense not found');
  if (existing.status === 'void') throw new ApiError(409, 'Void expenses cannot be edited');
  const amount = Math.round(Number(payload.amount ?? existing.amount));
  if (!(amount > 0)) throw new ApiError(400, 'Expense amount must be greater than zero');
  const date = payload.expense_date && isDateString(payload.expense_date) ? payload.expense_date : existing.expense_date;
  db.prepare(`UPDATE expenses SET expense_date = ?, category = ?, amount = ?, payment_mode = ?, reference = ?, vendor = ?, description = ?,
    receipt_path = COALESCE(?, receipt_path), updated_at = datetime('now') WHERE id = ?`).run(
    date, payload.category?.trim() || existing.category, amount, payload.payment_mode || existing.payment_mode,
    payload.reference ?? existing.reference, payload.vendor ?? existing.vendor, payload.description ?? existing.description,
    payload.receipt_path || null, id
  );
  const after = db.prepare('SELECT * FROM expenses WHERE id = ?').get(id);
  writeAudit(user, 'expense.update', 'expense', id, `Updated expense ${existing.expense_no}`, existing, after);
  return after;
}

export function voidExpense(id: number, reason: string, user: AuthUser) {
  if (!reason || reason.trim().length < 3) throw new ApiError(400, 'A reason is required to void an expense');
  const db = getDb();
  const existing = db.prepare('SELECT * FROM expenses WHERE id = ?').get(id) as any;
  if (!existing) throw new ApiError(404, 'Expense not found');
  if (existing.status === 'void') throw new ApiError(409, 'Expense is already void');
  db.prepare('UPDATE expenses SET status = \'void\', void_reason = ?, voided_at = datetime(\'now\'), updated_at = datetime(\'now\') WHERE id = ?').run(reason.trim(), id);
  writeAudit(user, 'expense.void', 'expense', id, `Voided expense ${existing.expense_no}: ${reason}`, existing, { status: 'void' });
  return { ok: true };
}

export function expenseList(params: any) {
  const db = getDb();
  const where: string[] = [];
  const args: any[] = [];
  if (params.status && params.status !== 'all') { where.push('e.status = ?'); args.push(params.status); }
  if (params.category && params.category !== 'all') { where.push('e.category = ?'); args.push(params.category); }
  if (params.from) { where.push('e.expense_date >= ?'); args.push(params.from); }
  if (params.to) { where.push('e.expense_date <= ?'); args.push(params.to); }
  if (params.q) {
    where.push('(e.expense_no LIKE ? OR e.category LIKE ? OR e.vendor LIKE ? OR e.description LIKE ? OR e.reference LIKE ?)');
    const q = `%${params.q}%`; args.push(q, q, q, q, q);
  }
  const whereSql = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const page = Math.max(1, Number(params.page || 1));
  const limit = Math.min(100, Math.max(1, Number(params.limit || 20)));
  const total = (db.prepare(`SELECT COUNT(*) as c FROM expenses e ${whereSql}`).get(...args) as any).c;
  const rows = db.prepare(`SELECT e.*, u.name as created_by_name FROM expenses e LEFT JOIN users u ON u.id = e.created_by
    ${whereSql} ORDER BY e.expense_date DESC, e.id DESC LIMIT ? OFFSET ?`).all(...args, limit, (page - 1) * limit);
  const summary = db.prepare(`SELECT COALESCE(SUM(CASE WHEN e.status = 'active' THEN e.amount ELSE 0 END),0) as total FROM expenses e ${whereSql}`).get(...args) as any;
  return { rows, total, page, limit, pages: Math.ceil(total / limit), summary };
}
