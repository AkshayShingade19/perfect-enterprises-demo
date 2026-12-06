import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Save, Truck, Wallet } from 'lucide-react';
import { api, getErrorMessage } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { Product, Purchase, Supplier } from '../lib/types';
import { previewDocument } from '../lib/calc';
import { DraftLine, draftFromInvoiceItems, newLine, toItemPayload, toPreviewLines } from '../lib/draft';
import { addDays, fromPaise, inr, MODE_LABELS, toPaise, todayISO } from '../lib/format';
import { PAYMENT_MODES } from '../lib/states';
import { Badge, Button, Card, Checkbox, Field, Input, PageHeader, PageLoader, SectionCard, Select, Textarea } from '../components/ui';
import { SearchSelect, SelectOption } from '../components/SearchSelect';
import { LineItemsEditor } from '../components/LineItemsEditor';
import { DocTotals } from '../components/DocTotals';

export default function PurchaseForm() {
  const { id } = useParams();
  const editId = id ? Number(id) : null;
  const { company, hasPerm } = useAuth();
  const { success, error } = useToast();
  const navigate = useNavigate();

  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [prefilling, setPrefilling] = useState(!!editId);
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState('');

  const [supplierId, setSupplierId] = useState<number | null>(null);
  const [billNo, setBillNo] = useState('');
  const [purchaseDate, setPurchaseDate] = useState(todayISO());
  const [dueDate, setDueDate] = useState(addDays(todayISO(), Number(company?.due_days || 15)));
  const [isGst, setIsGst] = useState(true);
  const [reverseCharge, setReverseCharge] = useState(false);
  const [paymentTerms, setPaymentTerms] = useState(`${company?.due_days || 15} days`);
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<DraftLine[]>([newLine()]);
  const [overallDiscount, setOverallDiscount] = useState('0');
  const [additionalCharges, setAdditionalCharges] = useState('0');
  const [chargesGstRate, setChargesGstRate] = useState('18');
  const [recordPayment, setRecordPayment] = useState(false);
  const [paidAmount, setPaidAmount] = useState('');
  const [payMode, setPayMode] = useState('cash');
  const [payRef, setPayRef] = useState('');

  const supplier = suppliers.find((s) => s.id === supplierId) || null;
  const intraState = String(company?.state_code || '27') === String(supplier?.state_code || company?.state_code || '27');

  const preview = useMemo(() => previewDocument(toPreviewLines(lines), {
    overallDiscount: toPaise(overallDiscount), additionalCharges: toPaise(additionalCharges),
    chargesGstRate: Number(chargesGstRate) || 0, isGst, intraState, reverseCharge,
  }), [lines, overallDiscount, additionalCharges, chargesGstRate, isGst, intraState, reverseCharge]);

  const loadMasters = useCallback(async () => {
    setLoading(true);
    try {
      const [s, p] = await Promise.all([
        api.get<{ rows: Supplier[] }>('/suppliers', { limit: 200, status: 'active' }),
        api.get<{ rows: Product[] }>('/products', { limit: 200, status: 'active' }),
      ]);
      setSuppliers(s.rows); setProducts(p.rows);
    } catch (e) { error('Could not load suppliers/products', getErrorMessage(e)); }
    finally { setLoading(false); }
  }, [error]);
  useEffect(() => { void loadMasters(); }, [loadMasters]);

  useEffect(() => {
    if (!editId) return;
    let alive = true;
    setPrefilling(true);
    (async () => {
      try {
        const { purchase } = await api.get<{ purchase: Purchase & any }>(`/purchases/${editId}`);
        if (!alive) return;
        setSupplierId(purchase.supplier_id);
        setBillNo(purchase.supplier_bill_no || '');
        setPurchaseDate(purchase.purchase_date);
        setDueDate(purchase.due_date || purchase.purchase_date);
        setIsGst(!!purchase.is_gst);
        setReverseCharge(!!purchase.reverse_charge);
        setPaymentTerms(purchase.payment_terms || '');
        setNotes(purchase.notes || '');
        setLines(draftFromInvoiceItems(purchase.items));
        setOverallDiscount(fromPaise(purchase.overall_discount));
        setAdditionalCharges(fromPaise(purchase.additional_charges));
        setChargesGstRate(String(purchase.charges_gst_rate ?? 0));
        if (purchase.payments?.length || purchase.returns?.length) setBanner('This purchase has payments or returns. Void them before editing to keep stock and ledgers consistent.');
      } catch (e) { if (alive) error('Could not load purchase', getErrorMessage(e)); }
      finally { if (alive) setPrefilling(false); }
    })();
    return () => { alive = false; };
  }, [editId, error]);

  const pickSupplier = (value: number | string | null) => {
    const sid = value === null ? null : Number(value);
    setSupplierId(sid);
    const s = suppliers.find((x) => x.id === sid);
    if (!s) return;
    const days = Number(s.payment_terms_days ?? company?.due_days ?? 15);
    setDueDate(addDays(purchaseDate, days));
    setPaymentTerms(`${days} days`);
  };

  const supplierOptions: SelectOption[] = suppliers.map((s) => ({ value: s.id, label: s.name, sublabel: s.company_name || undefined, meta: [s.mobile, s.gstin, s.city].filter(Boolean).join(' · ') }));
  const validItems = toPreviewLines(lines).filter((l) => (l.product_id || l.product_name?.trim()) && l.quantity > 0);

  const submit = async () => {
    if (!supplierId) { error('Select a supplier', 'A purchase must be linked to a supplier.'); return; }
    if (validItems.length === 0) { error('Add at least one line item'); return; }
    if (recordPayment) {
      const amt = toPaise(paidAmount);
      if (!(amt > 0)) { error('Enter a valid payment amount'); return; }
      if (amt > preview.grand_total) { error('Payment exceeds total'); return; }
    }
    setBusy(true);
    try {
      const body: any = {
        supplier_id: supplierId, supplier_bill_no: billNo || null, purchase_date: purchaseDate, due_date: dueDate,
        is_gst: isGst, reverse_charge: reverseCharge, payment_terms: paymentTerms || null, notes: notes || null,
        items: toItemPayload(lines), overall_discount: toPaise(overallDiscount), additional_charges: toPaise(additionalCharges), charges_gst_rate: Number(chargesGstRate) || 0,
      };
      if (recordPayment && !editId) body.payments = [{ amount: toPaise(paidAmount), mode: payMode, reference: payRef || null, payment_date: purchaseDate }];
      const res = editId ? await api.put<{ purchase: Purchase }>(`/purchases/${editId}`, body) : await api.post<{ purchase: Purchase }>('/purchases', body);
      success(editId ? 'Purchase updated' : 'Purchase recorded', `${res.purchase.purchase_no} · ${inr(res.purchase.grand_total)}`);
      navigate(`/purchases/${res.purchase.id}`);
    } catch (e) { error('Could not save purchase', getErrorMessage(e)); }
    finally { setBusy(false); }
  };

  if (loading || prefilling) return <PageLoader />;

  return (
    <div>
      <PageHeader title={editId ? 'Edit purchase' : 'New purchase'} subtitle="Record a supplier bill and increase stock." actions={<>
        <Link to="/purchases"><Button size="sm" variant="secondary"><ArrowLeft size={14} /> Back</Button></Link>
        <Button size="sm" variant="primary" loading={busy} onClick={() => void submit()}><Save size={15} /> {editId ? 'Save changes' : 'Save purchase'}</Button>
      </>} />
      {banner && <div className="mb-4 rounded-2xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-[13px] text-amber-900">{banner}</div>}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_370px]">
        <div className="space-y-4">
          <SectionCard title="Supplier & bill details">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Supplier" required className="sm:col-span-2">
                <SearchSelect value={supplierId} onChange={pickSupplier} options={supplierOptions} placeholder="Search & select a supplier…" />
                {supplier && <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-ink-400">
                  <span>{supplier.mobile || 'No phone'}</span>
                  {supplier.gstin && <span className="font-mono">{supplier.gstin}</span>}
                  {supplier.state_code && <Badge tone="gray">State {supplier.state_code}</Badge>}
                </div>}
              </Field>
              <Field label="Supplier bill no."><Input value={billNo} onChange={(e) => setBillNo(e.target.value)} placeholder="Invoice / bill reference" /></Field>
              <Field label="Purchase date" required><Input type="date" value={purchaseDate} onChange={(e) => { setPurchaseDate(e.target.value); if (e.target.value) setDueDate(addDays(e.target.value, Number(supplier?.payment_terms_days ?? company?.due_days ?? 15))); }} /></Field>
              <Field label="Due date"><Input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} /></Field>
              <Field label="Payment terms"><Input value={paymentTerms} onChange={(e) => setPaymentTerms(e.target.value)} /></Field>
              <div className="flex flex-wrap items-center gap-5 sm:col-span-2">
                <Checkbox checked={isGst} onChange={setIsGst} label="GST purchase" hint={isGst ? 'Input tax credit eligible' : 'No tax charged'} />
                <Checkbox checked={reverseCharge} onChange={setReverseCharge} label="Reverse charge" disabled={!isGst} />
              </div>
            </div>
          </SectionCard>

          <SectionCard title="Line items" subtitle={`${validItems.length} item(s) · stock increases when you save`} actions={<Badge tone={intraState ? 'blue' : 'violet'}>{isGst ? (intraState ? 'CGST + SGST' : 'IGST') : 'No GST'}</Badge>}>
            <LineItemsEditor products={products} lines={lines} onChange={setLines} preview={preview} rateField="purchase_price" />
          </SectionCard>

          <SectionCard title="Notes">
            <Field label="Notes"><Textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Supplier reference, delivery remarks…" /></Field>
          </SectionCard>
        </div>

        <div className="space-y-4 xl:sticky xl:top-20 xl:self-start">
          <Card className="p-4">
            <h3 className="text-sm font-semibold text-ink-900">Charges & discount</h3>
            <div className="mt-3 space-y-3">
              <Field label="Overall discount (₹)"><Input type="number" min={0} step="0.01" value={overallDiscount} onChange={(e) => setOverallDiscount(e.target.value)} /></Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Additional charges (₹)"><Input type="number" min={0} step="0.01" value={additionalCharges} onChange={(e) => setAdditionalCharges(e.target.value)} /></Field>
                <Field label="GST on charges"><Select value={chargesGstRate} onChange={(e) => setChargesGstRate(e.target.value)}>{[0, 5, 12, 18, 28].map((r) => <option key={r} value={r}>{r}%</option>)}</Select></Field>
              </div>
            </div>
          </Card>
          <DocTotals preview={preview} isGst={isGst} reverseCharge={reverseCharge} intraState={intraState} title="Purchase summary" />
          {!editId && (
            <Card className="p-4">
              <Checkbox checked={recordPayment} onChange={(v) => { setRecordPayment(v); if (v) setPaidAmount(fromPaise(preview.grand_total)); }} label={<span className="flex items-center gap-1.5"><Wallet size={14} /> Record a payment now</span>} hint="Creates a supplier payment against this bill." />
              {recordPayment && (
                <div className="mt-3 space-y-3 rounded-xl border border-ink-100 bg-ink-50/50 p-3">
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Amount (₹)"><Input type="number" min={0} step="0.01" value={paidAmount} onChange={(e) => setPaidAmount(e.target.value)} /></Field>
                    <Field label="Mode"><Select value={payMode} onChange={(e) => setPayMode(e.target.value)}>{PAYMENT_MODES.map((m) => <option key={m} value={m}>{MODE_LABELS[m]}</option>)}</Select></Field>
                  </div>
                  <Field label="Reference"><Input value={payRef} onChange={(e) => setPayRef(e.target.value)} /></Field>
                </div>
              )}
            </Card>
          )}
          <Button className="w-full" variant="primary" size="lg" loading={busy} onClick={() => void submit()}><Truck size={16} /> {editId ? 'Save purchase' : 'Record purchase'}</Button>
        </div>
      </div>
    </div>
  );
}
