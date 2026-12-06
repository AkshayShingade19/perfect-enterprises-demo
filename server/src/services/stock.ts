import { getDb } from '../db';
import { ApiError } from '../lib/http';

export interface StockArgs {
  productId: number;
  quantity: number;
  direction: 'in' | 'out';
  type: string;
  date: string;
  unitCost?: number;
  reason?: string | null;
  refType?: string | null;
  refId?: number | null;
  refNo?: string | null;
  fromLocation?: string | null;
  toLocation?: string | null;
  userId?: number | null;
  updateCost?: boolean;
}

const round3 = (n: number) => Math.round(n * 1000) / 1000;

export function applyStock(args: StockArgs) {
  const db = getDb();
  const product = db.prepare('SELECT id, name, code, current_stock, avg_cost, status FROM products WHERE id = ?').get(args.productId) as any;
  if (!product) throw new ApiError(404, `Product #${args.productId} not found`);
  const company = db.prepare('SELECT negative_stock_allowed FROM company WHERE id = 1').get() as any;
  const qty = round3(Number(args.quantity));
  if (!(qty > 0)) throw new ApiError(400, `Quantity for ${product.name} must be greater than zero`);

  const current = Number(product.current_stock || 0);
  let newStock: number;
  let newAvg = Number(product.avg_cost || 0);

  if (args.direction === 'in') {
    const updateCost = args.updateCost !== false && args.unitCost !== undefined && args.unitCost > 0;
    newStock = round3(current + qty);
    if (updateCost) {
      const positiveCurrent = Math.max(current, 0);
      const denom = positiveCurrent + qty;
      newAvg = denom > 0 ? Math.round(((positiveCurrent * Number(product.avg_cost || 0)) + qty * Number(args.unitCost)) / denom) : Number(args.unitCost);
      db.prepare('UPDATE products SET current_stock = ?, avg_cost = ?, updated_at = datetime(\'now\') WHERE id = ?').run(newStock, newAvg, product.id);
    } else {
      db.prepare('UPDATE products SET current_stock = ?, updated_at = datetime(\'now\') WHERE id = ?').run(newStock, product.id);
    }
  } else {
    if (!company?.negative_stock_allowed && current + 0.0001 < qty) {
      throw new ApiError(409, `Insufficient stock for ${product.name} (${product.code}). Available: ${current} ${'units'}, required: ${qty}. Enable negative stock in Settings to override.`);
    }
    newStock = round3(current - qty);
    db.prepare('UPDATE products SET current_stock = ?, updated_at = datetime(\'now\') WHERE id = ?').run(newStock, product.id);
  }

  const info = db.prepare(`INSERT INTO stock_movements
    (product_id, movement_date, type, direction, quantity, unit_cost, reason, ref_type, ref_id, ref_no, from_location, to_location, balance_after, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
    product.id, args.date, args.type, args.direction, qty, Math.round(args.unitCost || newAvg || 0),
    args.reason || null, args.refType || null, args.refId || null, args.refNo || null,
    args.fromLocation || null, args.toLocation || null, newStock, args.userId || null
  );

  return { productId: product.id, productName: product.name, balanceAfter: newStock, movementId: Number(info.lastInsertRowid), avgCost: newAvg };
}

export function assertStockAvailable(items: Array<{ product_id?: number | null; product_name: string; quantity: number }>) {
  const db = getDb();
  const company = db.prepare('SELECT negative_stock_allowed FROM company WHERE id = 1').get() as any;
  if (company?.negative_stock_allowed) return;
  const totals = new Map<number, number>();
  for (const it of items) {
    if (!it.product_id) continue;
    totals.set(it.product_id, (totals.get(it.product_id) || 0) + Number(it.quantity));
  }
  for (const [productId, qty] of totals) {
    const p = db.prepare('SELECT name, code, current_stock FROM products WHERE id = ?').get(productId) as any;
    if (!p) throw new ApiError(404, `Product #${productId} not found`);
    if (Number(p.current_stock) + 0.0001 < qty) {
      throw new ApiError(409, `Insufficient stock for ${p.name} (${p.code}). Available: ${p.current_stock}, required: ${qty}.`);
    }
  }
}
