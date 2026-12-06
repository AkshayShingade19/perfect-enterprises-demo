import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Ban, Download, FileText, Pencil, Printer, RotateCcw, Truck, Wallet } from 'lucide-react';
import { api, download, getErrorMessage, openPdf } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { Payment, Purchase } from '../lib/types';
import { formatDate, inr, MODE_LABELS, num, titleCase } from '../lib/format';
import { Badge, Button, Card, ConfirmDialog, DataTable, PageHeader, PageLoader, PaymentBadge, SectionCard, StatusBadge } from '../components/ui';
import { PaymentModal } from '../components/PaymentModal';

export default function PurchaseView() {
  const { id } = useParams();
  const purchaseId = Number(id);
  const { hasPerm } = useAuth();
  const { success, error } = useToast();
  const navigate = useNavigate();
  const [purchase, setPurchase] = useState<(Purchase & any) | null>(null);
  const [loading, setLoading] = useState(true);
  const [payOpen, setPayOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [voidPayment, setVoidPayment] = useState<Payment | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try { const res = await api.get<{ purchase: Purchase & any }>(`/purchases/${purchaseId}`); setPurchase(res.purchase); }
    catch (e) { error('Could not load purchase', getErrorMessage(e)); }
    finally { setLoading(false); }
  }, [purchaseId, error]);
  useEffect(() => { void load(); }, [load]);

  if (loading) return <PageLoader />;
  if (!purchase) return <div className="py-16 text-center"><p className="text-lg font-semibold text-ink-800">Purchase not found</p><Link to="/purchases" className="mt-3 inline-block"><Button variant="secondary"><ArrowLeft size={14} /> Back</Button></Link></div>;

  const balance = purchase.balance ?? purchase.grand_total - purchase.amount_paid - purchase.debited_amount;
  const intra = purchase.igst === 0 && (purchase.cgst > 0 || purchase.sgst > 0);
  const canEdit = purchase.status === 'finalized' && !(purchase.payments?.length) && !(purchase.returns?.length);

  const doPrint = async (mode: 'view' | 'download') => {
    try {
      if (mode === 'download') await download(`/purchases/${purchase.id}/pdf`, `${purchase.purchase_no}.pdf`, { size: 'a4', download: 1 });
      else openPdf(`/purchases/${purchase.id}/pdf`, { size: 'a4' });
      success(mode === 'download' ? 'PDF downloaded' : 'Print preview opened');
    } catch (e) { error('Could not generate PDF', getErrorMessage(e)); }
  };

  const doCancel = async (reason?: string) => {
    try { await api.post(`/purchases/${purchase.id}/cancel`, { reason }); success('Purchase cancelled', 'Stock was reversed.'); await load(); }
    catch (e) { error('Could not cancel purchase', getErrorMessage(e)); }
  };

  const doVoid = async (reason?: string) => {
    if (!voidPayment) return;
    try { await api.post(`/payments/${voidPayment.id}/void`, { reason }); success('Payment voided'); setVoidPayment(null); await load(); }
    catch (e) { error('Could not void payment', getErrorMessage(e)); }
  };

  return (
    <div>
      <PageHeader title={purchase.purchase_no} subtitle={`Purchase · ${formatDate(purchase.purchase_date, 'long')}`}
        badge={<><StatusBadge status={purchase.status} /><PaymentBadge status={purchase.payment_status} />{purchase.supplier_bill_no && <Badge tone="gray">Bill {purchase.supplier_bill_no}</Badge>}</>}
        actions={<div className="flex flex-wrap items-center gap-2">
          <Link to="/purchases"><Button size="sm" variant="ghost"><ArrowLeft size={14} /> Purchases</Button></Link>
          <Button size="sm" variant="secondary" onClick={() => void doPrint('view')}><Printer size={14} /> Print</Button>
          <Button size="sm" variant="secondary" onClick={() => void doPrint('download')}><Download size={14} /> PDF</Button>
          {canEdit && hasPerm('purchases.write') && <Button size="sm" variant="secondary" onClick={() => navigate(`/purchases/${purchase.id}/edit`)}><Pencil size={14} /> Edit</Button>}
          {hasPerm('purchases.cancel') && purchase.status === 'finalized' && <Button size="sm" variant="danger" onClick={() => setCancelOpen(true)}><Ban size={14} /> Cancel</Button>}
          {hasPerm('payments.write') && purchase.status === 'finalized' && balance > 0 && <Button size="sm" variant="primary" onClick={() => setPayOpen(true)}><Wallet size={14} /> Record payment</Button>}
        </div>}
      />

      {purchase.status === 'cancelled' && <div className="mb-4 rounded-2xl border border-rose-200 bg-rose-50/70 px-4 py-3 text-[13px] text-rose-900"><p className="font-semibold">This purchase was cancelled</p><p className="mt-0.5 text-xs opacity-80">{purchase.cancel_reason || 'Stock was reversed.'}</p></div>}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-4">
          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-ink-100 p-5">
              <div>
                <p className="text-lg font-bold tracking-tight text-ink-900">Purchase record</p>
                <p className="mt-1 text-sm font-semibold text-ink-800">{purchase.supplier_name}</p>
                {purchase.supplier_company && <p className="text-xs text-ink-500">{purchase.supplier_company}</p>}
                {purchase.supplier_gstin && <p className="mt-1 text-[11px] text-ink-500">GSTIN: <span className="font-mono font-semibold">{purchase.supplier_gstin}</span></p>}
              </div>
              <div className="text-right">
                <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-brand-600">Purchase</p>
                <p className="mt-1 text-xl font-bold tracking-tight text-ink-900">{purchase.purchase_no}</p>
                <p className="mt-1 text-xs text-ink-500">Date: {formatDate(purchase.purchase_date)}</p>
                {purchase.due_date && <p className="text-xs text-ink-500">Due: {formatDate(purchase.due_date)}</p>}
                {purchase.supplier_bill_no && <p className="text-xs text-ink-500">Bill: {purchase.supplier_bill_no}</p>}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[620px] border-collapse">
                <thead><tr className="border-b border-ink-100 bg-ink-50/60"><th className="th">#</th><th className="th">Item</th><th className="th">HSN</th><th className="th text-right">Qty</th><th className="th text-right">Rate</th><th className="th text-right">Taxable</th><th className="th text-right">GST</th><th className="th text-right">Amount</th></tr></thead>
                <tbody>
                  {purchase.items.map((it: any, i: number) => (
                    <tr key={it.id || i} className="border-b border-ink-50 last:border-0">
                      <td className="td text-xs text-ink-400">{i + 1}</td>
                      <td className="td"><p className="font-medium text-ink-800">{it.product_name}</p>{it.product_code && <p className="text-[10px] text-ink-400">{it.product_code}</p>}</td>
                      <td className="td font-mono text-[11px] text-ink-500">{it.hsn_code || '—'}</td>
                      <td className="td text-right num">{num(it.quantity)} <span className="text-[10px] text-ink-400">{it.unit}</span></td>
                      <td className="td text-right num">{inr(it.rate)}</td>
                      <td className="td text-right num">{inr(it.taxable_amount)}</td>
                      <td className="td text-right num">{inr(it.gst_amount)}<span className="block text-[10px] text-ink-400">{num(it.gst_rate)}%</span></td>
                      <td className="td text-right font-semibold text-ink-900 num">{inr(it.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="grid gap-5 border-t border-ink-100 p-5 sm:grid-cols-2">
              <div className="space-y-3">
                <div><p className="text-[10px] font-bold uppercase tracking-wider text-ink-400">Amount in words</p><p className="mt-1 text-xs font-medium capitalize leading-relaxed text-ink-700">{purchase.amount_in_words}</p></div>
                {purchase.notes && <div><p className="text-[10px] font-bold uppercase tracking-wider text-ink-400">Notes</p><p className="mt-1 whitespace-pre-line text-xs text-ink-600">{purchase.notes}</p></div>}
              </div>
              <div className="ml-auto w-full max-w-xs space-y-1.5 text-[13px]">
                <Row label="Subtotal" value={inr(purchase.subtotal)} />
                {purchase.discount_total > 0 && <Row label="Discount" value={`− ${inr(purchase.discount_total)}`} />}
                <Row label="Taxable value" value={inr(purchase.taxable_amount)} />
                {purchase.additional_charges > 0 && <Row label="Additional charges" value={inr(purchase.additional_charges)} />}
                {intra ? <><Row label="CGST" value={inr(purchase.cgst)} /><Row label="SGST" value={inr(purchase.sgst)} /></> : <Row label="IGST" value={inr(purchase.igst)} />}
                {purchase.round_off !== 0 && <Row label="Round off" value={inr(purchase.round_off)} />}
                <div className="mt-2 flex items-center justify-between border-t border-ink-200 pt-2"><span className="text-sm font-bold text-ink-900">Grand total</span><span className="text-lg font-bold text-ink-900 num">{inr(purchase.grand_total)}</span></div>
                <Row label="Amount paid" value={inr(purchase.amount_paid)} />
                {purchase.debited_amount > 0 && <Row label="Debit notes" value={inr(purchase.debited_amount)} />}
                <div className="flex items-center justify-between rounded-lg bg-ink-50 px-2 py-1.5"><span className="text-xs font-semibold text-ink-700">Balance payable</span><span className={`text-sm font-bold num ${balance > 0 ? 'text-amber-600' : 'text-emerald-600'}`}>{inr(balance)}</span></div>
              </div>
            </div>
          </Card>

          <SectionCard title="Payments made" subtitle={`${purchase.payments?.length || 0} payment(s)`} bodyClassName="p-0">
            {(purchase.payments?.length || 0) === 0 ? <p className="px-5 py-6 text-center text-xs text-ink-400">No payments recorded.</p> : (
              <DataTable dense rows={purchase.payments} rowKey={(p: any) => p.id} columns={[
                { key: 'receipt_no', header: 'Voucher', render: (p: any) => <span className="font-semibold text-ink-800">{p.receipt_no}</span> },
                { key: 'payment_date', header: 'Date', render: (p: any) => formatDate(p.payment_date) },
                { key: 'mode', header: 'Mode', render: (p: any) => <Badge tone="gray">{MODE_LABELS[p.mode] || titleCase(p.mode)}</Badge> },
                { key: 'reference', header: 'Reference', hideOnMobile: true, render: (p: any) => p.reference || '—' },
                { key: 'amount', header: 'Amount', align: 'right', render: (p: any) => <span className="font-semibold text-rose-600 num">{inr(p.amount)}</span> },
                { key: 'actions', header: '', align: 'right', render: (p: any) => <div className="flex justify-end gap-0.5">
                  <button onClick={() => openPdf(`/payments/${p.id}/pdf`)} className="rounded-lg p-1.5 text-ink-400 hover:bg-ink-100" title="Receipt"><FileText size={14} /></button>
                  {hasPerm('payments.write') && <button onClick={() => setVoidPayment(p)} className="rounded-lg p-1.5 text-rose-400 hover:bg-rose-50" title="Void"><Ban size={14} /></button>}
                </div> },
              ]} />
            )}
          </SectionCard>

          {(purchase.returns?.length || 0) > 0 && (
            <SectionCard title="Debit notes / returns" bodyClassName="p-0">
              <DataTable dense rows={purchase.returns} rowKey={(r: any) => r.id} columns={[
                { key: 'return_no', header: 'Note', render: (r: any) => <span className="font-semibold">{r.return_no}</span> },
                { key: 'return_date', header: 'Date', render: (r: any) => formatDate(r.return_date) },
                { key: 'reason', header: 'Reason', hideOnMobile: true, render: (r: any) => r.reason || '—' },
                { key: 'total', header: 'Total', align: 'right', render: (r: any) => <span className="font-semibold num">{inr(r.total)}</span> },
                { key: 'actions', header: '', align: 'right', render: (r: any) => <button onClick={() => openPdf(`/returns/${r.id}/pdf`)} className="rounded-lg p-1.5 text-ink-400 hover:bg-ink-100"><FileText size={14} /></button> },
              ]} />
            </SectionCard>
          )}
        </div>

        <div className="space-y-4 xl:sticky xl:top-20 xl:self-start">
          <Card className="p-4">
            <h3 className="text-sm font-semibold text-ink-900">Payables summary</h3>
            <div className="mt-3 space-y-2 text-[13px]">
              <div className="flex justify-between"><span className="text-ink-500">Purchase total</span><span className="font-semibold">{inr(purchase.grand_total)}</span></div>
              <div className="flex justify-between"><span className="text-ink-500">Paid</span><span className="font-semibold text-emerald-700">{inr(purchase.amount_paid)}</span></div>
              {purchase.debited_amount > 0 && <div className="flex justify-between"><span className="text-ink-500">Debit notes</span><span className="font-semibold text-violet-700">{inr(purchase.debited_amount)}</span></div>}
              <div className="flex justify-between border-t border-ink-100 pt-2"><span className="font-semibold text-ink-700">Balance</span><span className={`font-bold ${balance > 0 ? 'text-amber-600' : 'text-emerald-600'}`}>{inr(balance)}</span></div>
            </div>
            {balance > 0 && purchase.status === 'finalized' && hasPerm('payments.write') && <Button className="mt-3 w-full" variant="primary" onClick={() => setPayOpen(true)}><Wallet size={15} /> Record payment</Button>}
          </Card>
          <Card className="p-4">
            <h3 className="text-sm font-semibold text-ink-900">Quick actions</h3>
            <div className="mt-3 grid gap-2">
              <Button variant="secondary" size="sm" onClick={() => navigate(`/suppliers/${purchase.supplier_id}`)}><Truck size={14} /> View supplier</Button>
              <Button variant="secondary" size="sm" onClick={() => navigate(`/returns?kind=purchase_return&purchase_id=${purchase.id}`)}><RotateCcw size={14} /> Create debit note</Button>
              <Button variant="secondary" size="sm" onClick={() => navigate(`/payments?party_type=supplier&party_id=${purchase.supplier_id}`)}><Wallet size={14} /> Supplier payments</Button>
            </div>
          </Card>
        </div>
      </div>

      <PaymentModal open={payOpen} onClose={() => setPayOpen(false)} onSaved={() => void load()} fixed={{ kind: 'purchase', id: purchase.id, label: purchase.purchase_no, balance, partyName: purchase.supplier_name }} />
      <ConfirmDialog open={cancelOpen} onClose={() => setCancelOpen(false)} onConfirm={doCancel} title="Cancel purchase?" confirmLabel="Cancel purchase" requireReason reasonLabel="Cancellation reason" message={<>Cancelling will reverse the stock added by <span className="font-semibold">{purchase.purchase_no}</span>. Payments and returns must be voided first. This cannot be undone.</>} />
      <ConfirmDialog open={!!voidPayment} onClose={() => setVoidPayment(null)} onConfirm={doVoid} title="Void payment?" confirmLabel="Void payment" requireReason reasonLabel="Void reason" message={<>Void payment <span className="font-semibold">{voidPayment?.receipt_no}</span> of {inr(voidPayment?.amount || 0)}? The payment remains in the audit trail.</>} />
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return <div className="flex items-center justify-between gap-3"><span className="text-ink-500">{label}</span><span className="font-semibold text-ink-800 num">{value}</span></div>;
}
