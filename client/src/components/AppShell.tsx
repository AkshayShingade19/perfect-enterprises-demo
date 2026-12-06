import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard, ReceiptText, FileText, TrendingUp, Wallet, RotateCcw, Package, Boxes, Factory,
  ShoppingCart, Truck, Users, IndianRupee, BarChart3, Landmark, Settings as SettingsIcon, ShieldCheck,
  ScrollText, DatabaseBackup, Search, Menu, X, LogOut, KeyRound, ChevronDown, Command, Plus, BellRing,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { api, getErrorMessage } from '../lib/api';
import { cn, Modal, Field, Input, Button, PageLoader } from './ui';
import { GlobalSearch } from './GlobalSearch';
import { Notifications } from './Notifications';

interface NavItem { to: string; label: string; icon: typeof LayoutDashboard; perms: string[]; end?: boolean }
interface NavGroup { label: string; items: NavItem[] }

const NAV: NavGroup[] = [
  {
    label: 'Overview',
    items: [
      { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, perms: ['dashboard.view'] },
    ],
  },
  {
    label: 'Sales',
    items: [
      { to: '/billing/new', label: 'New Billing', icon: ReceiptText, perms: ['invoices.write'] },
      { to: '/invoices', label: 'Invoices', icon: FileText, perms: ['invoices.view'] },
      { to: '/sales', label: 'Sales Register', icon: TrendingUp, perms: ['invoices.view', 'reports.view'] },
      { to: '/payments', label: 'Payments', icon: Wallet, perms: ['payments.view'] },
      { to: '/returns', label: 'Returns & Notes', icon: RotateCcw, perms: ['invoices.view', 'purchases.view'] },
    ],
  },
  {
    label: 'Inventory',
    items: [
      { to: '/products', label: 'Products', icon: Package, perms: ['products.view'] },
      { to: '/inventory', label: 'Inventory', icon: Boxes, perms: ['inventory.view'] },
      { to: '/manufacturing', label: 'Manufacturing', icon: Factory, perms: ['manufacturing.view'] },
    ],
  },
  {
    label: 'Purchasing',
    items: [
      { to: '/purchases', label: 'Purchases', icon: ShoppingCart, perms: ['purchases.view'] },
      { to: '/suppliers', label: 'Suppliers', icon: Truck, perms: ['suppliers.view'] },
    ],
  },
  {
    label: 'Contacts',
    items: [
      { to: '/customers', label: 'Customers', icon: Users, perms: ['customers.view'] },
    ],
  },
  {
    label: 'Finance',
    items: [
      { to: '/expenses', label: 'Expenses', icon: IndianRupee, perms: ['expenses.view'] },
      { to: '/reports', label: 'Reports', icon: BarChart3, perms: ['reports.view'] },
      { to: '/gst', label: 'GST Management', icon: Landmark, perms: ['gst.view', 'reports.view'] },
    ],
  },
  {
    label: 'Administration',
    items: [
      { to: '/settings', label: 'Settings', icon: SettingsIcon, perms: ['settings.view'] },
      { to: '/users', label: 'Users & Roles', icon: ShieldCheck, perms: ['users.manage'] },
      { to: '/audit', label: 'Audit Log', icon: ScrollText, perms: ['audit.view'] },
      { to: '/backups', label: 'Backups', icon: DatabaseBackup, perms: ['backup.manage'] },
    ],
  },
];

const ROLE_LABELS: Record<string, string> = {
  admin: 'Administrator', owner: 'Owner', accountant: 'Accountant',
  billing_operator: 'Billing Operator', inventory_manager: 'Inventory Manager',
};

export function BrandMark({ size = 'md' }: { size?: 'sm' | 'md' | 'lg' }) {
  const dim = size === 'lg' ? 'h-12 w-12 text-lg' : size === 'sm' ? 'h-8 w-8 text-xs' : 'h-9 w-9 text-sm';
  return (
    <span className={cn('grid shrink-0 place-items-center rounded-xl bg-gradient-to-br from-brand-500 to-brand-700 font-extrabold tracking-tight text-white shadow-sm', dim)}>
      PE
    </span>
  );
}

export function AppShell() {
  const { user, company, logout, hasPerm } = useAuth();
  const { success, error } = useToast();
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [pwOpen, setPwOpen] = useState(false);
  const profileRef = useRef<HTMLDivElement>(null);

  const groups = useMemo(
    () => NAV.map((g) => ({ ...g, items: g.items.filter((i) => hasPerm(...i.perms)) })).filter((g) => g.items.length),
    [hasPerm],
  );

  useEffect(() => {
    setMobileOpen(false);
    setProfileOpen(false);
    document.title = 'PERFECT ENTERPRISES · ERP';
  }, [location.pathname]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (!profileOpen) return;
    const onDoc = (e: MouseEvent) => { if (profileRef.current && !profileRef.current.contains(e.target as Node)) setProfileOpen(false); };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [profileOpen]);

  const today = new Date().toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });
  const initials = (user?.name || 'PE').split(/\s+/).slice(0, 2).map((s) => s[0]).join('').toUpperCase();

  const doLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  return (
    <div className="min-h-screen bg-canvas">
      {/* Mobile overlay */}
      {mobileOpen && <div className="fixed inset-0 z-40 bg-ink-950/40 backdrop-blur-[1px] lg:hidden" onClick={() => setMobileOpen(false)} />}

      {/* Sidebar */}
      <aside className={cn(
        'fixed inset-y-0 left-0 z-50 flex h-screen h-[100dvh] w-[min(84vw,264px)] flex-col overscroll-contain border-r border-ink-100 bg-white transition-transform duration-200 lg:translate-x-0',
        mobileOpen ? 'translate-x-0' : '-translate-x-full',
      )} id="app-navigation" aria-label="Main navigation">
        <div className="flex h-16 items-center justify-between border-b border-ink-100 px-4">
          <NavLink to="/dashboard" className="flex min-w-0 items-center gap-2.5">
            <BrandMark />
            <span className="min-w-0">
              <span className="block truncate text-[13px] font-bold leading-tight text-ink-900">{company?.name || 'PERFECT ENTERPRISES'}</span>
              <span className="block text-[10px] font-medium uppercase tracking-wider text-ink-400">Business Suite</span>
            </span>
          </NavLink>
          <button onClick={() => setMobileOpen(false)} className="rounded-lg p-1.5 text-ink-400 hover:bg-ink-50 lg:hidden" aria-label="Close menu">
            <X size={18} />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4">
          {groups.map((group) => (
            <div key={group.label} className="mb-5">
              <p className="mb-1.5 px-2.5 text-[10px] font-bold uppercase tracking-[0.12em] text-ink-400">{group.label}</p>
              <div className="space-y-0.5">
                {group.items.map((item) => (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.end}
                    className={({ isActive }) => cn(
                      'group flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-[13px] font-medium transition',
                      isActive ? 'bg-brand-50 text-brand-700' : 'text-ink-600 hover:bg-ink-50 hover:text-ink-900',
                    )}
                  >
                    {({ isActive }) => (
                      <>
                        <item.icon size={17} className={cn('shrink-0', isActive ? 'text-brand-600' : 'text-ink-400 group-hover:text-ink-600')} />
                        <span className="truncate">{item.label}</span>
                      </>
                    )}
                  </NavLink>
                ))}
              </div>
            </div>
          ))}
        </nav>

        <div className="border-t border-ink-100 p-3">
          <NavLink to="/billing/new" className="flex items-center justify-center gap-2 rounded-xl bg-ink-900 px-3 py-2.5 text-[13px] font-semibold text-white transition hover:bg-ink-800">
            <Plus size={16} /> New Invoice
          </NavLink>
          <p className="mt-2 px-1 text-center text-[10px] text-ink-400">v1.0 · {company?.gstin || 'GST ready'}</p>
        </div>
      </aside>

      {/* Main */}
      <div className="lg:pl-[264px]">
        <header className="sticky top-0 z-30 flex h-16 items-center gap-2 border-b border-ink-100 bg-white/85 px-3 backdrop-blur sm:px-5">
          <button onClick={() => setMobileOpen(true)} className="grid h-10 w-10 shrink-0 place-items-center rounded-xl text-ink-500 hover:bg-ink-50 lg:hidden" aria-label="Open menu" aria-expanded={mobileOpen} aria-controls="app-navigation">
            <Menu size={20} />
          </button>

          <button onClick={() => setSearchOpen(true)}
            className="group flex h-10 min-w-0 max-w-[420px] flex-1 items-center gap-2 rounded-xl border border-ink-200 bg-ink-50/60 px-2.5 text-left text-[13px] text-ink-400 transition hover:border-ink-300 hover:bg-white sm:px-3">
            <Search size={15} />
            <span className="flex-1 truncate">Search invoices, customers, products…</span>
            <span className="hidden items-center gap-0.5 rounded-md border border-ink-200 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-ink-400 sm:flex">
              <Command size={10} />K
            </span>
          </button>

          <div className="ml-auto flex items-center gap-1.5 sm:gap-2.5">
            <span className="hidden items-center gap-1.5 rounded-xl border border-ink-100 bg-ink-50/60 px-2.5 py-1.5 text-[11px] font-medium text-ink-500 xl:flex">
              <BellRing size={13} className="text-ink-400" /> {today}
            </span>
            <Notifications />

            <div className="relative" ref={profileRef}>
              <button onClick={() => setProfileOpen((v) => !v)} className="flex items-center gap-2 rounded-xl border border-ink-200 bg-white p-1 pr-2 transition hover:bg-ink-50">
                <span className="grid h-7 w-7 place-items-center rounded-lg bg-gradient-to-br from-ink-700 to-ink-900 text-[11px] font-bold text-white">{initials}</span>
                <span className="hidden text-left sm:block">
                  <span className="block max-w-[120px] truncate text-[12px] font-semibold leading-tight text-ink-800">{user?.name}</span>
                  <span className="block text-[10px] text-ink-400">{ROLE_LABELS[user?.role || ''] || user?.role}</span>
                </span>
                <ChevronDown size={14} className="text-ink-400" />
              </button>

              {profileOpen && (
                <div className="absolute right-0 z-50 mt-2 w-60 animate-scale-in overflow-hidden rounded-2xl border border-ink-100 bg-white shadow-pop">
                  <div className="border-b border-ink-100 px-4 py-3">
                    <p className="truncate text-sm font-bold text-ink-900">{user?.name}</p>
                    <p className="truncate text-xs text-ink-400">{user?.email}</p>
                    <span className="mt-1.5 inline-flex rounded-full bg-brand-50 px-2 py-0.5 text-[10px] font-semibold text-brand-700">{ROLE_LABELS[user?.role || ''] || user?.role}</span>
                  </div>
                  <div className="p-1.5">
                    <button onClick={() => { setProfileOpen(false); setPwOpen(true); }} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-[13px] font-medium text-ink-600 hover:bg-ink-50">
                      <KeyRound size={15} className="text-ink-400" /> Change password
                    </button>
                    {hasPerm('settings.view') && (
                      <button onClick={() => { setProfileOpen(false); navigate('/settings'); }} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-[13px] font-medium text-ink-600 hover:bg-ink-50">
                        <SettingsIcon size={15} className="text-ink-400" /> Company settings
                      </button>
                    )}
                    <button onClick={() => void doLogout()} className="mt-0.5 flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-[13px] font-medium text-rose-600 hover:bg-rose-50">
                      <LogOut size={15} /> Sign out
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="mx-auto min-w-0 w-full max-w-[1500px] px-3 py-4 sm:px-5 sm:py-5 lg:px-7">
          <Suspense fallback={<div className="py-24"><PageLoader /></div>}>
            <Outlet />
          </Suspense>
        </main>
      </div>

      <GlobalSearch open={searchOpen} onClose={() => setSearchOpen(false)} />
      <ChangePasswordModal open={pwOpen} onClose={() => setPwOpen(false)} onDone={() => success('Password changed', 'Use your new password the next time you sign in.')} onError={(m) => error('Could not change password', m)} />
    </div>
  );
}

function ChangePasswordModal({ open, onClose, onDone, onError }: { open: boolean; onClose: () => void; onDone: () => void; onError: (m: string) => void }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [localError, setLocalError] = useState('');

  useEffect(() => {
    if (open) { setCurrent(''); setNext(''); setConfirm(''); setLocalError(''); }
  }, [open]);

  const submit = async () => {
    setLocalError('');
    if (next.length < 8) { setLocalError('New password must be at least 8 characters.'); return; }
    if (!/[A-Za-z]/.test(next) || !/[0-9]/.test(next)) { setLocalError('New password must contain letters and numbers.'); return; }
    if (next !== confirm) { setLocalError('Passwords do not match.'); return; }
    setBusy(true);
    try {
      await api.post('/auth/change-password', { current_password: current, new_password: next });
      onDone();
      onClose();
    } catch (e) {
      onError(getErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Change password" subtitle="Choose a strong password you have not used before."
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} onClick={() => void submit()}>Update password</Button></>}>
      <div className="space-y-4">
        <Field label="Current password" required><Input type="password" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" /></Field>
        <Field label="New password" required hint="At least 8 characters, including a letter and a number."><Input type="password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" /></Field>
        <Field label="Confirm new password" required error={localError}><Input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" /></Field>
      </div>
    </Modal>
  );
}
