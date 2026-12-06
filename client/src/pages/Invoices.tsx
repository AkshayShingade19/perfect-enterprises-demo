import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Download, Eye, FileText, Plus, Printer, ReceiptText, RefreshCw, Wallet } from 'lucide-react';
import { api, download, getErrorMessage, openPdf } from '../lib/api';
import { useToast } from '../context/ToastContext';
import { Invoice, Paginated } from '../lib/types';
import { formatDate, inr } from '../lib/format';
import { useDebounced } from '../lib/hooks';
import { DateRangeSelect, DEFAULT_RANGE, RangeValue } from '../components/DateRange';
import { rangeParams } from '../lib/range';
import {
  Badge, Button, Card, DataTable, EmptyState, PageHeader, Pagination, PaymentBadge, SearchInput, Select, StatCard, StatusBadge,
} from '../components/ui';

export default function Invoices() {
  const { error, success } = useToast();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();

  const [search, setSearch] = useState(params.get('q') || '');
  const debounced = useDebounced(search, 300);
  const [range, setRange] = useState<RangeValue>(DEFAULT_RANGE);
  const [status, setStatus] = useState(params.get('status') || 'all');
  const [paymentStatus, setPaymentStatus] = useState(params.get('payment_status') || 'all');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(20);
  const [data, setData] = useState<Paginated<Invoice> | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get<Paginated<Invoice>>('/invoices', {
        q: debounced || undefined,
        status,
        payment_status: paymentStatus,
        page,
        limit,
        ...rangeParams(range),
      });
      setData(res);
    } catch (e) {
      error('Could not load invoices', getErrorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [debounced, status, paymentStatus, page, limit, range, error]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    const next = new URLSearchParams(params);
    if (debounced) next.set('q', debounced); else next.delete('q');
    if (status !== 'all') next.set('status', status); else next.delete('status');
    if (paymentStatus !== 'all') next.set('payment_status', paymentStatus); else next.delete('payment_status');
    setParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debounced, status, paymentStatus]);

  useEffect(() => { setPage(1); }, [debounced, status, paymentStatus, range, limit]);

  const summary = data?.summary || { total: 0, outstanding: 0 };
  const collected = Math.max(0, (summary.total || 0) - (summary.outstanding || 0));
  const reset = () => {
    setSearch(''); setStatus('all'); setPaymentStatus('all'); setRange(DEFAULT_RANGE); setPage(1);
  };
  const activeFilters = !!debounced || status !== 'all' || paymentStatus !== 'all' || range.preset !== DEFAULT_RANGE.preset;

  const printInvoice = async (inv: Invoice, mode: 'print' | 'download') => {
    try {
      if (mode === 'download') {
        await download(`/invoices/${inv.id}/pdf`, `${inv.invoice_no}.pdf`, { size: 'a4', download: 1 });
      } else {
        openPdf(`/invoices/${inv.id}/pdf`, { size: 'a4' });
        await api.post(`/invoices/${inv.id}/print-log`, { size: 'a4' });
      }
    } catch (e) {
      error('Could not open PDF', getErrorMessage(e));
    }
  };

  return (
    <div>
      <PageHeader
        title="All invoices"
        subtitle="Every tax invoice and bill of supply, with live payment status."
        actions={
          <>
            <Button size="sm" variant="secondary" loading={loading} onClick={() => void load()}><RefreshCw size={14} /> Refresh</Button>
            <Link to="/billing/new"><Button size="sm" variant="primary"><Plus size={15} /> New invoice</Button></Link>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Invoiced" value={inr(summary.total || 0)} sub={`${data?.total || 0} matching invoices`} icon={<ReceiptText size={18} />} />
        <StatCard label="Collected" value={inr(collected)} sub="Payments & credit notes" icon={<Wallet size={18} />} tone="green" />
        <StatCard label="Outstanding" value={inr(summary.outstanding || 0)} sub="Balance to collect" icon={<FileText size={18} />} tone="amber" />
        <StatCard label="Average invoice" value={inr(data?.total ? Math.round((summary.total || 0) / data.total) : 0)} sub="Across matching invoices" icon={<Eye size={18} />} tone="violet" />
      </div>

      <Card className="mt-4 overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 border-b border-ink-100 p-3">
          <SearchInput value={search} onChange={setSearch} placeholder="Search invoice no., customer, GSTIN, product…" className="w-full sm:w-72" />
          <Select value={status} onChange={(e) => setStatus(e.target.value)} className="h-9 w-auto py-1.5 text-[13px]">
            <option value="all">All statuses</option>
            <option value="finalized">Finalized</option>
            <option value="amended">Amended</option>
            <option value="cancelled">Cancelled</option>
          </Select>
          <Select value={paymentStatus} onChange={(e) => setPaymentStatus(e.target.value)} className="h-9 w-auto py-1.5 text-[13px]">
            <option value="all">All payments</option>
            <option value="unpaid">Unpaid</option>
            <option value="partial">Partially paid</option>
            <option value="paid">Paid</option>
          </Select>
          <DateRangeSelect value={range} onChange={setRange} />
          {activeFilters && <Button size="sm" variant="ghost" onClick={reset}>Clear</Button>}
        </div>

        <DataTable
          rows={data?.rows || []}
          loading={loading}
          rowKey={(r) => r.id}
          onRowClick={(r) => navigate(`/invoices/${r.id}`)}
          empty={<EmptyState title="No invoices found" message={activeFilters ? 'Try a different search or date range.' : 'Create your first invoice to get started.'} action={<Link to="/billing/new"><Button variant="primary" size="sm"><Plus size={14} /> New invoice</Button></Link>} />}
          columns={[
            {
              key: 'invoice_no', header: 'Invoice', render: (r) => (
                <div>
                  <span className="font-semibold text-ink-900">{r.invoice_no}</span>
                  <span className="mt-0.5 flex items-center gap-1.5">
                    {!r.is_gst ? <Badge tone="gray">Bill of supply</Badge> : <span className="text-[10px] text-ink-400">GST invoice</span>}
                  </span>
                </div>
              ),
            },
            { key: 'invoice_date', header: 'Date', render: (r) => <div><span>{formatDate(r.invoice_date)}</span>{r.due_date && <span className="block text-[10px] text-ink-400">Due {formatDate(r.due_date)}</span>}</div> },
            {
              key: 'customer_name', header: 'Customer', render: (r) => (
                <div className="min-w-0">
                  <span className="block max-w-[220px] truncate font-medium text-ink-800">{r.customer_name}</span>
                  {r.customer_gstin && <span className="block font-mono text-[10px] text-ink-400">{r.customer_gstin}</span>}
                </div>
              ),
            },
            { key: 'grand_total', header: 'Total', align: 'right', render: (r) => <span className="font-semibold text-ink-900">{inr(r.grand_total)}</span> },
            { key: 'balance', header: 'Balance', align: 'right', hideOnMobile: true, render: (r) => <span className={(r.balance ?? 0) > 0 ? 'font-semibold text-amber-600' : 'text-ink-400'}>{inr(r.balance ?? 0)}</span> },
            { key: 'payment_status', header: 'Payment', align: 'center', render: (r) => <PaymentBadge status={r.payment_status} /> },
            { key: 'status', header: 'Status', align: 'center', hideOnMobile: true, render: (r) => <StatusBadge status={r.status} /> },
            {
              key: 'actions', header: '', align: 'right', render: (r) => (
                <div className="flex items-center justify-end gap-0.5" onClick={(e) => e.stopPropagation()}>
                  <button onClick={() => navigate(`/invoices/${r.id}`)} className="rounded-lg p-1.5 text-ink-400 hover:bg-ink-100 hover:text-ink-700" title="View"><Eye size={15} /></button>
                  <button onClick={() => void printInvoice(r, 'print')} className="rounded-lg p-1.5 text-ink-400 hover:bg-ink-100 hover:text-ink-700" title="Print preview"><Printer size={15} /></button>
                  <button onClick={() => void printInvoice(r, 'download')} className="rounded-lg p-1.5 text-ink-400 hover:bg-ink-100 hover:text-ink-700" title="Download PDF"><Download size={15} /></button>
                </div>
              ),
            },
          ]}
        />
        {data && data.total > 0 && (
          <Pagination page={data.page} pages={data.pages} total={data.total} limit={limit} onPage={setPage} onLimit={setLimit} label="invoices" />
        )}
      </Card>
    </div>
  );
}
