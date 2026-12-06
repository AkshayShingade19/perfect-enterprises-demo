import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle, ArrowLeft, BadgeCheck, Copy, FileText, Save, UserPlus, Wallet, X,
} from 'lucide-react';
import { api, getErrorMessage } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { Customer, Invoice, Product } from '../lib/types';
import { previewDocument } from '../lib/calc';
import { DraftLine, draftFromInvoiceItems, newLine, toItemPayload, toPreviewLines } from '../lib/draft';
import { addDays, fromPaise, inr, MODE_LABELS, toPaise, todayISO } from '../lib/format';
import { PAYMENT_MODES, STATES, stateName } from '../lib/states';
import {
  Badge, Button, Card, Checkbox, Field, Input, PageHeader, PageLoader, SectionCard, Select, Textarea, cn,
} from '../components/ui';
import { SearchSelect, SelectOption } from '../components/SearchSelect';
import { LineItemsEditor } from '../components/LineItemsEditor';
import { DocTotals } from '../components/DocTotals';

export default function NewBilling() {
  const { company, hasPerm } = useAuth();
  const { success, error } = useToast();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const amendId = Number(params.get('amend') || 0) || null;
  const duplicateId = Number(params.get('duplicate') || 0) || null;

  const [customers, setCustomers] = useState<Customer[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [prefilling, setPrefilling] = useState(!!(amendId || duplicateId));
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState('');

  const [customerId, setCustomerId] = useState<number | null>(null);
  const [invoiceDate, setInvoiceDate] = useState(todayISO());
  const [dueDate, setDueDate] = useState(addDays(todayISO(), Number(company?.due_days || 15)));
  const [isGst, setIsGst] = useState(true);
  const [reverseCharge, setReverseCharge] = useState(false);
  const [placeCode, setPlaceCode] = useState(company?.state_code || '27');
  const [paymentTerms, setPaymentTerms] = useState(`${company?.due_days || 15} days`);
  const [notes, setNotes] = useState('');
  const [terms, setTerms] = useState(company?.invoice_terms || '');
  const [lines, setLines] = useState<DraftLine[]>([newLine()]);
  const [overallDiscount, setOverallDiscount] = useState('0');
  const [additionalCharges, setAdditionalCharges] = useState('0');
  const [chargesGstRate, setChargesGstRate] = useState('18');
  const [recordPayment, setRecordPayment] = useState(false);
  const [paidAmount, setPaidAmount] = useState('');
  const [payMode, setPayMode] = useState('cash');
  const [payRef, setPayRef] = useState('');

  const customer = customers.find((c) => c.id === customerId) || null;
  const intraState = String(company?.state_code || '27') === String(placeCode);
  const isInterState = !intraState;

  const preview = useMemo(() => previewDocument(toPreviewLines(lines), {
    overallDiscount: toPaise(overallDiscount),
    additionalCharges: toPaise(additionalCharges),
    chargesGstRate: Number(chargesGstRate) || 0,
    isGst,
    intraState,
    reverseCharge,
  }), [lines, overallDiscount, additionalCharges, chargesGstRate, isGst, intraState, reverseCharge]);

  const loadMasters = useCallback(async () => {
    setLoading(true);
    try {
      const [c, p] = await Promise.all([
        api.get<{ rows: Customer[] }>('/customers', { limit: 200, status: 'active' }),
        api.get<{ rows: Product[] }>('/products', { limit: 200, status: 'active' }),
      ]);
      setCustomers(c.rows);
      setProducts(p.rows);
    } catch (e) {
      error('Could not load customers/products', getErrorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [error]);

  useEffect(() => { void loadMasters(); }, [loadMasters]);

  useEffect(() => {
    if (!amendId && !duplicateId) { setTerms(company?.invoice_terms || ''); return; }
    let alive = true;
    setPrefilling(true);
    (async () => {
      try {
        if (amendId) {
          const { invoice } = await api.get<{ invoice: Invoice }>(`/invoices/${amendId}`);
          if (!alive) return;
          setCustomerId(invoice.customer_id);
          setInvoiceDate(todayISO());
          setDueDate(invoice.due_date || addDays(todayISO(), 15));
          setIsGst(!!invoice.is_gst);
          setReverseCharge(!!invoice.reverse_charge);
          setPlaceCode(invoice.place_of_supply_code || company?.state_code || '27');
          setPaymentTerms(invoice.payment_terms || '');
          setNotes(invoice.notes || '');
          setTerms(invoice.terms || '');
          setLines(draftFromInvoiceItems(invoice.items));
          setOverallDiscount(fromPaise(invoice.overall_discount));
          setAdditionalCharges(fromPaise(invoice.additional_charges));
          setChargesGstRate(String(invoice.charges_gst_rate ?? 18));
          setBanner(`Amending ${invoice.invoice_no}. A new revised invoice will be created and the original marked as amended.`);
        } else if (duplicateId) {
          const { draft } = await api.get<any>(`/invoices/${duplicateId}/duplicate`);
          if (!alive) return;
          setCustomerId(draft.customer_id);
          setInvoiceDate(todayISO());
          setDueDate(addDays(todayISO(), 15));
          setIsGst(!!draft.is_gst);
          setReverseCharge(!!draft.reverse_charge);
          setPlaceCode(draft.place_of_supply_code || company?.state_code || '27');
          setPaymentTerms(draft.payment_terms || '');
          setNotes(draft.notes || '');
          setTerms(draft.terms || '');
          setLines(draftFromInvoiceItems(draft.items));
          setOverallDiscount(fromPaise(draft.overall_discount));
          setAdditionalCharges(fromPaise(draft.additional_charges));
          setChargesGstRate(String(draft.charges_gst_rate ?? 18));
          setBanner('Duplicated from an existing invoice. Review the details and dates before saving.');
        }
      } catch (e) {
        if (alive) error('Could not load invoice', getErrorMessage(e));
      } finally {
        if (alive) setPrefilling(false);
      }
    })();
    return () => { alive = false; };
  }, [amendId, duplicateId, company?.invoice_terms, error]);

  const pickCustomer = (value: number | string | null) => {
    const id = value === null ? null : Number(value);
    setCustomerId(id);
    const c = customers.find((x) => x.id === id);
    if (!c) return;
    if (c.state_code) setPlaceCode(c.state_code);
    setDueDate(addDays(invoiceDate, Number(c.payment_terms_days ?? company?.due_days ?? 15)));
    setPaymentTerms(`${c.payment_terms_days ?? company?.due_days ?? 15} days`);
    if (!notes && c.notes) setNotes('');
  };

  const customerOptions: SelectOption[] = customers.map((c) => ({
    value: c.id,
    label: c.name,
    sublabel: c.company_name || undefined,
    meta: [c.mobile, c.gstin, c.city].filter(Boolean).join(' · '),
  }));

  const validItems = toPreviewLines(lines).filter((l) => (l.product_id || l.product_name?.trim()) && l.quantity > 0);

  const submit = async () => {
    if (!customerId) { error('Select a customer', 'An invoice must be linked to a customer.'); return; }
    if (validItems.length === 0) { error('Add at least one line item', 'Choose a product or type a custom item with a quantity.'); return; }
    if (recordPayment) {
      const amt = toPaise(paidAmount);
      if (amt <= 0) { error('Enter a valid payment amount', 'Payment amount must be greater than zero.'); return; }
      if (amt > preview.grand_total) { error('Payment exceeds total', 'The payment cannot be more than the invoice grand total.'); return; }
    }
    setBusy(true);
    try {
      const body: any = {
        customer_id: customerId,
        invoice_date: invoiceDate,
        due_date: dueDate,
        is_gst: isGst,
        reverse_charge: reverseCharge,
        place_of_supply_code: placeCode,
        payment_terms: paymentTerms || null,
        notes: notes || null,
        terms: terms || null,
        items: toItemPayload(lines),
        overall_discount: toPaise(overallDiscount),
        additional_charges: toPaise(additionalCharges),
        charges_gst_rate: Number(chargesGstRate) || 0,
      };
      if (recordPayment) {
        body.payments = [{
          amount: toPaise(paidAmount),
          mode: payMode,
          reference: payRef || null,
          payment_date: invoiceDate,
        }];
      }
      const res = amendId
        ? await api.post<{ invoice: Invoice; original: Invoice }>(`/invoices/${amendId}/amend`, body)
        : await api.post<{ invoice: Invoice }>('/invoices', body);
      success(amendId ? 'Invoice amended' : 'Invoice created', `${res.invoice.invoice_no} · ${inr(res.invoice.grand_total)}`);
      navigate(`/invoices/${res.invoice.id}`);
    } catch (e) {
      error(amendId ? 'Could not amend invoice' : 'Could not create invoice', getErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  if (loading || prefilling) return <PageLoader />;

  return (
    <div>
      <PageHeader
        title={amendId ? 'Amend invoice' : duplicateId ? 'Duplicate invoice' : 'New billing'}
        subtitle={amendId ? 'Create a revised tax invoice. The original stays on record as amended — nothing is overwritten.' : 'Create a GST-compliant invoice with live stock and tax calculation.'}
        actions={
          <>
            <Link to={amendId || duplicateId ? '/invoices' : '/dashboard'}><Button variant="secondary" size="sm"><ArrowLeft size={14} /> Back</Button></Link>
            <Button variant="primary" size="sm" loading={busy} onClick={() => void submit()}><Save size={15} /> {amendId ? 'Save amendment' : 'Save invoice'}</Button>
          </>
        }
      />

      {(banner || amendId) && (
        <div className={cn('mb-4 flex items-start gap-2 rounded-2xl border px-4 py-3 text-[13px]', amendId ? 'border-violet-200 bg-violet-50/70 text-violet-900' : 'border-brand-200 bg-brand-50/70 text-brand-900')}>
          {amendId ? <AlertTriangle size={16} className="mt-0.5 shrink-0" /> : <Copy size={16} className="mt-0.5 shrink-0" />}
          <span>{banner}</span>
        </div>
      )}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_370px]">
        <div className="space-y-4">
          <SectionCard
            title="Customer & invoice details"
            actions={hasPerm('customers.write') ? <Link to="/customers"><Button size="xs" variant="ghost"><UserPlus size={13} /> New customer</Button></Link> : undefined}
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Customer" required className="sm:col-span-2">
                <SearchSelect
                  value={customerId}
                  onChange={pickCustomer}
                  options={customerOptions}
                  placeholder="Search & select a customer…"
                  searchPlaceholder="Search by name, company, mobile, GSTIN…"
                />
                {customer && (
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-ink-400">
                    <span>{customer.mobile || 'No phone'}</span>
                    {customer.gstin && <span className="font-mono">{customer.gstin}</span>}
                    {customer.city && <span>{customer.city}, {customer.state}</span>}
                    {customer.state_code && <Badge tone="gray">State {customer.state_code}</Badge>}
                    {customer.credit_limit > 0 && <span>Credit limit {inr(customer.credit_limit, { decimals: false })}</span>}
                  </div>
                )}
              </Field>
              <Field label="Invoice date" required>
                <Input type="date" value={invoiceDate} onChange={(e) => {
                  setInvoiceDate(e.target.value);
                  if (e.target.value) setDueDate(addDays(e.target.value, Number(customer?.payment_terms_days ?? company?.due_days ?? 15)));
                }} />
              </Field>
              <Field label="Due date">
                <Input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
              </Field>
              <Field label="Place of supply" hint={isGst ? (intraState ? 'Within Maharashtra — CGST + SGST applies.' : 'Inter-state — IGST applies.') : 'Bill of supply, no tax charged.'}>
                <Select value={placeCode} onChange={(e) => setPlaceCode(e.target.value)} disabled={!isGst}>
                  {STATES.map((s) => <option key={s.code} value={s.code}>{s.code} · {s.name}</option>)}
                </Select>
              </Field>
              <Field label="Payment terms">
                <Input value={paymentTerms} onChange={(e) => setPaymentTerms(e.target.value)} placeholder="e.g. 15 days" />
              </Field>
              <div className="flex flex-wrap items-center gap-5 sm:col-span-2">
                <Checkbox checked={isGst} onChange={setIsGst} label="GST invoice" hint={isGst ? 'Tax invoice with CGST/SGST or IGST' : 'Creates a Bill of Supply'} />
                <Checkbox checked={reverseCharge} onChange={setReverseCharge} label="Reverse charge" hint="Tax is payable by the recipient" disabled={!isGst} />
              </div>
            </div>
          </SectionCard>

          <SectionCard
            title="Line items"
            subtitle={`${validItems.length} item${validItems.length === 1 ? '' : 's'} · stock is verified and updated when you save`}
            actions={<Badge tone={intraState ? 'blue' : 'violet'}>{isGst ? (intraState ? 'CGST + SGST' : 'IGST') : 'No GST'}</Badge>}
          >
            <LineItemsEditor products={products} lines={lines} onChange={setLines} preview={preview} />
          </SectionCard>

          <SectionCard title="Notes & terms">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Notes to customer" hint="Visible on the printed invoice.">
                <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Delivery instructions, PO reference, remarks…" />
              </Field>
              <Field label="Terms & conditions" hint="Defaults from company settings; editable per invoice.">
                <Textarea value={terms} onChange={(e) => setTerms(e.target.value)} placeholder="Payment terms, warranty, jurisdiction…" />
              </Field>
            </div>
          </SectionCard>
        </div>

        <div className="space-y-4 xl:sticky xl:top-20 xl:self-start">
          <Card className="p-4">
            <h3 className="text-sm font-semibold text-ink-900">Charges & discount</h3>
            <div className="mt-3 space-y-3">
              <Field label="Overall discount (₹)" hint="Applied proportionally across taxable lines.">
                <Input type="number" min={0} step="0.01" value={overallDiscount} onChange={(e) => setOverallDiscount(e.target.value)} />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Additional charges (₹)" hint="Freight, packing, etc.">
                  <Input type="number" min={0} step="0.01" value={additionalCharges} onChange={(e) => setAdditionalCharges(e.target.value)} />
                </Field>
                <Field label="GST on charges" hint="Tax rate">
                  <Select value={chargesGstRate} onChange={(e) => setChargesGstRate(e.target.value)}>
                    {[0, 5, 12, 18, 28].map((r) => <option key={r} value={r}>{r}%</option>)}
                  </Select>
                </Field>
              </div>
            </div>
          </Card>

          <DocTotals preview={preview} isGst={isGst} reverseCharge={reverseCharge} intraState={intraState} />

          <Card className="p-4">
            <Checkbox
              checked={recordPayment}
              onChange={(v) => {
                setRecordPayment(v);
                if (v) setPaidAmount(fromPaise(preview.grand_total));
              }}
              label={<span className="flex items-center gap-1.5"><Wallet size={14} /> Record a payment now</span>}
              hint="Creates a receipt and marks the invoice paid or partially paid."
            />
            {recordPayment && (
              <div className="mt-3 space-y-3 rounded-xl border border-ink-100 bg-ink-50/50 p-3">
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Amount (₹)"><Input type="number" min={0} step="0.01" value={paidAmount} onChange={(e) => setPaidAmount(e.target.value)} /></Field>
                  <Field label="Mode">
                    <Select value={payMode} onChange={(e) => setPayMode(e.target.value)}>
                      {PAYMENT_MODES.map((m) => <option key={m} value={m}>{MODE_LABELS[m]}</option>)}
                    </Select>
                  </Field>
                </div>
                <Field label="Reference"><Input value={payRef} onChange={(e) => setPayRef(e.target.value)} placeholder="UPI / cheque / UTR" /></Field>
                <button
                  type="button"
                  onClick={() => setPaidAmount(fromPaise(preview.grand_total))}
                  className="text-[11px] font-semibold text-brand-600 hover:underline"
                >
                  Set full amount ({inr(preview.grand_total)})
                </button>
              </div>
            )}
            <Button className="mt-4 w-full" variant="primary" size="lg" loading={busy} onClick={() => void submit()}>
              <FileText size={16} /> {amendId ? 'Save amended invoice' : isGst ? 'Finalize GST invoice' : 'Finalize bill of supply'}
            </Button>
            <p className="mt-2 flex items-start gap-1.5 text-[10px] leading-relaxed text-ink-400">
              <BadgeCheck size={12} className="mt-0.5 shrink-0 text-emerald-500" />
              Finalizing reserves a unique number, deducts stock and locks financial totals. Use Amend or Cancel later instead of editing.
            </p>
          </Card>

          <div className="flex items-center justify-between rounded-xl border border-ink-100 bg-white px-3 py-2 text-[11px] text-ink-400">
            <span className="flex items-center gap-1.5"><span className={cn('h-2 w-2 rounded-full', isGst ? (intraState ? 'bg-brand-500' : 'bg-violet-500') : 'bg-ink-300')} /> {isGst ? (intraState ? 'CGST + SGST' : 'IGST') : 'Bill of supply'}</span>
            <span>{stateName(placeCode)}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
