import { Router } from 'express';
import { getDb } from '../db';
import { authRequired, requirePerm } from '../auth';
import { ah } from '../lib/http';
import { addDays, todayISO } from '../lib/dates';
import { hasPermission } from '../lib/permissions';
import { writeAudit } from '../lib/audit';

const router = Router();
router.use(authRequired);

router.get('/', ah((req, res) => {
  const db = getDb();
  const role = req.user!.role;
  const company = db.prepare('SELECT alert_prefs FROM company WHERE id=1').get() as any;
  let prefs: any = {};
  try { prefs = JSON.parse(company?.alert_prefs || '{}'); } catch { prefs = {}; }
  prefs = { lowStock: true, overdue: true, payments: true, activity: true, ...prefs };
  const notifications: any[] = [];
  const today = todayISO();

  if (prefs.lowStock && hasPermission(role, 'inventory.view')) {
    const low = db.prepare(`SELECT id, name, code, current_stock, min_stock, unit FROM products
      WHERE status='active' AND current_stock > 0 AND current_stock <= min_stock ORDER BY current_stock ASC LIMIT 10`).all() as any[];
    for (const p of low) notifications.push({
      id: `low-${p.id}`, type: 'low_stock', severity: 'warning',
      title: `Low stock: ${p.name}`, message: `Only ${p.current_stock} ${p.unit} left (minimum ${p.min_stock}).`, href: '/inventory?filter=low',
    });
    const out = db.prepare(`SELECT id, name, code, unit FROM products WHERE status='active' AND current_stock <= 0 ORDER BY name LIMIT 10`).all() as any[];
    for (const p of out) notifications.push({
      id: `out-${p.id}`, type: 'out_of_stock', severity: 'danger',
      title: `Out of stock: ${p.name}`, message: `Stock is zero. Reorder to avoid missed sales.`, href: '/inventory?filter=out',
    });
  }

  if (prefs.overdue && hasPermission(role, 'invoices.view')) {
    const overdue = db.prepare(`SELECT id, invoice_no, customer_name, due_date, (grand_total - amount_paid - credited_amount) as balance
      FROM invoices WHERE status='finalized' AND due_date IS NOT NULL AND due_date < ? AND (grand_total - amount_paid - credited_amount) > 0
      ORDER BY due_date ASC LIMIT 10`).all(today) as any[];
    for (const inv of overdue) notifications.push({
      id: `overdue-${inv.id}`, type: 'overdue', severity: 'danger',
      title: `Overdue invoice ${inv.invoice_no}`, message: `${inv.customer_name} · ₹${(inv.balance / 100).toFixed(2)} due on ${inv.due_date}.`, href: `/invoices/${inv.id}`,
    });
    const soon = db.prepare(`SELECT id, invoice_no, customer_name, due_date, (grand_total - amount_paid - credited_amount) as balance
      FROM invoices WHERE status='finalized' AND due_date >= ? AND due_date <= ? AND (grand_total - amount_paid - credited_amount) > 0
      ORDER BY due_date ASC LIMIT 8`).all(today, addDays(today, 7)) as any[];
    for (const inv of soon) notifications.push({
      id: `due-${inv.id}`, type: 'payment_due', severity: 'info',
      title: `Payment due ${inv.invoice_no}`, message: `${inv.customer_name} · ₹${(inv.balance / 100).toFixed(2)} due ${inv.due_date}.`, href: `/invoices/${inv.id}`,
    });
  }

  if (prefs.payments && hasPermission(role, 'payments.view')) {
    const count = db.prepare(`SELECT COUNT(*) as c FROM invoices WHERE status='finalized' AND payment_status='partial'`).get() as any;
    if (count.c > 0) notifications.push({
      id: 'partial-payments', type: 'pending_payment', severity: 'info',
      title: `${count.c} partially paid invoice${count.c > 1 ? 's' : ''}`,
      message: 'Some invoices still have a balance. Review collections.', href: '/payments',
    });
  }

  if (prefs.activity) {
    if (hasPermission(role, 'invoices.view')) {
      const inv = db.prepare(`SELECT id, invoice_no, customer_name, grand_total FROM invoices WHERE status='finalized' ORDER BY id DESC LIMIT 2`).all() as any[];
      for (const i of inv) notifications.push({
        id: `sale-${i.id}`, type: 'recent_sale', severity: 'success',
        title: `New sale ${i.invoice_no}`, message: `${i.customer_name} · ₹${(i.grand_total / 100).toFixed(2)}`, href: `/invoices/${i.id}`,
      });
    }
    if (hasPermission(role, 'purchases.view')) {
      const pur = db.prepare(`SELECT id, purchase_no, supplier_name, grand_total FROM purchases WHERE status='finalized' ORDER BY id DESC LIMIT 2`).all() as any[];
      for (const p of pur) notifications.push({
        id: `purchase-${p.id}`, type: 'recent_purchase', severity: 'info',
        title: `Purchase ${p.purchase_no}`, message: `${p.supplier_name} · ₹${(p.grand_total / 100).toFixed(2)}`, href: `/purchases/${p.id}`,
      });
    }
  }

  res.json({ notifications, prefs, counts: { total: notifications.length, danger: notifications.filter((n) => n.severity === 'danger').length } });
}));

router.patch('/prefs', requirePerm('settings.write'), ah((req, res) => {
  const allowed = ['lowStock', 'overdue', 'payments', 'activity'];
  const prefs: any = {};
  for (const k of allowed) prefs[k] = req.body?.[k] !== false;
  getDb().prepare('UPDATE company SET alert_prefs = ?, updated_at = datetime(\'now\') WHERE id = 1').run(JSON.stringify(prefs));
  writeAudit(req.user, 'settings.alerts', 'company', 1, 'Updated notification preferences', undefined, prefs);
  res.json({ prefs });
}));

export default router;
