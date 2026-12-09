import { useEffect, useMemo, useRef, useState } from 'react';
import { CircleStop, Download, FileArchive, FileSpreadsheet, FileText, FolderDown, Images, ListChecks, RefreshCw } from 'lucide-react';
import { AdminTitle } from '../../../components/AdminLayout';
import { useAdmin } from '../../../components/ProtectedRoute';
import { Alert, Modal, Spinner, StatusAlert } from '../../../components/Ui';
import { COMPLETE, adminNidExportList, adminNidExportStart, adminNidExportUpdate, adminNidLog, expireExports, temporaryExportUrl } from '../../../services/hotelNidService';
import { FORMATS, TEMP_COPY_MAX, pickSaveFile, runExport, safePart, sortEmployees } from '../../../services/nid/exporter';
import { PENDING_FILE, REPORT_FILE, classify, downloadNidReport, downloadPendingList } from '../../../services/nid/reports';
import { formatBST } from '../../../utils/time';
import { useLogoUrl, useNidData } from './common';

const OPTIONS = [
  ['combined_pdf', 'Download All NID – PDF', 'One PDF, one A4 landscape page per employee (front + back), optional index page.', FileText],
  ['individual_pdf_zip', 'Download All NID – Individual PDF', 'ZIP with one PDF per employee: EmployeeCode_EmployeeName_NID.pdf', FileArchive],
  ['separate_jpg_zip', 'Download All NID – JPG', 'ZIP with separate front and back JPGs in Region / Employee folders.', Images],
  ['combined_jpg_zip', 'Download All NID – Combined JPG', 'ZIP with one 3508 × 2480 JPG per employee (same layout as the PDF).', Images],
  ['pending_list_xlsx', 'Pending NID List (Excel)', 'Employees who have not completed their NID submission.', ListChecks],
  ['report_xlsx', 'NID Submission Report (Excel)', 'All participants, complete / incomplete / pending / verified / resubmission sheets and summaries.', FileSpreadsheet],
];
const SORTS = [['region,designation,code', 'Region → Designation → Code'], ['designation,region,code', 'Designation → Region → Code'], ['code', 'Employee Code'], ['name', 'Name'], ['region,name', 'Region → Name']];
const STATUS_LABEL = { running: 'Running', completed: 'Completed', completed_with_errors: 'Completed with errors', failed: 'Failed', cancelled: 'Cancelled', expired: 'Expired' };

export default function HotelDownloads() {
  const { hotel } = useAdmin();
  const { rows, settings, error, reload } = useNidData();
  const logoUrl = useLogoUrl();
  const [format, setFormat] = useState(hotel.export ? 'combined_pdf' : 'report_xlsx');
  const [regionMode, setRegionMode] = useState('all');
  const [regions, setRegions] = useState([]);
  const [designation, setDesignation] = useState('all');
  const [selectMode, setSelectMode] = useState('all');
  const [selected, setSelected] = useState(new Set());
  const [pick, setPick] = useState('');
  const [include, setInclude] = useState(null);           // complete | verified | all
  const [sort, setSort] = useState(null);
  const [indexPage, setIndexPage] = useState(null);
  const [keepTemp, setKeepTemp] = useState(true);
  const [toFile, setToFile] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [run, setRun] = useState(null);                    // { done, total, phase, errors }
  const [result, setResult] = useState(null);
  const [jobs, setJobs] = useState([]);
  const abort = useRef(null);

  const verification = !!settings?.admin_verification;
  useEffect(() => {
    if (!settings) return;
    setInclude((v) => v ?? (verification ? 'verified' : 'complete'));
    setSort((v) => v ?? settings.export_sort);
    setIndexPage((v) => v ?? settings.pdf_index_page);
  }, [settings, verification]);
  const loadJobs = () => expireExports().then(() => adminNidExportList()).then(setJobs).catch(() => {});
  useEffect(() => { loadJobs(); }, []);

  const allRegions = useMemo(() => [...new Set((rows || []).map((r) => r.region_name).filter(Boolean))].sort(), [rows]);
  const scoped = useMemo(() => (rows || []).filter((r) => r.is_active !== false)
    .filter((r) => regionMode === 'all' || regions.includes(r.region_name))
    .filter((r) => designation === 'all' || String(r.designation).toUpperCase() === designation)
    .filter((r) => selectMode === 'all' || selected.has(r.employee_id)), [rows, regionMode, regions, designation, selectMode, selected]);
  const isExcel = format === 'pending_list_xlsx' || format === 'report_xlsx';
  const eligible = useMemo(() => sortEmployees(scoped.filter((r) => {
    if (include === 'verified') return r.submission_status === 'verified';
    if (include === 'complete') return COMPLETE.has(r.submission_status);
    return !!(r.front_uploaded_at || r.back_uploaded_at);
  }), sort || 'region,designation,code'), [scoped, include, sort]);

  const complete = scoped.filter((r) => COMPLETE.has(r.submission_status)).length;
  const incomplete = scoped.length - complete;
  const docs = eligible.reduce((a, r) => a + (r.front_uploaded_at ? 1 : 0) + (r.back_uploaded_at ? 1 : 0), 0);
  const indexPages = indexPage ? Math.max(1, Math.ceil(eligible.length / 24)) : 0;
  const estimate = {
    combined_pdf: `${eligible.length + (eligible.length ? indexPages : 0)} pages in 1 PDF`,
    individual_pdf_zip: `${eligible.length} PDF files in 1 ZIP`,
    separate_jpg_zip: `${docs} JPG files in 1 ZIP`,
    combined_jpg_zip: `${eligible.length} JPG files in 1 ZIP`,
    pending_list_xlsx: `${scoped.filter((r) => classify(r) !== 'complete').length} rows`,
    report_xlsx: `${scoped.length} employees, 8 sheets`,
  }[format];
  const estMb = format === 'separate_jpg_zip' || format === 'combined_pdf' || format === 'individual_pdf_zip' ? docs * 0.45 : format === 'combined_jpg_zip' ? eligible.length * 1.6 : 0;

  const scopeName = () => {
    const parts = [];
    if (regionMode === 'some' && regions.length === 1) parts.push(safePart(regions[0]));
    else if (regionMode === 'some') parts.push(`${regions.length}_Regions`);
    if (designation !== 'all') parts.push(designation);
    if (selectMode === 'some') parts.push('Selected');
    if (include === 'verified') parts.push('Verified');
    return parts.join('_');
  };
  const fileFor = (f) => {
    const base = f === 'report_xlsx' ? REPORT_FILE : f === 'pending_list_xlsx' ? PENDING_FILE : FORMATS[f].file;
    const s = scopeName();
    return s ? base.replace(/_2026\./, `_${s}_2026.`) : base;
  };
  const filters = () => ({ regions: regionMode === 'all' ? 'all' : regions, designation, selected: selectMode === 'all' ? 'all' : selected.size, include, sort, index_page: !!indexPage });

  const start = async () => {
    setConfirm(false); setResult(null);
    if (isExcel) {
      const list = scoped;
      const job = await adminNidExportStart(format, list.map((r) => r.employee_id), filters(), fileFor(format));
      if (format === 'report_xlsx') await downloadNidReport(list, sort); else await downloadPendingList(list, sort);
      await adminNidExportUpdate(job, list.length, 'completed', []).catch(() => {});
      adminNidLog(null, 'nid_report_downloaded', { format, employees: list.length });
      setResult({ status: 'completed', processed: list.length, errors: [] });
      loadJobs();
      return;
    }
    const handle = toFile ? await pickSaveFile(fileFor(format), FORMATS[format].kind) : null;
    abort.current = new AbortController();
    setRun({ done: 0, total: eligible.length, phase: 'starting', errors: 0 });
    try {
      const r = await runExport(format, eligible, {
        filename: fileFor(format), filters: filters(), indexPage: !!indexPage, jpgQuality: settings?.jpg_quality || 92, logoUrl,
        handle, keepTemp: keepTemp && !handle, signal: abort.current.signal, onProgress: setRun,
      });
      setResult(r);
    } catch (e) { setResult({ status: 'failed', processed: 0, errors: [{ error: e.code || e.message }] }); } finally { setRun(null); loadJobs(); }
  };
  const redownload = async (j) => {
    const url = await temporaryExportUrl(j.temporary_storage_path);
    if (url) { adminNidLog(null, 'nid_export_redownloaded', { job: j.id }); window.location.assign(url); }
  };

  if (error) return <StatusAlert code={error} />;
  if (!rows || !settings || include === null) return <Spinner label="Loading…" />;
  const canRun = isExcel || (hotel.export && eligible.length > 0);
  const toggleSel = (id) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const pickList = (rows || []).filter((r) => { const t = pick.trim().toLowerCase(); return !t || r.employee_code.toLowerCase().includes(t) || r.full_name.toLowerCase().includes(t); }).slice(0, 60);

  return (
    <div className="space-y-6">
      <AdminTitle title="NID Bulk Download Centre" Icon={FolderDown} actions={<button type="button" className="btn btn-secondary" onClick={() => { reload(); loadJobs(); }}><RefreshCw className="h-4 w-4" /> Refresh</button>}>
        Files are generated in this browser from short-lived secure links (no NID file is ever made public). Keep this tab open until the download finishes.
      </AdminTitle>
      {!hotel.export && <Alert tone="info" title="Bulk NID export is not enabled for your account">You can download the Excel reports. A Super Admin can grant “Bulk export” under Hotel NID Settings.</Alert>}

      <section className="card p-5 space-y-3">
        <h2 className="font-display text-lg font-semibold">1. What to download</h2>
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3" role="radiogroup" aria-label="Download format">
          {OPTIONS.map(([id, label, text, Icon]) => {
            const disabled = !hotel.export && !['pending_list_xlsx', 'report_xlsx'].includes(id);
            return (
              <button key={id} type="button" role="radio" aria-checked={format === id} disabled={disabled} onClick={() => setFormat(id)} data-testid={`fmt-${id}`}
                className={`rounded-2xl border-2 p-4 text-left transition disabled:opacity-40 ${format === id ? 'border-ocean bg-sky/60' : 'border-ocean/15 bg-white hover:border-sea'}`}>
                <p className="flex items-center gap-2 font-semibold text-ink"><Icon className="h-5 w-5 text-sea" /> {label}</p>
                <p className="mt-1 text-xs text-ink/70">{text}</p>
              </button>
            );
          })}
        </div>
      </section>

      <section className="card p-5 space-y-4">
        <h2 className="font-display text-lg font-semibold">2. Which employees</h2>
        <div className="grid gap-4 lg:grid-cols-3">
          <fieldset className="space-y-2">
            <legend className="label">Region-wise</legend>
            <label className="flex items-center gap-2 text-sm"><input type="radio" name="reg" checked={regionMode === 'all'} onChange={() => setRegionMode('all')} /> All regions</label>
            <label className="flex items-center gap-2 text-sm"><input type="radio" name="reg" checked={regionMode === 'some'} onChange={() => setRegionMode('some')} data-testid="region-some" /> Specific regions</label>
            {regionMode === 'some' && (
              <div className="max-h-48 overflow-auto rounded-xl border border-ocean/10 p-2">
                {allRegions.map((r) => (
                  <label key={r} className="flex items-center gap-2 py-0.5 text-sm"><input type="checkbox" checked={regions.includes(r)} onChange={(e) => setRegions((x) => (e.target.checked ? [...x, r] : x.filter((y) => y !== r)))} /> {r}</label>
                ))}
              </div>
            )}
          </fieldset>
          <fieldset className="space-y-2">
            <legend className="label">Designation-wise</legend>
            {[['all', 'All designations'], ['DSM', 'DSM only'], ['PSO', 'PSO only']].map(([v, t]) => (
              <label key={v} className="flex items-center gap-2 text-sm"><input type="radio" name="des" checked={designation === v} onChange={() => setDesignation(v)} data-testid={`des-${v}`} /> {t}</label>
            ))}
          </fieldset>
          <fieldset className="space-y-2">
            <legend className="label">Selected employees</legend>
            <label className="flex items-center gap-2 text-sm"><input type="radio" name="sel" checked={selectMode === 'all'} onChange={() => setSelectMode('all')} /> Everyone matching the filters</label>
            <label className="flex items-center gap-2 text-sm"><input type="radio" name="sel" checked={selectMode === 'some'} onChange={() => setSelectMode('some')} data-testid="sel-some" /> Only selected employees ({selected.size})</label>
            {selectMode === 'some' && (
              <div className="space-y-2">
                <input className="input py-1.5" placeholder="Search code or name" value={pick} onChange={(e) => setPick(e.target.value)} data-testid="sel-search" />
                <div className="max-h-48 overflow-auto rounded-xl border border-ocean/10 p-2">
                  {pickList.map((r) => (
                    <label key={r.employee_id} className="flex items-center gap-2 py-0.5 text-sm"><input type="checkbox" checked={selected.has(r.employee_id)} onChange={() => toggleSel(r.employee_id)} data-testid={`sel-${r.employee_code}`} /> <span className="font-mono">{r.employee_code}</span> {r.full_name}</label>
                  ))}
                </div>
              </div>
            )}
          </fieldset>
        </div>
        {!isExcel && (
          <fieldset className="space-y-2">
            <legend className="label">Documents to include</legend>
            <div className="flex flex-wrap gap-4 text-sm">
              <label className="flex items-center gap-2"><input type="radio" name="inc" checked={include === 'complete'} onChange={() => setInclude('complete')} data-testid="inc-complete" /> Complete submissions</label>
              <label className="flex items-center gap-2"><input type="radio" name="inc" checked={include === 'verified'} onChange={() => setInclude('verified')} data-testid="inc-verified" /> Verified only{verification ? ' (default)' : ''}</label>
              <label className="flex items-center gap-2"><input type="radio" name="inc" checked={include === 'all'} onChange={() => setInclude('all')} data-testid="inc-all" /> Include incomplete (missing sides shown as “Not submitted”)</label>
            </div>
          </fieldset>
        )}
      </section>

      <section className="card p-5 space-y-3">
        <h2 className="font-display text-lg font-semibold">3. Options</h2>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3 text-sm">
          <label className="flex items-center gap-2">Sort order
            <select className="input w-auto py-1.5" value={sort} onChange={(e) => setSort(e.target.value)} data-testid="sort">{SORTS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>
          </label>
          {format === 'combined_pdf' && <label className="flex items-center gap-2"><input type="checkbox" checked={!!indexPage} onChange={(e) => setIndexPage(e.target.checked)} data-testid="index-page" /> Index page (SL, Code, Name, Designation, Region, Page No.)</label>}
          {format === 'combined_jpg_zip' && <span className="text-ink/70">JPG quality: {settings.jpg_quality}% (Hotel NID Settings)</span>}
          {!isExcel && <label className="flex items-center gap-2"><input type="checkbox" checked={keepTemp} onChange={(e) => setKeepTemp(e.target.checked)} /> Keep a private temporary copy for {settings.export_expiry_hours} h (files up to {Math.round(TEMP_COPY_MAX / 1048576)} MB)</label>}
          {!isExcel && 'showSaveFilePicker' in window && <label className="flex items-center gap-2"><input type="checkbox" checked={toFile} onChange={(e) => setToFile(e.target.checked)} /> Stream straight to a file on this computer (best for very large exports)</label>}
        </div>
        {format === 'combined_jpg_zip' && <p className="text-xs text-ink/60">Combined JPGs are rendered at 3508 × 2480 px. Enlarging a small or blurry photo does not make it more readable.</p>}
      </section>

      <section className="card p-5 space-y-3" data-testid="export-summary">
        <h2 className="font-display text-lg font-semibold">4. Summary</h2>
        <dl className="grid grid-cols-2 gap-3 text-sm md:grid-cols-3 xl:grid-cols-6">
          <div><dt className="text-ink/60">Selected employees</dt><dd className="text-lg font-bold text-ocean" data-testid="sum-selected">{scoped.length}</dd></div>
          <div><dt className="text-ink/60">Complete</dt><dd className="text-lg font-bold text-ocean">{complete}</dd></div>
          <div><dt className="text-ink/60">Incomplete / none</dt><dd className="text-lg font-bold text-ocean">{incomplete}</dd></div>
          <div><dt className="text-ink/60">{isExcel ? 'Rows' : 'Employees exported'}</dt><dd className="text-lg font-bold text-ocean" data-testid="sum-exported">{isExcel ? scoped.length : eligible.length}</dd></div>
          <div><dt className="text-ink/60">Total documents</dt><dd className="text-lg font-bold text-ocean">{isExcel ? '—' : docs}</dd></div>
          <div><dt className="text-ink/60">Format</dt><dd className="font-semibold text-ink">{OPTIONS.find((o) => o[0] === format)[1]}</dd></div>
        </dl>
        <p className="text-sm text-ink/70" data-testid="sum-estimate">Estimated output: <strong>{estimate}</strong>{estMb ? ` (about ${Math.max(1, Math.round(estMb))} MB)` : ''} — file name <span className="font-mono">{fileFor(format)}</span></p>
        {!isExcel && scoped.length > eligible.length && <p className="text-xs text-amber-800">{scoped.length - eligible.length} selected employee(s) are not included because of the “Documents to include” choice.</p>}
        <button type="button" className="btn btn-primary" disabled={!canRun || !!run} onClick={() => setConfirm(true)} data-testid="export-generate"><Download className="h-5 w-5" /> Generate &amp; download</button>
      </section>

      {run && (
        <section className="card p-5 space-y-3" role="status" aria-live="polite" data-testid="export-progress">
          <div className="flex items-center justify-between text-sm font-medium text-ocean"><span>{run.phase === 'downloading' ? 'Downloading documents…' : 'Generating…'} {run.done} / {run.total}{run.errors ? ` · ${run.errors} problem(s)` : ''}</span>
            <button type="button" className="btn btn-ghost text-red-700" onClick={() => abort.current?.abort()} data-testid="export-cancel"><CircleStop className="h-4 w-4" /> Cancel</button></div>
          <div className="h-3 overflow-hidden rounded-full bg-sky"><div className="h-full bg-sea transition-all" style={{ width: `${run.total ? (run.done / run.total) * 100 : 0}%` }} /></div>
        </section>
      )}
      {result && (
        <Alert tone={result.status === 'completed' ? 'success' : result.status === 'completed_with_errors' || result.status === 'cancelled' ? 'warning' : 'error'}
          title={STATUS_LABEL[result.status] || result.status} testId="export-result">
          {result.processed} employee(s) processed.{result.size ? ` File size ${(result.size / 1048576).toFixed(1)} MB.` : ''}
          {result.errors?.length ? ` ${result.errors.length} problem(s) — see Export_Error_Report.csv${result.status === 'completed_with_errors' ? '' : ''}.` : ''}
          {result.errors?.length > 0 && (
            <ul className="mt-2 list-disc pl-5 text-xs" data-testid="export-errors">{result.errors.slice(0, 10).map((e, i) => <li key={i}>{e.employee_code ? `${e.employee_code} ${e.full_name}: ` : ''}{e.error}</li>)}</ul>
          )}
        </Alert>
      )}

      <section className="card p-5 space-y-3">
        <h2 className="font-display text-lg font-semibold">Export history</h2>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm" data-testid="export-history">
            <thead className="text-left text-xs uppercase tracking-wide text-ocean"><tr>{['Started', 'By', 'File', 'Employees', 'Status', 'Problems', 'Expires', ''].map((h) => <th key={h} className="px-2 py-2">{h}</th>)}</tr></thead>
            <tbody>
              {jobs.map((j) => (
                <tr key={j.id} className="border-t border-ocean/10">
                  <td className="px-2 py-2">{formatBST(j.created_at)}</td>
                  <td className="px-2 py-2">{j.requested_by_name}</td>
                  <td className="px-2 py-2 font-mono text-xs">{j.output_filename}</td>
                  <td className="px-2 py-2">{j.processed_employees}/{j.total_employees}</td>
                  <td className="px-2 py-2">{STATUS_LABEL[j.export_status] || j.export_status}</td>
                  <td className="px-2 py-2">{Array.isArray(j.error_summary) ? j.error_summary.length : 0}</td>
                  <td className="px-2 py-2">{formatBST(j.expires_at)}</td>
                  <td className="px-2 py-2">{j.temporary_storage_path && j.export_status !== 'expired' && hotel.export && <button type="button" className="btn btn-ghost px-2 py-1 text-xs" onClick={() => redownload(j)}>Download again</button>}</td>
                </tr>
              ))}
              {jobs.length === 0 && <tr><td colSpan={8} className="px-2 py-6 text-center text-ink/60">No exports yet.</td></tr>}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-ink/60">Temporary copies are private, downloadable only by admins with bulk-export permission through 2-minute links, and are deleted after {settings.export_expiry_hours} hours.</p>
      </section>

      <Modal open={confirm} onClose={() => setConfirm(false)} title="Confirm download" labelledBy="export-confirm-title"
        footer={<>
          <button type="button" className="btn btn-ghost" onClick={() => setConfirm(false)}>Cancel</button>
          <button type="button" className="btn btn-primary" onClick={start} data-testid="export-confirm">Confirm &amp; generate</button>
        </>}>
        <div className="space-y-2 text-sm text-ink/80">
          <p><strong>{OPTIONS.find((o) => o[0] === format)[1]}</strong></p>
          <p>Selected employees: <strong>{scoped.length}</strong> (complete {complete}, incomplete {incomplete})</p>
          {!isExcel && <p>Employees exported: <strong>{eligible.length}</strong> · total documents: <strong>{docs}</strong></p>}
          <p>Estimated output: <strong>{estimate}</strong></p>
          <p className="text-xs text-ink/60">NID documents are confidential and for hotel room booking only. This download is recorded in the access log.</p>
        </div>
      </Modal>
    </div>
  );
}
