import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft, Ban, Copy, Download, FileText, History, Pencil, Printer, ReceiptText, RotateCcw, Wallet,
} from 'lucide-react';
import { api, download, getErrorMessage, openPdf } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { Invoice, Payment } from '../lib/types';
import { formatDate, formatDateTime, inr, MODE_LABELS, num, titleCase } from '../lib/format';
import { stateName } from '../lib/states';
import {
  Badge, Button, Card, ConfirmDialog, DataTable, Field, Input, Modal, PageHeader, PageLoader, PaymentBadge, SectionCard, Select, StatusBadge, Textarea,
} from '../components/ui';
import { PaymentModal } from '../components/PaymentModal';

export default function InvoiceView() {
  const { id } = useParams();
  const invoiceId = Number(id);
  const { user, company, hasPerm } = useAuth();
  const { success, error } = useToast();
  const navigate = useNavigate();

  const [invoice, setInvoice] = useState<Invoice | null>(null);
  const [loading, setLoading] = useState(true);
  const [size, setSize] = useState('a4');
  const [payOpen, setPayOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [voidPayment, setVoidPayment] = useState<Payment | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [meta, setMeta] = useState({ due_date: '', payment_terms: '', notes: '', terms: '', shipping_address: '' });
  const [savingMeta, setSavingMeta] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get<{ invoice: Invoice }>(`/invoices/${invoiceId}`);
      setInvoice(res.invoice);
      setMeta({
        due_date: res.invoice.due_date || '',
        payment_terms: res.invoice.payment_terms || '',
        notes: res.invoice.notes || '',
        terms: res.invoice.terms || '',
        shipping_address: res.invoice.shipping_address || '',
      });
    } catch (e) {
      error('Could not load invoice', getErrorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [invoiceId, error]);

  useEffect(() => { void load(); }, [load]);

  if (loading) return <PageLoader />;
  if (!invoice) {
    return (
      <div className="py-16 text-center">
        <p className="text-lg font-semibold text-ink-800">Invoice not found</p>
        <Link to="/invoices" className="mt-3 inline-block"><Button variant="secondary"><ArrowLeft size={14} /> Back to invoices</Button></Link>
      </div>
    );
  }

  const balance = invoice.balance ?? invoice.grand_total - invoice.amount_paid - invoice.credited_amount;
  const isCancelled = invoice.status === 'cancelled';
  const isAmended = invoice.status === 'amended';
  const intra = invoice.igst === 0 && (invoice.cgst > 0 || invoice.sgst > 0);
  const canWrite = hasPerm('invoices.write');

  const logPrint = async () => {
    try { await api.post(`/invoices/${invoice.id}/print-log`, { size }); } catch { /* non-fatal */ }
  };

  const doPrint = async (mode: 'view' | 'download') => {
    try {
      if (mode === 'download') await download(`/invoices/${invoice.id}/pdf`, `${invoice.invoice_no}-${size}.pdf`, { size, download: 1 });
      else openPdf(`/invoices/${invoice.id}/pdf`, { size });
      await logPrint();
      success(mode === 'download' ? 'PDF downloaded' : 'Print preview opened', `${invoice.invoice_no} · ${size.toUpperCase()}`);
      void load();
    } catch (e) {
      error('Could not generate PDF', getErrorMessage(e));
    }
  };

  const saveMeta = async () => {
    setSavingMeta(true);
    try {
      await api.patch(`/invoices/${invoice.id}`, meta);
      success('Invoice details updated', 'Metadata changes are logged in the audit trail.');
      setEditOpen(false);
      void load();
    } catch (e) {
      error('Could not update invoice', getErrorMessage(e));
    } finally {
      setSavingMeta(false);
    }
  };

  return (
    <div>
      <PageHeader
        title={invoice.invoice_no}
        subtitle={`${invoice.is_gst ? 'Tax invoice' : 'Bill of supply'} · ${formatDate(invoice.invoice_date, 'long')}`}
        badge={<><StatusBadge status={invoice.status} /><PaymentBadge status={invoice.payment_status} />{invoice.print_count > 0 && <Badge tone="gray"><History size={11} /> Printed {invoice.print_count}×</Badge>}</>}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link to="/invoices"><Button size="sm" variant="ghost"><ArrowLeft size={14} /> Invoices</Button></Link>
            <Select value={size} onChange={(e) => setSize(e.target.value)} className="h-9 w-auto py-1.5 text-[13px]">
              <option value="a4">A4</option>
              <option value="a5">A5</option>
              <option value="thermal">80 mm thermal</option>
            </Select>
            <Button size="sm" variant="secondary" onClick={() => void doPrint('view')}><Printer size={14} /> Print</Button>
            <Button size="sm" variant="secondary" onClick={() => void doPrint('download')}><Download size={14} /> PDF</Button>
            {canWrite && <Button size="sm" variant="secondary" onClick={() => navigate(`/billing/new?duplicate=${invoice.id}`)}><Copy size={14} /> Duplicate</Button>}
            {canWrite && !isCancelled && <Button size="sm" variant="secondary" onClick={() => setEditOpen(true)}><Pencil size={14} /> Edit details</Button>}
            {hasPerm('invoices.amend') && invoice.status === 'finalized' && <Button size="sm" variant="secondary" onClick={() => navigate(`/billing/new?amend=${invoice.id}`)}><RotateCcw size={14} /> Amend</Button>}
            {hasPerm('invoices.cancel') && invoice.status === 'finalized' && <Button size="sm" variant="danger" onClick={() => setCancelOpen(true)}><Ban size={14} /> Cancel</Button>}
            {hasPerm('payments.write') && invoice.status === 'finalized' && balance > 0 && <Button size="sm" variant="primary" onClick={() => setPayOpen(true)}><Wallet size={14} /> Record payment</Button>}
          </div>
        }
      />

      {(isCancelled || isAmended) && (
        <div className={`mb-4 rounded-2xl border px-4 py-3 text-[13px] ${isCancelled ? 'border-rose-200 bg-rose-50/70 text-rose-900' : 'border-violet-200 bg-violet-50/70 text-violet-900'}`}>
          <p className="font-semibold">{isCancelled ? 'This invoice has been cancelled' : 'This invoice was amended'}</p>
          <p className="mt-0.5 text-xs opacity-80">
            {isCancelled ? (invoice as any).cancel_reason || 'Stock was returned to inventory.' : 'A revised invoice replaced it. This document is retained for audit and GST records.'}
          </p>
        </div>
      )}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-4">
          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-ink-100 p-5">
              <div>
                <p className="text-lg font-bold tracking-tight text-ink-900">{company?.name || 'PERFECT ENTERPRISES'}</p>
                <p className="mt-0.5 text-xs text-ink-500">{company?.address1}{company?.address2 ? `, ${company.address2}` : ''}</p>
                <p className="text-xs text-ink-500">{[company?.city, company?.state, company?.pincode].filter(Boolean).join(', ')}</p>
                <p className="mt-1 text-[11px] text-ink-500">{[company?.phone, company?.email, company?.website].filter(Boolean).join(' · ')}</p>
                {company?.gstin && <p className="mt-1 text-[11px] font-semibold text-ink-700">GSTIN: <span className="font-mono">{company.gstin}</span></p>}
              </div>
              <div className="text-right">
                <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-brand-600">{invoice.is_gst ? 'Tax Invoice' : 'Bill of Supply'}</p>
                <p className="mt-1 text-xl font-bold tracking-tight text-ink-900">{invoice.invoice_no}</p>
                <p className="mt-1 text-xs text-ink-500">Date: {formatDate(invoice.invoice_date)}</p>
                {invoice.due_date && <p className="text-xs text-ink-500">Due: {formatDate(invoice.due_date)}</p>}
                {invoice.print_count > 0 && <p className="mt-1 text-[10px] text-ink-400">Reprint · last printed {formatDateTime(invoice.last_printed_at)}</p>}
              </div>
            </div>

            <div className="grid gap-4 border-b border-ink-100 p-5 sm:grid-cols-2">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-ink-400">Billed to</p>
                <p className="mt-1 text-sm font-bold text-ink-900">{invoice.customer_name}</p>
                {invoice.customer_company && <p className="text-xs text-ink-600">{invoice.customer_company}</p>}
                {invoice.billing_address && <p className="mt-0.5 max-w-xs whitespace-pre-line text-xs leading-relaxed text-ink-500">{invoice.billing_address}</p>}
                <p className="mt-1 text-[11px] text-ink-500">{[invoice.state, invoice.state_code && `(${invoice.state_code})`].filter(Boolean).join(' ')}</p>
                {invoice.customer_mobile && <p className="text-[11px] text-ink-500">{invoice.customer_mobile}</p>}
                {invoice.customer_gstin && <p className="mt-1 text-[11px] text-ink-600">GSTIN: <span className="font-mono font-semibold">{invoice.customer_gstin}</span></p>}
              </div>
              <div className="sm:text-right">
                <p className="text-[10px] font-bold uppercase tracking-wider text-ink-400">Dispatch / supply details</p>
                <p className="mt-1 text-xs text-ink-600">Place of supply: <span className="font-semibold text-ink-800">{invoice.place_of_supply || stateName(invoice.place_of_supply_code)}</span></p>
                <p className="text-xs text-ink-600">Tax type: <span className="font-semibold text-ink-800">{invoice.tax_type || (intra ? 'CGST + SGST' : invoice.is_gst ? 'IGST' : 'None')}</span></p>
                {invoice.reverse_charge ? <p className="text-xs text-ink-600">Reverse charge: <span className="font-semibold">Yes</span></p> : null}
                {invoice.payment_terms && <p className="text-xs text-ink-600">Terms: {invoice.payment_terms}</p>}
                {invoice.shipping_address && invoice.shipping_address !== invoice.billing_address && (
                  <p className="mt-1 max-w-xs whitespace-pre-line text-[11px] text-ink-500 sm:ml-auto">{invoice.shipping_address}</p>
                )}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] border-collapse">
                <thead>
                  <tr className="border-b border-ink-100 bg-ink-50/60">
                    <th className="th">#</th>
                    <th className="th">Description</th>
                    <th className="th">HSN</th>
                    <th className="th text-right">Qty</th>
                    <th className="th text-right">Rate</th>
                    <th className="th text-right">Disc.</th>
                    <th className="th text-right">Taxable</th>
                    <th className="th text-right">GST</th>
                    <th className="th text-right">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {invoice.items.map((it, i) => (
                    <tr key={it.id || i} className="border-b border-ink-50 last:border-0">
                      <td className="td text-xs text-ink-400">{i + 1}</td>
                      <td className="td">
                        <p className="font-medium text-ink-800">{it.product_name}</p>
                        {it.product_code && <p className="text-[10px] text-ink-400">{it.product_code}</p>}
                        {it.returned_quantity ? <p className="text-[10px] font-medium text-rose-500">{num(it.returned_quantity)} returned</p> : null}
                      </td>
                      <td className="td font-mono text-[11px] text-ink-500">{it.hsn_code || '—'}</td>
                      <td className="td text-right num">{num(it.quantity)} <span className="text-[10px] text-ink-400">{it.unit}</span></td>
                      <td className="td text-right num">{inr(it.rate)}</td>
                      <td className="td text-right num">{it.discount_amount ? inr(it.discount_amount) : '—'}</td>
                      <td className="td text-right num">{inr(it.taxable_amount)}</td>
                      <td className="td text-right num">
                        {inr(it.gst_amount)}
                        <span className="block text-[10px] text-ink-400">{num(it.gst_rate)}%</span>
                      </td>
                      <td className="td text-right font-semibold text-ink-900 num">{inr(it.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="grid gap-5 border-t border-ink-100 p-5 sm:grid-cols-2">
              <div className="space-y-3">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-ink-400">Amount in words</p>
                  <p className="mt-1 text-xs font-medium capitalize leading-relaxed text-ink-700">{invoice.amount_in_words}</p>
                </div>
                {company?.bank_account_number && (
                  <div className="rounded-xl border border-ink-100 bg-ink-50/50 p-3 text-[11px] text-ink-600">
                    <p className="font-semibold text-ink-800">Bank details</p>
                    <p>{company.bank_name} · {company.bank_branch}</p>
                    <p>A/c: <span className="font-mono">{company.bank_account_number}</span> · IFSC: <span className="font-mono">{company.bank_ifsc}</span></p>
                    <p>A/c name: {company.bank_account_name}</p>
                  </div>
                )}
                {invoice.notes && <div><p className="text-[10px] font-bold uppercase tracking-wider text-ink-400">Notes</p><p className="mt-1 whitespace-pre-line text-xs text-ink-600">{invoice.notes}</p></div>}
              </div>
              <div className="ml-auto w-full max-w-xs space-y-1.5 text-[13px]">
                <Row label="Subtotal" value={inr(invoice.subtotal)} />
                {invoice.discount_total > 0 && <Row label="Discount" value={`− ${inr(invoice.discount_total)}`} />}
                <Row label="Taxable value" value={inr(invoice.taxable_amount)} />
                {invoice.additional_charges > 0 && <Row label="Additional charges" value={inr(invoice.additional_charges)} />}
                {intra ? (
                  <>
                    <Row label="CGST" value={inr(invoice.cgst)} />
                    <Row label="SGST" value={inr(invoice.sgst)} />
                  </>
                ) : (
                  <Row label="IGST" value={inr(invoice.igst)} />
                )}
                {invoice.round_off !== 0 && <Row label="Round off" value={inr(invoice.round_off)} />}
                <div className="mt-2 flex items-center justify-between border-t border-ink-200 pt-2">
                  <span className="text-sm font-bold text-ink-900">Grand total</span>
                  <span className="text-lg font-bold text-ink-900 num">{inr(invoice.grand_total)}</span>
                </div>
                <Row label="Amount paid" value={inr(invoice.amount_paid)} />
                {invoice.credited_amount > 0 && <Row label="Credit notes" value={inr(invoice.credited_amount)} />}
                <div className="flex items-center justify-between rounded-lg bg-ink-50 px-2 py-1.5">
                  <span className="text-xs font-semibold text-ink-700">Balance due</span>
                  <span className={`text-sm font-bold num ${balance > 0 ? 'text-amber-600' : 'text-emerald-600'}`}>{inr(balance)}</span>
                </div>
              </div>
            </div>

            {invoice.terms && (
              <div className="border-t border-ink-100 px-5 py-3">
                <p className="text-[10px] font-bold uppercase tracking-wider text-ink-400">Terms & conditions</p>
                <p className="mt-1 whitespace-pre-line text-[11px] leading-relaxed text-ink-500">{invoice.terms}</p>
              </div>
            )}
            <div className="flex items-center justify-between border-t border-ink-100 px-5 py-3 text-[10px] text-ink-400">
              <span>Prepared by {invoice.created_by_name || user?.name || 'System'}</span>
              <span>This is a computer-generated document.</span>
            </div>
          </Card>

          <SectionCard title="Payments received" subtitle={`${invoice.payments.length} receipt(s) against this invoice`} bodyClassName="p-0">
            {invoice.payments.length === 0 ? (
              <p className="px-5 py-6 text-center text-xs text-ink-400">No payments recorded yet.</p>
            ) : (
              <DataTable
                dense
                rows={invoice.payments}
                rowKey={(p) => p.id}
                columns={[
                  { key: 'receipt_no', header: 'Receipt', render: (p) => <span className="font-semibold text-ink-800">{p.receipt_no}</span> },
                  { key: 'payment_date', header: 'Date', render: (p) => formatDate(p.payment_date) },
                  { key: 'mode', header: 'Mode', render: (p) => <Badge tone="gray">{MODE_LABELS[p.mode] || titleCase(p.mode)}</Badge> },
                  { key: 'reference', header: 'Reference', hideOnMobile: true, render: (p) => <span className="text-ink-500">{p.reference || '—'}</span> },
                  { key: 'created_by_name', header: 'By', hideOnMobile: true, render: (p) => <span className="text-xs text-ink-400">{p.created_by_name || '—'}</span> },
                  { key: 'amount', header: 'Amount', align: 'right', render: (p) => <span className="font-semibold text-emerald-600 num">{inr(p.amount)}</span> },
                  {
                    key: 'actions', header: '', align: 'right', render: (p) => (
                      <div className="flex justify-end gap-0.5">
                        <button onClick={() => openPdf(`/payments/${p.id}/pdf`, { size: 'a4' })} className="rounded-lg p-1.5 text-ink-400 hover:bg-ink-100 hover:text-ink-700" title="Receipt PDF"><FileText size={14} /></button>
                        {hasPerm('payments.write') && <button onClick={() => setVoidPayment(p)} className="rounded-lg p-1.5 text-rose-400 hover:bg-rose-50 hover:text-rose-600" title="Void payment"><Ban size={14} /></button>}
                      </div>
                    ),
                  },
                ]}
              />
            )}
            {hasPerm('payments.write') && balance > 0 && invoice.status === 'finalized' && (
              <div className="border-t border-ink-100 px-4 py-3">
                <Button size="sm" variant="secondary" onClick={() => setPayOpen(true)}><Wallet size={14} /> Add payment</Button>
              </div>
            )}
          </SectionCard>

          {(invoice.returns?.length || 0) > 0 && (
            <SectionCard title="Credit notes / returns" bodyClassName="p-0">
              <DataTable
                dense
                rows={invoice.returns}
                rowKey={(r: any) => r.id}
                columns={[
                  { key: 'return_no', header: 'Note', render: (r: any) => <span className="font-semibold text-ink-800">{r.return_no}</span> },
                  { key: 'return_date', header: 'Date', render: (r: any) => formatDate(r.return_date) },
                  { key: 'reason', header: 'Reason', hideOnMobile: true, render: (r: any) => <span className="text-ink-500">{r.reason || '—'}</span> },
                  { key: 'total', header: 'Total', align: 'right', render: (r: any) => <span className="font-semibold num">{inr(r.total)}</span> },
                  { key: 'actions', header: '', align: 'right', render: (r: any) => <button onClick={() => openPdf(`/returns/${r.id}/pdf`)} className="rounded-lg p-1.5 text-ink-400 hover:bg-ink-100 hover:text-ink-700"><FileText size={14} /></button> },
                ]}
              />
            </SectionCard>
          )}
        </div>

        <div className="space-y-4 xl:sticky xl:top-20 xl:self-start">
          <Card className="p-4">
            <h3 className="text-sm font-semibold text-ink-900">Collection summary</h3>
            <div className="mt-3 space-y-2 text-[13px]">
              <SummaryRow label="Invoice total" value={inr(invoice.grand_total)} />
              <SummaryRow label="Received" value={inr(invoice.amount_paid)} tone="green" />
              {invoice.credited_amount > 0 && <SummaryRow label="Credit notes" value={inr(invoice.credited_amount)} tone="violet" />}
              <div className="flex items-center justify-between border-t border-ink-100 pt-2">
                <span className="font-semibold text-ink-700">Balance due</span>
                <span className={`text-base font-bold num ${balance > 0 ? 'text-amber-600' : 'text-emerald-600'}`}>{inr(balance)}</span>
              </div>
            </div>
            {balance > 0 && invoice.status === 'finalized' && hasPerm('payments.write') && (
              <Button className="mt-3 w-full" variant="primary" onClick={() => setPayOpen(true)}><Wallet size={15} /> Record payment</Button>
            )}
            <Button className="mt-2 w-full" variant="secondary" onClick={() => void doPrint('download')}><Download size={15} /> Download PDF</Button>
          </Card>

          <Card className="p-4">
            <h3 className="text-sm font-semibold text-ink-900">Document trail</h3>
            <div className="mt-3 space-y-2">
              <TrailRow icon={<ReceiptText size={14} />} label="Created" value={formatDateTime(invoice.created_at)} />
              <TrailRow icon={<History size={14} />} label="Print count" value={`${invoice.print_count} time(s)`} />
              {invoice.last_printed_at && <TrailRow icon={<Printer size={14} />} label="Last printed" value={formatDateTime(invoice.last_printed_at)} />}
              <TrailRow icon={<FileText size={14} />} label="Payment status" value={titleCase(invoice.payment_status)} />
            </div>
          </Card>

          <Card className="p-4">
            <h3 className="text-sm font-semibold text-ink-900">Quick actions</h3>
            <div className="mt-3 grid gap-2">
              <Button variant="secondary" size="sm" onClick={() => navigate(`/payments?party_type=customer&party_id=${invoice.customer_id}`)}><Wallet size={14} /> Customer ledger</Button>
              <Button variant="secondary" size="sm" onClick={() => navigate(`/customers/${invoice.customer_id}`)}><ReceiptText size={14} /> View customer</Button>
              <Link to="/returns"><Button variant="secondary" size="sm" className="w-full"><RotateCcw size={14} /> Create credit note</Button></Link>
            </div>
          </Card>
        </div>
      </div>

      <PaymentModal
        open={payOpen}
        onClose={() => setPayOpen(false)}
        onSaved={() => void load()}
        fixed={{ kind: 'invoice', id: invoice.id, label: invoice.invoice_no, balance, partyName: invoice.customer_name }}
      />

      <ConfirmDialog
        open={cancelOpen}
        onClose={() => setCancelOpen(false)}
        onConfirm={async (reason) => {
          try {
            await api.post(`/invoices/${invoice.id}/cancel`, { reason });
            success('Invoice cancelled', 'Stock has been returned to inventory and the reason recorded.');
            void load();
          } catch (e) {
            error('Could not cancel invoice', getErrorMessage(e));
          }
        }}
        title={`Cancel ${invoice.invoice_no}?`}
        message="Cancelling returns all stock to inventory. This cannot be undone. Payments and returns must be voided/removed first."
        confirmLabel="Cancel invoice"
        requireReason
        reasonLabel="Cancellation reason"
      />

      <ConfirmDialog
        open={!!voidPayment}
        onClose={() => setVoidPayment(null)}
        onConfirm={async (reason) => {
          if (!voidPayment) return;
          try {
            await api.post(`/payments/${voidPayment.id}/void`, { reason });
            success('Payment voided', 'Invoice balance has been restored.');
            setVoidPayment(null);
            void load();
          } catch (e) {
            error('Could not void payment', getErrorMessage(e));
          }
        }}
        title={`Void ${voidPayment?.receipt_no}?`}
        message={`This reverses ${inr(voidPayment?.amount)} and restores the invoice balance. The receipt stays in the audit trail.`}
        confirmLabel="Void payment"
        requireReason
      />

      <Modal
        open={editOpen}
        onClose={() => setEditOpen(false)}
        title="Edit invoice details"
        subtitle="Only metadata can change after finalization. Line items and totals are locked — use Amend for those."
        footer={<><Button variant="secondary" onClick={() => setEditOpen(false)}>Cancel</Button><Button variant="primary" loading={savingMeta} onClick={() => void saveMeta()}>Save changes</Button></>}
      >
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Due date"><Input type="date" value={meta.due_date} onChange={(e) => setMeta({ ...meta, due_date: e.target.value })} /></Field>
            <Field label="Payment terms"><Input value={meta.payment_terms} onChange={(e) => setMeta({ ...meta, payment_terms: e.target.value })} /></Field>
          </div>
          <Field label="Shipping address"><Textarea value={meta.shipping_address} onChange={(e) => setMeta({ ...meta, shipping_address: e.target.value })} /></Field>
          <Field label="Notes"><Textarea value={meta.notes} onChange={(e) => setMeta({ ...meta, notes: e.target.value })} /></Field>
          <Field label="Terms & conditions"><Textarea value={meta.terms} onChange={(e) => setMeta({ ...meta, terms: e.target.value })} /></Field>
        </div>
      </Modal>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return <div className="flex items-center justify-between gap-3"><span className="text-ink-500">{label}</span><span className="font-semibold text-ink-800 num">{value}</span></div>;
}

function SummaryRow({ label, value, tone }: { label: string; value: string; tone?: 'green' | 'violet' }) {
  return <div className="flex items-center justify-between gap-3"><span className="text-ink-500">{label}</span><span className={`font-semibold num ${tone === 'green' ? 'text-emerald-600' : tone === 'violet' ? 'text-violet-600' : 'text-ink-800'}`}>{value}</span></div>;
}

function TrailRow({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="flex items-start gap-2 text-xs">
      <span className="mt-0.5 text-ink-300">{icon}</span>
      <span className="min-w-0 flex-1 text-ink-500">{label}</span>
      <span className="text-right font-medium text-ink-700">{value}</span>
    </div>
  );
}
