export function inr(paise: number | null | undefined, opts: { decimals?: boolean; compact?: boolean } = {}): string {
  const value = (Number(paise) || 0) / 100;
  if (opts.compact) {
    const abs = Math.abs(value);
    if (abs >= 1_00_00_000) return `₹${(value / 1_00_00_000).toFixed(2)} Cr`;
    if (abs >= 1_00_000) return `₹${(value / 1_00_000).toFixed(2)} L`;
    if (abs >= 1_000) return `₹${(value / 1_000).toFixed(1)}k`;
  }
  const decimals = opts.decimals === false ? 0 : 2;
  return `₹${new Intl.NumberFormat('en-IN', { minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(value)}`;
}

export function num(value: number | null | undefined, max = 3): string {
  const v = Number(value) || 0;
  return new Intl.NumberFormat('en-IN', { maximumFractionDigits: max }).format(v);
}

export function pct(value: number | null | undefined, decimals = 1): string {
  return `${(Number(value) || 0).toFixed(decimals)}%`;
}

/** Convert a rupee input (string/number) into integer paise. */
export function toPaise(value: string | number | null | undefined): number {
  const n = typeof value === 'number' ? value : parseFloat(String(value ?? '').replace(/,/g, ''));
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
}

/** Convert integer paise to a rupee string suitable for form inputs. */
export function fromPaise(paise: number | null | undefined): string {
  const v = (Number(paise) || 0) / 100;
  return Number.isInteger(v) ? String(v) : v.toFixed(2);
}

export function todayISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function addDays(iso: string, days: number): string {
  const d = new Date(iso + 'T00:00:00');
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function firstOfMonth(): string {
  return todayISO().slice(0, 8) + '01';
}

export function formatDate(iso?: string | null, style: 'short' | 'long' = 'short'): string {
  if (!iso) return '—';
  const d = new Date(String(iso).length <= 10 ? iso + 'T00:00:00' : iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleDateString('en-IN', style === 'long'
    ? { day: '2-digit', month: 'long', year: 'numeric' }
    : { day: '2-digit', month: 'short', year: 'numeric' });
}

export function formatDateTime(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(String(iso).includes('T') ? iso : iso.replace(' ', 'T') + 'Z');
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export const PAYMENT_LABELS: Record<string, string> = {
  unpaid: 'Unpaid', partial: 'Partially Paid', paid: 'Paid',
};
export const STATUS_LABELS: Record<string, string> = {
  finalized: 'Finalized', cancelled: 'Cancelled', amended: 'Amended', active: 'Active', inactive: 'Inactive', archived: 'Archived', void: 'Void',
};
export const MODE_LABELS: Record<string, string> = {
  cash: 'Cash', upi: 'UPI', bank: 'Bank Transfer', cheque: 'Cheque', card: 'Card', credit: 'Credit', other: 'Other',
};

export function titleCase(value?: string | null): string {
  if (!value) return '—';
  return String(value).replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}
