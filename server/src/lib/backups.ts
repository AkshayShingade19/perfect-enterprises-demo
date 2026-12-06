import fs from 'fs';
import path from 'path';
import Database from 'better-sqlite3';
import { BACKUP_DIR, DB_PATH } from '../config';
import { closeDb, getDb, reopenDb } from '../db';

const PREFIX = 'perfect-enterprises';

export interface BackupInfo { filename: string; size: number; created_at: string; kind: 'manual' | 'auto' | 'upload' | 'safety' }

export function listBackups(): BackupInfo[] {
  if (!fs.existsSync(BACKUP_DIR)) return [];
  return fs.readdirSync(BACKUP_DIR)
    .filter((f) => f.endsWith('.db'))
    .map((filename) => {
      const full = path.join(BACKUP_DIR, filename);
      const stat = fs.statSync(full);
      const kind: BackupInfo['kind'] = filename.startsWith('auto-') ? 'auto' : filename.startsWith('safety-') ? 'safety' : filename.startsWith('upload-') ? 'upload' : 'manual';
      return { filename, size: stat.size, created_at: stat.mtime.toISOString(), kind };
    })
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
}

export function createBackup(kind: 'manual' | 'auto' | 'safety' = 'manual'): BackupInfo {
  if (!fs.existsSync(BACKUP_DIR)) fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(now.getHours())}-${pad(now.getMinutes())}-${pad(now.getSeconds())}`;
  const prefix = kind === 'auto' ? 'auto-' : kind === 'safety' ? 'safety-' : '';
  const filename = `${prefix}${PREFIX}-${stamp}.db`;
  const dest = path.join(BACKUP_DIR, filename);
  getDb().exec(`VACUUM INTO '${dest.replace(/'/g, "''")}'`);
  const stat = fs.statSync(dest);
  return { filename, size: stat.size, created_at: stat.mtime.toISOString(), kind };
}

export function validateBackup(filePath: string): { ok: boolean; error?: string; tables?: number } {
  let check: Database.Database | null = null;
  try {
    if (!fs.existsSync(filePath)) return { ok: false, error: 'Backup file not found' };
    const header = Buffer.alloc(16);
    const fd = fs.openSync(filePath, 'r');
    fs.readSync(fd, header, 0, 16, 0);
    fs.closeSync(fd);
    if (header.toString('utf8', 0, 15) !== 'SQLite format 3') return { ok: false, error: 'File is not a valid SQLite database' };
    check = new Database(filePath, { readonly: true, fileMustExist: true });
    const tables = (check.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as any[]).map((t) => t.name);
    const required = ['users', 'company', 'invoices', 'invoice_items', 'purchases', 'products', 'customers', 'suppliers', 'payments'];
    const missing = required.filter((t) => !tables.includes(t));
    if (missing.length) return { ok: false, error: `Backup is missing required tables: ${missing.join(', ')}` };
    const integrity = check.pragma('integrity_check', { simple: true });
    if (integrity !== 'ok') return { ok: false, error: `Database integrity check failed: ${integrity}` };
    return { ok: true, tables: tables.length };
  } catch (e: any) {
    return { ok: false, error: e?.message || 'Invalid backup' };
  } finally {
    try { check?.close(); } catch { /* ignore */ }
  }
}

export function restoreBackup(filePath: string) {
  const validation = validateBackup(filePath);
  if (!validation.ok) throw new Error(validation.error || 'Invalid backup file');
  const safety = createBackup('safety');
  try {
    closeDb();
    fs.copyFileSync(filePath, DB_PATH);
    for (const suffix of ['-wal', '-shm']) {
      const f = DB_PATH + suffix;
      if (fs.existsSync(f)) fs.unlinkSync(f);
    }
    reopenDb();
    return { restored: path.basename(filePath), safety: safety.filename };
  } catch (e: any) {
    try { reopenDb(); } catch { /* ignore */ }
    throw new Error('Restore failed: ' + (e?.message || 'unknown error'));
  }
}

export function autoBackupIfDue() {
  try {
    const backups = listBackups().filter((b) => b.kind === 'auto');
    const last = backups[0];
    const dayMs = 24 * 60 * 60 * 1000;
    if (!last || Date.now() - new Date(last.created_at).getTime() > dayMs) {
      createBackup('auto');
      pruneBackups();
    }
  } catch (e) {
    console.error('Auto backup failed', e);
  }
}

export function pruneBackups(keepManual = 30, keepAuto = 14) {
  const backups = listBackups();
  for (const kind of ['auto', 'manual'] as const) {
    const list = backups.filter((b) => b.kind === kind);
    const keep = kind === 'auto' ? keepAuto : keepManual;
    for (const b of list.slice(keep)) {
      try { fs.unlinkSync(path.join(BACKUP_DIR, b.filename)); } catch { /* ignore */ }
    }
  }
}

export function deleteBackup(filename: string) {
  const safe = path.basename(filename);
  const full = path.join(BACKUP_DIR, safe);
  if (!fs.existsSync(full)) throw new Error('Backup not found');
  if (safe === path.basename(DB_PATH)) throw new Error('Cannot delete the live database');
  fs.unlinkSync(full);
}

export function exportAllJson(): string {
  const db = getDb();
  const tables = ['company', 'categories', 'products', 'customers', 'suppliers', 'invoices', 'invoice_items', 'purchases', 'purchase_items',
    'payments', 'returns', 'return_items', 'expenses', 'stock_movements', 'boms', 'bom_items', 'production_orders', 'production_consumption',
    'counters', 'settings_kv'];
  const data: any = { exported_at: new Date().toISOString(), application: 'Perfect Enterprises ERP', tables: {} };
  for (const table of tables) {
    try { data.tables[table] = db.prepare(`SELECT * FROM ${table}`).all(); } catch { data.tables[table] = []; }
  }
  data.tables.users = db.prepare('SELECT id, name, email, role, phone, active, created_at, last_login_at FROM users').all();
  data.tables.audit_logs = db.prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 5000').all();
  return JSON.stringify(data, null, 2);
}
