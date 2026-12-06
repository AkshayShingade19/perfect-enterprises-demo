import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import { cn } from './ui';

export interface SelectOption {
  value: number | string;
  label: string;
  sublabel?: string;
  meta?: string;
  disabled?: boolean;
}

export function SearchSelect({
  value,
  onChange,
  options,
  placeholder = 'Select…',
  searchPlaceholder = 'Search…',
  disabled,
  clearable,
  className,
  buttonClassName,
  emptyText = 'No matches found',
}: {
  value: number | string | null | undefined;
  onChange: (value: number | string | null, option: SelectOption | null) => void;
  options: SelectOption[];
  placeholder?: string;
  searchPlaceholder?: string;
  disabled?: boolean;
  clearable?: boolean;
  className?: string;
  buttonClassName?: string;
  emptyText?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const selected = useMemo(() => options.find((o) => String(o.value) === String(value)) || null, [options, value]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((o) => `${o.label} ${o.sublabel || ''} ${o.meta || ''}`.toLowerCase().includes(q));
  }, [options, query]);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    const t = window.setTimeout(() => inputRef.current?.focus(), 30);
    return () => { document.removeEventListener('mousedown', onDoc); window.clearTimeout(t); };
  }, [open]);

  useEffect(() => { if (!open) setQuery(''); }, [open]);

  const pick = (opt: SelectOption | null) => {
    onChange(opt ? opt.value : null, opt);
    setOpen(false);
  };

  return (
    <div className={cn('relative', className)} ref={ref}>
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
        className={cn(
          'flex h-10 w-full items-center justify-between gap-2 rounded-xl border border-ink-200 bg-white px-3 text-left text-sm transition focus-ring disabled:cursor-not-allowed disabled:bg-ink-50',
          open && 'border-brand-500 ring-4 ring-brand-500/10',
          buttonClassName,
        )}
      >
        <span className={cn('min-w-0 flex-1 truncate', selected ? 'text-ink-900' : 'text-ink-400')}>
          {selected ? selected.label : placeholder}
          {selected?.sublabel && <span className="ml-1.5 text-xs text-ink-400">{selected.sublabel}</span>}
        </span>
        <span className="flex shrink-0 items-center gap-0.5">
          {clearable && selected && (
            <span
              role="button"
              tabIndex={0}
              onClick={(e) => { e.stopPropagation(); pick(null); }}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.stopPropagation(); pick(null); } }}
              className="rounded p-0.5 text-ink-400 hover:bg-ink-100 hover:text-ink-700"
              aria-label="Clear selection"
            >
              <X size={13} />
            </span>
          )}
          <ChevronDown size={15} className={cn('text-ink-400 transition', open && 'rotate-180')} />
        </span>
      </button>

      {open && (
        <div className="absolute left-0 right-0 z-50 mt-1.5 overflow-hidden rounded-xl border border-ink-100 bg-white shadow-pop">
          <div className="relative border-b border-ink-100 p-2">
            <Search className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-400" size={14} />
            <input
              ref={inputRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={searchPlaceholder}
              className="h-8 w-full rounded-lg border border-ink-200 bg-ink-50/50 pl-8 pr-2 text-[13px] outline-none focus:border-brand-400"
            />
          </div>
          <div className="max-h-64 overflow-y-auto p-1">
            {filtered.length === 0 ? (
              <p className="px-3 py-6 text-center text-xs text-ink-400">{emptyText}</p>
            ) : filtered.map((opt) => {
              const isSelected = String(opt.value) === String(value);
              return (
                <button
                  key={String(opt.value)}
                  type="button"
                  disabled={opt.disabled}
                  onClick={() => pick(opt)}
                  className={cn(
                    'flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left transition disabled:opacity-40',
                    isSelected ? 'bg-brand-50' : 'hover:bg-ink-50',
                  )}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-medium text-ink-800">{opt.label}</span>
                    {(opt.sublabel || opt.meta) && (
                      <span className="block truncate text-[11px] text-ink-400">{[opt.sublabel, opt.meta].filter(Boolean).join(' · ')}</span>
                    )}
                  </span>
                  {isSelected && <Check size={14} className="shrink-0 text-brand-600" />}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
