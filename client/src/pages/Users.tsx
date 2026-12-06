import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check, Eye, EyeOff, KeyRound, Lock, Minus, Pencil, Plus, RefreshCw, Shield, ShieldCheck,
  UserCheck, Users as UsersIcon, UserX,
} from 'lucide-react';
import { api, getErrorMessage } from '../lib/api';
import { useToast } from '../context/ToastContext';
import { useAuth } from '../context/AuthContext';
import { Role } from '../lib/types';
import { formatDate, formatDateTime } from '../lib/format';
import {
  Badge, Button, Card, Checkbox, ConfirmDialog, DataTable, EmptyState, Field, Input, Modal,
  PageHeader, PageLoader, SearchInput, SectionCard, Select, StatCard, Tabs,
} from '../components/ui';

interface UserRow {
  id: number;
  name: string;
  email: string;
  role: Role;
  phone?: string | null;
  active: number;
  created_at: string;
  last_login_at?: string | null;
}

interface RolePermissions {
  role: Role;
  label: string;
  permissions: string[];
}

const ROLE_META: Record<Role, { description: string; tone: 'blue' | 'green' | 'amber' | 'gray' | 'violet' }> = {
  admin: { description: 'Full access including users, settings, audit trail and backups.', tone: 'violet' },
  owner: { description: 'Business owner oversight with full access to every module.', tone: 'blue' },
  accountant: { description: 'Sales, purchases, payments, expenses, GST and financial reports.', tone: 'green' },
  billing_operator: { description: 'Create invoices, manage customers and receive payments.', tone: 'amber' },
  inventory_manager: { description: 'Products, stock, suppliers, purchases and manufacturing.', tone: 'gray' },
};

const GROUP_LABELS: Record<string, string> = {
  dashboard: 'Dashboard', invoices: 'Sales & billing', purchases: 'Purchases', products: 'Products',
  inventory: 'Inventory', customers: 'Customers', suppliers: 'Suppliers', payments: 'Payments',
  expenses: 'Expenses', reports: 'Reports', gst: 'GST', manufacturing: 'Manufacturing',
  settings: 'Settings', users: 'Users & security', audit: 'Audit trail', backup: 'Backups',
};

const PERM_LABELS: Record<string, string> = {
  'dashboard.view': 'View dashboard',
  'invoices.view': 'View invoices', 'invoices.write': 'Create & edit invoices', 'invoices.cancel': 'Cancel invoices', 'invoices.amend': 'Amend finalized invoices',
  'purchases.view': 'View purchases', 'purchases.write': 'Create & edit purchases', 'purchases.cancel': 'Cancel purchases',
  'products.view': 'View products', 'products.write': 'Manage products & price lists',
  'inventory.view': 'View stock & movements', 'inventory.write': 'Adjust stock & transfers',
  'customers.view': 'View customers', 'customers.write': 'Manage customers',
  'suppliers.view': 'View suppliers', 'suppliers.write': 'Manage suppliers',
  'payments.view': 'View payments', 'payments.write': 'Record & void payments',
  'expenses.view': 'View expenses', 'expenses.write': 'Record & void expenses',
  'reports.view': 'View reports', 'gst.view': 'View GST management',
  'manufacturing.view': 'View production', 'manufacturing.write': 'Manage BOMs & production',
  'settings.view': 'View settings', 'settings.write': 'Change settings',
  'users.manage': 'Manage users & roles', 'audit.view': 'View audit trail', 'backup.manage': 'Create & restore backups',
};

const GROUP_ORDER = ['dashboard', 'invoices', 'purchases', 'products', 'inventory', 'customers', 'suppliers', 'payments', 'expenses', 'reports', 'gst', 'manufacturing', 'settings', 'users', 'audit', 'backup'];

function roleTone(role: Role) {
  return ROLE_META[role]?.tone || 'gray';
}

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase() || '').join('') || '?';
}

const AVATAR_TONES = ['bg-brand-100 text-brand-700', 'bg-emerald-100 text-emerald-700', 'bg-amber-100 text-amber-700', 'bg-violet-100 text-violet-700', 'bg-rose-100 text-rose-700'];

export default function Users() {
  const { user: me, hasPerm } = useAuth();
  const { success, error } = useToast();
  const canManage = hasPerm('users.manage');

  const [tab, setTab] = useState('users');
  const [users, setUsers] = useState<UserRow[]>([]);
  const [roles, setRoles] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');

  const [rolePerms, setRolePerms] = useState<RolePermissions[]>([]);
  const [permsLoading, setPermsLoading] = useState(false);
  const [permsLoaded, setPermsLoaded] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<UserRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ name: '', email: '', phone: '', role: 'billing_operator' as Role, password: '', active: true });
  const [showPassword, setShowPassword] = useState(false);

  const [resetTarget, setResetTarget] = useState<UserRow | null>(null);
  const [resetPassword, setResetPassword] = useState('');
  const [resetShow, setResetShow] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);

  const [toggleTarget, setToggleTarget] = useState<UserRow | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get<{ users: UserRow[]; roles: Record<string, string> }>('/users');
      setUsers(res.users);
      setRoles(res.roles || {});
    } catch (e) {
      error('Could not load users', getErrorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [error]);

  const loadPermissions = useCallback(async () => {
    setPermsLoading(true);
    try {
      const res = await api.get<{ roles: RolePermissions[] }>('/users/roles/permissions');
      setRolePerms(res.roles);
    } catch (e) {
      error('Could not load role permissions', getErrorMessage(e));
    } finally {
      setPermsLoading(false);
      setPermsLoaded(true);
    }
  }, [error]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (tab === 'roles' && !permsLoaded) void loadPermissions();
  }, [tab, permsLoaded, loadPermissions]);

  const filtered = useMemo(() => users.filter((u) => {
    if (roleFilter !== 'all' && u.role !== roleFilter) return false;
    if (statusFilter === 'active' && !u.active) return false;
    if (statusFilter === 'inactive' && u.active) return false;
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    return u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q) || (u.phone || '').toLowerCase().includes(q);
  }), [users, roleFilter, statusFilter, search]);

  const stats = useMemo(() => ({
    total: users.length,
    active: users.filter((u) => u.active).length,
    admins: users.filter((u) => u.active && (u.role === 'admin' || u.role === 'owner')).length,
    never: users.filter((u) => !u.last_login_at).length,
  }), [users]);

  const openNew = () => {
    setEditing(null);
    setForm({ name: '', email: '', phone: '', role: 'billing_operator', password: '', active: true });
    setShowPassword(false);
    setModalOpen(true);
  };

  const openEdit = (u: UserRow) => {
    setEditing(u);
    setForm({ name: u.name, email: u.email, phone: u.phone || '', role: u.role, password: '', active: !!u.active });
    setShowPassword(false);
    setModalOpen(true);
  };

  const save = async () => {
    if (form.name.trim().length < 2) { error('Enter the user’s full name'); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) { error('Enter a valid email address'); return; }
    if (!editing) {
      if (form.password.length < 8) { error('Password must be at least 8 characters'); return; }
      if (!/[A-Za-z]/.test(form.password) || !/[0-9]/.test(form.password)) { error('Password must contain letters and numbers'); return; }
    }
    setBusy(true);
    try {
      const body: Record<string, any> = {
        name: form.name.trim(), email: form.email.trim().toLowerCase(), phone: form.phone.trim() || null, role: form.role,
      };
      if (editing) {
        body.active = form.active;
        await api.patch(`/users/${editing.id}`, body);
        success('User updated', `${form.name.trim()} · ${roles[form.role] || form.role}`);
      } else {
        body.password = form.password;
        await api.post('/users', body);
        success('User created', `${form.name.trim()} can now sign in with the shared password.`);
      }
      setModalOpen(false);
      await load();
    } catch (e) {
      error('Could not save user', getErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const toggleActive = async () => {
    if (!toggleTarget) return;
    const next = !toggleTarget.active;
    try {
      await api.patch(`/users/${toggleTarget.id}`, { active: next });
      success(next ? 'User activated' : 'User deactivated', `${toggleTarget.name} ${next ? 'can sign in again.' : 'can no longer sign in.'}`);
      await load();
    } catch (e) {
      error(next ? 'Could not activate user' : 'Could not deactivate user', getErrorMessage(e));
    }
  };

  const doReset = async () => {
    if (!resetTarget) return;
    if (resetPassword.length < 8) { error('Password must be at least 8 characters'); return; }
    if (!/[A-Za-z]/.test(resetPassword) || !/[0-9]/.test(resetPassword)) { error('Password must contain letters and numbers'); return; }
    setResetBusy(true);
    try {
      await api.post(`/users/${resetTarget.id}/reset-password`, { password: resetPassword });
      success('Password reset', `Share the new password with ${resetTarget.name} securely.`);
      setResetTarget(null);
      setResetPassword('');
    } catch (e) {
      error('Could not reset password', getErrorMessage(e));
    } finally {
      setResetBusy(false);
    }
  };

  const grouped = useMemo(() => {
    const all = rolePerms.flatMap((r) => r.permissions);
    const unique = Array.from(new Set(all));
    const map = new Map<string, string[]>();
    for (const p of unique) {
      const group = p.split('.')[0];
      if (!map.has(group)) map.set(group, []);
      map.get(group)!.push(p);
    }
    return Array.from(map.entries()).sort((a, b) => {
      const ai = GROUP_ORDER.indexOf(a[0]);
      const bi = GROUP_ORDER.indexOf(b[0]);
      return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
    });
  }, [rolePerms]);

  if (!canManage) {
    return (
      <div>
        <PageHeader title="Users & security" subtitle="Manage team access and role permissions." />
        <Card className="p-8 text-center">
          <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-amber-50 text-amber-600"><Lock size={22} /></span>
          <p className="mt-3 text-sm font-semibold text-ink-900">You don’t have access to user management</p>
          <p className="mt-1 text-xs text-ink-400">Ask an administrator for the users.manage permission.</p>
        </Card>
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title="Users & security"
        subtitle="Control who can sign in, what they can do, and how their access is audited."
        actions={<>
          <Button size="sm" variant="secondary" loading={loading} onClick={() => void load()}><RefreshCw size={14} /> Refresh</Button>
          <Button size="sm" variant="primary" onClick={openNew}><Plus size={15} /> Add user</Button>
        </>}
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Team members" value={stats.total} sub="All accounts" icon={<UsersIcon size={18} />} />
        <StatCard label="Active users" value={stats.active} sub={`${stats.total - stats.active} inactive`} icon={<UserCheck size={18} />} tone="green" />
        <StatCard label="Administrators" value={stats.admins} sub="Admin / owner access" icon={<ShieldCheck size={18} />} tone="violet" />
        <StatCard label="Never signed in" value={stats.never} sub="Invite pending" icon={<KeyRound size={18} />} tone="amber" />
      </div>

      <div className="mt-4">
        <Tabs
          value={tab}
          onChange={setTab}
          items={[
            { key: 'users', label: 'Users', count: users.length },
            { key: 'roles', label: 'Roles & permissions' },
          ]}
        />
      </div>

      {tab === 'users' ? (
        <SectionCard
          className="mt-3"
          bodyClassName="p-0"
          title="User accounts"
          subtitle="Deactivated users keep their history but cannot sign in."
          actions={<div className="flex flex-wrap items-center gap-2">
            <SearchInput value={search} onChange={setSearch} placeholder="Search name, email or phone…" className="w-60" />
            <Select value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)} className="h-9 w-auto py-1.5 text-[13px]">
              <option value="all">All roles</option>
              {Object.entries(roles).map(([role, label]) => <option key={role} value={role}>{label}</option>)}
            </Select>
            <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="h-9 w-auto py-1.5 text-[13px]">
              <option value="all">All statuses</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </Select>
          </div>}
        >
          <DataTable
            rows={filtered}
            loading={loading}
            rowKey={(u) => u.id}
            onRowClick={openEdit}
            empty={<EmptyState title={users.length ? 'No users match these filters' : 'No users yet'}
              message={users.length ? 'Try a different search, role or status.' : 'Add your first team member to get started.'}
              action={<Button size="sm" variant="primary" onClick={openNew}><Plus size={14} /> Add user</Button>} />}
            columns={[
              {
                key: 'name', header: 'User', render: (u, i) => (
                  <div className="flex items-center gap-3">
                    <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-full text-[11px] font-bold ${AVATAR_TONES[i % AVATAR_TONES.length]}`}>{initials(u.name)}</span>
                    <div className="min-w-0">
                      <p className="flex items-center gap-1.5 font-semibold text-ink-900">
                        {u.name}
                        {me?.id === u.id && <span className="rounded-full bg-brand-50 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-brand-700">You</span>}
                      </p>
                      <p className="truncate text-[11px] text-ink-400">{u.email}</p>
                    </div>
                  </div>
                ),
              },
              { key: 'role', header: 'Role', render: (u) => <Badge tone={roleTone(u.role)}>{roles[u.role] || u.role}</Badge> },
              { key: 'phone', header: 'Phone', hideOnMobile: true, render: (u) => u.phone || <span className="text-ink-300">—</span> },
              {
                key: 'active', header: 'Status', align: 'center', render: (u) => (
                  <Badge tone={u.active ? 'green' : 'gray'} dot>{u.active ? 'Active' : 'Inactive'}</Badge>
                ),
              },
              { key: 'last_login_at', header: 'Last sign-in', hideOnMobile: true, render: (u) => u.last_login_at ? <span className="text-[12px] text-ink-600">{formatDateTime(u.last_login_at)}</span> : <span className="text-[11px] text-ink-300">Never</span> },
              { key: 'created_at', header: 'Added', hideOnMobile: true, render: (u) => <span className="text-[12px] text-ink-500">{formatDate(u.created_at)}</span> },
              {
                key: 'actions', header: '', align: 'right', render: (u) => (
                  <div className="flex justify-end gap-0.5" onClick={(e) => e.stopPropagation()}>
                    <button onClick={() => openEdit(u)} className="rounded-lg p-1.5 text-ink-400 hover:bg-ink-100 hover:text-ink-700" title="Edit user"><Pencil size={15} /></button>
                    <button onClick={() => { setResetTarget(u); setResetPassword(''); setResetShow(false); }} className="rounded-lg p-1.5 text-ink-400 hover:bg-ink-100 hover:text-ink-700" title="Reset password"><KeyRound size={15} /></button>
                    {u.active ? (
                      <button
                        onClick={() => setToggleTarget(u)}
                        disabled={me?.id === u.id}
                        className="rounded-lg p-1.5 text-rose-400 hover:bg-rose-50 hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-30"
                        title={me?.id === u.id ? 'You cannot deactivate your own account' : 'Deactivate user'}
                      >
                        <UserX size={15} />
                      </button>
                    ) : (
                      <button onClick={() => setToggleTarget(u)} className="rounded-lg p-1.5 text-emerald-500 hover:bg-emerald-50 hover:text-emerald-700" title="Activate user"><UserCheck size={15} /></button>
                    )}
                  </div>
                ),
              },
            ]}
          />
          <div className="border-t border-ink-100 px-4 py-2.5 text-[11px] text-ink-400">
            Showing <span className="font-semibold text-ink-600">{filtered.length}</span> of {users.length} user{users.length === 1 ? '' : 's'}.
          </div>
        </SectionCard>
      ) : (
        <div className="mt-3 space-y-4">
          {permsLoading && rolePerms.length === 0 ? <Card><PageLoader /></Card> : rolePerms.length === 0 ? (
            <Card className="p-8 text-center">
              <p className="text-sm font-semibold text-ink-900">Could not load role permissions</p>
              <p className="mt-1 text-xs text-ink-400">Check your connection and try again.</p>
              <Button size="sm" variant="secondary" className="mt-3" onClick={() => void loadPermissions()}><RefreshCw size={14} /> Retry</Button>
            </Card>
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
                {rolePerms.map((r) => (
                  <Card key={r.role} className="p-4">
                    <div className="flex items-start justify-between gap-2">
                      <span className={`grid h-9 w-9 place-items-center rounded-xl ${r.role === 'admin' || r.role === 'owner' ? 'bg-violet-50 text-violet-600' : 'bg-brand-50 text-brand-600'}`}>
                        {r.role === 'admin' || r.role === 'owner' ? <ShieldCheck size={17} /> : <Shield size={17} />}
                      </span>
                      <span className="rounded-full bg-ink-50 px-2 py-0.5 text-[10px] font-bold text-ink-500">{r.permissions.length} perms</span>
                    </div>
                    <p className="mt-2.5 text-sm font-bold text-ink-900">{r.label}</p>
                    <p className="mt-1 text-[11px] leading-relaxed text-ink-400">{ROLE_META[r.role]?.description}</p>
                  </Card>
                ))}
              </div>

              <SectionCard title="Permission matrix" subtitle="Read-only reference of what each role can do. Roles are fixed to keep access predictable.">
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[760px] border-collapse">
                    <thead>
                      <tr className="border-b border-ink-100">
                        <th className="th sticky left-0 bg-white text-left">Permission</th>
                        {rolePerms.map((r) => (
                          <th key={r.role} className="th text-center">
                            <span className="block text-[11px] font-bold text-ink-700">{r.label}</span>
                            <span className="block text-[9px] font-normal text-ink-400">{r.permissions.length} allowed</span>
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {grouped.map(([group, perms]) => (
                        <Fragment key={group}>
                          <tr className="bg-ink-50/60">
                            <td colSpan={rolePerms.length + 1} className="px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-ink-500">
                              {GROUP_LABELS[group] || group}
                            </td>
                          </tr>
                          {perms.map((p) => (
                            <tr key={p} className="border-b border-ink-50 last:border-0 hover:bg-brand-50/20">
                              <td className="td sticky left-0 bg-white">
                                <span className="text-[12px] text-ink-700">{PERM_LABELS[p] || p}</span>
                                <span className="ml-2 font-mono text-[9px] text-ink-300">{p}</span>
                              </td>
                              {rolePerms.map((r) => (
                                <td key={r.role} className="td text-center">
                                  {r.permissions.includes(p)
                                    ? <Check size={14} className="mx-auto text-emerald-500" />
                                    : <Minus size={14} className="mx-auto text-ink-200" />}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </Fragment>
                      ))}
                    </tbody>
                  </table>
                </div>
              </SectionCard>

              <div className="rounded-2xl border border-ink-100 bg-white px-4 py-3 text-[11px] leading-relaxed text-ink-400">
                <span className="font-semibold text-ink-600">Tip:</span> give billing operators only the permissions they need for day-to-day invoicing.
                Administrators and owners always retain full access, and the last active administrator cannot be deactivated.
              </div>
            </>
          )}
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Edit user' : 'Add user'}
        subtitle={editing ? editing.email : 'Create a new sign-in for a team member.'}
        footer={<>
          <Button variant="secondary" onClick={() => setModalOpen(false)}>Cancel</Button>
          <Button variant="primary" loading={busy} onClick={() => void save()}>{editing ? 'Save changes' : 'Create user'}</Button>
        </>}
      >
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Full name" required>
              <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Priya Deshmukh" autoFocus />
            </Field>
            <Field label="Email" required hint="Used to sign in">
              <Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="name@perfectenterprises.in" />
            </Field>
            <Field label="Phone">
              <Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="+91 …" />
            </Field>
            <Field label="Role" required>
              <Select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Role })}>
                {Object.entries(roles).map(([role, label]) => <option key={role} value={role}>{label}</option>)}
              </Select>
            </Field>
          </div>

          <div className="rounded-xl border border-brand-100 bg-brand-50/50 px-3.5 py-3">
            <p className="flex items-center gap-1.5 text-[12px] font-semibold text-brand-800"><Shield size={14} /> {roles[form.role] || form.role}</p>
            <p className="mt-1 text-[11px] leading-relaxed text-brand-700/80">{ROLE_META[form.role]?.description}</p>
          </div>

          {!editing ? (
            <Field label="Temporary password" required hint="At least 8 characters, including letters and numbers. Share it securely.">
              <div className="relative">
                <Input type={showPassword ? 'text' : 'password'} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} placeholder="Minimum 8 characters" className="pr-10" />
                <button type="button" onClick={() => setShowPassword((s) => !s)} className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-ink-400 hover:bg-ink-100" aria-label={showPassword ? 'Hide password' : 'Show password'}>
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </Field>
          ) : (
            <Checkbox checked={form.active} onChange={(v) => setForm({ ...form, active: v })} label="Account active" hint={me?.id === editing.id ? 'You cannot deactivate the account you are signed in with.' : 'Inactive users cannot sign in but keep their history.'} disabled={me?.id === editing.id} />
          )}
        </div>
      </Modal>

      <Modal
        open={!!resetTarget}
        onClose={() => { setResetTarget(null); setResetPassword(''); }}
        title="Reset password"
        subtitle={resetTarget ? `${resetTarget.name} · ${resetTarget.email}` : undefined}
        size="sm"
        footer={<>
          <Button variant="secondary" onClick={() => { setResetTarget(null); setResetPassword(''); }}>Cancel</Button>
          <Button variant="primary" loading={resetBusy} onClick={() => void doReset()}><KeyRound size={14} /> Reset password</Button>
        </>}
      >
        <div className="space-y-4">
          <Field label="New password" required hint="At least 8 characters, including letters and numbers.">
            <div className="relative">
              <Input type={resetShow ? 'text' : 'password'} value={resetPassword} onChange={(e) => setResetPassword(e.target.value)} placeholder="New password" className="pr-10" autoFocus />
              <button type="button" onClick={() => setResetShow((s) => !s)} className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-ink-400 hover:bg-ink-100" aria-label={resetShow ? 'Hide password' : 'Show password'}>
                {resetShow ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </Field>
          <p className="rounded-lg bg-amber-50 px-3 py-2 text-[11px] leading-relaxed text-amber-800">
            The user keeps their existing sessions until they expire. Share the new password through a secure channel.
          </p>
        </div>
      </Modal>

      <ConfirmDialog
        open={!!toggleTarget}
        onClose={() => setToggleTarget(null)}
        onConfirm={toggleActive}
        title={toggleTarget?.active ? 'Deactivate user?' : 'Activate user?'}
        confirmLabel={toggleTarget?.active ? 'Deactivate' : 'Activate'}
        tone={toggleTarget?.active ? 'danger' : 'primary'}
        message={toggleTarget?.active
          ? <>Deactivate <span className="font-semibold">{toggleTarget?.name}</span>? They will be signed out and unable to sign in until reactivated. Their invoices, payments and audit history stay intact.</>
          : <>Activate <span className="font-semibold">{toggleTarget?.name}</span>? They will be able to sign in again with their existing password.</>}
      />
    </div>
  );
}
