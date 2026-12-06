import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Download, Eye, Printer, RefreshCw, TrendingUp } from 'lucide-react';
import { api, download, getErrorMessage, openPdf } from '../lib/api';
import { useToast } from '../context/ToastContext';
import { Invoice, Paginated } from '../lib/types';
import { formatDate, inr } from '../lib/format';
import { useDebounced } from '../lib/hooks';
import { DateRangeSelect, DEFAULT_RANGE, RangeValue } from '../components/DateRange';
import { rangeParams } from '../lib/range';
import { Badge, Button, Card, DataTable, EmptyState, PageHeader, Pagination, PaymentBadge, SearchInput, Select, StatCard, StatusBadge } from '../components/ui';

export default function Sales() {
  const { error } = useToast();
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const debounced = useDebounced(search, 300);
  const [range, setRange] = useState<RangeValue>(DEFAULT_RANGE);
  const [paymentStatus, setPaymentStatus] = useState('all');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(20);
  const [data, setData] = useState<Paginated<Invoice> | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get<Paginated<Invoice>>('/invoices', { q: debounced || undefined, status: 'finalized', payment_status: paymentStatus, page, limit, ...rangeParams(range) });
      setData(res);
    } catch (e) { error('Could not load sales', getErrorMessage(e)); }
    finally { setLoading(false); }
  }, [debounced, paymentStatus, page, limit, range, error]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { setPage(1); }, [debounced, paymentStatus, range, limit]);

  const summary = data?.summary || { total: 0, outstanding: 0, count: 0 };
  const total = summary.total || 0;
  const outstanding = summary.outstanding || 0;
  const collected = Math.max(0, total - outstanding);

  const printInvoice = async (inv: Invoice, mode: 'print' | 'download') => {
    try {
      if (mode === 'download') await download(`/invoices/${inv.id}/pdf`, `${inv.invoice_no}.pdf`, { size: 'a4', download: 1 });
      else { openPdf(`/invoices/${inv.id}/pdf`, { size: 'a4' }); await api.post(`/invoices/${inv.id}/print-log`, { size: 'a4' }); }
    } catch (e) { error('Could not open PDF', getErrorMessage(e)); }
  };

  return (
    <div>
      <PageHeader title="Sales" subtitle="Sales performance and finalized invoices." actions={<Button size="sm" variant="secondary" loading={loading} onClick={() => void load()}><RefreshCw size={14} /> Refresh</Button>} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Sales (period)" value={inr(total)} sub={`${data?.total || 0} invoices`} icon={<TrendingUp size={18} />} />
        <StatCard label="Collected" value={inr(collected)} sub="Received & credits" icon={<TrendingUp size={18} />} tone="green" />
        <StatCard label="Outstanding" value={inr(outstanding)} sub="Pending collection" icon={<TrendingUp size={18} />} tone="amber" />
        <StatCard label="Avg ticket" value={inr(data?.total ? Math.round(total / data.total) : 0)} sub="Per invoice" icon={<TrendingUp size={18} />} tone="violet" />
      </div>
      <Card className="mt-4 overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 border-b border-ink-100 p-3">
          <SearchInput value={search} onChange={setSearch} placeholder="Search customer or invoice…" className="w-full sm:w-72" />
          <Select value={paymentStatus} onChange={(e) => setPaymentStatus(e.target.value)} className="h-9 w-auto py-1.5 text-[13px]">
            <option value="all">All payments</option><option value="unpaid">Unpaid</option><option value="partial">Partial</option><option value="paid">Paid</option>
          </Select>
          <DateRangeSelect value={range} onChange={setRange} />
          <div className="ml-auto text-xs text-ink-400">Tip: use <Link to="/reports" className="font-semibold text-brand-600 hover:underline">Reports</Link> for detailed breakdowns.</div>
        </div>
        <DataTable rows={data?.rows || []} loading={loading} rowKey={(r) => r.id} onRowClick={(r) => navigate(`/invoices/${r.id}`)}
          empty={<EmptyState title="No sales found" message="Finalize invoices to see sales here." action={<Link to="/billing/new"><Button size="sm" variant="primary">New invoice</Button></Link>} />}
          columns={[
            { key: 'invoice_no', header: 'Invoice', render: (r) => <div><span className="font-semibold text-ink-900">{r.invoice_no}</span>{!r.is_gst && <div><Badge tone="gray">Bill of supply</Badge></div>}</div> },
            { key: 'invoice_date', header: 'Date', render: (r) => formatDate(r.invoice_date) },
            { key: 'customer_name', header: 'Customer', render: (r) => <span className="block max-w-[220px] truncate font-medium text-ink-800">{r.customer_name}</span> },
            { key: 'grand_total', header: 'Total', align: 'right', render: (r) => <span className="font-semibold text-ink-900">{inr(r.grand_total)}</span> },
            { key: 'balance', header: 'Balance', align: 'right', hideOnMobile: true, render: (r) => <span className={(r.balance ?? 0) > 0 ? 'font-semibold text-amber-600' : 'text-ink-400'}>{inr(r.balance ?? 0)}</span> },
            { key: 'payment_status', header: 'Payment', align: 'center', render: (r) => <PaymentBadge status={r.payment_status} /> },
            { key: 'status', header: 'Status', align: 'center', hideOnMobile: true, render: (r) => <StatusBadge status={r.status} /> },
            { key: 'actions', header: '', align: 'right', render: (r) => (
              <div className="flex items-center justify-end gap-0.5" onClick={(e) => e.stopPropagation()}>
                <button onClick={() => navigate(`/invoices/${r.id}`)} className="rounded-lg p-1.5 text-ink-400 hover:bg-ink-100" title="View"><Eye size={15} /></button>
                <button onClick={() => void printInvoice(r, 'print')} className="rounded-lg p-1.5 text-ink-400 hover:bg-ink-100" title="Print"><Printer size={15} /></button>
                <button onClick={() => void printInvoice(r, 'download')} className="rounded-lg p-1.5 text-ink-400 hover:bg-ink-100" title="Download"><Download size={15} /></button>
              </div>
            ) },
          ]} />
        {data && data.total > 0 && <Pagination page={data.page} pages={data.pages} total={data.total} limit={limit} onPage={setPage} onLimit={setLimit} label="sales" />}
      </Card>
    </div>
  );
}
