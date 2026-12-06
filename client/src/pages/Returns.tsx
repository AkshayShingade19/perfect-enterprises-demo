import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { FileText, Plus, RefreshCw, RotateCcw } from 'lucide-react';
import { api, getErrorMessage, openPdf } from '../lib/api';
import { useToast } from '../context/ToastContext';
import { useAuth } from '../context/AuthContext';
import { Invoice, Paginated, Purchase, ReturnDoc } from '../lib/types';
import { formatDate, inr, num, todayISO } from '../lib/format';
import { useDebounced } from '../lib/hooks';
import { DateRangeSelect, DEFAULT_RANGE, RangeValue } from '../components/DateRange';
import { rangeParams } from '../lib/range';
import { Badge, Button, Card, Checkbox, DataTable, EmptyState, Field, Input, Modal, PageHeader, Pagination, SearchInput, Select, StatCard, Textarea, ToggleGroup } from '../components/ui';
import { SearchSelect, SelectOption } from '../components/SearchSelect';

type ReturnLine = { item_id: number; product_name: string; product_code?: string; hsn_code?: string; unit?: string; max: number; quantity: number; rate: number; gst_rate: number };

export default function Returns() {
  const { hasPerm } = useAuth();
  const { success, error } = useToast();
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const dq = useDebounced(search, 300);
  const [kind, setKind] = useState(params.get('kind') || 'all');
  const [range, setRange] = useState<RangeValue>(DEFAULT_RANGE);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(20);
  const [data, setData] = useState<Paginated<ReturnDoc> | null>(null);
  const [loading, setLoading] = useState(true);

  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [docKind, setDocKind] = useState<'sales_return' | 'purchase_return'>('sales_return');
  const [docs, setDocs] = useState<Array<{ id: number; label: string; party: string; date: string }>>([]);
  const [docId, setDocId] = useState<number | null>(null);
  const [source, setSource] = useState<any>(null);
  const [lines, setLines] = useState<ReturnLine[]>([]);
  const [reason, setReason] = useState('');
  const [restock, setRestock] = useState(true);
  const [returnDate, setReturnDate] = useState(todayISO());
  const [loadingDoc, setLoadingDoc] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try { setData(await api.get<Paginated<ReturnDoc>>('/returns', { q: dq || undefined, kind, page, limit, ...rangeParams(range) })); }
    catch (e) { error('Could not load returns', getErrorMessage(e)); }
    finally { setLoading(false); }
  }, [dq, kind, page, limit, range, error]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { setPage(1); }, [dq, kind, range, limit]);

  const loadDocs = useCallback(async (k: 'sales_return' | 'purchase_return') => {
    try {
      if (k === 'sales_return') {
        const res = await api.get<Paginated<Invoice>>('/invoices', { limit: 100, status: 'finalized' });
        setDocs(res.rows.map((r) => ({ id: r.id, label: r.invoice_no, party: r.customer_name, date: r.invoice_date })));
      } else {
        const res = await api.get<Paginated<Purchase>>('/purchases', { limit: 100, status: 'finalized' });
        setDocs(res.rows.map((r) => ({ id: r.id, label: r.purchase_no, party: r.supplier_name, date: r.purchase_date })));
      }
    } catch (e) { error('Could not load documents', getErrorMessage(e)); }
  }, [error]);

  const openNew = (k: 'sales_return' | 'purchase_return') => {
    setDocKind(k); setDocId(null); setSource(null); setLines([]); setReason(''); setRestock(true); setReturnDate(todayISO()); setOpen(true);
    void loadDocs(k);
  };

  const pickDoc = async (id: number | null) => {
    setDocId(id); setSource(null); setLines([]);
    if (!id) return;
    setLoadingDoc(true);
    try {
      const doc = docKind === 'sales_return'
        ? (await api.get<{ invoice: Invoice & any }>(`/invoices/${id}`)).invoice
        : (await api.get<{ purchase: Purchase & any }>(`/purchases/${id}`)).purchase;
      setSource(doc);
      setLines((doc.items || []).map((it: any) => ({
        item_id: it.id, product_name: it.product_name, product_code: it.product_code, hsn_code: it.hsn_code, unit: it.unit,
        max: Math.max(0, Number(it.quantity) - Number(it.returned_quantity || 0)), quantity: Math.max(0, Number(it.quantity) - Number(it.returned_quantity || 0)),
        rate: it.rate, gst_rate: it.gst_rate,
      })));
    } catch (e) { error('Could not load document', getErrorMessage(e)); }
    finally { setLoadingDoc(false); }
  };

  // Deep-link support from invoice/purchase views.
  useEffect(() => {
    const pid = params.get('purchase_id'); const iid = params.get('invoice_id');
    const wantKind = params.get('kind');
    if (!pid && !iid) return;
    const k: 'sales_return' | 'purchase_return' = wantKind === 'purchase_return' || pid ? 'purchase_return' : 'sales_return';
    setDocKind(k); setOpen(true); void loadDocs(k).then(() => { void pickDoc(Number(pid || iid)); });
    setParams(new URLSearchParams(), { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const submit = async () => {
    if (!docId) { error('Select a document to return against'); return; }
    const items = lines.filter((l) => l.quantity > 0).map((l) => ({ item_id: l.item_id, quantity: Number(l.quantity) }));
    if (!items.length) { error('Enter a return quantity for at least one item'); return; }
    if (lines.some((l) => l.quantity < 0 || l.quantity > l.max)) { error('Return quantity exceeds the remaining quantity'); return; }
    setBusy(true);
    try {
      const body: any = { kind: docKind, return_date: returnDate, reason: reason || undefined, restock, items };
      if (docKind === 'sales_return') body.invoice_id = docId; else body.purchase_id = docId;
      const res = await api.post<{ return: ReturnDoc }>('/returns', body);
      success(docKind === 'sales_return' ? 'Credit note created' : 'Debit note created', `${res.return.return_no} · ${inr(res.return.total)}`);
      setOpen(false); await load();
    } catch (e) { error('Could not create return', getErrorMessage(e)); }
    finally { setBusy(false); }
  };

  const totals = useMemo(() => lines.reduce((a, l) => {
    const ratio = l.max > 0 ? Number(l.quantity) / (Number(source?.items?.find((i: any) => i.id === l.item_id)?.quantity) || 1) : 0;
    const src = source?.items?.find((i: any) => i.id === l.item_id);
    const taxable = Math.min(Math.round((src?.taxable_amount || 0) * ratio), src?.taxable_amount || 0);
    const gst = Math.min(Math.round((src?.gst_amount || 0) * ratio), src?.gst_amount || 0);
    return { taxable: a.taxable + taxable, gst: a.gst + gst, total: a.total + taxable + gst };
  }, { taxable: 0, gst: 0, total: 0 }), [lines, source]);

  const docOptions: SelectOption[] = docs.map((d) => ({ value: d.id, label: d.label, sublabel: d.party, meta: formatDate(d.date) }));

  return (
    <div>
      <PageHeader title="Returns & notes" subtitle="Credit notes for sales returns and debit notes for purchase returns." actions={<>
        <Button size="sm" variant="secondary" loading={loading} onClick={() => void load()}><RefreshCw size={14} /> Refresh</Button>
        {hasPerm('invoices.write') && <Button size="sm" variant="secondary" onClick={() => openNew('sales_return')}><RotateCcw size={14} /> Sales return</Button>}
        {hasPerm('purchases.write') && <Button size="sm" variant="primary" onClick={() => openNew('purchase_return')}><Plus size={14} /> Purchase return</Button>}
      </>} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <StatCard label="Returns in page" value={String(data?.total || 0)} icon={<RotateCcw size={18} />} />
        <StatCard label="Value in range" value={inr((data?.rows || []).reduce((a, r) => a + r.total, 0))} icon={<FileText size={18} />} tone="violet" />
        <StatCard label="Restocked" value={String((data?.rows || []).filter((r) => r.restock).length)} icon={<RotateCcw size={18} />} tone="green" />
      </div>
      <Card className="mt-4 overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 border-b border-ink-100 p-3">
          <SearchInput value={search} onChange={setSearch} placeholder="Search note no., party, invoice…" className="w-full sm:w-72" />
          <Select value={kind} onChange={(e) => setKind(e.target.value)} className="h-9 w-auto py-1.5 text-[13px]"><option value="all">All notes</option><option value="sales_return">Credit notes</option><option value="purchase_return">Debit notes</option></Select>
          <DateRangeSelect value={range} onChange={setRange} />
        </div>
        <DataTable rows={data?.rows || []} loading={loading} rowKey={(r) => r.id}
          empty={<EmptyState title="No returns found" message="Create a sales return or purchase return." />}
          columns={[
            { key: 'return_no', header: 'Note', render: (r) => <div><span className="font-semibold text-ink-900">{r.return_no}</span><span className="block text-[10px] text-ink-400">{r.kind === 'sales_return' ? 'Credit note' : 'Debit note'}</span></div> },
            { key: 'return_date', header: 'Date', render: (r) => formatDate(r.return_date) },
            { key: 'party_name', header: 'Party', render: (r) => <span className="block max-w-[200px] truncate font-medium text-ink-800">{r.party_name}</span> },
            { key: 'document', header: 'Original', hideOnMobile: true, render: (r) => <span className="font-mono text-[11px] text-ink-500">{r.invoice_no || r.purchase_no || '—'}</span> },
            { key: 'reason', header: 'Reason', hideOnMobile: true, render: (r) => <span className="block max-w-[220px] truncate text-ink-500">{r.reason || '—'}</span> },
            { key: 'total', header: 'Total', align: 'right', render: (r) => <span className="font-semibold text-ink-900">{inr(r.total)}</span> },
            { key: 'actions', header: '', align: 'right', render: (r) => <button onClick={() => openPdf(`/returns/${r.id}/pdf`)} className="rounded-lg p-1.5 text-ink-400 hover:bg-ink-100" title="PDF"><FileText size={15} /></button> },
          ]} />
        {data && data.total > 0 && <Pagination page={data.page} pages={data.pages} total={data.total} limit={limit} onPage={setPage} onLimit={setLimit} label="returns" />}
      </Card>

      <Modal open={open} onClose={() => setOpen(false)} title={docKind === 'sales_return' ? 'Sales return / credit note' : 'Purchase return / debit note'} size="xl"
        footer={<><Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button variant="primary" loading={busy} onClick={() => void submit()}>{docKind === 'sales_return' ? 'Create credit note' : 'Create debit note'}</Button></>}>
        <div className="space-y-4">
          <ToggleGroup value={docKind} onChange={(v) => { const k = v as any; setDocKind(k); setDocId(null); setSource(null); setLines([]); void loadDocs(k); }} options={[{ value: 'sales_return', label: 'Sales return (credit note)' }, { value: 'purchase_return', label: 'Purchase return (debit note)' }]} />
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={docKind === 'sales_return' ? 'Invoice' : 'Purchase'} required>
              <SearchSelect value={docId} onChange={(v) => void pickDoc(v === null ? null : Number(v))} options={docOptions} placeholder="Select document…" disabled={loadingDoc} />
            </Field>
            <Field label="Return date" required><Input type="date" value={returnDate} onChange={(e) => setReturnDate(e.target.value)} /></Field>
          </div>
          {source && (
            <div className="rounded-xl border border-ink-100 bg-ink-50/50 px-3 py-2 text-xs text-ink-600">
              <span className="font-semibold text-ink-800">{source.invoice_no || source.purchase_no}</span> · {source.customer_name || source.supplier_name} · {formatDate(source.invoice_date || source.purchase_date)}
            </div>
          )}
          {lines.length > 0 && (
            <div className="overflow-x-auto rounded-xl border border-ink-100">
              <table className="w-full min-w-[560px] border-collapse text-sm">
                <thead><tr className="border-b border-ink-100 bg-ink-50/70"><th className="th">Item</th><th className="th text-right">Sold</th><th className="th text-right">Return qty</th><th className="th text-right">Rate</th><th className="th text-right">GST%</th></tr></thead>
                <tbody>
                  {lines.map((l, i) => (
                    <tr key={l.item_id} className="border-b border-ink-50 last:border-0">
                      <td className="td"><span className="font-medium text-ink-800">{l.product_name}</span>{l.product_code && <span className="ml-1.5 font-mono text-[10px] text-ink-400">{l.product_code}</span>}</td>
                      <td className="td text-right text-ink-500">{num(l.max)} {l.unit}</td>
                      <td className="td"><Input type="number" min={0} max={l.max} step="0.001" value={l.quantity} onChange={(e) => setLines((prev) => prev.map((x, idx) => idx === i ? { ...x, quantity: Math.max(0, Math.min(l.max, Number(e.target.value))) } : x))} className="h-9 py-1.5 text-right" /></td>
                      <td className="td text-right num">{inr(l.rate)}</td>
                      <td className="td text-right num">{l.gst_rate}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {lines.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-ink-50 px-3 py-2 text-sm">
              <span className="text-ink-500">Estimated note value</span>
              <span className="font-bold text-ink-900">{inr(totals.total)} <span className="text-xs font-normal text-ink-400">(taxable {inr(totals.taxable)} + GST {inr(totals.gst)})</span></span>
            </div>
          )}
          <Field label="Reason"><Textarea value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why is this being returned?" className="min-h-[64px]" /></Field>
          {docKind === 'sales_return' && <Checkbox checked={restock} onChange={setRestock} label="Restock returned items" hint="Adds the returned quantity back into inventory." />}
        </div>
      </Modal>
    </div>
  );
}
