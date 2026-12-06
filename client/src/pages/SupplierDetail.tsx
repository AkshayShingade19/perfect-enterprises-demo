import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Mail, MapPin, Phone, Plus, ReceiptText, Truck, Wallet } from 'lucide-react';
import { api, getErrorMessage } from '../lib/api';
import { useToast } from '../context/ToastContext';
import { useAuth } from '../context/AuthContext';
import { Supplier } from '../lib/types';
import { formatDate, inr } from '../lib/format';
import { Badge, Button, Card, DataTable, EmptyState, PageHeader, PageLoader, PaymentBadge, SectionCard, StatCard, StatusBadge, Tabs } from '../components/ui';
import { PaymentModal } from '../components/PaymentModal';

export default function SupplierDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { hasPerm } = useAuth();
  const { error } = useToast();
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState('ledger');
  const [payOpen, setPayOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try { setData(await api.get(`/suppliers/${id}`)); }
    catch (e) { error('Could not load supplier', getErrorMessage(e)); }
    finally { setLoading(false); }
  }, [id, error]);
  useEffect(() => { void load(); }, [load]);

  if (loading) return <PageLoader />;
  if (!data?.supplier) return <EmptyState title="Supplier not found" action={<Link to="/suppliers"><Button variant="secondary">Back to suppliers</Button></Link>} />;
  const s: Supplier & any = data.supplier;

  return (
    <div>
      <PageHeader title={s.name} subtitle={s.company_name || 'Supplier account'} badge={<Badge tone={s.status === 'active' ? 'green' : 'gray'}>{s.status}</Badge>}
        actions={<>
          <Link to="/suppliers"><Button size="sm" variant="secondary"><ArrowLeft size={14} /> Back</Button></Link>
          {hasPerm('payments.write') && <Button size="sm" variant="secondary" onClick={() => setPayOpen(true)}><Wallet size={14} /> Pay supplier</Button>}
          {hasPerm('purchases.write') && <Link to="/purchases/new"><Button size="sm" variant="primary"><Plus size={14} /> New purchase</Button></Link>}
        </>} />

      <div className="grid gap-4 xl:grid-cols-[320px_minmax(0,1fr)]">
        <div className="space-y-4">
          <Card className="p-4">
            <h3 className="text-sm font-semibold text-ink-900">Contact & details</h3>
            <div className="mt-3 space-y-2 text-sm text-ink-600">
              {s.mobile && <p className="flex items-center gap-2"><Phone size={14} className="text-ink-400" /> {s.mobile}</p>}
              {s.email && <p className="flex items-center gap-2"><Mail size={14} className="text-ink-400" /> {s.email}</p>}
              {(s.billing_address || s.city) && <p className="flex items-start gap-2"><MapPin size={14} className="mt-0.5 text-ink-400" /> <span>{[s.billing_address, s.city, s.state, s.pincode].filter(Boolean).join(', ')}</span></p>}
              {s.gstin && <p className="font-mono text-xs text-ink-500">GSTIN: {s.gstin}</p>}
              <p className="text-xs text-ink-400">Payment terms: {s.payment_terms_days ?? 0} days</p>
            </div>
          </Card>
          <Card className="p-4">
            <h3 className="text-sm font-semibold text-ink-900">Account summary</h3>
            <div className="mt-3 space-y-2 text-sm">
              <div className="flex justify-between"><span className="text-ink-500">Total purchases</span><span className="font-semibold text-ink-900">{inr(s.total_purchases || 0)}</span></div>
              <div className="flex justify-between"><span className="text-ink-500">Paid</span><span className="font-semibold text-emerald-700">{inr(s.total_payments || 0)}</span></div>
              <div className="flex justify-between border-t border-ink-100 pt-2"><span className="font-medium text-ink-700">Payable</span><span className={`font-bold ${(s.outstanding || 0) > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>{inr(s.outstanding || 0)}</span></div>
            </div>
          </Card>
        </div>

        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard label="Purchases" value={String(s.purchase_count || 0)} icon={<Truck size={18} />} />
            <StatCard label="Total purchases" value={inr(s.total_purchases || 0)} icon={<ReceiptText size={18} />} />
            <StatCard label="Paid" value={inr(s.total_payments || 0)} icon={<Wallet size={18} />} tone="green" />
            <StatCard label="Payable" value={inr(s.outstanding || 0)} icon={<Wallet size={18} />} tone={(s.outstanding || 0) > 0 ? 'amber' : 'green'} />
          </div>

          <SectionCard title="Supplier activity" actions={<Tabs value={tab} onChange={setTab} items={[{ key: 'ledger', label: 'Ledger', count: data.ledger?.length || 0 }, { key: 'purchases', label: 'Purchases', count: data.purchases?.length || 0 }, { key: 'payments', label: 'Payments', count: data.payments?.length || 0 }, { key: 'returns', label: 'Returns', count: data.returns?.length || 0 }]} />} bodyClassName="p-0">
            {tab === 'ledger' && (
              <DataTable rows={data.ledger || []} rowKey={(_r: any, i: number) => i} empty={<EmptyState compact title="No ledger entries" />}
                columns={[
                  { key: 'date', header: 'Date', render: (r: any) => formatDate(r.date) },
                  { key: 'type', header: 'Type', render: (r: any) => <Badge tone={r.type === 'Payment' ? 'green' : r.type === 'Debit Note' ? 'violet' : r.type === 'Opening' ? 'gray' : 'blue'}>{r.type}</Badge> },
                  { key: 'ref', header: 'Reference', render: (r: any) => <span className="font-mono text-xs text-ink-600">{r.ref}</span> },
                  { key: 'description', header: 'Description', hideOnMobile: true, render: (r: any) => <span className="text-ink-500">{r.description}</span> },
                  { key: 'debit', header: 'Debit', align: 'right', render: (r: any) => r.debit ? <span className="num">{inr(r.debit)}</span> : <span className="text-ink-300">—</span> },
                  { key: 'credit', header: 'Credit', align: 'right', render: (r: any) => r.credit ? <span className="num">{inr(r.credit)}</span> : <span className="text-ink-300">—</span> },
                  { key: 'balance', header: 'Balance', align: 'right', render: (r: any) => <span className={`font-semibold ${r.balance > 0 ? 'text-amber-700' : 'text-ink-700'}`}>{inr(r.balance)}</span> },
                ]} />
            )}
            {tab === 'purchases' && (
              <DataTable rows={data.purchases || []} rowKey={(r: any) => r.id} onRowClick={(r: any) => navigate(`/purchases/${r.id}`)} empty={<EmptyState compact title="No purchases" />}
                columns={[
                  { key: 'purchase_no', header: 'Purchase', render: (r: any) => <span className="font-semibold text-ink-900">{r.purchase_no}</span> },
                  { key: 'purchase_date', header: 'Date', render: (r: any) => formatDate(r.purchase_date) },
                  { key: 'supplier_bill_no', header: 'Bill no.', hideOnMobile: true, render: (r: any) => r.supplier_bill_no || '—' },
                  { key: 'grand_total', header: 'Total', align: 'right', render: (r: any) => inr(r.grand_total) },
                  { key: 'balance', header: 'Balance', align: 'right', render: (r: any) => <span className={r.balance > 0 ? 'text-amber-700 font-semibold' : 'text-ink-400'}>{inr(r.balance)}</span> },
                  { key: 'status', header: 'Status', align: 'center', render: (r: any) => <StatusBadge status={r.status} /> },
                ]} />
            )}
            {tab === 'payments' && (
              <DataTable rows={data.payments || []} rowKey={(r: any) => r.id} empty={<EmptyState compact title="No payments" />}
                columns={[
                  { key: 'payment_date', header: 'Date', render: (r: any) => formatDate(r.payment_date) },
                  { key: 'receipt_no', header: 'Voucher', render: (r: any) => <span className="font-mono text-xs">{r.receipt_no}</span> },
                  { key: 'purchase_no', header: 'Against', render: (r: any) => r.purchase_no || <span className="text-ink-400">On account</span> },
                  { key: 'mode', header: 'Mode', render: (r: any) => <Badge tone="gray">{r.mode}</Badge> },
                  { key: 'amount', header: 'Amount', align: 'right', render: (r: any) => <span className="font-semibold text-rose-700">{inr(r.amount)}</span> },
                ]} />
            )}
            {tab === 'returns' && (
              <DataTable rows={data.returns || []} rowKey={(r: any) => r.id} empty={<EmptyState compact title="No returns" />}
                columns={[
                  { key: 'return_date', header: 'Date', render: (r: any) => formatDate(r.return_date) },
                  { key: 'return_no', header: 'Debit note', render: (r: any) => <span className="font-mono text-xs">{r.return_no}</span> },
                  { key: 'reason', header: 'Reason', render: (r: any) => r.reason || '—' },
                  { key: 'total', header: 'Total', align: 'right', render: (r: any) => <span className="font-semibold">{inr(r.total)}</span> },
                ]} />
            )}
          </SectionCard>
        </div>
      </div>

      <PaymentModal open={payOpen} onClose={() => setPayOpen(false)} onSaved={() => void load()} defaultPartyType="supplier" defaultPartyId={s.id} />
    </div>
  );
}
