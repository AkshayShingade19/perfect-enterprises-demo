import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { getDb } from '../db';
import { authRequired, requirePerm } from '../auth';
import { ApiError, ah, intParam, parse } from '../lib/http';
import { writeAudit } from '../lib/audit';
import { permissionsForRole, ROLE_LABELS } from '../lib/permissions';

const router = Router();
router.use(authRequired);

const ROLES = ['admin', 'owner', 'accountant', 'billing_operator', 'inventory_manager'] as const;
const userSchema = z.object({
  name: z.string().min(2),
  email: z.string().email(),
  password: z.string().min(8).optional(),
  role: z.enum(ROLES),
  phone: z.string().optional().nullable(),
});

router.get('/', requirePerm('users.manage'), ah((req, res) => {
  const rows = getDb().prepare('SELECT id, name, email, role, phone, active, created_at, last_login_at FROM users ORDER BY id').all();
  res.json({ users: rows, roles: ROLE_LABELS });
}));

router.post('/', requirePerm('users.manage'), ah((req, res) => {
  const body = parse(userSchema, req.body);
  if (!body.password) throw new ApiError(400, 'Password is required for a new user');
  if (!/[A-Za-z]/.test(body.password) || !/[0-9]/.test(body.password)) throw new ApiError(400, 'Password must contain letters and numbers');
  const db = getDb();
  const info = db.prepare('INSERT INTO users (name, email, password_hash, role, phone) VALUES (?, ?, ?, ?, ?)')
    .run(body.name.trim(), body.email.trim().toLowerCase(), bcrypt.hashSync(body.password, 10), body.role, body.phone || null);
  const id = Number(info.lastInsertRowid);
  writeAudit(req.user, 'user.create', 'user', id, `Created user ${body.email} (${ROLE_LABELS[body.role]})`);
  res.status(201).json({ user: db.prepare('SELECT id, name, email, role, phone, active, created_at FROM users WHERE id = ?').get(id) });
}));

router.patch('/:id', requirePerm('users.manage'), ah((req, res) => {
  const id = intParam(req);
  const db = getDb();
  const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as any;
  if (!existing) throw new ApiError(404, 'User not found');
  const body = parse(userSchema.partial().extend({ active: z.boolean().optional() }), req.body);
  if (id === req.user!.id && body.active === false) throw new ApiError(400, 'You cannot deactivate your own account');
  if (existing.role === 'admin' && body.role && body.role !== 'admin') {
    const admins = (db.prepare("SELECT COUNT(*) as c FROM users WHERE role = 'admin' AND active = 1").get() as any).c;
    if (admins <= 1) throw new ApiError(400, 'At least one active administrator is required');
  }
  if (existing.role === 'admin' && body.active === false) {
    const admins = (db.prepare("SELECT COUNT(*) as c FROM users WHERE role = 'admin' AND active = 1").get() as any).c;
    if (admins <= 1) throw new ApiError(400, 'At least one active administrator is required');
  }
  db.prepare(`UPDATE users SET name = ?, email = ?, role = ?, phone = ?, active = ?, updated_at = datetime('now') WHERE id = ?`).run(
    body.name ?? existing.name, body.email ?? existing.email, body.role ?? existing.role,
    body.phone !== undefined ? body.phone : existing.phone, body.active === undefined ? existing.active : (body.active ? 1 : 0), id
  );
  const after = db.prepare('SELECT id, name, email, role, phone, active FROM users WHERE id = ?').get(id);
  writeAudit(req.user, 'user.update', 'user', id, `Updated user ${existing.email}`, existing, after);
  res.json({ user: after });
}));

router.post('/:id/reset-password', requirePerm('users.manage'), ah((req, res) => {
  const id = intParam(req);
  const { password } = parse(z.object({ password: z.string().min(8) }), req.body);
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) throw new ApiError(400, 'Password must contain letters and numbers');
  const db = getDb();
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as any;
  if (!user) throw new ApiError(404, 'User not found');
  db.prepare("UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?").run(bcrypt.hashSync(password, 10), id);
  writeAudit(req.user, 'user.reset_password', 'user', id, `Reset password for ${user.email}`);
  res.json({ ok: true });
}));

router.get('/roles/permissions', requirePerm('users.manage', 'settings.view'), ah((_req, res) => {
  res.json({
    roles: ROLES.map((r) => ({ role: r, label: ROLE_LABELS[r], permissions: permissionsForRole(r) })),
  });
}));

router.get('/audit-logs', requirePerm('audit.view'), ah((req, res) => {
  const db = getDb();
  const page = Math.max(1, Number(req.query.page || 1));
  const limit = Math.min(100, Math.max(1, Number(req.query.limit || 30)));
  const where: string[] = [];
  const args: any[] = [];
  if (req.query.q) { where.push('(action LIKE ? OR entity_type LIKE ? OR summary LIKE ? OR user_name LIKE ?)'); const q = `%${req.query.q}%`; args.push(q, q, q, q); }
  if (req.query.entity_type) { where.push('entity_type = ?'); args.push(req.query.entity_type); }
  if (req.query.from) { where.push('date(created_at) >= ?'); args.push(req.query.from); }
  if (req.query.to) { where.push('date(created_at) <= ?'); args.push(req.query.to); }
  const whereSql = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const total = (db.prepare(`SELECT COUNT(*) as c FROM audit_logs ${whereSql}`).get(...args) as any).c;
  const rows = db.prepare(`SELECT * FROM audit_logs ${whereSql} ORDER BY id DESC LIMIT ? OFFSET ?`).all(...args, limit, (page - 1) * limit);
  res.json({ rows, total, page, limit, pages: Math.ceil(total / limit) });
}));

router.get('/login-activity', requirePerm('audit.view'), ah((req, res) => {
  const rows = getDb().prepare(`SELECT la.*, u.name FROM login_activity la LEFT JOIN users u ON u.id = la.user_id ORDER BY la.id DESC LIMIT 100`).all();
  res.json({ rows });
}));

export default router;
