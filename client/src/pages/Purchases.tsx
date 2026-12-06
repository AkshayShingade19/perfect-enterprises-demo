import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Download, Eye, Factory, Plus, Printer, RefreshCw, Truck } from 'lucide-react';
import { api, download, getErrorMessage, openPdf } from '../lib/api';
import { useToast } from '../context/ToastContext';
import { useAuth } from '../context/AuthContext';
import { Paginated, Purchase } from '../lib/types';
import { formatDate, inr } from '../lib/format';
import { useDebounced } from '../lib/hooks';
import { DateRangeSelect, DEFAULT_RANGE, RangeValue } from '../components/DateRange';
import { rangeParams } from '../lib/range';
import { Button, Card, DataTable, EmptyState, PageHeader, Pagination, PaymentBadge, SearchInput, Select, StatCard, StatusBadge } from '../components/ui';

export default function Purchases() {
  const { hasPerm } = useAuth();
  const { error } = useToast();
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const dq = useDebounced(search, 300);
  const [status, setStatus] = useState('all');
  const [paymentStatus, setPaymentStatus] = useState('all');
  const [range, setRange] = useState<RangeValue>(DEFAULT_RANGE);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(20);
  const [data, setData] = useState<Paginated<Purchase> | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try { setData(await api.get<Paginated<Purchase>>('/purchases', { q: dq || undefined, status, payment_status: paymentStatus, page, limit, ...rangeParams(range) })); }
    catch (e) { error('Could not load purchases', getErrorMessage(e)); }
    finally { setLoading(false); }
  }, [dq, status, paymentStatus, page, limit, range, error]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { setPage(1); }, [dq, status, paymentStatus, range, limit]);

  const printPurchase = async (p: Purchase, mode: 'print' | 'download') => {
    try {
      if (mode === 'download') await download(`/purchases/${p.id}/pdf`, `${p.purchase_no}.pdf`, { size: 'a4', download: 1 });
      else openPdf(`/purchases/${p.id}/pdf`, { size: 'a4' });
    } catch (e) { error('Could not open PDF', getErrorMessage(e)); }
  };

  const s = data?.summary || { total: 0, outstanding: 0 };
  return (
    <div>
      <PageHeader title="Purchases" subtitle="Supplier bills, stock inward and payables." actions={<>
        <Button size="sm" variant="secondary" loading={loading} onClick={() => void load()}><RefreshCw size={14} /> Refresh</Button>
        {hasPerm('purchases.write') && <Link to="/purchases/new"><Button size="sm" variant="primary"><Plus size={15} /> New purchase</Button></Link>}
      </>} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Purchases" value={inr(s.total || 0)} sub={`${data?.total || 0} matching`} icon={<Truck size={18} />} />
        <StatCard label="Payable" value={inr(s.outstanding || 0)} sub="Outstanding to suppliers" icon={<Truck size={18} />} tone="amber" />
        <StatCard label="Paid" value={inr(Math.max(0, (s.total || 0) - (s.outstanding || 0)))} sub="Settled" icon={<Truck size={18} />} tone="green" />
        <StatCard label="Avg bill" value={inr(data?.total ? Math.round((s.total || 0) / data.total) : 0)} sub="Per purchase" icon={<Factory size={18} />} tone="violet" />
      </div>
      <Card className="mt-4 overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 border-b border-ink-100 p-3">
          <SearchInput value={search} onChange={setSearch} placeholder="Search purchase no., supplier, bill no., product…" className="w-full sm:w-80" />
          <Select value={status} onChange={(e) => setStatus(e.target.value)} className="h-9 w-auto py-1.5 text-[13px]"><option value="all">All statuses</option><option value="finalized">Finalized</option><option value="cancelled">Cancelled</option></Select>
          <Select value={paymentStatus} onChange={(e) => setPaymentStatus(e.target.value)} className="h-9 w-auto py-1.5 text-[13px]"><option value="all">All payments</option><option value="unpaid">Unpaid</option><option value="partial">Partial</option><option value="paid">Paid</option></Select>
          <DateRangeSelect value={range} onChange={setRange} />
        </div>
        <DataTable rows={data?.rows || []} loading={loading} rowKey={(r) => r.id} onRowClick={(r) => navigate(`/purchases/${r.id}`)}
          empty={<EmptyState title="No purchases found" message="Record a supplier bill to add stock." action={hasPerm('purchases.write') ? <Link to="/purchases/new"><Button size="sm" variant="primary"><Plus size={14} /> New purchase</Button></Link> : undefined} />}
          columns={[
            { key: 'purchase_no', header: 'Purchase', render: (r) => <div><span className="font-semibold text-ink-900">{r.purchase_no}</span>{r.supplier_bill_no && <span className="block text-[10px] text-ink-400">Bill {r.supplier_bill_no}</span>}</div> },
            { key: 'purchase_date', header: 'Date', render: (r) => <div><span>{formatDate(r.purchase_date)}</span>{r.due_date && <span className="block text-[10px] text-ink-400">Due {formatDate(r.due_date)}</span>}</div> },
            { key: 'supplier_name', header: 'Supplier', render: (r) => <span className="block max-w-[220px] truncate font-medium text-ink-800">{r.supplier_name}</span> },
            { key: 'grand_total', header: 'Total', align: 'right', render: (r) => <span className="font-semibold text-ink-900">{inr(r.grand_total)}</span> },
            { key: 'balance', header: 'Balance', align: 'right', hideOnMobile: true, render: (r) => <span className={(r.balance || 0) > 0 ? 'font-semibold text-amber-600' : 'text-ink-400'}>{inr(r.balance || 0)}</span> },
            { key: 'payment_status', header: 'Payment', align: 'center', render: (r) => <PaymentBadge status={r.payment_status} /> },
            { key: 'status', header: 'Status', align: 'center', hideOnMobile: true, render: (r) => <StatusBadge status={r.status} /> },
            { key: 'actions', header: '', align: 'right', render: (r) => <div className="flex justify-end gap-0.5" onClick={(e) => e.stopPropagation()}>
              <button onClick={() => navigate(`/purchases/${r.id}`)} className="rounded-lg p-1.5 text-ink-400 hover:bg-ink-100" title="View"><Eye size={15} /></button>
              <button onClick={() => void printPurchase(r, 'print')} className="rounded-lg p-1.5 text-ink-400 hover:bg-ink-100" title="Print"><Printer size={15} /></button>
              <button onClick={() => void printPurchase(r, 'download')} className="rounded-lg p-1.5 text-ink-400 hover:bg-ink-100" title="PDF"><Download size={15} /></button>
            </div> },
          ]} />
        {data && data.total > 0 && <Pagination page={data.page} pages={data.pages} total={data.total} limit={limit} onPage={setPage} onLimit={setLimit} label="purchases" />}
      </Card>
    </div>
  );
}
