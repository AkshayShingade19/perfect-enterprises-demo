import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Ban, Download, FileText, Plus, RefreshCw, Wallet } from 'lucide-react';
import { api, download, getErrorMessage, openPdf } from '../lib/api';
import { useToast } from '../context/ToastContext';
import { useAuth } from '../context/AuthContext';
import { Paginated, Payment } from '../lib/types';
import { formatDate, inr, MODE_LABELS, titleCase } from '../lib/format';
import { useDebounced } from '../lib/hooks';
import { DateRangeSelect, DEFAULT_RANGE, RangeValue } from '../components/DateRange';
import { rangeParams } from '../lib/range';
import { PAYMENT_MODES } from '../lib/states';
import { Badge, Button, Card, ConfirmDialog, DataTable, EmptyState, PageHeader, Pagination, SearchInput, Select, StatCard } from '../components/ui';
import { PaymentModal } from '../components/PaymentModal';

export default function Payments() {
  const { hasPerm } = useAuth();
  const { success, error } = useToast();
  const [params] = useSearchParams();
  const [search, setSearch] = useState('');
  const dq = useDebounced(search, 300);
  const [type, setType] = useState(params.get('party_type') || 'all');
  const [mode, setMode] = useState('all');
  const [range, setRange] = useState<RangeValue>(DEFAULT_RANGE);
  const [includeVoid, setIncludeVoid] = useState(false);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(20);
  const [data, setData] = useState<(Paginated<Payment> & { summary?: any }) | null>(null);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [voiding, setVoiding] = useState<Payment | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try { setData(await api.get('/payments', { q: dq || undefined, party_type: type, mode, page, limit, include_void: includeVoid ? 1 : undefined, ...rangeParams(range) })); }
    catch (e) { error('Could not load payments', getErrorMessage(e)); }
    finally { setLoading(false); }
  }, [dq, type, mode, page, limit, includeVoid, range, error]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { setPage(1); }, [dq, type, mode, range, limit, includeVoid]);

  const doVoid = async (reason?: string) => {
    if (!voiding) return;
    try { await api.post(`/payments/${voiding.id}/void`, { reason }); success('Payment voided', 'The receipt is retained in the audit trail.'); await load(); }
    catch (e) { error('Could not void payment', getErrorMessage(e)); }
  };

  const s = data?.summary || { received: 0, paid: 0 };
  return (
    <div>
      <PageHeader title="Payments" subtitle="Receipts from customers and payments to suppliers." actions={<>
        <Button size="sm" variant="secondary" loading={loading} onClick={() => void load()}><RefreshCw size={14} /> Refresh</Button>
        {hasPerm('payments.write') && <Button size="sm" variant="primary" onClick={() => setOpen(true)}><Plus size={15} /> Record payment</Button>}
      </>} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <StatCard label="Received" value={inr(s.received || 0)} icon={<Wallet size={18} />} tone="green" />
        <StatCard label="Paid out" value={inr(s.paid || 0)} icon={<Wallet size={18} />} tone="rose" />
        <StatCard label="Net inflows" value={inr((s.received || 0) - (s.paid || 0))} icon={<Wallet size={18} />} tone="brand" />
      </div>
      <Card className="mt-4 overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 border-b border-ink-100 p-3">
          <SearchInput value={search} onChange={setSearch} placeholder="Search receipt, party, reference, invoice…" className="w-full sm:w-72" />
          <Select value={type} onChange={(e) => setType(e.target.value)} className="h-9 w-auto py-1.5 text-[13px]"><option value="all">All parties</option><option value="customer">Customers</option><option value="supplier">Suppliers</option></Select>
          <Select value={mode} onChange={(e) => setMode(e.target.value)} className="h-9 w-auto py-1.5 text-[13px]"><option value="all">All modes</option>{PAYMENT_MODES.map((m) => <option key={m} value={m}>{MODE_LABELS[m]}</option>)}</Select>
          <DateRangeSelect value={range} onChange={setRange} />
          <label className="flex items-center gap-1.5 text-xs text-ink-500"><input type="checkbox" checked={includeVoid} onChange={(e) => setIncludeVoid(e.target.checked)} className="rounded border-ink-300" /> Show voided</label>
        </div>
        <DataTable rows={data?.rows || []} loading={loading} rowKey={(r) => r.id}
          empty={<EmptyState title="No payments found" message="Record a payment or adjust filters." action={hasPerm('payments.write') ? <Button size="sm" variant="primary" onClick={() => setOpen(true)}><Plus size={14} /> Record payment</Button> : undefined} />}
          columns={[
            { key: 'receipt_no', header: 'Receipt', render: (r) => <div><span className="font-semibold text-ink-900">{r.receipt_no}</span>{r.voided_at && <Badge tone="red" className="ml-1">Void</Badge>}</div> },
            { key: 'payment_date', header: 'Date', render: (r) => formatDate(r.payment_date) },
            { key: 'party_name', header: 'Party', render: (r) => <div><span className="block max-w-[200px] truncate font-medium text-ink-800">{r.party_name}</span><span className="text-[10px] text-ink-400">{titleCase(r.party_type)}</span></div> },
            { key: 'against', header: 'Against', hideOnMobile: true, render: (r) => <span className="font-mono text-[11px] text-ink-500">{r.invoice_no || r.purchase_no || 'On account'}</span> },
            { key: 'mode', header: 'Mode', render: (r) => <Badge tone="gray">{MODE_LABELS[r.mode] || titleCase(r.mode)}</Badge> },
            { key: 'amount', header: 'Amount', align: 'right', render: (r) => <span className={r.party_type === 'customer' ? 'font-semibold text-emerald-700' : 'font-semibold text-rose-700'}>{r.party_type === 'customer' ? '+' : '−'}{inr(r.amount)}</span> },
            { key: 'actions', header: '', align: 'right', render: (r) => <div className="flex justify-end gap-0.5">
              <button onClick={() => openPdf(`/payments/${r.id}/pdf`)} className="rounded-lg p-1.5 text-ink-400 hover:bg-ink-100" title="Receipt PDF"><FileText size={15} /></button>
              {hasPerm('payments.write') && !r.voided_at && <button onClick={() => setVoiding(r)} className="rounded-lg p-1.5 text-rose-400 hover:bg-rose-50" title="Void"><Ban size={15} /></button>}
            </div> },
          ]} />
        {data && data.total > 0 && <Pagination page={data.page} pages={data.pages} total={data.total} limit={limit} onPage={setPage} onLimit={setLimit} label="payments" />}
      </Card>
      <PaymentModal open={open} onClose={() => setOpen(false)} onSaved={() => void load()} defaultPartyType={type === 'supplier' ? 'supplier' : 'customer'} />
      <ConfirmDialog open={!!voiding} onClose={() => setVoiding(null)} onConfirm={doVoid} title="Void payment?" confirmLabel="Void payment" requireReason reasonLabel="Void reason" message={<>Void <span className="font-semibold">{voiding?.receipt_no}</span> ({inr(voiding?.amount || 0)})? The receipt stays on record but stops affecting balances.</>} />
    </div>
  );
}
