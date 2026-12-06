/**
 * Demo data seeder for PERFECT ENTERPRISES.
 * Run with:  npm run seed:demo
 * Safe to run once — it records a marker in settings_kv and exits if demo data already exists.
 */
import { getDb, initDb, closeDb } from './db';
import { applyStock } from './services/stock';
import { createPurchase } from './services/purchases';
import { createInvoice } from './services/invoices';
import { createPayment } from './services/payments';
import { createExpense } from './services/expenses';
import { createReturn } from './services/returns';
import { createBom, produce } from './services/manufacturing';
import { AuthUser } from './lib/audit';
import { todayISO } from './lib/dates';

initDb();
const db = getDb();

const admin = db.prepare("SELECT id, name, email, role FROM users WHERE role = 'admin' ORDER BY id LIMIT 1").get() as any;
if (!admin) {
  console.error('No administrator found. Start the server once to initialise the database.');
  process.exit(1);
}
const user: AuthUser = { id: admin.id, name: admin.name, email: admin.email, role: admin.role };

const marked = db.prepare("SELECT value FROM settings_kv WHERE key = 'demo_seed'").get();
if (marked) {
  console.log('Demo data already present. Nothing to do. (Delete server/data/perfect-enterprises.db to start fresh.)');
  closeDb();
  process.exit(0);
}

// Deterministic random so repeated demos look consistent.
let seed = 20261205;
function rand(): number {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
}
function pick<T>(arr: T[]): T { return arr[Math.floor(rand() * arr.length)]; }
function between(min: number, max: number): number { return Math.floor(rand() * (max - min + 1)) + min; }
function iso(y: number, m: number, d: number): string {
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}
const pad = (n: number) => String(n).padStart(2, '0');

const categories = db.prepare('SELECT id, name FROM categories').all() as any[];
const catId = (name: string) => categories.find((c) => c.name === name)?.id || null;

interface ProductSeed {
  name: string; code: string; category: string; hsn: string; gst: number; unit: string;
  purchase: number; selling: number; wholesale: number; min: number; opening: number; manufactured?: boolean;
}
const productSeeds: ProductSeed[] = [
  { name: 'Hex Bolt M10 x 40mm (Zinc)', code: 'PE-BOLT-010', category: 'Bolts', hsn: '73181500', gst: 18, unit: 'PCS', purchase: 850, selling: 1250, wholesale: 1080, min: 150, opening: 2200 },
  { name: 'Hex Bolt M12 x 60mm (HDG)', code: 'PE-BOLT-012', category: 'Bolts', hsn: '73181500', gst: 18, unit: 'PCS', purchase: 1450, selling: 2150, wholesale: 1850, min: 100, opening: 1400 },
  { name: 'Flange Bolt M8 x 30mm', code: 'PE-BOLT-008', category: 'Bolts', hsn: '73181500', gst: 18, unit: 'PCS', purchase: 620, selling: 950, wholesale: 800, min: 200, opening: 3000 },
  { name: 'Hex Nut M10 (Zinc Plated)', code: 'PE-NUT-010', category: 'Nuts', hsn: '73181600', gst: 18, unit: 'PCS', purchase: 260, selling: 420, wholesale: 340, min: 500, opening: 6000 },
  { name: 'Nylon Lock Nut M12', code: 'PE-NUT-NL12', category: 'Nuts', hsn: '73181600', gst: 18, unit: 'PCS', purchase: 520, selling: 820, wholesale: 690, min: 300, opening: 2600 },
  { name: 'Self Tapping Screw 4.8 x 25mm', code: 'PE-SCR-048', category: 'Screws', hsn: '73181400', gst: 18, unit: 'PCS', purchase: 180, selling: 310, wholesale: 250, min: 800, opening: 8500 },
  { name: 'Machine Screw M6 x 20mm', code: 'PE-SCR-M6', category: 'Screws', hsn: '73181500', gst: 18, unit: 'PCS', purchase: 210, selling: 360, wholesale: 290, min: 600, opening: 5000 },
  { name: 'Spring Washer M10', code: 'PE-WSH-S10', category: 'Washers', hsn: '73182100', gst: 18, unit: 'PCS', purchase: 120, selling: 220, wholesale: 170, min: 900, opening: 7000 },
  { name: 'Plain Washer M12 (MS)', code: 'PE-WSH-P12', category: 'Washers', hsn: '73182200', gst: 18, unit: 'PCS', purchase: 150, selling: 250, wholesale: 195, min: 800, opening: 6500 },
  { name: 'Brake Lever Assembly — Pulsar 150', code: 'PE-BIKE-101', category: 'Bike Components', hsn: '87141000', gst: 28, unit: 'SET', purchase: 18500, selling: 26500, wholesale: 23500, min: 40, opening: 320 },
  { name: 'Clutch Cable — Splendor Plus', code: 'PE-BIKE-115', category: 'Bike Components', hsn: '87141000', gst: 28, unit: 'PCS', purchase: 6200, selling: 9400, wholesale: 8200, min: 60, opening: 520 },
  { name: 'Chain Sprocket Kit — Shine', code: 'PE-BIKE-130', category: 'Bike Components', hsn: '87141000', gst: 28, unit: 'SET', purchase: 42000, selling: 58500, wholesale: 52000, min: 20, opening: 145 },
  { name: 'Mirror Set — Activa', code: 'PE-BIKE-142', category: 'Bike Components', hsn: '87141000', gst: 28, unit: 'PAIR', purchase: 9500, selling: 13900, wholesale: 12200, min: 30, opening: 260 },
  { name: 'Brake Pad Set — Swift', code: 'PE-CAR-201', category: 'Car Components', hsn: '87083000', gst: 28, unit: 'SET', purchase: 32000, selling: 44500, wholesale: 39500, min: 25, opening: 190 },
  { name: 'Air Filter — Wagon R', code: 'PE-CAR-218', category: 'Car Components', hsn: '84213100', gst: 28, unit: 'PCS', purchase: 14500, selling: 20500, wholesale: 18200, min: 30, opening: 210 },
  { name: 'Clutch Plate — Bolero', code: 'PE-HV-301', category: 'Heavy Vehicle Components', hsn: '87089300', gst: 28, unit: 'PCS', purchase: 78000, selling: 105000, wholesale: 94000, min: 10, opening: 70 },
  { name: 'Leaf Spring Bushing — Truck', code: 'PE-HV-315', category: 'Heavy Vehicle Components', hsn: '87089900', gst: 28, unit: 'PCS', purchase: 21500, selling: 29800, wholesale: 26500, min: 20, opening: 130 },
  { name: 'MS Round Bar 12mm', code: 'PE-RM-012', category: 'Raw Material', hsn: '72149990', gst: 18, unit: 'KG', purchase: 6800, selling: 7900, wholesale: 7400, min: 200, opening: 1800 },
  { name: 'MS Round Bar 16mm', code: 'PE-RM-016', category: 'Raw Material', hsn: '72149990', gst: 18, unit: 'KG', purchase: 7100, selling: 8200, wholesale: 7700, min: 150, opening: 1500 },
  { name: 'Spring Steel Wire 3mm', code: 'PE-RM-SW3', category: 'Raw Material', hsn: '72171010', gst: 18, unit: 'KG', purchase: 9200, selling: 10600, wholesale: 9900, min: 100, opening: 900 },
  { name: 'Zinc Plating Compound', code: 'PE-RM-ZN', category: 'Raw Material', hsn: '28170010', gst: 18, unit: 'KG', purchase: 31000, selling: 35500, wholesale: 33500, min: 20, opening: 160 },
  { name: 'Custom Bracket — Laser Cut', code: 'PE-CUS-401', category: 'Custom Parts', hsn: '73269099', gst: 18, unit: 'PCS', purchase: 4800, selling: 6900, wholesale: 5900, min: 80, opening: 650 },
];

const insertProduct = db.prepare(`INSERT INTO products (name, code, barcode, category_id, hsn_code, gst_rate, unit, purchase_price, selling_price,
  wholesale_price, min_stock, opening_stock, current_stock, storage_location, status, is_manufactured, created_by)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, 'active', ?, ?)`);

const productIds: Array<{ id: number; seed: ProductSeed }> = [];
const seedProducts = db.transaction(() => {
  productSeeds.forEach((p, idx) => {
    const info = insertProduct.run(
      p.name, p.code, `890100${String(idx + 1).padStart(6, '0')}`, catId(p.category), p.hsn, p.gst, p.unit,
      p.purchase, p.selling, p.wholesale, p.min, `Rack ${String.fromCharCode(65 + (idx % 6))}-${Math.floor(idx / 6) + 1}`,
      p.manufactured ? 1 : 0, user.id,
    );
    const id = Number(info.lastInsertRowid);
    db.prepare('UPDATE products SET opening_stock = ? WHERE id = ?').run(p.opening, id);
    applyStock({
      productId: id, quantity: p.opening, direction: 'in', type: 'opening', date: iso(2025, 4, 1),
      unitCost: p.purchase, reason: 'Opening stock (demo)', userId: user.id, updateCost: true,
    });
    productIds.push({ id, seed: p });
  });
});
seedProducts();

const customerSeeds = [
  { name: 'Sharma Auto Traders', company: 'Sharma Auto Traders', mobile: '9822011001', gstin: '27AABCS1234A1Z1', city: 'Pune', state: 'Maharashtra', state_code: '27', type: 'wholesale' },
  { name: 'Bhosari Motors', company: 'Bhosari Motors LLP', mobile: '9822011002', gstin: '27AABCB5678B1Z2', city: 'Pune', state: 'Maharashtra', state_code: '27', type: 'wholesale' },
  { name: 'Sai Service Station', company: 'Sai Service Station', mobile: '9822011003', gstin: '27AABCS9012C1Z3', city: 'Pimpri', state: 'Maharashtra', state_code: '27', type: 'retail' },
  { name: 'Kothari Motors', company: 'Kothari Motors Pvt Ltd', mobile: '9822011004', gstin: '27AABCK3456D1Z4', city: 'Mumbai', state: 'Maharashtra', state_code: '27', type: 'wholesale' },
  { name: 'Gujarat Spares Hub', company: 'Gujarat Spares Hub', mobile: '9825011005', gstin: '24AABCG7890E1Z5', city: 'Ahmedabad', state: 'Gujarat', state_code: '24', type: 'distributor' },
  { name: 'Bengaluru Bike Care', company: 'Bengaluru Bike Care', mobile: '9845011006', gstin: '29AABCB2345F1Z6', city: 'Bengaluru', state: 'Karnataka', state_code: '29', type: 'wholesale' },
  { name: 'Chennai Auto Parts', company: 'Chennai Auto Parts', mobile: '9840011007', gstin: '33AABCC6789G1Z7', city: 'Chennai', state: 'Tamil Nadu', state_code: '33', type: 'distributor' },
  { name: 'Nagpur Motor Works', company: 'Nagpur Motor Works', mobile: '9822011008', gstin: '27AABCN1234H1Z8', city: 'Nagpur', state: 'Maharashtra', state_code: '27', type: 'retail' },
  { name: 'Delhi Wheels & Spares', company: 'Delhi Wheels & Spares', mobile: '9810011009', gstin: '07AABCD5678I1Z9', city: 'New Delhi', state: 'Delhi', state_code: '07', type: 'wholesale' },
  { name: 'Rajesh Auto Garage', company: 'Rajesh Auto Garage', mobile: '9822011010', gstin: '27AABCR9012J1Z0', city: 'Satara', state: 'Maharashtra', state_code: '27', type: 'retail' },
  { name: 'Hyderabad Truck Parts', company: 'Hyderabad Truck Parts', mobile: '9848011011', gstin: '36AABCH3456K1Z1', city: 'Hyderabad', state: 'Telangana', state_code: '36', type: 'distributor' },
  { name: 'Walk-in Customer', company: '', mobile: '', gstin: '', city: 'Pune', state: 'Maharashtra', state_code: '27', type: 'retail' },
];
const insertCustomer = db.prepare(`INSERT INTO customers (name, company_name, mobile, email, gstin, billing_address, shipping_address, city, state, state_code,
  pincode, customer_type, credit_limit, payment_terms_days) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
const customers = db.transaction(() => customerSeeds.map((c, i) => {
  const info = insertCustomer.run(
    c.name, c.company || null, c.mobile || null, c.mobile ? `${c.name.toLowerCase().replace(/[^a-z]+/g, '.')}@example.in` : null,
    c.gstin || null, `${100 + i}, Industrial Area, ${c.city}`, `${100 + i}, Industrial Area, ${c.city}`, c.city, c.state, c.state_code,
    '411001', c.type, c.type === 'retail' ? 0 : 5000000, c.type === 'retail' ? 0 : 21,
  );
  return { id: Number(info.lastInsertRowid), name: c.name, state_code: c.state_code };
}))();

const supplierSeeds = [
  { name: 'Bharat Fasteners Pvt Ltd', company: 'Bharat Fasteners Pvt Ltd', mobile: '9823012001', gstin: '27AABCB1111A1Z1', city: 'Pune', state: 'Maharashtra', state_code: '27' },
  { name: 'Steel & Allied Industries', company: 'Steel & Allied Industries', mobile: '9823012002', gstin: '27AABCS2222B1Z2', city: 'Pune', state: 'Maharashtra', state_code: '27' },
  { name: 'Rajkot Precision Components', company: 'Rajkot Precision Components', mobile: '9825012003', gstin: '24AABCR3333C1Z3', city: 'Rajkot', state: 'Gujarat', state_code: '24' },
  { name: 'Chennai Rubber Works', company: 'Chennai Rubber Works', mobile: '9840012004', gstin: '33AABCC4444D1Z4', city: 'Chennai', state: 'Tamil Nadu', state_code: '33' },
  { name: 'Pune Plating Services', company: 'Pune Plating Services', mobile: '9823012005', gstin: '27AABCP5555E1Z5', city: 'Pune', state: 'Maharashtra', state_code: '27' },
  { name: 'Northern Auto Impex', company: 'Northern Auto Impex', mobile: '9810012006', gstin: '07AABCN6666F1Z6', city: 'Delhi', state: 'Delhi', state_code: '07' },
];
const insertSupplier = db.prepare(`INSERT INTO suppliers (name, company_name, mobile, email, gstin, billing_address, city, state, state_code, pincode, supplier_type, payment_terms_days)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
const suppliers = db.transaction(() => supplierSeeds.map((s, i) => {
  const info = insertSupplier.run(
    s.name, s.company, s.mobile, `accounts@${s.name.toLowerCase().replace(/[^a-z]+/g, '')}.example.in`, s.gstin,
    `${20 + i}, MIDC Estate, ${s.city}`, s.city, s.state, s.state_code, '411019', i < 2 ? 'goods' : 'components', 30,
  );
  return { id: Number(info.lastInsertRowid), name: s.name, state_code: s.state_code };
}))();

const today = todayISO();
const todayDate = new Date(today + 'T00:00:00');
const monthsBack = 11;
const monthStarts: Array<{ y: number; m: number; label: string }> = [];
for (let i = monthsBack; i >= 0; i--) {
  const d = new Date(todayDate.getFullYear(), todayDate.getMonth() - i, 1);
  monthStarts.push({ y: d.getFullYear(), m: d.getMonth() + 1, label: `${d.getFullYear()}-${pad(d.getMonth() + 1)}` });
}

function dayInMonth(y: number, m: number): string {
  const lastDay = new Date(y, m, 0).getDate();
  const isCurrent = y === todayDate.getFullYear() && m === todayDate.getMonth() + 1;
  const maxDay = isCurrent ? todayDate.getDate() : lastDay;
  const day = between(1, Math.max(1, maxDay));
  return iso(y, m, day);
}

let purchaseCount = 0;
let invoiceCount = 0;
let paymentCount = 0;
let expenseCount = 0;
let returnCount = 0;

const sellable = productIds.filter((p) => p.seed.category !== 'Raw Material');
const rawMaterials = productIds.filter((p) => p.seed.category === 'Raw Material');

// Purchases through the period — replenishes stock.
for (const month of monthStarts) {
  const bills = month === monthStarts[0] ? 2 : between(1, 2);
  for (let b = 0; b < bills; b++) {
    const supplier = pick(suppliers);
    const purchaseDate = dayInMonth(month.y, month.m);
    const chosen: Array<{ id: number; seed: ProductSeed }> = [];
    const pool = [...productIds];
    for (let i = 0; i < between(2, 5); i++) {
      const p = pick(pool);
      if (!chosen.find((x) => x.id === p.id)) chosen.push(p);
    }
    const items = chosen.map((p) => ({
      product_id: p.id,
      quantity: between(20, 120),
      rate: p.seed.purchase,
      discount_type: 'percent' as const,
      discount_value: pick([0, 0, 2, 5]),
    }));
    const payNow = rand() < 0.45;
    try {
      const purchase = createPurchase({
        supplier_id: supplier.id,
        supplier_bill_no: `BILL-${month.label.replace('-', '')}-${b + 1}`,
        purchase_date: purchaseDate,
        due_date: iso(month.y, month.m, Math.min(28, new Date(purchaseDate).getDate() + 21)),
        items,
      }, user);
      // Pay a share of the bill when requested (server validates against grand total).
      if (payNow) {
        const fresh = db.prepare('SELECT grand_total FROM purchases WHERE id = ?').get(purchase.id) as any;
        const amount = Math.floor((fresh.grand_total * (0.4 + rand() * 0.6)) / 100) * 100;
        if (amount > 0) {
          createPayment({ purchase_id: purchase.id, amount: Math.min(amount, fresh.grand_total), mode: pick(['bank', 'upi', 'cheque']), payment_date: purchaseDate }, user);
          paymentCount++;
        }
      }
      purchaseCount++;
    } catch (e: any) {
      console.warn('Skipped demo purchase:', e.message);
    }
  }
}

// Sales invoices across the period.
for (const month of monthStarts) {
  const count = between(3, 5);
  for (let i = 0; i < count; i++) {
    const customer = pick(customers);
    const invoiceDate = dayInMonth(month.y, month.m);
    const chosen: Array<{ id: number; seed: ProductSeed }> = [];
    for (let n = 0; n < between(1, 3); n++) {
      const p = pick(sellable);
      if (!chosen.find((x) => x.id === p.id)) chosen.push(p);
    }
    const items = chosen.map((p) => ({
      product_id: p.id,
      quantity: p.seed.unit === 'KG' ? between(2, 15) : between(1, 12),
      rate: customer.name === 'Walk-in Customer' ? p.seed.selling : p.seed.wholesale,
      discount_type: 'percent' as const,
      discount_value: pick([0, 0, 0, 2, 5]),
    }));
    const payMode = rand();
    try {
      const invoice = createInvoice({
        customer_id: customer.id,
        invoice_date: invoiceDate,
        place_of_supply_code: customer.state_code,
        is_gst: true,
        items,
        notes: rand() < 0.2 ? 'Delivered via Pune transport.' : undefined,
        payments: [],
      }, user);
      invoiceCount++;
      if (payMode < 0.55) {
        const amount = Math.floor((invoice.grand_total * (payMode < 0.35 ? 1 : 0.4 + rand() * 0.3)) / 100) * 100;
        if (amount > 0) {
          createPayment({
            invoice_id: invoice.id,
            amount: Math.min(amount, invoice.grand_total),
            mode: pick(['cash', 'upi', 'bank', 'cheque']),
            payment_date: invoiceDate,
            reference: pick(['', 'UPI/REF/' + between(100000, 999999), 'CHQ-' + between(100000, 999999)]),
          }, user);
          paymentCount++;
        }
      }
    } catch (e: any) {
      console.warn('Skipped demo invoice:', e.message);
    }
  }
}

// A couple of sales returns on older invoices with stock restored.
const returnCandidates = db.prepare(`SELECT i.id, i.invoice_date FROM invoices i
  WHERE i.status = 'finalized' AND i.invoice_date < ? ORDER BY i.invoice_date DESC LIMIT 6`).all(today) as any[];
for (const inv of returnCandidates.slice(0, 2)) {
  const items = db.prepare('SELECT id, quantity FROM invoice_items WHERE invoice_id = ?').all(inv.id) as any[];
  if (!items.length) continue;
  try {
    createReturn({
      kind: 'sales_return',
      invoice_id: inv.id,
      return_date: inv.invoice_date,
      reason: pick(['Damaged in transit', 'Customer reported size mismatch', 'Excess quantity supplied']),
      restock: true,
      items: [{ item_id: items[0].id, quantity: Math.max(1, Math.min(items[0].quantity, 2)) }],
    }, user);
    returnCount++;
  } catch (e: any) {
    console.warn('Skipped demo return:', e.message);
  }
}

// Operating expenses.
const expenseCategories = ['Rent', 'Electricity', 'Transportation', 'Salary', 'Maintenance', 'Office Expenses', 'Manufacturing Expenses', 'Packaging'];
for (const month of monthStarts) {
  const count = between(2, 3);
  for (let i = 0; i < count; i++) {
    const category = pick(expenseCategories);
    const amountRupees = category === 'Rent' ? between(28000, 32000) : category === 'Salary' ? between(60000, 95000) : between(1800, 18000);
    try {
      createExpense({
        expense_date: dayInMonth(month.y, month.m),
        category,
        amount: amountRupees * 100,
        payment_mode: pick(['cash', 'bank', 'upi']),
        vendor: category === 'Rent' ? 'Bhosari Industrial Estate' : category === 'Electricity' ? 'MSEDCL' : 'Various vendors',
        description: `${category} for ${month.label}`,
      }, user);
      expenseCount++;
    } catch (e: any) {
      console.warn('Skipped demo expense:', e.message);
    }
  }
}

// Manufacturing demo: enable module and build a simple BOM for a finished part.
db.prepare("UPDATE company SET manufacturing_enabled = 1, updated_at = datetime('now') WHERE id = 1").run();
const finished = productIds.find((p) => p.seed.code === 'PE-BUS-501');
let manufacturingNote = 'Skipped';
if (!finished) {
  const info = db.prepare(`INSERT INTO products (name, code, barcode, category_id, hsn_code, gst_rate, unit, purchase_price, selling_price,
    wholesale_price, min_stock, opening_stock, current_stock, storage_location, status, is_manufactured, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, 'active', 1, ?)`).run(
    'Brake Lever Assembly — Discover 125', 'PE-BUS-501', '890100900001', catId('Bike Components'), '87141000', 28, 'SET',
    24800, 33500, 29800, 30, 'Rack F-2', user.id,
  );
  const finishedId = Number(info.lastInsertRowid);
  const materialFilter = (code: string) => productIds.find((p) => p.seed.code === code)!;
  try {
    const bom = createBom({
      name: 'Brake Lever Assembly — standard batch',
      product_id: finishedId,
      output_qty: 1,
      notes: 'Demo BOM. Consumes raw material and fasteners.',
      items: [
        { material_id: materialFilter('PE-RM-012').id, quantity: 0.45, wastage_pct: 4 },
        { material_id: materialFilter('PE-RM-SW3').id, quantity: 0.08, wastage_pct: 2 },
        { material_id: materialFilter('PE-NUT-010').id, quantity: 2, wastage_pct: 1 },
        { material_id: materialFilter('PE-BOLT-010').id, quantity: 2, wastage_pct: 1 },
        { material_id: materialFilter('PE-WSH-S10').id, quantity: 2, wastage_pct: 0 },
      ],
    }, user);
    const order = produce({ bom_id: bom.id, quantity: 40, production_date: today, labour_cost: 140000, overhead_cost: 85000, notes: 'Demo production batch' }, user);
    manufacturingNote = `Produced 40 sets (${order.order_no})`;
    db.prepare('UPDATE products SET opening_stock = 0 WHERE id = ?').run(finishedId);
  } catch (e: any) {
    manufacturingNote = 'BOM/production skipped: ' + e.message;
  }
}

db.prepare("INSERT INTO settings_kv (key, value) VALUES ('demo_seed', ?)").run(new Date().toISOString());
writeSummary();

function writeSummary() {
  const summary = {
    products: productIds.length + 1,
    customers: customers.length,
    suppliers: suppliers.length,
    purchases: purchaseCount,
    invoices: invoiceCount,
    payments: paymentCount,
    expenses: expenseCount,
    returns: returnCount,
    manufacturing: manufacturingNote,
  };
  console.log('\nDemo data created for PERFECT ENTERPRISES');
  console.table(summary);
  console.log('Sign in with admin@perfectenterprises.in / Admin@12345');
  console.log('Manufacturing module has been enabled.\n');
  closeDb();
}
