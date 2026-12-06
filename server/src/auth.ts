import { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { JWT_SECRET } from './config';
import { getDb } from './db';
import { ApiError } from './lib/http';
import { AuthUser, writeAudit } from './lib/audit';
import { hasPermission, Permission, permissionsForRole, Role } from './lib/permissions';

declare global {
  namespace Express {
    interface Request { user?: AuthUser }
  }
}

export function signToken(user: AuthUser): string {
  return jwt.sign({ sub: user.id, role: user.role, name: user.name, email: user.email }, JWT_SECRET, { expiresIn: '12h' });
}

export function safeUser(row: any): AuthUser & { permissions: Permission[]; active: number } {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role as Role,
    active: row.active,
    permissions: permissionsForRole(row.role),
  };
}

export function authRequired(req: Request, _res: Response, next: NextFunction) {
  try {
    let token = '';
    const header = req.headers.authorization;
    if (header?.startsWith('Bearer ')) token = header.slice(7);
    if (!token && req.cookies?.pe_token) token = req.cookies.pe_token;
    if (!token) throw new ApiError(401, 'Authentication required');
    const payload = jwt.verify(token, JWT_SECRET) as any;
    const user = getDb().prepare('SELECT id, name, email, role, active FROM users WHERE id = ?').get(payload.sub) as any;
    if (!user || !user.active) throw new ApiError(401, 'Account is inactive or no longer exists');
    req.user = { id: user.id, name: user.name, email: user.email, role: user.role };
    next();
  } catch (e) {
    if (e instanceof ApiError) return next(e);
    return next(new ApiError(401, 'Session expired. Please sign in again.'));
  }
}

export function requirePerm(...perms: Permission[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const user = req.user;
    if (!user) return next(new ApiError(401, 'Authentication required'));
    const ok = perms.some((p) => hasPermission(user.role, p));
    if (!ok) return next(new ApiError(403, 'You do not have permission to perform this action.'));
    next();
  };
}

export function recordLogin(req: Request, userId: number | null, email: string, success: boolean) {
  try {
    getDb().prepare('INSERT INTO login_activity (user_id, email, ip, user_agent, success) VALUES (?, ?, ?, ?, ?)')
      .run(userId, email, req.ip || '', String(req.headers['user-agent'] || '').slice(0, 250), success ? 1 : 0);
  } catch { /* ignore */ }
}

export function auditUser(req: Request) { return req.user; }

export { writeAudit };
