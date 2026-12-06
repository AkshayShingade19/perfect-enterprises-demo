import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db';
import { authRequired, requirePerm } from '../auth';
import { ApiError, ah, parse } from '../lib/http';
import { writeAudit } from '../lib/audit';
import { fyOf, todayISO } from '../lib/dates';
import { STATES } from '../lib/states';

const router = Router();
router.use(authRequired);

const BOOL_FIELDS = ['manufacturing_enabled', 'negative_stock_allowed', 'low_stock_alerts'];
const FORMAT_FIELDS = ['invoice_format', 'purchase_format', 'receipt_format', 'payment_format', 'credit_note_format', 'debit_note_format', 'expense_format', 'production_format'];
const ALLOWED = [
  'name', 'legal_name', 'logo_path', 'signature_path', 'gstin', 'pan', 'address1', 'address2', 'city', 'state', 'state_code', 'pincode',
  'phone', 'alt_phone', 'email', 'website', 'bank_name', 'bank_account_name', 'bank_account_number', 'bank_ifsc', 'bank_branch',
  'invoice_prefix', 'purchase_prefix', ...FORMAT_FIELDS, 'default_gst_rate', 'currency', 'fy_start_month', 'print_size',
  'invoice_terms', 'invoice_notes', 'manufacturing_enabled', 'negative_stock_allowed', 'low_stock_alerts', 'due_days', 'alert_prefs',
];

function previewNumber(company: any, formatKey: string, prefix: string): string {
  const db = getDb();
  const fy = fyOf(todayISO(), company.fy_start_month || 4);
  const row = db.prepare('SELECT value FROM counters WHERE doc_type = ? AND fy = ?').get(prefix === 'PUR' ? 'purchase' : 'invoice', fy) as any;
  const docType = prefix === 'PUR' ? 'purchase' : 'invoice';
  const actual = db.prepare('SELECT value FROM counters WHERE doc_type = ? AND fy = ?').get(docType, fy) as any;
  const next = (actual?.value || 0) + 1;
  const fmt = company[formatKey] || '{PREFIX}/{FY}/{SEQ:4}';
  const fyStart = Number(fy.slice(0, 4));
  const d = new Date();
  return fmt
    .replace(/\{PREFIX\}/g, company[prefix === 'PUR' ? 'purchase_prefix' : 'invoice_prefix'] || prefix)
    .replace(/\{FY\}/g, fy)
    .replace(/\{FY2\}/g, `${String(fyStart).slice(2)}-${String(fyStart + 1).slice(2)}`)
    .replace(/\{YYYY\}/g, String(d.getFullYear())).replace(/\{YY\}/g, String(d.getFullYear()).slice(2))
    .replace(/\{MM\}/g, String(d.getMonth() + 1).padStart(2, '0')).replace(/\{DD\}/g, String(d.getDate()).padStart(2, '0'))
    .replace(/\{SEQ:(\d+)\}/g, (_m: string, n: string) => String(next).padStart(Number(n), '0'))
    .replace(/\{SEQ\}/g, String(next)).replace(/\/+/g, '/').replace(/^\/|\/$/g, '');
  void row;
}

router.get('/', requirePerm('settings.view'), ah((_req, res) => {
  const db = getDb();
  const company = db.prepare('SELECT * FROM company WHERE id = 1').get() as any;
  company.next_numbers = {
    invoice: previewNumber(company, 'invoice_format', 'INV'),
    purchase: previewNumber(company, 'purchase_format', 'PUR'),
  };
  res.json({ company, states: STATES });
}));

router.patch('/', requirePerm('settings.write'), ah((req, res) => {
  const db = getDb();
  const existing = db.prepare('SELECT * FROM company WHERE id = 1').get() as any;
  const body = req.body || {};
  const updates: string[] = [];
  const args: any[] = [];

  for (const key of ALLOWED) {
    if (body[key] === undefined) continue;
    let value = body[key];
    if (BOOL_FIELDS.includes(key)) value = value ? 1 : 0;
    if (key === 'default_gst_rate') {
      value = Number(value);
      if (!(value >= 0 && value <= 50)) throw new ApiError(400, 'Default GST rate must be between 0 and 50');
    }
    if (key === 'fy_start_month') {
      value = Number(value);
      if (!(value >= 1 && value <= 12)) throw new ApiError(400, 'Financial year start month must be 1-12');
    }
    if (key === 'due_days') {
      value = Math.max(0, Number(value));
    }
    if (key === 'print_size' && !['a4', 'a5', 'thermal'].includes(value)) throw new ApiError(400, 'Print size must be a4, a5 or thermal');
    if (key === 'gstin' && value) {
      value = String(value).trim().toUpperCase();
      if (!/^[0-9A-Z]{15}$/.test(value)) throw new ApiError(400, 'GSTIN must be exactly 15 characters');
    }
    if (key === 'state_code' && value) {
      value = String(value).trim();
      if (!/^\d{2}$/.test(value)) throw new ApiError(400, 'State code must be 2 digits');
    }
    if (key === 'name' && !String(value).trim()) throw new ApiError(400, 'Company name is required');
    if (FORMAT_FIELDS.includes(key)) {
      value = String(value);
      if (!value.includes('{SEQ')) throw new ApiError(400, 'Document number format must include {SEQ} to guarantee uniqueness');
    }
    if (key === 'alert_prefs') {
      value = JSON.stringify(value);
    }
    updates.push(`${key} = ?`);
    args.push(value);
  }
  if (!updates.length) throw new ApiError(400, 'Nothing to update');
  args.push(1);
  db.prepare(`UPDATE company SET ${updates.join(', ')}, updated_at = datetime('now') WHERE id = ?`).run(...args);
  const after = db.prepare('SELECT * FROM company WHERE id = 1').get();
  writeAudit(req.user, 'settings.update', 'company', 1, 'Updated company / system settings', existing, after);
  res.json({ company: after });
}));

export default router;
