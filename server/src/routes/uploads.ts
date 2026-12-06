import { Router } from 'express';
import multer from 'multer';
import path from 'path';
import crypto from 'crypto';
import { UPLOAD_DIR } from '../config';
import { authRequired, requirePerm } from '../auth';
import { ApiError, ah } from '../lib/http';

const router = Router();
router.use(authRequired);

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`);
  },
});
const ALLOWED = ['.png', '.jpg', '.jpeg', '.webp', '.svg'];
const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED.includes(ext)) return cb(new Error('Only PNG, JPG, WEBP or SVG files are allowed') as any);
    cb(null, true);
  },
});

router.post('/image', requirePerm('settings.write', 'products.write', 'expenses.write'), upload.single('file'), ah((req, res) => {
  if (!req.file) throw new ApiError(400, 'No file uploaded');
  res.status(201).json({ path: `/uploads/${req.file.filename}`, filename: req.file.filename });
}));

export default router;
