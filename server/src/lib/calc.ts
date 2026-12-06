import { allocate } from './money';

export interface RawItem {
  product_id?: number | null;
  product_name: string;
  product_code?: string | null;
  hsn_code?: string | null;
  quantity: number;
  unit?: string;
  rate: number;
  discount_type?: 'percent' | 'amount';
  discount_value?: number;
  gst_rate?: number;
  avg_cost?: number;
  sort_order?: number;
}

export interface CalcItem extends RawItem {
  discount_amount: number;
  taxable_amount: number;
  gst_amount: number;
  cgst: number;
  sgst: number;
  igst: number;
  total: number;
  cost_amount: number;
}

export interface CalcResult {
  items: CalcItem[];
  subtotal: number;
  discount_total: number;
  overall_discount: number;
  additional_charges: number;
  taxable_amount: number;
  cgst: number;
  sgst: number;
  igst: number;
  round_off: number;
  grand_total: number;
  intra_state: boolean;
}

export interface CalcOptions {
  overallDiscount?: number;
  additionalCharges?: number;
  chargesGstRate?: number;
  isGst?: boolean;
  intraState?: boolean;
  reverseCharge?: boolean;
}

export function computeDocument(rawItems: RawItem[], opts: CalcOptions = {}): CalcResult {
  if (!rawItems.length) throw new Error('At least one item is required');
  const isGst = opts.isGst !== false;
  const intra = !!opts.intraState;
  const chargeable = isGst && !opts.reverseCharge;

  let subtotal = 0;
  let discountTotal = 0;
  const items: CalcItem[] = rawItems.map((raw, idx) => {
    const qty = Math.round(Number(raw.quantity) * 1000) / 1000;
    const rate = Math.round(Number(raw.rate));
    const gross = Math.round(qty * rate);
    let discount = 0;
    if (raw.discount_type === 'amount') discount = Math.min(Math.round(Number(raw.discount_value || 0)), gross);
    else discount = Math.round((gross * Number(raw.discount_value || 0)) / 100);
    discount = Math.max(0, Math.min(discount, gross));
    const taxable = gross - discount;
    subtotal += gross;
    discountTotal += discount;
    return {
      ...raw,
      quantity: qty,
      rate,
      discount_type: raw.discount_type || 'percent',
      discount_value: raw.discount_value || 0,
      gst_rate: Number(raw.gst_rate || 0),
      unit: raw.unit || 'PCS',
      discount_amount: discount,
      taxable_amount: taxable,
      gst_amount: 0,
      cgst: 0,
      sgst: 0,
      igst: 0,
      total: 0,
      cost_amount: Math.round(qty * (raw.avg_cost || 0)),
      sort_order: raw.sort_order ?? idx,
    };
  });

  const overallDiscount = Math.max(0, Math.min(Math.round(opts.overallDiscount || 0), items.reduce((a, i) => a + i.taxable_amount, 0)));
  const allocations = allocate(overallDiscount, items.map((i) => i.taxable_amount));
  items.forEach((item, i) => {
    item.taxable_amount -= allocations[i];
    item.discount_amount += allocations[i];
  });

  const additionalCharges = Math.max(0, Math.round(opts.additionalCharges || 0));
  const chargesGstRate = Math.max(0, Number(opts.chargesGstRate || 0));

  // Group by GST rate for authoritative tax computation
  const buckets = new Map<number, { items: CalcItem[]; chargesTaxable: number }>();
  for (const item of items) {
    const rateKey = Number(item.gst_rate || 0);
    if (!buckets.has(rateKey)) buckets.set(rateKey, { items: [], chargesTaxable: 0 });
    buckets.get(rateKey)!.items.push(item);
  }
  if (additionalCharges > 0) {
    if (!buckets.has(chargesGstRate)) buckets.set(chargesGstRate, { items: [], chargesTaxable: 0 });
    buckets.get(chargesGstRate)!.chargesTaxable += additionalCharges;
  }

  let totalTax = 0, totalCgst = 0, totalSgst = 0, totalIgst = 0;
  for (const [rate, bucket] of buckets) {
    const base = bucket.items.reduce((a, it) => a + it.taxable_amount, 0) + bucket.chargesTaxable;
    const tax = chargeable ? Math.round((base * rate) / 100) : 0;
    totalTax += tax;
    if (intra) {
      const cgst = Math.round(tax / 2);
      totalCgst += cgst;
      totalSgst += tax - cgst;
      if (bucket.items.length) {
        const shares = allocate(cgst, bucket.items.map((i) => i.taxable_amount));
        const sharesS = allocate(tax - cgst, bucket.items.map((i) => i.taxable_amount));
        bucket.items.forEach((it, i) => { it.cgst = shares[i]; it.sgst = sharesS[i]; it.gst_amount = it.cgst + it.sgst; });
      }
    } else {
      totalIgst += tax;
      if (bucket.items.length) {
        const shares = allocate(tax, bucket.items.map((i) => i.taxable_amount));
        bucket.items.forEach((it, i) => { it.igst = shares[i]; it.gst_amount = it.igst; });
      }
    }
  }

  let taxableAmount = items.reduce((a, i) => a + i.taxable_amount, 0) + additionalCharges;
  for (const item of items) item.total = item.taxable_amount + item.gst_amount;

  const preRound = taxableAmount + totalTax;
  const rounded = Math.round(preRound / 100) * 100;
  const roundOff = rounded - preRound;

  return {
    items,
    subtotal,
    discount_total: discountTotal,
    overall_discount: overallDiscount,
    additional_charges: additionalCharges,
    taxable_amount: taxableAmount,
    cgst: totalCgst,
    sgst: totalSgst,
    igst: totalIgst,
    round_off: roundOff,
    grand_total: rounded,
    intra_state: intra,
  };
}
