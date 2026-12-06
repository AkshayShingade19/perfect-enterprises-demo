import { Router } from 'express';
import { getDb } from '../db';
import { authRequired, requirePerm } from '../auth';
import { ah } from '../lib/http';
import { addDays, lastNMonths, monthLabel, presetRange, todayISO } from '../lib/dates';

const router = Router();
router.use(authRequired);

function rangeDates(req: any) {
  return presetRange(req.query.preset || 'this_month', req.query.from, req.query.to);
}

router.get('/', requirePerm('dashboard.view'), ah((req, res) => {
  const db = getDb();
  const range = rangeDates(req);
  const today = todayISO();
  const monthStart = today.slice(0, 7) + '-01';
  const args: any[] = [];
  const rf = range.from ? 'AND i.invoice_date >= ?' : '';
  const rt = range.to ? 'AND i.invoice_date <= ?' : '';
  if (range.from) args.push(range.from);
  if (range.to) args.push(range.to);
  const rangeWhere = `${rf} ${rt}`;

  const salesRange = db.prepare(`SELECT COUNT(*) as invoices, COALESCE(SUM(i.grand_total),0) as total,
      COALESCE(SUM(i.taxable_amount),0) as taxable, COALESCE(SUM(i.cgst+i.sgst+i.igst),0) as tax,
      COALESCE(SUM(i.amount_paid),0) as collected, COALESCE(SUM(i.grand_total - i.amount_paid - i.credited_amount),0) as outstanding
    FROM invoices i WHERE i.status='finalized' ${rangeWhere}`).get(...args) as any;
  const todaySales = db.prepare(`SELECT COALESCE(SUM(grand_total),0) as total, COUNT(*) as count FROM invoices WHERE status='finalized' AND invoice_date = ?`).get(today) as any;
  const monthSales = db.prepare(`SELECT COALESCE(SUM(grand_total),0) as total, COUNT(*) as count FROM invoices WHERE status='finalized' AND invoice_date >= ?`).get(monthStart) as any;
  const allSales = db.prepare(`SELECT COALESCE(SUM(grand_total),0) as total, COUNT(*) as count FROM invoices WHERE status='finalized'`).get() as any;
  const allPurchases = db.prepare(`SELECT COALESCE(SUM(grand_total),0) as total, COUNT(*) as count FROM purchases WHERE status='finalized'`).get() as any;
  const rangePurchases = db.prepare(`SELECT COALESCE(SUM(grand_total),0) as total FROM purchases WHERE status='finalized'
    ${range.from ? 'AND purchase_date >= ?' : ''} ${range.to ? 'AND purchase_date <= ?' : ''}`).get(...args) as any;
  const products = db.prepare(`SELECT COUNT(*) as products,
      COALESCE(SUM(current_stock * CASE WHEN avg_cost > 0 THEN avg_cost ELSE purchase_price END),0) as stock_value,
      SUM(CASE WHEN current_stock <= 0 THEN 1 ELSE 0 END) as out_of_stock,
      SUM(CASE WHEN current_stock > 0 AND current_stock <= min_stock THEN 1 ELSE 0 END) as low_stock
    FROM products WHERE status != 'archived'`).get() as any;
  const customers = db.prepare(`SELECT COUNT(*) as customers FROM customers WHERE status != 'archived'`).get() as any;
  const suppliers = db.prepare(`SELECT COUNT(*) as suppliers FROM suppliers WHERE status != 'archived'`).get() as any;
  const receivables = (db.prepare(`SELECT COALESCE(SUM(c.opening_balance
      + COALESCE((SELECT SUM(i.grand_total - i.credited_amount) FROM invoices i WHERE i.customer_id=c.id AND i.status='finalized'),0)
      - COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.party_type='customer' AND p.party_id=c.id AND p.voided_at IS NULL),0)
    ),0) as total FROM customers c WHERE c.status != 'archived'`).get() as any).total;
  const payables = (db.prepare(`SELECT COALESCE(SUM(s.opening_balance
      + COALESCE((SELECT SUM(p.grand_total - p.debited_amount) FROM purchases p WHERE p.supplier_id=s.id AND p.status='finalized'),0)
      - COALESCE((SELECT SUM(pm.amount) FROM payments pm WHERE pm.party_type='supplier' AND pm.party_id=s.id AND pm.voided_at IS NULL),0)
    ),0) as total FROM suppliers s WHERE s.status != 'archived'`).get() as any).total;
  const expenses = db.prepare(`SELECT COALESCE(SUM(amount),0) as total FROM expenses WHERE status='active'
    ${range.from ? 'AND expense_date >= ?' : ''} ${range.to ? 'AND expense_date <= ?' : ''}`).get(...args) as any;
  const cogs = db.prepare(`SELECT COALESCE(SUM(ii.cost_amount),0) as total FROM invoice_items ii JOIN invoices i ON i.id=ii.invoice_id
    WHERE i.status='finalized' ${rangeWhere}`).get(...args) as any;
  const pending = db.prepare(`SELECT COUNT(*) as count, COALESCE(SUM(grand_total - amount_paid - credited_amount),0) as total
    FROM invoices WHERE status='finalized' AND (grand_total - amount_paid - credited_amount) > 0`).get() as any;
  const estimatedProfit = salesRange.taxable - cogs.total - expenses.total;

  const months = lastNMonths(12);
  const salesMonthly = db.prepare(`SELECT substr(invoice_date,1,7) as m, COALESCE(SUM(grand_total),0) as total, COUNT(*) as count
    FROM invoices WHERE status='finalized' AND substr(invoice_date,1,7) >= ? GROUP BY m`).all(months[0]) as any[];
  const purchasesMonthly = db.prepare(`SELECT substr(purchase_date,1,7) as m, COALESCE(SUM(grand_total),0) as total
    FROM purchases WHERE status='finalized' AND substr(purchase_date,1,7) >= ? GROUP BY m`).all(months[0]) as any[];
  const expensesMonthly = db.prepare(`SELECT substr(expense_date,1,7) as m, COALESCE(SUM(amount),0) as total
    FROM expenses WHERE status='active' AND substr(expense_date,1,7) >= ? GROUP BY m`).all(months[0]) as any[];
  const monthly = months.map((m) => ({
    month: m, label: monthLabel(m),
    sales: salesMonthly.find((x) => x.m === m)?.total || 0,
    purchases: purchasesMonthly.find((x) => x.m === m)?.total || 0,
    expenses: expensesMonthly.find((x) => x.m === m)?.total || 0,
  }));

  const dayFrom = range.from && range.to ? range.from : addDays(today, -29);
  const dayTo = range.to && range.from ? range.to : today;
  const dailyRows = db.prepare(`SELECT invoice_date as date, COALESCE(SUM(grand_total),0) as sales FROM invoices
    WHERE status='finalized' AND invoice_date >= ? AND invoice_date <= ? GROUP BY invoice_date`).all(dayFrom, dayTo) as any[];
  const dailyPurchases = db.prepare(`SELECT purchase_date as date, COALESCE(SUM(grand_total),0) as purchases FROM purchases
    WHERE status='finalized' AND purchase_date >= ? AND purchase_date <= ? GROUP BY purchase_date`).all(dayFrom, dayTo) as any[];
  const daily: any[] = [];
  for (let d = dayFrom; d <= dayTo && daily.length < 93; d = addDays(d, 1)) {
    daily.push({
      date: d, label: d.slice(8) + '/' + d.slice(5, 7),
      sales: dailyRows.find((x) => x.date === d)?.sales || 0,
      purchases: dailyPurchases.find((x) => x.date === d)?.purchases || 0,
    });
  }

  const topProducts = db.prepare(`SELECT ii.product_name as name, ii.product_code as code, SUM(ii.quantity) as quantity,
      SUM(ii.taxable_amount) as revenue
    FROM invoice_items ii JOIN invoices i ON i.id=ii.invoice_id WHERE i.status='finalized' ${rangeWhere}
    GROUP BY ii.product_id, ii.product_name, ii.product_code ORDER BY revenue DESC LIMIT 7`).all(...args);
  const topCustomers = db.prepare(`SELECT i.customer_id as id, i.customer_name as name, COUNT(*) as invoices, SUM(i.grand_total) as total
    FROM invoices i WHERE i.status='finalized' ${rangeWhere} GROUP BY i.customer_id, i.customer_name ORDER BY total DESC LIMIT 7`).all(...args);
  const stockOverview = db.prepare(`SELECT COALESCE(c.name,'Uncategorised') as category, COUNT(p.id) as products,
      COALESCE(SUM(p.current_stock),0) as units,
      COALESCE(SUM(p.current_stock * CASE WHEN p.avg_cost > 0 THEN p.avg_cost ELSE p.purchase_price END),0) as value
    FROM products p LEFT JOIN categories c ON c.id=p.category_id WHERE p.status != 'archived'
    GROUP BY COALESCE(c.name,'Uncategorised') ORDER BY value DESC LIMIT 8`).all();

  const recentInvoices = db.prepare(`SELECT i.id, i.invoice_no, i.invoice_date, i.customer_name, i.grand_total, i.payment_status, i.status
    FROM invoices i ORDER BY i.id DESC LIMIT 6`).all();
  const recentPurchases = db.prepare(`SELECT p.id, p.purchase_no, p.purchase_date, p.supplier_name, p.grand_total, p.payment_status, p.status
    FROM purchases p ORDER BY p.id DESC LIMIT 5`).all();
  const recentPayments = db.prepare(`SELECT p.id, p.receipt_no, p.payment_date, p.party_name, p.party_type, p.amount, p.mode
    FROM payments p WHERE p.voided_at IS NULL ORDER BY p.id DESC LIMIT 5`).all();
  const recentProducts = db.prepare(`SELECT id, name, code, selling_price, current_stock, created_at FROM products WHERE status != 'archived' ORDER BY id DESC LIMIT 5`).all();
  const lowStockProducts = db.prepare(`SELECT id, name, code, current_stock, min_stock, unit FROM products
    WHERE status='active' AND current_stock <= min_stock ORDER BY (current_stock - min_stock) ASC LIMIT 8`).all();
  const overdue = db.prepare(`SELECT COUNT(*) as count, COALESCE(SUM(grand_total - amount_paid - credited_amount),0) as total
    FROM invoices WHERE status='finalized' AND due_date < ? AND (grand_total - amount_paid - credited_amount) > 0`).get(today) as any;
  const dueSoon = db.prepare(`SELECT COUNT(*) as count, COALESCE(SUM(grand_total - amount_paid - credited_amount),0) as total
    FROM invoices WHERE status='finalized' AND due_date >= ? AND due_date <= ? AND (grand_total - amount_paid - credited_amount) > 0`).get(today, addDays(today, 7)) as any;

  const alertPrefs = (() => { try { return JSON.parse((db.prepare('SELECT alert_prefs FROM company WHERE id=1').get() as any)?.alert_prefs || '{}'); } catch { return {}; } })();

  res.json({
    range,
    stats: {
      today_sales: todaySales.total, today_invoices: todaySales.count,
      month_sales: monthSales.total, month_invoices: monthSales.count,
      range_sales: salesRange.total, range_invoices: salesRange.invoices, range_taxable: salesRange.taxable,
      total_sales: allSales.total, total_invoice_count: allSales.count,
      total_purchases: allPurchases.total, total_purchase_count: allPurchases.count,
      range_purchases: rangePurchases.total,
      total_products: products.products, total_customers: customers.customers, total_suppliers: suppliers.suppliers,
      stock_value: products.stock_value, low_stock: products.low_stock, out_of_stock: products.out_of_stock,
      pending_payments: pending.total, pending_invoice_count: pending.count,
      total_outstanding: receivables, total_payables: payables,
      total_expenses: expenses.total, cogs: cogs.total, gross_profit: salesRange.taxable - cogs.total,
      estimated_profit: estimatedProfit, range_tax: salesRange.tax, range_collected: salesRange.collected, range_outstanding: salesRange.outstanding,
    },
    monthly, daily,
    top_products: topProducts, top_customers: topCustomers, stock_overview: stockOverview,
    recent: { invoices: recentInvoices, purchases: recentPurchases, payments: recentPayments, products: recentProducts },
    low_stock_products: lowStockProducts,
    alerts: {
      overdue_count: overdue.count, overdue_amount: overdue.total,
      due_soon_count: dueSoon.count, due_soon_amount: dueSoon.total,
      low_stock: products.low_stock, out_of_stock: products.out_of_stock,
      pending_payments: pending.total, pending_invoice_count: pending.count,
      prefs: { lowStock: true, overdue: true, payments: true, activity: true, ...alertPrefs },
    },
  });
}));

export default router;
