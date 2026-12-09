import { useEffect, useState } from 'react';
import { History, Save, ShieldCheck, SlidersHorizontal, Trash2 } from 'lucide-react';
import { AdminTitle } from '../../../components/AdminLayout';
import { useAdmin } from '../../../components/ProtectedRoute';
import { Alert, Modal, Spinner, StatusAlert } from '../../../components/Ui';
import { roleLabel } from '../../../config';
import {
  adminNidAccessLogs, adminNidList, adminNidPermissions, adminNidPurge, adminNidSetPermission, adminNidSettings, adminNidUpdateSettings,
} from '../../../services/hotelNidService';
import { formatBST, fromBSTInput, toBSTInput } from '../../../utils/time';

const SORTS = [['region,designation,code', 'Region → Designation → Code'], ['designation,region,code', 'Designation → Region → Code'], ['code', 'Employee Code'], ['name', 'Name'], ['region,name', 'Region → Name']];
const ACTION_LABEL = {
  employee_verified: 'Employee verified code + PIN', nid_uploaded: 'NID uploaded', nid_replaced: 'NID replaced', nid_side_removed: 'Draft side removed',
  nid_submitted: 'NID submitted', nid_viewed: 'Documents viewed', nid_export_access: 'Export links issued', nid_verified: 'Verified',
  nid_resubmission_requested: 'Resubmission requested', nid_remarks_updated: 'Remarks updated', nid_settings_updated: 'Settings changed',
  nid_permission_changed: 'Permission changed', nid_export_started: 'Export started', nid_export_finished: 'Export finished',
  nid_downloaded_pdf: 'Individual PDF downloaded', nid_downloaded_jpg: 'Individual JPG downloaded', nid_pdf_previewed: 'PDF previewed',
  nid_report_downloaded: 'Excel report downloaded', nid_export_redownloaded: 'Temporary export downloaded', nid_data_deleted: 'NID data deleted',
};

export default function HotelSettings() {
  const { hotel } = useAdmin();
  const [s, setS] = useState(null);
  const [form, setForm] = useState(null);
  const [msg, setMsg] = useState(null);
  const [perms, setPerms] = useState(null);
  const [logs, setLogs] = useState(null);
  const [purge, setPurge] = useState(null);     // { scope: 'all' | 'employee' }
  const [purgeCode, setPurgeCode] = useState('');
  const [confirmText, setConfirmText] = useState('');
  const [busy, setBusy] = useState(false);

  const load = async () => {
    try {
      const x = await adminNidSettings();
      setS(x);
      setForm({ ...x, submission_open_at: toBSTInput(x.submission_open_at), submission_deadline: toBSTInput(x.submission_deadline) });
      if (hotel.super) setPerms(await adminNidPermissions());
      setLogs(await adminNidAccessLogs(300));
    } catch (e) { setMsg({ tone: 'error', code: e.code }); }
  };
  useEffect(() => { load(); }, []);   // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    setBusy(true); setMsg(null);
    try {
      const patch = {
        module_enabled: form.module_enabled, allow_replacement: form.allow_replacement, admin_verification: form.admin_verification,
        submission_open_at: form.submission_open_at ? fromBSTInput(form.submission_open_at) : '',
        submission_deadline: form.submission_deadline ? fromBSTInput(form.submission_deadline) : '',
        max_file_size_mb: Number(form.max_file_size_mb), pdf_index_page: form.pdf_index_page, export_sort: form.export_sort,
        jpg_quality: Number(form.jpg_quality), export_expiry_hours: Number(form.export_expiry_hours), retention_days: Number(form.retention_days),
      };
      await adminNidUpdateSettings(patch);
      setMsg({ tone: 'success', text: 'Hotel NID settings saved.' });
      await load();
    } catch (e) { setMsg({ tone: 'error', text: 'Settings could not be saved. Check the values (max file size 1–20 MB, JPG quality 60–100).' }); } finally { setBusy(false); }
  };
  const setPerm = async (p, key, val) => {
    const next = { view: p.can_view, manage: p.can_manage, export: p.can_bulk_export, [key]: val };
    if (key !== 'view' && val) next.view = true;
    if (key === 'view' && !val) { next.manage = false; next.export = false; }
    setPerms((list) => (list || []).map((x) => (x.user_id === p.user_id ? { ...x, can_view: next.view, can_manage: next.manage, can_bulk_export: next.export } : x)));
    const r = await adminNidSetPermission(p.user_id, next.view, next.manage, next.export);
    if (r.status !== 'ok') setMsg({ tone: 'error', text: r.status });
    setPerms(await adminNidPermissions());
  };
  const doPurge = async () => {
    setBusy(true); setMsg(null);
    try {
      let employeeId = null;
      if (purge.scope === 'employee') {
        const list = await adminNidList();
        const e = list.find((x) => x.employee_code === purgeCode.trim());
        if (!e) { setMsg({ tone: 'error', text: 'Employee code not found.' }); setBusy(false); return; }
        employeeId = e.employee_id;
      }
      const r = await adminNidPurge(employeeId, confirmText);
      if (r.status !== 'ok') setMsg({ tone: 'error', code: r.status });
      else setMsg({ tone: 'success', text: `Deleted NID data: ${r.submissions_deleted} submission(s), ${r.files_deleted} file(s). Employee master, T-shirt and photo data were not touched.` });
      setPurge(null); setConfirmText(''); setPurgeCode('');
      load();
    } finally { setBusy(false); }
  };

  if (!s || !form) return msg ? <StatusAlert code={msg.code || 'unknown'} /> : <Spinner label="Loading settings…" />;
  const f = (k) => (e) => setForm((x) => ({ ...x, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const ro = !hotel.manage;
  const retentionDue = new Date(Date.UTC(2026, 11, 15, 18) + (Number(s.retention_days) || 0) * 86400000);
  return (
    <div className="space-y-6">
      <AdminTitle title="Hotel NID Settings" Icon={SlidersHorizontal}>Hotel Room Booking — NID submission window, validation, verification, export and retention.</AdminTitle>
      {msg && <Alert tone={msg.tone} title={msg.text || undefined}>{msg.code && <StatusAlert code={msg.code} />}</Alert>}
      {ro && <Alert tone="info" title="Read-only">Changing settings needs the Hotel NID “Manage” permission.</Alert>}

      <section className="card p-5 space-y-4" data-testid="hotel-settings-form">
        <h2 className="font-display text-lg font-semibold">Submission</h2>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!form.module_enabled} onChange={f('module_enabled')} disabled={ro} /> NID submission enabled</label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!form.allow_replacement} onChange={f('allow_replacement')} disabled={ro} /> Allow employees to replace after submitting</label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!form.admin_verification} onChange={f('admin_verification')} disabled={ro} data-testid="set-verification" /> Admin verification required (only Verified = ready)</label>
          <label className="text-sm"><span className="label">Submission opens (BST)</span><input type="datetime-local" className="input" value={form.submission_open_at || ''} onChange={f('submission_open_at')} disabled={ro} /></label>
          <label className="text-sm"><span className="label">Submission deadline (BST)</span><input type="datetime-local" className="input" value={form.submission_deadline || ''} onChange={f('submission_deadline')} disabled={ro} /></label>
          <label className="text-sm"><span className="label">Maximum file size (MB, 1–20)</span><input type="number" min="1" max="20" className="input" value={form.max_file_size_mb} onChange={f('max_file_size_mb')} disabled={ro} data-testid="set-maxmb" /></label>
        </div>
        <h2 className="font-display text-lg font-semibold pt-2">Export</h2>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          <div className="text-sm"><span className="label">PDF orientation</span><p className="input bg-sky/40">A4 landscape (297 × 210 mm)</p></div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!form.pdf_index_page} onChange={f('pdf_index_page')} disabled={ro} /> Add an index page to the combined PDF</label>
          <label className="text-sm"><span className="label">Default sort order</span><select className="input" value={form.export_sort} onChange={f('export_sort')} disabled={ro}>{SORTS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></label>
          <label className="text-sm"><span className="label">Combined JPG quality (60–100)</span><input type="number" min="60" max="100" className="input" value={form.jpg_quality} onChange={f('jpg_quality')} disabled={ro} /></label>
          <label className="text-sm"><span className="label">Temporary export expiry (hours)</span><input type="number" min="1" max="168" className="input" value={form.export_expiry_hours} onChange={f('export_expiry_hours')} disabled={ro} /></label>
          <label className="text-sm"><span className="label">Retention period (days after the event)</span><input type="number" min="1" max="365" className="input" value={form.retention_days} onChange={f('retention_days')} disabled={ro} /></label>
        </div>
        {!ro && <button type="button" className="btn btn-primary" onClick={save} disabled={busy} data-testid="set-save"><Save className="h-4 w-4" /> Save settings</button>}
        <p className="text-xs text-ink/60">Last updated {formatBST(s.updated_at)}.</p>
      </section>

      {hotel.super && perms && (
        <section className="card p-5 space-y-3" data-testid="hotel-permissions">
          <h2 className="flex items-center gap-2 font-display text-lg font-semibold"><ShieldCheck className="h-5 w-5 text-sea" /> Hotel NID access (bulk export permissions)</h2>
          <p className="text-sm text-ink/70">Super Admins always have full access. Nobody else can see NID documents unless granted here — the admin role alone (Campaign Admin, Raffle Operator, Gift Coordinator, Viewer) gives no NID access.</p>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead className="text-left text-xs uppercase tracking-wide text-ocean"><tr><th className="px-2 py-2">Admin</th><th className="px-2 py-2">Role</th><th className="px-2 py-2">View</th><th className="px-2 py-2">Manage (verify, upload, settings)</th><th className="px-2 py-2">Bulk export</th></tr></thead>
              <tbody>
                {perms.map((p) => (
                  <tr key={p.user_id} className="border-t border-ocean/10" data-testid={`perm-${p.email}`}>
                    <td className="px-2 py-2"><p className="font-medium">{p.full_name || p.email}</p><p className="text-xs text-ink/60">{p.email}{p.is_active ? '' : ' · inactive'}</p></td>
                    <td className="px-2 py-2">{roleLabel(p.role)}</td>
                    {[['view', 'can_view'], ['manage', 'can_manage'], ['export', 'can_bulk_export']].map(([k, col]) => (
                      <td key={k} className="px-2 py-2"><input type="checkbox" aria-label={`${k} for ${p.email}`} checked={!!p[col]} disabled={p.role === 'super_admin'} onChange={(e) => setPerm(p, k, e.target.checked)} data-testid={`perm-${k}-${p.email}`} /></td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section className="card p-5 space-y-3">
        <h2 className="flex items-center gap-2 font-display text-lg font-semibold"><Trash2 className="h-5 w-5 text-red-600" /> Retention &amp; deletion</h2>
        <p className="text-sm text-ink/70">NID documents are kept for {s.retention_days} day(s) after the event, until <strong>{formatBST(retentionDue, { withTime: false })}</strong>. After that a Super Admin should delete them here. Deletion removes ONLY NID files and NID records — the employee master, T-shirt sizes, photos, accounts and raffle data are never touched.</p>
        {hotel.super ? (
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-secondary" onClick={() => setPurge({ scope: 'employee' })}>Delete one employee&apos;s NID data</button>
            <button type="button" className="btn btn-danger bg-red-600 text-white hover:bg-red-700" onClick={() => setPurge({ scope: 'all' })} data-testid="purge-all">Delete ALL NID data</button>
          </div>
        ) : <p className="text-xs text-ink/60">Only a Super Admin can delete NID data.</p>}
      </section>

      <section className="card p-5 space-y-3">
        <h2 className="flex items-center gap-2 font-display text-lg font-semibold"><History className="h-5 w-5 text-sea" /> NID access log</h2>
        <div className="max-h-[480px] overflow-auto">
          <table className="w-full min-w-[720px] text-sm" data-testid="nid-access-log">
            <thead className="sticky top-0 bg-white text-left text-xs uppercase tracking-wide text-ocean"><tr><th className="px-2 py-2">Time (BST)</th><th className="px-2 py-2">Who</th><th className="px-2 py-2">Action</th><th className="px-2 py-2">Employee</th><th className="px-2 py-2">Details</th></tr></thead>
            <tbody>
              {(logs || []).map((l, i) => (
                <tr key={i} className="border-t border-ocean/10 align-top">
                  <td className="px-2 py-1.5 whitespace-nowrap">{formatBST(l.created_at)}</td>
                  <td className="px-2 py-1.5">{l.actor_type === 'employee' ? 'Employee' : (l.actor || 'Admin')}</td>
                  <td className="px-2 py-1.5">{ACTION_LABEL[l.action] || l.action}</td>
                  <td className="px-2 py-1.5">{l.employee_code ? `${l.employee_code} ${l.full_name}` : '—'}</td>
                  <td className="px-2 py-1.5 text-xs text-ink/60 break-all">{l.details ? JSON.stringify(l.details).slice(0, 160) : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <Modal open={!!purge} onClose={() => setPurge(null)} title={purge?.scope === 'all' ? 'Delete ALL NID data' : 'Delete one employee’s NID data'} labelledBy="purge-title"
        footer={<>
          <button type="button" className="btn btn-ghost" onClick={() => setPurge(null)}>Cancel</button>
          <button type="button" className="btn bg-red-600 text-white hover:bg-red-700" disabled={busy || confirmText !== 'DELETE NID DATA' || (purge?.scope === 'employee' && !purgeCode.trim())} onClick={doPurge} data-testid="purge-confirm">Delete permanently</button>
        </>}>
        <div className="space-y-3 text-sm">
          <p className="text-ink/80">This permanently deletes NID files and NID records{purge?.scope === 'all' ? ' for every employee' : ''}. It cannot be undone. Nothing else is changed.</p>
          {purge?.scope === 'employee' && <label className="block"><span className="label">Employee code</span><input className="input font-mono" value={purgeCode} onChange={(e) => setPurgeCode(e.target.value)} data-testid="purge-code" /></label>}
          <label className="block"><span className="label">Type DELETE NID DATA to confirm</span><input className="input font-mono" value={confirmText} onChange={(e) => setConfirmText(e.target.value)} data-testid="purge-text" /></label>
        </div>
      </Modal>
    </div>
  );
}
