import { Router } from 'express';
import ExcelJS from 'exceljs';
import multer from 'multer';
import { getDb } from '../db';
import { authRequired, requirePerm } from '../auth';
import { ApiError, ah, intParam } from '../lib/http';
import { writeAudit } from '../lib/audit';
import { applyStock } from '../services/stock';

const router = Router();
router.use(authRequired);

function validateProduct(body: any, existing?: any) {
  const name = body.name !== undefined ? String(body.name).trim() : existing?.name;
  const code = body.code !== undefined ? String(body.code).trim() : existing?.code;
  if (!name) throw new ApiError(400, 'Product name is required');
  if (!code) throw new ApiError(400, 'Product code / SKU is required');
  const gst = body.gst_rate !== undefined ? Number(body.gst_rate) : (existing?.gst_rate ?? 18);
  if (!(gst >= 0 && gst <= 50)) throw new ApiError(400, 'GST rate must be between 0 and 50');
  for (const field of ['purchase_price', 'selling_price', 'wholesale_price', 'min_stock', 'opening_stock']) {
    if (body[field] !== undefined && Number(body[field]) < 0) throw new ApiError(400, `${field.replace(/_/g, ' ')} cannot be negative`);
  }
  if (body.status !== undefined && !['active', 'inactive', 'archived'].includes(body.status)) throw new ApiError(400, 'Invalid product status');
  return { name, code, gst };
}

function ensureCategory(id: any) {
  if (!id) return null;
  const cat = getDb().prepare('SELECT id FROM categories WHERE id = ?').get(Number(id));
  if (!cat) throw new ApiError(400, 'Selected category does not exist');
  return Number(id);
}

router.get('/', ah((req, res) => {
  const db = getDb();
  const where: string[] = [];
  const args: any[] = [];
  const q = req.query.q as string | undefined;
  if (q) {
    where.push('(p.name LIKE ? OR p.code LIKE ? OR p.barcode LIKE ? OR p.hsn_code LIKE ? OR p.description LIKE ?)');
    const like = `%${q}%`; args.push(like, like, like, like, like);
  }
  if (req.query.category_id) { where.push('p.category_id = ?'); args.push(Number(req.query.category_id)); }
  if (req.query.status && req.query.status !== 'all') { where.push('p.status = ?'); args.push(req.query.status); }
  else if (!req.query.include_archived) { where.push("p.status != 'archived'"); }
  if (req.query.stock_status === 'in') where.push('p.current_stock > p.min_stock');
  if (req.query.stock_status === 'low') where.push('p.current_stock > 0 AND p.current_stock <= p.min_stock');
  if (req.query.stock_status === 'out') where.push('p.current_stock <= 0');
  if (req.query.manufactured === '1') where.push('p.is_manufactured = 1');
  const whereSql = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const page = Math.max(1, Number(req.query.page || 1));
  const limit = Math.min(200, Math.max(1, Number(req.query.limit || 20)));
  const sortMap: Record<string, string> = {
    name: 'p.name', code: 'p.code', selling_price: 'p.selling_price', current_stock: 'p.current_stock',
    created_at: 'p.created_at', category: 'c.name', value: 'stock_value',
  };
  const sort = sortMap[String(req.query.sort || 'created_at')] || 'p.created_at';
  const order = String(req.query.order || 'desc').toLowerCase() === 'asc' ? 'ASC' : 'DESC';
  const total = (db.prepare(`SELECT COUNT(*) as c FROM products p ${whereSql}`).get(...args) as any).c;
  const rows = db.prepare(`SELECT p.*, c.name as category_name,
      ROUND(p.current_stock * CASE WHEN p.avg_cost > 0 THEN p.avg_cost ELSE p.purchase_price END, 0) as stock_value,
      CASE WHEN p.current_stock <= 0 THEN 'out' WHEN p.current_stock <= p.min_stock THEN 'low' ELSE 'in' END as stock_status
    FROM products p LEFT JOIN categories c ON c.id = p.category_id
    ${whereSql} ORDER BY ${sort} ${order} LIMIT ? OFFSET ?`).all(...args, limit, (page - 1) * limit);
  const summary = db.prepare(`SELECT COUNT(*) as products,
      COALESCE(SUM(current_stock * CASE WHEN avg_cost > 0 THEN avg_cost ELSE purchase_price END),0) as stock_value,
      SUM(CASE WHEN current_stock <= 0 THEN 1 ELSE 0 END) as out_of_stock,
      SUM(CASE WHEN current_stock > 0 AND current_stock <= min_stock THEN 1 ELSE 0 END) as low_stock
    FROM products WHERE status != 'archived'`).get();
  res.json({ rows, total, page, limit, pages: Math.ceil(total / limit), summary });
}));

router.get('/template', requirePerm('products.write'), ah(async (_req, res) => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Products');
  ws.columns = [
    { header: 'Product Name', key: 'name', width: 30 }, { header: 'Product Code', key: 'code', width: 18 },
    { header: 'Barcode', key: 'barcode', width: 18 }, { header: 'Category', key: 'category', width: 20 },
    { header: 'HSN Code', key: 'hsn', width: 12 }, { header: 'GST Rate', key: 'gst', width: 10 },
    { header: 'Unit', key: 'unit', width: 8 }, { header: 'Purchase Price', key: 'purchase', width: 15 },
    { header: 'Selling Price', key: 'selling', width: 15 }, { header: 'Wholesale Price', key: 'wholesale', width: 15 },
    { header: 'Minimum Stock', key: 'min', width: 14 }, { header: 'Opening Stock', key: 'opening', width: 14 },
    { header: 'Storage Location', key: 'location', width: 20 },
  ];
  ws.addRow({ name: 'Hex Bolt M10 x 40mm', code: 'PE-BOLT-001', barcode: '8901234567890', category: 'Bolts', hsn: '73181500', gst: 18, unit: 'PCS', purchase: 8.5, selling: 12, wholesale: 10.5, min: 100, opening: 500, location: 'Rack A-1' });
  ws.getRow(1).font = { bold: true };
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', 'attachment; filename="product-import-template.xlsx"');
  await wb.xlsx.write(res);
  res.end();
}));

router.get('/export', ah(async (req, res) => {
  const db = getDb();
  const rows = db.prepare(`SELECT p.*, c.name as category_name FROM products p LEFT JOIN categories c ON c.id = p.category_id
    ${req.query.include_archived ? '' : "WHERE p.status != 'archived'"} ORDER BY p.name`).all() as any[];
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Products');
  ws.columns = [
    { header: 'Product Name', key: 'name', width: 30 }, { header: 'Product Code', key: 'code', width: 18 },
    { header: 'Barcode', key: 'barcode', width: 16 }, { header: 'Category', key: 'category', width: 20 },
    { header: 'Subcategory', key: 'subcategory', width: 16 }, { header: 'HSN Code', key: 'hsn', width: 12 },
    { header: 'GST Rate', key: 'gst', width: 9 }, { header: 'Unit', key: 'unit', width: 8 },
    { header: 'Purchase Price', key: 'purchase', width: 14 }, { header: 'Selling Price', key: 'selling', width: 14 },
    { header: 'Wholesale Price', key: 'wholesale', width: 14 }, { header: 'Min Stock', key: 'min', width: 10 },
    { header: 'Opening Stock', key: 'opening', width: 12 }, { header: 'Current Stock', key: 'current', width: 12 },
    { header: 'Avg Cost', key: 'avg', width: 12 }, { header: 'Stock Value', key: 'value', width: 14 },
    { header: 'Location', key: 'location', width: 18 }, { header: 'Status', key: 'status', width: 10 },
  ];
  for (const p of rows) {
    ws.addRow({
      name: p.name, code: p.code, barcode: p.barcode, category: p.category_name, subcategory: p.subcategory,
      hsn: p.hsn_code, gst: p.gst_rate, unit: p.unit, purchase: p.purchase_price / 100, selling: p.selling_price / 100,
      wholesale: p.wholesale_price / 100, min: p.min_stock, opening: p.opening_stock, current: p.current_stock,
      avg: (p.avg_cost || p.purchase_price) / 100,
      value: (p.current_stock * (p.avg_cost || p.purchase_price)) / 100, location: p.storage_location, status: p.status,
    });
  }
  ws.getRow(1).font = { bold: true };
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="products-${new Date().toISOString().slice(0, 10)}.xlsx"`);
  await wb.xlsx.write(res);
  res.end();
}));

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

router.post('/import', requirePerm('products.write'), upload.single('file'), ah(async (req, res) => {
  if (!req.file) throw new ApiError(400, 'Upload an Excel file');
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(req.file.buffer as any);
  const ws = wb.worksheets[0];
  if (!ws) throw new ApiError(400, 'The workbook has no sheets');
  const db = getDb();
  const headerMap: Record<string, number> = {};
  ws.getRow(1).eachCell((cell, col) => { headerMap[String(cell.value || '').trim().toLowerCase()] = col; });
  const needed = ['product name', 'product code'];
  for (const n of needed) if (!headerMap[n]) throw new ApiError(400, `Missing required column: ${n}`);
  const get = (row: ExcelJS.Row, name: string) => {
    const col = headerMap[name];
    if (!col) return '';
    const v = row.getCell(col).value as any;
    return v && typeof v === 'object' && 'text' in v ? v.text : (v ?? '');
  };
  const created: string[] = [];
  const updated: string[] = [];
  const errors: Array<{ row: number; error: string }> = [];
  const tx = db.transaction(() => {
    for (let r = 2; r <= ws.rowCount; r++) {
      const row = ws.getRow(r);
      const name = String(get(row, 'product name')).trim();
      const code = String(get(row, 'product code')).trim();
      if (!name && !code) continue;
      if (!name || !code) { errors.push({ row: r, error: 'Product name and code are required' }); continue; }
      try {
        let categoryId: number | null = null;
        const catName = String(get(row, 'category')).trim();
        if (catName) {
          let cat = db.prepare('SELECT id FROM categories WHERE name = ? COLLATE NOCASE').get(catName) as any;
          if (!cat) {
            const info = db.prepare('INSERT INTO categories (name) VALUES (?)').run(catName);
            cat = { id: Number(info.lastInsertRowid) };
          }
          categoryId = cat.id;
        }
        const gst = Number(get(row, 'gst rate')) || 18;
        if (gst < 0 || gst > 50) throw new Error('GST rate must be between 0 and 50');
        const data = {
          name, code,
          barcode: String(get(row, 'barcode') || '') || null,
          category_id: categoryId,
          hsn_code: String(get(row, 'hsn code') || '') || null,
          gst_rate: gst,
          unit: String(get(row, 'unit') || 'PCS'),
          purchase_price: Math.round((Number(get(row, 'purchase price')) || 0) * 100),
          selling_price: Math.round((Number(get(row, 'selling price')) || 0) * 100),
          wholesale_price: Math.round((Number(get(row, 'wholesale price')) || 0) * 100),
          min_stock: Number(get(row, 'minimum stock')) || 0,
          storage_location: String(get(row, 'storage location') || '') || null,
        };
        const existing = db.prepare('SELECT * FROM products WHERE code = ? COLLATE NOCASE').get(code) as any;
        if (existing) {
          db.prepare(`UPDATE products SET name=?, barcode=?, category_id=?, hsn_code=?, gst_rate=?, unit=?, purchase_price=?, selling_price=?,
            wholesale_price=?, min_stock=?, storage_location=?, updated_at=datetime('now') WHERE id=?`).run(
            data.name, data.barcode, data.category_id, data.hsn_code, data.gst_rate, data.unit, data.purchase_price,
            data.selling_price, data.wholesale_price, data.min_stock, data.storage_location, existing.id);
          updated.push(code);
        } else {
          const opening = Number(get(row, 'opening stock')) || 0;
          const info = db.prepare(`INSERT INTO products (name, code, barcode, category_id, hsn_code, gst_rate, unit, purchase_price,
            selling_price, wholesale_price, min_stock, opening_stock, current_stock, storage_location)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?)`).run(
            data.name, data.code, data.barcode, data.category_id, data.hsn_code, data.gst_rate, data.unit, data.purchase_price,
            data.selling_price, data.wholesale_price, data.min_stock, data.storage_location);
          const id = Number(info.lastInsertRowid);
          if (opening > 0) {
            applyStock({ productId: id, quantity: opening, direction: 'in', type: 'opening', date: new Date().toISOString().slice(0, 10), unitCost: data.purchase_price, reason: 'Opening stock (import)', userId: req.user!.id, updateCost: true });
            db.prepare('UPDATE products SET opening_stock = ? WHERE id = ?').run(opening, id);
          }
          created.push(code);
        }
      } catch (e: any) {
        errors.push({ row: r, error: e.message || 'Invalid row' });
      }
    }
  });
  tx();
  writeAudit(req.user, 'product.import', 'product', null, `Imported products: ${created.length} created, ${updated.length} updated, ${errors.length} failed`);
  res.json({ created: created.length, updated: updated.length, errors, createdCodes: created, updatedCodes: updated });
}));

router.post('/bulk-price', requirePerm('products.write'), ah((req, res) => {
  const { ids, field, mode, value } = req.body || {};
  if (!Array.isArray(ids) || !ids.length) throw new ApiError(400, 'Select at least one product');
  if (!['purchase_price', 'selling_price', 'wholesale_price'].includes(field)) throw new ApiError(400, 'Invalid price field');
  if (!['percent', 'amount', 'set'].includes(mode)) throw new ApiError(400, 'Invalid update mode');
  const db = getDb();
  const tx = db.transaction(() => {
    for (const id of ids) {
      const p = db.prepare('SELECT * FROM products WHERE id = ?').get(Number(id)) as any;
      if (!p) continue;
      let next: number;
      if (mode === 'set') next = Math.round(Number(value));
      else if (mode === 'percent') next = Math.round(p[field] * (1 + Number(value) / 100));
      else next = Math.round(p[field] + Number(value));
      next = Math.max(0, next);
      db.prepare(`UPDATE products SET ${field} = ?, updated_at = datetime('now') WHERE id = ?`).run(next, p.id);
    }
  });
  tx();
  writeAudit(req.user, 'product.bulk_price', 'product', null, `Bulk updated ${field} for ${ids.length} products (${mode} ${value})`);
  res.json({ ok: true, updated: ids.length });
}));

router.post('/bulk-stock', requirePerm('inventory.write'), ah((req, res) => {
  const { ids, mode, value, reason } = req.body || {};
  if (!Array.isArray(ids) || !ids.length) throw new ApiError(400, 'Select at least one product');
  if (!reason || String(reason).trim().length < 2) throw new ApiError(400, 'A reason is required');
  const db = getDb();
  const tx = db.transaction(() => {
    for (const id of ids) {
      const p = db.prepare('SELECT * FROM products WHERE id = ?').get(Number(id)) as any;
      if (!p) continue;
      const target = mode === 'set' ? Number(value) : Number(p.current_stock) + Number(value);
      const delta = Math.round((target - Number(p.current_stock)) * 1000) / 1000;
      if (delta === 0) continue;
      applyStock({
        productId: p.id, quantity: Math.abs(delta), direction: delta > 0 ? 'in' : 'out', type: 'adjustment',
        date: new Date().toISOString().slice(0, 10), unitCost: p.avg_cost || p.purchase_price,
        reason: `Bulk stock update: ${reason}`, userId: req.user!.id, updateCost: delta > 0,
      });
    }
  });
  tx();
  writeAudit(req.user, 'product.bulk_stock', 'product', null, `Bulk stock update (${mode} ${value}) for ${ids.length} products: ${reason}`);
  res.json({ ok: true, updated: ids.length });
}));

router.get('/:id', ah((req, res) => {
  const id = intParam(req);
  const db = getDb();
  const product = db.prepare(`SELECT p.*, c.name as category_name,
      ROUND(p.current_stock * CASE WHEN p.avg_cost > 0 THEN p.avg_cost ELSE p.purchase_price END, 0) as stock_value
    FROM products p LEFT JOIN categories c ON c.id = p.category_id WHERE p.id = ?`).get(id) as any;
  if (!product) throw new ApiError(404, 'Product not found');
  product.movements = db.prepare(`SELECT m.*, u.name as created_by_name FROM stock_movements m LEFT JOIN users u ON u.id = m.created_by
    WHERE m.product_id = ? ORDER BY m.movement_date DESC, m.id DESC LIMIT 100`).all(id);
  product.sales = db.prepare(`SELECT ii.invoice_id, i.invoice_no, i.invoice_date, i.customer_name, ii.quantity, ii.rate, ii.total
    FROM invoice_items ii JOIN invoices i ON i.id = ii.invoice_id WHERE ii.product_id = ? AND i.status = 'finalized'
    ORDER BY i.invoice_date DESC LIMIT 10`).all(id);
  product.purchases = db.prepare(`SELECT pi.purchase_id, p.purchase_no, p.purchase_date, p.supplier_name, pi.quantity, pi.rate, pi.total
    FROM purchase_items pi JOIN purchases p ON p.id = pi.purchase_id WHERE pi.product_id = ? AND p.status = 'finalized'
    ORDER BY p.purchase_date DESC LIMIT 10`).all(id);
  res.json({ product });
}));

router.post('/', requirePerm('products.write'), ah((req, res) => {
  const { name, code } = validateProduct(req.body);
  const body = req.body;
  const categoryId = ensureCategory(body.category_id);
  const db = getDb();
  const dup = db.prepare('SELECT id FROM products WHERE code = ? COLLATE NOCASE').get(code);
  if (dup) throw new ApiError(409, `Product code "${code}" is already in use`);
  const tx = db.transaction(() => {
    const info = db.prepare(`INSERT INTO products (name, code, barcode, category_id, subcategory, description, hsn_code, gst_rate, unit,
      purchase_price, selling_price, wholesale_price, min_stock, opening_stock, current_stock, storage_location, status, image_path,
      is_manufactured, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?, ?, ?)`).run(
      name, code, body.barcode || null, categoryId, body.subcategory || null, body.description || null, body.hsn_code || null,
      Number(body.gst_rate ?? 18), body.unit || 'PCS', Math.round(Number(body.purchase_price || 0)), Math.round(Number(body.selling_price || 0)),
      Math.round(Number(body.wholesale_price || 0)), Number(body.min_stock || 0), body.storage_location || null,
      body.status || 'active', body.image_path || null, body.is_manufactured ? 1 : 0, req.user!.id
    );
    const id = Number(info.lastInsertRowid);
    const opening = Number(body.opening_stock || 0);
    if (opening > 0) {
      db.prepare('UPDATE products SET opening_stock = ? WHERE id = ?').run(opening, id);
      applyStock({
        productId: id, quantity: opening, direction: 'in', type: 'opening', date: body.opening_date || new Date().toISOString().slice(0, 10),
        unitCost: Math.round(Number(body.purchase_price || 0)), reason: 'Opening stock', userId: req.user!.id, updateCost: true,
      });
    }
    writeAudit(req.user, 'product.create', 'product', id, `Created product ${name} (${code})`, undefined, body);
    return db.prepare('SELECT * FROM products WHERE id = ?').get(id);
  });
  res.status(201).json({ product: tx() });
}));

router.patch('/:id', requirePerm('products.write'), ah((req, res) => {
  const id = intParam(req);
  const db = getDb();
  const existing = db.prepare('SELECT * FROM products WHERE id = ?').get(id) as any;
  if (!existing) throw new ApiError(404, 'Product not found');
  const { name, code } = validateProduct(req.body, existing);
  const dup = db.prepare('SELECT id FROM products WHERE code = ? COLLATE NOCASE AND id != ?').get(code, id);
  if (dup) throw new ApiError(409, `Product code "${code}" is already in use by another product`);
  const b = req.body;
  const categoryId = b.category_id !== undefined ? ensureCategory(b.category_id) : existing.category_id;
  db.prepare(`UPDATE products SET name=?, code=?, barcode=?, category_id=?, subcategory=?, description=?, hsn_code=?, gst_rate=?, unit=?,
    purchase_price=?, selling_price=?, wholesale_price=?, min_stock=?, storage_location=?, status=?, image_path=?, is_manufactured=?,
    updated_at=datetime('now') WHERE id=?`).run(
    name, code, b.barcode !== undefined ? b.barcode || null : existing.barcode,
    categoryId, b.subcategory !== undefined ? b.subcategory : existing.subcategory,
    b.description !== undefined ? b.description : existing.description,
    b.hsn_code !== undefined ? b.hsn_code : existing.hsn_code,
    Number(b.gst_rate ?? existing.gst_rate), b.unit || existing.unit,
    Math.round(Number(b.purchase_price ?? existing.purchase_price)),
    Math.round(Number(b.selling_price ?? existing.selling_price)),
    Math.round(Number(b.wholesale_price ?? existing.wholesale_price)),
    Number(b.min_stock ?? existing.min_stock),
    b.storage_location !== undefined ? b.storage_location : existing.storage_location,
    b.status || existing.status, b.image_path !== undefined ? b.image_path : existing.image_path,
    b.is_manufactured !== undefined ? (b.is_manufactured ? 1 : 0) : existing.is_manufactured, id
  );
  const after = db.prepare('SELECT * FROM products WHERE id = ?').get(id);
  writeAudit(req.user, 'product.update', 'product', id, `Updated product ${name} (${code})`, existing, after);
  res.json({ product: after });
}));

router.post('/:id/duplicate', requirePerm('products.write'), ah((req, res) => {
  const id = intParam(req);
  const db = getDb();
  const p = db.prepare('SELECT * FROM products WHERE id = ?').get(id) as any;
  if (!p) throw new ApiError(404, 'Product not found');
  let base = `${p.code}-COPY`;
  let code = base, n = 1;
  while (db.prepare('SELECT id FROM products WHERE code = ? COLLATE NOCASE').get(code)) { n++; code = `${base}${n}`; }
  const info = db.prepare(`INSERT INTO products (name, code, barcode, category_id, subcategory, description, hsn_code, gst_rate, unit,
    purchase_price, selling_price, wholesale_price, min_stock, opening_stock, current_stock, avg_cost, storage_location, status, image_path, is_manufactured, created_by)
    VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, 'inactive', ?, ?, ?)`).run(
    `${p.name} (Copy)`, code, p.category_id, p.subcategory, p.description, p.hsn_code, p.gst_rate, p.unit,
    p.purchase_price, p.selling_price, p.wholesale_price, p.min_stock, p.avg_cost, p.storage_location, p.image_path, p.is_manufactured, req.user!.id
  );
  const newId = Number(info.lastInsertRowid);
  writeAudit(req.user, 'product.duplicate', 'product', newId, `Duplicated product ${p.code} as ${code}`, p);
  res.status(201).json({ product: db.prepare('SELECT * FROM products WHERE id = ?').get(newId) });
}));

router.delete('/:id', requirePerm('products.write'), ah((req, res) => {
  const id = intParam(req);
  const db = getDb();
  const p = db.prepare('SELECT * FROM products WHERE id = ?').get(id) as any;
  if (!p) throw new ApiError(404, 'Product not found');
  const invoiceUse = (db.prepare('SELECT COUNT(*) as c FROM invoice_items WHERE product_id = ?').get(id) as any).c;
  const purchaseUse = (db.prepare('SELECT COUNT(*) as c FROM purchase_items WHERE product_id = ?').get(id) as any).c;
  const nonOpening = (db.prepare("SELECT COUNT(*) as c FROM stock_movements WHERE product_id = ? AND type != 'opening'").get(id) as any).c;
  const bomUse = (db.prepare('SELECT COUNT(*) as c FROM bom_items WHERE material_id = ?').get(id) as any).c +
    (db.prepare('SELECT COUNT(*) as c FROM boms WHERE product_id = ?').get(id) as any).c +
    (db.prepare('SELECT COUNT(*) as c FROM production_orders WHERE product_id = ?').get(id) as any).c;
  if (invoiceUse + purchaseUse + nonOpening + bomUse > 0) {
    db.prepare("UPDATE products SET status = 'archived', updated_at = datetime('now') WHERE id = ?").run(id);
    writeAudit(req.user, 'product.archive', 'product', id, `Archived product ${p.name} (${p.code}) — historical transactions exist`);
    return res.json({ archived: true, message: 'This product has historical transactions and was archived instead of deleted. It remains available in old invoices and reports.' });
  }
  db.transaction(() => {
    db.prepare('DELETE FROM stock_movements WHERE product_id = ?').run(id);
    db.prepare('DELETE FROM products WHERE id = ?').run(id);
    writeAudit(req.user, 'product.delete', 'product', id, `Deleted product ${p.name} (${p.code})`, p);
  })();
  res.json({ deleted: true });
}));

export default router;
