import { useCallback, useEffect, useState } from 'react';
import { Ban, Download, Pencil, Plus, RefreshCw, Receipt } from 'lucide-react';
import { api, download, getErrorMessage } from '../lib/api';
import { useToast } from '../context/ToastContext';
import { useAuth } from '../context/AuthContext';
import { Expense, Paginated } from '../lib/types';
import { formatDate, inr, MODE_LABELS, toPaise, todayISO } from '../lib/format';
import { useDebounced } from '../lib/hooks';
import { DateRangeSelect, DEFAULT_RANGE, RangeValue } from '../components/DateRange';
import { rangeParams } from '../lib/range';
import { PAYMENT_MODES } from '../lib/states';
import { Badge, Button, Card, ConfirmDialog, DataTable, EmptyState, Field, Input, Modal, PageHeader, Pagination, SearchInput, Select, StatCard, Textarea } from '../components/ui';

const EXPENSE_CATEGORIES = ['Rent', 'Electricity', 'Transportation', 'Salary', 'Maintenance', 'Office Expenses', 'Manufacturing Expenses', 'Packaging', 'Other Expenses'];
const blank = { expense_date: todayISO(), category: 'Office Expenses', amount: '', payment_mode: 'cash', reference: '', vendor: '', description: '' };

export default function Expenses() {
  const { hasPerm } = useAuth();
  const { success, error } = useToast();
  const [search, setSearch] = useState('');
  const dq = useDebounced(search, 300);
  const [category, setCategory] = useState('all');
  const [status, setStatus] = useState('active');
  const [range, setRange] = useState<RangeValue>(DEFAULT_RANGE);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(20);
  const [data, setData] = useState<(Paginated<Expense> & { categories?: string[] }) | null>(null);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<Expense | null>(null);
  const [form, setForm] = useState(blank);
  const [voiding, setVoiding] = useState<Expense | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try { setData(await api.get('/expenses', { q: dq || undefined, category, status, page, limit, ...rangeParams(range) })); }
    catch (e) { error('Could not load expenses', getErrorMessage(e)); }
    finally { setLoading(false); }
  }, [dq, category, status, page, limit, range, error]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { setPage(1); }, [dq, category, status, range, limit]);

  const openNew = () => { setEditing(null); setForm(blank); setOpen(true); };
  const openEdit = (x: Expense) => { setEditing(x); setForm({ expense_date: x.expense_date, category: x.category, amount: String(x.amount / 100), payment_mode: x.payment_mode, reference: x.reference || '', vendor: x.vendor || '', description: x.description || '' }); setOpen(true); };

  const save = async () => {
    if (!(toPaise(form.amount) > 0)) { error('Enter an amount greater than zero'); return; }
    setBusy(true);
    try {
      const body = { ...form, amount: toPaise(form.amount) };
      if (editing) { await api.patch(`/expenses/${editing.id}`, body); success('Expense updated'); }
      else { await api.post('/expenses', body); success('Expense recorded'); }
      setOpen(false); await load();
    } catch (e) { error('Could not save expense', getErrorMessage(e)); }
    finally { setBusy(false); }
  };

  const doVoid = async (reason?: string) => {
    if (!voiding) return;
    try { await api.post(`/expenses/${voiding.id}/void`, { reason }); success('Expense voided'); await load(); }
    catch (e) { error('Could not void expense', getErrorMessage(e)); }
  };

  const categories = data?.categories?.length ? data.categories : EXPENSE_CATEGORIES;
  const total = data?.summary?.total || 0;
  return (
    <div>
      <PageHeader title="Expenses" subtitle="Operating and manufacturing expenses." actions={<>
        <Button size="sm" variant="secondary" loading={loading} onClick={() => void load()}><RefreshCw size={14} /> Refresh</Button>
        <Button size="sm" variant="secondary" onClick={() => void download('/expenses/export', 'expenses.xlsx')}><Download size={14} /> Export</Button>
        {hasPerm('expenses.write') && <Button size="sm" variant="primary" onClick={openNew}><Plus size={15} /> Add expense</Button>}
      </>} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <StatCard label="Expenses in range" value={inr(total)} icon={<Receipt size={18} />} />
        <StatCard label="Records" value={String(data?.total || 0)} icon={<Receipt size={18} />} tone="brand" />
        <StatCard label="Average" value={inr(data?.total ? Math.round(total / data.total) : 0)} icon={<Receipt size={18} />} tone="violet" />
      </div>
      <Card className="mt-4 overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 border-b border-ink-100 p-3">
          <SearchInput value={search} onChange={setSearch} placeholder="Search expense no., vendor, description…" className="w-full sm:w-72" />
          <Select value={category} onChange={(e) => setCategory(e.target.value)} className="h-9 w-auto py-1.5 text-[13px]"><option value="all">All categories</option>{categories.map((c) => <option key={c} value={c}>{c}</option>)}</Select>
          <Select value={status} onChange={(e) => setStatus(e.target.value)} className="h-9 w-auto py-1.5 text-[13px]"><option value="active">Active</option><option value="void">Void</option><option value="all">All</option></Select>
          <DateRangeSelect value={range} onChange={setRange} />
        </div>
        <DataTable rows={data?.rows || []} loading={loading} rowKey={(r) => r.id}
          empty={<EmptyState title="No expenses found" message="Record an expense or adjust filters." action={hasPerm('expenses.write') ? <Button size="sm" variant="primary" onClick={openNew}><Plus size={14} /> Add expense</Button> : undefined} />}
          columns={[
            { key: 'expense_no', header: 'Expense', render: (r) => <div><span className="font-semibold text-ink-900">{r.expense_no}</span>{r.status === 'void' && <div><Badge tone="red">Void</Badge></div>}</div> },
            { key: 'expense_date', header: 'Date', render: (r) => formatDate(r.expense_date) },
            { key: 'category', header: 'Category', render: (r) => <Badge tone="blue">{r.category}</Badge> },
            { key: 'vendor', header: 'Vendor', hideOnMobile: true, render: (r) => r.vendor || '—' },
            { key: 'payment_mode', header: 'Mode', hideOnMobile: true, render: (r) => MODE_LABELS[r.payment_mode] || r.payment_mode },
            { key: 'amount', header: 'Amount', align: 'right', render: (r) => <span className={r.status === 'void' ? 'text-ink-400 line-through' : 'font-semibold text-ink-900'}>{inr(r.amount)}</span> },
            { key: 'actions', header: '', align: 'right', render: (r) => <div className="flex justify-end gap-0.5">
              {hasPerm('expenses.write') && r.status !== 'void' && <button onClick={() => openEdit(r)} className="rounded-lg p-1.5 text-ink-400 hover:bg-ink-100" title="Edit"><Pencil size={15} /></button>}
              {hasPerm('expenses.write') && r.status !== 'void' && <button onClick={() => setVoiding(r)} className="rounded-lg p-1.5 text-rose-400 hover:bg-rose-50" title="Void"><Ban size={15} /></button>}
            </div> },
          ]} />
        {data && data.total > 0 && <Pagination page={data.page} pages={data.pages} total={data.total} limit={limit} onPage={setPage} onLimit={setLimit} label="expenses" />}
      </Card>

      <Modal open={open} onClose={() => setOpen(false)} title={editing ? 'Edit expense' : 'Add expense'} size="md"
        footer={<><Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button variant="primary" loading={busy} onClick={() => void save()}>{editing ? 'Save changes' : 'Record expense'}</Button></>}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Date" required><Input type="date" value={form.expense_date} onChange={(e) => setForm({ ...form, expense_date: e.target.value })} /></Field>
          <Field label="Category" required><Select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>{categories.map((c) => <option key={c} value={c}>{c}</option>)}</Select></Field>
          <Field label="Amount (₹)" required><Input type="number" min={0} step="0.01" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} /></Field>
          <Field label="Payment mode"><Select value={form.payment_mode} onChange={(e) => setForm({ ...form, payment_mode: e.target.value })}>{PAYMENT_MODES.map((m) => <option key={m} value={m}>{MODE_LABELS[m]}</option>)}</Select></Field>
          <Field label="Vendor"><Input value={form.vendor} onChange={(e) => setForm({ ...form, vendor: e.target.value })} /></Field>
          <Field label="Reference"><Input value={form.reference} onChange={(e) => setForm({ ...form, reference: e.target.value })} /></Field>
          <Field label="Description" className="sm:col-span-2"><Textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="min-h-[64px]" /></Field>
        </div>
      </Modal>
      <ConfirmDialog open={!!voiding} onClose={() => setVoiding(null)} onConfirm={doVoid} title="Void expense?" confirmLabel="Void expense" requireReason reasonLabel="Void reason" message={<>Void expense <span className="font-semibold">{voiding?.expense_no}</span> of {inr(voiding?.amount || 0)}? It will stay visible for audit but excluded from totals.</>} />
    </div>
  );
}
