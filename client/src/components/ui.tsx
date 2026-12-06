import { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, ChevronLeft, ChevronRight, Inbox, Loader2, Search, X } from 'lucide-react';

export function cn(...classes: Array<string | false | null | undefined>): string {
  return classes.filter(Boolean).join(' ');
}

/* ---------------------------------- Buttons --------------------------------- */

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'subtle' | 'dark';
type Size = 'xs' | 'sm' | 'md' | 'lg';

const VARIANTS: Record<Variant, string> = {
  primary: 'bg-brand-600 text-white shadow-sm hover:bg-brand-700 active:bg-brand-800 disabled:bg-brand-300',
  secondary: 'bg-white text-ink-800 border border-ink-200 shadow-sm hover:bg-ink-50 hover:border-ink-300',
  ghost: 'text-ink-600 hover:bg-ink-100 hover:text-ink-900',
  danger: 'bg-rose-600 text-white shadow-sm hover:bg-rose-700 disabled:bg-rose-300',
  subtle: 'bg-brand-50 text-brand-700 hover:bg-brand-100',
  dark: 'bg-ink-900 text-white shadow-sm hover:bg-ink-800',
};
const SIZES: Record<Size, string> = {
  xs: 'h-7 px-2.5 text-xs rounded-lg gap-1',
  sm: 'h-9 px-3 text-[13px] rounded-xl gap-1.5',
  md: 'h-10 px-4 text-sm rounded-xl gap-2',
  lg: 'h-11 px-5 text-sm rounded-xl gap-2',
};

export function Button({ variant = 'secondary', size = 'md', loading, className, children, disabled, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: Size; loading?: boolean }) {
  return (
    <button
      {...props}
      disabled={disabled || loading}
      className={cn('inline-flex items-center justify-center font-semibold transition focus-ring disabled:cursor-not-allowed whitespace-nowrap', VARIANTS[variant], SIZES[size], className)}
    >
      {loading && <Loader2 className="animate-spin" size={15} />}
      {children}
    </button>
  );
}

/* ---------------------------------- Inputs ---------------------------------- */

export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={cn('input', className)} />;
}

export function Select({ className, children, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className={cn('select', className)}>{children}</select>;
}

export function Textarea({ className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} className={cn('input min-h-[84px] resize-y', className)} />;
}

export function Field({ label, hint, error, required, children, className, htmlFor }: { label?: string; hint?: string; error?: string; required?: boolean; children: ReactNode; className?: string; htmlFor?: string }) {
  return (
    <div className={className}>
      {label && (
        <label className="label" htmlFor={htmlFor}>
          {label}{required && <span className="text-rose-500"> *</span>}
        </label>
      )}
      {children}
      {error ? <p className="mt-1 text-xs font-medium text-rose-600">{error}</p> : hint ? <p className="mt-1 text-xs text-ink-400">{hint}</p> : null}
    </div>
  );
}

export function Checkbox({ checked, onChange, label, hint, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode; hint?: string; disabled?: boolean }) {
  return (
    <label className={cn('flex cursor-pointer items-start gap-2.5 select-none', disabled && 'cursor-not-allowed opacity-60')}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 h-4 w-4 rounded border-ink-300 text-brand-600 focus:ring-brand-500" />
      <span>
        <span className="block text-sm text-ink-800">{label}</span>
        {hint && <span className="block text-xs text-ink-400">{hint}</span>}
      </span>
    </label>
  );
}

export function SearchInput({ value, onChange, placeholder = 'Search…', className }: { value: string; onChange: (v: string) => void; placeholder?: string; className?: string }) {
  return (
    <div className={cn('relative', className)}>
      <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" size={16} />
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className="input pl-9 pr-8" />
      {value && (
        <button onClick={() => onChange('')} className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-0.5 text-ink-400 hover:bg-ink-100" aria-label="Clear search">
          <X size={14} />
        </button>
      )}
    </div>
  );
}

/* ---------------------------------- Layout ---------------------------------- */

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn('card', className)}>{children}</div>;
}

export function PageHeader({ title, subtitle, actions, badge }: { title: string; subtitle?: ReactNode; actions?: ReactNode; badge?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-[22px] font-bold leading-tight tracking-[-0.02em] text-ink-900 sm:text-2xl">{title}</h1>
          {badge}
        </div>
        {subtitle && <p className="mt-1 text-sm text-ink-500">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function SectionCard({ title, subtitle, actions, children, className, bodyClassName }: { title?: ReactNode; subtitle?: string; actions?: ReactNode; children: ReactNode; className?: string; bodyClassName?: string }) {
  return (
    <Card className={className}>
      {(title || actions) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink-100 px-4 py-3.5 sm:px-5">
          <div>
            {title && <h3 className="text-sm font-semibold text-ink-900">{title}</h3>}
            {subtitle && <p className="mt-0.5 text-xs text-ink-400">{subtitle}</p>}
          </div>
          {actions}
        </div>
      )}
      <div className={cn('p-4 sm:p-5', bodyClassName)}>{children}</div>
    </Card>
  );
}

export function StatCard({ label, value, sub, icon, tone = 'brand', trend }: { label: string; value: ReactNode; sub?: ReactNode; icon?: ReactNode; tone?: 'brand' | 'green' | 'amber' | 'rose' | 'ink' | 'violet'; trend?: ReactNode }) {
  const tones: Record<string, string> = {
    brand: 'bg-brand-50 text-brand-600', green: 'bg-emerald-50 text-emerald-600', amber: 'bg-amber-50 text-amber-600',
    rose: 'bg-rose-50 text-rose-600', ink: 'bg-ink-100 text-ink-700', violet: 'bg-violet-50 text-violet-600',
  };
  return (
    <Card className="p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-[12px] font-medium text-ink-500">{label}</p>
          <p className="mt-1.5 truncate text-[22px] font-bold tracking-tight text-ink-900 num">{value}</p>
          {sub && <div className="mt-1.5 text-xs text-ink-400">{sub}</div>}
        </div>
        {icon && <span className={cn('grid h-10 w-10 shrink-0 place-items-center rounded-xl', tones[tone])}>{icon}</span>}
      </div>
      {trend}
    </Card>
  );
}

/* ---------------------------------- Badges ---------------------------------- */

type Tone = 'green' | 'red' | 'amber' | 'blue' | 'gray' | 'violet';
const BADGE_TONES: Record<Tone, string> = {
  green: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  red: 'bg-rose-50 text-rose-700 border-rose-200',
  amber: 'bg-amber-50 text-amber-700 border-amber-200',
  blue: 'bg-brand-50 text-brand-700 border-brand-200',
  gray: 'bg-ink-50 text-ink-600 border-ink-200',
  violet: 'bg-violet-50 text-violet-700 border-violet-200',
};

export function Badge({ children, tone = 'gray', className, dot }: { children: ReactNode; tone?: Tone; className?: string; dot?: boolean }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-semibold capitalize leading-5', BADGE_TONES[tone], className)}>
      {dot && <span className="h-1.5 w-1.5 rounded-full bg-current opacity-70" />}
      {children}
    </span>
  );
}

export function PaymentBadge({ status }: { status?: string }) {
  if (status === 'paid') return <Badge tone="green" dot>Paid</Badge>;
  if (status === 'partial') return <Badge tone="amber" dot>Partial</Badge>;
  return <Badge tone="red" dot>Unpaid</Badge>;
}

export function StatusBadge({ status }: { status?: string }) {
  if (status === 'finalized' || status === 'active') return <Badge tone="green">{status}</Badge>;
  if (status === 'cancelled' || status === 'void') return <Badge tone="red">{status}</Badge>;
  if (status === 'amended') return <Badge tone="violet">{status}</Badge>;
  if (status === 'archived' || status === 'inactive') return <Badge tone="gray">{status}</Badge>;
  return <Badge tone="blue">{status || '—'}</Badge>;
}

/* ---------------------------------- Tabs ------------------------------------ */

export function Tabs({ items, value, onChange, className }: { items: Array<{ key: string; label: string; count?: number; icon?: ReactNode }>; value: string; onChange: (key: string) => void; className?: string }) {
  return (
    <div className={cn('flex gap-1 overflow-x-auto rounded-xl bg-ink-100/70 p-1', className)}>
      {items.map((it) => (
        <button key={it.key} onClick={() => onChange(it.key)}
          className={cn('inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-[13px] font-semibold transition',
            value === it.key ? 'bg-white text-ink-900 shadow-sm' : 'text-ink-500 hover:text-ink-800')}>
          {it.icon}{it.label}
          {it.count !== undefined && <span className={cn('rounded-full px-1.5 text-[10px]', value === it.key ? 'bg-brand-50 text-brand-700' : 'bg-ink-200/60 text-ink-500')}>{it.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function ToggleGroup({ options, value, onChange, className }: { options: Array<{ value: string; label: string; icon?: ReactNode }>; value: string; onChange: (v: string) => void; className?: string }) {
  return (
    <div className={cn('flex flex-wrap gap-1 rounded-xl bg-ink-100/70 p-1', className)}>
      {options.map((opt) => (
        <button
          key={opt.value}
          type="button"
          onClick={() => onChange(opt.value)}
          className={cn(
            'inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-[12px] font-semibold transition',
            value === opt.value ? 'bg-white text-ink-900 shadow-sm' : 'text-ink-500 hover:text-ink-800',
          )}
        >
          {opt.icon}{opt.label}
        </button>
      ))}
    </div>
  );
}

/* ---------------------------------- Modal ----------------------------------- */

const MODAL_SIZES = { sm: 'max-w-md', md: 'max-w-xl', lg: 'max-w-3xl', xl: 'max-w-5xl', full: 'max-w-[95vw]' };

export function Modal({ open, onClose, title, subtitle, children, footer, size = 'md', bodyClassName }: { open: boolean; onClose: () => void; title?: ReactNode; subtitle?: ReactNode; children: ReactNode; footer?: ReactNode; size?: keyof typeof MODAL_SIZES; bodyClassName?: string }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, [open, onClose]);

  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-[90] flex items-end justify-center p-0 sm:items-center sm:p-4 no-print" role="dialog" aria-modal="true">
      <div className="absolute inset-0 animate-fade-in bg-ink-950/45 backdrop-blur-[2px]" onClick={onClose} />
      <div className={cn('relative flex max-h-[92vh] w-full flex-col animate-slide-up overflow-hidden rounded-t-2xl bg-white shadow-pop sm:rounded-2xl', MODAL_SIZES[size])}>
        {(title || subtitle) && (
          <div className="flex items-start justify-between gap-3 border-b border-ink-100 px-5 py-4">
            <div>
              <h2 className="text-base font-bold text-ink-900">{title}</h2>
              {subtitle && <p className="mt-0.5 text-xs text-ink-500">{subtitle}</p>}
            </div>
            <button onClick={onClose} className="rounded-lg p-1.5 text-ink-400 hover:bg-ink-100 hover:text-ink-700" aria-label="Close">
              <X size={18} />
            </button>
          </div>
        )}
        <div className={cn('min-h-0 flex-1 overflow-y-auto px-5 py-4', bodyClassName)}>{children}</div>
        {footer && <div className="flex flex-wrap items-center justify-end gap-2 border-t border-ink-100 bg-ink-50/50 px-5 py-3.5">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

export function ConfirmDialog({ open, onClose, onConfirm, title, message, confirmLabel = 'Confirm', tone = 'danger', requireReason, reasonLabel = 'Reason' }: { open: boolean; onClose: () => void; onConfirm: (reason?: string) => Promise<void> | void; title: string; message: ReactNode; confirmLabel?: string; tone?: 'danger' | 'primary' | 'amber'; requireReason?: boolean; reasonLabel?: string }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) setReason(''); }, [open]);
  const run = async () => {
    setBusy(true);
    try { await onConfirm(requireReason ? reason.trim() : undefined); onClose(); }
    finally { setBusy(false); }
  };
  return (
    <Modal open={open} onClose={onClose} title={title} size="sm"
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button variant={tone === 'amber' ? 'primary' : 'danger'} loading={busy} disabled={requireReason && reason.trim().length < 3} onClick={run}>{confirmLabel}</Button></>}>
      <div className="flex gap-3">
        <span className={cn('grid h-10 w-10 shrink-0 place-items-center rounded-xl', tone === 'danger' ? 'bg-rose-50 text-rose-600' : tone === 'amber' ? 'bg-amber-50 text-amber-600' : 'bg-brand-50 text-brand-600')}>
          <AlertTriangle size={20} />
        </span>
        <div className="text-sm leading-relaxed text-ink-600">{message}</div>
      </div>
      {requireReason && (
        <Field label={reasonLabel} className="mt-4" hint="This is stored in the audit trail and cannot be removed.">
          <Textarea value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Enter a reason…" autoFocus />
        </Field>
      )}
    </Modal>
  );
}

/* --------------------------------- Tables ----------------------------------- */

export interface Column<T> {
  key: string;
  header: ReactNode;
  render?: (row: T, index: number) => ReactNode;
  align?: 'left' | 'right' | 'center';
  className?: string;
  headerClassName?: string;
  width?: string | number;
  hideOnMobile?: boolean;
}

export function DataTable<T>({ columns, rows, rowKey, loading, empty, onRowClick, footer, className, dense }: {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T, index: number) => string | number;
  loading?: boolean;
  empty?: ReactNode;
  onRowClick?: (row: T) => void;
  footer?: ReactNode;
  className?: string;
  dense?: boolean;
}) {
  return (
    <div className={cn('overflow-x-auto overscroll-x-contain', className)} role="region" aria-label="Scrollable table" tabIndex={0}>
      <table className="w-full min-w-[640px] border-collapse lg:min-w-full">
        <thead>
          <tr className="border-b border-ink-100 bg-ink-50/60">
            {columns.map((c) => (
              <th key={c.key} style={c.width ? { width: c.width } : undefined}
                className={cn('th', c.align === 'right' && 'text-right', c.align === 'center' && 'text-center', c.hideOnMobile && 'hidden md:table-cell', c.headerClassName)}>
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {loading && rows.length === 0 ? (
            <tr><td colSpan={columns.length} className="px-3 py-12 text-center text-sm text-ink-400"><Loader2 className="mx-auto mb-2 animate-spin" size={20} />Loading…</td></tr>
          ) : rows.length === 0 ? (
            <tr><td colSpan={columns.length} className="px-3 py-10">{empty || <EmptyState compact />}</td></tr>
          ) : rows.map((row, i) => (
            <tr key={rowKey(row, i)} onClick={onRowClick ? () => onRowClick(row) : undefined}
              className={cn('border-b border-ink-50 last:border-0 transition', onRowClick && 'cursor-pointer hover:bg-brand-50/40')}>
              {columns.map((c) => (
                <td key={c.key} className={cn('td', dense ? 'py-2' : 'py-3', c.align === 'right' && 'text-right num', c.align === 'center' && 'text-center', c.hideOnMobile && 'hidden md:table-cell', c.className)}>
                  {c.render ? c.render(row, i) : ((row as any)[c.key] ?? '—')}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
        {footer && <tfoot>{footer}</tfoot>}
      </table>
    </div>
  );
}

export function Pagination({ page, pages, total, limit, onPage, onLimit, label = 'records' }: { page: number; pages: number; total: number; limit?: number; onPage: (p: number) => void; onLimit?: (l: number) => void; label?: string }) {
  const from = total === 0 ? 0 : (page - 1) * (limit || 20) + 1;
  const to = limit ? Math.min(total, page * limit) : total;
  const windowStart = Math.max(1, Math.min(page - 2, pages - 4));
  const windowEnd = Math.min(pages, windowStart + 4);
  const items: number[] = [];
  for (let p = windowStart; p <= windowEnd; p++) items.push(p);
  return (
    <div className="flex flex-col gap-2 border-t border-ink-100 px-3 py-3 sm:flex-row sm:items-center sm:justify-between">
      <p className="text-xs text-ink-500">Showing <span className="font-semibold text-ink-700">{from}–{to}</span> of <span className="font-semibold text-ink-700">{total}</span> {label}</p>
      <div className="flex items-center gap-1.5">
        {onLimit && (
          <select value={limit} onChange={(e) => onLimit(Number(e.target.value))} className="mr-2 rounded-lg border border-ink-200 bg-white px-2 py-1 text-xs">
            {[10, 20, 50, 100].map((n) => <option key={n} value={n}>{n} / page</option>)}
          </select>
        )}
        <button onClick={() => onPage(page - 1)} disabled={page <= 1} className="grid h-8 w-8 place-items-center rounded-lg border border-ink-200 bg-white text-ink-500 disabled:opacity-40 hover:bg-ink-50" aria-label="Previous page"><ChevronLeft size={15} /></button>
        {items.map((p) => (
          <button key={p} onClick={() => onPage(p)} className={cn('h-8 min-w-8 rounded-lg px-2 text-xs font-semibold', p === page ? 'bg-brand-600 text-white' : 'border border-ink-200 bg-white text-ink-600 hover:bg-ink-50')}>{p}</button>
        ))}
        <button onClick={() => onPage(page + 1)} disabled={page >= pages} className="grid h-8 w-8 place-items-center rounded-lg border border-ink-200 bg-white text-ink-500 disabled:opacity-40 hover:bg-ink-50" aria-label="Next page"><ChevronRight size={15} /></button>
      </div>
    </div>
  );
}

/* -------------------------------- Feedback ---------------------------------- */

export function Spinner({ className, label }: { className?: string; label?: string }) {
  return (
    <div className={cn('flex items-center justify-center gap-2 py-10 text-sm text-ink-400', className)}>
      <Loader2 className="animate-spin" size={18} />{label}
    </div>
  );
}

export function EmptyState({ title = 'Nothing here yet', message, action, icon, compact }: { title?: string; message?: ReactNode; action?: ReactNode; icon?: ReactNode; compact?: boolean }) {
  return (
    <div className={cn('flex flex-col items-center justify-center text-center', compact ? 'py-6' : 'py-14')}>
      <span className="mb-3 grid h-12 w-12 place-items-center rounded-2xl bg-ink-50 text-ink-400">{icon || <Inbox size={22} />}</span>
      <p className="text-sm font-semibold text-ink-800">{title}</p>
      {message && <p className="mt-1 max-w-sm text-xs leading-relaxed text-ink-400">{message}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function PageLoader() {
  return <div className="flex min-h-[50vh] items-center justify-center"><Loader2 className="animate-spin text-brand-600" size={26} /></div>;
}

export function InfoRow({ label, value, className }: { label: ReactNode; value: ReactNode; className?: string }) {
  return (
    <div className={cn('flex items-start justify-between gap-4 py-1.5', className)}>
      <span className="text-xs text-ink-500">{label}</span>
      <span className="text-right text-xs font-semibold text-ink-800">{value}</span>
    </div>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="rounded-md border border-ink-200 bg-ink-50 px-1.5 py-0.5 text-[10px] font-semibold text-ink-500">{children}</kbd>;
}
