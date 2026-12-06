import { Router } from 'express';
import multer from 'multer';
import fs from 'fs';
import path from 'path';
import { BACKUP_DIR } from '../config';
import { authRequired, requirePerm } from '../auth';
import { ApiError, ah } from '../lib/http';
import { writeAudit } from '../lib/audit';
import {
  BackupInfo,
  createBackup,
  deleteBackup,
  exportAllJson,
  listBackups,
  restoreBackup,
  validateBackup,
} from '../lib/backups';

const router = Router();
router.use(authRequired);

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 512 * 1024 * 1024 } });

function safeName(raw: string): string {
  const name = path.basename(String(raw || ''));
  if (!name.toLowerCase().endsWith('.db')) throw new ApiError(400, 'Invalid backup filename');
  return name;
}

function summary(backups: BackupInfo[]) {
  return {
    total: backups.length,
    manual: backups.filter((b) => b.kind === 'manual').length,
    auto: backups.filter((b) => b.kind === 'auto').length,
    safety: backups.filter((b) => b.kind === 'safety').length,
    upload: backups.filter((b) => b.kind === 'upload').length,
    size: backups.reduce((a, b) => a + b.size, 0),
    latest: backups[0]?.created_at || null,
  };
}

router.get('/', requirePerm('backup.manage'), ah((_req, res) => {
  const backups = listBackups();
  res.json({
    backups,
    summary: summary(backups),
    retention: { auto: 14, manual: 30 },
    schedule: { frequency: 'daily', time: 'on server start / every 6 hours', note: 'Automatic backups are created at most once per day and kept for 14 days.' },
  });
}));

router.get('/export/json', requirePerm('backup.manage'), ah((_req, res) => {
  const json = exportAllJson();
  const stamp = new Date().toISOString().slice(0, 10);
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Content-Disposition', `attachment; filename="perfect-enterprises-export-${stamp}.json"`);
  res.send(json);
}));

router.post('/', requirePerm('backup.manage'), ah((req, res) => {
  const backup = createBackup('manual');
  writeAudit(req.user, 'backup.create', 'backup', backup.filename, `Created manual backup ${backup.filename}`);
  res.status(201).json({ backup, backups: listBackups() });
}));

router.get('/:filename/download', requirePerm('backup.manage'), ah((req, res) => {
  const filename = safeName(req.params.filename);
  const full = path.join(BACKUP_DIR, filename);
  if (!fs.existsSync(full)) throw new ApiError(404, 'Backup not found');
  res.setHeader('Content-Type', 'application/vnd.sqlite3');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  fs.createReadStream(full).pipe(res);
}));

router.post('/:filename/restore', requirePerm('backup.manage'), ah((req, res) => {
  const filename = safeName(req.params.filename);
  const full = path.join(BACKUP_DIR, filename);
  if (!fs.existsSync(full)) throw new ApiError(404, 'Backup not found');
  const result = restoreBackup(full);
  writeAudit(req.user, 'backup.restore', 'backup', filename, `Restored database from ${filename} (safety backup ${result.safety})`);
  res.json({ ok: true, ...result, message: 'Database restored successfully. A safety backup of the previous database was created.' });
}));

router.post('/restore-upload', requirePerm('backup.manage'), upload.single('file'), ah((req, res) => {
  if (!req.file) throw new ApiError(400, 'Upload a .db SQLite backup file');
  if (!req.file.originalname.toLowerCase().endsWith('.db')) throw new ApiError(400, 'Only .db backup files can be restored');
  if (!fs.existsSync(BACKUP_DIR)) fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const filename = `upload-${stamp}.db`;
  const full = path.join(BACKUP_DIR, filename);
  fs.writeFileSync(full, req.file.buffer);
  const validation = validateBackup(full);
  if (!validation.ok) {
    try { fs.unlinkSync(full); } catch { /* ignore */ }
    throw new ApiError(400, `Invalid backup: ${validation.error}`);
  }
  const result = restoreBackup(full);
  writeAudit(req.user, 'backup.restore_upload', 'backup', filename, `Restored database from uploaded backup ${req.file.originalname}`);
  res.json({ ok: true, ...result, message: 'Uploaded backup validated and restored. A safety backup of the previous database was created.' });
}));

router.delete('/:filename', requirePerm('backup.manage'), ah((req, res) => {
  const filename = safeName(req.params.filename);
  try {
    deleteBackup(filename);
  } catch (e: any) {
    throw new ApiError(400, e?.message || 'Could not delete backup');
  }
  writeAudit(req.user, 'backup.delete', 'backup', filename, `Deleted backup ${filename}`);
  res.json({ ok: true });
}));

export default router;
