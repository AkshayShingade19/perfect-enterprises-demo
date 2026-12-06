import { getDb } from '../db';
import { ApiError } from '../lib/http';
import { AuthUser, writeAudit } from '../lib/audit';
import { isDateString, todayISO } from '../lib/dates';
import { applyStock } from './stock';

export interface AdjustInput {
  product_id: number;
  type: 'adjustment' | 'damage' | 'transfer';
  direction?: 'in' | 'out';
  quantity: number;
  unit_cost?: number;
  reason: string;
  date?: string;
  from_location?: string;
  to_location?: string;
}

export function adjustStock(payload: AdjustInput, user: AuthUser) {
  const db = getDb();
  return db.transaction(() => {
    const product = db.prepare('SELECT * FROM products WHERE id = ?').get(payload.product_id) as any;
    if (!product) throw new ApiError(404, 'Product not found');
    const qty = Number(payload.quantity);
    if (!(qty > 0)) throw new ApiError(400, 'Quantity must be greater than zero');
    if (!payload.reason || payload.reason.trim().length < 2) throw new ApiError(400, 'A reason is required for every stock movement');
    const date = isDateString(payload.date) ? payload.date : todayISO();
    const unitCost = Math.round(Number(payload.unit_cost ?? product.avg_cost ?? product.purchase_price ?? 0));

    if (payload.type === 'transfer') {
      if (!payload.from_location || !payload.to_location) throw new ApiError(400, 'Both source and destination locations are required');
      if (payload.from_location === payload.to_location) throw new ApiError(400, 'Source and destination must be different');
      const out = applyStock({
        productId: product.id, quantity: qty, direction: 'out', type: 'transfer', date, unitCost, reason: payload.reason.trim(),
        fromLocation: payload.from_location, toLocation: payload.to_location, userId: user.id, updateCost: false,
      });
      const inn = applyStock({
        productId: product.id, quantity: qty, direction: 'in', type: 'transfer', date, unitCost, reason: payload.reason.trim(),
        fromLocation: payload.from_location, toLocation: payload.to_location, userId: user.id, updateCost: false,
      });
      writeAudit(user, 'stock.transfer', 'product', product.id, `Transferred ${qty} ${product.unit} of ${product.name}: ${payload.from_location} → ${payload.to_location}`, undefined, payload);
      return { ok: true, out, inn };
    }

    let direction: 'in' | 'out' = payload.direction === 'in' ? 'in' : 'out';
    if (payload.type === 'damage') direction = 'out';
    if (payload.type === 'adjustment' && !payload.direction) throw new ApiError(400, 'Select whether stock increased or decreased');
    const result = applyStock({
      productId: product.id, quantity: qty, direction, type: payload.type, date, unitCost,
      reason: payload.reason.trim(), userId: user.id, updateCost: direction === 'in',
    });
    writeAudit(user, `stock.${payload.type}`, 'product', product.id,
      `${direction === 'in' ? 'Increased' : 'Decreased'} stock of ${product.name} by ${qty} ${product.unit}: ${payload.reason}`, undefined, payload);
    return { ok: true, movement: result };
  })();
}

export function stockMovementList(params: any) {
  const db = getDb();
  const where: string[] = [];
  const args: any[] = [];
  if (params.product_id) { where.push('m.product_id = ?'); args.push(Number(params.product_id)); }
  if (params.type && params.type !== 'all') { where.push('m.type = ?'); args.push(params.type); }
  if (params.direction) { where.push('m.direction = ?'); args.push(params.direction); }
  if (params.from) { where.push('m.movement_date >= ?'); args.push(params.from); }
  if (params.to) { where.push('m.movement_date <= ?'); args.push(params.to); }
  if (params.q) { where.push('(m.ref_no LIKE ? OR m.reason LIKE ?)'); const q = `%${params.q}%`; args.push(q, q); }
  const whereSql = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const page = Math.max(1, Number(params.page || 1));
  const limit = Math.min(200, Math.max(1, Number(params.limit || 30)));
  const total = (db.prepare(`SELECT COUNT(*) as c FROM stock_movements m ${whereSql}`).get(...args) as any).c;
  const rows = db.prepare(`SELECT m.*, p.name as product_name, p.code as product_code, p.unit, u.name as created_by_name
    FROM stock_movements m JOIN products p ON p.id = m.product_id LEFT JOIN users u ON u.id = m.created_by
    ${whereSql} ORDER BY m.movement_date DESC, m.id DESC LIMIT ? OFFSET ?`).all(...args, limit, (page - 1) * limit);
  return { rows, total, page, limit, pages: Math.ceil(total / limit) };
}
