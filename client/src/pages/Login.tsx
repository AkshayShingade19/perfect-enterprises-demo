import { FormEvent, useEffect, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Eye, EyeOff, LockKeyhole, Mail, ShieldCheck, Sparkles, TrendingUp, Boxes, ReceiptText } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { getErrorMessage } from '../lib/api';
import { BrandMark } from '../components/AppShell';
import { Button, Field, Input } from '../components/ui';

export default function Login() {
  const { user, loading, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation() as { state?: { from?: string } };
  const [email, setEmail] = useState('admin@perfectenterprises.in');
  const [password, setPassword] = useState('Admin@12345');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => { document.title = 'Sign in · Perfect Enterprises'; }, []);

  if (!loading && user) return <Navigate to={location.state?.from || '/dashboard'} replace />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (!email.trim() || !password) { setError('Enter your email and password.'); return; }
    setBusy(true);
    try {
      await login(email.trim(), password);
      navigate(location.state?.from || '/dashboard', { replace: true });
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid min-h-screen bg-canvas lg:grid-cols-[1.05fr_1fr]">
      {/* Brand panel */}
      <div className="relative hidden overflow-hidden bg-ink-950 p-12 text-white lg:flex lg:flex-col">
        <div className="pointer-events-none absolute -right-24 -top-24 h-96 w-96 rounded-full bg-brand-600/30 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-32 -left-16 h-96 w-96 rounded-full bg-brand-500/20 blur-3xl" />
        <div className="relative flex items-center gap-3">
          <BrandMark size="lg" />
          <div>
            <p className="text-lg font-bold leading-tight">PERFECT ENTERPRISES</p>
            <p className="text-xs font-medium uppercase tracking-[0.18em] text-brand-200/80">Business Management Suite</p>
          </div>
        </div>

        <div className="relative mt-auto max-w-lg">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-[11px] font-semibold text-brand-100">
            <Sparkles size={13} /> Built for automobile component businesses
          </span>
          <h1 className="mt-5 text-4xl font-bold leading-[1.15] tracking-tight">
            Run billing, inventory &amp; GST<br />from one calm workspace.
          </h1>
          <p className="mt-4 text-sm leading-relaxed text-ink-200/80">
            Issue GST-compliant invoices, track every stock movement, record payments and purchases, and close your books with confidence — without spreadsheets.
          </p>

          <div className="mt-8 grid gap-3 sm:grid-cols-3">
            {[
              { icon: ReceiptText, title: 'GST Billing', desc: 'CGST/SGST & IGST' },
              { icon: Boxes, title: 'Inventory', desc: 'Weighted-average cost' },
              { icon: TrendingUp, title: 'Insights', desc: 'Live dashboards' },
            ].map((f) => (
              <div key={f.title} className="rounded-2xl border border-white/10 bg-white/[0.06] p-3.5">
                <f.icon size={18} className="text-brand-300" />
                <p className="mt-2 text-[13px] font-semibold">{f.title}</p>
                <p className="text-[11px] text-ink-200/60">{f.desc}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="relative mt-auto flex items-center gap-2 pt-10 text-[11px] text-ink-300/60">
          <ShieldCheck size={14} /> Role-based access · Audit trail · Daily backups
        </div>
      </div>

      {/* Form panel */}
      <div className="flex items-center justify-center px-5 py-10 sm:px-10">
        <div className="w-full max-w-[400px]">
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <BrandMark />
            <div>
              <p className="text-sm font-bold leading-tight text-ink-900">PERFECT ENTERPRISES</p>
              <p className="text-[10px] font-semibold uppercase tracking-widest text-ink-400">Business Suite</p>
            </div>
          </div>

          <h2 className="text-2xl font-bold tracking-tight text-ink-900">Welcome back</h2>
          <p className="mt-1 text-sm text-ink-500">Sign in to continue to your workspace.</p>

          <form onSubmit={submit} className="mt-7 space-y-4">
            <Field label="Email address" required>
              <div className="relative">
                <Mail className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" size={16} />
                <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.in" className="pl-9" autoComplete="username" />
              </div>
            </Field>

            <Field label="Password" required>
              <div className="relative">
                <LockKeyhole className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" size={16} />
                <Input type={show ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" className="pl-9 pr-10" autoComplete="current-password" />
                <button type="button" onClick={() => setShow((v) => !v)} className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-ink-400 hover:bg-ink-100" aria-label={show ? 'Hide password' : 'Show password'}>
                  {show ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </Field>

            {error && <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs font-medium text-rose-700">{error}</div>}

            <Button type="submit" variant="primary" size="lg" loading={busy} className="w-full">Sign in</Button>
          </form>

          <div className="mt-6 rounded-xl border border-ink-200 bg-white p-3.5">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-400">Demo credentials</p>
            <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-xs text-ink-600">
              <span><span className="font-semibold text-ink-800">admin@perfectenterprises.in</span></span>
              <span className="font-mono text-ink-500">Admin@12345</span>
            </div>
          </div>

          <p className="mt-8 text-center text-[11px] leading-relaxed text-ink-400">
            Protected by role-based permissions and a complete audit trail.<br />© {new Date().getFullYear()} Perfect Enterprises · Pune, Maharashtra
          </p>
        </div>
      </div>
    </div>
  );
}
