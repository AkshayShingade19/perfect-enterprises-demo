export function toPaise(value: number | string | null | undefined): number {
  if (value === null || value === undefined || value === '') return 0;
  const n = typeof value === 'string' ? Number(value.replace(/,/g, '')) : value;
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100);
}

export function toRupees(paise: number): number {
  return Math.round(paise) / 100;
}

export function roundToRupee(paise: number): { rounded: number; roundOff: number } {
  const rounded = Math.round(paise / 100) * 100;
  return { rounded, roundOff: rounded - paise };
}

export function formatINR(paise: number, opts: { decimals?: boolean; symbol?: boolean } = {}): string {
  const { decimals = true, symbol = true } = opts;
  const negative = paise < 0;
  const abs = Math.abs(Math.round(paise));
  const rupees = Math.floor(abs / 100);
  const paisePart = abs % 100;
  const formatted = rupees.toLocaleString('en-IN', { maximumFractionDigits: 0 }) + (decimals ? '.' + String(paisePart).padStart(2, '0') : '');
  return `${negative ? '-' : ''}${symbol ? '₹' : ''}${formatted}`;
}

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function underHundred(n: number): string {
  if (n < 20) return ONES[n];
  const t = Math.floor(n / 10);
  const o = n % 10;
  return TENS[t] + (o ? ' ' + ONES[o] : '');
}

function underThousand(n: number): string {
  const h = Math.floor(n / 100);
  const rest = n % 100;
  return [h ? ONES[h] + ' Hundred' : '', rest ? underHundred(rest) : ''].filter(Boolean).join(' ');
}

export function amountInWords(paise: number): string {
  const abs = Math.abs(Math.round(paise));
  const rupees = Math.floor(abs / 100);
  const p = abs % 100;
  if (rupees === 0 && p === 0) return 'Zero Rupees Only';

  let n = rupees;
  const crore = Math.floor(n / 10000000); n %= 10000000;
  const lakh = Math.floor(n / 100000); n %= 100000;
  const thousand = Math.floor(n / 1000); n %= 1000;
  const rest = n;

  const parts: string[] = [];
  if (crore) parts.push(underThousand(crore) + ' Crore');
  if (lakh) parts.push(underHundred(lakh) + ' Lakh');
  if (thousand) parts.push(underHundred(thousand) + ' Thousand');
  if (rest) parts.push(underThousand(rest));

  let words = parts.join(' ').trim();
  words = words ? words + ' Rupees' : '';
  if (p) words += (words ? ' and ' : '') + underHundred(p) + ' Paise';
  return (words + ' Only').replace(/\s+/g, ' ').trim();
}

/** Distribute an integer total across weights using largest-remainder method. */
export function allocate(total: number, weights: number[]): number[] {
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
