export function todayISO(): string {
  const d = new Date();
  return localISO(d);
}

export function localISO(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function isDateString(s: unknown): s is string {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(new Date(s + 'T00:00:00').getTime());
}

export function parseDate(s: string): Date {
  return new Date(s + 'T00:00:00');
}

export function addDays(dateStr: string, days: number): string {
  const d = parseDate(dateStr);
  d.setDate(d.getDate() + days);
  return localISO(d);
}

/** Indian financial year label for a date, e.g. 2026-27 (Apr 2026 - Mar 2027). */
export function fyOf(dateStr: string, startMonth = 4): string {
  const d = parseDate(dateStr);
  const y = d.getFullYear();
  const m = d.getMonth() + 1;
  const startYear = m >= startMonth ? y : y - 1;
  const endYear = startYear + 1;
  return `${startYear}-${String(endYear).slice(2)}`;
}

export function fyRange(fy: string): { from: string; to: string } {
  const startYear = Number(fy.slice(0, 4));
  return { from: `${startYear}-04-01`, to: `${startYear + 1}-03-31` };
}

export type RangePreset = 'today' | 'yesterday' | '7d' | '30d' | 'this_month' | 'last_month' | 'this_fy' | 'last_fy' | 'all' | 'custom';

export interface DateRange { from: string | null; to: string | null; label: string }

export function presetRange(preset: string | undefined | null, from?: string | null, to?: string | null): DateRange {
  const now = new Date();
  const t = todayISO();
  const y = now.getFullYear();
  const m = now.getMonth() + 1;
  const pad = (n: number) => String(n).padStart(2, '0');
  const monthStart = `${y}-${pad(m)}-01`;
  const monthEnd = localISO(new Date(y, m, 0));
  const lastMonthDate = new Date(y, m - 2, 1);
  const lmStart = `${lastMonthDate.getFullYear()}-${pad(lastMonthDate.getMonth() + 1)}-01`;
  const lmEnd = localISO(new Date(y, m - 1, 0));
  const fy = fyOf(t);
  switch (preset) {
    case 'today': return { from: t, to: t, label: 'Today' };
    case 'yesterday': {
      const d = addDays(t, -1);
      return { from: d, to: d, label: 'Yesterday' };
    }
    case '7d': return { from: addDays(t, -6), to: t, label: 'Last 7 Days' };
    case '30d': return { from: addDays(t, -29), to: t, label: 'Last 30 Days' };
    case 'this_month': return { from: monthStart, to: monthEnd, label: 'This Month' };
    case 'last_month': return { from: lmStart, to: lmEnd, label: 'Last Month' };
    case 'this_fy': { const r = fyRange(fy); return { ...r, label: `FY ${fy}` }; }
    case 'last_fy': {
      const start = Number(fy.slice(0, 4)) - 1;
      const r = fyRange(`${start}-${String(start + 1).slice(2)}`);
      return { ...r, label: `FY ${start}-${String(start + 1).slice(2)}` };
    }
    case 'custom': return { from: from || null, to: to || null, label: 'Custom Range' };
    case 'all':
    default: return { from: null, to: null, label: 'All Time' };
  }
}

export function monthKey(dateStr: string): string { return dateStr.slice(0, 7); }

export function monthLabel(key: string): string {
  const [y, m] = key.split('-').map(Number);
  const names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${names[m - 1]} ${String(y).slice(2)}`;
}

export function lastNMonths(n: number): string[] {
  const out: string[] = [];
  const d = new Date();
  for (let i = n - 1; i >= 0; i--) {
    const x = new Date(d.getFullYear(), d.getMonth() - i, 1);
    out.push(`${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}`);
  }
  return out;
}
