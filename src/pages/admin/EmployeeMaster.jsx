import { useRef, useState } from 'react';
import { CheckCircle2, Download, FileUp, KeyRound, Users } from 'lucide-react';
import { AdminTitle } from '../../components/AdminLayout';
import { useAdmin } from '../../components/ProtectedRoute';
import { Alert, Modal, Spinner, StatusAlert } from '../../components/Ui';
import { downloadTemplate, exportPins, parseEmployeeFile } from '../../services/excelService';
import { generatePins, importEmployees, setPinsToCode, verificationStats } from '../../services/adminService';
import { useAdminData } from './useAdminData';

const ACTION_LABEL = { insert: 'New', update: 'Update', unchanged: '—', skip_new: 'Skipped (new)', skip_update: 'Skipped (update)' };
const SIZE_LABEL = { set: 'Size set', overwrite: 'Size overwritten', conflict_kept: 'Existing size kept', same: '', none: '' };

export default function EmployeeMaster() {
  const { canWrite } = useAdmin();
  const fileRef = useRef(null);
  const [parsed, setParsed] = useState(null);
  const [parseErr, setParseErr] = useState(null);
  const [opts, setOpts] = useState({ add_new: true, update_existing: true, deactivate_missing: false, overwrite_sizes: false });
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);
  const [err, setErr] = useState(null);
  const [pinModal, setPinModal] = useState(false);
  const stats = useAdminData(() => verificationStats(), []);

  const toPayload = (rows) => rows.map((r) => ({ row: r.row, employee_code: r.employee_code, full_name: r.full_name, designation: r.designation, region_name: r.region_name, size: r.size || null, pin: r.pin || null }));

  const onFile = async (file) => {
    setParsed(null); setPreview(null); setDone(null); setErr(null); setParseErr(null);
    if (!file) return;
    setBusy(true);
    try {
      const p = await parseEmployeeFile(file);
      setParsed({ ...p, fileName: file.name });
      if (!p.errors.length && p.rows.length) await runDry(p.rows, opts);
    } catch (e) {
      setParseErr(e);
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };
  const runDry = async (rows, o) => {
    setBusy(true); setErr(null);
    try {
      const r = await importEmployees(toPayload(rows), { ...o, dry_run: true });
      setPreview(r);
    } catch (e) { setErr(e.code || 'database'); } finally { setBusy(false); }
  };
  const apply = async () => {
    setBusy(true); setErr(null);
    try {
      const r = await importEmployees(toPayload(parsed.rows), { ...opts, dry_run: false });
      if (r.ok) { setDone(r.summary); setParsed(null); setPreview(null); stats.reload(); } else setPreview(r);
    } catch (e) { setErr(e.code || 'database'); } finally { setBusy(false); }
  };
  const setOpt = (k, v) => { const o = { ...opts, [k]: v }; setOpts(o); if (parsed && !parsed.errors.length) runDry(parsed.rows, o); };

  const dupCount = parsed?.errors.filter((e) => e.message.startsWith('Duplicate')).length || 0;
  const s = preview?.summary;

  return (
    <div>
      <AdminTitle title="Employee Master" Icon={Users}
        actions={<button type="button" className="btn btn-secondary min-h-[40px] py-2" onClick={() => downloadTemplate()} data-testid="download-template"><Download className="h-4 w-4" aria-hidden="true" /> Download template</button>}>
        Upload the employee master (.xlsx or .csv). Columns: DSM/PSO Code, Full Name, Designation, Region Name, Size (optional).
      </AdminTitle>

      {!canWrite && <Alert tone="info" title="Read-only access">Your role can view data but cannot import or change employees.</Alert>}

      {/* Step 1: upload */}
      <div className="card p-5 space-y-3">
        <h2 className="font-display font-semibold">1. Upload Excel file</h2>
        <input ref={fileRef} type="file" accept=".xlsx,.csv" className="sr-only" id="master-file" data-testid="master-file" onChange={(e) => onFile(e.target.files?.[0])} disabled={!canWrite} />
        <label htmlFor="master-file" className={`btn btn-primary w-full sm:w-auto ${canWrite ? 'cursor-pointer' : 'opacity-50 pointer-events-none'}`}><FileUp className="h-5 w-5" aria-hidden="true" /> Choose employee file</label>
        <p className="text-xs text-ink/60">The file is read in your browser and only validated rows are sent to the database. Do not upload this file to GitHub or share it publicly.</p>
        {busy && <Spinner label="Working…" />}
        {parseErr && <StatusAlert code={parseErr.code || 'invalid_excel'}>{parseErr.detail ? <p className="mt-1">{parseErr.detail}</p> : null}</StatusAlert>}
      </div>

      {/* Step 2: validation */}
      {parsed && (
        <div className="card mt-5 p-5 space-y-3" data-testid="validation">
          <h2 className="font-display font-semibold">2. Validation — {parsed.fileName}</h2>
          <p className="text-sm text-ink/70">{parsed.rows.length} employee rows read from sheet “{parsed.sheetName}”.</p>
          {parsed.errors.length ? (
            <>
              {dupCount > 0 && <StatusAlert code="duplicate_employees" />}
              <Alert tone="error" title={`${parsed.errors.length} problem(s) found — nothing has been saved`} testId="validation-errors">Fix these rows in Excel and upload again.</Alert>
              <div className="table-wrap max-h-80">
                <table className="table"><thead><tr><th>Excel row</th><th>DSM/PSO Code</th><th>Problem</th></tr></thead>
                  <tbody>{parsed.errors.slice(0, 300).map((e, i) => <tr key={i}><td>{e.row}</td><td className="font-mono">{e.employee_code}</td><td>{e.message}</td></tr>)}</tbody></table>
              </div>
            </>
          ) : <Alert tone="success" title="All rows passed validation" />}
          <details>
            <summary className="cursor-pointer text-sm font-semibold text-sea">Preview first 50 rows</summary>
            <div className="table-wrap mt-2 max-h-80">
              <table className="table"><thead><tr><th>Row</th><th>DSM/PSO Code</th><th>Full Name</th><th>Designation</th><th>Region Name</th><th>Size</th></tr></thead>
                <tbody>{parsed.rows.slice(0, 50).map((r) => <tr key={r.row}><td>{r.row}</td><td className="font-mono">{r.employee_code}</td><td>{r.full_name}</td><td>{r.designation}</td><td>{r.region_name}</td><td>{r.size}</td></tr>)}</tbody></table>
            </div>
          </details>
        </div>
      )}

      {/* Step 3: options + change preview */}
      {parsed && !parsed.errors.length && (
        <div className="card mt-5 p-5 space-y-4" data-testid="import-preview">
          <h2 className="font-display font-semibold">3. Import options and change preview</h2>
          <div className="grid gap-2 sm:grid-cols-2">
            {[['add_new', 'Add new employees'], ['update_existing', 'Update existing employee information'], ['deactivate_missing', 'Deactivate employees not in this file'], ['overwrite_sizes', 'Overwrite already-registered sizes with sizes from the file']].map(([k, l]) => (
              <label key={k} className="flex items-start gap-2 rounded-lg border border-ink/10 p-3 text-sm">
                <input type="checkbox" checked={opts[k]} onChange={(e) => setOpt(k, e.target.checked)} className="mt-0.5 h-4 w-4 accent-[#007EA7]" /> {l}
              </label>
            ))}
          </div>
          <p className="text-xs text-ink/60">Blank Size cells never clear a size that is already registered.</p>
          {err && <StatusAlert code={err} />}
          {s && (
            <>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 text-sm">
                {[['New employees', s.new_employees], ['Updated', s.updated_employees], ['Unchanged', s.unchanged], ['To deactivate', s.to_deactivate],
                  ['Sizes to set', s.sizes_to_set], ['Sizes overwritten', s.sizes_overwritten], ['Existing sizes kept', s.size_conflicts_kept + s.preserved_existing_sizes], ['PINs in file', s.pins_to_set]].map(([l, v]) => (
                  <div key={l} className="rounded-lg bg-sky/60 p-3"><p className="text-xs text-ink/60">{l}</p><p className="font-display text-xl font-bold text-ocean" data-testid={`sum-${l.replace(/\W+/g, '-').toLowerCase()}`}>{v}</p></div>
                ))}
              </div>
              {preview.changes?.length > 0 && (
                <div className="table-wrap max-h-80">
                  <table className="table"><thead><tr><th>Row</th><th>Code</th><th>Change</th><th>Name</th><th>Designation</th><th>Region</th><th>Size</th></tr></thead>
                    <tbody>{preview.changes.map((c) => (
                      <tr key={c.row}>
                        <td>{c.row}</td><td className="font-mono">{c.employee_code}</td>
                        <td>{ACTION_LABEL[c.action]} {SIZE_LABEL[c.size_action] && <span className="chip bg-sand text-ink ml-1">{SIZE_LABEL[c.size_action]}</span>}</td>
                        <td>{diff(c.old_full_name, c.full_name)}</td><td>{diff(c.old_designation, c.designation)}</td><td>{diff(c.old_region_name, c.region_name)}</td><td>{diff(c.old_size, c.size)}</td>
                      </tr>))}</tbody></table>
                </div>
              )}
              <button type="button" className="btn btn-primary w-full sm:w-auto" onClick={apply} disabled={busy || !canWrite} data-testid="confirm-import">
                <CheckCircle2 className="h-5 w-5" aria-hidden="true" /> Confirm import
              </button>
            </>
          )}
        </div>
      )}
      {done && <Alert tone="success" title="Import complete" className="mt-5" testId="import-done">{done.new_employees} added, {done.updated_employees} updated, {done.to_deactivate} deactivated, {done.sizes_to_set} sizes set.</Alert>}

      {/* PINs */}
      <div className="card mt-6 p-5 space-y-3">
        <h2 className="flex items-center gap-2 font-display font-semibold"><KeyRound className="h-5 w-5 text-sea" aria-hidden="true" /> Employee verification PINs</h2>
        <p className="text-sm text-ink/70">When verification is on (Campaign Settings), employees must enter their code <b>and</b> a PIN. This stops anyone from looking up or submitting for someone else. PINs are stored only as secure hashes — download them once and share each PIN privately (e.g. via the regional manager).</p>
        {stats.data && <p className="text-sm" data-testid="pin-stats"><b>{stats.data.with_pin}</b> of <b>{stats.data.active_employees}</b> active employees have a PIN{stats.data.locked_now ? ` · ${stats.data.locked_now} temporarily locked` : ''}.</p>}
        <button type="button" className="btn btn-secondary" onClick={() => setPinModal(true)} disabled={!canWrite}><KeyRound className="h-4 w-4" aria-hidden="true" /> Generate PINs</button>
      </div>
      <PinModal open={pinModal} onClose={() => { setPinModal(false); stats.reload(); }} />
    </div>
  );
}

function diff(oldV, newV) {
  if (oldV && newV && oldV !== newV) return <span><s className="text-ink/50">{oldV}</s> → <b>{newV}</b></span>;
  return newV || oldV || '';
}

function PinModal({ open, onClose }) {
  const [onlyMissing, setOnlyMissing] = useState(true);
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState(null);
  const [err, setErr] = useState(null);
  const [useCode, setUseCode] = useState(false);
  const run = async () => {
    setBusy(true); setErr(null);
    try {
      if (useCode) { setRes(await setPinsToCode(onlyMissing)); return; }
      const rows = await generatePins(onlyMissing);
      setRes(rows.length);
      if (rows.length) await exportPins(rows);
    } catch (e) { setErr(e.code || 'database'); } finally { setBusy(false); }
  };
  return (
    <Modal open={open} onClose={() => { setRes(null); onClose(); }} title="Generate verification PINs"
      footer={<><button type="button" className="btn btn-secondary" onClick={() => { setRes(null); onClose(); }}>Close</button>
        <button type="button" className="btn btn-primary" onClick={run} disabled={busy}>{busy ? <Spinner label="Generating…" className="text-white" /> : (useCode ? 'Set PINs to codes' : 'Generate & download')}</button></>}>
      <div className="space-y-3 text-sm">
        <label className="flex items-start gap-2"><input type="radio" checked={onlyMissing} onChange={() => setOnlyMissing(true)} className="mt-1 accent-[#007EA7]" /> Only for active employees who do not have a PIN yet</label>
        <label className="flex items-start gap-2"><input type="radio" checked={!onlyMissing} onChange={() => setOnlyMissing(false)} className="mt-1 accent-[#007EA7]" /> Re-generate for ALL active employees (old PINs stop working)</label>
        <label className="flex items-start gap-2 rounded-xl bg-sky p-3"><input type="checkbox" checked={useCode} onChange={(e) => { setUseCode(e.target.checked); setRes(null); }} className="mt-1 accent-[#007EA7]" data-testid="pin-use-code" />
          <span><b>Use each person’s own code as their PIN</b> (no random PIN, no file). Easy to remember but weaker: anyone who knows a colleague’s code can open that colleague’s record.</span></label>
        {!useCode && <Alert tone="warning">The downloaded Excel file is the only copy of the PINs. Keep it private and do not upload it to GitHub.</Alert>}
        {res !== null && <Alert tone="success" title={useCode ? `${res} PIN(s) set to the employee code` : `${res} PIN(s) generated`}>{useCode ? 'Employees now enter their own code as the PIN.' : res ? 'The Excel file has been downloaded.' : 'Everyone already has a PIN.'}</Alert>}
        {err && <StatusAlert code={err} />}
      </div>
    </Modal>
  );
}
