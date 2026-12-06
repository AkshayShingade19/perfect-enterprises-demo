import { getDb } from '../db';
import { presetRange, lastNMonths, monthLabel, todayISO, addDays } from '../lib/dates';

export interface ReportColumn { header: string; key: string; width: number; align?: 'left'|'right'|'center'; format?: 'currency'|'number'|'text'|'date'|'percent' }

export interface ReportPayload {
  key: string;
  title: string;
  subtitle: string;
  meta: string[];
  columns: ReportColumn[];
  rows: Array<Record<string, any>>;
  totals?: Record<string, any>;
  summary?: Array<{ label: string; value: any; format?: string }>;
  orientation?: 'portrait' | 'landscape';
  notes?: string;
}

const C = (header: string, key: string, width: number, align: 'left'|'right'|'center' = 'right'): ReportColumn => ({ header, key, width, align, format: 'currency' });
const N = (header: string, key: string, width: number, align: 'left'|'right'|'center' = 'right'): ReportColumn => ({ header, key, width, align, format: 'number' });
const T = (header: string, key: string, width: number, align: 'left'|'right'|'center' = 'left'): ReportColumn => ({ header, key, width, align, format: 'text' });
const D = (header: string, key: string, width: number): ReportColumn => ({ header, key, width, align: 'left', format: 'date' });

export function getRange(params: any) {
  if (params.preset && params.preset !== 'custom' && params.preset !== 'range') return presetRange(params.preset);
  if (params.preset === 'custom' || params.from || params.to) return { from: params.from || null, to: params.to || null, label: 'Custom Range' };
  return presetRange('this_month');
}

function dateFilter(col: string, range: { from: string | null; to: string | null }, args: any[]) {
  const parts: string[] = [];
  if (range.from) { parts.push(`${col} >= ?`); args.push(range.from); }
  if (range.to) { parts.push(`${col} <= ?`); args.push(range.to); }
  return parts;
}

function meta(range: { from: string | null; to: string | null; label: string }) {
  return [`Period: ${range.from ? range.from : 'Beginning'} to ${range.to ? range.to : 'Today'} (${range.label})`];
}

function buildSales(params: any): ReportPayload {
  const db = getDb();
  const range = getRange(params);
  const group = params.group || 'day';
  const args: any[] = [];
  const where = ["i.status = 'finalized'", ...dateFilter('i.invoice_date', range, args)];
  if (params.q) { where.push('(i.invoice_no LIKE ? OR i.customer_name LIKE ?)'); const q = `%${params.q}%`; args.push(q, q); }
  const whereSql = 'WHERE ' + where.join(' AND ');
  let columns: ReportColumn[];
  let rows: any[];
  let groupSel = '';
  let groupBy = '';
  if (group === 'month') { groupSel = "substr(i.invoice_date,1,7) as period"; groupBy = 'period'; }
  else if (group === 'customer') { groupSel = 'i.customer_id, i.customer_name as period'; groupBy = 'i.customer_id, i.customer_name'; }
  else if (group === 'product') { groupSel = "''"; groupBy = ''; }
  else { groupSel = 'i.invoice_date as period'; groupBy = 'i.invoice_date'; }

  if (group === 'product') {
    rows = db.prepare(`SELECT ii.product_name as period, ii.product_code as code, SUM(ii.quantity) as quantity, SUM(ii.taxable_amount) as taxable,
        SUM(ii.gst_amount) as tax, SUM(ii.total) as total
      FROM invoice_items ii JOIN invoices i ON i.id = ii.invoice_id ${whereSql}
      GROUP BY ii.product_id, ii.product_name, ii.product_code ORDER BY total DESC`).all(...args);
    columns = [T('Product', 'period', 32), T('Code', 'code', 14), N('Qty', 'quantity', 10), C('Taxable', 'taxable', 14), C('GST', 'tax', 12), C('Total', 'total', 15)];
  } else {
    rows = db.prepare(`SELECT ${groupSel}, COUNT(*) as invoices, SUM(i.subtotal) as gross, SUM(i.discount_total) as discount,
        SUM(i.taxable_amount) as taxable, SUM(i.cgst) as cgst, SUM(i.sgst) as sgst, SUM(i.igst) as igst,
        SUM(i.grand_total) as total, SUM(i.amount_paid) as paid, SUM(i.grand_total - i.amount_paid - i.credited_amount) as outstanding
      FROM invoices i ${whereSql} GROUP BY ${groupBy} ORDER BY period ${group === 'customer' ? 'ASC' : 'ASC'}`).all(...args);
    columns = [group === 'customer' ? T('Customer', 'period', 30) : D(group === 'month' ? 'Month' : 'Date', 'period', 14),
      N('Invoices', 'invoices', 9), C('Gross', 'gross', 13), C('Discount', 'discount', 11), C('Taxable', 'taxable', 13),
      C('CGST', 'cgst', 10), C('SGST', 'sgst', 10), C('IGST', 'igst', 10), C('Total', 'total', 14), C('Paid', 'paid', 12), C('Outstanding', 'outstanding', 13)];
  }
  const totals = rows.reduce((acc: any, r: any) => {
    for (const c of columns) if (c.key !== 'period' && c.key !== 'code' && typeof r[c.key] === 'number') acc[c.key] = (acc[c.key] || 0) + r[c.key];
    return acc;
  }, {});
  const count = rows.reduce((a: number, r: any) => a + (r.invoices || 0), 0);
  const tax = (totals.cgst || 0) + (totals.sgst || 0) + (totals.igst || 0);
  return {
    key: 'sales', title: 'Sales Report', subtitle: ({ day: 'Day-wise', month: 'Month-wise', customer: 'Customer-wise', product: 'Product-wise' } as Record<string, string>)[group] || 'Sales',
    meta: meta(range), columns, rows, totals, orientation: 'landscape',
    summary: [
      { label: 'Invoices', value: count, format: 'number' },
      { label: 'Taxable Value', value: totals.taxable || 0 },
      { label: 'GST Collected', value: tax },
      { label: 'Total Sales', value: totals.total || 0 },
      { label: 'Outstanding', value: totals.outstanding || 0 },
    ],
  };
}

function buildPurchases(params: any): ReportPayload {
  const db = getDb();
  const range = getRange(params);
  const group = params.group || 'month';
  const args: any[] = [];
  const where = ["p.status = 'finalized'", ...dateFilter('p.purchase_date', range, args)];
  const whereSql = 'WHERE ' + where.join(' AND ');
  let columns: ReportColumn[];
  let rows: any[];
  if (group === 'product') {
    rows = db.prepare(`SELECT pi.product_name as period, pi.product_code as code, SUM(pi.quantity) as quantity, SUM(pi.taxable_amount) as taxable,
        SUM(pi.gst_amount) as tax, SUM(pi.total) as total
      FROM purchase_items pi JOIN purchases p ON p.id = pi.purchase_id ${whereSql}
      GROUP BY pi.product_id, pi.product_name, pi.product_code ORDER BY total DESC`).all(...args);
    columns = [T('Product', 'period', 32), T('Code', 'code', 14), N('Qty', 'quantity', 10), C('Taxable', 'taxable', 14), C('GST', 'tax', 12), C('Total', 'total', 15)];
  } else {
    const groupSel = group === 'supplier' ? 'p.supplier_name as period' : group === 'day' ? 'p.purchase_date as period' : "substr(p.purchase_date,1,7) as period";
    const groupBy = group === 'supplier' ? 'p.supplier_id, p.supplier_name' : group === 'day' ? 'p.purchase_date' : "substr(p.purchase_date,1,7)";
    rows = db.prepare(`SELECT ${groupSel}, COUNT(*) as purchases, SUM(p.taxable_amount) as taxable, SUM(p.cgst) as cgst, SUM(p.sgst) as sgst,
        SUM(p.igst) as igst, SUM(p.grand_total) as total, SUM(p.amount_paid) as paid, SUM(p.grand_total - p.amount_paid - p.debited_amount) as outstanding
      FROM purchases p ${whereSql} GROUP BY ${groupBy} ORDER BY period ASC`).all(...args);
    columns = [group === 'supplier' ? T('Supplier', 'period', 30) : D(group === 'day' ? 'Date' : 'Month', 'period', 14),
      N('Purchases', 'purchases', 10), C('Taxable', 'taxable', 14), C('CGST', 'cgst', 10), C('SGST', 'sgst', 10), C('IGST', 'igst', 10),
      C('Total', 'total', 15), C('Paid', 'paid', 13), C('Outstanding', 'outstanding', 13)];
  }
  const totals = rows.reduce((acc: any, r: any) => {
    for (const c of columns) if (c.key !== 'period' && c.key !== 'code' && typeof r[c.key] === 'number') acc[c.key] = (acc[c.key] || 0) + r[c.key];
    return acc;
  }, {});
  const tax = (totals.cgst || 0) + (totals.sgst || 0) + (totals.igst || 0);
  return {
    key: 'purchases', title: 'Purchase Report', subtitle: `${group === 'month' ? 'Month-wise' : group === 'supplier' ? 'Supplier-wise' : group === 'day' ? 'Day-wise' : 'Product-wise'} purchases`,
    meta: meta(range), columns, rows, totals, orientation: 'landscape',
    summary: [
      { label: 'Purchase Bills', value: totals.purchases || 0, format: 'number' },
      { label: 'Taxable Value', value: totals.taxable || 0 },
      { label: 'Input GST', value: tax },
      { label: 'Total Purchases', value: totals.total || 0 },
      { label: 'Outstanding', value: totals.outstanding || 0 },
    ],
  };
}

function buildInventory(params: any): ReportPayload {
  const db = getDb();
  const view = params.view || 'stock';
  const args: any[] = [];
  const where = ["p.status != 'archived'"];
  if (params.category_id) { where.push('p.category_id = ?'); args.push(Number(params.category_id)); }
  if (view === 'low') where.push('p.current_stock > 0 AND p.current_stock <= p.min_stock');
  if (view === 'out') where.push('p.current_stock <= 0');
  if (params.q) { where.push('(p.name LIKE ? OR p.code LIKE ?)'); const q = `%${params.q}%`; args.push(q, q); }
  const whereSql = 'WHERE ' + where.join(' AND ');
  const rows: any[] = db.prepare(`SELECT p.name, p.code, COALESCE(c.name,'—') as category, p.current_stock as stock, p.min_stock as min_stock, p.unit,
      ROUND(CASE WHEN p.avg_cost > 0 THEN p.avg_cost ELSE p.purchase_price END, 0) as unit_cost,
      ROUND(p.current_stock * CASE WHEN p.avg_cost > 0 THEN p.avg_cost ELSE p.purchase_price END, 0) as value,
      CASE WHEN p.current_stock <= 0 THEN 'Out of stock' WHEN p.current_stock <= p.min_stock THEN 'Low stock' ELSE 'In stock' END as status
    FROM products p LEFT JOIN categories c ON c.id = p.category_id ${whereSql} ORDER BY p.name`).all(...args);
  const totals = {
    stock: rows.reduce((a: number, r: any) => a + r.stock, 0),
    value: rows.reduce((a: number, r: any) => a + r.value, 0),
  };
  const title = view === 'low' ? 'Low Stock Report' : view === 'out' ? 'Out of Stock Report' : view === 'valuation' ? 'Stock Valuation Report' : 'Current Stock Report';
  const columns = [T('Product', 'name', 30), T('Code', 'code', 14), T('Category', 'category', 20), N('Stock', 'stock', 9), N('Min Stock', 'min_stock', 9),
    T('Unit', 'unit', 7, 'center'), C('Avg Cost', 'unit_cost', 11), C('Stock Value', 'value', 14), T('Status', 'status', 12)];
  return {
    key: 'inventory', title, subtitle: 'Inventory position as on ' + todayISO(),
    meta: meta(getRange({ preset: 'all' })), columns, rows: rows.map((r: any) => ({ ...r, stock: Math.round(r.stock * 1000) / 1000 })), totals,
    orientation: 'landscape', summary: [
      { label: 'Products', value: rows.length, format: 'number' },
      { label: 'Units in Stock', value: Math.round(totals.stock * 1000) / 1000, format: 'number' },
      { label: 'Stock Value', value: totals.value },
    ], notes: 'Stock valuation uses weighted average cost (falls back to purchase price).',
  };
}

function buildMovements(params: any): ReportPayload {
  const db = getDb();
  const range = getRange(params);
  const args: any[] = [];
  const where = ['1=1', ...dateFilter('m.movement_date', range, args)];
  if (params.product_id) { where.push('m.product_id = ?'); args.push(Number(params.product_id)); }
  if (params.type && params.type !== 'all') { where.push('m.type = ?'); args.push(params.type); }
  if (params.adjustments === '1') where.push("m.type IN ('adjustment','damage','transfer','opening')");
  const rows: any[] = db.prepare(`SELECT m.movement_date as date, p.name as product, p.code, m.type, m.direction, m.quantity, m.unit_cost as cost,
      m.ref_no, m.reason, m.balance_after as balance
    FROM stock_movements m JOIN products p ON p.id = m.product_id WHERE ${where.join(' AND ')}
    ORDER BY m.movement_date DESC, m.id DESC LIMIT 5000`).all(...args);
  const columns = [D('Date', 'date', 12), T('Product', 'product', 28), T('Code', 'code', 13), T('Type', 'type', 16), T('Direction', 'direction', 8, 'center'),
    N('Qty', 'quantity', 9), C('Unit Cost', 'cost', 11), T('Reference', 'ref_no', 16), T('Reason', 'reason', 26), N('Balance', 'balance', 9)];
  return {
    key: 'movements', title: 'Stock Movement Report', subtitle: 'Complete inventory movement history',
    meta: meta(range), columns, rows, orientation: 'landscape',
    summary: [{ label: 'Movements', value: rows.length, format: 'number' }, { label: 'Units In', value: rows.filter((r: any) => r.direction === 'in').reduce((a: number, r: any) => a + r.quantity, 0), format: 'number' },
      { label: 'Units Out', value: rows.filter((r: any) => r.direction === 'out').reduce((a: number, r: any) => a + r.quantity, 0), format: 'number' }],
  };
}

function buildExpenses(params: any): ReportPayload {
  const db = getDb();
  const range = getRange(params);
  const args: any[] = [];
  const where = ["e.status = 'active'", ...dateFilter('e.expense_date', range, args)];
  if (params.q) { where.push('(e.expense_no LIKE ? OR e.description LIKE ? OR e.vendor LIKE ?)'); const q = `%${params.q}%`; args.push(q, q, q); }
  const whereSql = 'WHERE ' + where.join(' AND ');
  const group = params.group || 'category';
  let rows: any[];
  let columns: ReportColumn[];
  if (group === 'detail') {
    rows = db.prepare(`SELECT e.expense_date as date, e.expense_no as no, e.category, e.vendor, e.description, e.payment_mode as mode, e.amount
      FROM expenses e ${whereSql} ORDER BY e.expense_date DESC`).all(...args);
    columns = [D('Date', 'date', 12), T('Expense No', 'no', 15), T('Category', 'category', 20), T('Vendor', 'vendor', 22), T('Description', 'description', 34), T('Mode', 'mode', 10), C('Amount', 'amount', 14)];
  } else {
    const groupSel = group === 'month' ? "substr(e.expense_date,1,7) as period" : 'e.category as period';
    const groupBy = group === 'month' ? "substr(e.expense_date,1,7)" : 'e.category';
    rows = db.prepare(`SELECT ${groupSel}, COUNT(*) as count, SUM(e.amount) as amount FROM expenses e ${whereSql} GROUP BY ${groupBy} ORDER BY amount DESC`).all(...args);
    columns = [group === 'month' ? D('Month', 'period', 16) : T('Category', 'period', 30), N('Entries', 'count', 10), C('Amount', 'amount', 16)];
  }
  const total = rows.reduce((a: number, r: any) => a + r.amount, 0);
  return {
    key: 'expenses', title: 'Expense Report', subtitle: group === 'detail' ? 'Expense ledger' : group === 'month' ? 'Month-wise expenses' : 'Category-wise expenses',
    meta: meta(range), columns, rows, totals: { amount: total }, orientation: 'portrait',
    summary: [{ label: 'Expense Entries', value: rows.length, format: 'number' }, { label: 'Total Expenses', value: total }],
  };
}

function buildFinancial(params: any): ReportPayload {
  const db = getDb();
  const range = getRange(params);
  const args: any[] = [];
  const dateWhere = dateFilter('i.invoice_date', range, args);
  const rangeSql = dateWhere.length ? 'AND ' + dateWhere.join(' AND ') : '';
  const sales = db.prepare(`SELECT COUNT(*) as invoices, COALESCE(SUM(i.subtotal),0) as gross, COALESCE(SUM(i.discount_total),0) as discount,
      COALESCE(SUM(i.taxable_amount),0) as taxable, COALESCE(SUM(i.cgst+i.sgst+i.igst),0) as tax, COALESCE(SUM(i.grand_total),0) as total,
      COALESCE(SUM(i.grand_total - i.amount_paid - i.credited_amount),0) as outstanding, COALESCE(SUM(i.amount_paid),0) as collected
    FROM invoices i WHERE i.status='finalized' ${rangeSql}`).get(...args) as any;
  const pargs: any[] = [];
  const pDate = dateFilter('p.purchase_date', range, pargs);
  const pRange = pDate.length ? 'AND ' + pDate.join(' AND ') : '';
  const purchases = db.prepare(`SELECT COUNT(*) as bills, COALESCE(SUM(p.taxable_amount),0) as taxable, COALESCE(SUM(p.cgst+p.sgst+p.igst),0) as tax,
      COALESCE(SUM(p.grand_total),0) as total, COALESCE(SUM(p.grand_total - p.amount_paid - p.debited_amount),0) as outstanding
    FROM purchases p WHERE p.status='finalized' ${pRange}`).get(...pargs) as any;
  const eargs: any[] = [];
  const eDate = dateFilter('e.expense_date', range, eargs);
  const eRange = eDate.length ? 'AND ' + eDate.join(' AND ') : '';
  const expenses = db.prepare(`SELECT COALESCE(SUM(e.amount),0) as total FROM expenses e WHERE e.status='active' ${eRange}`).get(...eargs) as any;
  const cogs = db.prepare(`SELECT COALESCE(SUM(ii.cost_amount),0) as cogs FROM invoice_items ii JOIN invoices i ON i.id = ii.invoice_id
    WHERE i.status='finalized' ${rangeSql}`).get(...args) as any;
  const collections = db.prepare(`SELECT COALESCE(SUM(pmt.amount),0) as total FROM payments pmt WHERE pmt.party_type='customer' AND pmt.voided_at IS NULL
    ${range.from ? 'AND pmt.payment_date >= ?' : ''} ${range.to ? 'AND pmt.payment_date <= ?' : ''}`).get(...(range.from || range.to ? [range.from, range.to].filter((v): v is string => !!v) : [])) as any;
  const supplierPayments = db.prepare(`SELECT COALESCE(SUM(pmt.amount),0) as total FROM payments pmt WHERE pmt.party_type='supplier' AND pmt.voided_at IS NULL
    ${range.from ? 'AND pmt.payment_date >= ?' : ''} ${range.to ? 'AND pmt.payment_date <= ?' : ''}`).get(...(range.from || range.to ? [range.from, range.to].filter((v): v is string => !!v) : [])) as any;

  const receivables = (db.prepare(`SELECT COALESCE(SUM(
      c.opening_balance + COALESCE((SELECT SUM(i.grand_total - i.credited_amount) FROM invoices i WHERE i.customer_id = c.id AND i.status='finalized'),0)
      - COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.party_type='customer' AND p.party_id = c.id AND p.voided_at IS NULL),0)
    ),0) as total FROM customers c WHERE c.status != 'archived'`).get() as any).total;
  const payables = (db.prepare(`SELECT COALESCE(SUM(
      s.opening_balance + COALESCE((SELECT SUM(p.grand_total - p.debited_amount) FROM purchases p WHERE p.supplier_id = s.id AND p.status='finalized'),0)
      - COALESCE((SELECT SUM(pm.amount) FROM payments pm WHERE pm.party_type='supplier' AND pm.party_id = s.id AND pm.voided_at IS NULL),0)
    ),0) as total FROM suppliers s WHERE s.status != 'archived'`).get() as any).total;

  const grossProfit = sales.taxable - cogs.cogs;
  const netProfit = grossProfit - expenses.total;
  const months = lastNMonths(12);
  const salesByMonth = db.prepare(`SELECT substr(invoice_date,1,7) as m, COALESCE(SUM(taxable_amount),0) as revenue, COALESCE(SUM(grand_total),0) as sales
    FROM invoices WHERE status='finalized' AND substr(invoice_date,1,7) >= ? GROUP BY m`).all(months[0]) as any[];
  const cogsByMonth = db.prepare(`SELECT substr(i.invoice_date,1,7) as m, COALESCE(SUM(ii.cost_amount),0) as cogs
    FROM invoice_items ii JOIN invoices i ON i.id = ii.invoice_id WHERE i.status='finalized' AND substr(i.invoice_date,1,7) >= ? GROUP BY m`).all(months[0]) as any[];
  const purchasesByMonth = db.prepare(`SELECT substr(purchase_date,1,7) as m, COALESCE(SUM(grand_total),0) as purchases
    FROM purchases WHERE status='finalized' AND substr(purchase_date,1,7) >= ? GROUP BY m`).all(months[0]) as any[];
  const expensesByMonth = db.prepare(`SELECT substr(expense_date,1,7) as m, COALESCE(SUM(amount),0) as expenses
    FROM expenses WHERE status='active' AND substr(expense_date,1,7) >= ? GROUP BY m`).all(months[0]) as any[];
  const colByMonth = db.prepare(`SELECT substr(payment_date,1,7) as m, COALESCE(SUM(amount),0) as collections
    FROM payments WHERE party_type='customer' AND voided_at IS NULL AND substr(payment_date,1,7) >= ? GROUP BY m`).all(months[0]) as any[];
  const rows = months.map((m) => {
    const revenue = salesByMonth.find((x) => x.m === m)?.revenue || 0;
    const cg = cogsByMonth.find((x) => x.m === m)?.cogs || 0;
    const exp = expensesByMonth.find((x) => x.m === m)?.expenses || 0;
    return {
      period: monthLabel(m),
      revenue, cogs: cg, gross_profit: revenue - cg,
      purchases: purchasesByMonth.find((x) => x.m === m)?.purchases || 0,
      expenses: exp, net_profit: revenue - cg - exp,
      collections: colByMonth.find((x) => x.m === m)?.collections || 0,
    };
  });
  const columns: ReportColumn[] = [T('Month', 'period', 12), C('Revenue (Taxable)', 'revenue', 13), C('COGS', 'cogs', 12), C('Gross Profit', 'gross_profit', 13),
    C('Purchases', 'purchases', 13), C('Expenses', 'expenses', 12), C('Net Profit (Est.)', 'net_profit', 14), C('Collections', 'collections', 13)];
  return {
    key: 'financial', title: 'Financial Summary', subtitle: 'Revenue, cost, expenses and profitability',
    meta: meta(range), columns, rows, orientation: 'landscape',
    totals: rows.reduce((acc: any, r: any) => { for (const c of columns) if (c.key !== 'period') acc[c.key] = (acc[c.key] || 0) + (r[c.key] || 0); return acc; }, {}),
    summary: [
      { label: 'Revenue (Taxable)', value: sales.taxable },
      { label: 'GST Collected', value: sales.tax },
      { label: 'COGS', value: cogs.cogs },
      { label: 'Gross Profit', value: grossProfit },
      { label: 'Expenses', value: expenses.total },
      { label: 'Net Profit (Est.)', value: netProfit },
      { label: 'Receivables', value: receivables },
      { label: 'Payables', value: payables },
    ],
    notes: 'Net profit is an estimate using weighted-average COGS (including manufacturing cost) and recorded expenses. It excludes depreciation, interest and tax. GST collected is not revenue.',
  };
}

function buildProfit(params: any): ReportPayload {
  const db = getDb();
  const range = getRange(params);
  const args: any[] = [];
  const where = ["i.status='finalized'", ...dateFilter('i.invoice_date', range, args)];
  const rows: any[] = db.prepare(`SELECT ii.product_name as product, ii.product_code as code, SUM(ii.quantity) as quantity,
      SUM(ii.taxable_amount) as revenue, SUM(ii.cost_amount) as cogs,
      SUM(ii.taxable_amount - ii.cost_amount) as gross_profit,
      CASE WHEN SUM(ii.taxable_amount) > 0 THEN ROUND(SUM(ii.taxable_amount - ii.cost_amount) * 100.0 / SUM(ii.taxable_amount), 2) ELSE 0 END as margin
    FROM invoice_items ii JOIN invoices i ON i.id = ii.invoice_id WHERE ${where.join(' AND ')}
    GROUP BY ii.product_id, ii.product_name, ii.product_code ORDER BY gross_profit DESC`).all(...args);
  const totals = rows.reduce((acc: any, r: any) => {
    acc.quantity += r.quantity; acc.revenue += r.revenue; acc.cogs += r.cogs; acc.gross_profit += r.gross_profit; return acc;
  }, { quantity: 0, revenue: 0, cogs: 0, gross_profit: 0 });
  totals.margin = totals.revenue > 0 ? Math.round((totals.gross_profit * 10000) / totals.revenue) / 100 : 0;
  const columns: ReportColumn[] = [T('Product', 'product', 30), T('Code', 'code', 14), N('Qty Sold', 'quantity', 9), C('Revenue', 'revenue', 14),
    C('COGS', 'cogs', 14), C('Gross Profit', 'gross_profit', 14), { header: 'Margin %', key: 'margin', width: 10, align: 'right', format: 'percent' }];
  return {
    key: 'profit', title: 'Product Profitability', subtitle: 'Gross margin per product, based on weighted-average cost of goods',
    meta: meta(range), columns, rows, totals, orientation: 'landscape',
    summary: [{ label: 'Revenue', value: totals.revenue }, { label: 'COGS', value: totals.cogs }, { label: 'Gross Profit', value: totals.gross_profit }, { label: 'Margin', value: totals.margin, format: 'percent' }],
    notes: 'For manufactured goods, COGS uses the weighted-average production cost including material, labour and overhead. For traded goods it uses weighted-average purchase cost.',
  };
}

function buildGst(params: any, kind: 'sales' | 'purchase' | 'hsn'): ReportPayload {
  const db = getDb();
  const range = getRange(params);
  const args: any[] = [];
  if (kind === 'purchase') {
    const where = ["p.status='finalized'", 'p.is_gst=1', ...dateFilter('p.purchase_date', range, args)];
    const rows: any[] = db.prepare(`SELECT pi.hsn_code as hsn, pi.gst_rate as rate, SUM(pi.quantity) as quantity, SUM(pi.taxable_amount) as taxable,
        SUM(pi.cgst) as cgst, SUM(pi.sgst) as sgst, SUM(pi.igst) as igst, SUM(pi.gst_amount) as tax, SUM(pi.total) as total
      FROM purchase_items pi JOIN purchases p ON p.id=pi.purchase_id WHERE ${where.join(' AND ')} GROUP BY pi.hsn_code, pi.gst_rate ORDER BY pi.gst_rate DESC`).all(...args);
    const columns: ReportColumn[] = [T('HSN / SAC', 'hsn', 14), { header: 'GST Rate', key: 'rate', width: 9, align: 'right', format: 'percent' }, N('Qty', 'quantity', 9),
      C('Taxable', 'taxable', 14), C('CGST', 'cgst', 12), C('SGST', 'sgst', 12), C('IGST', 'igst', 12), C('Total Tax', 'tax', 13), C('Invoice Total', 'total', 15)];
    const totals = rows.reduce((a: any, r: any) => { for (const k of ['quantity', 'taxable', 'cgst', 'sgst', 'igst', 'tax', 'total']) a[k] = (a[k] || 0) + r[k]; return a; }, {});
    return {
      key: 'gst-purchase', title: 'Input GST Summary', subtitle: 'GST paid on purchases (Input Tax Credit)',
      meta: meta(range), columns, rows, totals, orientation: 'landscape',
      summary: [{ label: 'Taxable Purchases', value: totals.taxable || 0 }, { label: 'CGST', value: totals.cgst || 0 }, { label: 'SGST', value: totals.sgst || 0 }, { label: 'IGST', value: totals.igst || 0 }, { label: 'Total ITC', value: totals.tax || 0 }],
    };
  }
  const where = ["i.status='finalized'", 'i.is_gst=1', ...dateFilter('i.invoice_date', range, args)];
  if (kind === 'hsn') {
    const rows: any[] = db.prepare(`SELECT COALESCE(NULLIF(ii.hsn_code,''),'—') as hsn, ii.gst_rate as rate, SUM(ii.quantity) as quantity, SUM(ii.taxable_amount) as taxable,
        SUM(ii.cgst) as cgst, SUM(ii.sgst) as sgst, SUM(ii.igst) as igst, SUM(ii.gst_amount) as tax, SUM(ii.total) as total
      FROM invoice_items ii JOIN invoices i ON i.id=ii.invoice_id WHERE ${where.join(' AND ')} GROUP BY hsn, ii.gst_rate ORDER BY hsn, rate`).all(...args);
    const totals = rows.reduce((a: any, r: any) => { for (const k of ['quantity', 'taxable', 'cgst', 'sgst', 'igst', 'tax', 'total']) a[k] = (a[k] || 0) + r[k]; return a; }, {});
    return {
      key: 'gst-hsn', title: 'HSN-wise Sales Summary', subtitle: 'GSTR-1 HSN summary data',
      meta: meta(range), columns: [T('HSN / SAC', 'hsn', 14), { header: 'GST Rate', key: 'rate', width: 9, align: 'right', format: 'percent' }, N('Qty', 'quantity', 9),
        C('Taxable', 'taxable', 14), C('CGST', 'cgst', 12), C('SGST', 'sgst', 12), C('IGST', 'igst', 12), C('Total Tax', 'tax', 13), C('Total', 'total', 15)],
      rows, totals, orientation: 'landscape',
      summary: [{ label: 'Taxable Value', value: totals.taxable || 0 }, { label: 'CGST', value: totals.cgst || 0 }, { label: 'SGST', value: totals.sgst || 0 }, { label: 'IGST', value: totals.igst || 0 }, { label: 'Total Tax', value: totals.tax || 0 }],
    };
  }
  const rows: any[] = db.prepare(`SELECT ii.gst_rate as rate, SUM(ii.taxable_amount) as taxable, SUM(ii.cgst) as cgst, SUM(ii.sgst) as sgst,
      SUM(ii.igst) as igst, SUM(ii.gst_amount) as tax, SUM(ii.total) as total
    FROM invoice_items ii JOIN invoices i ON i.id=ii.invoice_id WHERE ${where.join(' AND ')} GROUP BY ii.gst_rate ORDER BY ii.gst_rate`).all(...args);
  const totals = rows.reduce((a: any, r: any) => { for (const k of ['taxable', 'cgst', 'sgst', 'igst', 'tax', 'total']) a[k] = (a[k] || 0) + r[k]; return a; }, {});
  return {
    key: 'gst-sales', title: 'Output GST Summary', subtitle: 'GST collected on sales (rate-wise)',
    meta: meta(range), columns: [{ header: 'GST Rate', key: 'rate', width: 10, align: 'right', format: 'percent' }, C('Taxable Value', 'taxable', 16),
      C('CGST', 'cgst', 14), C('SGST', 'sgst', 14), C('IGST', 'igst', 14), C('Total Tax', 'tax', 14), C('Invoice Value', 'total', 16)],
    rows, totals, orientation: 'portrait',
    summary: [{ label: 'Taxable Sales', value: totals.taxable || 0 }, { label: 'CGST', value: totals.cgst || 0 }, { label: 'SGST', value: totals.sgst || 0 }, { label: 'IGST', value: totals.igst || 0 }, { label: 'Total GST', value: totals.tax || 0 }],
  };
}

function buildReceivables(params: any): ReportPayload {
  const db = getDb();
  const range = getRange({ preset: 'all' });
  const rows: any[] = db.prepare(`SELECT c.name as customer, c.mobile, c.gstin, c.opening_balance as opening,
      COALESCE((SELECT SUM(i.grand_total - i.credited_amount) FROM invoices i WHERE i.customer_id=c.id AND i.status='finalized'),0) as invoiced,
      COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.party_type='customer' AND p.party_id=c.id AND p.voided_at IS NULL),0) as received,
      c.opening_balance + COALESCE((SELECT SUM(i.grand_total - i.credited_amount) FROM invoices i WHERE i.customer_id=c.id AND i.status='finalized'),0)
        - COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.party_type='customer' AND p.party_id=c.id AND p.voided_at IS NULL),0) as outstanding,
      c.credit_limit
    FROM customers c WHERE c.status='active' ORDER BY outstanding DESC`).all();
  const filtered = rows.filter((r: any) => r.outstanding > 0);
  const total = filtered.reduce((a: number, r: any) => a + r.outstanding, 0);
  return {
    key: 'receivables', title: 'Customer Outstanding (Receivables)', subtitle: 'All outstanding customer balances',
    meta: meta(range), orientation: 'landscape',
    columns: [T('Customer', 'customer', 26), T('Mobile', 'mobile', 14), T('GSTIN', 'gstin', 16), C('Opening', 'opening', 12), C('Invoiced', 'invoiced', 14), C('Received', 'received', 14), C('Outstanding', 'outstanding', 14), C('Credit Limit', 'credit_limit', 13)],
    rows: filtered, totals: { opening: filtered.reduce((a: number, r: any) => a + r.opening, 0), invoiced: filtered.reduce((a: number, r: any) => a + r.invoiced, 0), received: filtered.reduce((a: number, r: any) => a + r.received, 0), outstanding: total },
    summary: [{ label: 'Customers with Dues', value: filtered.length, format: 'number' }, { label: 'Total Receivable', value: total }],
  };
}

function buildPayables(params: any): ReportPayload {
  const db = getDb();
  const rows: any[] = db.prepare(`SELECT s.name as supplier, s.mobile, s.gstin, s.opening_balance as opening,
      COALESCE((SELECT SUM(p.grand_total - p.debited_amount) FROM purchases p WHERE p.supplier_id=s.id AND p.status='finalized'),0) as purchased,
      COALESCE((SELECT SUM(pm.amount) FROM payments pm WHERE pm.party_type='supplier' AND pm.party_id=s.id AND pm.voided_at IS NULL),0) as paid,
      s.opening_balance + COALESCE((SELECT SUM(p.grand_total - p.debited_amount) FROM purchases p WHERE p.supplier_id=s.id AND p.status='finalized'),0)
        - COALESCE((SELECT SUM(pm.amount) FROM payments pm WHERE pm.party_type='supplier' AND pm.party_id=s.id AND pm.voided_at IS NULL),0) as outstanding
    FROM suppliers s WHERE s.status='active' ORDER BY outstanding DESC`).all();
  const filtered = rows.filter((r: any) => r.outstanding > 0);
  const total = filtered.reduce((a: number, r: any) => a + r.outstanding, 0);
  return {
    key: 'payables', title: 'Supplier Outstanding (Payables)', subtitle: 'All outstanding supplier balances',
    meta: meta(getRange({ preset: 'all' })), orientation: 'landscape',
    columns: [T('Supplier', 'supplier', 26), T('Mobile', 'mobile', 14), T('GSTIN', 'gstin', 16), C('Opening', 'opening', 12), C('Purchased', 'purchased', 14), C('Paid', 'paid', 14), C('Outstanding', 'outstanding', 14)],
    rows: filtered, totals: { opening: filtered.reduce((a: number, r: any) => a + r.opening, 0), purchased: filtered.reduce((a: number, r: any) => a + r.purchased, 0), paid: filtered.reduce((a: number, r: any) => a + r.paid, 0), outstanding: total },
    summary: [{ label: 'Suppliers with Dues', value: filtered.length, format: 'number' }, { label: 'Total Payable', value: total }],
  };
}

function buildReturns(params: any): ReportPayload {
  const db = getDb();
  const range = getRange(params);
  const args: any[] = [];
  const where = ['1=1', ...dateFilter('r.return_date', range, args)];
  if (params.kind && params.kind !== 'all') { where.push('r.kind = ?'); args.push(params.kind); }
  const rows: any[] = db.prepare(`SELECT r.return_date as date, r.return_no as no, CASE WHEN r.kind='sales_return' THEN 'Sales Return' ELSE 'Purchase Return' END as kind,
      r.party_name as party, COALESCE(i.invoice_no, p.purchase_no, '—') as reference, r.taxable_amount as taxable, r.cgst as cgst, r.sgst as sgst, r.igst as igst, r.total as total
    FROM returns r LEFT JOIN invoices i ON i.id=r.invoice_id LEFT JOIN purchases p ON p.id=r.purchase_id WHERE ${where.join(' AND ')} ORDER BY r.return_date DESC`).all(...args);
  const totals = rows.reduce((a: any, r: any) => { for (const k of ['taxable', 'cgst', 'sgst', 'igst', 'total']) a[k] = (a[k] || 0) + r[k]; return a; }, {});
  return {
    key: 'returns', title: 'Returns Register', subtitle: 'Credit notes and debit notes issued',
    meta: meta(range), orientation: 'landscape',
    columns: [D('Date', 'date', 12), T('Note No', 'no', 15), T('Type', 'kind', 14), T('Party', 'party', 24), T('Reference', 'reference', 15), C('Taxable', 'taxable', 13), C('CGST', 'cgst', 10), C('SGST', 'sgst', 10), C('IGST', 'igst', 10), C('Total', 'total', 14)],
    rows, totals, summary: [{ label: 'Returns', value: rows.length, format: 'number' }, { label: 'Total Value', value: totals.total || 0 }],
  };
}

function buildManufacturing(params: any): ReportPayload {
  const db = getDb();
  const range = getRange(params);
  const args: any[] = [];
  const where = ['po.status != \'cancelled\'', ...dateFilter('po.production_date', range, args)];
  const rows: any[] = db.prepare(`SELECT po.production_date as date, po.order_no as no, p.name as product, p.code, po.quantity, po.wastage_qty as wastage,
      po.material_cost as material, po.labour_cost as labour, po.overhead_cost as overhead, po.total_cost as cost,
      CASE WHEN po.quantity > 0 THEN ROUND(po.total_cost * 1.0 / po.quantity, 0) ELSE 0 END as unit_cost, po.status
    FROM production_orders po JOIN products p ON p.id=po.product_id WHERE ${where.join(' AND ')} ORDER BY po.production_date DESC`).all(...args);
  const totals = rows.reduce((a: any, r: any) => { for (const k of ['quantity', 'wastage', 'material', 'labour', 'overhead', 'cost']) a[k] = (a[k] || 0) + r[k]; return a; }, {});
  return {
    key: 'manufacturing', title: 'Production Report', subtitle: 'Manufacturing output and production cost',
    meta: meta(range), orientation: 'landscape',
    columns: [D('Date', 'date', 12), T('Order No', 'no', 14), T('Product', 'product', 24), N('Qty', 'quantity', 9), N('Wastage', 'wastage', 9),
      C('Material', 'material', 12), C('Labour', 'labour', 11), C('Overhead', 'overhead', 11), C('Total Cost', 'cost', 13), C('Unit Cost', 'unit_cost', 11), T('Status', 'status', 9)],
    rows, totals, summary: [{ label: 'Production Orders', value: rows.length, format: 'number' }, { label: 'Units Produced', value: totals.quantity || 0, format: 'number' }, { label: 'Production Cost', value: totals.cost || 0 }],
  };
}

export function buildReport(type: string, params: any): ReportPayload {
  switch (type) {
    case 'sales': return buildSales(params);
    case 'purchases': return buildPurchases(params);
    case 'inventory': return buildInventory(params);
    case 'movements': return buildMovements(params);
    case 'adjustments': return buildMovements({ ...params, adjustments: '1' });
    case 'expenses': return buildExpenses(params);
    case 'financial': return buildFinancial(params);
    case 'profit': return buildProfit(params);
    case 'gst-sales': return buildGst(params, 'sales');
    case 'gst-purchase': return buildGst(params, 'purchase');
    case 'gst-hsn': return buildGst(params, 'hsn');
    case 'receivables': return buildReceivables(params);
    case 'payables': return buildPayables(params);
    case 'returns': return buildReturns(params);
    case 'manufacturing': return buildManufacturing(params);
    default: return buildSales(params);
  }
}

export { todayISO };
