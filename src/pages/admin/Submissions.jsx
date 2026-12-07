import { useMemo, useState } from 'react';
import { Clock3, Download, Eye, KeyRound, Pencil, RefreshCw, RotateCcw, Shirt, UserCog, UserMinus, UserPlus } from 'lucide-react';
import { AdminTitle } from '../../components/AdminLayout';
import { useAdmin } from '../../components/ProtectedRoute';
import SizeSelector from '../../components/SizeSelector';
import { Alert, Modal, Spinner, StatusAlert } from '../../components/Ui';
import { SIZES } from '../../config';
import { fetchAuditLogs, fetchMaster, logExport, resetSubmission, setEmployeePin, setSize, updateEmployee } from '../../services/adminService';
import { exportRows } from '../../services/excelService';
import { formatBST } from '../../utils/time';
import { useAdminData } from './useAdminData';

const PAGE = 50;

export default function Submissions({ mode = 'all' }) {
  const { canWrite } = useAdmin();
  const { data, error, loading, reload } = useAdminData(() => fetchMaster(), []);
  const [f, setF] = useState({ code: '', name: '', designation: '', region: '', size: '', status: mode === 'pending' ? 'Pending' : '', from: '', to: '', active: 'active' });
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState(new Set());
  const [dialog, setDialog] = useState(null);   // {type, emp}
  const [toast, setToast] = useState(null);

  const rows = data || [];
  const regions = useMemo(() => [...new Set(rows.map((r) => r.region_name))].sort(), [rows]);
  const desigs = useMemo(() => [...new Set(rows.map((r) => r.designation))].sort(), [rows]);

  const filtered = useMemo(() => rows.filter((r) => {
    if (f.active === 'active' && !r.is_active) return false;
    if (f.active === 'inactive' && r.is_active) return false;
    if (f.code && !r.employee_code.toLowerCase().includes(f.code.trim().toLowerCase())) return false;
    if (f.name && !r.full_name.toLowerCase().includes(f.name.trim().toLowerCase())) return false;
    if (f.designation && r.designation !== f.designation) return false;
    if (f.region && r.region_name !== f.region) return false;
    if (f.size && r.size !== f.size) return false;
    if (f.status && r.status !== f.status) return false;
    if (f.from && (!r.submitted_at || new Date(r.submitted_at) < new Date(`${f.from}T00:00:00+06:00`))) return false;
    if (f.to && (!r.submitted_at || new Date(r.submitted_at) > new Date(`${f.to}T23:59:59+06:00`))) return false;
    return true;
  }), [rows, f]);

  const pageRows = filtered.slice(page * PAGE, page * PAGE + PAGE);
  const setFilter = (k, v) => { setF((x) => ({ ...x, [k]: v })); setPage(0); };
  const toggle = (id) => setSelected((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const allOnPage = pageRows.length > 0 && pageRows.every((r) => selected.has(r.id));

  const doExport = async (list, label) => {
    try {
      await exportRows(list, `Furoclav_${label}_${new Date().toISOString().slice(0, 10)}.xlsx`, label.replace(/_/g, ' '));
      logExport(label, list.length);
    } catch { setToast({ tone: 'error', code: 'export_failed' }); }
  };
  const done = (msg) => { setDialog(null); setToast({ tone: 'success', msg }); reload(); };

  const title = mode === 'pending' ? 'Pending Submissions' : 'T-shirt Submissions';
  return (
    <div>
      <AdminTitle title={title} Icon={mode === 'pending' ? Clock3 : Shirt}
        actions={<>
          <button type="button" className="btn btn-secondary min-h-[40px] py-2" onClick={reload}><RefreshCw className="h-4 w-4" aria-hidden="true" /> Refresh</button>
          <button type="button" className="btn btn-secondary min-h-[40px] py-2" disabled={!selected.size} onClick={() => doExport(rows.filter((r) => selected.has(r.id)), 'Selected_Employees')} data-testid="export-selected"><Download className="h-4 w-4" aria-hidden="true" /> Export selected ({selected.size})</button>
          <button type="button" className="btn btn-primary min-h-[40px] py-2" disabled={!filtered.length} onClick={() => doExport(filtered, mode === 'pending' ? 'Pending_Employees' : 'Filtered_Employees')} data-testid="export-filtered"><Download className="h-4 w-4" aria-hidden="true" /> Export filtered ({filtered.length})</button>
        </>}>
        {mode === 'pending' ? 'Active employees who have not registered a size yet.' : 'Search, filter, correct and export registrations.'}
      </AdminTitle>

      {toast && (toast.code ? <StatusAlert code={toast.code} className="mb-4" /> : <Alert tone={toast.tone} title={toast.msg} className="mb-4" testId="admin-toast" />)}
      {error && <StatusAlert code={error} />}

      <div className="card p-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4" role="search" aria-label="Filters">
        <Field label="Employee code"><input className="input" value={f.code} onChange={(e) => setFilter('code', e.target.value)} data-testid="filter-code" /></Field>
        <Field label="Employee name"><input className="input" value={f.name} onChange={(e) => setFilter('name', e.target.value)} /></Field>
        <Field label="Designation"><select className="input" value={f.designation} onChange={(e) => setFilter('designation', e.target.value)}><option value="">All</option>{desigs.map((d) => <option key={d}>{d}</option>)}</select></Field>
        <Field label="Region"><select className="input" value={f.region} onChange={(e) => setFilter('region', e.target.value)} data-testid="filter-region"><option value="">All</option>{regions.map((d) => <option key={d}>{d}</option>)}</select></Field>
        <Field label="T-shirt size"><select className="input" value={f.size} onChange={(e) => setFilter('size', e.target.value)} disabled={mode === 'pending'}><option value="">All</option>{SIZES.map((d) => <option key={d}>{d}</option>)}</select></Field>
        <Field label="Status"><select className="input" value={f.status} onChange={(e) => setFilter('status', e.target.value)} disabled={mode === 'pending'} data-testid="filter-status"><option value="">All</option><option>Submitted</option><option>Pending</option></select></Field>
        <Field label="Submitted from (BST)"><input type="date" className="input" value={f.from} onChange={(e) => setFilter('from', e.target.value)} disabled={mode === 'pending'} /></Field>
        <Field label="Submitted to (BST)"><input type="date" className="input" value={f.to} onChange={(e) => setFilter('to', e.target.value)} disabled={mode === 'pending'} /></Field>
        <Field label="Employee status"><select className="input" value={f.active} onChange={(e) => setFilter('active', e.target.value)}><option value="active">Active</option><option value="inactive">Deactivated</option><option value="">All</option></select></Field>
      </div>

      {loading && !data ? <div className="py-10"><Spinner /></div> : (
        <>
          <p className="mt-4 text-sm text-ink/70" data-testid="row-count">{filtered.length} of {rows.length} employees</p>
          <div className="table-wrap mt-2 bg-white">
            <table className="table" data-testid="submissions-table">
              <thead><tr>
                <th><input type="checkbox" aria-label="Select all on this page" checked={allOnPage} onChange={() => setSelected((s) => { const n = new Set(s); pageRows.forEach((r) => (allOnPage ? n.delete(r.id) : n.add(r.id))); return n; })} /></th>
                <th>DSM/PSO Code</th><th>Full Name</th><th>Designation</th><th>Region Name</th><th>Size</th><th>Status</th><th>Submitted At</th><th>Action</th>
              </tr></thead>
              <tbody>
                {pageRows.map((r) => (
                  <tr key={r.id} className={r.is_active ? '' : 'opacity-60'}>
                    <td><input type="checkbox" aria-label={`Select ${r.employee_code}`} checked={selected.has(r.id)} onChange={() => toggle(r.id)} /></td>
                    <td className="font-mono">{r.employee_code}</td>
                    <td className="min-w-[160px]">{r.full_name}{!r.is_active && <span className="chip bg-ink/10 text-ink ml-2">Inactive</span>}</td>
                    <td>{r.designation}</td><td>{r.region_name}</td>
                    <td>{r.size ? <span className="chip bg-sea text-white">{r.size}</span> : ''}</td>
                    <td>{r.status === 'Submitted' ? <span className="chip bg-emerald-100 text-emerald-800">Submitted</span> : <span className="chip bg-amber-100 text-amber-800">Pending</span>}</td>
                    <td className="whitespace-nowrap">{formatBST(r.submitted_at)}</td>
                    <td>
                      <div className="flex gap-1">
                        <IconBtn label="View employee" onClick={() => setDialog({ type: 'view', emp: r })}><Eye className="h-4 w-4" /></IconBtn>
                        {canWrite && <IconBtn label="Edit size" onClick={() => setDialog({ type: 'size', emp: r })} testId={`edit-size-${r.employee_code}`}><Pencil className="h-4 w-4" /></IconBtn>}
                        {canWrite && <IconBtn label="Correct employee information" onClick={() => setDialog({ type: 'info', emp: r })}><UserCog className="h-4 w-4" /></IconBtn>}
                        {canWrite && r.size && <IconBtn label="Reset submission" onClick={() => setDialog({ type: 'reset', emp: r })}><RotateCcw className="h-4 w-4" /></IconBtn>}
                        {canWrite && <IconBtn label={r.is_active ? 'Deactivate employee' : 'Reactivate employee'} onClick={() => setDialog({ type: 'active', emp: r })}>{r.is_active ? <UserMinus className="h-4 w-4" /> : <UserPlus className="h-4 w-4" />}</IconBtn>}
                        {canWrite && <IconBtn label="Set new PIN" onClick={() => setDialog({ type: 'pin', emp: r })}><KeyRound className="h-4 w-4" /></IconBtn>}
                      </div>
                    </td>
                  </tr>
                ))}
                {!pageRows.length && <tr><td colSpan={9} className="py-8 text-center text-ink/60">No employees match these filters.</td></tr>}
              </tbody>
            </table>
          </div>
          {filtered.length > PAGE && (
            <div className="mt-3 flex items-center justify-between text-sm">
              <button type="button" className="btn btn-secondary min-h-[40px] py-2" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>Previous</button>
              <span>Page {page + 1} of {Math.ceil(filtered.length / PAGE)}</span>
              <button type="button" className="btn btn-secondary min-h-[40px] py-2" disabled={(page + 1) * PAGE >= filtered.length} onClick={() => setPage((p) => p + 1)}>Next</button>
            </div>
          )}
        </>
      )}

      {dialog?.type === 'view' && <ViewDialog emp={dialog.emp} onClose={() => setDialog(null)} />}
      {dialog?.type === 'size' && <SizeDialog emp={dialog.emp} onClose={() => setDialog(null)} onDone={done} />}
      {dialog?.type === 'info' && <InfoDialog emp={dialog.emp} onClose={() => setDialog(null)} onDone={done} />}
      {dialog?.type === 'reset' && <ConfirmDialog title="Reset submission?" emp={dialog.emp} danger withReason confirmLabel="Reset submission"
        text={`This removes the registered size (${dialog.emp.size}) for ${dialog.emp.full_name}. They will appear as Pending and can submit again.`}
        onClose={() => setDialog(null)} action={(reason) => resetSubmission(dialog.emp.id, reason).then(() => done('Submission reset'))} />}
      {dialog?.type === 'active' && <ConfirmDialog title={dialog.emp.is_active ? 'Deactivate employee?' : 'Reactivate employee?'} emp={dialog.emp} danger={dialog.emp.is_active}
        confirmLabel={dialog.emp.is_active ? 'Deactivate' : 'Reactivate'}
        text={dialog.emp.is_active ? 'Deactivated employees cannot register and are excluded from reports and totals.' : 'The employee will be able to register again and will be included in reports.'}
        onClose={() => setDialog(null)} action={() => updateEmployee(dialog.emp.id, { is_active: !dialog.emp.is_active }).then(() => done(dialog.emp.is_active ? 'Employee deactivated' : 'Employee reactivated'))} />}
      {dialog?.type === 'pin' && <PinDialog emp={dialog.emp} onClose={() => setDialog(null)} />}
    </div>
  );
}

function Field({ label, children }) { return <label className="block"><span className="label">{label}</span>{children}</label>; }
function IconBtn({ label, onClick, children, testId }) {
  return <button type="button" onClick={onClick} aria-label={label} title={label} data-testid={testId} className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-ocean/15 text-ocean hover:bg-sky">{children}</button>;
}

function ViewDialog({ emp, onClose }) {
  const { data, loading } = useAdminData(() => fetchAuditLogs({ employeeId: emp.id, limit: 100 }), [emp.id]);
  return (
    <Modal open onClose={onClose} title="Employee details" wide>
      <dl className="grid grid-cols-[150px_1fr] gap-y-2 text-sm">
        {[['DSM/PSO Code', emp.employee_code], ['Full Name', emp.full_name], ['Designation', emp.designation], ['Region Name', emp.region_name], ['Active', emp.is_active ? 'Yes' : 'No'], ['Size', emp.size || '—'], ['Submitted At', formatBST(emp.submitted_at) || '—'], ['Last Updated', formatBST(emp.size_updated_at) || '—']].map(([k, v]) => (
          <div key={k} className="contents"><dt className="text-ink/60">{k}</dt><dd className="font-medium">{v}</dd></div>
        ))}
      </dl>
      <h3 className="mt-5 font-display font-semibold">Change history</h3>
      {loading ? <Spinner /> : (
        <ul className="mt-2 space-y-2 text-sm">
          {(data || []).map((h) => (
            <li key={h.id} className="rounded-lg bg-sky/50 p-3">
              <p className="font-semibold">{h.action_type.replace(/_/g, ' ')} <span className="font-normal text-ink/60">· {formatBST(h.created_at)} · {h.actor_type}</span></p>
              {(h.old_value?.size || h.new_value?.size) && <p>Size: {h.old_value?.size || '—'} → {h.new_value?.size || '—'}</p>}
              {h.new_value?._reason && <p className="text-ink/70">Reason: {h.new_value._reason}</p>}
            </li>
          ))}
          {!data?.length && <li className="text-ink/60">No history.</li>}
        </ul>
      )}
    </Modal>
  );
}

function SizeDialog({ emp, onClose, onDone }) {
  const [size, setS] = useState(emp.size || null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const save = async () => {
    if (!size) { setErr('size_required'); return; }
    setBusy(true);
    try { await setSize(emp.id, size, reason); onDone(`Size for ${emp.employee_code} saved as ${size}`); } catch (e) { setErr(e.code || 'database'); setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} title={`Edit size — ${emp.full_name}`}
      footer={<><button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button><button type="button" className="btn btn-primary" onClick={save} disabled={busy} data-testid="save-size">{busy ? <Spinner className="text-white" label="Saving…" /> : 'Save size'}</button></>}>
      <div className="space-y-4">
        <p className="text-sm text-ink/70">Current size: <b>{emp.size || 'not registered'}</b>. The change is recorded in the audit log.</p>
        <SizeSelector value={size} onChange={setS} />
        <label className="block"><span className="label">Reason (recommended)</span><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Employee requested change by phone" /></label>
        {err && <StatusAlert code={err} />}
      </div>
    </Modal>
  );
}

function InfoDialog({ emp, onClose, onDone }) {
  const [v, setV] = useState({ full_name: emp.full_name, designation: emp.designation, region_name: emp.region_name });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const save = async () => {
    if (!v.full_name.trim() || !v.designation.trim() || !v.region_name.trim()) { setErr('All fields are required'); return; }
    setBusy(true);
    try { await updateEmployee(emp.id, v); onDone('Employee information updated'); } catch (e) { setErr(e.code || 'database'); setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} title={`Correct information — ${emp.employee_code}`}
      footer={<><button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button><button type="button" className="btn btn-primary" onClick={save} disabled={busy}>Save changes</button></>}>
      <div className="space-y-3">
        <label className="block"><span className="label">Designation</span>
          <select className="input" value={v.designation} onChange={(e) => setV((x) => ({ ...x, designation: e.target.value }))} data-testid="edit-designation">
            {['PSO', 'DSM', 'RH'].map((d) => <option key={d} value={d}>{d}</option>)}
          </select>
        </label>
        {[['full_name', 'Full Name'], ['region_name', 'Region Name']].map(([k, l]) => (
          <label key={k} className="block"><span className="label">{l}</span><input className="input" value={v[k]} maxLength={k === 'full_name' ? 120 : 80} onChange={(e) => setV((x) => ({ ...x, [k]: e.target.value }))} /></label>
        ))}
        {err && (err.includes(' ') ? <Alert tone="error" title={err} /> : <StatusAlert code={err} />)}
      </div>
    </Modal>
  );
}

function ConfirmDialog({ title, text, emp, onClose, action, danger, confirmLabel, withReason }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [reason, setReason] = useState('');
  return (
    <Modal open onClose={onClose} title={title}
      footer={<><button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
        <button type="button" className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`} disabled={busy} data-testid="confirm-action"
          onClick={async () => { setBusy(true); try { await action(reason); } catch (e) { setErr(e.code || 'database'); setBusy(false); } }}>{confirmLabel}</button></>}>
      <p className="text-sm"><b>{emp.employee_code} — {emp.full_name}</b></p>
      <p className="mt-2 text-sm text-ink/75">{text}</p>
      {withReason && <label className="mt-3 block"><span className="label">Reason</span><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} /></label>}
      {err && <StatusAlert code={err} className="mt-3" />}
    </Modal>
  );
}

function PinDialog({ emp, onClose }) {
  const [pin, setPin] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  return (
    <Modal open onClose={onClose} title={`New verification PIN — ${emp.employee_code}`}
      footer={<><button type="button" className="btn btn-secondary" onClick={onClose}>Close</button>
        {!pin && <button type="button" className="btn btn-primary" disabled={busy} onClick={async () => { setBusy(true); try { setPin(await setEmployeePin(emp.id)); } catch (e) { setErr(e.code || 'database'); } finally { setBusy(false); } }}>Generate new PIN</button>}</>}>
      <p className="text-sm text-ink/75">This replaces the employee’s current PIN and unlocks the code if it was locked after wrong attempts.</p>
      {pin && <div className="mt-4 rounded-xl bg-sky p-4 text-center"><p className="text-xs uppercase tracking-wider text-sea font-semibold">New PIN for {emp.full_name}</p><p className="font-mono text-3xl font-bold tracking-[0.3em] text-ocean">{pin}</p><p className="mt-1 text-xs text-ink/60">Shown once. Share it privately with the employee.</p></div>}
      {err && <StatusAlert code={err} className="mt-3" />}
    </Modal>
  );
}
