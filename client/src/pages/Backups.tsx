import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive, ArrowDownToLine, CalendarClock, CheckCircle2, Clock3, Database,
  Download, FileJson, HardDrive, History, RefreshCw, RotateCcw, ShieldAlert, Trash2, Upload, UploadCloud,
} from 'lucide-react';
import { api, download, getErrorMessage } from '../lib/api';
import { useToast } from '../context/ToastContext';
import { formatDate, formatDateTime, todayISO } from '../lib/format';
import {
  Badge, Button, Card, ConfirmDialog, DataTable, EmptyState, InfoRow, PageHeader, SearchInput,
  SectionCard, Select, StatCard,
} from '../components/ui';

type BackupKind = 'manual' | 'auto' | 'upload' | 'safety';

interface BackupRow {
  filename: string;
  size: number;
  created_at: string;
  kind: BackupKind;
}

interface BackupSummary {
  total: number;
  manual: number;
  auto: number;
  safety: number;
  upload: number;
  size: number;
  latest: string | null;
}

interface BackupPayload {
  backups: BackupRow[];
  summary: BackupSummary;
  retention: { auto: number; manual: number };
  schedule: { frequency: string; time: string; note: string };
}

const KIND_META: Record<BackupKind, { label: string; tone: 'blue' | 'green' | 'amber' | 'violet' }> = {
  manual: { label: 'Manual', tone: 'blue' },
  auto: { label: 'Automatic', tone: 'green' },
  safety: { label: 'Safety', tone: 'amber' },
  upload: { label: 'Uploaded', tone: 'violet' },
};

function formatBytes(bytes: number) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(2)} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export default function Backups() {
  const { success, error } = useToast();
  const [data, setData] = useState<BackupPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [search, setSearch] = useState('');
  const [kindFilter, setKindFilter] = useState('all');
  const [downloadTarget, setDownloadTarget] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<BackupRow | null>(null);
  const [restoreTarget, setRestoreTarget] = useState<BackupRow | null>(null);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await api.get<BackupPayload>('/backups'));
    } catch (e) {
      error('Could not load backups', getErrorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [error]);

  useEffect(() => { void load(); }, [load]);

  const reloadSoon = (message: string) => {
    success('Database restored', message);
    window.setTimeout(() => window.location.reload(), 1500);
  };

  const createBackup = async () => {
    setCreating(true);
    try {
      const res = await api.post<{ backup: BackupRow }>('/backups');
      success('Backup created', `${res.backup.filename} · ${formatBytes(res.backup.size)}`);
      await load();
    } catch (e) {
      error('Could not create backup', getErrorMessage(e));
    } finally {
      setCreating(false);
    }
  };

  const doDownload = async (backup: BackupRow) => {
    setDownloadTarget(backup.filename);
    try {
      await download(`/backups/${encodeURIComponent(backup.filename)}/download`, backup.filename);
      success('Download started', backup.filename);
    } catch (e) {
      error('Could not download backup', getErrorMessage(e));
    } finally {
      setDownloadTarget(null);
    }
  };

  const doDelete = async () => {
    if (!deleteTarget) return;
    try {
      await api.del(`/backups/${encodeURIComponent(deleteTarget.filename)}`);
      success('Backup deleted', deleteTarget.filename);
      await load();
    } catch (e) {
      error('Could not delete backup', getErrorMessage(e));
    }
  };

  const doRestore = async () => {
    if (!restoreTarget) return;
    try {
      const res = await api.post<{ message: string; restored: string; safety: string }>(`/backups/${encodeURIComponent(restoreTarget.filename)}/restore`);
      reloadSoon(res.message || `${restoreTarget.filename} was restored. A safety copy of the previous database was kept.`);
    } catch (e) {
      error('Could not restore backup', getErrorMessage(e));
    }
  };

  const doUpload = async () => {
    if (!uploadFile) return;
    const fd = new FormData();
    fd.append('file', uploadFile);
    try {
      const res = await api.upload<{ message: string }>('/backups/restore-upload', fd);
      setUploadFile(null);
      reloadSoon(res.message || 'Uploaded backup was validated and restored.');
    } catch (e) {
      error('Could not restore uploaded backup', getErrorMessage(e));
    }
  };

  const pickUpload = (file?: File | null) => {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.db')) {
      error('Invalid file type', 'Only SQLite .db backup files can be restored.');
      if (fileRef.current) fileRef.current.value = '';
      return;
    }
    if (file.size > 512 * 1024 * 1024) {
      error('File too large', 'Backup files must be 512 MB or smaller.');
      if (fileRef.current) fileRef.current.value = '';
      return;
    }
    setUploadFile(file);
  };

  const exportJson = async () => {
    setExporting(true);
    try {
      await download('/backups/export/json', `perfect-enterprises-export-${todayISO()}.json`);
      success('JSON export ready', 'A complete relational export was downloaded.');
    } catch (e) {
      error('Could not export data', getErrorMessage(e));
    } finally {
      setExporting(false);
    }
  };

  const backups = data?.backups || [];
  const filtered = useMemo(() => backups.filter((b) => {
    if (kindFilter !== 'all' && b.kind !== kindFilter) return false;
    if (!search.trim()) return true;
    return b.filename.toLowerCase().includes(search.trim().toLowerCase());
  }), [backups, kindFilter, search]);

  const summary = data?.summary || { total: 0, manual: 0, auto: 0, safety: 0, upload: 0, size: 0, latest: null };
  const retention = data?.retention || { auto: 14, manual: 30 };
  const schedule = data?.schedule || { frequency: 'daily', time: '', note: '' };

  return (
    <div>
      <PageHeader
        title="Backups & data"
        subtitle="Snapshot the full database, restore a previous state, or export your records."
        badge={<Badge tone="green" dot>Local SQLite · WAL</Badge>}
        actions={<>
          <Button size="sm" variant="secondary" loading={loading} onClick={() => void load()}><RefreshCw size={14} /> Refresh</Button>
          <Button size="sm" variant="secondary" loading={exporting} onClick={() => void exportJson()}><FileJson size={14} /> Export JSON</Button>
          <Button size="sm" variant="secondary" onClick={() => fileRef.current?.click()}><Upload size={14} /> Upload &amp; restore</Button>
          <Button size="sm" variant="primary" loading={creating} onClick={() => void createBackup()}><Database size={14} /> Create backup</Button>
          <input ref={fileRef} type="file" accept=".db" className="hidden" onChange={(e) => pickUpload(e.target.files?.[0])} />
        </>}
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Total snapshots" value={summary.total} sub={`Latest ${summary.latest ? formatDate(summary.latest) : '—'}`} icon={<Archive size={18} />} />
        <StatCard label="Manual backups" value={summary.manual} sub={`Auto ${summary.auto} · safety ${summary.safety}`} icon={<History size={18} />} tone="violet" />
        <StatCard label="Storage used" value={formatBytes(summary.size)} sub={`${summary.upload} uploaded backup(s)`} icon={<HardDrive size={18} />} tone="green" />
        <StatCard label="Schedule" value="Daily" sub="On server start · max once a day" icon={<Clock3 size={18} />} tone="amber" />
      </div>

      <div className="mt-4 rounded-2xl border border-amber-200 bg-amber-50/70 px-4 py-3">
        <div className="flex gap-2.5">
          <ShieldAlert size={17} className="mt-0.5 shrink-0 text-amber-600" />
          <div className="text-[12px] leading-relaxed text-amber-900">
            <span className="font-semibold">Restoring replaces the live database.</span> The current data is first copied into an automatic
            <span className="font-semibold"> safety backup</span>, then the selected snapshot becomes live. The app reloads afterwards and you may need to sign in again.
          </div>
        </div>
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-[minmax(0,1fr)_330px]">
        <SectionCard
          bodyClassName="p-0"
          title="Backup files"
          subtitle="Consistent snapshots created with SQLite VACUUM INTO while the app is running."
          actions={<div className="flex flex-wrap items-center gap-2">
            <SearchInput value={search} onChange={setSearch} placeholder="Search filename…" className="w-48" />
            <Select value={kindFilter} onChange={(e) => setKindFilter(e.target.value)} className="h-9 w-auto py-1.5 text-[13px]">
              <option value="all">All types</option>
              <option value="manual">Manual</option>
              <option value="auto">Automatic</option>
              <option value="safety">Safety</option>
              <option value="upload">Uploaded</option>
            </Select>
          </div>}
        >
          <DataTable
            rows={filtered}
            loading={loading}
            rowKey={(b) => b.filename}
            empty={<EmptyState
              title={backups.length ? 'No backups match these filters' : 'No backups yet'}
              message={backups.length ? 'Try a different search or type.' : 'Create your first snapshot before making bulk changes. Automatic backups will also run daily.'}
              action={!backups.length ? <Button size="sm" variant="primary" loading={creating} onClick={() => void createBackup()}><Database size={14} /> Create backup</Button> : undefined}
            />}
            columns={[
              {
                key: 'filename', header: 'Backup file', render: (b) => (
                  <div className="flex items-center gap-2.5">
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-ink-50 text-ink-500"><Archive size={15} /></span>
                    <div className="min-w-0">
                      <p className="max-w-[280px] truncate font-mono text-[11px] font-semibold text-ink-800" title={b.filename}>{b.filename}</p>
                      <p className="text-[10px] text-ink-400">{formatDateTime(b.created_at)}</p>
                    </div>
                  </div>
                ),
              },
              { key: 'kind', header: 'Type', align: 'center', render: (b) => <Badge tone={KIND_META[b.kind].tone}>{KIND_META[b.kind].label}</Badge> },
              { key: 'size', header: 'Size', align: 'right', hideOnMobile: true, render: (b) => <span className="text-[12px] text-ink-600">{formatBytes(b.size)}</span> },
              {
                key: 'actions', header: '', align: 'right', render: (b) => (
                  <div className="flex justify-end gap-0.5">
                    <button
                      onClick={() => void doDownload(b)}
                      disabled={downloadTarget === b.filename}
                      className="rounded-lg p-1.5 text-ink-400 hover:bg-ink-100 hover:text-ink-700 disabled:opacity-50"
                      title="Download backup"
                    >
                      <Download size={15} />
                    </button>
                    <button onClick={() => setRestoreTarget(b)} className="rounded-lg p-1.5 text-amber-500 hover:bg-amber-50 hover:text-amber-700" title="Restore this backup">
                      <RotateCcw size={15} />
                    </button>
                    <button onClick={() => setDeleteTarget(b)} className="rounded-lg p-1.5 text-rose-400 hover:bg-rose-50 hover:text-rose-600" title="Delete backup">
                      <Trash2 size={15} />
                    </button>
                  </div>
                ),
              },
            ]}
          />
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-ink-100 px-4 py-2.5 text-[11px] text-ink-400">
            <span>Showing <span className="font-semibold text-ink-600">{filtered.length}</span> of {backups.length} backup file(s).</span>
            <button onClick={() => void exportJson()} className="inline-flex items-center gap-1 font-semibold text-brand-600 hover:underline">
              <FileJson size={12} /> Download full JSON export
            </button>
          </div>
        </SectionCard>

        <div className="space-y-4">
          <Card className="p-4">
            <div className="flex items-center gap-2">
              <span className="grid h-8 w-8 place-items-center rounded-lg bg-emerald-50 text-emerald-600"><CalendarClock size={16} /></span>
              <h3 className="text-sm font-semibold text-ink-900">Backup schedule</h3>
            </div>
            <div className="mt-3 space-y-0.5">
              <InfoRow label="Frequency" value={schedule.frequency} />
              <InfoRow label="Trigger" value={schedule.time || 'Server start'} />
              <InfoRow label="Retention" value={`${retention.auto} days (auto)`} />
              <InfoRow label="Manual kept" value={`${retention.manual} files`} />
            </div>
            <p className="mt-3 rounded-lg bg-ink-50 px-2.5 py-2 text-[10px] leading-relaxed text-ink-500">
              {schedule.note || 'Automatic backups are created at most once per day and kept for 14 days.'}
            </p>
          </Card>

          <Card className="p-4">
            <div className="flex items-center gap-2">
              <span className="grid h-8 w-8 place-items-center rounded-lg bg-brand-50 text-brand-600"><UploadCloud size={16} /></span>
              <h3 className="text-sm font-semibold text-ink-900">Upload &amp; restore</h3>
            </div>
            <p className="mt-2 text-[11px] leading-relaxed text-ink-500">
              Have a backup from another machine? Upload a <span className="font-mono">.db</span> file. It is validated
              (SQLite header, required tables, integrity check) before anything is replaced.
            </p>
            <Button variant="secondary" size="sm" className="mt-3 w-full" onClick={() => fileRef.current?.click()}>
              <Upload size={14} /> Choose .db file
            </Button>
          </Card>

          <Card className="p-4">
            <div className="flex items-center gap-2">
              <span className="grid h-8 w-8 place-items-center rounded-lg bg-violet-50 text-violet-600"><FileJson size={16} /></span>
              <h3 className="text-sm font-semibold text-ink-900">Data portability</h3>
            </div>
            <p className="mt-2 text-[11px] leading-relaxed text-ink-500">
              Export every business table as human-readable JSON — products, parties, invoices, purchases, payments,
              returns, expenses, stock movements, BOMs, production and audit logs.
            </p>
            <Button variant="secondary" size="sm" className="mt-3 w-full" loading={exporting} onClick={() => void exportJson()}>
              <ArrowDownToLine size={14} /> Export all data
            </Button>
          </Card>

          <div className="rounded-2xl border border-ink-100 bg-white px-4 py-3">
            <div className="flex gap-2 text-[11px] leading-relaxed text-ink-500">
              <CheckCircle2 size={14} className="mt-0.5 shrink-0 text-emerald-500" />
              <span>
                Backups are stored in <span className="font-mono text-[10px] text-ink-600">server/backups</span>. Copy them to
                external storage regularly — local snapshots do not protect against disk failure.
              </span>
            </div>
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={!!restoreTarget}
        onClose={() => setRestoreTarget(null)}
        onConfirm={doRestore}
        title="Restore this backup?"
        confirmLabel="Restore database"
        tone="danger"
        message={<>
          Restore <span className="font-mono text-[11px] font-semibold">{restoreTarget?.filename}</span>?
          All data created after that snapshot will be replaced. A safety backup of the current database is created first,
          and the application will reload when finished.
        </>}
      />

      <ConfirmDialog
        open={!!uploadFile}
        onClose={() => { setUploadFile(null); if (fileRef.current) fileRef.current.value = ''; }}
        onConfirm={doUpload}
        title="Restore uploaded backup?"
        confirmLabel="Validate & restore"
        tone="danger"
        message={<>
          Upload <span className="font-mono text-[11px] font-semibold">{uploadFile?.name}</span> ({formatBytes(uploadFile?.size || 0)})?
          The file will be validated before restoring. The current database is saved as a safety backup first.
        </>}
      />

      <ConfirmDialog
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={doDelete}
        title="Delete backup file?"
        confirmLabel="Delete backup"
        tone="danger"
        message={<>
          Permanently delete <span className="font-mono text-[11px] font-semibold">{deleteTarget?.filename}</span>?
          This removes the file from disk and cannot be undone. The live database is not affected.
        </>}
      />
    </div>
  );
}
