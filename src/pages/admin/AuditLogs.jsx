import { useMemo, useState } from 'react';
import { History, RefreshCw } from 'lucide-react';
import { AdminTitle } from '../../components/AdminLayout';
import { Spinner, StatusAlert } from '../../components/Ui';
import { fetchAdmins, fetchAuditLogs, fetchMaster } from '../../services/adminService';
import { formatBST } from '../../utils/time';
import { useAdminData } from './useAdminData';

export default function AuditLogs() {
  const [action, setAction] = useState('');
  const { data, error, loading, reload } = useAdminData(async () => {
    const [logs, admins, master] = await Promise.all([fetchAuditLogs({ limit: 1000, action: action || undefined }), fetchAdmins().catch(() => []), fetchMaster().catch(() => [])]);
    return { logs, admins, master };
  }, [action]);
  const adminName = useMemo(() => new Map((data?.admins || []).map((a) => [a.user_id, a.email || a.full_name])), [data]);
  const empCode = useMemo(() => new Map((data?.master || []).map((e) => [e.id, e.employee_code])), [data]);
  const types = ['size_submitted', 'size_updated_by_employee', 'size_corrected', 'size_set_by_admin', 'submission_reset', 'employee_created', 'employee_updated', 'employee_deactivated', 'employee_reactivated', 'excel_import', 'excel_export', 'pins_generated', 'pin_set', 'settings_updated'];

  return (
    <div>
      <AdminTitle title="Audit Logs" Icon={History} actions={<button type="button" className="btn btn-secondary min-h-[40px] py-2" onClick={reload}><RefreshCw className="h-4 w-4" aria-hidden="true" /> Refresh</button>}>
        Every submission and administrative change (latest 1,000). PIN values are never logged.
      </AdminTitle>
      <label className="block max-w-xs mb-4"><span className="label">Action type</span>
        <select className="input" value={action} onChange={(e) => setAction(e.target.value)}><option value="">All actions</option>{types.map((t) => <option key={t} value={t}>{t.replace(/_/g, ' ')}</option>)}</select></label>
      {error && <StatusAlert code={error} />}
      {loading && !data ? <Spinner /> : (
        <div className="table-wrap bg-white">
          <table className="table" data-testid="audit-table">
            <thead><tr><th>Time (BST)</th><th>Action</th><th>By</th><th>Employee</th><th>Details</th></tr></thead>
            <tbody>
              {(data?.logs || []).map((l) => (
                <tr key={l.id}>
                  <td className="whitespace-nowrap">{formatBST(l.created_at)}</td>
                  <td className="whitespace-nowrap font-medium">{l.action_type.replace(/_/g, ' ')}</td>
                  <td>{l.actor_type === 'public' ? 'Employee (public form)' : adminName.get(l.actor_id) || l.actor_type}</td>
                  <td className="font-mono">{empCode.get(l.employee_id) || l.old_value?.employee_code || l.new_value?.employee_code || ''}</td>
                  <td className="text-xs text-ink/70 max-w-[420px]">{summarize(l)}</td>
                </tr>
              ))}
              {!data?.logs?.length && <tr><td colSpan={5} className="py-8 text-center text-ink/60">No audit entries yet.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function summarize(l) {
  const o = l.old_value || {}, n = l.new_value || {};
  const parts = [];
  if (o.size || n.size) parts.push(`size ${o.size || '—'} → ${n.size || '—'}`);
  for (const k of ['full_name', 'designation', 'region_name', 'is_active']) if (k in o && k in n && o[k] !== n[k]) parts.push(`${k.replace('_', ' ')}: ${o[k]} → ${n[k]}`);
  if (l.action_type === 'excel_import') parts.push(`${n.new_employees} new, ${n.updated_employees} updated, ${n.sizes_to_set} sizes`);
  if (l.action_type === 'excel_export') parts.push(`${n.kind} (${n.rows ?? '?'} rows)`);
  if (l.action_type === 'pins_generated') parts.push(`${n.count} PINs`);
  if (l.action_type === 'settings_updated') {
    const changed = Object.keys(n).filter((k) => !['updated_at', 'updated_by'].includes(k) && JSON.stringify(o[k]) !== JSON.stringify(n[k]));
    parts.push(`changed: ${changed.join(', ')}`);
  }
  if (n._reason) parts.push(`reason: ${n._reason}`);
  return parts.join(' · ');
}
