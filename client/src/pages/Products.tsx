import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Archive, Boxes, Copy, Download, Edit3, Eye, FileSpreadsheet, IndianRupee, Layers, Package,
  PackageCheck, PackageX, Plus, RefreshCw, Settings2, SlidersHorizontal, Trash2, Upload,
} from 'lucide-react';
import { api, download, getErrorMessage } from '../lib/api';
import { useToast } from '../context/ToastContext';
import { useAuth } from '../context/AuthContext';
import { Paginated, Product } from '../lib/types';
import { formatDate, fromPaise, inr, num, toPaise } from '../lib/format';
import { useDebounced } from '../lib/hooks';
import { GST_RATES, UNITS } from '../lib/states';
import {
  Badge, Button, Card, Checkbox, ConfirmDialog, DataTable, EmptyState, Field, Input, Modal, PageHeader,
  Pagination, SearchInput, SectionCard, Select, StatCard, Tabs, Textarea, cn,
} from '../components/ui';

interface Category { id: number; name: string; description?: string; product_count?: number }

interface ProductForm {
  name: string; code: string; barcode: string; category_id: string; subcategory: string; description: string;
  hsn_code: string; gst_rate: string; unit: string; purchase_price: string; selling_price: string;
  wholesale_price: string; min_stock: string; opening_stock: string; storage_location: string;
  status: string; is_manufactured: boolean;
}

const emptyForm: ProductForm = {
  name: '', code: '', barcode: '', category_id: '', subcategory: '', description: '', hsn_code: '',
  gst_rate: '18', unit: 'PCS', purchase_price: '0', selling_price: '0', wholesale_price: '0',
  min_stock: '0', opening_stock: '0', storage_location: '', status: 'active', is_manufactured: false,
};

function formFromProduct(p: Product): ProductForm {
  return {
    name: p.name, code: p.code, barcode: p.barcode || '', category_id: p.category_id ? String(p.category_id) : '',
    subcategory: p.subcategory || '', description: p.description || '', hsn_code: p.hsn_code || '',
    gst_rate: String(p.gst_rate), unit: p.unit || 'PCS', purchase_price: fromPaise(p.purchase_price),
    selling_price: fromPaise(p.selling_price), wholesale_price: fromPaise(p.wholesale_price),
    min_stock: String(p.min_stock), opening_stock: '0', storage_location: p.storage_location || '',
    status: p.status, is_manufactured: !!p.is_manufactured,
  };
}

export default function Products() {
  const { success, error, info } = useToast();
  const { hasPerm } = useAuth();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const canWrite = hasPerm('products.write');

  const [search, setSearch] = useState('');
  const debounced = useDebounced(search, 300);
  const [categoryId, setCategoryId] = useState('');
  const [status, setStatus] = useState('all');
  const [stockStatus, setStockStatus] = useState('all');
  const [sort, setSort] = useState('created_at');
  const [order, setOrder] = useState('desc');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(20);
  const [data, setData] = useState<Paginated<Product> | null>(null);
  const [loading, setLoading] = useState(true);
  const [categories, setCategories] = useState<Category[]>([]);
  const [selected, setSelected] = useState<Set<number>>(new Set());

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);
  const [form, setForm] = useState<ProductForm>(emptyForm);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const [detailId, setDetailId] = useState<number | null>(null);
  const [detail, setDetail] = useState<Product | null>(null);
  const [detailTab, setDetailTab] = useState('overview');
  const [detailLoading, setDetailLoading] = useState(false);

  const [categoryOpen, setCategoryOpen] = useState(false);
  const [categoryName, setCategoryName] = useState('');
  const [categoryEdit, setCategoryEdit] = useState<Category | null>(null);

  const [bulkPriceOpen, setBulkPriceOpen] = useState(false);
  const [bulkPrice, setBulkPrice] = useState({ field: 'selling_price', mode: 'percent', value: '' });
  const [bulkStockOpen, setBulkStockOpen] = useState(false);
  const [bulkStock, setBulkStock] = useState({ mode: 'add', value: '', reason: '' });

  const [removeTarget, setRemoveTarget] = useState<Product | null>(null);
  const [importing, setImporting] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get<Paginated<Product>>('/products', {
        q: debounced || undefined, category_id: categoryId || undefined, status: status === 'all' ? undefined : status,
        stock_status: stockStatus === 'all' ? undefined : stockStatus, sort, order, page, limit,
      });
      setData(res);
    } catch (e) {
      error('Could not load products', getErrorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [debounced, categoryId, status, stockStatus, sort, order, page, limit, error]);

  const loadCategories = useCallback(async () => {
    try {
      const res = await api.get<{ rows: Category[] }>('/categories');
      setCategories(res.rows);
    } catch { /* ignore */ }
  }, []);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { void loadCategories(); }, [loadCategories]);
  useEffect(() => { setPage(1); }, [debounced, categoryId, status, stockStatus, limit]);

  const openDetail = useCallback(async (id: number) => {
    setDetailId(id);
    setDetailTab('overview');
    setDetailLoading(true);
    try {
      const res = await api.get<{ product: Product }>(`/products/${id}`);
      setDetail(res.product);
    } catch (e) {
      error('Could not load product', getErrorMessage(e));
      setDetailId(null);
    } finally {
      setDetailLoading(false);
    }
  }, [error]);

  useEffect(() => {
    const openId = Number(params.get('open'));
    if (openId) {
      void openDetail(openId);
      const next = new URLSearchParams(params);
      next.delete('open');
      setParams(next, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const summary = data?.summary || { products: 0, stock_value: 0, low_stock: 0, out_of_stock: 0 };
  const rows = data?.rows || [];
  const allSelected = rows.length > 0 && rows.every((r) => selected.has(r.id));

  const resetFilters = () => { setSearch(''); setCategoryId(''); setStatus('all'); setStockStatus('all'); setSort('created_at'); setOrder('desc'); setPage(1); };

  const openCreate = () => {
    setEditing(null);
    setForm(emptyForm);
    setFormError('');
    setFormOpen(true);
  };

  const openEdit = (p: Product) => {
    setEditing(p);
    setForm(formFromProduct(p));
    setFormError('');
    setFormOpen(true);
  };

  const saveProduct = async () => {
    setFormError('');
    if (!form.name.trim()) { setFormError('Product name is required.'); return; }
    if (!form.code.trim()) { setFormError('Product code / SKU is required.'); return; }
    setSaving(true);
    try {
      const body: any = {
        name: form.name.trim(), code: form.code.trim(), barcode: form.barcode.trim() || null,
        category_id: form.category_id ? Number(form.category_id) : null, subcategory: form.subcategory.trim() || null,
        description: form.description.trim() || null, hsn_code: form.hsn_code.trim() || null, gst_rate: Number(form.gst_rate),
        unit: form.unit, purchase_price: toPaise(form.purchase_price), selling_price: toPaise(form.selling_price),
        wholesale_price: toPaise(form.wholesale_price), min_stock: Number(form.min_stock) || 0,
        storage_location: form.storage_location.trim() || null, status: form.status, is_manufactured: form.is_manufactured,
      };
      if (!editing) body.opening_stock = Number(form.opening_stock) || 0;
      if (editing) {
        await api.patch(`/products/${editing.id}`, body);
        success('Product updated', `${body.name} saved.`);
      } else {
        await api.post('/products', body);
        success('Product created', `${body.name} added to catalogue.`);
      }
      setFormOpen(false);
      void load();
      void loadCategories();
      if (detailId === (editing?.id ?? -1)) void openDetail(detailId!);
    } catch (e) {
      setFormError(getErrorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const duplicateProduct = async (p: Product) => {
    try {
      const res = await api.post<{ product: Product }>(`/products/${p.id}/duplicate`);
      success('Product duplicated', `${res.product.code} created as inactive.`);
      void load();
    } catch (e) {
      error('Could not duplicate product', getErrorMessage(e));
    }
  };

  const removeProduct = async () => {
    if (!removeTarget) return;
    try {
      const res = await api.del<{ archived?: boolean; deleted?: boolean; message?: string }>(`/products/${removeTarget.id}`);
      if (res.archived) info('Product archived', res.message || 'Historical transactions exist, so the product was archived.');
      else success('Product deleted', `${removeTarget.name} removed.`);
      setRemoveTarget(null);
      if (detailId === removeTarget.id) setDetailId(null);
      void load();
      void loadCategories();
    } catch (e) {
      error('Could not remove product', getErrorMessage(e));
    }
  };

  const saveBulkPrice = async () => {
    try {
      const value = bulkPrice.mode === 'percent' ? Number(bulkPrice.value) : toPaise(bulkPrice.value);
      if (!Number.isFinite(value)) { error('Enter a valid value'); return; }
      await api.post('/products/bulk-price', { ids: [...selected], field: bulkPrice.field, mode: bulkPrice.mode, value });
      success('Prices updated', `${selected.size} product(s) updated.`);
      setBulkPriceOpen(false);
      setSelected(new Set());
      setBulkPrice({ field: 'selling_price', mode: 'percent', value: '' });
      void load();
    } catch (e) {
      error('Could not update prices', getErrorMessage(e));
    }
  };

  const saveBulkStock = async () => {
    if (!bulkStock.reason.trim()) { error('A reason is required'); return; }
    try {
      const value = Number(bulkStock.value);
      if (!Number.isFinite(value)) { error('Enter a valid quantity'); return; }
      await api.post('/products/bulk-stock', { ids: [...selected], mode: bulkStock.mode, value, reason: bulkStock.reason.trim() });
      success('Stock updated', `${selected.size} product(s) adjusted.`);
      setBulkStockOpen(false);
      setSelected(new Set());
      setBulkStock({ mode: 'add', value: '', reason: '' });
      void load();
    } catch (e) {
      error('Could not update stock', getErrorMessage(e));
    }
  };

  const importFile = async (file: File) => {
    setImporting(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await api.upload<{ created: number; updated: number; errors: Array<{ row: number; error: string }> }>('/products/import', fd);
      success('Import finished', `${res.created} created · ${res.updated} updated · ${res.errors.length} failed.`);
      if (res.errors.length) info('Rows skipped', res.errors.slice(0, 3).map((e) => `Row ${e.row}: ${e.error}`).join(' · '));
      void load();
      void loadCategories();
    } catch (e) {
      error('Import failed', getErrorMessage(e));
    } finally {
      setImporting(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const saveCategory = async () => {
    if (!categoryName.trim()) { error('Category name is required'); return; }
    try {
      if (categoryEdit) await api.patch(`/categories/${categoryEdit.id}`, { name: categoryName.trim() });
      else await api.post('/categories', { name: categoryName.trim() });
      success(categoryEdit ? 'Category updated' : 'Category created');
      setCategoryName('');
      setCategoryEdit(null);
      void loadCategories();
    } catch (e) {
      error('Could not save category', getErrorMessage(e));
    }
  };

  const deleteCategory = async (cat: Category) => {
    try {
      await api.del(`/categories/${cat.id}`);
      success('Category deleted');
      void loadCategories();
    } catch (e) {
      error('Could not delete category', getErrorMessage(e));
    }
  };

  const tabs = useMemo(() => [
    { key: 'overview', label: 'Overview' },
    { key: 'movements', label: 'Movements' },
    { key: 'sales', label: 'Sales' },
    { key: 'purchases', label: 'Purchases' },
  ], []);

  return (
    <div>
      <PageHeader
        title="Products"
        subtitle="Your catalogue, pricing, GST rates and live stock position."
        actions={
          <>
            <Button size="sm" variant="secondary" onClick={() => void download('/products/template', 'product-import-template.xlsx')}><FileSpreadsheet size={14} /> Template</Button>
            <Button size="sm" variant="secondary" onClick={() => void download('/products/export', 'products.xlsx')}><Download size={14} /> Export</Button>
            {canWrite && (
              <>
                <Button size="sm" variant="secondary" loading={importing} onClick={() => fileRef.current?.click()}><Upload size={14} /> Import</Button>
                <input ref={fileRef} type="file" accept=".xlsx,.xls" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void importFile(f); }} />
                <Button size="sm" variant="secondary" onClick={() => setCategoryOpen(true)}><Layers size={14} /> Categories</Button>
                <Button size="sm" variant="primary" onClick={openCreate}><Plus size={15} /> New product</Button>
              </>
            )}
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Products" value={num(summary.products || 0)} sub={`${rows.length} shown on this page`} icon={<Package size={18} />} />
        <StatCard label="Stock value" value={inr(summary.stock_value || 0, { compact: true })} sub="At weighted-average cost" icon={<IndianRupee size={18} />} tone="green" />
        <StatCard label="Low stock" value={num(summary.low_stock || 0)} sub="At or below minimum" icon={<PackageCheck size={18} />} tone="amber" />
        <StatCard label="Out of stock" value={num(summary.out_of_stock || 0)} sub="Needs reorder" icon={<PackageX size={18} />} tone="rose" />
      </div>

      <Card className="mt-4 overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 border-b border-ink-100 p-3">
          <SearchInput value={search} onChange={setSearch} placeholder="Search name, code, barcode, HSN…" className="w-full sm:w-72" />
          <Select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} className="h-9 w-auto py-1.5 text-[13px]">
            <option value="">All categories</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
          <Select value={status} onChange={(e) => setStatus(e.target.value)} className="h-9 w-auto py-1.5 text-[13px]">
            <option value="all">All statuses</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
            <option value="archived">Archived</option>
          </Select>
          <Select value={stockStatus} onChange={(e) => setStockStatus(e.target.value)} className="h-9 w-auto py-1.5 text-[13px]">
            <option value="all">All stock</option>
            <option value="in">In stock</option>
            <option value="low">Low stock</option>
            <option value="out">Out of stock</option>
          </Select>
          <Select value={`${sort}:${order}`} onChange={(e) => { const [s, o] = e.target.value.split(':'); setSort(s); setOrder(o); }} className="h-9 w-auto py-1.5 text-[13px]">
            <option value="created_at:desc">Newest first</option>
            <option value="name:asc">Name A–Z</option>
            <option value="selling_price:desc">Highest price</option>
            <option value="current_stock:asc">Lowest stock</option>
            <option value="value:desc">Highest stock value</option>
          </Select>
          <Button size="sm" variant="secondary" loading={loading} onClick={() => void load()}><RefreshCw size={14} /> Refresh</Button>
        </div>

        {selected.size > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-b border-brand-100 bg-brand-50/60 px-3 py-2">
            <span className="text-[12px] font-semibold text-brand-800">{selected.size} selected</span>
            {canWrite && <Button size="xs" variant="secondary" onClick={() => setBulkPriceOpen(true)}><SlidersHorizontal size={13} /> Change prices</Button>}
            {hasPerm('inventory.write') && <Button size="xs" variant="secondary" onClick={() => setBulkStockOpen(true)}><Boxes size={13} /> Adjust stock</Button>}
            <Button size="xs" variant="ghost" onClick={() => setSelected(new Set())}>Clear</Button>
          </div>
        )}

        <DataTable
          rows={rows}
          loading={loading}
          rowKey={(r) => r.id}
          empty={<EmptyState title="No products found" message="Adjust your filters or add a new product." action={canWrite ? <Button size="sm" variant="primary" onClick={openCreate}><Plus size={14} /> New product</Button> : undefined} icon={<Package size={22} />} />}
          columns={[
            {
              key: 'select', header: <input type="checkbox" aria-label="Select all" checked={allSelected} onChange={(e) => {
                const next = new Set(selected);
                if (e.target.checked) rows.forEach((r) => next.add(r.id)); else rows.forEach((r) => next.delete(r.id));
                setSelected(next);
              }} className="h-3.5 w-3.5 rounded border-ink-300 text-brand-600" />, width: 32,
              render: (r) => <input type="checkbox" checked={selected.has(r.id)} aria-label={`Select ${r.name}`} onClick={(e) => e.stopPropagation()} onChange={(e) => {
                const next = new Set(selected); if (e.target.checked) next.add(r.id); else next.delete(r.id); setSelected(next);
              }} className="h-3.5 w-3.5 rounded border-ink-300 text-brand-600" />,
            },
            {
              key: 'name', header: 'Product', render: (r) => (
                <div className="min-w-0">
                  <span className="block max-w-[260px] truncate font-semibold text-ink-900">{r.name}</span>
                  <span className="flex flex-wrap items-center gap-1.5 text-[10px] text-ink-400">
                    <span className="font-mono">{r.code}</span>
                    {r.hsn_code && <span>· HSN {r.hsn_code}</span>}
                    {r.is_manufactured ? <Badge tone="violet" className="px-1.5 py-0 text-[9px]">Made</Badge> : null}
                  </span>
                </div>
              ),
            },
            { key: 'category_name', header: 'Category', hideOnMobile: true, render: (r) => <span className="text-ink-600">{r.category_name || '—'}</span> },
            {
              key: 'current_stock', header: 'Stock', align: 'right', render: (r) => (
                <div>
                  <span className={cn('font-semibold num', r.stock_status === 'out' ? 'text-rose-600' : r.stock_status === 'low' ? 'text-amber-600' : 'text-ink-800')}>{num(r.current_stock)}</span>
                  <span className="block text-[10px] text-ink-400">{r.unit} · min {num(r.min_stock)}</span>
                </div>
              ),
            },
            { key: 'selling_price', header: 'Selling', align: 'right', render: (r) => <div><span className="font-semibold num">{inr(r.selling_price)}</span><span className="block text-[10px] text-ink-400 num">Buy {inr(r.purchase_price)}</span></div> },
            { key: 'gst_rate', header: 'GST', align: 'center', hideOnMobile: true, render: (r) => <span className="num">{r.gst_rate}%</span> },
            { key: 'stock_value', header: 'Stock value', align: 'right', hideOnMobile: true, render: (r) => <span className="num text-ink-700">{inr(r.stock_value || 0)}</span> },
            { key: 'status', header: 'Status', align: 'center', hideOnMobile: true, render: (r) => <Badge tone={r.status === 'active' ? 'green' : r.status === 'archived' ? 'gray' : 'amber'}>{r.status}</Badge> },
            {
              key: 'actions', header: '', align: 'right', render: (r) => (
                <div className="flex items-center justify-end gap-0.5" onClick={(e) => e.stopPropagation()}>
                  <button onClick={() => void openDetail(r.id)} className="rounded-lg p-1.5 text-ink-400 hover:bg-ink-100 hover:text-ink-700" title="View"><Eye size={15} /></button>
                  {canWrite && <button onClick={() => openEdit(r)} className="rounded-lg p-1.5 text-ink-400 hover:bg-ink-100 hover:text-ink-700" title="Edit"><Edit3 size={15} /></button>}
                  {canWrite && <button onClick={() => void duplicateProduct(r)} className="rounded-lg p-1.5 text-ink-400 hover:bg-ink-100 hover:text-ink-700" title="Duplicate"><Copy size={15} /></button>}
                  {canWrite && <button onClick={() => setRemoveTarget(r)} className="rounded-lg p-1.5 text-ink-400 hover:bg-rose-50 hover:text-rose-600" title={r.status === 'archived' ? 'Delete' : 'Archive / delete'}><Trash2 size={15} /></button>}
                </div>
              ),
            },
          ]}
        />
        {data && data.total > 0 && <Pagination page={data.page} pages={data.pages} total={data.total} limit={limit} onPage={setPage} onLimit={setLimit} label="products" />}
      </Card>

      {/* Product create / edit */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? `Edit ${editing.name}` : 'New product'}
        subtitle={editing ? `SKU ${editing.code}` : 'Add an item to your catalogue with prices, GST and opening stock.'}
        size="lg"
        footer={<><Button variant="secondary" onClick={() => setFormOpen(false)}>Cancel</Button><Button variant="primary" loading={saving} onClick={() => void saveProduct()}>{editing ? 'Save changes' : 'Create product'}</Button></>}
      >
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Product name" required><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Hex Bolt M10 x 40mm" autoFocus /></Field>
            <Field label="Product code / SKU" required hint="Must be unique across your catalogue."><Input value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} placeholder="PE-BOLT-001" /></Field>
            <Field label="Category">
              <Select value={form.category_id} onChange={(e) => setForm({ ...form, category_id: e.target.value })}>
                <option value="">Uncategorised</option>
                {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
            </Field>
            <Field label="Subcategory"><Input value={form.subcategory} onChange={(e) => setForm({ ...form, subcategory: e.target.value })} placeholder="Optional" /></Field>
            <Field label="Barcode"><Input value={form.barcode} onChange={(e) => setForm({ ...form, barcode: e.target.value })} placeholder="Scan or type barcode" /></Field>
            <Field label="HSN / SAC"><Input value={form.hsn_code} onChange={(e) => setForm({ ...form, hsn_code: e.target.value })} placeholder="73181500" /></Field>
            <Field label="GST rate">
              <Select value={form.gst_rate} onChange={(e) => setForm({ ...form, gst_rate: e.target.value })}>
                {GST_RATES.map((r) => <option key={r} value={r}>{r}%</option>)}
              </Select>
            </Field>
            <Field label="Unit">
              <Select value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })}>
                {UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
              </Select>
            </Field>
          </div>

          <div className="rounded-xl border border-ink-100 p-3">
            <p className="mb-3 text-[12px] font-semibold uppercase tracking-wide text-ink-500">Pricing (₹)</p>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Purchase price"><Input type="number" min={0} step="0.01" value={form.purchase_price} onChange={(e) => setForm({ ...form, purchase_price: e.target.value })} /></Field>
              <Field label="Selling price"><Input type="number" min={0} step="0.01" value={form.selling_price} onChange={(e) => setForm({ ...form, selling_price: e.target.value })} /></Field>
              <Field label="Wholesale price"><Input type="number" min={0} step="0.01" value={form.wholesale_price} onChange={(e) => setForm({ ...form, wholesale_price: e.target.value })} /></Field>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Minimum stock" hint="Alerts trigger at or below this level."><Input type="number" min={0} step="0.001" value={form.min_stock} onChange={(e) => setForm({ ...form, min_stock: e.target.value })} /></Field>
            {!editing && <Field label="Opening stock" hint="Creates an opening stock movement."><Input type="number" min={0} step="0.001" value={form.opening_stock} onChange={(e) => setForm({ ...form, opening_stock: e.target.value })} /></Field>}
            <Field label="Storage location"><Input value={form.storage_location} onChange={(e) => setForm({ ...form, storage_location: e.target.value })} placeholder="Rack A-1" /></Field>
            <Field label="Status">
              <Select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
                <option value="archived">Archived</option>
              </Select>
            </Field>
          </div>

          <Field label="Description"><Textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Specifications, material, dimensions…" /></Field>
          <Checkbox checked={form.is_manufactured} onChange={(v) => setForm({ ...form, is_manufactured: v })} label="This is a manufactured product" hint="Enable to use this product as the output of a bill of materials." />
          {formError && <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">{formError}</p>}
        </div>
      </Modal>

      {/* Product detail */}
      <Modal
        open={detailId !== null}
        onClose={() => { setDetailId(null); setDetail(null); }}
        title={detail ? detail.name : 'Product'}
        subtitle={detail ? `${detail.code}${detail.category_name ? ' · ' + detail.category_name : ''}` : undefined}
        size="xl"
        footer={<>
          <Button variant="secondary" onClick={() => { setDetailId(null); setDetail(null); }}>Close</Button>
          {detail && canWrite && <Button variant="secondary" onClick={() => { setDetailId(null); openEdit(detail); }}><Edit3 size={14} /> Edit</Button>}
          {detail && <Button variant="primary" onClick={() => navigate(`/inventory?product=${detail.id}`)}><Boxes size={14} /> Inventory</Button>}
        </>}
      >
        {detailLoading || !detail ? <div className="py-10 text-center text-sm text-ink-400">Loading…</div> : (
          <div className="space-y-4">
            <Tabs items={tabs} value={detailTab} onChange={setDetailTab} />
            {detailTab === 'overview' && (
              <div className="grid gap-4 md:grid-cols-2">
                <SectionCard title="Pricing & tax">
                  <dl className="space-y-2 text-[13px]">
                    <Info label="Selling price" value={inr(detail.selling_price)} />
                    <Info label="Wholesale price" value={inr(detail.wholesale_price)} />
                    <Info label="Purchase price" value={inr(detail.purchase_price)} />
                    <Info label="Average cost" value={inr(detail.avg_cost)} />
                    <Info label="GST rate" value={`${detail.gst_rate}%`} />
                    <Info label="HSN / SAC" value={detail.hsn_code || '—'} />
                    <Info label="Unit" value={detail.unit} />
                  </dl>
                </SectionCard>
                <SectionCard title="Stock position">
                  <dl className="space-y-2 text-[13px]">
                    <Info label="Current stock" value={`${num(detail.current_stock)} ${detail.unit}`} />
                    <Info label="Minimum stock" value={`${num(detail.min_stock)} ${detail.unit}`} />
                    <Info label="Stock value" value={inr(detail.stock_value || 0)} />
                    <Info label="Storage location" value={detail.storage_location || '—'} />
                    <Info label="Status" value={<Badge tone={detail.status === 'active' ? 'green' : 'gray'}>{detail.status}</Badge>} />
                    <Info label="Created" value={formatDate(detail.created_at)} />
                  </dl>
                  {detail.description && <p className="mt-3 rounded-lg bg-ink-50/70 p-2.5 text-xs leading-relaxed text-ink-600">{detail.description}</p>}
                </SectionCard>
              </div>
            )}
            {detailTab === 'movements' && (
              <DataTable
                dense
                rows={detail.movements || []}
                rowKey={(r: any) => r.id}
                empty={<EmptyState compact title="No stock movements yet" />}
                columns={[
                  { key: 'movement_date', header: 'Date', render: (r: any) => formatDate(r.movement_date) },
                  { key: 'type', header: 'Type', render: (r: any) => <span className="capitalize">{String(r.type).replace(/_/g, ' ')}</span> },
                  { key: 'direction', header: 'In/Out', align: 'center', render: (r: any) => <Badge tone={r.direction === 'in' ? 'green' : 'red'}>{r.direction}</Badge> },
                  { key: 'quantity', header: 'Qty', align: 'right', render: (r: any) => <span className="num">{num(r.quantity)}</span> },
                  { key: 'balance_after', header: 'Balance', align: 'right', render: (r: any) => <span className="num">{num(r.balance_after)}</span> },
                  { key: 'ref_no', header: 'Reference', hideOnMobile: true, render: (r: any) => r.ref_no || '—' },
                  { key: 'reason', header: 'Reason', hideOnMobile: true, render: (r: any) => <span className="text-xs text-ink-500">{r.reason || '—'}</span> },
                ]}
              />
            )}
            {detailTab === 'sales' && (
              <DataTable
                dense
                rows={detail.sales || []}
                rowKey={(r: any) => `${r.invoice_id}-${r.quantity}`}
                empty={<EmptyState compact title="No sales recorded" />}
                columns={[
                  { key: 'invoice_no', header: 'Invoice', render: (r: any) => <button className="link" onClick={() => navigate(`/invoices/${r.invoice_id}`)}>{r.invoice_no}</button> },
                  { key: 'invoice_date', header: 'Date', render: (r: any) => formatDate(r.invoice_date) },
                  { key: 'customer_name', header: 'Customer', hideOnMobile: true, render: (r: any) => <span className="line-clamp-1">{r.customer_name}</span> },
                  { key: 'quantity', header: 'Qty', align: 'right', render: (r: any) => <span className="num">{num(r.quantity)}</span> },
                  { key: 'rate', header: 'Rate', align: 'right', render: (r: any) => <span className="num">{inr(r.rate)}</span> },
                  { key: 'total', header: 'Total', align: 'right', render: (r: any) => <span className="num font-semibold">{inr(r.total)}</span> },
                ]}
              />
            )}
            {detailTab === 'purchases' && (
              <DataTable
                dense
                rows={detail.purchases || []}
                rowKey={(r: any) => `${r.purchase_id}-${r.quantity}`}
                empty={<EmptyState compact title="No purchases recorded" />}
                columns={[
                  { key: 'purchase_no', header: 'Purchase', render: (r: any) => <button className="link" onClick={() => navigate(`/purchases/${r.purchase_id}`)}>{r.purchase_no}</button> },
                  { key: 'purchase_date', header: 'Date', render: (r: any) => formatDate(r.purchase_date) },
                  { key: 'supplier_name', header: 'Supplier', hideOnMobile: true, render: (r: any) => <span className="line-clamp-1">{r.supplier_name}</span> },
                  { key: 'quantity', header: 'Qty', align: 'right', render: (r: any) => <span className="num">{num(r.quantity)}</span> },
                  { key: 'rate', header: 'Rate', align: 'right', render: (r: any) => <span className="num">{inr(r.rate)}</span> },
                  { key: 'total', header: 'Total', align: 'right', render: (r: any) => <span className="num font-semibold">{inr(r.total)}</span> },
                ]}
              />
            )}
          </div>
        )}
      </Modal>

      {/* Categories */}
      <Modal open={categoryOpen} onClose={() => { setCategoryOpen(false); setCategoryEdit(null); setCategoryName(''); }} title="Product categories" subtitle="Group products for reporting and stock valuation." size="md"
        footer={<Button variant="secondary" onClick={() => { setCategoryOpen(false); setCategoryEdit(null); setCategoryName(''); }}>Done</Button>}>
        <div className="space-y-4">
          <div className="flex items-end gap-2">
            <Field label={categoryEdit ? `Rename ${categoryEdit.name}` : 'New category'} className="flex-1">
              <Input value={categoryName} onChange={(e) => setCategoryName(e.target.value)} placeholder="e.g. Fasteners" />
            </Field>
            <Button variant="primary" onClick={() => void saveCategory()}>{categoryEdit ? 'Save' : 'Add'}</Button>
            {categoryEdit && <Button variant="ghost" onClick={() => { setCategoryEdit(null); setCategoryName(''); }}>Cancel</Button>}
          </div>
          <div className="divide-y divide-ink-50 rounded-xl border border-ink-100">
            {categories.length === 0 ? <p className="px-3 py-6 text-center text-xs text-ink-400">No categories yet.</p> : categories.map((c) => (
              <div key={c.id} className="flex items-center gap-2 px-3 py-2">
                <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-ink-800">{c.name}</span>
                <span className="text-[11px] text-ink-400">{c.product_count || 0} products</span>
                <button onClick={() => { setCategoryEdit(c); setCategoryName(c.name); }} className="rounded p-1 text-ink-400 hover:bg-ink-100 hover:text-ink-700"><Edit3 size={13} /></button>
                <button onClick={() => void deleteCategory(c)} className="rounded p-1 text-ink-400 hover:bg-rose-50 hover:text-rose-600"><Trash2 size={13} /></button>
              </div>
            ))}
          </div>
        </div>
      </Modal>

      {/* Bulk price */}
      <Modal open={bulkPriceOpen} onClose={() => setBulkPriceOpen(false)} title="Bulk price update" subtitle={`${selected.size} product(s) selected`} size="sm"
        footer={<><Button variant="secondary" onClick={() => setBulkPriceOpen(false)}>Cancel</Button><Button variant="primary" onClick={() => void saveBulkPrice()}>Apply</Button></>}>
        <div className="space-y-3">
          <Field label="Price field">
            <Select value={bulkPrice.field} onChange={(e) => setBulkPrice({ ...bulkPrice, field: e.target.value })}>
              <option value="selling_price">Selling price</option>
              <option value="wholesale_price">Wholesale price</option>
              <option value="purchase_price">Purchase price</option>
            </Select>
          </Field>
          <Field label="Update method">
            <Select value={bulkPrice.mode} onChange={(e) => setBulkPrice({ ...bulkPrice, mode: e.target.value })}>
              <option value="percent">Increase / decrease by %</option>
              <option value="amount">Add / subtract ₹</option>
              <option value="set">Set to fixed value</option>
            </Select>
          </Field>
          <Field label={bulkPrice.mode === 'percent' ? 'Percentage change' : 'Value (₹)'}>
            <Input type="number" step="0.01" value={bulkPrice.value} onChange={(e) => setBulkPrice({ ...bulkPrice, value: e.target.value })} placeholder={bulkPrice.mode === 'percent' ? 'e.g. 5 or -5' : '0.00'} />
          </Field>
        </div>
      </Modal>

      {/* Bulk stock */}
      <Modal open={bulkStockOpen} onClose={() => setBulkStockOpen(false)} title="Bulk stock adjustment" subtitle={`${selected.size} product(s) selected`} size="sm"
        footer={<><Button variant="secondary" onClick={() => setBulkStockOpen(false)}>Cancel</Button><Button variant="primary" onClick={() => void saveBulkStock()}>Apply</Button></>}>
        <div className="space-y-3">
          <Field label="Method">
            <Select value={bulkStock.mode} onChange={(e) => setBulkStock({ ...bulkStock, mode: e.target.value })}>
              <option value="add">Add / subtract quantity</option>
              <option value="set">Set stock to value</option>
            </Select>
          </Field>
          <Field label="Quantity"><Input type="number" step="0.001" value={bulkStock.value} onChange={(e) => setBulkStock({ ...bulkStock, value: e.target.value })} placeholder="e.g. 10 or -5" /></Field>
          <Field label="Reason" required><Textarea value={bulkStock.reason} onChange={(e) => setBulkStock({ ...bulkStock, reason: e.target.value })} placeholder="Reason for adjustment (stored in audit trail)" /></Field>
        </div>
      </Modal>

      <ConfirmDialog
        open={!!removeTarget}
        onClose={() => setRemoveTarget(null)}
        onConfirm={removeProduct}
        title={`Remove ${removeTarget?.name || 'product'}?`}
        confirmLabel="Remove product"
        message={<>If this product has sales, purchases or stock movements it will be <b>archived</b> rather than deleted, so old invoices and reports stay intact. Products without history are permanently deleted.</>}
      />
    </div>
  );
}

function Info({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className="text-ink-500">{label}</dt>
      <dd className="font-semibold text-ink-800 num">{value}</dd>
    </div>
  );
}
