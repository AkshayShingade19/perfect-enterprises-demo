import { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, FileSpreadsheet, FileText, Printer, RefreshCw } from 'lucide-react';
import { api, download, getErrorMessage, openPdf } from '../lib/api';
import { useToast } from '../context/ToastContext';
import { formatDate, inr, num, pct } from '../lib/format';
import { DateRangeSelect, DEFAULT_RANGE, RangeValue } from '../components/DateRange';
import { rangeParams } from '../lib/range';
import { Button, Card, DataTable, EmptyState, PageHeader, Select, Spinner } from '../components/ui';

const TYPES = [
  { key: 'sales', label: 'Sales' }, { key: 'purchases', label: 'Purchases' }, { key: 'inventory', label: 'Inventory' },
  { key: 'movements', label: 'Stock movements' }, { key: 'adjustments', label: 'Stock adjustments' }, { key: 'expenses', label: 'Expenses' },
  { key: 'financial', label: 'Financial summary' }, { key: 'profit', label: 'Profit & loss' }, { key: 'gst-sales', label: 'GST sales' },
  { key: 'gst-purchase', label: 'GST purchases' }, { key: 'gst-hsn', label: 'GST HSN summary' }, { key: 'receivables', label: 'Receivables' },
  { key: 'payables', label: 'Payables' }, { key: 'returns', label: 'Returns' }, { key: 'manufacturing', label: 'Manufacturing' },
];

const GROUPS: Record<string, Array<{ value: string; label: string }>> = {
  sales: [{ value: 'day', label: 'Day-wise' }, { value: 'month', label: 'Month-wise' }, { value: 'customer', label: 'Customer-wise' }, { value: 'product', label: 'Product-wise' }],
  purchases: [{ value: 'month', label: 'Month-wise' }, { value: 'day', label: 'Day-wise' }, { value: 'supplier', label: 'Supplier-wise' }, { value: 'product', label: 'Product-wise' }],
  expenses: [{ value: 'month', label: 'Month-wise' }, { value: 'category', label: 'Category-wise' }, { value: 'day', label: 'Day-wise' }],
  returns: [{ value: 'month', label: 'Month-wise' }, { value: 'kind', label: 'By type' }],
};

function cell(value: any, format?: string) {
  if (value === null || value === undefined || value === '') return '—';
  if (format === 'currency') return inr(value);
  if (format === 'number') return num(value);
  if (format === 'percent') return pct(value, 2);
  if (format === 'date') return formatDate(value);
  return String(value);
}

export default function Reports() {
  const { error } = useToast();
  const [type, setType] = useState('sales');
  const [group, setGroup] = useState('day');
  const [range, setRange] = useState<RangeValue>(DEFAULT_RANGE);
  const [report, setReport] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try { const res = await api.get<{ report: any }>(`/reports/${type}`, { group, preset: range.preset, ...rangeParams(range) }); setReport(res.report); }
    catch (e) { error('Could not build report', getErrorMessage(e)); }
    finally { setLoading(false); }
  }, [type, group, range, error]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { const g = GROUPS[type]; if (g && !g.some((x) => x.value === group)) setGroup(g[0].value); }, [type, group]);

  const columns = useMemo(() => (report?.columns || []).map((c: any) => ({
    key: c.key, header: c.header, align: c.align || (c.format === 'text' || c.format === 'date' ? 'left' : 'right'),
    render: (row: any) => <span className={c.format === 'currency' || c.format === 'number' ? 'num' : ''}>{cell(row[c.key], c.format)}</span>,
  })), [report]);

  const footer = report?.totals ? (
    <tr className="border-t-2 border-ink-200 bg-brand-50/50">
      {report.columns.map((c: any, i: number) => (
        <td key={c.key} className={`td font-bold text-ink-900 ${c.align === 'right' || (!c.align && c.format !== 'text' && c.format !== 'date') ? 'text-right num' : ''}`}>
          {i === 0 ? 'TOTAL' : (report.totals[c.key] !== undefined ? cell(report.totals[c.key], c.format) : '')}
        </td>
      ))}
    </tr>
  ) : undefined;

  const exportReport = async (format: 'xlsx' | 'pdf') => {
    try {
      const params = { group, format, preset: range.preset, ...rangeParams(range) };
      if (format === 'pdf') openPdf(`/reports/${type}/export`, params);
      else await download(`/reports/${type}/export`, `${type}-report.xlsx`, params);
    } catch (e) { error('Could not export report', getErrorMessage(e)); }
  };

  const currentGroup = GROUPS[type];

  return (
    <div>
      <PageHeader title="Reports" subtitle="Operational and financial reports with Excel and PDF export." actions={<>
        <Button size="sm" variant="secondary" loading={loading} onClick={() => void load()}><RefreshCw size={14} /> Refresh</Button>
        <Button size="sm" variant="secondary" onClick={() => void exportReport('xlsx')}><FileSpreadsheet size={14} /> Excel</Button>
        <Button size="sm" variant="secondary" onClick={() => void exportReport('pdf')}><FileText size={14} /> PDF</Button>
      </>} />

      <Card className="mb-4 p-3">
        <div className="flex flex-wrap items-center gap-2">
          <Select value={type} onChange={(e) => setType(e.target.value)} className="h-9 w-auto min-w-[190px] py-1.5 text-[13px]">
            {TYPES.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
          </Select>
          {currentGroup && (
            <Select value={group} onChange={(e) => setGroup(e.target.value)} className="h-9 w-auto py-1.5 text-[13px]">
              {currentGroup.map((g) => <option key={g.value} value={g.value}>{g.label}</option>)}
            </Select>
          )}
          <DateRangeSelect value={range} onChange={setRange} />
          <div className="ml-auto text-[11px] text-ink-400">All amounts in ₹ · generated live from finalized records</div>
        </div>
      </Card>

      {loading && !report ? <Spinner label="Building report…" /> : !report ? <EmptyState title="No report" /> : (
        <Card className="overflow-hidden">
          <div className="border-b border-ink-100 p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold tracking-tight text-ink-900">{report.title}</h2>
                {report.subtitle && <p className="mt-0.5 text-xs font-medium text-brand-600">{report.subtitle}</p>}
                <p className="mt-1 text-[11px] text-ink-400">{(report.meta || []).join(' · ')}</p>
              </div>
              <Button size="sm" variant="ghost" onClick={() => window.print()}><Printer size={14} /> Print</Button>
            </div>
            {report.summary?.length > 0 && (
              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                {report.summary.map((s: any, i: number) => (
                  <div key={i} className="rounded-xl border border-ink-100 bg-ink-50/50 px-3 py-2">
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-ink-400">{s.label}</p>
                    <p className="mt-0.5 text-sm font-bold text-ink-900 num">{cell(s.value, s.format || 'currency')}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
          <DataTable
            rows={report.rows || []}
            loading={loading}
            rowKey={(_r: any, i: number) => i}
            empty={<EmptyState compact title="No data for this period" message="Try a wider date range or a different report." />}
            columns={columns}
            footer={footer}
            dense
          />
          {report.notes && <div className="border-t border-ink-100 px-5 py-3 text-[11px] italic text-ink-400">{report.notes}</div>}
          <div className="flex items-center justify-between border-t border-ink-100 px-5 py-3 text-[10px] text-ink-400">
            <span>{(report.rows || []).length} row(s)</span>
            <span>Generated {formatDate(new Date().toISOString().slice(0, 10))} · {range.preset.replace(/_/g, ' ')}</span>
          </div>
        </Card>
      )}
    </div>
  );
}
