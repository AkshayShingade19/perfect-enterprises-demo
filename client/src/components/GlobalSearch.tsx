import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Command, Loader2, Search, X } from 'lucide-react';
import { api } from '../lib/api';
import { cn, Kbd } from './ui';

interface SearchItem { id: number; title: string; subtitle: string; meta: string; href: string; badge?: string }
interface SearchGroup { type: string; label: string; items: SearchItem[] }

export function GlobalSearch({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [query, setQuery] = useState('');
  const [groups, setGroups] = useState<SearchGroup[]>([]);
  const [loading, setLoading] = useState(false);
  const [active, setActive] = useState(0);
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);

  const flat = useMemo(() => groups.flatMap((g) => g.items), [groups]);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setGroups([]);
    setActive(0);
    const t = window.setTimeout(() => inputRef.current?.focus(), 40);
    return () => window.clearTimeout(t);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const q = query.trim();
    if (q.length < 2) { setGroups([]); setLoading(false); return; }
    setLoading(true);
    const controller = new AbortController();
    const t = window.setTimeout(async () => {
      try {
        const data = await api.get<{ groups: SearchGroup[] }>('/search', { q }, { signal: controller.signal });
        setGroups(data.groups || []);
        setActive(0);
      } catch { /* ignore */ }
      finally { setLoading(false); }
    }, 220);
    return () => { controller.abort(); window.clearTimeout(t); };
  }, [query, open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowDown') { e.preventDefault(); setActive((i) => Math.min(flat.length - 1, i + 1)); }
      if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => Math.max(0, i - 1)); }
      if (e.key === 'Enter' && flat[active]) { navigate(flat[active].href); onClose(); }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, flat, active, navigate, onClose]);

  if (!open) return null;

  let index = -1;
  return (
    <div className="fixed inset-0 z-[95] flex items-start justify-center px-4 pt-[10vh] no-print">
      <div className="absolute inset-0 animate-fade-in bg-ink-950/45 backdrop-blur-[2px]" onClick={onClose} />
      <div className="relative w-full max-w-2xl animate-slide-up overflow-hidden rounded-2xl bg-white shadow-pop">
        <div className="flex items-center gap-3 border-b border-ink-100 px-4 py-3">
          <Search size={18} className="text-ink-400" />
          <input ref={inputRef} value={query} onChange={(e) => setQuery(e.target.value)}
            placeholder="Search invoices, customers, products, suppliers, payments…"
            className="h-8 flex-1 border-0 bg-transparent text-sm outline-none placeholder:text-ink-400" />
          {loading ? <Loader2 size={16} className="animate-spin text-ink-400" /> : query && <button onClick={() => setQuery('')} className="rounded p-1 text-ink-400 hover:bg-ink-100"><X size={14} /></button>}
          <button onClick={onClose} className="rounded-lg p-1 text-ink-400 hover:bg-ink-100"><X size={16} /></button>
        </div>
        <div className="max-h-[56vh] overflow-y-auto p-2">
          {query.trim().length < 2 ? (
            <div className="px-3 py-10 text-center">
              <div className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-2xl bg-ink-50 text-ink-400"><Command size={22} /></div>
              <p className="text-sm font-semibold text-ink-700">Search everything</p>
              <p className="mt-1 text-xs text-ink-400">Find a customer, product, invoice number or payment reference. Type at least 2 characters.</p>
              <div className="mt-4 flex flex-wrap justify-center gap-2 text-ink-400">
                <span className="flex items-center gap-1 text-xs"><Kbd>↑</Kbd><Kbd>↓</Kbd> navigate</span>
                <span className="flex items-center gap-1 text-xs"><Kbd>↵</Kbd> open</span>
                <span className="flex items-center gap-1 text-xs"><Kbd>esc</Kbd> close</span>
              </div>
            </div>
          ) : groups.length === 0 && !loading ? (
            <div className="px-3 py-10 text-center text-sm text-ink-400">No matches for “{query}”.</div>
          ) : groups.map((group) => (
            <div key={group.type} className="mb-1">
              <p className="px-3 pb-1 pt-2 text-[10px] font-bold uppercase tracking-wider text-ink-400">{group.label}</p>
              {group.items.map((item) => {
                index++;
                const isActive = index === active;
                return (
                  <button key={`${group.type}-${item.id}`} onMouseEnter={() => setActive(flat.indexOf(item))}
                    onClick={() => { navigate(item.href); onClose(); }}
                    className={cn('flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition', isActive ? 'bg-brand-50' : 'hover:bg-ink-50')}>
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-ink-100 text-[11px] font-bold uppercase text-ink-500">{group.label.slice(0, 2)}</span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2">
                        <span className="truncate text-sm font-semibold text-ink-800">{item.title}</span>
                        {item.badge && <span className="rounded-full bg-ink-100 px-1.5 py-0.5 text-[9px] font-semibold uppercase text-ink-500">{item.badge}</span>}
                      </span>
                      <span className="block truncate text-xs text-ink-400">{item.subtitle} · {item.meta}</span>
                    </span>
                    <ArrowRight size={14} className={cn('shrink-0', isActive ? 'text-brand-600' : 'text-ink-300')} />
                  </button>
                );
              })}
            </div>
          ))}
        </div>
        <div className="flex items-center justify-between border-t border-ink-100 bg-ink-50/50 px-4 py-2 text-[11px] text-ink-400">
          <span>Global search</span>
          <span className="flex items-center gap-1"><Kbd>esc</Kbd> to close</span>
        </div>
      </div>
    </div>
  );
}
