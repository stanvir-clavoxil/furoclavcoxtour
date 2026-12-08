import { useEffect, useState } from 'react';
import { FileUp, Save, Settings, UserPlus } from 'lucide-react';
import { AdminTitle } from '../../components/AdminLayout';
import { useAdmin } from '../../components/ProtectedRoute';
import { Alert, Spinner, StatusAlert } from '../../components/Ui';
import { fetchAdmins, fetchSettings, inviteAdmin, setAdminActive, setAdminRole, updateSettings, uploadAsset } from '../../services/adminService';
import { ADMIN_ROLES, roleLabel } from '../../config';
import { clearSettingsCache } from '../../services/settingsService';
import { fromBSTInput, toBSTInput } from '../../utils/time';
import { useAdminData } from './useAdminData';

export default function CampaignSettings() {
  const { canWrite, isSuper } = useAdmin();
  const { data, error, loading, reload } = useAdminData(() => fetchSettings(), []);
  const [v, setV] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  useEffect(() => { if (data) setV(data); }, [data]);

  if (loading && !v) return <Spinner />;
  if (error) return <StatusAlert code={error} />;
  if (!v) return null;
  const set = (k, val) => setV((x) => ({ ...x, [k]: val }));

  const save = async (e) => {
    e.preventDefault();
    setMsg(null);
    if (new Date(v.event_end_date) <= new Date(v.event_start_date)) { setMsg({ tone: 'error', title: 'Event end must be after the start' }); return; }
    setBusy(true);
    try {
      const patch = (({ campaign_title, campaign_message, tagline, destination, event_start_date, event_end_date, registration_open, registration_open_date, registration_deadline, allow_size_update, verification_mode, analytics_enabled, homepage_announcement, size_chart_url, photo_upload_enabled, allow_photo_update }) =>
        ({ campaign_title, campaign_message, tagline, destination, event_start_date, event_end_date, registration_open, registration_open_date, registration_deadline, allow_size_update, verification_mode, analytics_enabled, homepage_announcement: homepage_announcement?.trim() || null, size_chart_url, photo_upload_enabled, allow_photo_update }))(v);
      await updateSettings(v.id, patch);
      clearSettingsCache();
      setMsg({ tone: 'success', title: 'Settings saved' });
      reload();
    } catch (e2) { setMsg({ code: e2.code || 'database' }); } finally { setBusy(false); }
  };
  const uploadChart = async (file) => {
    if (!file) return;
    if (!/^(image\/(png|jpeg|webp)|application\/pdf)$/.test(file.type) || file.size > 10 * 1024 * 1024) { setMsg({ tone: 'error', title: 'Size chart must be PNG, JPG, WEBP or PDF up to 10 MB' }); return; }
    setBusy(true);
    try { const url = await uploadAsset(file, 'size-chart'); set('size_chart_url', url); setMsg({ tone: 'info', title: 'Size chart uploaded — click Save settings to publish it' }); }
    catch (e) { setMsg({ code: e.code || 'database' }); } finally { setBusy(false); }
  };

  return (
    <div>
      <AdminTitle title="Campaign Settings" Icon={Settings}>Changes apply to the public website immediately after saving. All times are Bangladesh Standard Time.</AdminTitle>
      <form onSubmit={save} className="space-y-6 max-w-3xl">
        <fieldset disabled={!canWrite || busy} className="card p-5 grid gap-4 sm:grid-cols-2">
          <legend className="sr-only">Campaign</legend>
          <h2 className="sm:col-span-2 font-display font-semibold">Campaign</h2>
          <L label="Campaign title"><input className="input" value={v.campaign_title} onChange={(e) => set('campaign_title', e.target.value)} /></L>
          <L label="Campaign message"><input className="input" value={v.campaign_message} onChange={(e) => set('campaign_message', e.target.value)} /></L>
          <L label="Tagline"><input className="input" value={v.tagline} onChange={(e) => set('tagline', e.target.value)} /></L>
          <L label="Destination"><input className="input" value={v.destination} onChange={(e) => set('destination', e.target.value)} /></L>
          <L label="Event start (BST)"><input type="datetime-local" className="input" value={toBSTInput(v.event_start_date)} onChange={(e) => set('event_start_date', fromBSTInput(e.target.value))} /></L>
          <L label="Event end (BST)"><input type="datetime-local" className="input" value={toBSTInput(v.event_end_date)} onChange={(e) => set('event_end_date', fromBSTInput(e.target.value))} /></L>
          <L label="Homepage announcement (optional)" wide><textarea className="input min-h-[90px]" maxLength={400} value={v.homepage_announcement || ''} onChange={(e) => set('homepage_announcement', e.target.value)} /></L>
        </fieldset>

        <fieldset disabled={!canWrite || busy} className="card p-5 grid gap-4 sm:grid-cols-2">
          <legend className="sr-only">Registration</legend>
          <h2 className="sm:col-span-2 font-display font-semibold">T-shirt registration</h2>
          <Toggle label="T-shirt registration enabled" checked={v.registration_open} onChange={(c) => set('registration_open', c)} testId="toggle-registration" />
          <Toggle label="Allow employees to update their size" checked={v.allow_size_update} onChange={(c) => set('allow_size_update', c)}
                  hint="Only works with PIN verification on. Otherwise employees must ask an admin." />
          <L label="Registration opens (BST, optional)"><input type="datetime-local" className="input" value={toBSTInput(v.registration_open_date)} onChange={(e) => set('registration_open_date', fromBSTInput(e.target.value))} /></L>
          <L label="Registration deadline (BST, optional)"><input type="datetime-local" className="input" value={toBSTInput(v.registration_deadline)} onChange={(e) => set('registration_deadline', fromBSTInput(e.target.value))} /></L>
          <L label="Employee verification" wide>
            <select className="input" value={v.verification_mode} onChange={(e) => set('verification_mode', e.target.value)} data-testid="verification-mode">
              <option value="pin">Code + PIN (recommended for production)</option>
              <option value="none">Code only (less secure — anyone who knows a code can see the name and register)</option>
            </select>
          </L>
          {v.verification_mode === 'none' && <div className="sm:col-span-2"><Alert tone="warning" title="Code-only mode">Employee codes are not secret. Use this only if PINs cannot be distributed.</Alert></div>}
          <Toggle label="Employee photo upload enabled" checked={v.photo_upload_enabled} onChange={(c) => set('photo_upload_enabled', c)} testId="toggle-photo-upload"
                  hint="Optional photo step during registration (requires PIN verification)." />
          <Toggle label="Allow employees to replace their photo" checked={v.allow_photo_update} onChange={(c) => set('allow_photo_update', c)} testId="toggle-photo-update" />
          <Toggle label="Anonymous image-generation statistics" checked={v.analytics_enabled} onChange={(c) => set('analytics_enabled', c)} />
          <div className="sm:col-span-2 space-y-2">
            <p className="label">Manufacturer size chart</p>
            {v.size_chart_url ? <p className="text-sm">Current: <a href={v.size_chart_url} target="_blank" rel="noopener noreferrer" className="text-sea underline">view size chart</a> <button type="button" className="btn btn-ghost min-h-0 py-1" onClick={() => set('size_chart_url', null)}>Remove</button></p>
              : <p className="text-sm text-ink/70">None uploaded. Employees see: “Please confirm your preferred size based on your usual polo T-shirt fitting.”</p>}
            <label className="btn btn-secondary cursor-pointer"><FileUp className="h-4 w-4" aria-hidden="true" /> Upload size chart (PNG/JPG/PDF)
              <input type="file" accept="image/png,image/jpeg,image/webp,application/pdf" className="sr-only" onChange={(e) => uploadChart(e.target.files?.[0])} /></label>
            <p className="text-xs text-ink/60">Upload only the manufacturer-approved measurement chart. Measurements are never invented by this website.</p>
          </div>
        </fieldset>

        {msg && (msg.code ? <StatusAlert code={msg.code} /> : <Alert tone={msg.tone} title={msg.title} testId="settings-msg" />)}
        <button type="submit" className="btn btn-primary" disabled={!canWrite || busy} data-testid="save-settings">{busy ? <Spinner label="Saving…" className="text-white" /> : <><Save className="h-5 w-5" aria-hidden="true" /> Save settings</>}</button>
      </form>

      {isSuper && <Admins />}
    </div>
  );
}

function L({ label, children, wide }) { return <label className={`block ${wide ? 'sm:col-span-2' : ''}`}><span className="label">{label}</span>{children}</label>; }
function Toggle({ label, checked, onChange, hint, testId }) {
  return (
    <label className="flex items-start gap-3 rounded-xl border border-ink/10 p-3">
      <input type="checkbox" className="mt-1 h-5 w-5 accent-[#007EA7]" checked={!!checked} onChange={(e) => onChange(e.target.checked)} data-testid={testId} />
      <span><span className="font-medium">{label}</span>{hint && <span className="block text-xs text-ink/60">{hint}</span>}</span>
    </label>
  );
}

export function Admins() {
  const { data, reload } = useAdminData(() => fetchAdmins(), []);
  const [v, setV] = useState({ email: '', fullName: '', role: 'viewer' });
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const invite = async (e) => {
    e.preventDefault();
    setBusy(true); setMsg(null);
    try { await inviteAdmin(v); setMsg({ tone: 'success', title: `Invitation sent to ${v.email}` }); setV({ email: '', fullName: '', role: 'viewer' }); reload(); }
    catch { setMsg({ tone: 'error', title: 'Invitation failed. Is the admin-users Edge Function deployed?' }); } finally { setBusy(false); }
  };
  return (
    <div className="card mt-8 p-5 max-w-3xl">
      <h2 className="font-display font-semibold">Administrators</h2>
      <div className="table-wrap mt-3"><table className="table"><thead><tr><th>Email</th><th>Name</th><th>Role</th><th>Active</th></tr></thead>
        <tbody>{(data || []).map((a) => <tr key={a.user_id}><td>{a.email}</td><td>{a.full_name}</td><td><RoleCell a={a} onDone={reload} /></td><td><ActiveCell a={a} onDone={reload} /></td></tr>)}</tbody></table></div>
      <form onSubmit={invite} className="mt-4 grid gap-3 sm:grid-cols-4 items-end">
        <L label="Email"><input type="email" required className="input" value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} /></L>
        <L label="Full name"><input className="input" value={v.fullName} onChange={(e) => setV({ ...v, fullName: e.target.value })} /></L>
        <L label="Role"><select className="input" value={v.role} onChange={(e) => setV({ ...v, role: e.target.value })} data-testid="invite-role">{ADMIN_ROLES.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}</select></L>
        <button type="submit" className="btn btn-secondary" disabled={busy}><UserPlus className="h-4 w-4" aria-hidden="true" /> Invite</button>
      </form>
      {msg && <Alert tone={msg.tone} title={msg.title} className="mt-3" />}
    </div>
  );
}

function RoleCell({ a, onDone }) {
  const { profile } = useAdmin();
  const [busy, setBusy] = useState(false);
  if (a.user_id === profile.user_id) return <span>{roleLabel(a.role)} (you)</span>;
  return (
    <select className="input min-h-0 py-1.5" value={a.role} disabled={busy} aria-label={`Role of ${a.email}`}
            onChange={async (e) => { setBusy(true); try { await setAdminRole(a.user_id, e.target.value); } catch { /* shown by reload */ } finally { setBusy(false); onDone(); } }}>
      {ADMIN_ROLES.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
    </select>
  );
}
function ActiveCell({ a, onDone }) {
  const { profile } = useAdmin();
  const [busy, setBusy] = useState(false);
  if (a.user_id === profile.user_id) return <span>Yes</span>;
  return (
    <label className="inline-flex items-center gap-2">
      <input type="checkbox" className="h-5 w-5 accent-[#007EA7]" checked={a.is_active} disabled={busy}
             onChange={async (e) => { setBusy(true); try { await setAdminActive(a.user_id, e.target.checked); } catch { /* reload */ } finally { setBusy(false); onDone(); } }} />
      {a.is_active ? 'Yes' : 'No'}
    </label>
  );
}
