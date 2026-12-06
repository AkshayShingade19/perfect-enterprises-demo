import { useEffect, useMemo, useState } from 'react';
import { Banknote, Wallet } from 'lucide-react';
import { api, getErrorMessage } from '../lib/api';
import { useToast } from '../context/ToastContext';
import { Customer, Supplier, Payment } from '../lib/types';
import { fromPaise, formatDate, inr, MODE_LABELS, toPaise, todayISO } from '../lib/format';
import { PAYMENT_MODES } from '../lib/states';
import { Button, Field, Input, Modal, Select, Textarea, ToggleGroup } from './ui';
import { SearchSelect, SelectOption } from './SearchSelect';

export interface OpenDocument {
  id: number;
  label: string;
  date: string;
  due_date?: string;
  total: number;
  balance: number;
}

export interface FixedDocument {
  kind: 'invoice' | 'purchase';
  id: number;
  label: string;
  balance: number;
  partyName?: string;
}

interface OpenDocRow {
  id: number;
  invoice_no?: string;
  purchase_no?: string;
  invoice_date?: string;
  purchase_date?: string;
  due_date?: string;
  grand_total: number;
  balance: number;
}

export function PaymentModal({
  open,
  onClose,
  onSaved,
  fixed,
  defaultPartyType = 'customer',
  defaultPartyId,
  title,
}: {
  open: boolean;
  onClose: () => void;
  onSaved?: (payment: Payment | any) => void;
  fixed?: FixedDocument;
  defaultPartyType?: 'customer' | 'supplier';
  defaultPartyId?: number | null;
  title?: string;
}) {
  const { success, error } = useToast();
  const [type, setType] = useState<'customer' | 'supplier'>('customer');
  const [partyId, setPartyId] = useState<number | null>(null);
  const [parties, setParties] = useState<Array<Customer | Supplier>>([]);
  const [docs, setDocs] = useState<OpenDocument[]>([]);
  const [docId, setDocId] = useState<number>(0);
  const [amount, setAmount] = useState('');
  const [mode, setMode] = useState('cash');
  const [date, setDate] = useState(todayISO());
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [loadingDocs, setLoadingDocs] = useState(false);
  const [formError, setFormError] = useState('');

  useEffect(() => {
    if (!open) return;
    setType(fixed ? (fixed.kind === 'purchase' ? 'supplier' : 'customer') : defaultPartyType);
    setPartyId(fixed ? null : defaultPartyId ?? null);
    setDocId(0);
    setAmount(fixed ? fromPaise(fixed.balance) : '');
    setMode('cash');
    setDate(todayISO());
    setReference('');
    setNotes('');
    setFormError('');
    setDocs([]);
  }, [open, fixed, defaultPartyType, defaultPartyId]);

  useEffect(() => {
    if (!open || fixed) return;
    let alive = true;
    setParties([]);
    const path = type === 'customer' ? '/customers' : '/suppliers';
    api.get<{ rows: Array<Customer | Supplier> }>(path, { limit: 200, status: 'active' })
      .then((res) => { if (alive) setParties(res.rows); })
      .catch(() => { if (alive) setParties([]); });
    return () => { alive = false; };
  }, [open, type, fixed]);

  useEffect(() => {
    if (!open || fixed || !partyId) { setDocs([]); return; }
    let alive = true;
    setLoadingDocs(true);
    setDocId(0);
    const path = type === 'customer' ? '/payments/open-invoices' : '/payments/open-purchases';
    const query = type === 'customer' ? { customer_id: partyId } : { supplier_id: partyId };
    api.get<{ rows: OpenDocRow[] }>(path, query)
      .then((res) => {
        if (!alive) return;
        setDocs(res.rows.map((r) => ({
          id: r.id,
          label: (r.invoice_no || r.purchase_no || `#${r.id}`),
          date: r.invoice_date || r.purchase_date || '',
          due_date: r.due_date,
          total: r.grand_total,
          balance: r.balance,
        })));
      })
      .catch(() => { if (alive) setDocs([]); })
      .finally(() => { if (alive) setLoadingDocs(false); });
    return () => { alive = false; };
  }, [open, fixed, partyId, type]);

  const partyOptions: SelectOption[] = useMemo(() => parties.map((p) => ({
    value: p.id,
    label: p.name,
    sublabel: (p as Customer).company_name || undefined,
    meta: [p.mobile, p.gstin, (p as any).outstanding ? `Outstanding ${inr((p as any).outstanding)}` : ''].filter(Boolean).join(' · '),
  })), [parties]);

  const selectedDoc = docs.find((d) => d.id === docId) || null;
  const balanceCap = fixed ? fixed.balance : selectedDoc?.balance ?? null;

  const pickDoc = (value: string) => {
    const id = Number(value);
    setDocId(id);
    const doc = docs.find((d) => d.id === id);
    if (doc) setAmount(fromPaise(doc.balance));
  };

  const submit = async () => {
    setFormError('');
    const paise = toPaise(amount);
    if (!(paise > 0)) { setFormError('Enter an amount greater than zero.'); return; }
    if (balanceCap !== null && paise > balanceCap) { setFormError(`Amount cannot exceed the outstanding balance of ${inr(balanceCap)}.`); return; }
    if (!fixed && !partyId) { setFormError(`Select a ${type}.`); return; }
    setBusy(true);
    try {
      const body: any = {
        amount: paise,
        mode,
        payment_date: date || todayISO(),
        reference: reference.trim() || null,
        notes: notes.trim() || null,
      };
      if (fixed) {
        if (fixed.kind === 'invoice') body.invoice_id = fixed.id;
        else body.purchase_id = fixed.id;
      } else if (docId) {
        if (type === 'customer') body.invoice_id = docId;
        else body.purchase_id = docId;
      } else {
        body.party_type = type;
        body.party_id = partyId;
        body.kind = 'advance';
      }
      const res = await api.post<{ payment: any }>('/payments', body);
      success('Payment recorded', `${res.payment?.receiptNo || 'Receipt'} · ${inr(paise)} ${type === 'customer' ? 'received' : 'paid'}.`);
      onSaved?.(res.payment);
      onClose();
    } catch (e) {
      error('Could not record payment', getErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const fixedPartyName = fixed?.partyName;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title || (fixed ? 'Record payment' : 'Add payment')}
      subtitle={fixed ? `${fixed.kind === 'invoice' ? 'Receipt against invoice' : 'Payment against purchase'} ${fixed.label}` : 'Record a collection, supplier payment or advance.'}
      size="md"
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} onClick={() => void submit()}><Wallet size={15} /> Save payment</Button></>}
    >
      <div className="space-y-4">
        {fixed ? (
          <div className="rounded-xl border border-ink-100 bg-ink-50/60 p-3">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-ink-900">{fixed.label}</p>
                <p className="text-xs text-ink-400">{fixedPartyName || (fixed.kind === 'invoice' ? 'Customer invoice' : 'Supplier purchase')}</p>
              </div>
              <div className="text-right">
                <p className="text-[10px] uppercase tracking-wide text-ink-400">Balance</p>
                <p className="text-sm font-bold text-ink-900 num">{inr(fixed.balance)}</p>
              </div>
            </div>
          </div>
        ) : (
          <>
            <div>
              <span className="label">Payment type</span>
              <ToggleGroup
                value={type}
                onChange={(v) => { setType(v as 'customer' | 'supplier'); setPartyId(null); setDocId(0); setAmount(''); }}
                options={[
                  { value: 'customer', label: 'Received from customer', icon: <Banknote size={14} /> },
                  { value: 'supplier', label: 'Paid to supplier', icon: <Wallet size={14} /> },
                ]}
              />
            </div>
            <Field label={type === 'customer' ? 'Customer' : 'Supplier'} required>
              <SearchSelect
                value={partyId}
                onChange={(v) => { setPartyId(v === null ? null : Number(v)); setDocId(0); setAmount(''); }}
                options={partyOptions}
                placeholder={`Select ${type}…`}
                searchPlaceholder="Search by name, mobile, GSTIN…"
              />
            </Field>
            {partyId && (
              <Field label="Apply to" hint={loadingDocs ? 'Loading open documents…' : docs.length === 0 ? 'No open documents — this will be recorded as an advance.' : 'Leave as On account to record an advance.'}>
                <Select value={docId} onChange={(e) => pickDoc(e.target.value)} disabled={loadingDocs}>
                  <option value={0}>On account (advance)</option>
                  {docs.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.label} · {formatDate(d.date)} · balance {inr(d.balance)}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
          </>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Amount (₹)" required>
            <Input type="number" min={0} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" autoFocus />
          </Field>
          <Field label="Payment date" required>
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <Field label="Mode">
            <Select value={mode} onChange={(e) => setMode(e.target.value)}>
              {PAYMENT_MODES.map((m) => <option key={m} value={m}>{MODE_LABELS[m]}</option>)}
            </Select>
          </Field>
          <Field label="Reference / UTR">
            <Input value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Cheque no., UTR, etc." />
          </Field>
        </div>
        <Field label="Notes">
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} className="min-h-[64px]" placeholder="Optional note for this payment…" />
        </Field>
        {formError && <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">{formError}</p>}
      </div>
    </Modal>
  );
}
