import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { getDb } from '../db';
import { authRequired, recordLogin, signToken, safeUser } from '../auth';
import { ApiError, ah, parse } from '../lib/http';
import { writeAudit } from '../lib/audit';
import { IS_PROD } from '../config';

const router = Router();
const attempts = new Map<string, { count: number; at: number }>();

const loginSchema = z.object({ email: z.string().email('Enter a valid email'), password: z.string().min(1, 'Password is required') });

router.post('/login', ah((req, res) => {
  const { email, password } = parse(loginSchema, req.body);
  const key = `${req.ip}:${email.toLowerCase()}`;
  const now = Date.now();
  const rec = attempts.get(key);
  if (rec && now - rec.at < 15 * 60 * 1000 && rec.count >= 8) {
    throw new ApiError(429, 'Too many failed attempts. Please try again after 15 minutes.');
  }
  const db = getDb();
  const user = db.prepare('SELECT * FROM users WHERE email = ? COLLATE NOCASE').get(email) as any;
  if (!user || !bcrypt.compareSync(password, user.password_hash)) {
    if (!rec || now - rec.at > 15 * 60 * 1000) attempts.set(key, { count: 1, at: now });
    else rec.count++;
    recordLogin(req, user?.id ?? null, email, false);
    throw new ApiError(401, 'Invalid email or password');
  }
  if (!user.active) {
    recordLogin(req, user.id, email, false);
    throw new ApiError(403, 'This account has been deactivated. Contact your administrator.');
  }
  attempts.delete(key);
  db.prepare("UPDATE users SET last_login_at = datetime('now') WHERE id = ?").run(user.id);
  recordLogin(req, user.id, email, true);
  writeAudit({ id: user.id, name: user.name, email: user.email, role: user.role }, 'auth.login', 'user', user.id, 'Signed in');
  const token = signToken({ id: user.id, name: user.name, email: user.email, role: user.role });
  res.cookie('pe_token', token, { httpOnly: true, sameSite: 'lax', secure: IS_PROD, maxAge: 12 * 60 * 60 * 1000, path: '/' });
  const company = db.prepare('SELECT * FROM company WHERE id = 1').get();
  res.json({ user: safeUser(user), token, company });
}));

router.post('/logout', (req, res) => {
  res.clearCookie('pe_token', { path: '/' });
  res.json({ ok: true });
});

router.get('/me', authRequired, ah((req, res) => {
  const db = getDb();
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user!.id) as any;
  if (!user) throw new ApiError(401, 'User not found');
  const company = db.prepare('SELECT * FROM company WHERE id = 1').get();
  res.json({ user: safeUser(user), company });
}));

router.post('/change-password', authRequired, ah((req, res) => {
  const schema = z.object({ current_password: z.string().min(1), new_password: z.string().min(8, 'New password must be at least 8 characters') });
  const { current_password, new_password } = parse(schema, req.body);
  if (!/[A-Za-z]/.test(new_password) || !/[0-9]/.test(new_password)) throw new ApiError(400, 'Password must contain at least one letter and one number');
  const db = getDb();
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user!.id) as any;
  if (!bcrypt.compareSync(current_password, user.password_hash)) throw new ApiError(400, 'Current password is incorrect');
  db.prepare("UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?").run(bcrypt.hashSync(new_password, 10), user.id);
  writeAudit(req.user, 'auth.password_change', 'user', user.id, 'Changed password');
  res.json({ ok: true });
}));

export default router;
