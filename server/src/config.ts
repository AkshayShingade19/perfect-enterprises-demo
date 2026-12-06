import path from 'path';
import fs from 'fs';

const ROOT = path.resolve(__dirname, '..');
export const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');
export const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
export const BACKUP_DIR = path.join(DATA_DIR, 'backups');
export const DB_PATH = process.env.DB_PATH || path.join(DATA_DIR, 'perfect-enterprises.db');
export const JWT_SECRET = process.env.JWT_SECRET || 'pe-erp-dev-secret-change-in-production';
export const PORT = Number(process.env.PORT || 3001);
export const CLIENT_ORIGIN = process.env.CLIENT_ORIGIN || 'http://localhost:5173';
export const IS_PROD = process.env.NODE_ENV === 'production';

for (const dir of [DATA_DIR, UPLOAD_DIR, BACKUP_DIR]) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}
