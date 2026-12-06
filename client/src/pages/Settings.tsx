import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bell, Building2, CreditCard, FileText, Hash, ImagePlus, Printer, RefreshCw, Save, Settings2, ShieldCheck, Trash2, Upload,
} from 'lucide-react';
import { api, getErrorMessage } from '../lib/api';
import { useToast } from '../context/ToastContext';
import { useAuth } from '../context/AuthContext';
import { Company } from '../lib/types';
import { formatDate } from '../lib/format';
import { GST_RATES, STATES } from '../lib/states';
import {
  Badge, Button, Card, Checkbox, Field, InfoRow, Input, PageHeader, PageLoader, SectionCard, Select, Tabs, Textarea,
} from '../components/ui';

const FORMAT_FIELDS: Array<{ key: string; label: string; hint: string }> = [
  { key: 'invoice_format', label: 'Sales invoice', hint: 'e.g. INV/{FY}/{SEQ:4}' },
  { key: 'purchase_format', label: 'Purchase', hint: 'e.g. PUR/{FY}/{SEQ:4}' },
  { key: 'receipt_format', label: 'Receipt', hint: 'e.g. RCPT/{SEQ:4}' },
  { key: 'payment_format', label: 'Payment voucher', hint: 'e.g. PAY/{SEQ:4}' },
  { key: 'credit_note_format', label: 'Credit note', hint: 'e.g. CN/{FY}/{SEQ:4}' },
  { key: 'debit_note_format', label: 'Debit note', hint: 'e.g. DN/{FY}/{SEQ:4}' },
  { key: 'expense_format', label: 'Expense', hint: 'e.g. EXP/{FY}/{SEQ:4}' },
  { key: 'production_format', label: 'Production order', hint: 'e.g. PRD/{FY}/{SEQ:4}' },
];

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December',
];

const TEXT_FIELDS = [
  'name', 'legal_name', 'gstin', 'pan', 'address1', 'address2', 'city', 'state', 'state_code', 'pincode',
  'phone', 'alt_phone', 'email', 'website', 'bank_name', 'bank_account_name', 'bank_account_number', 'bank_ifsc',
  'bank_branch', 'invoice_prefix', 'purchase_prefix', 'invoice_format', 'purchase_format', 'receipt_format',
  'payment_format', 'credit_note_format', 'debit_note_format', 'expense_format', 'production_format',
  'invoice_terms', 'invoice_notes', 'logo_path', 'signature_path', 'print_size', 'currency',
];

function textValue(value: any): string {
  return value === null || value === undefined ? '' : String(value);
}

function parseAlerts(raw: any): Record<string, boolean> {
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw || '{}') : raw || {};
    return { lowStock: true, overdue: true, payments: true, activity: true, ...parsed };
  } catch {
    return { lowStock: true, overdue: true, payments: true, activity: true };
  }
}

export default function Settings() {
  const { company: sessionCompany, hasPerm, refreshCompany } = useAuth();
  const { success, error, info } = useToast();
  const canWrite = hasPerm('settings.write');

  const [tab, setTab] = useState('company');
  const [company, setCompany] = useState<Company | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState<'logo_path' | 'signature_path' | null>(null);
  const [form, setForm] = useState<Record<string, string>>({});
  const [modules, setModules] = useState({ manufacturing_enabled: false, negative_stock_allowed: false, low_stock_alerts: true });
  const [alerts, setAlerts] = useState(parseAlerts({}));
  const [nextNumbers, setNextNumbers] = useState<{ invoice: string; purchase: string } | null>(null);
  const logoRef = useRef<HTMLInputElement>(null);
  const signatureRef = useRef<HTMLInputElement>(null);

  const applyCompany = useCallback((c: Company) => {
    setCompany(c);
    const next: Record<string, string> = {};
    for (const key of TEXT_FIELDS) next[key] = textValue(c[key]);
    next.default_gst_rate = textValue(c.default_gst_rate ?? 18);
    next.fy_start_month = textValue(c.fy_start_month ?? 4);
    next.due_days = textValue(c.due_days ?? 15);
    if (!next.currency) next.currency = 'INR';
    if (!next.print_size) next.print_size = 'a4';
    setForm(next);
    setModules({
      manufacturing_enabled: !!c.manufacturing_enabled,
      negative_stock_allowed: !!c.negative_stock_allowed,
      low_stock_alerts: !!c.low_stock_alerts,
    });
    setAlerts(parseAlerts(c.alert_prefs));
    setNextNumbers(c.next_numbers || null);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get<{ company: Company; states: any[] }>('/settings');
      applyCompany(res.company);
    } catch (e) {
      error('Could not load settings', getErrorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [applyCompany, error]);

  useEffect(() => { void load(); }, [load]);

  const set = (key: string, value: string) => setForm((f) => ({ ...f, [key]: value }));

  const pickState = (code: string) => {
    const state = STATES.find((s) => s.code === code);
    setForm((f) => ({ ...f, state_code: code, state: state?.name || f.state }));
  };

  const upload = async (kind: 'logo_path' | 'signature_path', file?: File | null) => {
    if (!file) return;
    if (!/\.(png|jpe?g|webp|svg)$/i.test(file.name)) { error('Unsupported image', 'Use a PNG, JPG, WEBP or SVG file.'); return; }
    setUploading(kind);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await api.upload<{ path: string }>('/uploads/image', fd);
      set(kind, res.path);
      info('Image uploaded', 'Click “Save changes” to attach it to the company profile.');
    } catch (e) {
      error('Could not upload image', getErrorMessage(e));
    } finally {
      setUploading(null);
      if (kind === 'logo_path' && logoRef.current) logoRef.current.value = '';
      if (kind === 'signature_path' && signatureRef.current) signatureRef.current.value = '';
    }
  };

  const save = async () => {
    if (!form.name?.trim()) { error('Company name is required'); return; }
    if (form.gstin && !/^[0-9A-Z]{15}$/.test(form.gstin.trim().toUpperCase())) {
      error('Invalid GSTIN', 'A GSTIN must be exactly 15 letters and digits.');
      return;
    }
    if (form.state_code && !/^\d{2}$/.test(form.state_code)) { error('State code must be 2 digits'); return; }
    for (const f of FORMAT_FIELDS) {
      if (!form[f.key]?.includes('{SEQ')) { error('Invalid document format', `${f.label} format must include {SEQ} to guarantee unique numbers.`); return; }
    }
    const gst = Number(form.default_gst_rate || 0);
    if (!(gst >= 0 && gst <= 50)) { error('Default GST rate must be between 0 and 50'); return; }
    const fyMonth = Number(form.fy_start_month || 4);
    if (!(fyMonth >= 1 && fyMonth <= 12)) { error('Financial year start month must be between 1 and 12'); return; }

    setSaving(true);
    try {
      const payload: Record<string, any> = {};
      for (const key of TEXT_FIELDS) payload[key] = form[key] ?? '';
      payload.gstin = form.gstin ? form.gstin.trim().toUpperCase() : '';
      payload.state_code = form.state_code || '';
      payload.default_gst_rate = gst;
      payload.fy_start_month = fyMonth;
      payload.due_days = Math.max(0, Number(form.due_days || 0));
      payload.print_size = form.print_size || 'a4';
      payload.currency = 'INR';
      payload.manufacturing_enabled = modules.manufacturing_enabled;
      payload.negative_stock_allowed = modules.negative_stock_allowed;
      payload.low_stock_alerts = modules.low_stock_alerts;
      payload.alert_prefs = alerts;

      const res = await api.patch<{ company: Company }>('/settings', payload);
      applyCompany(res.company);
      await refreshCompany();
      success('Settings saved', 'Company profile and billing preferences were updated.');
    } catch (e) {
      error('Could not save settings', getErrorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  if (loading || !company) return <PageLoader />;

  return (
    <div>
      <PageHeader
        title="Settings"
        subtitle="Company profile, GST defaults, document numbering, printing and modules."
        badge={!canWrite ? <Badge tone="amber">Read only</Badge> : undefined}
        actions={<>
          <Button size="sm" variant="secondary" loading={loading} onClick={() => void load()}><RefreshCw size={14} /> Reload</Button>
          {canWrite && <Button size="sm" variant="primary" loading={saving} onClick={() => void save()}><Save size={15} /> Save changes</Button>}
        </>}
      />

      {!canWrite && (
        <div className="mb-4 rounded-2xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-[13px] text-amber-900">
          Your role can view settings but not change them. Ask an administrator for the <span className="font-semibold">settings.write</span> permission.
        </div>
      )}

      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          { key: 'company', label: 'Company', icon: <Building2 size={14} /> },
          { key: 'billing', label: 'Bank & tax', icon: <CreditCard size={14} /> },
          { key: 'numbering', label: 'Numbering', icon: <Hash size={14} /> },
          { key: 'print', label: 'Printing & terms', icon: <Printer size={14} /> },
          { key: 'modules', label: 'Modules & alerts', icon: <Settings2 size={14} /> },
        ]}
        className="mb-4"
      />

      {tab === 'company' && (
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
          <SectionCard title="Company profile" subtitle="Shown on invoices, purchase orders, receipts and reports.">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Company name" required>
                <Input disabled={!canWrite} value={form.name || ''} onChange={(e) => set('name', e.target.value)} />
              </Field>
              <Field label="Legal name">
                <Input disabled={!canWrite} value={form.legal_name || ''} onChange={(e) => set('legal_name', e.target.value)} />
              </Field>
              <Field label="GSTIN" hint="15 characters, e.g. 27AABCP1234A1Z5">
                <Input disabled={!canWrite} value={form.gstin || ''} onChange={(e) => set('gstin', e.target.value.toUpperCase())} className="font-mono uppercase" maxLength={15} />
              </Field>
              <Field label="PAN">
                <Input disabled={!canWrite} value={form.pan || ''} onChange={(e) => set('pan', e.target.value.toUpperCase())} className="font-mono uppercase" maxLength={10} />
              </Field>
              <Field label="Phone">
                <Input disabled={!canWrite} value={form.phone || ''} onChange={(e) => set('phone', e.target.value)} />
              </Field>
              <Field label="Alternate phone">
                <Input disabled={!canWrite} value={form.alt_phone || ''} onChange={(e) => set('alt_phone', e.target.value)} />
              </Field>
              <Field label="Email">
                <Input type="email" disabled={!canWrite} value={form.email || ''} onChange={(e) => set('email', e.target.value)} />
              </Field>
              <Field label="Website">
                <Input disabled={!canWrite} value={form.website || ''} onChange={(e) => set('website', e.target.value)} />
              </Field>
              <Field label="Address line 1" className="sm:col-span-2">
                <Input disabled={!canWrite} value={form.address1 || ''} onChange={(e) => set('address1', e.target.value)} />
              </Field>
              <Field label="Address line 2" className="sm:col-span-2">
                <Input disabled={!canWrite} value={form.address2 || ''} onChange={(e) => set('address2', e.target.value)} />
              </Field>
              <Field label="City">
                <Input disabled={!canWrite} value={form.city || ''} onChange={(e) => set('city', e.target.value)} />
              </Field>
              <Field label="Pincode">
                <Input disabled={!canWrite} value={form.pincode || ''} onChange={(e) => set('pincode', e.target.value)} />
              </Field>
              <Field label="State" className="sm:col-span-2">
                <Select disabled={!canWrite} value={form.state_code || ''} onChange={(e) => pickState(e.target.value)}>
                  <option value="">Select state…</option>
                  {STATES.map((s) => <option key={s.code} value={s.code}>{s.code} · {s.name}</option>)}
                </Select>
              </Field>
            </div>
          </SectionCard>

          <div className="space-y-4">
            <SectionCard title="Logo & signature" subtitle="PNG, JPG, WEBP or SVG · up to 5 MB">
              <div className="space-y-4">
                <div>
                  <p className="label">Company logo</p>
                  <div className="flex items-center gap-3">
                    <div className="grid h-20 w-20 place-items-center overflow-hidden rounded-xl border border-dashed border-ink-200 bg-ink-50">
                      {form.logo_path ? <img src={form.logo_path} alt="Company logo" className="max-h-full max-w-full object-contain" /> : <ImagePlus size={22} className="text-ink-300" />}
                    </div>
                    <div className="space-y-1.5">
                      <Button size="sm" variant="secondary" loading={uploading === 'logo_path'} disabled={!canWrite} onClick={() => logoRef.current?.click()}>
                        <Upload size={14} /> Upload logo
                      </Button>
                      {form.logo_path && canWrite && <button onClick={() => set('logo_path', '')} className="block text-xs font-semibold text-rose-600 hover:underline"><Trash2 size={12} className="inline" /> Remove</button>}
                    </div>
                    <input ref={logoRef} type="file" accept=".png,.jpg,.jpeg,.webp,.svg" className="hidden" onChange={(e) => void upload('logo_path', e.target.files?.[0])} />
                  </div>
                </div>
                <div>
                  <p className="label">Authorised signature</p>
                  <div className="flex items-center gap-3">
                    <div className="grid h-20 w-28 place-items-center overflow-hidden rounded-xl border border-dashed border-ink-200 bg-ink-50">
                      {form.signature_path ? <img src={form.signature_path} alt="Authorised signature" className="max-h-full max-w-full object-contain" /> : <ImagePlus size={22} className="text-ink-300" />}
                    </div>
                    <div className="space-y-1.5">
                      <Button size="sm" variant="secondary" loading={uploading === 'signature_path'} disabled={!canWrite} onClick={() => signatureRef.current?.click()}>
                        <Upload size={14} /> Upload signature
                      </Button>
                      {form.signature_path && canWrite && <button onClick={() => set('signature_path', '')} className="block text-xs font-semibold text-rose-600 hover:underline"><Trash2 size={12} className="inline" /> Remove</button>}
                    </div>
                    <input ref={signatureRef} type="file" accept=".png,.jpg,.jpeg,.webp,.svg" className="hidden" onChange={(e) => void upload('signature_path', e.target.files?.[0])} />
                  </div>
                </div>
              </div>
            </SectionCard>

            <Card className="p-4">
              <div className="flex items-center gap-2"><ShieldCheck size={16} className="text-emerald-600" /><h3 className="text-sm font-semibold text-ink-900">GST identity</h3></div>
              <div className="mt-2 space-y-0.5">
                <InfoRow label="GSTIN" value={form.gstin || '—'} />
                <InfoRow label="State" value={[form.state, form.state_code && `(${form.state_code})`].filter(Boolean).join(' ') || '—'} />
                <InfoRow label="Financial year" value={`Starts ${MONTHS[Math.max(0, Math.min(11, Number(form.fy_start_month || 4) - 1))]}`} />
                <InfoRow label="Last updated" value={formatDate(company.updated_at)} />
              </div>
            </Card>
          </div>
        </div>
      )}

      {tab === 'billing' && (
        <div className="space-y-4">
          <SectionCard title="Bank details" subtitle="Printed on invoices for payment reference.">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Bank name"><Input disabled={!canWrite} value={form.bank_name || ''} onChange={(e) => set('bank_name', e.target.value)} /></Field>
              <Field label="Account name"><Input disabled={!canWrite} value={form.bank_account_name || ''} onChange={(e) => set('bank_account_name', e.target.value)} /></Field>
              <Field label="Account number"><Input disabled={!canWrite} value={form.bank_account_number || ''} onChange={(e) => set('bank_account_number', e.target.value)} className="font-mono" /></Field>
              <Field label="IFSC"><Input disabled={!canWrite} value={form.bank_ifsc || ''} onChange={(e) => set('bank_ifsc', e.target.value.toUpperCase())} className="font-mono uppercase" /></Field>
              <Field label="Branch" className="sm:col-span-2"><Input disabled={!canWrite} value={form.bank_branch || ''} onChange={(e) => set('bank_branch', e.target.value)} /></Field>
            </div>
          </SectionCard>

          <SectionCard title="Billing defaults" subtitle="Applied to new invoices and purchases; documents keep the values they were created with.">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <Field label="Default GST rate">
                <Select disabled={!canWrite} value={form.default_gst_rate || '18'} onChange={(e) => set('default_gst_rate', e.target.value)}>
                  {GST_RATES.map((r) => <option key={r} value={r}>{r}%</option>)}
                </Select>
              </Field>
              <Field label="Payment due days">
                <Input type="number" min={0} disabled={!canWrite} value={form.due_days || '0'} onChange={(e) => set('due_days', e.target.value)} />
              </Field>
              <Field label="Financial year starts">
                <Select disabled={!canWrite} value={form.fy_start_month || '4'} onChange={(e) => set('fy_start_month', e.target.value)}>
                  {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
                </Select>
              </Field>
              <Field label="Invoice prefix" hint="Used by {PREFIX} in the invoice format">
                <Input disabled={!canWrite} value={form.invoice_prefix || ''} onChange={(e) => set('invoice_prefix', e.target.value.toUpperCase())} className="font-mono uppercase" />
              </Field>
              <Field label="Purchase prefix" hint="Used by {PREFIX} in the purchase format">
                <Input disabled={!canWrite} value={form.purchase_prefix || ''} onChange={(e) => set('purchase_prefix', e.target.value.toUpperCase())} className="font-mono uppercase" />
              </Field>
              <Field label="Currency"><Input value="INR — Indian Rupee" disabled /></Field>
            </div>
          </SectionCard>

          <SectionCard title="Next document numbers" subtitle="Preview only — numbers are reserved automatically when documents are saved.">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-brand-100 bg-brand-50/60 px-4 py-3">
                <p className="text-[10px] font-bold uppercase tracking-wider text-brand-600">Next invoice</p>
                <p className="mt-1 font-mono text-lg font-bold text-ink-900">{nextNumbers?.invoice || '—'}</p>
              </div>
              <div className="rounded-xl border border-ink-100 bg-ink-50 px-4 py-3">
                <p className="text-[10px] font-bold uppercase tracking-wider text-ink-400">Next purchase</p>
                <p className="mt-1 font-mono text-lg font-bold text-ink-900">{nextNumbers?.purchase || '—'}</p>
              </div>
            </div>
          </SectionCard>
        </div>
      )}

      {tab === 'numbering' && (
        <div className="space-y-4">
          <SectionCard title="Document number formats" subtitle="Every format must contain {SEQ} so numbers stay unique. Numbers never repeat, even after cancellation.">
            <div className="grid gap-4 sm:grid-cols-2">
              {FORMAT_FIELDS.map((f) => (
                <Field key={f.key} label={f.label} hint={f.hint}>
                  <Input disabled={!canWrite} value={form[f.key] || ''} onChange={(e) => set(f.key, e.target.value)} className="font-mono" />
                </Field>
              ))}
            </div>
          </SectionCard>

          <SectionCard title="Placeholders" subtitle="Combine these tokens to build your own numbering scheme.">
            <div className="grid gap-2 text-xs sm:grid-cols-2 lg:grid-cols-4">
              {[
                ['{PREFIX}', 'Invoice or purchase prefix'],
                ['{FY}', 'Financial year · 2026-27'],
                ['{FY2}', 'Short FY · 26-27'],
                ['{YYYY}', 'Current year · 2026'],
                ['{YY}', 'Short year · 26'],
                ['{MM}', 'Current month · 04'],
                ['{DD}', 'Current day · 15'],
                ['{SEQ}', 'Sequence number'],
                ['{SEQ:4}', 'Zero-padded sequence · 0001'],
              ].map(([token, desc]) => (
                <div key={token} className="rounded-lg border border-ink-100 bg-ink-50/60 px-3 py-2">
                  <p className="font-mono font-semibold text-ink-800">{token}</p>
                  <p className="mt-0.5 text-[11px] text-ink-400">{desc}</p>
                </div>
              ))}
            </div>
            <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
              Tip: keeping <span className="font-mono font-semibold">{'{FY}'}</span> in the format makes year-end numbering clean. The system still enforces global uniqueness if you omit it.
            </p>
          </SectionCard>

          <SectionCard title="Current preview" subtitle="Based on the next available sequence for this financial year.">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-brand-100 bg-brand-50/60 px-4 py-3">
                <p className="text-[10px] font-bold uppercase tracking-wider text-brand-600">Sales invoice</p>
                <p className="mt-1 font-mono text-base font-bold text-ink-900">{nextNumbers?.invoice || '—'}</p>
              </div>
              <div className="rounded-xl border border-ink-100 bg-ink-50 px-4 py-3">
                <p className="text-[10px] font-bold uppercase tracking-wider text-ink-400">Purchase</p>
                <p className="mt-1 font-mono text-base font-bold text-ink-900">{nextNumbers?.purchase || '—'}</p>
              </div>
            </div>
            <p className="mt-3 text-[11px] text-ink-400">Previews refresh after saving settings or creating documents.</p>
          </SectionCard>
        </div>
      )}

      {tab === 'print' && (
        <div className="space-y-4">
          <SectionCard title="Printing" subtitle="Default paper size for invoices, receipts and reports.">
            <div className="grid gap-4 sm:grid-cols-3">
              {[
                { value: 'a4', title: 'A4', desc: 'Standard office printing', icon: <FileText size={18} /> },
                { value: 'a5', title: 'A5', desc: 'Compact invoice copy', icon: <FileText size={15} /> },
                { value: 'thermal', title: '80 mm thermal', desc: 'Receipt / POS printer', icon: <Printer size={18} /> },
              ].map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  disabled={!canWrite}
                  onClick={() => set('print_size', opt.value)}
                  className={`rounded-xl border p-4 text-left transition ${form.print_size === opt.value ? 'border-brand-400 bg-brand-50/60 ring-2 ring-brand-500/15' : 'border-ink-200 bg-white hover:border-ink-300'}`}
                >
                  <span className={`inline-flex h-9 w-9 items-center justify-center rounded-lg ${form.print_size === opt.value ? 'bg-brand-600 text-white' : 'bg-ink-100 text-ink-500'}`}>{opt.icon}</span>
                  <p className="mt-2 text-sm font-semibold text-ink-900">{opt.title}</p>
                  <p className="text-[11px] text-ink-400">{opt.desc}</p>
                </button>
              ))}
            </div>
            <p className="mt-3 text-[11px] text-ink-400">You can still choose a different size each time you print from an invoice or report.</p>
          </SectionCard>

          <SectionCard title="Invoice terms & notes" subtitle="Default text printed on sales invoices.">
            <div className="space-y-4">
              <Field label="Terms & conditions">
                <Textarea disabled={!canWrite} value={form.invoice_terms || ''} onChange={(e) => set('invoice_terms', e.target.value)} className="min-h-[120px]" placeholder="Goods once sold…" />
              </Field>
              <Field label="Footer note">
                <Textarea disabled={!canWrite} value={form.invoice_notes || ''} onChange={(e) => set('invoice_notes', e.target.value)} className="min-h-[80px]" placeholder="Thank you for your business!" />
              </Field>
            </div>
          </SectionCard>
        </div>
      )}

      {tab === 'modules' && (
        <div className="space-y-4">
          <SectionCard title="Modules" subtitle="Turn optional features on or off. Billing, inventory and GST are always enabled.">
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-4 rounded-xl border border-ink-100 p-4">
                <div>
                  <p className="flex items-center gap-2 text-sm font-semibold text-ink-900"><Settings2 size={15} className="text-brand-600" /> Manufacturing</p>
                  <p className="mt-0.5 text-xs text-ink-400">Bills of materials, production orders and raw-material consumption. Enabling this reveals the Manufacturing module.</p>
                </div>
                <button
                  type="button"
                  disabled={!canWrite}
                  onClick={() => setModules((m) => ({ ...m, manufacturing_enabled: !m.manufacturing_enabled }))}
                  className={`relative h-6 w-11 shrink-0 rounded-full transition ${modules.manufacturing_enabled ? 'bg-brand-600' : 'bg-ink-200'}`}
                  aria-label="Toggle manufacturing"
                >
                  <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition ${modules.manufacturing_enabled ? 'left-[22px]' : 'left-0.5'}`} />
                </button>
              </div>

              <Checkbox checked={modules.negative_stock_allowed} onChange={(v) => setModules((m) => ({ ...m, negative_stock_allowed: v }))} label="Allow negative stock" hint="When off, invoices and purchases that would take stock below zero are blocked." disabled={!canWrite} />
              <Checkbox checked={modules.low_stock_alerts} onChange={(v) => setModules((m) => ({ ...m, low_stock_alerts: v }))} label="Low stock alerts" hint="Show low and out-of-stock items in notifications and the inventory dashboard." disabled={!canWrite} />
            </div>
          </SectionCard>

          <SectionCard title="Notification preferences" subtitle="Choose which alerts appear in the topbar and dashboard.">
            <div className="grid gap-3 sm:grid-cols-2">
              {[
                { key: 'lowStock', title: 'Low / out of stock', desc: 'Products at or below their minimum level', icon: <Bell size={15} /> },
                { key: 'overdue', title: 'Overdue invoices', desc: 'Unpaid invoices past their due date', icon: <Bell size={15} /> },
                { key: 'payments', title: 'Partial payments', desc: 'Invoices with a remaining balance', icon: <Bell size={15} /> },
                { key: 'activity', title: 'Recent activity', desc: 'Latest sales, purchases and stock changes', icon: <Bell size={15} /> },
              ].map((item) => (
                <label key={item.key} className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 transition ${alerts[item.key] ? 'border-brand-200 bg-brand-50/40' : 'border-ink-100'}`}>
                  <input type="checkbox" disabled={!canWrite} checked={!!alerts[item.key]}
                    onChange={(e) => setAlerts((a) => ({ ...a, [item.key]: e.target.checked }))}
                    className="mt-1 h-4 w-4 rounded border-ink-300 text-brand-600 focus:ring-brand-500" />
                  <span>
                    <span className="flex items-center gap-1.5 text-sm font-semibold text-ink-800">{item.icon} {item.title}</span>
                    <span className="block text-[11px] text-ink-400">{item.desc}</span>
                  </span>
                </label>
              ))}
            </div>
            <p className="mt-3 text-[11px] text-ink-400">Preferences are per company and apply to all users (subject to their permissions).</p>
          </SectionCard>

          {modules.negative_stock_allowed && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-[12px] text-amber-900">
              <span className="font-semibold">Negative stock is enabled.</span> Sales and stock adjustments can take inventory below zero. This may hide shortages — use it only for advance billing workflows.
            </div>
          )}
        </div>
      )}

      {canWrite && (
        <div className="mt-5 flex items-center justify-between gap-3 rounded-2xl border border-ink-100 bg-white px-4 py-3 shadow-sm">
          <p className="text-[11px] text-ink-400">
            {sessionCompany?.name || company.name} · Settings changes are recorded in the audit trail.
          </p>
          <Button variant="primary" loading={saving} onClick={() => void save()}><Save size={15} /> Save changes</Button>
        </div>
      )}
    </div>
  );
}
