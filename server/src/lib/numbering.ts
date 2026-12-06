import { getDb } from '../db';
import { fyOf } from './dates';
import { ApiError } from './http';

const DOC_CONFIG: Record<string, { format: string; prefix: string }> = {
  invoice: { format: 'invoice_format', prefix: 'invoice_prefix' },
  purchase: { format: 'purchase_format', prefix: 'purchase_prefix' },
  receipt: { format: 'receipt_format', prefix: 'invoice_prefix' },
  payment: { format: 'payment_format', prefix: 'purchase_prefix' },
  credit_note: { format: 'credit_note_format', prefix: 'invoice_prefix' },
  debit_note: { format: 'debit_note_format', prefix: 'purchase_prefix' },
  expense: { format: 'expense_format', prefix: 'invoice_prefix' },
  production: { format: 'production_format', prefix: 'invoice_prefix' },
};

/** Where each document number lives, used to guarantee global uniqueness. */
const NUMBER_TARGET: Record<string, { table: string; column: string }> = {
  invoice: { table: 'invoices', column: 'invoice_no' },
  purchase: { table: 'purchases', column: 'purchase_no' },
  receipt: { table: 'payments', column: 'receipt_no' },
  payment: { table: 'payments', column: 'receipt_no' },
  credit_note: { table: 'returns', column: 'return_no' },
  debit_note: { table: 'returns', column: 'return_no' },
  expense: { table: 'expenses', column: 'expense_no' },
  production: { table: 'production_orders', column: 'order_no' },
};

/** Reserve the next document number inside the callers transaction. */
export function nextNumber(docType: keyof typeof DOC_CONFIG, dateStr: string): string {
  const db = getDb();
  const company = db.prepare('SELECT * FROM company WHERE id = 1').get() as any;
  if (!company) throw new ApiError(500, 'Company settings missing');

  const cfg = DOC_CONFIG[docType];
  const fy = fyOf(dateStr, company.fy_start_month || 4);
  const row = db.prepare('SELECT value FROM counters WHERE doc_type = ? AND fy = ?').get(docType, fy) as { value: number } | undefined;

  const literalPrefixes: Record<string, string> = { credit_note: 'CN', debit_note: 'DN' };
  const prefix = literalPrefixes[docType] || company[cfg.prefix] || 'DOC';
  const format = company[cfg.format] || '{PREFIX}/{FY}/{SEQ:4}';
  const d = new Date(dateStr + 'T00:00:00');
  const yyyy = String(d.getFullYear());
  const fyStart = Number(fy.slice(0, 4));

  const build = (seq: number) => format
    .replace(/\{PREFIX\}/g, prefix)
    .replace(/\{FY\}/g, fy)
    .replace(/\{FY2\}/g, `${String(fyStart).slice(2)}-${String(fyStart + 1).slice(2)}`)
    .replace(/\{YYYY\}/g, yyyy)
    .replace(/\{YY\}/g, yyyy.slice(2))
    .replace(/\{MM\}/g, String(d.getMonth() + 1).padStart(2, '0'))
    .replace(/\{DD\}/g, String(d.getDate()).padStart(2, '0'))
    .replace(/\{SEQ:(\d+)\}/g, (_m: string, n: string) => String(seq).padStart(Number(n), '0'))
    .replace(/\{SEQ\}/g, String(seq))
    .replace(/\/+/g, '/')
    .replace(/^\/|\/$/g, '');

  // Custom formats may omit the financial year, while counters reset every FY.
  // Walk forward until the generated number is unique within its table.
  const target = NUMBER_TARGET[docType];
  const exists = target
    ? db.prepare(`SELECT 1 FROM ${target.table} WHERE ${target.column} = ? LIMIT 1`)
    : null;

  let seq = row?.value || 0;
  let out = '';
  for (let attempt = 0; attempt < 100000; attempt++) {
    seq += 1;
    out = build(seq);
    if (!exists || !exists.get(out)) break;
    if (attempt === 99999) throw new ApiError(500, 'Unable to allocate a unique document number');
  }

  db.prepare(`INSERT INTO counters (doc_type, fy, value) VALUES (?, ?, ?)
    ON CONFLICT(doc_type, fy) DO UPDATE SET value = excluded.value`).run(docType, fy, seq);

  return out;
}
