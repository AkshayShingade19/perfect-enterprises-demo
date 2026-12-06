import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, CheckCheck, PackageX, AlertTriangle, Clock, IndianRupee, Info } from 'lucide-react';
import { api } from '../lib/api';
import { cn } from './ui';

interface NotificationItem {
  id: string;
  type: string;
  severity: 'danger' | 'warning' | 'info' | 'success';
  title: string;
  message: string;
  href: string;
}

const ICONS: Record<string, typeof Info> = {
  low_stock: AlertTriangle, out_of_stock: PackageX, overdue: AlertTriangle,
  payment_due: Clock, pending_payment: IndianRupee, recent_sale: Info, recent_purchase: Info,
};
const ICON_TONE: Record<string, string> = {
  danger: 'bg-rose-50 text-rose-600', warning: 'bg-amber-50 text-amber-600',
  info: 'bg-brand-50 text-brand-600', success: 'bg-emerald-50 text-emerald-600',
};

export function Notifications() {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [seen, setSeen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();

  const load = async () => {
    setLoading(true);
    try {
      const data = await api.get<{ notifications: NotificationItem[] }>('/notifications');
      setItems(data.notifications || []);
    } catch { /* ignore */ }
    finally { setLoading(false); }
  };

  useEffect(() => { void load(); const t = window.setInterval(load, 120000); return () => window.clearInterval(t); }, []);
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);

  const danger = items.filter((n) => n.severity === 'danger').length;

  return (
    <div className="relative" ref={ref}>
      <button onClick={() => { setOpen((v) => !v); setSeen(true); }}
        className="relative grid h-9 w-9 place-items-center rounded-xl border border-ink-200 bg-white text-ink-500 transition hover:bg-ink-50 hover:text-ink-800"
        aria-label="Notifications">
        <Bell size={17} />
        {!seen && danger > 0 && <span className="absolute -right-0.5 -top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-rose-500 px-1 text-[9px] font-bold text-white">{danger}</span>}
      </button>
      {open && (
        <div className="absolute right-0 z-50 mt-2 w-[min(92vw,380px)] animate-scale-in overflow-hidden rounded-2xl border border-ink-100 bg-white shadow-pop">
          <div className="flex items-center justify-between border-b border-ink-100 px-4 py-3">
            <div>
              <p className="text-sm font-bold text-ink-900">Notifications</p>
              <p className="text-[11px] text-ink-400">{items.length} alerts · {danger} critical</p>
            </div>
            <button onClick={() => void load()} className="rounded-lg p-1.5 text-ink-400 hover:bg-ink-50 hover:text-ink-700" title="Refresh">
              <CheckCheck size={16} />
            </button>
          </div>
          <div className="max-h-[60vh] overflow-y-auto">
            {loading && items.length === 0 ? (
              <p className="px-4 py-8 text-center text-xs text-ink-400">Loading alerts…</p>
            ) : items.length === 0 ? (
              <div className="px-4 py-10 text-center">
                <CheckCheck className="mx-auto mb-2 text-emerald-500" size={24} />
                <p className="text-sm font-semibold text-ink-700">All clear</p>
                <p className="text-xs text-ink-400">No alerts right now.</p>
              </div>
            ) : items.map((n) => {
              const Icon = ICONS[n.type] || Info;
              return (
                <button key={n.id} onClick={() => { navigate(n.href); setOpen(false); }}
                  className="flex w-full items-start gap-3 border-b border-ink-50 px-4 py-3 text-left transition last:border-0 hover:bg-ink-50/70">
                  <span className={cn('mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-xl', ICON_TONE[n.severity])}><Icon size={15} /></span>
                  <span className="min-w-0">
                    <span className="block truncate text-[13px] font-semibold text-ink-800">{n.title}</span>
                    <span className="mt-0.5 block text-[11px] leading-relaxed text-ink-400">{n.message}</span>
                  </span>
                </button>
              );
            })}
          </div>
          <div className="border-t border-ink-100 bg-ink-50/50 px-4 py-2 text-center">
            <button onClick={() => { navigate('/settings'); setOpen(false); }} className="text-[11px] font-semibold text-brand-600 hover:underline">Manage notification preferences</button>
          </div>
        </div>
      )}
    </div>
  );
}
