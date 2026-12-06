import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Download, Mail, MapPin, Pencil, Phone, Plus, ReceiptText, Wallet } from 'lucide-react';
import { api, download, getErrorMessage } from '../lib/api';
import { useToast } from '../context/ToastContext';
import { useAuth } from '../context/AuthContext';
import { Customer } from '../lib/types';
import { formatDate, inr } from '../lib/format';
import { Badge, Button, Card, DataTable, EmptyState, PageHeader, PageLoader, PaymentBadge, SectionCard, StatCard, StatusBadge, Tabs } from '../components/ui';
import { PaymentModal } from '../components/PaymentModal';

export default function CustomerDetail() {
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
    try { setData(await api.get(`/customers/${id}`)); }
    catch (e) { error('Could not load customer', getErrorMessage(e)); }
    finally { setLoading(false); }
  }, [id, error]);
  useEffect(() => { void load(); }, [load]);

  if (loading) return <PageLoader />;
  if (!data?.customer) return <EmptyState title="Customer not found" action={<Link to="/customers"><Button variant="secondary">Back to customers</Button></Link>} />;
  const c: Customer & any = data.customer;

  return (
    <div>
      <PageHeader title={c.name} subtitle={c.company_name || 'Customer account'} badge={<Badge tone={c.status === 'active' ? 'green' : 'gray'}>{c.status}</Badge>}
        actions={<>
          <Link to="/customers"><Button size="sm" variant="secondary"><ArrowLeft size={14} /> Back</Button></Link>
          {hasPerm('payments.write') && <Button size="sm" variant="secondary" onClick={() => setPayOpen(true)}><Wallet size={14} /> Receive payment</Button>}
          {hasPerm('invoices.write') && <Link to={`/billing/new`}><Button size="sm" variant="primary"><Plus size={14} /> New invoice</Button></Link>}
        </>} />

      <div className="grid gap-4 xl:grid-cols-[320px_minmax(0,1fr)]">
        <div className="space-y-4">
          <Card className="p-4">
            <h3 className="text-sm font-semibold text-ink-900">Contact & details</h3>
            <div className="mt-3 space-y-2 text-sm text-ink-600">
              {c.mobile && <p className="flex items-center gap-2"><Phone size={14} className="text-ink-400" /> {c.mobile}</p>}
              {c.email && <p className="flex items-center gap-2"><Mail size={14} className="text-ink-400" /> {c.email}</p>}
              {(c.billing_address || c.city) && <p className="flex items-start gap-2"><MapPin size={14} className="mt-0.5 text-ink-400" /> <span>{[c.billing_address, c.city, c.state, c.pincode].filter(Boolean).join(', ')}</span></p>}
              {c.gstin && <p className="font-mono text-xs text-ink-500">GSTIN: {c.gstin}</p>}
              {c.state && <p className="text-xs text-ink-400">State: {c.state} ({c.state_code || '—'})</p>}
              <p className="text-xs text-ink-400">Payment terms: {c.payment_terms_days ?? 0} days</p>
              {c.credit_limit > 0 && <p className="text-xs text-ink-400">Credit limit: {inr(c.credit_limit)}</p>}
            </div>
          </Card>
          <Card className="p-4">
            <h3 className="text-sm font-semibold text-ink-900">Account summary</h3>
            <div className="mt-3 space-y-2 text-sm">
              <div className="flex justify-between"><span className="text-ink-500">Total sales</span><span className="font-semibold text-ink-900">{inr(c.total_sales || 0)}</span></div>
              <div className="flex justify-between"><span className="text-ink-500">Received</span><span className="font-semibold text-emerald-700">{inr(c.total_received || 0)}</span></div>
              <div className="flex justify-between"><span className="text-ink-500">Credits</span><span className="font-semibold text-ink-700">{inr(c.total_credited || 0)}</span></div>
              <div className="flex justify-between border-t border-ink-100 pt-2"><span className="text-ink-700 font-medium">Outstanding</span><span className={`font-bold ${(c.outstanding || 0) > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>{inr(c.outstanding || 0)}</span></div>
            </div>
          </Card>
        </div>

        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard label="Invoices" value={String(c.invoice_count || 0)} icon={<ReceiptText size={18} />} />
            <StatCard label="Sales" value={inr(c.total_sales || 0)} icon={<ReceiptText size={18} />} tone="brand" />
            <StatCard label="Received" value={inr(c.total_received || 0)} icon={<Wallet size={18} />} tone="green" />
            <StatCard label="Outstanding" value={inr(c.outstanding || 0)} icon={<Wallet size={18} />} tone={(c.outstanding || 0) > 0 ? 'amber' : 'green'} />
          </div>

          <SectionCard title="Customer activity" actions={<Tabs value={tab} onChange={setTab} items={[{ key: 'ledger', label: 'Ledger', count: data.ledger?.length || 0 }, { key: 'invoices', label: 'Invoices', count: data.invoices?.length || 0 }, { key: 'payments', label: 'Payments', count: data.payments?.length || 0 }, { key: 'returns', label: 'Returns', count: data.returns?.length || 0 }]} />} bodyClassName="p-0">
            {tab === 'ledger' && (
              <DataTable rows={data.ledger || []} rowKey={(_r: any, i: number) => i} empty={<EmptyState compact title="No ledger entries" />}
                columns={[
                  { key: 'date', header: 'Date', render: (r: any) => formatDate(r.date) },
                  { key: 'type', header: 'Type', render: (r: any) => <Badge tone={r.type === 'Payment' ? 'green' : r.type === 'Credit Note' ? 'violet' : r.type === 'Opening' ? 'gray' : 'blue'}>{r.type}</Badge> },
                  { key: 'ref', header: 'Reference', render: (r: any) => <span className="font-mono text-xs text-ink-600">{r.ref}</span> },
                  { key: 'description', header: 'Description', render: (r: any) => <span className="text-ink-500">{r.description}</span>, hideOnMobile: true },
                  { key: 'debit', header: 'Debit', align: 'right', render: (r: any) => r.debit ? <span className="num">{inr(r.debit)}</span> : <span className="text-ink-300">—</span> },
                  { key: 'credit', header: 'Credit', align: 'right', render: (r: any) => r.credit ? <span className="num text-emerald-700">{inr(r.credit)}</span> : <span className="text-ink-300">—</span> },
                  { key: 'balance', header: 'Balance', align: 'right', render: (r: any) => <span className={`font-semibold ${r.balance > 0 ? 'text-amber-700' : 'text-ink-700'}`}>{inr(r.balance)}</span> },
                ]} />
            )}
            {tab === 'invoices' && (
              <DataTable rows={data.invoices || []} rowKey={(r: any) => r.id} onRowClick={(r: any) => navigate(`/invoices/${r.id}`)} empty={<EmptyState compact title="No invoices" />}
                columns={[
                  { key: 'invoice_no', header: 'Invoice', render: (r: any) => <span className="font-semibold text-ink-900">{r.invoice_no}</span> },
                  { key: 'invoice_date', header: 'Date', render: (r: any) => formatDate(r.invoice_date) },
                  { key: 'grand_total', header: 'Total', align: 'right', render: (r: any) => inr(r.grand_total) },
                  { key: 'balance', header: 'Balance', align: 'right', render: (r: any) => <span className={r.balance > 0 ? 'text-amber-700 font-semibold' : 'text-ink-400'}>{inr(r.balance)}</span> },
                  { key: 'payment_status', header: 'Payment', align: 'center', render: (r: any) => <PaymentBadge status={r.payment_status} /> },
                  { key: 'status', header: 'Status', align: 'center', render: (r: any) => <StatusBadge status={r.status} /> },
                ]} />
            )}
            {tab === 'payments' && (
              <DataTable rows={data.payments || []} rowKey={(r: any) => r.id} empty={<EmptyState compact title="No payments" />}
                columns={[
                  { key: 'payment_date', header: 'Date', render: (r: any) => formatDate(r.payment_date) },
                  { key: 'receipt_no', header: 'Receipt', render: (r: any) => <span className="font-mono text-xs">{r.receipt_no}</span> },
                  { key: 'invoice_no', header: 'Against', render: (r: any) => r.invoice_no || <span className="text-ink-400">On account</span> },
                  { key: 'mode', header: 'Mode', render: (r: any) => <Badge tone="gray">{r.mode}</Badge> },
                  { key: 'amount', header: 'Amount', align: 'right', render: (r: any) => <span className="font-semibold text-emerald-700">{inr(r.amount)}</span> },
                ]} />
            )}
            {tab === 'returns' && (
              <DataTable rows={data.returns || []} rowKey={(r: any) => r.id} empty={<EmptyState compact title="No returns" />}
                columns={[
                  { key: 'return_date', header: 'Date', render: (r: any) => formatDate(r.return_date) },
                  { key: 'return_no', header: 'Credit note', render: (r: any) => <span className="font-mono text-xs">{r.return_no}</span> },
                  { key: 'reason', header: 'Reason', render: (r: any) => r.reason || '—' },
                  { key: 'total', header: 'Total', align: 'right', render: (r: any) => <span className="font-semibold">{inr(r.total)}</span> },
                ]} />
            )}
          </SectionCard>
        </div>
      </div>

      <PaymentModal open={payOpen} onClose={() => setPayOpen(false)} onSaved={() => void load()} defaultPartyType="customer" defaultPartyId={c.id} />
    </div>
  );
}
