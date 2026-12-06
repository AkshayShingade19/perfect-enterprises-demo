import { createContext, useCallback, useContext, useMemo, useRef, useState, ReactNode } from 'react';
import { CheckCircle2, AlertTriangle, Info, X, XCircle } from 'lucide-react';
import { cn } from '../components/ui';

export type ToastTone = 'success' | 'error' | 'warning' | 'info';
export interface Toast {
  id: number;
  title: string;
  message?: string;
  tone: ToastTone;
}

interface ToastValue {
  toast: (input: { title: string; message?: string; tone?: ToastTone }) => void;
  success: (title: string, message?: string) => void;
  error: (title: string, message?: string) => void;
  info: (title: string, message?: string) => void;
}

const ToastContext = createContext<ToastValue | null>(null);

const ICONS: Record<ToastTone, typeof Info> = {
  success: CheckCircle2, error: XCircle, warning: AlertTriangle, info: Info,
};
const TONES: Record<ToastTone, string> = {
  success: 'text-emerald-600 bg-emerald-50 border-emerald-200',
  error: 'text-rose-600 bg-rose-50 border-rose-200',
  warning: 'text-amber-600 bg-amber-50 border-amber-200',
  info: 'text-brand-600 bg-brand-50 border-brand-200',
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const seq = useRef(1);

  const dismiss = useCallback((id: number) => setToasts((list) => list.filter((t) => t.id !== id)), []);

  const toast = useCallback((input: { title: string; message?: string; tone?: ToastTone }) => {
    const id = seq.current++;
    const item: Toast = { id, title: input.title, message: input.message, tone: input.tone || 'info' };
    setToasts((list) => [...list.slice(-4), item]);
    window.setTimeout(() => dismiss(id), 5200);
  }, [dismiss]);

  const value = useMemo<ToastValue>(() => ({
    toast,
    success: (title, message) => toast({ title, message, tone: 'success' }),
    error: (title, message) => toast({ title, message, tone: 'error' }),
    info: (title, message) => toast({ title, message, tone: 'info' }),
  }), [toast]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="fixed z-[100] right-4 top-4 flex w-[min(92vw,380px)] flex-col gap-2 no-print">
        {toasts.map((t) => {
          const Icon = ICONS[t.tone];
          return (
            <div key={t.id} className="animate-slide-up rounded-2xl border border-ink-100 bg-white p-3.5 shadow-pop">
              <div className="flex gap-3">
                <span className={cn('mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-xl border', TONES[t.tone])}>
                  <Icon className="h-4.5 w-4.5" size={18} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-ink-900">{t.title}</p>
                  {t.message && <p className="mt-0.5 text-xs leading-relaxed text-ink-500">{t.message}</p>}
                </div>
                <button onClick={() => dismiss(t.id)} className="rounded-lg p-1 text-ink-400 hover:bg-ink-50 hover:text-ink-600" aria-label="Dismiss">
                  <X size={14} />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastValue {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside ToastProvider');
  return ctx;
}
