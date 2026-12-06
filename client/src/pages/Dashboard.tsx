import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import {
  AlertTriangle, ArrowUpRight, BadgeIndianRupee, Boxes, Clock, IndianRupee, PackageX, ReceiptText, ShoppingCart,
  TrendingUp, Users, Wallet, ArrowRight, Package, FileText, Plus, RefreshCw,
} from 'lucide-react';
import { api, getErrorMessage } from '../lib/api';
import { inr, num, formatDate } from '../lib/format';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { Card, PageHeader, StatCard, SectionCard, Badge, PaymentBadge, StatusBadge, Button, EmptyState, DataTable, cn } from '../components/ui';
import { DateRangeSelect, RangeValue, rangeQuery, DEFAULT_RANGE } from '../components/DateRange';

interface DashboardData {
  range: { from: string | null; to: string | null; label: string };
  stats: Record<string, number>;
  monthly: Array<{ month: string; label: string; sales: number; purchases: number; expenses: number }>;
  daily: Array<{ date: string; label: string; sales: number; purchases: number }>;
  top_products: Array<{ name: string; code: string; quantity: number; revenue: number }>;
  top_customers: Array<{ id: number; name: string; invoices: number; total: number }>;
  stock_overview: Array<{ category: string; products: number; units: number; value: number }>;
  recent: {
    invoices: Array<{ id: number; invoice_no: string; invoice_date: string; customer_name: string; grand_total: number; payment_status: string; status: string }>;
    purchases: Array<{ id: number; purchase_no: string; purchase_date: string; supplier_name: string; grand_total: number; payment_status: string; status: string }>;
    payments: Array<{ id: number; receipt_no: string; payment_date: string; party_name: string; party_type: string; amount: number; mode: string }>;
  };
  low_stock_products: Array<{ id: number; name: string; code: string; current_stock: number; min_stock: number; unit: string }>;
  alerts: { overdue_count: number; overdue_amount: number; low_stock: number; out_of_stock: number; pending_invoice_count: number; pending_payments: number };
}

const PIE_COLORS = ['#2563eb', '#3b7cf6', '#609afa', '#93bbfd', '#0b1b34', '#526c94', '#768db0', '#a7b8d1'];

function ChartTip(props: any) {
  const { active, payload, label } = props;
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-xl border border-ink-100 bg-white px-3 py-2 shadow-pop">
      <p className="mb-1 text-[11px] font-semibold text-ink-500">{label}</p>
      {payload.map((p: any) => (
        <p key={p.dataKey} className="flex items-center gap-2 text-xs font-medium text-ink-800">
          <span className="h-2 w-2 rounded-full" style={{ background: p.color || p.fill }} />
          <span className="capitalize text-ink-500">{p.name}</span>
          <span className="ml-auto font-semibold num">{inr(p.value)}</span>
        </p>
      ))}
    </div>
  );
}

export default function Dashboard() {
  const { user, company } = useAuth();
  const { error } = useToast();
  const navigate = useNavigate();
  const [range, setRange] = useState<RangeValue>(DEFAULT_RANGE);
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async (silent = false) => {
    if (silent) setRefreshing(true); else setLoading(true);
    try {
      const res = await api.get<DashboardData>('/dashboard', rangeQuery(range));
      setData(res);
    } catch (e) {
      error('Could not load dashboard', getErrorMessage(e));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [range, error]);

  useEffect(() => { void load(); }, [load]);

  const stats = data?.stats || {};
  const firstName = (user?.name || '').split(' ')[0];

  return (
    <div>
      <PageHeader
        title={`Good ${greeting()}, ${firstName || 'there'}`}
        subtitle={`${company?.name || 'Your business'} · ${data?.range.label || 'This month'} overview`}
        actions={
          <>
            <Button variant="secondary" size="sm" loading={refreshing} onClick={() => void load(true)}><RefreshCw size={14} /> Refresh</Button>
            <DateRangeSelect value={range} onChange={setRange} />
            <Button variant="primary" size="sm" onClick={() => navigate('/billing/new')}><Plus size={15} /> New Invoice</Button>
          </>
        }
      />

      {data && (data.alerts.overdue_count > 0 || data.alerts.low_stock > 0 || data.alerts.out_of_stock > 0) && (
        <div className="mb-4 flex flex-wrap items-center gap-2 rounded-2xl border border-amber-200 bg-amber-50/70 px-4 py-3">
          <AlertTriangle size={16} className="text-amber-600" />
          <span className="text-[13px] font-medium text-amber-900">Needs attention:</span>
          {data.alerts.overdue_count > 0 && (
            <Link to="/invoices?payment_status=unpaid" className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-semibold text-amber-800 hover:bg-amber-100">
              {data.alerts.overdue_count} overdue · {inr(data.alerts.overdue_amount, { compact: true })}
            </Link>
          )}
          {data.alerts.low_stock > 0 && (
            <Link to="/inventory?filter=low" className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-semibold text-amber-800 hover:bg-amber-100">{data.alerts.low_stock} low stock</Link>
          )}
          {data.alerts.out_of_stock > 0 && (
            <Link to="/inventory?filter=out" className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-semibold text-rose-700 hover:bg-rose-50">{data.alerts.out_of_stock} out of stock</Link>
          )}
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <StatCard label={`Sales · ${data?.range.label || 'This month'}`} value={inr(stats.range_sales || 0, { compact: true })} sub={`${stats.range_invoices || 0} invoices · ${inr(stats.range_taxable || 0, { compact: true })} taxable`} icon={<TrendingUp size={19} />} tone="brand" />
        <StatCard label="Collected in period" value={inr(stats.range_collected || 0, { compact: true })} sub={`Outstanding ${inr(stats.range_outstanding || 0, { compact: true })}`} icon={<Wallet size={19} />} tone="green" />
        <StatCard label="Receivables" value={inr(stats.total_outstanding || 0, { compact: true })} sub={`${stats.pending_invoice_count || 0} invoices pending`} icon={<BadgeIndianRupee size={19} />} tone="amber" />
        <StatCard label="Estimated profit" value={inr(stats.estimated_profit || 0, { compact: true })} sub={`COGS ${inr(stats.cogs || 0, { compact: true })} · Expenses ${inr(stats.total_expenses || 0, { compact: true })}`} icon={<ArrowUpRight size={19} />} tone={(stats.estimated_profit || 0) >= 0 ? 'violet' : 'rose'} />
      </div>

      <div className="mt-3 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <MiniStat label="Today" value={inr(stats.today_sales || 0, { compact: true })} sub={`${stats.today_invoices || 0} bills`} icon={<ReceiptText size={16} />} />
        <MiniStat label="Stock value" value={inr(stats.stock_value || 0, { compact: true })} sub={`${stats.total_products || 0} products`} icon={<Boxes size={16} />} />
        <MiniStat label="Payables" value={inr(stats.total_payables || 0, { compact: true })} sub={`${stats.total_suppliers || 0} suppliers`} icon={<ShoppingCart size={16} />} />
        <MiniStat label="Customers" value={num(stats.total_customers || 0)} sub={`Lifetime sales ${inr(stats.total_sales || 0, { compact: true })}`} icon={<Users size={16} />} />
      </div>

      {loading || !data ? (
        <div className="mt-4 grid gap-4 lg:grid-cols-3">
          <Card className="h-[340px] animate-pulse bg-ink-50/40 lg:col-span-2" ><span /></Card>
          <Card className="h-[340px] animate-pulse bg-ink-50/40"><span /></Card>
        </div>
      ) : (
        <>
          <div className="mt-4 grid gap-4 lg:grid-cols-3">
            <SectionCard
              className="lg:col-span-2"
              title="Revenue & purchases"
              subtitle={`Daily trend · ${data.range.label}`}
              actions={<div className="flex items-center gap-3 text-[11px] font-medium text-ink-500"><span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-brand-600" /> Sales</span><span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-ink-300" /> Purchases</span></div>}
            >
              <div className="h-[260px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={data.daily} margin={{ top: 4, right: 6, left: -8, bottom: 0 }}>
                    <defs>
                      <linearGradient id="salesFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#2563eb" stopOpacity={0.22} />
                        <stop offset="100%" stopColor="#2563eb" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e8edf5" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#768db0' }} axisLine={false} tickLine={false} interval="preserveStartEnd" minTickGap={24} />
                    <YAxis tick={{ fontSize: 11, fill: '#768db0' }} axisLine={false} tickLine={false} width={52} tickFormatter={(v) => inr(v, { compact: true, decimals: false })} />
                    <Tooltip content={<ChartTip />} />
                    <Area type="monotone" dataKey="sales" name="Sales" stroke="#2563eb" strokeWidth={2} fill="url(#salesFill)" dot={false} activeDot={{ r: 4 }} />
                    <Area type="monotone" dataKey="purchases" name="Purchases" stroke="#a7b8d1" strokeWidth={1.5} strokeDasharray="4 3" fill="transparent" dot={false} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </SectionCard>

            <SectionCard title="Stock by category" subtitle="Current valuation">
              {data.stock_overview.length === 0 ? <EmptyState compact title="No stock data" /> : (
                <>
                  <div className="mx-auto h-[168px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie data={data.stock_overview} dataKey="value" nameKey="category" innerRadius={48} outerRadius={72} paddingAngle={2} stroke="none">
                          {data.stock_overview.map((_, i) => <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />)}
                        </Pie>
                        <Tooltip content={<ChartTip />} />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="mt-1 space-y-1.5">
                    {data.stock_overview.slice(0, 5).map((s, i) => (
                      <div key={s.category} className="flex items-center gap-2 text-xs">
                        <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: PIE_COLORS[i % PIE_COLORS.length] }} />
                        <span className="min-w-0 flex-1 truncate text-ink-600">{s.category}</span>
                        <span className="font-semibold text-ink-800 num">{inr(s.value, { compact: true })}</span>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </SectionCard>
          </div>

          <div className="mt-4 grid gap-4 lg:grid-cols-3">
            <SectionCard className="lg:col-span-2" title="12-month performance" subtitle="Sales, purchases and expenses">
              <div className="h-[240px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.monthly} margin={{ top: 4, right: 6, left: -8, bottom: 0 }} barGap={2}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e8edf5" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#768db0' }} axisLine={false} tickLine={false} interval={0} angle={-25} textAnchor="end" height={42} />
                    <YAxis tick={{ fontSize: 11, fill: '#768db0' }} axisLine={false} tickLine={false} width={52} tickFormatter={(v) => inr(v, { compact: true, decimals: false })} />
                    <Tooltip content={<ChartTip />} />
                    <Legend wrapperStyle={{ fontSize: 11 }} iconType="circle" iconSize={7} />
                    <Bar dataKey="sales" name="Sales" fill="#2563eb" radius={[3, 3, 0, 0]} maxBarSize={16} />
                    <Bar dataKey="purchases" name="Purchases" fill="#a7b8d1" radius={[3, 3, 0, 0]} maxBarSize={16} />
                    <Bar dataKey="expenses" name="Expenses" fill="#f59e0b" radius={[3, 3, 0, 0]} maxBarSize={16} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </SectionCard>

            <SectionCard
              title="Low stock alerts"
              subtitle={`${data.low_stock_products.length} product(s) at or below minimum`}
              actions={<Link to="/inventory" className="text-[11px] font-semibold text-brand-600 hover:underline">View all</Link>}
              bodyClassName="p-0"
            >
              {data.low_stock_products.length === 0 ? (
                <div className="p-4"><EmptyState compact title="Stock levels are healthy" icon={<Package size={20} />} /></div>
              ) : (
                <div className="divide-y divide-ink-50">
                  {data.low_stock_products.slice(0, 6).map((p) => (
                    <Link key={p.id} to={`/products?open=${p.id}`} className="flex items-center gap-3 px-4 py-2.5 transition hover:bg-ink-50/60">
                      <span className={cn('grid h-8 w-8 shrink-0 place-items-center rounded-lg', p.current_stock <= 0 ? 'bg-rose-50 text-rose-600' : 'bg-amber-50 text-amber-600')}>
                        {p.current_stock <= 0 ? <PackageX size={15} /> : <AlertTriangle size={15} />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-semibold text-ink-800">{p.name}</span>
                        <span className="block text-[11px] text-ink-400">{p.code} · min {num(p.min_stock)} {p.unit}</span>
                      </span>
                      <span className={cn('text-xs font-bold', p.current_stock <= 0 ? 'text-rose-600' : 'text-amber-600')}>{num(p.current_stock)}</span>
                    </Link>
                  ))}
                </div>
              )}
            </SectionCard>
          </div>

          <div className="mt-4 grid gap-4 lg:grid-cols-2">
            <SectionCard
              title="Recent invoices"
              subtitle="Latest billing activity"
              actions={<Link to="/invoices" className="flex items-center gap-1 text-[11px] font-semibold text-brand-600 hover:underline">All invoices <ArrowRight size={12} /></Link>}
              bodyClassName="p-0"
            >
              <DataTable
                dense
                rows={data.recent.invoices}
                rowKey={(r) => r.id}
                onRowClick={(r) => navigate(`/invoices/${r.id}`)}
                columns={[
                  { key: 'invoice_no', header: 'Invoice', render: (r) => <span className="font-semibold text-ink-800">{r.invoice_no}</span> },
                  { key: 'customer_name', header: 'Customer', render: (r) => <span className="line-clamp-1 text-ink-600">{r.customer_name}</span> },
                  { key: 'invoice_date', header: 'Date', hideOnMobile: true, render: (r) => formatDate(r.invoice_date) },
                  { key: 'grand_total', header: 'Total', align: 'right', render: (r) => <span className="font-semibold">{inr(r.grand_total)}</span> },
                  { key: 'payment_status', header: '', align: 'center', render: (r) => <PaymentBadge status={r.payment_status} /> },
                ]}
              />
            </SectionCard>

            <SectionCard
              title="Top products"
              subtitle="By revenue in selected period"
              bodyClassName="p-0"
            >
              {data.top_products.length === 0 ? <div className="p-4"><EmptyState compact title="No sales in this period" /></div> : (
                <div className="divide-y divide-ink-50">
                  {data.top_products.map((p, i) => (
                    <div key={`${p.code}-${i}`} className="flex items-center gap-3 px-4 py-2.5">
                      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-ink-50 text-[11px] font-bold text-ink-500">{i + 1}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-semibold text-ink-800">{p.name}</span>
                        <span className="block text-[11px] text-ink-400">{p.code} · {num(p.quantity)} sold</span>
                      </span>
                      <span className="text-xs font-bold text-ink-800 num">{inr(p.revenue, { compact: true })}</span>
                    </div>
                  ))}
                </div>
              )}
            </SectionCard>
          </div>

          <div className="mt-4 grid gap-4 lg:grid-cols-3">
            <SectionCard title="Recent payments" subtitle="Collections & supplier payments" bodyClassName="p-0" className="lg:col-span-2">
              {data.recent.payments.length === 0 ? <div className="p-4"><EmptyState compact title="No payments recorded yet" /></div> : (
                <DataTable
                  dense
                  rows={data.recent.payments}
                  rowKey={(r) => r.id}
                  columns={[
                    { key: 'receipt_no', header: 'Receipt', render: (r) => <span className="font-semibold text-ink-800">{r.receipt_no}</span> },
                    { key: 'party_name', header: 'Party', render: (r) => <span className="text-ink-600">{r.party_name}</span> },
                    { key: 'payment_date', header: 'Date', hideOnMobile: true, render: (r) => formatDate(r.payment_date) },
                    { key: 'mode', header: 'Mode', hideOnMobile: true, render: (r) => <span className="uppercase text-[11px] text-ink-400">{r.mode}</span> },
                    { key: 'amount', header: 'Amount', align: 'right', render: (r) => <span className={cn('font-semibold', r.party_type === 'customer' ? 'text-emerald-600' : 'text-rose-600')}>{r.party_type === 'customer' ? '+' : '−'}{inr(r.amount)}</span> },
                  ]}
                />
              )}
            </SectionCard>

            <SectionCard title="Top customers" subtitle="By value in period" bodyClassName="p-0">
              {data.top_customers.length === 0 ? <div className="p-4"><EmptyState compact title="No customers in this period" /></div> : (
                <div className="divide-y divide-ink-50">
                  {data.top_customers.map((c, i) => (
                    <Link key={c.id} to={`/customers/${c.id}`} className="flex items-center gap-3 px-4 py-2.5 transition hover:bg-ink-50/60">
                      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-brand-50 text-[11px] font-bold text-brand-700">{i + 1}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-semibold text-ink-800">{c.name}</span>
                        <span className="block text-[11px] text-ink-400">{c.invoices} invoices</span>
                      </span>
                      <span className="text-xs font-bold text-ink-800 num">{inr(c.total, { compact: true })}</span>
                    </Link>
                  ))}
                </div>
              )}
            </SectionCard>
          </div>
        </>
      )}
    </div>
  );
}

function MiniStat({ label, value, sub, icon }: { label: string; value: string; sub: string; icon: ReactNode }) {
  return (
    <Card className="flex items-center gap-3 p-3.5">
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-ink-50 text-ink-500">{icon}</span>
      <span className="min-w-0">
        <span className="block text-[11px] font-medium text-ink-500">{label}</span>
        <span className="block truncate text-[15px] font-bold text-ink-900 num">{value}</span>
        <span className="block truncate text-[10px] text-ink-400">{sub}</span>
      </span>
    </Card>
  );
}

function greeting() {
  const h = new Date().getHours();
  if (h < 12) return 'morning';
  if (h < 17) return 'afternoon';
  return 'evening';
}
