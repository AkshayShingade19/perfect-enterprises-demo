import { addDays, todayISO } from './format';
import { RangeValue } from '../components/DateRange';

function pad(n: number) { return String(n).padStart(2, '0'); }
function localISO(d: Date) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }

export interface Bounds { from: string | null; to: string | null; label: string }

/** Client mirror of the server date preset logic so list pages can send explicit from/to filters. */
export function resolveRange(range: RangeValue): Bounds {
  const now = new Date();
  const t = todayISO();
  const y = now.getFullYear();
  const m = now.getMonth() + 1;
  const monthStart = `${y}-${pad(m)}-01`;
  const monthEnd = localISO(new Date(y, m, 0));
  const lastMonth = new Date(y, m - 2, 1);
  const lmStart = `${lastMonth.getFullYear()}-${pad(lastMonth.getMonth() + 1)}-01`;
  const lmEnd = localISO(new Date(y, m - 1, 0));
  const fyStartYear = m >= 4 ? y : y - 1;
  const fy = { from: `${fyStartYear}-04-01`, to: `${fyStartYear + 1}-03-31`, label: `FY ${fyStartYear}-${String(fyStartYear + 1).slice(2)}` };
  const lastFy = { from: `${fyStartYear - 1}-04-01`, to: `${fyStartYear}-03-31`, label: `FY ${fyStartYear - 1}-${String(fyStartYear).slice(2)}` };

  switch (range.preset) {
    case 'today': return { from: t, to: t, label: 'Today' };
    case 'yesterday': { const d = addDays(t, -1); return { from: d, to: d, label: 'Yesterday' }; }
    case '7d': return { from: addDays(t, -6), to: t, label: 'Last 7 days' };
    case '30d': return { from: addDays(t, -29), to: t, label: 'Last 30 days' };
    case 'this_month': return { from: monthStart, to: monthEnd, label: 'This month' };
    case 'last_month': return { from: lmStart, to: lmEnd, label: 'Last month' };
    case 'this_fy': return fy;
    case 'last_fy': return lastFy;
    case 'custom': return { from: range.from || null, to: range.to || null, label: 'Custom range' };
    case 'all':
    default: return { from: null, to: null, label: 'All time' };
  }
}

/** Merge resolved range into a query object. */
export function rangeParams(range: RangeValue) {
  const b = resolveRange(range);
  return { from: b.from || undefined, to: b.to || undefined };
}
