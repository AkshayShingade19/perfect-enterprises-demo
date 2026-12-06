import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AlertTriangle, ArrowDownRight, ArrowUpRight, Boxes, Package, RefreshCw, SlidersHorizontal, TrendingDown } from 'lucide-react';
import { api, getErrorMessage } from '../lib/api';
import { useToast } from '../context/ToastContext';
import { useAuth } from '../context/AuthContext';
import { Paginated, Product } from '../lib/types';
import { formatDate, inr, num, todayISO } from '../lib/format';
import { useDebounced } from '../lib/hooks';
import { Badge, Button, Card, DataTable, EmptyState, Field, Input, Modal, PageHeader, Pagination, SearchInput, SectionCard, Select, StatCard, Textarea } from '../components/ui';
import { SearchSelect, SelectOption } from '../components/SearchSelect';

type Movement = { id: number; movement_date: string; product_id: number; product_name: string; product_code?: string; unit: string; type: string; direction: 'in' | 'out'; quantity: number; unit_cost: number; reason?: string; ref_no?: string; created_by_name?: string; from_location?: string; to_location?: string };

export default function Inventory() {
  const { hasPerm } = useAuth();
  const { success, error } = useToast();
  const [params, setParams] = useSearchParams();
  const [summary, setSummary] = useState<any>(null);
  const [alerts, setAlerts] = useState<{ low: any[]; out: any[] }>({ low: [], out: [] });
  const [valuation, setValuation] = useState<any[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [movements, setMovements] = useState<Paginated<Movement> | null>(null);
  const [loading, setLoading] = useState(true);
  const [mLoading, setMLoading] = useState(true);

  const [filter, setFilter] = useState(params.get('filter') || 'all');
  const [productId, setProductId] = useState<number | ''>(params.get('product') ? Number(params.get('product')) : '');
  const [type, setType] = useState('all');
  const [q, setQ] = useState('');
  const dq = useDebounced(q, 300);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(20);

  const [adjustOpen, setAdjustOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ product_id: null as number | null, type: 'adjustment' as 'adjustment' | 'damage' | 'transfer', direction: 'in' as 'in' | 'out', quantity: '1', unit_cost: '', reason: '', date: todayISO(), from_location: '', to_location: '' });

  const loadTop = useCallback(async () => {
    setLoading(true);
    try {
      const [s, a, v, p] = await Promise.all([
        api.get('/inventory/summary'),
        api.get('/inventory/alerts'),
        api.get('/inventory/valuation'),
        api.get<{ rows: Product[] }>('/products', { limit: 200, status: 'active' }),
      ]);
      setSummary(s.summary); setAlerts(a); setValuation(v.rows || []); setProducts(p.rows || []);
    } catch (e) { error('Could not load inventory', getErrorMessage(e)); }
    finally { setLoading(false); }
  }, [error]);

  const loadMovements = useCallback(async () => {
    setMLoading(true);
    try {
      const res = await api.get<Paginated<Movement>>('/inventory/movements', { page, limit, product_id: productId || undefined, type, q: dq || undefined });
      setMovements(res);
    } catch (e) { error('Could not load movements', getErrorMessage(e)); }
    finally { setMLoading(false); }
  }, [page, limit, productId, type, dq, error]);

  useEffect(() => { void loadTop(); }, [loadTop]);
  useEffect(() => { void loadMovements(); }, [loadMovements]);
  useEffect(() => { setPage(1); }, [productId, type, dq, limit]);
  useEffect(() => {
    const next = new URLSearchParams();
    if (filter !== 'all') next.set('filter', filter);
    if (productId) next.set('product', String(productId));
    setParams(next, { replace: true });
  }, [filter, productId, setParams]);

  const productOptions: SelectOption[] = products.map((p) => ({ value: p.id, label: p.name, sublabel: p.code, meta: `Stock ${num(p.current_stock)} ${p.unit}` }));
  const selectedProduct = products.find((p) => p.id === (form.product_id ?? -1));

  const openAdjust = (pid?: number) => {
    setForm((f) => ({ ...f, product_id: pid ?? (typeof productId === 'number' ? productId : null), reason: '', quantity: '1', unit_cost: '', from_location: '', to_location: '' }));
    setAdjustOpen(true);
  };

  const submitAdjust = async () => {
    if (!form.product_id) { error('Select a product'); return; }
    const qty = Number(form.quantity);
    if (!(qty > 0)) { error('Enter a valid quantity'); return; }
    if (!form.reason.trim()) { error('Reason is required'); return; }
    setBusy(true);
    try {
      await api.post('/inventory/adjust', {
        product_id: form.product_id,
        type: form.type,
        direction: form.type === 'transfer' ? undefined : form.direction,
        quantity: qty,
        unit_cost: form.unit_cost === '' ? undefined : Math.round(Number(form.unit_cost) * 100),
        reason: form.reason.trim(),
        date: form.date,
        from_location: form.type === 'transfer' ? form.from_location : undefined,
        to_location: form.type === 'transfer' ? form.to_location : undefined,
      });
      success('Stock updated', 'The stock movement was recorded.');
      setAdjustOpen(false);
      await Promise.all([loadTop(), loadMovements()]);
    } catch (e) { error('Could not adjust stock', getErrorMessage(e)); }
    finally { setBusy(false); }
  };

  const alertRows = filter === 'low' ? alerts.low : filter === 'out' ? alerts.out : [...alerts.out, ...alerts.low].slice(0, 20);

  return (
    <div>
      <PageHeader title="Inventory" subtitle="Track stock levels, valuation and every movement." actions={<>
        <Button size="sm" variant="secondary" loading={loading || mLoading} onClick={() => { void loadTop(); void loadMovements(); }}><RefreshCw size={14} /> Refresh</Button>
        {hasPerm('inventory.write') && <Button size="sm" variant="primary" onClick={() => openAdjust()}><SlidersHorizontal size={14} /> Adjust stock</Button>}
      </>} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <StatCard label="Products" value={num(summary?.products || 0)} icon={<Package size={18} />} />
        <StatCard label="Stock value" value={inr(summary?.valuation || 0)} icon={<Boxes size={18} />} tone="green" />
        <StatCard label="Units on hand" value={num(summary?.units || 0)} icon={<Boxes size={18} />} tone="brand" />
        <StatCard label="Low stock" value={num(summary?.low_stock || 0)} icon={<TrendingDown size={18} />} tone="amber" />
        <StatCard label="Out of stock" value={num(summary?.out_of_stock || 0)} icon={<AlertTriangle size={18} />} tone="rose" />
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-[1.1fr_.9fr]">
        <SectionCard title="Stock alerts" subtitle="Items that need attention" actions={
          <Select value={filter} onChange={(e) => setFilter(e.target.value)} className="h-9 w-auto py-1.5 text-[13px]">
            <option value="all">Low & out</option><option value="low">Low stock</option><option value="out">Out of stock</option>
          </Select>
        } bodyClassName="p-0">
          <DataTable rows={alertRows} loading={loading} rowKey={(r: any) => r.id}
            empty={<EmptyState compact title="No stock alerts" message="All active products are above their minimum levels." />}
            columns={[
              { key: 'name', header: 'Product', render: (r: any) => <div><span className="font-medium text-ink-800">{r.name}</span><span className="ml-2 font-mono text-[10px] text-ink-400">{r.code}</span></div> },
              { key: 'current_stock', header: 'Stock', align: 'right', render: (r: any) => <span className={r.current_stock <= 0 ? 'font-semibold text-rose-600' : 'font-semibold text-amber-600'}>{num(r.current_stock)} {r.unit}</span> },
              { key: 'min_stock', header: 'Min', align: 'right', render: (r: any) => <span className="text-ink-400">{num(r.min_stock)}</span> },
              { key: 'status', header: 'Status', align: 'center', render: (r: any) => r.current_stock <= 0 ? <Badge tone="red" dot>Out</Badge> : <Badge tone="amber" dot>Low</Badge> },
              { key: 'actions', header: '', align: 'right', render: (r: any) => hasPerm('inventory.write') ? <Button size="xs" variant="ghost" onClick={() => openAdjust(r.id)}>Adjust</Button> : null },
            ]} />
        </SectionCard>

        <SectionCard title="Valuation by category" subtitle="Based on avg cost / purchase price" bodyClassName="p-0">
          <DataTable rows={valuation} loading={loading} rowKey={(r: any) => r.category}
            empty={<EmptyState compact title="No valuation data" />}
            columns={[
              { key: 'category', header: 'Category', render: (r: any) => <span className="font-medium text-ink-800">{r.category}</span> },
              { key: 'products', header: 'Products', align: 'right', render: (r: any) => num(r.products) },
              { key: 'units', header: 'Units', align: 'right', render: (r: any) => num(r.units) },
              { key: 'value', header: 'Value', align: 'right', render: (r: any) => <span className="font-semibold text-ink-900">{inr(r.value)}</span> },
            ]} />
        </SectionCard>
      </div>

      <SectionCard title="Stock movements" subtitle="Every stock change is recorded with a reason." className="mt-4" bodyClassName="p-0"
        actions={<div className="flex flex-wrap items-center gap-2">
          <SearchInput value={q} onChange={setQ} placeholder="Search ref or reason…" className="w-56" />
          <div className="w-56"><SearchSelect value={productId || null} onChange={(v) => setProductId(v ? Number(v) : '')} options={productOptions} placeholder="All products" clearable /></div>
          <Select value={type} onChange={(e) => setType(e.target.value)} className="h-9 w-auto py-1.5 text-[13px]">
            <option value="all">All types</option>
            {['opening','purchase','sale','sales_return','purchase_return','adjustment','damage','transfer','production_in','production_out','cancel_reversal'].map((t) => <option key={t} value={t}>{t.replace(/_/g,' ')}</option>)}
          </Select>
        </div>}>
        <DataTable rows={movements?.rows || []} loading={mLoading} rowKey={(r) => r.id}
          empty={<EmptyState compact title="No movements found" message="Stock movements will appear as you create invoices, purchases and adjustments." />}
          columns={[
            { key: 'movement_date', header: 'Date', render: (r) => formatDate(r.movement_date) },
            { key: 'product_name', header: 'Product', render: (r) => <div><span className="font-medium text-ink-800">{r.product_name}</span>{r.product_code && <span className="ml-2 font-mono text-[10px] text-ink-400">{r.product_code}</span>}</div> },
            { key: 'type', header: 'Type', render: (r) => <Badge tone={r.direction === 'in' ? 'green' : r.type === 'damage' ? 'red' : 'gray'}>{r.type.replace(/_/g, ' ')}</Badge> },
            { key: 'quantity', header: 'Qty', align: 'right', render: (r) => <span className={r.direction === 'in' ? 'font-semibold text-emerald-700' : 'font-semibold text-rose-700'}>{r.direction === 'in' ? '+' : '−'}{num(r.quantity)} {r.unit}</span> },
            { key: 'reason', header: 'Reason / Ref', render: (r) => <div className="max-w-[260px] truncate text-ink-500"><span className="font-mono text-[10px] text-ink-400">{r.ref_no || ''}</span> {r.reason || ''}</div> },
            { key: 'created_by_name', header: 'By', hideOnMobile: true, render: (r) => <span className="text-ink-400">{r.created_by_name || '—'}</span> },
          ]} />
        {movements && movements.total > 0 && <Pagination page={movements.page} pages={movements.pages} total={movements.total} limit={limit} onPage={setPage} onLimit={setLimit} label="movements" />}
      </SectionCard>

      <Modal open={adjustOpen} onClose={() => setAdjustOpen(false)} title="Adjust stock" subtitle="Manual adjustments are logged in the audit trail and stock ledger." size="md"
        footer={<><Button variant="secondary" onClick={() => setAdjustOpen(false)}>Cancel</Button><Button variant="primary" loading={busy} onClick={() => void submitAdjust()}>Save adjustment</Button></>}>
        <div className="space-y-4">
          <Field label="Product" required><SearchSelect value={form.product_id} onChange={(v) => setForm((f) => ({ ...f, product_id: v === null ? null : Number(v) }))} options={productOptions} placeholder="Select product…" /></Field>
          {selectedProduct && <p className="rounded-lg bg-ink-50 px-3 py-2 text-xs text-ink-500">Current stock: <span className="font-semibold text-ink-800">{num(selectedProduct.current_stock)} {selectedProduct.unit}</span></p>}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Type">
              <Select value={form.type} onChange={(e) => setForm((f) => ({ ...f, type: e.target.value as any }))}>
                <option value="adjustment">Adjustment</option><option value="damage">Damage / loss</option><option value="transfer">Transfer</option>
              </Select>
            </Field>
            {form.type !== 'transfer' ? (
              <Field label="Direction">
                <Select value={form.direction} onChange={(e) => setForm((f) => ({ ...f, direction: e.target.value as any }))} disabled={form.type === 'damage'}>
                  <option value="in">Increase (+)</option><option value="out">Decrease (-)</option>
                </Select>
              </Field>
            ) : <div />}
            <Field label="Quantity" required><Input type="number" min={0} step="0.001" value={form.quantity} onChange={(e) => setForm((f) => ({ ...f, quantity: e.target.value }))} /></Field>
            <Field label="Date"><Input type="date" value={form.date} onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))} /></Field>
            {form.type !== 'transfer' && <Field label="Unit cost (₹)" hint="Used for valuation when increasing stock"><Input type="number" min={0} step="0.01" value={form.unit_cost} onChange={(e) => setForm((f) => ({ ...f, unit_cost: e.target.value }))} /></Field>}
          </div>
          {form.type === 'transfer' && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="From location" required><Input value={form.from_location} onChange={(e) => setForm((f) => ({ ...f, from_location: e.target.value }))} placeholder="e.g. Main store" /></Field>
              <Field label="To location" required><Input value={form.to_location} onChange={(e) => setForm((f) => ({ ...f, to_location: e.target.value }))} placeholder="e.g. Shop floor" /></Field>
            </div>
          )}
          <Field label="Reason" required><Textarea value={form.reason} onChange={(e) => setForm((f) => ({ ...f, reason: e.target.value }))} placeholder="Why is this stock being changed?" /></Field>
        </div>
      </Modal>
    </div>
  );
}
