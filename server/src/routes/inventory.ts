import { Router } from 'express';
import { getDb } from '../db';
import { authRequired, requirePerm } from '../auth';
import { ah } from '../lib/http';
import { adjustStock, stockMovementList } from '../services/stockAdjust';

const router = Router();
router.use(authRequired);

router.get('/summary', requirePerm('inventory.view'), ah((_req, res) => {
  const db = getDb();
  const summary = db.prepare(`SELECT COUNT(*) as products,
      COALESCE(SUM(current_stock),0) as units,
      COALESCE(SUM(current_stock * CASE WHEN avg_cost > 0 THEN avg_cost ELSE purchase_price END),0) as valuation,
      SUM(CASE WHEN current_stock <= 0 THEN 1 ELSE 0 END) as out_of_stock,
      SUM(CASE WHEN current_stock > 0 AND current_stock <= min_stock THEN 1 ELSE 0 END) as low_stock,
      SUM(CASE WHEN current_stock > min_stock THEN 1 ELSE 0 END) as in_stock
    FROM products WHERE status != 'archived'`).get() as any;
  summary.movements_this_month = (db.prepare(`SELECT COUNT(*) as c FROM stock_movements WHERE movement_date >= date('now','start of month')`).get() as any).c;
  res.json({ summary });
}));

router.get('/alerts', requirePerm('inventory.view'), ah((_req, res) => {
  const db = getDb();
  const low = db.prepare(`SELECT id, name, code, current_stock, min_stock, unit, purchase_price, avg_cost
    FROM products WHERE status = 'active' AND current_stock > 0 AND current_stock <= min_stock ORDER BY current_stock ASC LIMIT 100`).all();
  const out = db.prepare(`SELECT id, name, code, current_stock, min_stock, unit, purchase_price, avg_cost
    FROM products WHERE status = 'active' AND current_stock <= 0 ORDER BY name ASC LIMIT 100`).all();
  res.json({ low, out });
}));

router.get('/valuation', requirePerm('inventory.view'), ah((_req, res) => {
  const db = getDb();
  const rows = db.prepare(`SELECT COALESCE(c.name, 'Uncategorised') as category, COUNT(p.id) as products,
      COALESCE(SUM(p.current_stock),0) as units,
      COALESCE(SUM(p.current_stock * CASE WHEN p.avg_cost > 0 THEN p.avg_cost ELSE p.purchase_price END),0) as value
    FROM products p LEFT JOIN categories c ON c.id = p.category_id WHERE p.status != 'archived'
    GROUP BY COALESCE(c.name, 'Uncategorised') ORDER BY value DESC`).all();
  res.json({ rows });
}));

router.get('/movements', requirePerm('inventory.view'), ah((req, res) => res.json(stockMovementList(req.query))));

router.post('/adjust', requirePerm('inventory.write'), ah((req, res) => {
  res.status(201).json(adjustStock(req.body, req.user!));
}));

export default router;
