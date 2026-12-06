import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Cog, Factory, Layers, Package, Pencil, Plus, RefreshCw, RotateCcw, Trash2, Wrench } from 'lucide-react';
import { api, getErrorMessage } from '../lib/api';
import { useToast } from '../context/ToastContext';
import { useAuth } from '../context/AuthContext';
import { Paginated, Product } from '../lib/types';
import { formatDate, inr, num, toPaise, todayISO } from '../lib/format';
import { useDebounced } from '../lib/hooks';
import {
  Badge, Button, Card, Checkbox, ConfirmDialog, DataTable, EmptyState, Field, Input, Modal,
  PageHeader, PageLoader, Pagination, SearchInput, SectionCard, Select, StatCard, Tabs, Textarea,
} from '../components/ui';
import { SearchSelect, SelectOption } from '../components/SearchSelect';

interface BomRow {
  id: number;
  name: string;
  product_id: number;
  product_name: string;
  product_code?: string;
  product_stock?: number;
  product_unit?: string;
  output_qty: number;
  notes?: string;
  active: number;
  material_count?: number;
  estimated_material_cost?: number;
  estimated_unit_cost?: number;
}

interface BomItem {
  id?: number;
  material_id: number;
  material_name?: string;
  material_code?: string;
  material_unit?: string;
  material_stock?: number;
  quantity: number;
  wastage_pct: number;
  material_cost?: number;
  material_purchase_price?: number;
  estimated_cost?: number;
}

interface BomDetail extends BomRow {
  items: BomItem[];
}

interface ProductionRow {
  id: number;
  order_no: string;
  production_date: string;
  product_name: string;
  product_code?: string;
  product_unit?: string;
  quantity: number;
  bom_name?: string;
  status: string;
  wastage_qty?: number;
  material_cost: number;
  labour_cost: number;
  overhead_cost: number;
  total_cost: number;
  notes?: string;
  created_by_name?: string;
}

interface BomMaterialForm {
  material_id: number | null;
  quantity: string;
  wastage_pct: string;
}

interface BomForm {
  name: string;
  product_id: number | null;
  output_qty: string;
  notes: string;
  active: boolean;
  materials: BomMaterialForm[];
}

const blankBom = (): BomForm => ({
  name: '',
  product_id: null,
  output_qty: '1',
  notes: '',
  active: true,
  materials: [{ material_id: null, quantity: '1', wastage_pct: '0' }],
});

export default function Manufacturing() {
  const { company, hasPerm } = useAuth();
  const { success, error } = useToast();
  const canWrite = hasPerm('manufacturing.write');
  const enabled = !!company?.manufacturing_enabled;

  const [tab, setTab] = useState('production');

  const [boms, setBoms] = useState<BomRow[]>([]);
  const [bomLoading, setBomLoading] = useState(true);
  const [bomSearch, setBomSearch] = useState('');
  const debouncedBomSearch = useDebounced(bomSearch, 300);
  const [products, setProducts] = useState<Product[]>([]);

  const [production, setProduction] = useState<Paginated<ProductionRow> | null>(null);
  const [prodLoading, setProdLoading] = useState(true);
  const [prodSearch, setProdSearch] = useState('');
  const debouncedProdSearch = useDebounced(prodSearch, 300);
  const [prodStatus, setProdStatus] = useState('all');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(20);

  const [bomOpen, setBomOpen] = useState(false);
  const [bomBusy, setBomBusy] = useState(false);
  const [editingBom, setEditingBom] = useState<BomRow | null>(null);
  const [bomForm, setBomForm] = useState<BomForm>(blankBom);
  const [deleteBom, setDeleteBom] = useState<BomRow | null>(null);

  const [produceOpen, setProduceOpen] = useState(false);
  const [produceBusy, setProduceBusy] = useState(false);
  const [produceBomId, setProduceBomId] = useState<number | null>(null);
  const [produceBom, setProduceBom] = useState<BomDetail | null>(null);
  const [produceForm, setProduceForm] = useState({
    quantity: '1', production_date: todayISO(), wastage_qty: '0', labour_cost: '', overhead_cost: '', notes: '',
  });
  const [bomLoadingDetail, setBomLoadingDetail] = useState(false);

  const [detail, setDetail] = useState<any>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [cancelOrder, setCancelOrder] = useState<ProductionRow | null>(null);

  const loadBoms = useCallback(async () => {
    setBomLoading(true);
    try {
      const res = await api.get<{ rows: BomRow[] }>('/manufacturing/boms', { q: debouncedBomSearch || undefined, active: 'all' });
      setBoms(res.rows);
    } catch (e) {
      error('Could not load BOMs', getErrorMessage(e));
    } finally {
      setBomLoading(false);
    }
  }, [debouncedBomSearch, error]);

  const loadProduction = useCallback(async () => {
    setProdLoading(true);
    try {
      setProduction(await api.get<Paginated<ProductionRow>>('/manufacturing/production', {
        q: debouncedProdSearch || undefined, status: prodStatus, page, limit,
      }));
    } catch (e) {
      error('Could not load production orders', getErrorMessage(e));
    } finally {
      setProdLoading(false);
    }
  }, [debouncedProdSearch, prodStatus, page, limit, error]);

  const loadProducts = useCallback(async () => {
    try {
      const res = await api.get<{ rows: Product[] }>('/products', { limit: 200, status: 'active' });
      setProducts(res.rows);
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => { void loadBoms(); }, [loadBoms]);
  useEffect(() => { void loadProduction(); }, [loadProduction]);
  useEffect(() => { void loadProducts(); }, [loadProducts]);
  useEffect(() => { setPage(1); }, [debouncedProdSearch, prodStatus, limit]);

  const productOptions: SelectOption[] = products.map((p) => ({
    value: p.id,
    label: p.name,
    sublabel: p.code,
    meta: `Stock ${num(p.current_stock)} ${p.unit} · cost ${inr(p.avg_cost || p.purchase_price)}`,
  }));

  const bomOptions: SelectOption[] = boms.filter((b) => b.active).map((b) => ({
    value: b.id,
    label: b.name,
    sublabel: b.product_name,
    meta: `Output ${num(b.output_qty)} ${b.product_unit || ''} · unit cost ${inr(b.estimated_unit_cost || 0)}`,
  }));

  const openNewBom = () => {
    setEditingBom(null);
    setBomForm(blankBom());
    setBomOpen(true);
  };

  const openEditBom = async (bom: BomRow) => {
    setEditingBom(bom);
    setBomForm(blankBom());
    setBomOpen(true);
    try {
      const res = await api.get<{ bom: BomDetail }>(`/manufacturing/boms/${bom.id}`);
      const b = res.bom;
      setBomForm({
        name: b.name,
        product_id: b.product_id,
        output_qty: String(b.output_qty),
        notes: b.notes || '',
        active: !!b.active,
        materials: (b.items || []).map((it) => ({
          material_id: it.material_id,
          quantity: String(it.quantity),
          wastage_pct: String(it.wastage_pct || 0),
        })),
      });
    } catch (e) {
      error('Could not load BOM', getErrorMessage(e));
      setBomOpen(false);
    }
  };

  const bomMaterialCost = useMemo(() => bomForm.materials.reduce((acc, m) => {
    const product = products.find((x) => x.id === m.material_id);
    const qty = Number(m.quantity) || 0;
    const wastage = Number(m.wastage_pct) || 0;
    return acc + Math.round(qty * (1 + wastage / 100) * (product?.avg_cost || product?.purchase_price || 0));
  }, 0), [bomForm.materials, products]);

  const saveBom = async () => {
    if (!bomForm.name.trim()) { error('BOM name is required'); return; }
    if (!bomForm.product_id) { error('Select the finished product'); return; }
    if (!(Number(bomForm.output_qty) > 0)) { error('Output quantity must be greater than zero'); return; }
    const items = bomForm.materials
      .filter((m) => m.material_id && Number(m.quantity) > 0)
      .map((m) => ({ material_id: m.material_id, quantity: Number(m.quantity), wastage_pct: Number(m.wastage_pct) || 0 }));
    if (!items.length) { error('Add at least one raw material with a quantity'); return; }
    setBomBusy(true);
    try {
      const body = {
        name: bomForm.name.trim(), product_id: bomForm.product_id, output_qty: Number(bomForm.output_qty),
        notes: bomForm.notes || null, active: bomForm.active, items,
      };
      if (editingBom) await api.put(`/manufacturing/boms/${editingBom.id}`, body);
      else await api.post('/manufacturing/boms', body);
      success(editingBom ? 'BOM updated' : 'BOM created', `${bomForm.name.trim()} · ${items.length} material(s)`);
      setBomOpen(false);
      await Promise.all([loadBoms(), loadProducts()]);
    } catch (e) {
      error('Could not save BOM', getErrorMessage(e));
    } finally {
      setBomBusy(false);
    }
  };

  const removeBom = async () => {
    if (!deleteBom) return;
    try {
      const res = await api.del<any>(`/manufacturing/boms/${deleteBom.id}`);
      success(res.archived ? 'BOM deactivated' : 'BOM deleted', res.archived ? 'It has production history, so it was deactivated instead.' : undefined);
      await loadBoms();
    } catch (e) {
      error('Could not delete BOM', getErrorMessage(e));
    }
  };

  const loadBomDetail = async (id: number) => {
    setBomLoadingDetail(true);
    try {
      const res = await api.get<{ bom: BomDetail }>(`/manufacturing/boms/${id}`);
      setProduceBom(res.bom);
    } catch (e) {
      error('Could not load BOM details', getErrorMessage(e));
      setProduceBom(null);
    } finally {
      setBomLoadingDetail(false);
    }
  };

  const openProduce = (bom?: BomRow) => {
    setProduceBomId(bom?.id ?? null);
    setProduceBom(null);
    setProduceForm({
      quantity: bom ? String(bom.output_qty) : '1', production_date: todayISO(), wastage_qty: '0',
      labour_cost: '', overhead_cost: '', notes: '',
    });
    setProduceOpen(true);
    if (bom) void loadBomDetail(bom.id);
  };

  const pickProduceBom = (id: number | null) => {
    setProduceBomId(id);
    setProduceBom(null);
    if (id) void loadBomDetail(id);
  };

  const batchFactor = produceBom && Number(produceForm.quantity) > 0
    ? Number(produceForm.quantity) / Number(produceBom.output_qty)
    : 0;

  const consumption = (produceBom?.items || []).map((it) => {
    const needed = Math.round(Number(it.quantity) * batchFactor * (1 + (Number(it.wastage_pct) || 0) / 100) * 1000) / 1000;
    const unitCost = it.material_cost || it.material_purchase_price || 0;
    return {
      ...it,
      needed,
      unitCost,
      cost: Math.round(needed * unitCost),
      available: it.material_stock || 0,
      short: needed > (it.material_stock || 0),
    };
  });

  const estimatedMaterial = consumption.reduce((acc, c) => acc + c.cost, 0);
  const estimatedTotal = estimatedMaterial + toPaise(produceForm.labour_cost) + toPaise(produceForm.overhead_cost);
  const estimatedUnit = Number(produceForm.quantity) > 0 ? Math.round(estimatedTotal / Number(produceForm.quantity)) : 0;
  const hasShortage = consumption.some((c) => c.short);

  const submitProduce = async () => {
    if (!produceBomId) { error('Select a BOM'); return; }
    if (!(Number(produceForm.quantity) > 0)) { error('Enter a production quantity greater than zero'); return; }
    if (!produceBom) { error('BOM details are still loading'); return; }
    if (hasShortage) {
      error('Insufficient raw material stock', 'Replenish the highlighted materials or reduce the batch quantity.');
      return;
    }
    setProduceBusy(true);
    try {
      const res = await api.post<{ order: any }>('/manufacturing/production', {
        bom_id: produceBomId,
        quantity: Number(produceForm.quantity),
        production_date: produceForm.production_date,
        wastage_qty: Number(produceForm.wastage_qty) || 0,
        labour_cost: toPaise(produceForm.labour_cost),
        overhead_cost: toPaise(produceForm.overhead_cost),
        notes: produceForm.notes || null,
      });
      success('Production completed', `${res.order.order_no} · ${num(res.order.quantity)} units · ${inr(res.order.total_cost)}`);
      setProduceOpen(false);
      await Promise.all([loadProduction(), loadBoms(), loadProducts()]);
    } catch (e) {
      error('Could not record production', getErrorMessage(e));
    } finally {
      setProduceBusy(false);
    }
  };

  const openDetail = async (order: ProductionRow) => {
    setDetail(order);
    setDetailLoading(true);
    try {
      const res = await api.get<{ order: any }>(`/manufacturing/production/${order.id}`);
      setDetail(res.order);
    } catch (e) {
      error('Could not load production details', getErrorMessage(e));
    } finally {
      setDetailLoading(false);
    }
  };

  const doCancelOrder = async (reason?: string) => {
    if (!cancelOrder) return;
    try {
      await api.post(`/manufacturing/production/${cancelOrder.id}/cancel`, { reason });
      success('Production reversed', 'Consumed materials were returned to stock.');
      setCancelOrder(null);
      setDetail(null);
      await Promise.all([loadProduction(), loadProducts()]);
    } catch (e) {
      error('Could not cancel production', getErrorMessage(e));
    }
  };

  if (!enabled) {
    return (
      <div>
        <PageHeader title="Manufacturing" subtitle="Bill of materials and production orders." badge={<Badge tone="amber">Module disabled</Badge>} />
        <Card className="p-8 text-center">
          <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-amber-50 text-amber-600"><Factory size={26} /></span>
          <h2 className="mt-4 text-lg font-bold text-ink-900">Manufacturing is turned off</h2>
          <p className="mx-auto mt-1 max-w-md text-sm text-ink-500">
            Enable the manufacturing module in Settings → Modules to create bills of materials and record production runs.
            Raw material and finished goods stock update automatically.
          </p>
          <div className="mt-5 flex justify-center gap-2">
            {hasPerm('settings.write') && (
              <Link to="/settings"><Button variant="primary"><Cog size={15} /> Open settings</Button></Link>
            )}
            <Link to="/inventory"><Button variant="secondary">Go to inventory</Button></Link>
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title="Manufacturing"
        subtitle="Convert raw materials into finished goods with a full audit trail."
        badge={<Badge tone="green">Enabled</Badge>}
        actions={<>
          <Button size="sm" variant="secondary" loading={prodLoading || bomLoading}
            onClick={() => { void loadBoms(); void loadProduction(); void loadProducts(); }}>
            <RefreshCw size={14} /> Refresh
          </Button>
          {canWrite && <Button size="sm" variant="secondary" onClick={openNewBom}><Layers size={14} /> New BOM</Button>}
          {canWrite && (
            <Button size="sm" variant="primary" onClick={() => openProduce()} disabled={!boms.some((b) => b.active)}>
              <Factory size={14} /> Record production
            </Button>
          )}
        </>}
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Active BOMs" value={num(boms.filter((b) => b.active).length)} sub={`${boms.length} total`} icon={<Layers size={18} />} />
        <StatCard label="Production orders" value={num(production?.total || 0)} sub="All time" icon={<Factory size={18} />} tone="brand" />
        <StatCard label="Produced (page)" value={num((production?.rows || []).reduce((a, r) => a + r.quantity, 0))} sub="Units in view" icon={<Package size={18} />} tone="green" />
        <StatCard label="Production cost (page)" value={inr((production?.rows || []).reduce((a, r) => a + r.total_cost, 0))} sub="Material + labour + overhead" icon={<Wrench size={18} />} tone="violet" />
      </div>

      <div className="mt-4">
        <Tabs
          value={tab}
          onChange={setTab}
          items={[
            { key: 'production', label: 'Production orders', count: production?.total || 0 },
            { key: 'boms', label: 'Bills of materials', count: boms.length },
          ]}
        />
      </div>

      {tab === 'production' ? (
        <SectionCard
          className="mt-3"
          bodyClassName="p-0"
          title="Production orders"
          subtitle="Completed batches consume raw materials and add finished stock."
          actions={<div className="flex flex-wrap items-center gap-2">
            <SearchInput value={prodSearch} onChange={setProdSearch} placeholder="Search order or product…" className="w-56" />
            <Select value={prodStatus} onChange={(e) => setProdStatus(e.target.value)} className="h-9 w-auto py-1.5 text-[13px]">
              <option value="all">All statuses</option>
              <option value="completed">Completed</option>
              <option value="cancelled">Cancelled</option>
            </Select>
          </div>}
        >
          <DataTable
            rows={production?.rows || []}
            loading={prodLoading}
            rowKey={(r) => r.id}
            onRowClick={(r) => void openDetail(r)}
            empty={<EmptyState title="No production orders" message="Create a BOM, then record your first production batch."
              action={canWrite ? <Button size="sm" variant="primary" onClick={() => openProduce()} disabled={!boms.some((b) => b.active)}><Factory size={14} /> Record production</Button> : undefined} />}
            columns={[
              { key: 'order_no', header: 'Order', render: (r) => (
                <div>
                  <span className="font-semibold text-ink-900">{r.order_no}</span>
                  {r.bom_name && <span className="block max-w-[180px] truncate text-[10px] text-ink-400">{r.bom_name}</span>}
                </div>
              ) },
              { key: 'production_date', header: 'Date', render: (r) => formatDate(r.production_date) },
              { key: 'product_name', header: 'Product', render: (r) => <span className="block max-w-[190px] truncate font-medium text-ink-800">{r.product_name}</span> },
              { key: 'quantity', header: 'Qty', align: 'right', render: (r) => <span className="font-semibold">{num(r.quantity)} <span className="text-[10px] font-normal text-ink-400">{r.product_unit}</span></span> },
              { key: 'material_cost', header: 'Material', align: 'right', hideOnMobile: true, render: (r) => inr(r.material_cost) },
              { key: 'labour_cost', header: 'Labour', align: 'right', hideOnMobile: true, render: (r) => inr(r.labour_cost) },
              { key: 'total_cost', header: 'Total cost', align: 'right', render: (r) => <span className="font-semibold text-ink-900">{inr(r.total_cost)}</span> },
              { key: 'status', header: 'Status', align: 'center', render: (r) => <Badge tone={r.status === 'completed' ? 'green' : 'gray'}>{r.status}</Badge> },
              { key: 'actions', header: '', align: 'right', render: (r) => (
                <div className="flex justify-end gap-0.5" onClick={(e) => e.stopPropagation()}>
                  <button onClick={() => void openDetail(r)} className="rounded-lg p-1.5 text-ink-400 hover:bg-ink-100" title="View"><Package size={15} /></button>
                  {canWrite && r.status === 'completed' && (
                    <button onClick={() => setCancelOrder(r)} className="rounded-lg p-1.5 text-rose-400 hover:bg-rose-50" title="Reverse"><RotateCcw size={15} /></button>
                  )}
                </div>
              ) },
            ]}
          />
          {production && production.total > 0 && (
            <Pagination page={production.page} pages={production.pages} total={production.total} limit={limit}
              onPage={setPage} onLimit={setLimit} label="production orders" />
          )}
        </SectionCard>
      ) : (
        <SectionCard
          className="mt-3"
          bodyClassName="p-0"
          title="Bills of materials"
          subtitle="Define the raw materials and wastage for each finished product."
          actions={<div className="flex flex-wrap items-center gap-2">
            <SearchInput value={bomSearch} onChange={setBomSearch} placeholder="Search BOM or product…" className="w-56" />
            {canWrite && <Button size="sm" variant="primary" onClick={openNewBom}><Plus size={14} /> New BOM</Button>}
          </div>}
        >
          <DataTable
            rows={boms}
            loading={bomLoading}
            rowKey={(r) => r.id}
            empty={<EmptyState title="No bills of materials" message="Create a BOM to start manufacturing finished products."
              action={canWrite ? <Button size="sm" variant="primary" onClick={openNewBom}><Plus size={14} /> New BOM</Button> : undefined} />}
            columns={[
              { key: 'name', header: 'BOM', render: (r) => (
                <div>
                  <span className="font-semibold text-ink-900">{r.name}</span>
                  <span className="block text-[10px] text-ink-400">{r.material_count || 0} material(s)</span>
                </div>
              ) },
              { key: 'product_name', header: 'Finished product', render: (r) => (
                <div>
                  <span className="block max-w-[190px] truncate font-medium text-ink-800">{r.product_name}</span>
                  {r.product_code && <span className="font-mono text-[10px] text-ink-400">{r.product_code}</span>}
                </div>
              ) },
              { key: 'output_qty', header: 'Output', align: 'right', render: (r) => <span>{num(r.output_qty)} <span className="text-[10px] text-ink-400">{r.product_unit}</span></span> },
              { key: 'estimated_material_cost', header: 'Material cost', align: 'right', hideOnMobile: true, render: (r) => inr(r.estimated_material_cost || 0) },
              { key: 'estimated_unit_cost', header: 'Unit cost', align: 'right', render: (r) => <span className="font-semibold text-ink-900">{inr(r.estimated_unit_cost || 0)}</span> },
              { key: 'active', header: 'Status', align: 'center', render: (r) => <Badge tone={r.active ? 'green' : 'gray'}>{r.active ? 'Active' : 'Inactive'}</Badge> },
              { key: 'actions', header: '', align: 'right', render: (r) => (
                <div className="flex justify-end gap-0.5">
                  {canWrite && <button onClick={() => void openEditBom(r)} className="rounded-lg p-1.5 text-ink-400 hover:bg-ink-100" title="Edit"><Pencil size={15} /></button>}
                  {canWrite && <button onClick={() => setDeleteBom(r)} className="rounded-lg p-1.5 text-rose-400 hover:bg-rose-50" title="Delete"><Trash2 size={15} /></button>}
                  {canWrite && <Button size="xs" variant="ghost" disabled={!r.active} onClick={() => openProduce(r)}>Produce</Button>}
                </div>
              ) },
            ]}
          />
        </SectionCard>
      )}

      <Modal
        open={bomOpen}
        onClose={() => setBomOpen(false)}
        title={editingBom ? 'Edit BOM' : 'New BOM'}
        size="lg"
        footer={<>
          <Button variant="secondary" onClick={() => setBomOpen(false)}>Cancel</Button>
          <Button variant="primary" loading={bomBusy} onClick={() => void saveBom()}>{editingBom ? 'Save changes' : 'Create BOM'}</Button>
        </>}
      >
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="BOM name" required>
              <Input value={bomForm.name} onChange={(e) => setBomForm({ ...bomForm, name: e.target.value })} placeholder="e.g. Hex bolt M10 assembly" />
            </Field>
            <Field label="Output quantity" required>
              <Input type="number" min={0} step="0.001" value={bomForm.output_qty} onChange={(e) => setBomForm({ ...bomForm, output_qty: e.target.value })} />
            </Field>
            <Field label="Finished product" required className="sm:col-span-2">
              <SearchSelect value={bomForm.product_id} onChange={(v) => setBomForm({ ...bomForm, product_id: v === null ? null : Number(v) })}
                options={productOptions} placeholder="Select the product produced by this BOM…" />
            </Field>
          </div>

          <div className="rounded-xl border border-ink-100">
            <div className="flex items-center justify-between border-b border-ink-100 px-3 py-2.5">
              <div>
                <p className="text-sm font-semibold text-ink-900">Raw materials</p>
                <p className="text-[11px] text-ink-400">Quantity per output batch · wastage % allowed</p>
              </div>
              <Button size="xs" variant="secondary"
                onClick={() => setBomForm((f) => ({ ...f, materials: [...f.materials, { material_id: null, quantity: '1', wastage_pct: '0' }] }))}>
                <Plus size={13} /> Add material
              </Button>
            </div>
            <div className="divide-y divide-ink-50">
              {bomForm.materials.map((m, i) => (
                <div key={i} className="grid gap-2 p-3 sm:grid-cols-[minmax(0,1fr)_100px_100px_36px] sm:items-center">
                  <SearchSelect
                    value={m.material_id}
                    onChange={(v) => setBomForm((f) => ({
                      ...f,
                      materials: f.materials.map((x, idx) => idx === i ? { ...x, material_id: v === null ? null : Number(v) } : x),
                    }))}
                    options={productOptions}
                    placeholder="Select material…"
                    clearable
                  />
                  <Input type="number" min={0} step="0.001" value={m.quantity}
                    onChange={(e) => setBomForm((f) => ({ ...f, materials: f.materials.map((x, idx) => idx === i ? { ...x, quantity: e.target.value } : x) }))}
                    placeholder="Qty" title="Quantity" />
                  <Input type="number" min={0} step="0.01" value={m.wastage_pct}
                    onChange={(e) => setBomForm((f) => ({ ...f, materials: f.materials.map((x, idx) => idx === i ? { ...x, wastage_pct: e.target.value } : x) }))}
                    placeholder="Wastage %" title="Wastage %" />
                  <button
                    onClick={() => setBomForm((f) => ({
                      ...f,
                      materials: f.materials.length > 1 ? f.materials.filter((_x, idx) => idx !== i) : f.materials,
                    }))}
                    className="grid h-9 w-9 place-items-center rounded-lg text-ink-400 hover:bg-rose-50 hover:text-rose-600"
                    title="Remove"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-ink-50 px-3 py-2.5 text-sm">
            <span className="text-ink-500">Estimated material cost</span>
            <span className="font-bold text-ink-900">
              {inr(bomMaterialCost)}
              <span className="ml-1 text-xs font-normal text-ink-400">
                · {inr(Number(bomForm.output_qty) > 0 ? Math.round(bomMaterialCost / Number(bomForm.output_qty)) : 0)} / unit
              </span>
            </span>
          </div>

          <Field label="Notes">
            <Textarea value={bomForm.notes} onChange={(e) => setBomForm({ ...bomForm, notes: e.target.value })} className="min-h-[64px]" />
          </Field>
          {editingBom && <Checkbox checked={bomForm.active} onChange={(v) => setBomForm({ ...bomForm, active: v })} label="Active BOM" hint="Inactive BOMs cannot be produced." />}
        </div>
      </Modal>

      <Modal
        open={produceOpen}
        onClose={() => setProduceOpen(false)}
        title="Record production"
        size="lg"
        footer={<>
          <Button variant="secondary" onClick={() => setProduceOpen(false)}>Cancel</Button>
          <Button variant="primary" loading={produceBusy} disabled={hasShortage || !produceBom} onClick={() => void submitProduce()}>
            <Factory size={15} /> Complete production
          </Button>
        </>}
      >
        <div className="space-y-4">
          <Field label="Bill of materials" required>
            <SearchSelect value={produceBomId} onChange={(v) => pickProduceBom(v === null ? null : Number(v))}
              options={bomOptions} placeholder="Select an active BOM…" />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Production quantity" required>
              <Input type="number" min={0} step="0.001" value={produceForm.quantity} onChange={(e) => setProduceForm({ ...produceForm, quantity: e.target.value })} />
            </Field>
            <Field label="Production date" required>
              <Input type="date" value={produceForm.production_date} onChange={(e) => setProduceForm({ ...produceForm, production_date: e.target.value })} />
            </Field>
            <Field label="Wastage quantity" hint="Recorded in the production notes">
              <Input type="number" min={0} step="0.001" value={produceForm.wastage_qty} onChange={(e) => setProduceForm({ ...produceForm, wastage_qty: e.target.value })} />
            </Field>
            <div />
            <Field label="Labour cost (₹)">
              <Input type="number" min={0} step="0.01" value={produceForm.labour_cost} onChange={(e) => setProduceForm({ ...produceForm, labour_cost: e.target.value })} />
            </Field>
            <Field label="Overhead cost (₹)">
              <Input type="number" min={0} step="0.01" value={produceForm.overhead_cost} onChange={(e) => setProduceForm({ ...produceForm, overhead_cost: e.target.value })} />
            </Field>
          </div>

          {bomLoadingDetail && <PageLoader />}
          {produceBom && consumption.length > 0 && (
            <div className="overflow-x-auto rounded-xl border border-ink-100">
              <table className="w-full min-w-[520px] border-collapse text-sm">
                <thead>
                  <tr className="border-b border-ink-100 bg-ink-50/70">
                    <th className="th">Material</th>
                    <th className="th text-right">Required</th>
                    <th className="th text-right">Available</th>
                    <th className="th text-right">Cost</th>
                  </tr>
                </thead>
                <tbody>
                  {consumption.map((c) => (
                    <tr key={c.material_id} className={`border-b border-ink-50 last:border-0 ${c.short ? 'bg-rose-50/60' : ''}`}>
                      <td className="td">
                        <span className="font-medium text-ink-800">{c.material_name}</span>
                        {c.material_code && <span className="ml-1.5 font-mono text-[10px] text-ink-400">{c.material_code}</span>}
                      </td>
                      <td className={`td text-right num ${c.short ? 'font-semibold text-rose-700' : ''}`}>{num(c.needed)} {c.material_unit}</td>
                      <td className="td text-right num text-ink-500">{num(c.available)} {c.material_unit}</td>
                      <td className="td text-right num">{inr(c.cost)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {hasShortage && (
            <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
              Some materials are short. Replenish stock or reduce the batch quantity before producing.
            </p>
          )}

          <div className="grid gap-2 rounded-xl bg-ink-50 px-3 py-3 text-sm sm:grid-cols-3">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wide text-ink-400">Material</p>
              <p className="font-semibold text-ink-900 num">{inr(estimatedMaterial)}</p>
            </div>
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wide text-ink-400">Total cost</p>
              <p className="font-bold text-ink-900 num">{inr(estimatedTotal)}</p>
            </div>
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wide text-ink-400">Cost / unit</p>
              <p className="font-semibold text-ink-900 num">{inr(estimatedUnit)}</p>
            </div>
          </div>
          <Field label="Notes">
            <Textarea value={produceForm.notes} onChange={(e) => setProduceForm({ ...produceForm, notes: e.target.value })} className="min-h-[64px]" />
          </Field>
        </div>
      </Modal>

      <Modal
        open={!!detail}
        onClose={() => setDetail(null)}
        title={detail?.order_no || 'Production order'}
        size="lg"
        footer={<>
          <Button variant="secondary" onClick={() => setDetail(null)}>Close</Button>
          {canWrite && detail?.status === 'completed' && (
            <Button variant="danger" onClick={() => setCancelOrder(detail)}><RotateCcw size={14} /> Reverse production</Button>
          )}
        </>}
      >
        {detailLoading && !detail?.consumption ? <PageLoader /> : detail ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wide text-ink-400">Product</p>
                <p className="text-sm font-semibold text-ink-900">{detail.product_name}</p>
              </div>
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wide text-ink-400">Quantity</p>
                <p className="text-sm font-semibold text-ink-900">{num(detail.quantity)} {detail.product_unit}</p>
              </div>
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wide text-ink-400">Date</p>
                <p className="text-sm font-semibold text-ink-900">{formatDate(detail.production_date)}</p>
              </div>
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wide text-ink-400">Status</p>
                <Badge tone={detail.status === 'completed' ? 'green' : 'gray'}>{detail.status}</Badge>
              </div>
            </div>

            <div className="grid gap-2 rounded-xl bg-ink-50 px-3 py-3 text-sm sm:grid-cols-4">
              <div><p className="text-[10px] uppercase tracking-wide text-ink-400">Material</p><p className="font-semibold num">{inr(detail.material_cost)}</p></div>
              <div><p className="text-[10px] uppercase tracking-wide text-ink-400">Labour</p><p className="font-semibold num">{inr(detail.labour_cost)}</p></div>
              <div><p className="text-[10px] uppercase tracking-wide text-ink-400">Overhead</p><p className="font-semibold num">{inr(detail.overhead_cost)}</p></div>
              <div><p className="text-[10px] uppercase tracking-wide text-ink-400">Total</p><p className="font-bold num">{inr(detail.total_cost)}</p></div>
            </div>

            <div className="overflow-x-auto rounded-xl border border-ink-100">
              <table className="w-full min-w-[480px] border-collapse text-sm">
                <thead>
                  <tr className="border-b border-ink-100 bg-ink-50/70">
                    <th className="th">Consumed material</th>
                    <th className="th text-right">Quantity</th>
                    <th className="th text-right">Unit cost</th>
                    <th className="th text-right">Cost</th>
                  </tr>
                </thead>
                <tbody>
                  {(detail.consumption || []).map((c: any) => (
                    <tr key={c.id} className="border-b border-ink-50 last:border-0">
                      <td className="td">
                        {c.material_name}
                        {c.material_code && <span className="ml-1.5 font-mono text-[10px] text-ink-400">{c.material_code}</span>}
                      </td>
                      <td className="td text-right num">{num(c.quantity)} {c.material_unit}</td>
                      <td className="td text-right num">{inr(c.unit_cost)}</td>
                      <td className="td text-right num">{inr(c.cost)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {detail.notes && (
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wide text-ink-400">Notes</p>
                <p className="mt-1 whitespace-pre-line text-xs text-ink-600">{detail.notes}</p>
              </div>
            )}
          </div>
        ) : null}
      </Modal>

      <ConfirmDialog
        open={!!deleteBom}
        onClose={() => setDeleteBom(null)}
        onConfirm={removeBom}
        title="Delete BOM?"
        confirmLabel="Delete / deactivate"
        message={<>Delete <span className="font-semibold">{deleteBom?.name}</span>? If it has production history it will be deactivated instead to preserve records.</>}
      />
      <ConfirmDialog
        open={!!cancelOrder}
        onClose={() => setCancelOrder(null)}
        onConfirm={doCancelOrder}
        title="Reverse production?"
        confirmLabel="Reverse production"
        requireReason
        reasonLabel="Reversal reason"
        tone="amber"
        message={<>Reverse <span className="font-semibold">{cancelOrder?.order_no}</span>? Consumed raw materials will be returned to stock and the finished quantity removed.</>}
      />
    </div>
  );
}
