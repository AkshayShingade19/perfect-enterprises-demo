import { Router } from 'express';
import { getDb } from '../db';
import { authRequired } from '../auth';
import { ah } from '../lib/http';
import { hasPermission } from '../lib/permissions';

const router = Router();
router.use(authRequired);

router.get('/', ah((req, res) => {
  const q = String(req.query.q || '').trim();
  if (q.length < 2) return res.json({ query: q, groups: [] });
  const db = getDb();
  const role = req.user!.role;
  const like = `%${q}%`;
  const groups: any[] = [];

  if (hasPermission(role, 'invoices.view')) {
    const items = db.prepare(`SELECT id, invoice_no, customer_name, invoice_date, grand_total, payment_status, status FROM invoices
      WHERE invoice_no LIKE ? OR customer_name LIKE ? OR customer_gstin LIKE ? ORDER BY id DESC LIMIT 6`).all(like, like, like).map((r: any) => ({
      id: r.id, title: r.invoice_no, subtitle: r.customer_name, meta: `${r.invoice_date} · ₹${(r.grand_total / 100).toFixed(2)} · ${r.payment_status}`, href: `/invoices/${r.id}`, badge: r.status,
    }));
    if (items.length) groups.push({ type: 'invoices', label: 'Invoices', items });
  }
  if (hasPermission(role, 'customers.view')) {
    const items = db.prepare(`SELECT id, name, company_name, mobile, gstin, city FROM customers WHERE status != 'archived'
      AND (name LIKE ? OR company_name LIKE ? OR mobile LIKE ? OR gstin LIKE ? OR email LIKE ?) ORDER BY name LIMIT 6`).all(like, like, like, like, like).map((r: any) => ({
      id: r.id, title: r.name, subtitle: r.company_name || r.mobile || '', meta: [r.mobile, r.city, r.gstin].filter(Boolean).join(' · '), href: `/customers/${r.id}`, badge: 'customer',
    }));
    if (items.length) groups.push({ type: 'customers', label: 'Customers', items });
  }
  if (hasPermission(role, 'products.view')) {
    const items = db.prepare(`SELECT id, name, code, barcode, selling_price, current_stock, unit FROM products WHERE status != 'archived'
      AND (name LIKE ? OR code LIKE ? OR barcode LIKE ?) ORDER BY name LIMIT 6`).all(like, like, like).map((r: any) => ({
      id: r.id, title: r.name, subtitle: r.code, meta: `₹${(r.selling_price / 100).toFixed(2)} · Stock ${r.current_stock} ${r.unit}`, href: `/products?open=${r.id}`, badge: 'product',
    }));
    if (items.length) groups.push({ type: 'products', label: 'Products', items });
  }
  if (hasPermission(role, 'suppliers.view')) {
    const items = db.prepare(`SELECT id, name, company_name, mobile, gstin FROM suppliers WHERE status != 'archived'
      AND (name LIKE ? OR company_name LIKE ? OR mobile LIKE ? OR gstin LIKE ?) ORDER BY name LIMIT 6`).all(like, like, like, like).map((r: any) => ({
      id: r.id, title: r.name, subtitle: r.company_name || '', meta: [r.mobile, r.gstin].filter(Boolean).join(' · '), href: `/suppliers/${r.id}`, badge: 'supplier',
    }));
    if (items.length) groups.push({ type: 'suppliers', label: 'Suppliers', items });
  }
  if (hasPermission(role, 'purchases.view')) {
    const items = db.prepare(`SELECT id, purchase_no, supplier_name, purchase_date, grand_total, payment_status FROM purchases
      WHERE purchase_no LIKE ? OR supplier_name LIKE ? OR supplier_bill_no LIKE ? ORDER BY id DESC LIMIT 6`).all(like, like, like).map((r: any) => ({
      id: r.id, title: r.purchase_no, subtitle: r.supplier_name, meta: `${r.purchase_date} · ₹${(r.grand_total / 100).toFixed(2)}`, href: `/purchases/${r.id}`, badge: r.payment_status,
    }));
    if (items.length) groups.push({ type: 'purchases', label: 'Purchases', items });
  }
  if (hasPermission(role, 'payments.view')) {
    const items = db.prepare(`SELECT id, receipt_no, party_name, payment_date, amount, mode, invoice_id FROM payments
      WHERE voided_at IS NULL AND (receipt_no LIKE ? OR party_name LIKE ? OR reference LIKE ?) ORDER BY id DESC LIMIT 6`).all(like, like, like).map((r: any) => ({
      id: r.id, title: r.receipt_no, subtitle: r.party_name, meta: `${r.payment_date} · ₹${(r.amount / 100).toFixed(2)} · ${r.mode}`, href: r.invoice_id ? `/invoices/${r.invoice_id}` : '/payments', badge: 'payment',
    }));
    if (items.length) groups.push({ type: 'payments', label: 'Payments', items });
  }

  res.json({ query: q, groups });
}));

export default router;
