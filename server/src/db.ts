import Database from 'better-sqlite3';
import bcrypt from 'bcryptjs';
import { DB_PATH } from './config';

let db: Database.Database | null = null;

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
PRAGMA busy_timeout = 5000;

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin','owner','accountant','billing_operator','inventory_manager')),
  phone TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_login_at TEXT
);

CREATE TABLE IF NOT EXISTS login_activity (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER,
  email TEXT,
  ip TEXT,
  user_agent TEXT,
  success INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER,
  user_name TEXT,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  summary TEXT,
  before_json TEXT,
  after_json TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_logs(entity_type, entity_id);

CREATE TABLE IF NOT EXISTS company (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  name TEXT NOT NULL,
  legal_name TEXT,
  logo_path TEXT,
  signature_path TEXT,
  gstin TEXT,
  pan TEXT,
  address1 TEXT,
  address2 TEXT,
  city TEXT,
  state TEXT,
  state_code TEXT,
  pincode TEXT,
  phone TEXT,
  alt_phone TEXT,
  email TEXT,
  website TEXT,
  bank_name TEXT,
  bank_account_name TEXT,
  bank_account_number TEXT,
  bank_ifsc TEXT,
  bank_branch TEXT,
  invoice_prefix TEXT NOT NULL DEFAULT 'INV',
  purchase_prefix TEXT NOT NULL DEFAULT 'PUR',
  invoice_format TEXT NOT NULL DEFAULT '{PREFIX}/{FY}/{SEQ:4}',
  purchase_format TEXT NOT NULL DEFAULT '{PREFIX}/{FY}/{SEQ:4}',
  receipt_format TEXT NOT NULL DEFAULT '{PREFIX}/{FY}/{SEQ:4}',
  payment_format TEXT NOT NULL DEFAULT '{PREFIX}/{FY}/{SEQ:4}',
  credit_note_format TEXT NOT NULL DEFAULT '{PREFIX}/{FY}/{SEQ:4}',
  debit_note_format TEXT NOT NULL DEFAULT '{PREFIX}/{FY}/{SEQ:4}',
  expense_format TEXT NOT NULL DEFAULT '{PREFIX}/{FY}/{SEQ:4}',
  production_format TEXT NOT NULL DEFAULT '{PREFIX}/{FY}/{SEQ:4}',
  default_gst_rate REAL NOT NULL DEFAULT 18,
  currency TEXT NOT NULL DEFAULT 'INR',
  fy_start_month INTEGER NOT NULL DEFAULT 4,
  print_size TEXT NOT NULL DEFAULT 'a4',
  invoice_terms TEXT,
  invoice_notes TEXT,
  manufacturing_enabled INTEGER NOT NULL DEFAULT 0,
  negative_stock_allowed INTEGER NOT NULL DEFAULT 0,
  low_stock_alerts INTEGER NOT NULL DEFAULT 1,
  due_days INTEGER NOT NULL DEFAULT 15,
  alert_prefs TEXT NOT NULL DEFAULT '{"lowStock":true,"overdue":true,"payments":true,"activity":true}',
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS counters (
  doc_type TEXT NOT NULL,
  fy TEXT NOT NULL,
  value INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (doc_type, fy)
);

CREATE TABLE IF NOT EXISTS categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  description TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  code TEXT NOT NULL UNIQUE COLLATE NOCASE,
  barcode TEXT,
  category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  subcategory TEXT,
  description TEXT,
  hsn_code TEXT,
  gst_rate REAL NOT NULL DEFAULT 18,
  unit TEXT NOT NULL DEFAULT 'PCS',
  purchase_price INTEGER NOT NULL DEFAULT 0,
  selling_price INTEGER NOT NULL DEFAULT 0,
  wholesale_price INTEGER NOT NULL DEFAULT 0,
  min_stock REAL NOT NULL DEFAULT 0,
  opening_stock REAL NOT NULL DEFAULT 0,
  current_stock REAL NOT NULL DEFAULT 0,
  avg_cost INTEGER NOT NULL DEFAULT 0,
  storage_location TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive','archived')),
  image_path TEXT,
  is_manufactured INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_products_name ON products(name);
CREATE INDEX IF NOT EXISTS idx_products_barcode ON products(barcode);

CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  company_name TEXT,
  mobile TEXT,
  email TEXT,
  gstin TEXT,
  billing_address TEXT,
  shipping_address TEXT,
  city TEXT,
  state TEXT,
  state_code TEXT,
  pincode TEXT,
  customer_type TEXT NOT NULL DEFAULT 'retail',
  opening_balance INTEGER NOT NULL DEFAULT 0,
  credit_limit INTEGER NOT NULL DEFAULT 0,
  payment_terms_days INTEGER NOT NULL DEFAULT 15,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive','archived')),
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_customers_name ON customers(name);
CREATE INDEX IF NOT EXISTS idx_customers_mobile ON customers(mobile);

CREATE TABLE IF NOT EXISTS suppliers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  company_name TEXT,
  mobile TEXT,
  email TEXT,
  gstin TEXT,
  billing_address TEXT,
  city TEXT,
  state TEXT,
  state_code TEXT,
  pincode TEXT,
  supplier_type TEXT NOT NULL DEFAULT 'goods',
  opening_balance INTEGER NOT NULL DEFAULT 0,
  payment_terms_days INTEGER NOT NULL DEFAULT 15,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive','archived')),
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_suppliers_name ON suppliers(name);

CREATE TABLE IF NOT EXISTS invoices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  invoice_no TEXT NOT NULL UNIQUE,
  invoice_date TEXT NOT NULL,
  due_date TEXT,
  customer_id INTEGER REFERENCES customers(id),
  customer_name TEXT NOT NULL,
  customer_gstin TEXT,
  billing_address TEXT,
  shipping_address TEXT,
  state TEXT,
  state_code TEXT,
  place_of_supply TEXT,
  place_of_supply_code TEXT,
  is_gst INTEGER NOT NULL DEFAULT 1,
  reverse_charge INTEGER NOT NULL DEFAULT 0,
  payment_terms TEXT,
  subtotal INTEGER NOT NULL DEFAULT 0,
  discount_total INTEGER NOT NULL DEFAULT 0,
  overall_discount INTEGER NOT NULL DEFAULT 0,
  additional_charges INTEGER NOT NULL DEFAULT 0,
  charges_gst_rate REAL NOT NULL DEFAULT 0,
  taxable_amount INTEGER NOT NULL DEFAULT 0,
  cgst INTEGER NOT NULL DEFAULT 0,
  sgst INTEGER NOT NULL DEFAULT 0,
  igst INTEGER NOT NULL DEFAULT 0,
  round_off INTEGER NOT NULL DEFAULT 0,
  grand_total INTEGER NOT NULL DEFAULT 0,
  amount_paid INTEGER NOT NULL DEFAULT 0,
  credited_amount INTEGER NOT NULL DEFAULT 0,
  payment_status TEXT NOT NULL DEFAULT 'unpaid',
  status TEXT NOT NULL DEFAULT 'finalized' CHECK (status IN ('finalized','cancelled','amended')),
  notes TEXT,
  terms TEXT,
  created_by INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  cancelled_at TEXT,
  cancel_reason TEXT,
  amended_from_invoice_id INTEGER,
  amended_by_invoice_id INTEGER,
  print_count INTEGER NOT NULL DEFAULT 0,
  last_printed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_invoices_date ON invoices(invoice_date);
CREATE INDEX IF NOT EXISTS idx_invoices_customer ON invoices(customer_id);
CREATE INDEX IF NOT EXISTS idx_invoices_status ON invoices(status);
CREATE INDEX IF NOT EXISTS idx_invoices_payment_status ON invoices(payment_status);

CREATE TABLE IF NOT EXISTS invoice_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  product_id INTEGER REFERENCES products(id),
  product_name TEXT NOT NULL,
  product_code TEXT,
  hsn_code TEXT,
  quantity REAL NOT NULL,
  unit TEXT NOT NULL DEFAULT 'PCS',
  rate INTEGER NOT NULL,
  discount_type TEXT NOT NULL DEFAULT 'percent',
  discount_value REAL NOT NULL DEFAULT 0,
  discount_amount INTEGER NOT NULL DEFAULT 0,
  taxable_amount INTEGER NOT NULL DEFAULT 0,
  gst_rate REAL NOT NULL DEFAULT 0,
  gst_amount INTEGER NOT NULL DEFAULT 0,
  cgst INTEGER NOT NULL DEFAULT 0,
  sgst INTEGER NOT NULL DEFAULT 0,
  igst INTEGER NOT NULL DEFAULT 0,
  total INTEGER NOT NULL DEFAULT 0,
  cost_amount INTEGER NOT NULL DEFAULT 0,
  returned_quantity REAL NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_invoice_items_invoice ON invoice_items(invoice_id);
CREATE INDEX IF NOT EXISTS idx_invoice_items_product ON invoice_items(product_id);

CREATE TABLE IF NOT EXISTS purchases (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  purchase_no TEXT NOT NULL UNIQUE,
  supplier_bill_no TEXT,
  supplier_id INTEGER REFERENCES suppliers(id),
  supplier_name TEXT NOT NULL,
  supplier_gstin TEXT,
  purchase_date TEXT NOT NULL,
  due_date TEXT,
  payment_terms TEXT,
  is_gst INTEGER NOT NULL DEFAULT 1,
  reverse_charge INTEGER NOT NULL DEFAULT 0,
  subtotal INTEGER NOT NULL DEFAULT 0,
  discount_total INTEGER NOT NULL DEFAULT 0,
  overall_discount INTEGER NOT NULL DEFAULT 0,
  additional_charges INTEGER NOT NULL DEFAULT 0,
  charges_gst_rate REAL NOT NULL DEFAULT 0,
  taxable_amount INTEGER NOT NULL DEFAULT 0,
  cgst INTEGER NOT NULL DEFAULT 0,
  sgst INTEGER NOT NULL DEFAULT 0,
  igst INTEGER NOT NULL DEFAULT 0,
  round_off INTEGER NOT NULL DEFAULT 0,
  grand_total INTEGER NOT NULL DEFAULT 0,
  amount_paid INTEGER NOT NULL DEFAULT 0,
  debited_amount INTEGER NOT NULL DEFAULT 0,
  payment_status TEXT NOT NULL DEFAULT 'unpaid',
  status TEXT NOT NULL DEFAULT 'finalized' CHECK (status IN ('finalized','cancelled')),
  notes TEXT,
  created_by INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  cancelled_at TEXT,
  cancel_reason TEXT
);
CREATE INDEX IF NOT EXISTS idx_purchases_date ON purchases(purchase_date);
CREATE INDEX IF NOT EXISTS idx_purchases_supplier ON purchases(supplier_id);

CREATE TABLE IF NOT EXISTS purchase_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  purchase_id INTEGER NOT NULL REFERENCES purchases(id) ON DELETE CASCADE,
  product_id INTEGER REFERENCES products(id),
  product_name TEXT NOT NULL,
  product_code TEXT,
  hsn_code TEXT,
  quantity REAL NOT NULL,
  unit TEXT NOT NULL DEFAULT 'PCS',
  rate INTEGER NOT NULL,
  discount_type TEXT NOT NULL DEFAULT 'percent',
  discount_value REAL NOT NULL DEFAULT 0,
  discount_amount INTEGER NOT NULL DEFAULT 0,
  taxable_amount INTEGER NOT NULL DEFAULT 0,
  gst_rate REAL NOT NULL DEFAULT 0,
  gst_amount INTEGER NOT NULL DEFAULT 0,
  cgst INTEGER NOT NULL DEFAULT 0,
  sgst INTEGER NOT NULL DEFAULT 0,
  igst INTEGER NOT NULL DEFAULT 0,
  total INTEGER NOT NULL DEFAULT 0,
  returned_quantity REAL NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_purchase_items_purchase ON purchase_items(purchase_id);
CREATE INDEX IF NOT EXISTS idx_purchase_items_product ON purchase_items(product_id);

CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  receipt_no TEXT NOT NULL UNIQUE,
  party_type TEXT NOT NULL CHECK (party_type IN ('customer','supplier')),
  party_id INTEGER NOT NULL,
  party_name TEXT NOT NULL,
  invoice_id INTEGER REFERENCES invoices(id),
  purchase_id INTEGER REFERENCES purchases(id),
  payment_date TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK (amount > 0),
  mode TEXT NOT NULL DEFAULT 'cash',
  reference TEXT,
  notes TEXT,
  kind TEXT NOT NULL DEFAULT 'payment' CHECK (kind IN ('payment','advance')),
  created_by INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  voided_at TEXT,
  void_reason TEXT,
  voided_by INTEGER
);
CREATE INDEX IF NOT EXISTS idx_payments_party ON payments(party_type, party_id);
CREATE INDEX IF NOT EXISTS idx_payments_invoice ON payments(invoice_id);
CREATE INDEX IF NOT EXISTS idx_payments_purchase ON payments(purchase_id);
CREATE INDEX IF NOT EXISTS idx_payments_date ON payments(payment_date);

CREATE TABLE IF NOT EXISTS returns (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  return_no TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL CHECK (kind IN ('sales_return','purchase_return')),
  invoice_id INTEGER REFERENCES invoices(id),
  purchase_id INTEGER REFERENCES purchases(id),
  party_id INTEGER,
  party_name TEXT NOT NULL,
  return_date TEXT NOT NULL,
  reason TEXT,
  subtotal INTEGER NOT NULL DEFAULT 0,
  taxable_amount INTEGER NOT NULL DEFAULT 0,
  cgst INTEGER NOT NULL DEFAULT 0,
  sgst INTEGER NOT NULL DEFAULT 0,
  igst INTEGER NOT NULL DEFAULT 0,
  total INTEGER NOT NULL DEFAULT 0,
  restock INTEGER NOT NULL DEFAULT 1,
  created_by INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS return_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  return_id INTEGER NOT NULL REFERENCES returns(id) ON DELETE CASCADE,
  product_id INTEGER,
  product_name TEXT NOT NULL,
  product_code TEXT,
  hsn_code TEXT,
  quantity REAL NOT NULL,
  unit TEXT NOT NULL DEFAULT 'PCS',
  rate INTEGER NOT NULL,
  taxable_amount INTEGER NOT NULL DEFAULT 0,
  gst_rate REAL NOT NULL DEFAULT 0,
  gst_amount INTEGER NOT NULL DEFAULT 0,
  cgst INTEGER NOT NULL DEFAULT 0,
  sgst INTEGER NOT NULL DEFAULT 0,
  igst INTEGER NOT NULL DEFAULT 0,
  total INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_returns_invoice ON returns(invoice_id);
CREATE INDEX IF NOT EXISTS idx_returns_purchase ON returns(purchase_id);

CREATE TABLE IF NOT EXISTS expenses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  expense_no TEXT NOT NULL UNIQUE,
  expense_date TEXT NOT NULL,
  category TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK (amount > 0),
  payment_mode TEXT NOT NULL DEFAULT 'cash',
  reference TEXT,
  vendor TEXT,
  description TEXT,
  receipt_path TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','void')),
  void_reason TEXT,
  voided_at TEXT,
  created_by INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses(expense_date);

CREATE TABLE IF NOT EXISTS stock_movements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL REFERENCES products(id),
  movement_date TEXT NOT NULL,
  type TEXT NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('in','out')),
  quantity REAL NOT NULL,
  unit_cost INTEGER NOT NULL DEFAULT 0,
  reason TEXT,
  ref_type TEXT,
  ref_id INTEGER,
  ref_no TEXT,
  from_location TEXT,
  to_location TEXT,
  balance_after REAL NOT NULL DEFAULT 0,
  created_by INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_stock_product ON stock_movements(product_id);
CREATE INDEX IF NOT EXISTS idx_stock_date ON stock_movements(movement_date);
CREATE INDEX IF NOT EXISTS idx_stock_ref ON stock_movements(ref_type, ref_id);

CREATE TABLE IF NOT EXISTS boms (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  product_id INTEGER NOT NULL REFERENCES products(id),
  output_qty REAL NOT NULL DEFAULT 1,
  notes TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS bom_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  bom_id INTEGER NOT NULL REFERENCES boms(id) ON DELETE CASCADE,
  material_id INTEGER NOT NULL REFERENCES products(id),
  quantity REAL NOT NULL,
  wastage_pct REAL NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS production_orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_no TEXT NOT NULL UNIQUE,
  bom_id INTEGER REFERENCES boms(id),
  product_id INTEGER NOT NULL REFERENCES products(id),
  quantity REAL NOT NULL,
  production_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('planned','completed','cancelled')),
  wastage_qty REAL NOT NULL DEFAULT 0,
  material_cost INTEGER NOT NULL DEFAULT 0,
  labour_cost INTEGER NOT NULL DEFAULT 0,
  overhead_cost INTEGER NOT NULL DEFAULT 0,
  total_cost INTEGER NOT NULL DEFAULT 0,
  notes TEXT,
  created_by INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  completed_at TEXT
);
CREATE TABLE IF NOT EXISTS production_consumption (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  production_id INTEGER NOT NULL REFERENCES production_orders(id) ON DELETE CASCADE,
  material_id INTEGER NOT NULL REFERENCES products(id),
  quantity REAL NOT NULL,
  unit_cost INTEGER NOT NULL DEFAULT 0,
  cost INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS settings_kv (
  key TEXT PRIMARY KEY,
  value TEXT
);
`;

export function getDb(): Database.Database {
  if (!db) throw new Error('Database not initialised');
  return db;
}

export function initDb(): Database.Database {
  if (db) return db;
  db = new Database(DB_PATH);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.exec(SCHEMA);
  seedBase(db);
  return db;
}

export function closeDb() {
  if (db) {
    try { db.pragma('wal_checkpoint(TRUNCATE)'); } catch { /* ignore */ }
    db.close();
    db = null;
  }
}

/** Swap database file at runtime (used by backup restore). */
export function reopenDb() {
  closeDb();
  return initDb();
}

function seedBase(database: Database.Database) {
  const company = database.prepare('SELECT id FROM company WHERE id = 1').get();
  if (!company) {
    database.prepare(`INSERT INTO company (id, name, legal_name, gstin, pan, address1, address2, city, state, state_code, pincode, phone, email, website,
      bank_name, bank_account_name, bank_account_number, bank_ifsc, bank_branch, invoice_prefix, purchase_prefix,
      invoice_format, purchase_format, receipt_format, payment_format, credit_note_format, debit_note_format, expense_format, production_format,
      invoice_terms, invoice_notes)
      VALUES (1, 'PERFECT ENTERPRISES', 'Perfect Enterprises', '27AABCP1234A1Z5', 'AABCP1234A',
      'Shop No. 14, Bhosari Industrial Estate', 'MIDC Road, Bhosari', 'Pune', 'Maharashtra', '27', '411026',
      '+91 98220 12345', 'sales@perfectenterprises.in', 'www.perfectenterprises.in',
      'HDFC Bank', 'Perfect Enterprises', '50200012345678', 'HDFC0000123', 'Bhosari, Pune',
      'INV', 'PUR', '{PREFIX}/{FY}/{SEQ:4}', '{PREFIX}/{FY}/{SEQ:4}', 'RCPT/{SEQ:4}', 'PAY/{SEQ:4}', 'CN/{FY}/{SEQ:4}', 'DN/{FY}/{SEQ:4}', 'EXP/{FY}/{SEQ:4}', 'PRD/{FY}/{SEQ:4}',
      '1. Goods once sold will not be taken back. 2. Interest @18% p.a. will be charged on overdue bills. 3. Subject to Pune jurisdiction.',
      'Thank you for your business!')`).run();
  }
  const userCount = database.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number };
  if (userCount.c === 0) {
    database.prepare(`INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, 'admin')`)
      .run('Administrator', 'admin@perfectenterprises.in', bcrypt.hashSync('Admin@12345', 10));
  }

  const count = database.prepare('SELECT COUNT(*) as c FROM categories').get() as { c: number };
  if (count.c === 0) {
    const insert = database.prepare('INSERT INTO categories (name, description) VALUES (?, ?)');
    const cats: Array<[string, string]> = [
      ['Nuts', 'Hex nuts, lock nuts and specialty nuts'],
      ['Bolts', 'Hex bolts, flange bolts and anchor bolts'],
      ['Screws', 'Machine screws, self-tapping screws'],
      ['Washers', 'Plain, spring and lock washers'],
      ['Fasteners', 'Industrial fasteners and assemblies'],
      ['Bike Components', 'Two-wheeler spare parts'],
      ['Car Components', 'Four-wheeler components'],
      ['Heavy Vehicle Components', 'Commercial vehicle parts'],
      ['Custom Parts', 'Custom manufactured automobile parts'],
      ['Raw Material', 'Steel rods, wire and input material'],
    ];
    const tx = database.transaction(() => { for (const c of cats) insert.run(c[0], c[1]); });
    tx();
  }
}
