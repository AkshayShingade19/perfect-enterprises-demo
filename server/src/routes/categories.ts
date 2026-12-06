import { Router } from 'express';
import { getDb } from '../db';
import { authRequired, requirePerm } from '../auth';
import { ApiError, ah, intParam } from '../lib/http';
import { writeAudit } from '../lib/audit';

const router = Router();
router.use(authRequired);

router.get('/', ah((_req, res) => {
  const db = getDb();
  const rows = db.prepare(`
    SELECT c.*, (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id) as product_count
    FROM categories c ORDER BY c.name`).all();
  res.json({ rows });
}));

router.post('/', requirePerm('products.write', 'settings.write'), ah((req, res) => {
  const name = String(req.body?.name || '').trim();
  if (!name) throw new ApiError(400, 'Category name is required');
  const db = getDb();
  if (db.prepare('SELECT id FROM categories WHERE name = ? COLLATE NOCASE').get(name)) throw new ApiError(409, 'Category already exists');
  const info = db.prepare('INSERT INTO categories (name, description) VALUES (?, ?)').run(name, req.body.description || null);
  writeAudit(req.user, 'category.create', 'category', Number(info.lastInsertRowid), `Created category ${name}`);
  res.status(201).json({ category: db.prepare('SELECT * FROM categories WHERE id = ?').get(Number(info.lastInsertRowid)) });
}));

router.patch('/:id', requirePerm('products.write', 'settings.write'), ah((req, res) => {
  const id = intParam(req);
  const name = String(req.body?.name || '').trim();
  if (!name) throw new ApiError(400, 'Category name is required');
  const db = getDb();
  const existing = db.prepare('SELECT * FROM categories WHERE id = ?').get(id) as any;
  if (!existing) throw new ApiError(404, 'Category not found');
  if (db.prepare('SELECT id FROM categories WHERE name = ? COLLATE NOCASE AND id != ?').get(name, id)) throw new ApiError(409, 'Category name already in use');
  db.prepare('UPDATE categories SET name = ?, description = ? WHERE id = ?').run(name, req.body.description ?? existing.description, id);
  writeAudit(req.user, 'category.update', 'category', id, `Updated category ${existing.name} → ${name}`, existing, { name });
  res.json({ category: db.prepare('SELECT * FROM categories WHERE id = ?').get(id) });
}));

router.delete('/:id', requirePerm('products.write'), ah((req, res) => {
  const id = intParam(req);
  const db = getDb();
  const cat = db.prepare('SELECT * FROM categories WHERE id = ?').get(id) as any;
  if (!cat) throw new ApiError(404, 'Category not found');
  const used = (db.prepare('SELECT COUNT(*) as c FROM products WHERE category_id = ?').get(id) as any).c;
  if (used > 0) throw new ApiError(409, `Cannot delete "${cat.name}" — ${used} product(s) use this category. Reassign them first.`);
  db.prepare('DELETE FROM categories WHERE id = ?').run(id);
  writeAudit(req.user, 'category.delete', 'category', id, `Deleted category ${cat.name}`, cat);
  res.json({ ok: true });
}));

export default router;
