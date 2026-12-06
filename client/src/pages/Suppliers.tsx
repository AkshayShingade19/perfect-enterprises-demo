import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Download, Eye, Pencil, Plus, RefreshCw, Trash2, Truck } from 'lucide-react';
import { api, download, getErrorMessage } from '../lib/api';
import { useToast } from '../context/ToastContext';
import { useAuth } from '../context/AuthContext';
import { Paginated, Supplier } from '../lib/types';
import { inr } from '../lib/format';
import { useDebounced } from '../lib/hooks';
import { STATES } from '../lib/states';
import { Badge, Button, Card, ConfirmDialog, DataTable, EmptyState, Field, Input, Modal, PageHeader, Pagination, SearchInput, Select, StatCard, Textarea } from '../components/ui';

const empty = { name: '', company_name: '', mobile: '', email: '', gstin: '', billing_address: '', city: '', state: 'Maharashtra', state_code: '27', pincode: '', supplier_type: 'goods', opening_balance: '0', payment_terms_days: '15', notes: '' };

export default function Suppliers() {
  const { hasPerm } = useAuth();
  const { success, error } = useToast();
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const dq = useDebounced(search, 300);
  const [status, setStatus] = useState('all');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(20);
  const [data, setData] = useState<Paginated<Supplier> | null>(null);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<Supplier | null>(null);
  const [form, setForm] = useState(empty);
  const [confirm, setConfirm] = useState<Supplier | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try { setData(await api.get<Paginated<Supplier>>('/suppliers', { q: dq || undefined, status, page, limit })); }
    catch (e) { error('Could not load suppliers', getErrorMessage(e)); }
    finally { setLoading(false); }
  }, [dq, status, page, limit, error]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { setPage(1); }, [dq, status, limit]);

  const openNew = () => { setEditing(null); setForm(empty); setOpen(true); };
  const openEdit = (s: Supplier) => {
    setEditing(s);
    setForm({ name: s.name || '', company_name: s.company_name || '', mobile: s.mobile || '', email: s.email || '', gstin: s.gstin || '', billing_address: s.billing_address || '', city: s.city || '', state: s.state || 'Maharashtra', state_code: s.state_code || '27', pincode: s.pincode || '', supplier_type: s.supplier_type || 'goods', opening_balance: String((s.opening_balance || 0) / 100), payment_terms_days: String(s.payment_terms_days ?? 15), notes: s.notes || '' });
    setOpen(true);
  };

  const save = async () => {
    if (!form.name.trim()) { error('Supplier name is required'); return; }
    setBusy(true);
    try {
      const body: any = { ...form, opening_balance: Math.round(Number(form.opening_balance || 0) * 100), payment_terms_days: Number(form.payment_terms_days || 0) };
      if (editing) { await api.patch(`/suppliers/${editing.id}`, body); success('Supplier updated'); }
      else { await api.post('/suppliers', body); success('Supplier created'); }
      setOpen(false); await load();
    } catch (e) { error('Could not save supplier', getErrorMessage(e)); }
    finally { setBusy(false); }
  };

  const remove = async () => {
    if (!confirm) return;
    try {
      const res = await api.del<any>(`/suppliers/${confirm.id}`);
      success(res.archived ? 'Supplier archived' : 'Supplier deleted', res.message);
      await load();
    } catch (e) { error('Could not delete supplier', getErrorMessage(e)); }
  };

  const summary = data?.summary || { suppliers: 0, outstanding: 0 };
  return (
    <div>
      <PageHeader title="Suppliers" subtitle="Manage vendors, payables and purchase history." actions={<>
        <Button size="sm" variant="secondary" onClick={() => void download('/suppliers/export', 'suppliers.xlsx')}><Download size={14} /> Export</Button>
        {hasPerm('suppliers.write') && <Button size="sm" variant="primary" onClick={openNew}><Plus size={15} /> Add supplier</Button>}
      </>} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <StatCard label="Suppliers" value={String(summary.suppliers || 0)} icon={<Truck size={18} />} />
        <StatCard label="Payables" value={inr(summary.outstanding || 0)} icon={<Truck size={18} />} tone="amber" />
        <StatCard label="Active vendors" value={String((data?.rows || []).filter((s) => s.status === 'active').length)} icon={<Truck size={18} />} tone="green" />
      </div>
      <Card className="mt-4 overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 border-b border-ink-100 p-3">
          <SearchInput value={search} onChange={setSearch} placeholder="Search name, company, mobile, GSTIN…" className="w-full sm:w-72" />
          <Select value={status} onChange={(e) => setStatus(e.target.value)} className="h-9 w-auto py-1.5 text-[13px]">
            <option value="all">Active / inactive</option><option value="active">Active</option><option value="inactive">Inactive</option><option value="archived">Archived</option>
          </Select>
          <Button size="sm" variant="ghost" onClick={() => void load()}><RefreshCw size={14} /></Button>
        </div>
        <DataTable rows={data?.rows || []} loading={loading} rowKey={(r) => r.id} onRowClick={(r) => navigate(`/suppliers/${r.id}`)}
          empty={<EmptyState title="No suppliers found" message="Add your first supplier to record purchases." action={hasPerm('suppliers.write') ? <Button size="sm" variant="primary" onClick={openNew}><Plus size={14} /> Add supplier</Button> : undefined} />}
          columns={[
            { key: 'name', header: 'Supplier', render: (r) => <div className="min-w-0"><span className="block truncate font-semibold text-ink-900">{r.name}</span><span className="block truncate text-[11px] text-ink-400">{r.company_name || r.mobile || '—'}</span></div> },
            { key: 'mobile', header: 'Contact', hideOnMobile: true, render: (r) => <div><span className="block text-ink-700">{r.mobile || '—'}</span><span className="block font-mono text-[10px] text-ink-400">{r.gstin || ''}</span></div> },
            { key: 'city', header: 'City', hideOnMobile: true, render: (r) => [r.city, r.state].filter(Boolean).join(', ') || '—' },
            { key: 'outstanding', header: 'Payable', align: 'right', render: (r) => <span className={(r.outstanding || 0) > 0 ? 'font-semibold text-amber-700' : 'text-ink-400'}>{inr(r.outstanding || 0)}</span> },
            { key: 'status', header: 'Status', align: 'center', render: (r) => <Badge tone={r.status === 'active' ? 'green' : r.status === 'archived' ? 'gray' : 'amber'}>{r.status}</Badge> },
            { key: 'actions', header: '', align: 'right', render: (r) => <div className="flex justify-end gap-0.5" onClick={(e) => e.stopPropagation()}>
              <button onClick={() => navigate(`/suppliers/${r.id}`)} className="rounded-lg p-1.5 text-ink-400 hover:bg-ink-100" title="View"><Eye size={15} /></button>
              {hasPerm('suppliers.write') && <button onClick={() => openEdit(r)} className="rounded-lg p-1.5 text-ink-400 hover:bg-ink-100" title="Edit"><Pencil size={15} /></button>}
              {hasPerm('suppliers.write') && <button onClick={() => setConfirm(r)} className="rounded-lg p-1.5 text-ink-400 hover:bg-rose-50 hover:text-rose-600" title="Delete"><Trash2 size={15} /></button>}
            </div> },
          ]} />
        {data && data.total > 0 && <Pagination page={data.page} pages={data.pages} total={data.total} limit={limit} onPage={setPage} onLimit={setLimit} label="suppliers" />}
      </Card>

      <Modal open={open} onClose={() => setOpen(false)} title={editing ? 'Edit supplier' : 'Add supplier'} size="lg"
        footer={<><Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button variant="primary" loading={busy} onClick={() => void save()}>{editing ? 'Save changes' : 'Create supplier'}</Button></>}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" required><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          <Field label="Company name"><Input value={form.company_name} onChange={(e) => setForm({ ...form, company_name: e.target.value })} /></Field>
          <Field label="Mobile"><Input value={form.mobile} onChange={(e) => setForm({ ...form, mobile: e.target.value })} /></Field>
          <Field label="Email"><Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
          <Field label="GSTIN"><Input value={form.gstin} onChange={(e) => setForm({ ...form, gstin: e.target.value.toUpperCase() })} className="font-mono uppercase" /></Field>
          <Field label="Supplier type"><Select value={form.supplier_type} onChange={(e) => setForm({ ...form, supplier_type: e.target.value })}><option value="goods">Goods</option><option value="services">Services</option><option value="both">Goods & services</option></Select></Field>
          <Field label="Address" className="sm:col-span-2"><Textarea value={form.billing_address} onChange={(e) => setForm({ ...form, billing_address: e.target.value })} className="min-h-[64px]" /></Field>
          <Field label="City"><Input value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} /></Field>
          <Field label="State"><Select value={form.state_code} onChange={(e) => { const code = e.target.value; const st = STATES.find((s) => s.code === code); setForm({ ...form, state_code: code, state: st?.name || form.state }); }}>{STATES.map((s) => <option key={s.code} value={s.code}>{s.code} · {s.name}</option>)}</Select></Field>
          <Field label="Pincode"><Input value={form.pincode} onChange={(e) => setForm({ ...form, pincode: e.target.value })} /></Field>
          <Field label="Payment terms (days)"><Input type="number" min={0} value={form.payment_terms_days} onChange={(e) => setForm({ ...form, payment_terms_days: e.target.value })} /></Field>
          <Field label="Opening balance (₹)" hint="Positive means you owe the supplier."><Input type="number" step="0.01" value={form.opening_balance} onChange={(e) => setForm({ ...form, opening_balance: e.target.value })} /></Field>
          <Field label="Notes" className="sm:col-span-2"><Textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className="min-h-[64px]" /></Field>
        </div>
      </Modal>

      <ConfirmDialog open={!!confirm} onClose={() => setConfirm(null)} onConfirm={remove} title="Delete supplier?" message={<>Delete <span className="font-semibold">{confirm?.name}</span>? If the supplier has transactions they will be archived instead.</>} confirmLabel="Delete / Archive" />
    </div>
  );
}
