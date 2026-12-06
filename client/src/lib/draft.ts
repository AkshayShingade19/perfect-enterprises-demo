import { PreviewLine } from './calc';
import { Product } from './types';

/** A single editable line in an invoice / purchase form. All values are in paise. */
export interface DraftLine {
  key: string;
  product_id: number | null;
  product_name: string;
  product_code?: string;
  hsn_code?: string;
  quantity: number;
  unit: string;
  rate: number;
  discount_type: 'percent' | 'amount';
  discount_value: number;
  gst_rate: number;
}

let seq = 0;

export function newLine(overrides: Partial<DraftLine> = {}): DraftLine {
  seq += 1;
  return {
    key: `line-${Date.now()}-${seq}`,
    product_id: null,
    product_name: '',
    product_code: '',
    hsn_code: '',
    quantity: 1,
    unit: 'PCS',
    rate: 0,
    discount_type: 'percent',
    discount_value: 0,
    gst_rate: 18,
    ...overrides,
  };
}

export function lineFromProduct(p: Product, rateField: 'selling_price' | 'purchase_price' | 'wholesale_price' = 'selling_price'): DraftLine {
  return newLine({
    product_id: p.id,
    product_name: p.name,
    product_code: p.code,
    hsn_code: p.hsn_code,
    unit: p.unit || 'PCS',
    rate: Number(p[rateField] || 0),
    gst_rate: Number(p.gst_rate || 0),
    quantity: 1,
  });
}

export function toPreviewLines(lines: DraftLine[]): PreviewLine[] {
  return lines
    .filter((l) => l.product_id || l.product_name.trim())
    .map((l) => ({
      product_id: l.product_id,
      product_name: l.product_name,
      quantity: Number(l.quantity) || 0,
      rate: Math.round(Number(l.rate) || 0),
      discount_type: l.discount_type,
      discount_value: Number(l.discount_value) || 0,
      gst_rate: Number(l.gst_rate) || 0,
      unit: l.unit,
    }));
}

export function toItemPayload(lines: DraftLine[]) {
  return lines
    .filter((l) => l.product_id || l.product_name.trim())
    .map((l) => ({
      product_id: l.product_id || null,
      product_name: l.product_name,
      product_code: l.product_code || undefined,
      hsn_code: l.hsn_code || undefined,
      quantity: Number(l.quantity),
      unit: l.unit,
      rate: Math.round(Number(l.rate) || 0),
      discount_type: l.discount_type,
      discount_value: Number(l.discount_value) || 0,
      gst_rate: Number(l.gst_rate) || 0,
    }));
}

export function draftFromInvoiceItems(items: Array<any>): DraftLine[] {
  return items.map((it) => newLine({
    product_id: it.product_id ?? null,
    product_name: it.product_name || '',
    product_code: it.product_code || '',
    hsn_code: it.hsn_code || '',
    quantity: Number(it.quantity) || 1,
    unit: it.unit || 'PCS',
    rate: Number(it.rate) || 0,
    discount_type: (it.discount_type as 'percent' | 'amount') || 'percent',
    discount_value: Number(it.discount_value) || 0,
    gst_rate: Number(it.gst_rate) || 0,
  }));
}
