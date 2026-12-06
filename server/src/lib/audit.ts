import { getDb } from '../db';

export interface AuthUser {
  id: number;
  name: string;
  email: string;
  role: 'admin' | 'owner' | 'accountant' | 'billing_operator' | 'inventory_manager';
}

export function writeAudit(
  user: AuthUser | null | undefined,
  action: string,
  entityType: string,
  entityId: string | number | null,
  summary: string,
  before?: unknown,
  after?: unknown
) {
  try {
    getDb().prepare(`INSERT INTO audit_logs (user_id, user_name, action, entity_type, entity_id, summary, before_json, after_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(
      user?.id ?? null,
      user?.name ?? 'system',
      action,
      entityType,
      entityId === null || entityId === undefined ? null : String(entityId),
      summary,
      before === undefined ? null : JSON.stringify(before),
      after === undefined ? null : JSON.stringify(after)
    );
  } catch (e) {
    console.error('Audit log failed', e);
  }
}
