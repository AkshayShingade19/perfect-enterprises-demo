/**
 * End-to-end smoke test for the PERFECT ENTERPRISES ERP.
 * Runs against a throwaway SQLite database and a real HTTP server on an ephemeral port.
 * Covers the PRD acceptance scenarios 1–13.
 *
 * Run: npm run test -w server   (or npm test)
 */
import os from 'os';
import path from 'path';
import fs from 'fs';

const runId = `${Date.now()}-${Math.random().toString(16).slice(2, 6)}`;
const dataDir = path.join(os.tmpdir(), `perfect-enterprises-smoke-${runId}`);
process.env.DATA_DIR = dataDir;
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'smoke-test-secret';
process.env.CLIENT_ORIGIN = 'http://localhost:5173';

/* eslint-disable @typescript-eslint/no-var-requires */
const { createApp } = require('../index');
const { closeDb } = require('../db');

interface ApiResult { status: number; data: any; headers: Headers; buffer?: Buffer }

let base = '';
let adminToken = '';

async function req(method: string, url: string, body?: any, token?: string): Promise<ApiResult> {
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(base + url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    return { status: res.status, data: await res.json(), headers: res.headers };
  }
  const buffer = Buffer.from(await res.arrayBuffer());
  return { status: res.status, data: buffer.toString('utf8'), headers: res.headers, buffer };
}

let passed = 0;
let failed = 0;
const results: Array<{ name: string; ok: boolean; detail?: string }> = [];

function check(name: string, ok: boolean, detail?: any) {
  if (ok) {
    passed++;
    console.log(`  PASS  ${name}`);
  } else {
    failed++;
    console.log(`  FAIL  ${name}${detail ? ' — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : ''}`);
  }
  results.push({ name, ok, detail: ok ? undefined : typeof detail === 'string' ? detail : JSON.stringify(detail) });
}

function eq(name: string, actual: any, expected: any) {
  check(name, actual === expected, `expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}

async function main() {
  const app = createApp();
  const server = app.listen(0);
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  const address = server.address() as any;
  base = `http://127.0.0.1:${address.port}`;

  console.log('\nPERFECT ENTERPRISES — PRD smoke test');
  console.log('Temp database:', path.join(dataDir, 'perfect-enterprises.db'), '\n');

  // Health
  const health = await req('GET', '/api/health');
  check('API health endpoint', health.status === 200 && health.data.ok === true, health.data);

  // Scenario 12a: unauthenticated access blocked
  const unauth = await req('GET', '/api/products');
  eq('Unauthenticated API request is rejected (401)', unauth.status, 401);

  // Login
  const login = await req('POST', '/api/auth/login', { email: 'admin@perfectenterprises.in', password: 'Admin@12345' });
  check('Admin can sign in', login.status === 200 && !!login.data.token, login.data);
  adminToken = login.data.token;
  check('Admin receives full permissions', Array.isArray(login.data.user.permissions) && login.data.user.permissions.includes('invoices.write'));

  // Scenario 1: add product
  const productRes = await req('POST', '/api/products', {
    name: 'Smoke Test Fastener M10', code: 'SMOKE-001', hsn_code: '73181500', gst_rate: 18, unit: 'PCS',
    purchase_price: 6000, selling_price: 10000, wholesale_price: 9000, min_stock: 10, opening_stock: 100,
    category_id: null, barcode: '890999900001',
  }, adminToken);
  check('Scenario 1 — create product with opening stock', productRes.status === 201 && productRes.data.product.code === 'SMOKE-001', productRes.data);
  const productId = productRes.data.product?.id;
  const afterCreate = await req('GET', `/api/products/${productId}`, undefined, adminToken);
  eq('Opening stock is recorded for the new product', afterCreate.data.product.current_stock, 100);

  // Duplicate product code rejected
  const dup = await req('POST', '/api/products', { name: 'Duplicate', code: 'SMOKE-001' }, adminToken);
  eq('Duplicate product code is rejected (409)', dup.status, 409);

  // Customers: intra-state and inter-state
  const intraCustomerRes = await req('POST', '/api/customers', {
    name: 'Smoke Intra Customer', mobile: '9000000001', gstin: '27AABCS1234A1Z9', city: 'Pune', state: 'Maharashtra', state_code: '27',
  }, adminToken);
  const interCustomerRes = await req('POST', '/api/customers', {
    name: 'Smoke Inter Customer', mobile: '9000000002', gstin: '24AABCS1234A1Z8', city: 'Ahmedabad', state: 'Gujarat', state_code: '24',
  }, adminToken);
  check('Create intra-state customer', intraCustomerRes.status === 201, intraCustomerRes.data);
  check('Create inter-state customer', interCustomerRes.status === 201, interCustomerRes.data);
  const intraCustomerId = intraCustomerRes.data.customer?.id;
  const interCustomerId = interCustomerRes.data.customer?.id;

  const supplierRes = await req('POST', '/api/suppliers', {
    name: 'Smoke Supplier', mobile: '9000000003', gstin: '27AABCS9999A1Z7', city: 'Pune', state: 'Maharashtra', state_code: '27',
  }, adminToken);
  const supplierId = supplierRes.data.supplier?.id;
  check('Create supplier', supplierRes.status === 201, supplierRes.data);

  // Scenario 2 + 9 (intra-state GST) + 3 (stock decrement)
  const invoiceRes = await req('POST', '/api/invoices', {
    customer_id: intraCustomerId,
    invoice_date: new Date().toISOString().slice(0, 10),
    place_of_supply_code: '27',
    is_gst: true,
    items: [{ product_id: productId, quantity: 5, rate: 10000, discount_type: 'percent', discount_value: 0 }],
  }, adminToken);
  check('Scenario 2 — create tax invoice', invoiceRes.status === 201, invoiceRes.data);
  const invoice = invoiceRes.data.invoice;
  eq('Intra-state invoice splits CGST', invoice?.cgst, 4500);
  eq('Intra-state invoice splits SGST', invoice?.sgst, 4500);
  eq('Intra-state invoice has no IGST', invoice?.igst, 0);
  eq('Invoice grand total is correct', invoice?.grand_total, 59000);
  check('Invoice number is assigned', typeof invoice?.invoice_no === 'string' && invoice.invoice_no.length > 4, invoice?.invoice_no);
  const afterSale = await req('GET', `/api/products/${productId}`, undefined, adminToken);
  eq('Scenario 3 — stock decremented after billing', afterSale.data.product.current_stock, 95);

  // Scenario 4: print log + PDF generation
  const printLog = await req('POST', `/api/invoices/${invoice.id}/print-log`, { size: 'a4' }, adminToken);
  eq('Scenario 4 — print event recorded', printLog.status, 200);
  const pdf = await req('GET', `/api/invoices/${invoice.id}/pdf?size=a4`, undefined, adminToken);
  check('Scenario 4 — A4 invoice PDF generated', pdf.status === 200 && (pdf.headers.get('content-type') || '').includes('application/pdf') && !!pdf.buffer && pdf.buffer.slice(0, 5).toString() === '%PDF-', pdf.status);
  const thermal = await req('GET', `/api/invoices/${invoice.id}/pdf?size=thermal`, undefined, adminToken);
  check('Scenario 5 — 80mm thermal PDF generated', thermal.status === 200 && !!thermal.buffer && thermal.buffer.slice(0, 5).toString() === '%PDF-', thermal.status);
  const a5 = await req('GET', `/api/invoices/${invoice.id}/pdf?size=a5`, undefined, adminToken);
  check('A5 invoice PDF generated', a5.status === 200 && !!a5.buffer && a5.buffer.slice(0, 5).toString() === '%PDF-', a5.status);

  // Scenario 6: partial payment then full payment
  const partial = await req('POST', '/api/payments', {
    invoice_id: invoice.id, amount: 20000, mode: 'upi', reference: 'TEST-UPI-1', payment_date: new Date().toISOString().slice(0, 10),
  }, adminToken);
  check('Scenario 6 — record partial payment', partial.status === 201, partial.data);
  const afterPartial = await req('GET', `/api/invoices/${invoice.id}`, undefined, adminToken);
  eq('Invoice marked partially paid', afterPartial.data.invoice.payment_status, 'partial');
  eq('Invoice amount_paid updated', afterPartial.data.invoice.amount_paid, 20000);
  const balancePayment = await req('POST', '/api/payments', { invoice_id: invoice.id, amount: 39000, mode: 'cash' }, adminToken);
  check('Record final balance payment', balancePayment.status === 201, balancePayment.data);
  const afterPaid = await req('GET', `/api/invoices/${invoice.id}`, undefined, adminToken);
  eq('Invoice marked paid after full settlement', afterPaid.data.invoice.payment_status, 'paid');
  eq('Invoice balance is zero', afterPaid.data.invoice.balance, 0);
  const overpay = await req('POST', '/api/payments', { invoice_id: invoice.id, amount: 100 }, adminToken);
  eq('Overpayment beyond balance is rejected', overpay.status, 400);

  // Scenario 7: purchase increases stock
  const purchaseRes = await req('POST', '/api/purchases', {
    supplier_id: supplierId,
    supplier_bill_no: 'SMOKE-BILL-1',
    purchase_date: new Date().toISOString().slice(0, 10),
    items: [{ product_id: productId, quantity: 10, rate: 6000, gst_rate: 18 }],
  }, adminToken);
  check('Scenario 7 — create purchase', purchaseRes.status === 201, purchaseRes.data);
  const afterPurchase = await req('GET', `/api/products/${productId}`, undefined, adminToken);
  eq('Scenario 7 — purchase increases stock', afterPurchase.data.product.current_stock, 105);
  const purchasePdf = await req('GET', `/api/purchases/${purchaseRes.data.purchase.id}/pdf?size=a4`, undefined, adminToken);
  check('Purchase PDF generated', purchasePdf.status === 200 && !!purchasePdf.buffer && purchasePdf.buffer.slice(0, 5).toString() === '%PDF-');

  // Scenario 8: monthly sales report
  const report = await req('GET', '/api/reports/sales?preset=this_month&group=day', undefined, adminToken);
  check('Scenario 8 — monthly sales report builds', report.status === 200 && Array.isArray(report.data.report?.rows), report.data);
  check('Monthly report includes the smoke invoice', (report.data.report?.rows?.length || 0) >= 1);
  check('Monthly report totals are positive', (report.data.report?.totals?.total || 0) > 0);
  const reportPdf = await req('GET', '/api/reports/sales/export?format=pdf&preset=this_month', undefined, adminToken);
  check('Report PDF export generated', reportPdf.status === 200 && !!reportPdf.buffer && reportPdf.buffer.slice(0, 5).toString() === '%PDF-');
  const reportXlsx = await req('GET', '/api/reports/sales/export?format=xlsx&preset=this_month', undefined, adminToken);
  check('Report Excel export generated', reportXlsx.status === 200 && !!reportXlsx.buffer && reportXlsx.buffer.length > 1000);

  // Scenario 10: inter-state GST -> IGST
  const interInvoiceRes = await req('POST', '/api/invoices', {
    customer_id: interCustomerId,
    place_of_supply_code: '24',
    is_gst: true,
    items: [{ product_id: productId, quantity: 1, rate: 10000, discount_value: 0 }],
  }, adminToken);
  const interInvoice = interInvoiceRes.data.invoice;
  check('Scenario 10 — inter-state invoice created', interInvoiceRes.status === 201, interInvoiceRes.data);
  eq('Inter-state invoice charges IGST', interInvoice?.igst, 1800);
  eq('Inter-state invoice has no CGST', interInvoice?.cgst, 0);
  eq('Inter-state invoice has no SGST', interInvoice?.sgst, 0);
  check('Place of supply is the customer state', interInvoice?.place_of_supply_code === '24', interInvoice?.place_of_supply_code);
  const gstSummary = await req('GET', '/api/gst/summary?preset=this_month', undefined, adminToken);
  check('GST summary endpoint returns output tax', gstSummary.status === 200 && gstSummary.data.output?.tax > 0, gstSummary.data);
  check('GST summary separates IGST', (gstSummary.data.output?.igst || 0) === 1800);

  // Scenario 11: sales return / credit note restores stock
  const stockBeforeReturn = (await req('GET', `/api/products/${productId}`, undefined, adminToken)).data.product.current_stock;
  const saleItems = (await req('GET', `/api/invoices/${invoice.id}`, undefined, adminToken)).data.invoice.items;
  const returnRes = await req('POST', '/api/returns', {
    kind: 'sales_return', invoice_id: invoice.id, reason: 'Smoke test damage', restock: true,
    items: [{ item_id: saleItems[0].id, quantity: 1 }],
  }, adminToken);
  check('Scenario 11 — sales return creates credit note', returnRes.status === 201 && !!returnRes.data.return?.return_no, returnRes.data);
  const stockAfterReturn = (await req('GET', `/api/products/${productId}`, undefined, adminToken)).data.product.current_stock;
  eq('Scenario 11 — returned stock is restored', stockAfterReturn, stockBeforeReturn + 1);
  const returnPdf = await req('GET', `/api/returns/${returnRes.data.return.id}/pdf?size=a4`, undefined, adminToken);
  check('Credit note PDF generated', returnPdf.status === 200 && !!returnPdf.buffer && returnPdf.buffer.slice(0, 5).toString() === '%PDF-');

  // Scenario 12b: role-based access control
  const createUser = await req('POST', '/api/users', {
    name: 'Smoke Billing Operator', email: 'billing.smoke@example.in', password: 'Billing123', role: 'billing_operator',
  }, adminToken);
  check('Admin can create a restricted user', createUser.status === 201, createUser.data);
  const operatorLogin = await req('POST', '/api/auth/login', { email: 'billing.smoke@example.in', password: 'Billing123' });
  const operatorToken = operatorLogin.data.token;
  check('Restricted user can sign in', operatorLogin.status === 200 && !!operatorToken);
  const forbiddenExpenses = await req('GET', '/api/expenses', undefined, operatorToken);
  eq('Scenario 12 — billing operator cannot view expenses (403)', forbiddenExpenses.status, 403);
  const forbiddenSettings = await req('PATCH', '/api/settings', { name: 'Hacked' }, operatorToken);
  eq('Scenario 12 — billing operator cannot change settings (403)', forbiddenSettings.status, 403);
  const forbiddenAudit = await req('GET', '/api/users/audit-logs', undefined, operatorToken);
  eq('Scenario 12 — billing operator cannot read audit log (403)', forbiddenAudit.status, 403);
  const allowedInvoices = await req('GET', '/api/invoices', undefined, operatorToken);
  eq('Billing operator can view invoices', allowedInvoices.status, 200);

  // Scenario 13: backup / restore
  const backupCreate = await req('POST', '/api/backups', {}, adminToken);
  check('Scenario 13 — manual backup created', backupCreate.status === 201 && !!backupCreate.data.backup?.filename, backupCreate.data);
  const backupFile = backupCreate.data.backup?.filename;
  const listBackups = await req('GET', '/api/backups', undefined, adminToken);
  check('Backup list includes the new backup', listBackups.status === 200 && listBackups.data.backups.some((b: any) => b.filename === backupFile));
  const download = await req('GET', `/api/backups/${encodeURIComponent(backupFile)}/download`, undefined, adminToken);
  check('Backup file can be downloaded', download.status === 200 && !!download.buffer && download.buffer.slice(0, 15).toString() === 'SQLite format 3');

  const postBackupProduct = await req('POST', '/api/products', { name: 'Created After Backup', code: 'SMOKE-AFTER-BACKUP' }, adminToken);
  check('Create marker product after backup', postBackupProduct.status === 201, postBackupProduct.data);
  const markerId = postBackupProduct.data.product?.id;
  const restore = await req('POST', `/api/backups/${encodeURIComponent(backupFile)}/restore`, {}, adminToken);
  check('Scenario 13 — backup restored', restore.status === 200 && restore.data.ok === true, restore.data);
  const markerAfterRestore = await req('GET', `/api/products/${markerId}`, undefined, adminToken);
  eq('Scenario 13 — data after backup is rolled back', markerAfterRestore.status, 404);
  const stillLoggedIn = await req('GET', '/api/auth/me', undefined, adminToken);
  check('Session remains valid after restore', stillLoggedIn.status === 200);

  // Unique invoice numbers
  const numbers = await req('GET', '/api/invoices?limit=100', undefined, adminToken);
  const invoiceNumbers = (numbers.data.rows || []).map((r: any) => r.invoice_no);
  check('Invoice numbers are unique', new Set(invoiceNumbers).size === invoiceNumbers.length, invoiceNumbers.length);

  // Audit trail
  const audit = await req('GET', '/api/users/audit-logs?limit=100', undefined, adminToken);
  check('Audit trail records billing actions', audit.status === 200 && audit.data.rows.some((r: any) => String(r.action).startsWith('invoice.')), audit.data?.total);

  console.log(`\nResult: ${passed} passed, ${failed} failed, ${results.length} checks\n`);

  await new Promise<void>((resolve) => server.close(() => resolve()));
  closeDb();
  if (!failed) {
    try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch { /* ignore */ }
  } else {
    console.log('Temp data kept for inspection at:', dataDir, '\n');
  }
  process.exit(failed ? 1 : 0);
}

main().catch((err) => {
  console.error('\nSmoke test crashed:', err);
  try { closeDb(); } catch { /* ignore */ }
  process.exit(1);
});
