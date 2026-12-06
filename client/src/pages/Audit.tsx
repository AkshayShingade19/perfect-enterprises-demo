import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity, CalendarClock, Copy, Download, FileClock, FilterX, History, KeyRound,
  RefreshCw, ShieldCheck, UserRound, Users,
} from 'lucide-react';
import { api, getErrorMessage } from '../lib/api';
import { useToast } from '../context/ToastContext';
import { Paginated } from '../lib/types';
import { formatDateTime, todayISO } from '../lib/format';
import { useDebounced } from '../lib/hooks';
import {
  Badge, Button, DataTable, EmptyState, Field, Input, Modal, PageHeader,
  Pagination, SearchInput, SectionCard, Select, StatCard, Tabs,
} from '../components/ui';

interface AuditRow {
  id: number;
  user_id?: number | null;
  user_name?: string | null;
  action: string;
  entity_type: string;
  entity_id?: string | null;
  summary?: string | null;
  before_json?: string | null;
  after_json?: string | null;
  created_at: string;
}

interface LoginRow {
  id: number;
  user_id?: number | null;
  name?: string | null;
  email?: string | null;
  ip?: string | null;
  user_agent?: string | null;
  success: number;
  created_at: string;
}

const ENTITY_TYPES = [
  'invoice', 'purchase', 'payment', 'product', 'customer', 'supplier', 'expense', 'return',
  'stock', 'bom', 'production', 'user', 'settings', 'backup', 'company', 'auth',
];

const ENTITY_LABELS: Record<string, string> = {
  invoice: 'Sales invoice', purchase: 'Purchase', payment: 'Payment', product: 'Product', customer: 'Customer',
  supplier: 'Supplier', expense: 'Expense', return: 'Return', stock: 'Stock', bom: 'Bill of materials',
  production: 'Production', user: 'User', settings: 'Settings', backup: 'Backup', company: 'Company', auth: 'Sign-in',
};

function actionTone(action: string): 'green' | 'red' | 'amber' | 'blue' | 'gray' | 'violet' {
  if (/delete|cancel|void|deactivate|reverse|failed/i.test(action)) return 'red';
  if (/create|add|complete|activate|login/i.test(action)) return 'green';
  if (/restore|reset|amend/i.test(action)) return 'amber';
  if (/backup/i.test(action)) return 'violet';
  if (/update|edit|change/i.test(action)) return 'blue';
  return 'gray';
}

function actionLabel(action: string) {
  return action.replace(/[._]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

function pretty(raw?: string | null): string | null {
  if (!raw) return null;
  try { return JSON.stringify(JSON.parse(raw), null, 2); } catch { return raw; }
}

function parseObject(raw?: string | null): Record<string, any> | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function changedFields(before?: string | null, after?: string | null): string[] {
  const a = parseObject(before);
  const b = parseObject(after);
  if (!a || !b) return [];
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return Array.from(keys).filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]));
}

function browserLabel(ua?: string | null) {
  if (!ua) return '—';
  if (/Edg\//i.test(ua)) return 'Microsoft Edge';
  if (/OPR\//i.test(ua)) return 'Opera';
  if (/Chrome\//i.test(ua)) return 'Chrome';
  if (/Firefox\//i.test(ua)) return 'Firefox';
  if (/Safari\//i.test(ua)) return 'Safari';
  if (/curl/i.test(ua)) return 'cURL';
  if (/PostmanRuntime/i.test(ua)) return 'Postman';
  return ua.length > 42 ? ua.slice(0, 42) + '…' : ua;
}

function toCsv(headers: string[], rows: Array<Array<string | number | null | undefined>>) {
  const escape = (v: string | number | null | undefined) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return '\ufeff' + [headers, ...rows].map((r) => r.map(escape).join(',')).join('\r\n');
}

function downloadCsv(filename: string, content: string) {
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}

export default function Audit() {
  const { success, error, info } = useToast();
  const [tab, setTab] = useState('activity');

  const [rows, setRows] = useState<AuditRow[]>([]);
  const [total, setTotal] = useState(0);
  const [pages, setPages] = useState(1);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(30);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounced(search, 300);
  const [entityType, setEntityType] = useState('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [detail, setDetail] = useState<AuditRow | null>(null);

  const [logins, setLogins] = useState<LoginRow[]>([]);
  const [loginLoading, setLoginLoading] = useState(false);
  const [loginsLoaded, setLoginsLoaded] = useState(false);
  const [loginSearch, setLoginSearch] = useState('');
  const [loginStatus, setLoginStatus] = useState('all');
  const [loginDetail, setLoginDetail] = useState<LoginRow | null>(null);

  const load = useCallback(async (targetPage = page) => {
    setLoading(true);
    try {
      const res = await api.get<Paginated<AuditRow>>('/users/audit-logs', {
        q: debouncedSearch || undefined,
        entity_type: entityType,
        from: from || undefined,
        to: to || undefined,
        page: targetPage,
        limit,
      });
      setRows(res.rows);
      setTotal(res.total);
      setPages(res.pages || 1);
    } catch (e) {
      error('Could not load audit trail', getErrorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, entityType, from, to, page, limit, error]);

  const loadLogins = useCallback(async () => {
    setLoginLoading(true);
    try {
      const res = await api.get<{ rows: LoginRow[] }>('/users/login-activity');
      setLogins(res.rows);
    } catch (e) {
      error('Could not load sign-in history', getErrorMessage(e));
    } finally {
      setLoginLoading(false);
      setLoginsLoaded(true);
    }
  }, [error]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { setPage(1); }, [debouncedSearch, entityType, from, to, limit]);
  useEffect(() => { if (tab === 'logins' && !loginsLoaded) void loadLogins(); }, [tab, loginsLoaded, loadLogins]);

  const today = todayISO();
  const todayEvents = rows.filter((r) => r.created_at.slice(0, 10) === today).length;
  const actors = new Set(rows.map((r) => r.user_name || 'system')).size;
  const entityCount = new Set(rows.map((r) => r.entity_type)).size;
  const latest = rows[0]?.created_at;

  const filteredLogins = useMemo(() => logins.filter((l) => {
    if (loginStatus === 'success' && !l.success) return false;
    if (loginStatus === 'failed' && l.success) return false;
    if (!loginSearch.trim()) return true;
    const q = loginSearch.trim().toLowerCase();
    return (l.name || '').toLowerCase().includes(q) || (l.email || '').toLowerCase().includes(q) || (l.ip || '').toLowerCase().includes(q);
  }), [logins, loginSearch, loginStatus]);

  const loginStats = useMemo(() => ({
    total: logins.length,
    success: logins.filter((l) => l.success).length,
    failed: logins.filter((l) => !l.success).length,
    users: new Set(logins.map((l) => l.email || l.user_id)).size,
  }), [logins]);

  const hasFilters = !!(search || entityType !== 'all' || from || to);
  const clearFilters = () => { setSearch(''); setEntityType('all'); setFrom(''); setTo(''); };

  const copy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      success(`${label} copied`, 'You can paste it into a ticket or email.');
    } catch {
      error('Could not copy to clipboard');
    }
  };

  const exportAudit = () => {
    if (!rows.length) { info('Nothing to export', 'No audit events in the current view.'); return; }
    const csv = toCsv(
      ['Time', 'User', 'Action', 'Entity type', 'Entity ID', 'Summary'],
      rows.map((r) => [r.created_at, r.user_name || 'system', r.action, r.entity_type, r.entity_id || '', r.summary || '']),
    );
    downloadCsv(`audit-log-${today}.csv`, csv);
    success('Audit export ready', `${rows.length} event(s) exported to CSV.`);
  };

  const exportLogins = () => {
    if (!filteredLogins.length) { info('Nothing to export', 'No sign-in records in the current view.'); return; }
    const csv = toCsv(
      ['Time', 'User', 'Email', 'Result', 'IP', 'Browser'],
      filteredLogins.map((l) => [l.created_at, l.name || '', l.email || '', l.success ? 'Success' : 'Failed', l.ip || '', l.user_agent || '']),
    );
    downloadCsv(`sign-in-history-${today}.csv`, csv);
    success('Sign-in history ready', `${filteredLogins.length} record(s) exported to CSV.`);
  };

  const before = pretty(detail?.before_json);
  const after = pretty(detail?.after_json);
  const changed = changedFields(detail?.before_json, detail?.after_json);

  return (
    <div>
      <PageHeader
        title="Audit trail"
        subtitle="Every consequential action is recorded with the actor, timestamp and before / after snapshots."
        badge={<Badge tone="blue" dot>Append-only</Badge>}
        actions={<>
          <Button size="sm" variant="secondary" loading={tab === 'activity' ? loading : loginLoading}
            onClick={() => { void load(); if (tab === 'logins') void loadLogins(); }}>
            <RefreshCw size={14} /> Refresh
          </Button>
          <Button size="sm" variant="secondary" onClick={tab === 'activity' ? exportAudit : exportLogins}>
            <Download size={14} /> Export CSV
          </Button>
        </>}
      />

      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          { key: 'activity', label: 'Activity log', icon: <History size={14} />, count: total },
          { key: 'logins', label: 'Sign-in history', icon: <KeyRound size={14} />, count: logins.length || undefined },
        ]}
        className="mb-3"
      />

      {tab === 'activity' ? (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard label="Recorded events" value={new Intl.NumberFormat('en-IN').format(total)} sub="Matching filters" icon={<FileClock size={18} />} />
            <StatCard label="Today" value={todayEvents} sub="Events in this view" icon={<CalendarClock size={18} />} tone="green" />
            <StatCard label="Unique actors" value={actors} sub={`${entityCount} entity types in view`} icon={<Users size={18} />} tone="violet" />
            <StatCard label="Latest event" value={latest ? formatDateTime(latest).split(',')[0] : '—'} sub={latest ? formatDateTime(latest).split(', ')[1] : 'No events yet'} icon={<Activity size={18} />} tone="amber" />
          </div>

          <SectionCard
            className="mt-4"
            bodyClassName="p-0"
            title="Audit events"
            subtitle="Newest first. Click any row to inspect the recorded snapshots."
            actions={<div className="flex flex-wrap items-center gap-2">
              <SearchInput value={search} onChange={setSearch} placeholder="Search action, entity, user…" className="w-56" />
              <Select value={entityType} onChange={(e) => setEntityType(e.target.value)} className="h-9 w-auto py-1.5 text-[13px]">
                <option value="all">All entities</option>
                {ENTITY_TYPES.map((t) => <option key={t} value={t}>{ENTITY_LABELS[t] || t}</option>)}
              </Select>
            </div>}
          >
            <div className="flex flex-wrap items-center gap-2 border-b border-ink-100 bg-ink-50/40 px-4 py-2.5">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-ink-400">Date range</span>
              <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-8 w-[145px] py-1 text-xs" title="From date" />
              <span className="text-xs text-ink-400">to</span>
              <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="h-8 w-[145px] py-1 text-xs" title="To date" />
              {hasFilters && (
                <button onClick={clearFilters} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-ink-500 hover:bg-ink-100 hover:text-ink-800">
                  <FilterX size={13} /> Clear filters
                </button>
              )}
            </div>
            <DataTable
              rows={rows}
              loading={loading}
              rowKey={(r) => r.id}
              onRowClick={setDetail}
              dense
              empty={<EmptyState title="No audit events found" message={hasFilters ? 'Try widening the date range or clearing filters.' : 'Actions such as creating invoices, editing products and recording payments will appear here.'} />}
              columns={[
                { key: 'created_at', header: 'When', render: (r) => <span className="whitespace-nowrap text-[12px] text-ink-600">{formatDateTime(r.created_at)}</span> },
                { key: 'user_name', header: 'Actor', render: (r) => (
                  <div className="flex items-center gap-2">
                    <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-ink-100 text-[9px] font-bold text-ink-600">
                      {(r.user_name || 'S').slice(0, 1).toUpperCase()}
                    </span>
                    <span className="text-[12px] font-medium text-ink-800">{r.user_name || 'system'}</span>
                  </div>
                ) },
                { key: 'action', header: 'Action', render: (r) => <Badge tone={actionTone(r.action)}>{actionLabel(r.action)}</Badge> },
                { key: 'entity_type', header: 'Entity', hideOnMobile: true, render: (r) => (
                  <div>
                    <span className="text-[12px] text-ink-700">{ENTITY_LABELS[r.entity_type] || r.entity_type}</span>
                    {r.entity_id && <span className="ml-1 font-mono text-[10px] text-ink-400">#{r.entity_id}</span>}
                  </div>
                ) },
                { key: 'summary', header: 'Summary', render: (r) => <span className="block max-w-[420px] truncate text-[12px] text-ink-500" title={r.summary || ''}>{r.summary || '—'}</span> },
                { key: 'snapshot', header: '', align: 'right', render: (r) => (
                  <div className="flex justify-end">
                    {r.before_json || r.after_json
                      ? <span className="rounded-full bg-brand-50 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide text-brand-600">Details</span>
                      : <span className="text-[10px] text-ink-300">—</span>}
                  </div>
                ) },
              ]}
            />
            {total > 0 && <Pagination page={page} pages={pages} total={total} limit={limit} onPage={setPage} onLimit={setLimit} label="audit events" />}
          </SectionCard>
        </>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard label="Sign-in records" value={loginStats.total} sub="Latest 100 attempts" icon={<KeyRound size={18} />} />
            <StatCard label="Successful" value={loginStats.success} sub="Authenticated sessions" icon={<ShieldCheck size={18} />} tone="green" />
            <StatCard label="Failed attempts" value={loginStats.failed} sub="Check for suspicious activity" icon={<History size={18} />} tone={loginStats.failed ? 'rose' : 'ink'} />
            <StatCard label="Unique accounts" value={loginStats.users} sub="In this view" icon={<UserRound size={18} />} tone="violet" />
          </div>

          <SectionCard
            className="mt-4"
            bodyClassName="p-0"
            title="Sign-in history"
            subtitle="Successful and failed authentication attempts, newest first."
            actions={<div className="flex flex-wrap items-center gap-2">
              <SearchInput value={loginSearch} onChange={setLoginSearch} placeholder="Search name, email or IP…" className="w-56" />
              <Select value={loginStatus} onChange={(e) => setLoginStatus(e.target.value)} className="h-9 w-auto py-1.5 text-[13px]">
                <option value="all">All attempts</option>
                <option value="success">Successful</option>
                <option value="failed">Failed</option>
              </Select>
            </div>}
          >
            <DataTable
              rows={filteredLogins}
              loading={loginLoading}
              rowKey={(l) => l.id}
              onRowClick={setLoginDetail}
              empty={<EmptyState title="No sign-in records" message={loginSearch || loginStatus !== 'all' ? 'No attempts match these filters.' : 'Sign-in attempts will appear here after the next login.'} />}
              columns={[
                { key: 'created_at', header: 'When', render: (l) => <span className="whitespace-nowrap text-[12px] text-ink-600">{formatDateTime(l.created_at)}</span> },
                { key: 'user', header: 'User', render: (l) => (
                  <div>
                    <p className="text-[12px] font-semibold text-ink-800">{l.name || 'Unknown user'}</p>
                    <p className="text-[10px] text-ink-400">{l.email || '—'}</p>
                  </div>
                ) },
                { key: 'success', header: 'Result', align: 'center', render: (l) => <Badge tone={l.success ? 'green' : 'red'} dot>{l.success ? 'Success' : 'Failed'}</Badge> },
                { key: 'ip', header: 'IP address', hideOnMobile: true, render: (l) => <span className="font-mono text-[11px] text-ink-500">{l.ip || '—'}</span> },
                { key: 'user_agent', header: 'Browser', hideOnMobile: true, render: (l) => <span className="text-[11px] text-ink-500" title={l.user_agent || ''}>{browserLabel(l.user_agent)}</span> },
              ]}
            />
            <div className="border-t border-ink-100 px-4 py-2.5 text-[11px] text-ink-400">
              Showing <span className="font-semibold text-ink-600">{filteredLogins.length}</span> of {logins.length} record(s) · latest 100 retained.
            </div>
          </SectionCard>
        </>
      )}

      <Modal
        open={!!detail}
        onClose={() => setDetail(null)}
        title="Audit event"
        subtitle={detail ? `${actionLabel(detail.action)} · ${formatDateTime(detail.created_at)}` : undefined}
        size="lg"
        footer={<>
          <Button variant="secondary" onClick={() => setDetail(null)}>Close</Button>
          {detail && (
            <Button variant="primary" onClick={() => void copy(JSON.stringify(detail, null, 2), 'Event JSON')}>
              <Copy size={14} /> Copy JSON
            </Button>
          )}
        </>}
      >
        {detail && (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-ink-100 bg-ink-50/50 px-3 py-2.5">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-ink-400">Actor</p>
                <p className="mt-0.5 flex items-center gap-1.5 text-sm font-semibold text-ink-900"><UserRound size={14} /> {detail.user_name || 'system'}</p>
              </div>
              <div className="rounded-xl border border-ink-100 bg-ink-50/50 px-3 py-2.5">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-ink-400">Action</p>
                <p className="mt-0.5"><Badge tone={actionTone(detail.action)}>{actionLabel(detail.action)}</Badge> <span className="ml-1 font-mono text-[10px] text-ink-400">{detail.action}</span></p>
              </div>
              <div className="rounded-xl border border-ink-100 bg-ink-50/50 px-3 py-2.5">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-ink-400">Entity</p>
                <p className="mt-0.5 text-sm font-semibold text-ink-900">{ENTITY_LABELS[detail.entity_type] || detail.entity_type}{detail.entity_id ? <span className="ml-1 font-mono text-xs text-ink-400">#{detail.entity_id}</span> : null}</p>
              </div>
              <div className="rounded-xl border border-ink-100 bg-ink-50/50 px-3 py-2.5">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-ink-400">Recorded</p>
                <p className="mt-0.5 text-sm font-semibold text-ink-900">{formatDateTime(detail.created_at)}</p>
              </div>
            </div>

            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wide text-ink-400">Summary</p>
              <p className="mt-1 whitespace-pre-line rounded-lg bg-brand-50/50 px-3 py-2 text-[13px] leading-relaxed text-ink-700">{detail.summary || 'No summary recorded.'}</p>
            </div>

            {changed.length > 0 && (
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wide text-ink-400">Changed fields</p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {changed.map((k) => <span key={k} className="rounded-md border border-amber-200 bg-amber-50 px-1.5 py-0.5 font-mono text-[10px] text-amber-800">{k}</span>)}
                </div>
              </div>
            )}

            <div className="grid gap-3 lg:grid-cols-2">
              <div className="overflow-hidden rounded-xl border border-ink-100">
                <div className="flex items-center justify-between border-b border-ink-100 bg-ink-50/60 px-3 py-2">
                  <p className="text-[11px] font-semibold text-ink-600">Before</p>
                  {before && <button onClick={() => void copy(before, 'Before snapshot')} className="rounded-md p-1 text-ink-400 hover:bg-ink-100" title="Copy before snapshot"><Copy size={13} /></button>}
                </div>
                <pre className="max-h-[300px] overflow-auto p-3 text-[11px] leading-relaxed text-ink-700">{before || 'No before snapshot for this event.'}</pre>
              </div>
              <div className="overflow-hidden rounded-xl border border-ink-100">
                <div className="flex items-center justify-between border-b border-ink-100 bg-emerald-50/60 px-3 py-2">
                  <p className="text-[11px] font-semibold text-emerald-800">After</p>
                  {after && <button onClick={() => void copy(after, 'After snapshot')} className="rounded-md p-1 text-ink-400 hover:bg-white/70" title="Copy after snapshot"><Copy size={13} /></button>}
                </div>
                <pre className="max-h-[300px] overflow-auto p-3 text-[11px] leading-relaxed text-ink-700">{after || 'No after snapshot for this event.'}</pre>
              </div>
            </div>

            <p className="text-[10px] leading-relaxed text-ink-400">
              Audit entries are written by the server and cannot be edited or deleted from the application. Restoring a backup rewinds the trail to that point in time.
            </p>
          </div>
        )}
      </Modal>

      <Modal
        open={!!loginDetail}
        onClose={() => setLoginDetail(null)}
        title="Sign-in attempt"
        subtitle={loginDetail ? formatDateTime(loginDetail.created_at) : undefined}
        size="sm"
        footer={<>
          <Button variant="secondary" onClick={() => setLoginDetail(null)}>Close</Button>
          {loginDetail && <Button variant="primary" onClick={() => void copy(JSON.stringify(loginDetail, null, 2), 'Sign-in JSON')}><Copy size={14} /> Copy</Button>}
        </>}
      >
        {loginDetail && (
          <div className="space-y-3">
            <div className="flex items-center justify-between rounded-xl border border-ink-100 px-3 py-2.5">
              <div>
                <p className="text-sm font-semibold text-ink-900">{loginDetail.name || 'Unknown user'}</p>
                <p className="text-[11px] text-ink-400">{loginDetail.email || '—'}</p>
              </div>
              <Badge tone={loginDetail.success ? 'green' : 'red'} dot>{loginDetail.success ? 'Success' : 'Failed'}</Badge>
            </div>
            <Field label="IP address"><Input readOnly value={loginDetail.ip || '—'} className="font-mono" /></Field>
            <Field label="User agent"><Input readOnly value={loginDetail.user_agent || '—'} /></Field>
            <p className="rounded-lg bg-ink-50 px-3 py-2 text-[11px] text-ink-500">
              {loginDetail.success
                ? 'A successful sign-in issued an httpOnly session cookie. Sessions expire automatically.'
                : 'A failed attempt did not create a session. Repeated failures may indicate credential guessing.'}
            </p>
          </div>
        )}
      </Modal>
    </div>
  );
}
