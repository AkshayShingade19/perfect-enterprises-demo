import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowDownLeft, ArrowUpRight, FileText, RefreshCw, Scale } from 'lucide-react';
import { api, getErrorMessage } from '../lib/api';
import { useToast } from '../context/ToastContext';
import { formatDate, inr, num } from '../lib/format';
import { DateRangeSelect, DEFAULT_RANGE, RangeValue } from '../components/DateRange';
import { rangeParams } from '../lib/range';
import { Badge, Button, Card, DataTable, EmptyState, PageHeader, SectionCard, StatCard } from '../components/ui';

export default function GST() {
  const { error } = useToast();
  const navigate = useNavigate();
  const [range, setRange] = useState<RangeValue>(DEFAULT_RANGE);
  const [data, setData] = useState<any>(null);
  const [recent, setRecent] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [s, r] = await Promise.all([
        api.get('/gst/summary', rangeParams(range)),
        api.get('/gst/recent'),
      ]);
      setData(s); setRecent(r.invoices || []);
    } catch (e) { error('Could not load GST summary', getErrorMessage(e)); }
    finally { setLoading(false); }
  }, [range, error]);
  useEffect(() => { void load(); }, [load]);

  const output = data?.output || {};
  const input = data?.input || {};
  const net = data?.net_liability || 0;
  const fmtRate = (r: number) => `${r}%`;

  return (
    <div>
      <PageHeader title="GST management" subtitle="Output tax, input credit and net liability." actions={<>
        <Button size="sm" variant="secondary" loading={loading} onClick={() => void load()}><RefreshCw size={14} /> Refresh</Button>
        <Link to="/reports"><Button size="sm" variant="secondary"><FileText size={14} /> GST reports</Button></Link>
      </>} />
      <Card className="mb-4 p-3">
        <div className="flex flex-wrap items-center gap-3">
          <DateRangeSelect value={range} onChange={setRange} />
          {data?.gstin && <span className="text-xs text-ink-500">GSTIN <span className="font-mono font-semibold text-ink-800">{data.gstin.gstin}</span> · {data.gstin.state} ({data.gstin.state_code})</span>}
          <div className="ml-auto text-[11px] text-ink-400">{data?.range ? `Period: ${data.range.from || 'Beginning'} to ${data.range.to || 'Today'}` : ''}</div>
        </div>
      </Card>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Output tax" value={inr(output.tax || 0)} sub={`${output.invoices || 0} sales`} icon={<ArrowUpRight size={18} />} tone="brand" />
        <StatCard label="Input tax credit" value={inr(input.tax || 0)} sub={`${input.invoices || 0} purchases`} icon={<ArrowDownLeft size={18} />} tone="green" />
        <StatCard label="Net liability" value={inr(net)} sub={net >= 0 ? 'Payable' : 'Refund / carry forward'} icon={<Scale size={18} />} tone={net > 0 ? 'amber' : 'green'} />
        <StatCard label="Bill of supply" value={num(data?.bill_of_supply || 0)} sub="Non-GST invoices" icon={<FileText size={18} />} tone="violet" />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <SectionCard title="Output tax by rate" subtitle="Sales (GSTR-1 style)" bodyClassName="p-0">
          <DataTable rows={data?.rate_wise || []} loading={loading} rowKey={(r: any) => r.rate}
            empty={<EmptyState compact title="No GST sales in this period" />}
            columns={[
              { key: 'rate', header: 'Rate', render: (r: any) => <Badge tone="blue">{fmtRate(r.rate)}</Badge> },
              { key: 'taxable', header: 'Taxable', align: 'right', render: (r: any) => inr(r.taxable) },
              { key: 'cgst', header: 'CGST', align: 'right', render: (r: any) => inr(r.cgst) },
              { key: 'sgst', header: 'SGST', align: 'right', render: (r: any) => inr(r.sgst) },
              { key: 'igst', header: 'IGST', align: 'right', render: (r: any) => inr(r.igst) },
              { key: 'tax', header: 'Total tax', align: 'right', render: (r: any) => <span className="font-semibold">{inr(r.tax)}</span> },
            ]} />
        </SectionCard>
        <SectionCard title="Input tax by rate" subtitle="Purchases (GSTR-2 style)" bodyClassName="p-0">
          <DataTable rows={data?.purchase_rates || []} loading={loading} rowKey={(r: any) => r.rate}
            empty={<EmptyState compact title="No GST purchases in this period" />}
            columns={[
              { key: 'rate', header: 'Rate', render: (r: any) => <Badge tone="green">{fmtRate(r.rate)}</Badge> },
              { key: 'taxable', header: 'Taxable', align: 'right', render: (r: any) => inr(r.taxable) },
              { key: 'cgst', header: 'CGST', align: 'right', render: (r: any) => inr(r.cgst) },
              { key: 'sgst', header: 'SGST', align: 'right', render: (r: any) => inr(r.sgst) },
              { key: 'igst', header: 'IGST', align: 'right', render: (r: any) => inr(r.igst) },
              { key: 'tax', header: 'Total tax', align: 'right', render: (r: any) => <span className="font-semibold">{inr(r.tax)}</span> },
            ]} />
        </SectionCard>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
        <SectionCard title="Returns & notes" subtitle="Credit / debit notes in period">
          <div className="space-y-3">
            {(data?.returns || []).length === 0 && <p className="text-xs text-ink-400">No returns recorded in this period.</p>}
            {(data?.returns || []).map((r: any) => (
              <div key={r.kind} className="rounded-xl border border-ink-100 bg-ink-50/50 p-3">
                <div className="flex items-center justify-between"><Badge tone={r.kind === 'credit' ? 'violet' : 'amber'}>{r.kind === 'credit' ? 'Credit notes' : 'Debit notes'}</Badge><span className="text-xs text-ink-400">{r.count} doc(s)</span></div>
                <div className="mt-2 grid grid-cols-3 gap-2 text-xs">
                  <div><p className="text-ink-400">Taxable</p><p className="font-semibold text-ink-800 num">{inr(r.taxable)}</p></div>
                  <div><p className="text-ink-400">Tax</p><p className="font-semibold text-ink-800 num">{inr(r.tax)}</p></div>
                  <div><p className="text-ink-400">Total</p><p className="font-semibold text-ink-800 num">{inr(r.total)}</p></div>
                </div>
              </div>
            ))}
            <div className="rounded-xl border border-ink-100 p-3">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-ink-400">Tax summary</p>
              <div className="mt-2 space-y-1.5 text-xs">
                <div className="flex justify-between"><span className="text-ink-500">Output tax</span><span className="font-semibold">{inr(output.tax || 0)}</span></div>
                <div className="flex justify-between"><span className="text-ink-500">Input credit</span><span className="font-semibold text-emerald-700">− {inr(input.tax || 0)}</span></div>
                <div className="flex justify-between border-t border-ink-100 pt-1.5"><span className="font-semibold text-ink-700">Net {net >= 0 ? 'payable' : 'refundable'}</span><span className={`font-bold ${net > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>{inr(Math.abs(net))}</span></div>
              </div>
            </div>
          </div>
        </SectionCard>

        <SectionCard title="Recent GST invoices" subtitle="Latest 20 finalized invoices" bodyClassName="p-0" actions={<Link to="/invoices"><Button size="xs" variant="ghost">All invoices</Button></Link>}>
          <DataTable rows={recent} loading={loading} rowKey={(r: any) => r.id} onRowClick={(r: any) => navigate(`/invoices/${r.id}`)}
            empty={<EmptyState compact title="No invoices yet" />}
            columns={[
              { key: 'invoice_no', header: 'Invoice', render: (r: any) => <span className="font-semibold text-ink-900">{r.invoice_no}</span> },
              { key: 'invoice_date', header: 'Date', render: (r: any) => formatDate(r.invoice_date) },
              { key: 'customer_name', header: 'Customer', render: (r: any) => <span className="block max-w-[180px] truncate">{r.customer_name}</span> },
              { key: 'taxable_amount', header: 'Taxable', align: 'right', render: (r: any) => inr(r.taxable_amount) },
              { key: 'tax', header: 'Tax', align: 'right', render: (r: any) => <span className="font-semibold">{inr((r.cgst || 0) + (r.sgst || 0) + (r.igst || 0))}</span> },
              { key: 'grand_total', header: 'Total', align: 'right', render: (r: any) => inr(r.grand_total) },
              { key: 'is_gst', header: 'Type', align: 'center', render: (r: any) => <Badge tone={r.is_gst ? 'blue' : 'gray'}>{r.is_gst ? 'GST' : 'BOS'}</Badge> },
            ]} />
        </SectionCard>
      </div>
    </div>
  );
}
