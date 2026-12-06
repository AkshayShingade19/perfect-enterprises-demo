import { getDb } from '../db';
import { ApiError } from '../lib/http';
import { AuthUser, writeAudit } from '../lib/audit';
import { nextNumber } from '../lib/numbering';
import { isDateString, todayISO } from '../lib/dates';
import { applyStock, assertStockAvailable } from './stock';

export function getBomById(id: number) {
  const db = getDb();
  const bom = db.prepare(`SELECT b.*, p.name as product_name, p.code as product_code, p.unit as product_unit,
      p.current_stock as product_stock, p.avg_cost as product_cost, p.selling_price as product_price
    FROM boms b JOIN products p ON p.id = b.product_id WHERE b.id = ?`).get(id) as any;
  if (!bom) return null;
  bom.items = db.prepare(`SELECT bi.*, p.name as material_name, p.code as material_code, p.unit as material_unit,
      p.current_stock as material_stock, p.avg_cost as material_cost, p.purchase_price as material_purchase_price
    FROM bom_items bi JOIN products p ON p.id = bi.material_id WHERE bi.bom_id = ? ORDER BY bi.id`).all(id).map((it: any) => ({
    ...it,
    effective_cost: it.material_cost || it.material_purchase_price || 0,
    estimated_cost: Math.round((it.quantity * (1 + (it.wastage_pct || 0) / 100)) * (it.material_cost || it.material_purchase_price || 0)),
  }));
  bom.estimated_material_cost = bom.items.reduce((a: number, i: any) => a + i.estimated_cost, 0);
  bom.estimated_unit_cost = bom.output_qty > 0 ? Math.round(bom.estimated_material_cost / bom.output_qty) : 0;
  return bom;
}

export function bomList(params: any = {}) {
  const db = getDb();
  const where: string[] = [];
  const args: any[] = [];
  if (params.q) { where.push('(b.name LIKE ? OR p.name LIKE ? OR p.code LIKE ?)'); const q = `%${params.q}%`; args.push(q, q, q); }
  if (params.active !== undefined && params.active !== 'all') { where.push('b.active = ?'); args.push(Number(params.active)); }
  const whereSql = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const rows = db.prepare(`SELECT b.*, p.name as product_name, p.code as product_code, p.current_stock as product_stock,
      (SELECT COUNT(*) FROM bom_items bi WHERE bi.bom_id = b.id) as material_count
    FROM boms b JOIN products p ON p.id = b.product_id ${whereSql} ORDER BY b.id DESC`).all(...args) as any[];
  for (const row of rows) {
    const items = db.prepare(`SELECT bi.*, p.avg_cost, p.purchase_price FROM bom_items bi JOIN products p ON p.id = bi.material_id WHERE bi.bom_id = ?`).all(row.id) as any[];
    row.estimated_material_cost = items.reduce((a, i) => a + Math.round(i.quantity * (1 + (i.wastage_pct || 0) / 100) * (i.avg_cost || i.purchase_price || 0)), 0);
    row.estimated_unit_cost = row.output_qty > 0 ? Math.round(row.estimated_material_cost / row.output_qty) : 0;
  }
  return { rows };
}

function validateBomItems(items: any[]) {
  if (!Array.isArray(items) || !items.length) throw new ApiError(400, 'Add at least one raw material to the BOM');
  const db = getDb();
  const merged = new Map<number, { material_id: number; quantity: number; wastage_pct: number }>();
  for (const it of items) {
    const materialId = Number(it.material_id);
    if (!materialId) throw new ApiError(400, 'Select a raw material on every line');
    const material = db.prepare('SELECT id, name FROM products WHERE id = ?').get(materialId) as any;
    if (!material) throw new ApiError(404, 'A selected raw material was not found');
    const qty = Number(it.quantity);
    if (!(qty > 0)) throw new ApiError(400, `Material quantity for ${material.name} must be greater than zero`);
    const existing = merged.get(materialId);
    if (existing) existing.quantity += qty;
    else merged.set(materialId, { material_id: materialId, quantity: qty, wastage_pct: Math.max(0, Number(it.wastage_pct || 0)) });
  }
  return [...merged.values()];
}

export function createBom(payload: any, user: AuthUser) {
  const db = getDb();
  return db.transaction(() => {
    const product = db.prepare('SELECT * FROM products WHERE id = ?').get(payload.product_id) as any;
    if (!product) throw new ApiError(404, 'Finished product not found');
    if (!payload.name?.trim()) throw new ApiError(400, 'BOM name is required');
    const outputQty = Number(payload.output_qty);
    if (!(outputQty > 0)) throw new ApiError(400, 'Output quantity must be greater than zero');
    const items = validateBomItems(payload.items);
    const info = db.prepare('INSERT INTO boms (name, product_id, output_qty, notes) VALUES (?, ?, ?, ?)').run(payload.name.trim(), product.id, outputQty, payload.notes || null);
    const bomId = Number(info.lastInsertRowid);
    const ins = db.prepare('INSERT INTO bom_items (bom_id, material_id, quantity, wastage_pct) VALUES (?, ?, ?, ?)');
    for (const it of items) ins.run(bomId, it.material_id, it.quantity, it.wastage_pct);
    db.prepare('UPDATE products SET is_manufactured = 1, updated_at = datetime(\'now\') WHERE id = ?').run(product.id);
    writeAudit(user, 'bom.create', 'bom', bomId, `Created BOM "${payload.name}" for ${product.name}`, undefined, payload);
    return getBomById(bomId);
  })();
}

export function updateBom(id: number, payload: any, user: AuthUser) {
  const db = getDb();
  return db.transaction(() => {
    const bom = db.prepare('SELECT * FROM boms WHERE id = ?').get(id) as any;
    if (!bom) throw new ApiError(404, 'BOM not found');
    const product = db.prepare('SELECT * FROM products WHERE id = ?').get(payload.product_id ?? bom.product_id) as any;
    if (!product) throw new ApiError(404, 'Finished product not found');
    const items = validateBomItems(payload.items);
    const outputQty = Number(payload.output_qty ?? bom.output_qty);
    if (!(outputQty > 0)) throw new ApiError(400, 'Output quantity must be greater than zero');
    db.prepare('UPDATE boms SET name = ?, product_id = ?, output_qty = ?, notes = ?, active = ?, updated_at = datetime(\'now\') WHERE id = ?')
      .run(payload.name?.trim() || bom.name, product.id, outputQty, payload.notes ?? bom.notes, payload.active === false ? 0 : 1, id);
    db.prepare('DELETE FROM bom_items WHERE bom_id = ?').run(id);
    const ins = db.prepare('INSERT INTO bom_items (bom_id, material_id, quantity, wastage_pct) VALUES (?, ?, ?, ?)');
    for (const it of items) ins.run(id, it.material_id, it.quantity, it.wastage_pct);
    db.prepare('UPDATE products SET is_manufactured = 1 WHERE id = ?').run(product.id);
    writeAudit(user, 'bom.update', 'bom', id, `Updated BOM "${payload.name || bom.name}"`, bom, payload);
    return getBomById(id);
  })();
}

export function deleteBom(id: number, user: AuthUser) {
  const db = getDb();
  const used = (db.prepare('SELECT COUNT(*) as c FROM production_orders WHERE bom_id = ?').get(id) as any).c;
  if (used > 0) {
    db.prepare('UPDATE boms SET active = 0, updated_at = datetime(\'now\') WHERE id = ?').run(id);
    writeAudit(user, 'bom.deactivate', 'bom', id, `Deactivated BOM #${id} (has production history)`);
    return { archived: true };
  }
  db.prepare('DELETE FROM boms WHERE id = ?').run(id);
  writeAudit(user, 'bom.delete', 'bom', id, `Deleted BOM #${id}`);
  return { deleted: true };
}

export interface ProduceInput {
  bom_id: number;
  quantity: number;
  production_date?: string;
  wastage_qty?: number;
  labour_cost?: number;
  overhead_cost?: number;
  notes?: string;
}

export function produce(payload: ProduceInput, user: AuthUser) {
  const db = getDb();
  return db.transaction(() => {
    const company = db.prepare('SELECT manufacturing_enabled FROM company WHERE id = 1').get() as any;
    if (!company?.manufacturing_enabled) throw new ApiError(400, 'Manufacturing module is disabled. Enable it in Settings → Modules.');
    const bom = getBomById(payload.bom_id);
    if (!bom) throw new ApiError(404, 'BOM not found');
    if (!bom.active) throw new ApiError(409, 'This BOM is inactive');
    const qty = Number(payload.quantity);
    if (!(qty > 0)) throw new ApiError(400, 'Production quantity must be greater than zero');
    const date = isDateString(payload.production_date) ? payload.production_date : todayISO();
    const batchFactor = qty / Number(bom.output_qty);
    const consumption: Array<{ material_id: number; name: string; quantity: number; unit_cost: number; cost: number }> = bom.items.map((it: any) => {
      const quantity = Math.round(it.quantity * batchFactor * (1 + (it.wastage_pct || 0) / 100) * 1000) / 1000;
      const unitCost = Math.round(it.material_cost || it.material_purchase_price || 0);
      return { material_id: it.material_id, name: it.material_name, quantity, unit_cost: unitCost, cost: Math.round(quantity * unitCost) };
    });
    assertStockAvailable(consumption.map((c: { material_id: number; name: string; quantity: number }) => ({ product_id: c.material_id, product_name: c.name, quantity: c.quantity })));

    const materialCost = consumption.reduce((a: number, c: { cost: number }) => a + c.cost, 0);
    const labour = Math.max(0, Math.round(Number(payload.labour_cost || 0)));
    const overhead = Math.max(0, Math.round(Number(payload.overhead_cost || 0)));
    const totalCost = materialCost + labour + overhead;
    const unitCost = Math.round(totalCost / qty);
    const orderNo = nextNumber('production', date);

    const info = db.prepare(`INSERT INTO production_orders (order_no, bom_id, product_id, quantity, production_date, status, wastage_qty,
      material_cost, labour_cost, overhead_cost, total_cost, notes, created_by, completed_at)
      VALUES (?, ?, ?, ?, ?, 'completed', ?, ?, ?, ?, ?, ?, ?, datetime('now'))`).run(
      orderNo, bom.id, bom.product_id, qty, date, Number(payload.wastage_qty || 0), materialCost, labour, overhead, totalCost,
      payload.notes || null, user.id
    );
    const productionId = Number(info.lastInsertRowid);
    const insCons = db.prepare('INSERT INTO production_consumption (production_id, material_id, quantity, unit_cost, cost) VALUES (?, ?, ?, ?, ?)');
    for (const c of consumption) {
      insCons.run(productionId, c.material_id, c.quantity, c.unit_cost, c.cost);
      applyStock({
        productId: c.material_id, quantity: c.quantity, direction: 'out', type: 'production_out', date,
        unitCost: c.unit_cost, reason: `Production ${orderNo} — ${bom.product_name}`, refType: 'production', refId: productionId,
        refNo: orderNo, userId: user.id, updateCost: false,
      });
    }
    applyStock({
      productId: bom.product_id, quantity: qty, direction: 'in', type: 'production_in', date, unitCost,
      reason: `Production ${orderNo}${payload.wastage_qty ? ` (wastage ${payload.wastage_qty})` : ''}`, refType: 'production',
      refId: productionId, refNo: orderNo, userId: user.id, updateCost: true,
    });
    writeAudit(user, 'production.complete', 'production', productionId,
      `Produced ${qty} ${bom.product_unit} of ${bom.product_name} (${orderNo}) at ₹${(unitCost / 100).toFixed(2)}/unit`,
      undefined, { orderNo, qty, materialCost, labour, overhead, totalCost });
    return getProductionById(productionId);
  })();
}

export function getProductionById(id: number) {
  const db = getDb();
  const order = db.prepare(`SELECT po.*, p.name as product_name, p.code as product_code, p.unit as product_unit, b.name as bom_name,
      u.name as created_by_name FROM production_orders po JOIN products p ON p.id = po.product_id
      LEFT JOIN boms b ON b.id = po.bom_id LEFT JOIN users u ON u.id = po.created_by WHERE po.id = ?`).get(id) as any;
  if (!order) return null;
  order.consumption = db.prepare(`SELECT pc.*, p.name as material_name, p.code as material_code, p.unit as material_unit
    FROM production_consumption pc JOIN products p ON p.id = pc.material_id WHERE pc.production_id = ?`).all(id);
  return order;
}

export function cancelProduction(id: number, reason: string, user: AuthUser) {
  if (!reason?.trim()) throw new ApiError(400, 'A reason is required');
  const db = getDb();
  return db.transaction(() => {
    const order = db.prepare('SELECT * FROM production_orders WHERE id = ?').get(id) as any;
    if (!order) throw new ApiError(404, 'Production order not found');
    if (order.status !== 'completed') throw new ApiError(409, 'Only completed production can be reversed');
    const consumption = db.prepare('SELECT * FROM production_consumption WHERE production_id = ?').all(id) as any[];
    applyStock({
      productId: order.product_id, quantity: order.quantity, direction: 'out', type: 'production_cancel', date: todayISO(), unitCost: 0,
      reason: `Production ${order.order_no} cancelled`, refType: 'production_cancel', refId: id, refNo: order.order_no, userId: user.id, updateCost: false,
    });
    for (const c of consumption) {
      applyStock({
        productId: c.material_id, quantity: c.quantity, direction: 'in', type: 'production_cancel', date: todayISO(), unitCost: c.unit_cost,
        reason: `Production ${order.order_no} cancelled`, refType: 'production_cancel', refId: id, refNo: order.order_no, userId: user.id, updateCost: false,
      });
    }
    db.prepare('UPDATE production_orders SET status = \'cancelled\', notes = COALESCE(notes, \'\') || ? WHERE id = ?').run(`\nCancelled: ${reason}`, id);
    writeAudit(user, 'production.cancel', 'production', id, `Cancelled production ${order.order_no}: ${reason}`, order, { status: 'cancelled' });
    return getProductionById(id);
  })();
}

export function productionList(params: any = {}) {
  const db = getDb();
  const where: string[] = [];
  const args: any[] = [];
  if (params.status && params.status !== 'all') { where.push('po.status = ?'); args.push(params.status); }
  if (params.from) { where.push('po.production_date >= ?'); args.push(params.from); }
  if (params.to) { where.push('po.production_date <= ?'); args.push(params.to); }
  if (params.q) { where.push('(po.order_no LIKE ? OR p.name LIKE ?)'); const q = `%${params.q}%`; args.push(q, q); }
  const whereSql = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const page = Math.max(1, Number(params.page || 1));
  const limit = Math.min(100, Math.max(1, Number(params.limit || 20)));
  const total = (db.prepare(`SELECT COUNT(*) as c FROM production_orders po JOIN products p ON p.id = po.product_id ${whereSql}`).get(...args) as any).c;
  const rows = db.prepare(`SELECT po.*, p.name as product_name, p.code as product_code, p.unit as product_unit, b.name as bom_name
    FROM production_orders po JOIN products p ON p.id = po.product_id LEFT JOIN boms b ON b.id = po.bom_id
    ${whereSql} ORDER BY po.production_date DESC, po.id DESC LIMIT ? OFFSET ?`).all(...args, limit, (page - 1) * limit);
  return { rows, total, page, limit, pages: Math.ceil(total / limit) };
}
