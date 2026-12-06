/** Client-side mirror of the server GST calculation so invoice forms can preview totals. */

export interface PreviewLine {
  product_id?: number | null;
  product_name?: string;
  quantity: number;
  rate: number;
  discount_type?: 'percent' | 'amount';
  discount_value?: number;
  gst_rate?: number;
  unit?: string;
}

export interface PreviewResult {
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
  lines: Array<{
    taxable_amount: number;
    discount_amount: number;
    gst_amount: number;
    cgst: number;
    sgst: number;
    igst: number;
    total: number;
  }>;
}

function allocate(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (sum <= 0 || total === 0) return weights.map(() => 0);
  const raw = weights.map((w) => (total * w) / sum);
  const base = raw.map((v) => Math.floor(v));
  let remainder = total - base.reduce((a, b) => a + b, 0);
  const order = raw.map((v, i) => ({ i, frac: v - Math.floor(v) })).sort((a, b) => b.frac - a.frac);
  for (const o of order) {
    if (remainder <= 0) break;
    base[o.i] += 1;
    remainder -= 1;
  }
  return base;
}

export interface PreviewOptions {
  overallDiscount?: number;
  additionalCharges?: number;
  chargesGstRate?: number;
  isGst?: boolean;
  intraState?: boolean;
  reverseCharge?: boolean;
}

export function previewDocument(rawItems: PreviewLine[], opts: PreviewOptions = {}): PreviewResult {
  const isGst = opts.isGst !== false;
  const intra = !!opts.intraState;
  const chargeable = isGst && !opts.reverseCharge;

  let subtotal = 0;
  let discountTotal = 0;
  const lines = rawItems.map((raw) => {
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
      taxable_amount: taxable,
      discount_amount: discount,
      gst_rate: Number(raw.gst_rate || 0),
      gst_amount: 0,
      cgst: 0,
      sgst: 0,
      igst: 0,
      total: 0,
    };
  });

  const overallDiscount = Math.max(0, Math.min(Math.round(opts.overallDiscount || 0), lines.reduce((a, l) => a + l.taxable_amount, 0)));
  const allocations = allocate(overallDiscount, lines.map((l) => l.taxable_amount));
  lines.forEach((line, i) => {
    line.taxable_amount -= allocations[i];
    line.discount_amount += allocations[i];
  });

  const additionalCharges = Math.max(0, Math.round(opts.additionalCharges || 0));
  const chargesGstRate = Math.max(0, Number(opts.chargesGstRate || 0));

  const buckets = new Map<number, { indexes: number[]; chargesTaxable: number }>();
  lines.forEach((line, i) => {
    const key = Number(line.gst_rate || 0);
    if (!buckets.has(key)) buckets.set(key, { indexes: [], chargesTaxable: 0 });
    buckets.get(key)!.indexes.push(i);
  });
  if (additionalCharges > 0) {
    if (!buckets.has(chargesGstRate)) buckets.set(chargesGstRate, { indexes: [], chargesTaxable: 0 });
    buckets.get(chargesGstRate)!.chargesTaxable += additionalCharges;
  }

  let totalTax = 0, totalCgst = 0, totalSgst = 0, totalIgst = 0;
  for (const [rate, bucket] of buckets) {
    const base = bucket.indexes.reduce((a, i) => a + lines[i].taxable_amount, 0) + bucket.chargesTaxable;
    const tax = chargeable ? Math.round((base * rate) / 100) : 0;
    totalTax += tax;
    if (intra) {
      const cgst = Math.round(tax / 2);
      totalCgst += cgst;
      totalSgst += tax - cgst;
      if (bucket.indexes.length) {
        const shares = allocate(cgst, bucket.indexes.map((i) => lines[i].taxable_amount));
        const sharesS = allocate(tax - cgst, bucket.indexes.map((i) => lines[i].taxable_amount));
        bucket.indexes.forEach((idx, i) => {
          lines[idx].cgst = shares[i];
          lines[idx].sgst = sharesS[i];
          lines[idx].gst_amount = lines[idx].cgst + lines[idx].sgst;
        });
      }
    } else {
      totalIgst += tax;
      if (bucket.indexes.length) {
        const shares = allocate(tax, bucket.indexes.map((i) => lines[i].taxable_amount));
        bucket.indexes.forEach((idx, i) => {
          lines[idx].igst = shares[i];
          lines[idx].gst_amount = lines[idx].igst;
        });
      }
    }
  }

  const taxableAmount = lines.reduce((a, l) => a + l.taxable_amount, 0) + additionalCharges;
  for (const line of lines) line.total = line.taxable_amount + line.gst_amount;

  const preRound = taxableAmount + totalTax;
  const rounded = Math.round(preRound / 100) * 100;
  const roundOff = rounded - preRound;

  return {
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
    lines,
  };
}
