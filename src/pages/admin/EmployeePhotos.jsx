import { useMemo, useRef, useState } from 'react';
import { Camera, Download, FileArchive, FileSpreadsheet, Search, Trash2, Upload } from 'lucide-react';
import { AdminTitle } from '../../components/AdminLayout';
import DefaultAvatar from '../../components/DefaultAvatar';
import { useAdmin } from '../../components/ProtectedRoute';
import { Alert, Modal, Spinner, StatusAlert } from '../../components/Ui';
import { fetchMaster } from '../../services/adminService';
import { buildPhotoReport, REPORT_FILES, saveReport } from '../../services/excelService';
import { adminRemovePhoto, adminUploadPhoto, fetchActivePhotos, fileToSquareJpeg } from '../../services/photoService';
import { buildPhotosZip, downloadPhotosZip, photoLabel } from '../../services/photoZipService';
import { formatBST } from '../../utils/time';
import { usePhotoUrls } from '../raffle/presentationParts';
import { useAdminData } from './useAdminData';

const IMG = /\.(jpe?g|png|webp)$/i;
// "PSO_47.jpg", "DSM-13.png", "47.jpg", "pso 00123.jpeg" → { role?, code }
export function parsePhotoName(name) {
  const base = name.split('/').pop().replace(IMG, '').trim();
  const m = base.match(/^(PSO|DSM)[\s_\-:.]*(.+)$/i);
  return m ? { role: m[1].toUpperCase(), code: m[2].replace(/\s+/g, '') } : { role: null, code: base.replace(/\s+/g, '') };
}
// match files to employees; codes shared by a PSO and a DSM need the role prefix
export function matchPhotoFiles(names, employees) {
  const byCode = new Map();
  employees.forEach((e) => { const k = e.employee_code; byCode.set(k, [...(byCode.get(k) || []), e]); });
  const seen = new Map();
  return names.map((n) => {
    if (!IMG.test(n)) return { name: n, status: 'invalid', note: 'Not a JPG/PNG/WEBP image' };
    const { role, code } = parsePhotoName(n);
    const cands = (byCode.get(code) || []).filter((e) => !role || e.designation === role);
    if (!cands.length) return { name: n, status: 'unmatched', note: `No ${role || 'PSO/DSM'} with code “${code}”` };
    if (cands.length > 1) return { name: n, status: 'ambiguous', note: `Code ${code} exists for both PSO and DSM — rename to PSO_${code} or DSM_${code}` };
    const e = cands[0]; const k = e.id;
    if (seen.has(k)) return { name: n, status: 'duplicate', note: `Same person as ${seen.get(k)}`, employee: e };
    seen.set(k, n);
    return { name: n, status: 'matched', employee: e };
  });
}

export default function EmployeePhotos() {
  const { canWrite } = useAdmin();
  const { data, error, loading, reload } = useAdminData(async () => {
    const [master, photos] = await Promise.all([fetchMaster(), fetchActivePhotos()]);
    const pm = Object.fromEntries(photos.map((p) => [p.employee_id, p]));
    return master.filter((e) => e.is_active).map((e) => ({ ...e, photo: pm[e.id] || null }));
  }, []);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState('all');
  const [page, setPage] = useState(0);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const [bulk, setBulk] = useState(null);         // { items: [{name, status, employee, file}] }
  const [progress, setProgress] = useState(null);
  const [confirmRemove, setConfirmRemove] = useState(null);
  const [zipState, setZipState] = useState(null);   // { done, total, phase }
  const [zipResult, setZipResult] = useState(null); // { total, ok, failed }
  const zipAbort = useRef(null);

  const rows = useMemo(() => (data || []).filter((e) => (filter === 'all' || (filter === 'missing' ? !e.photo : !!e.photo))
    && (!q || `${e.employee_code} ${e.full_name} ${e.region_name} ${e.designation}`.toLowerCase().includes(q.toLowerCase()))), [data, q, filter]);
  const PAGE = 24;
  const visible = rows.slice(page * PAGE, page * PAGE + PAGE);
  const urls = usePhotoUrls(visible.map((e) => e.photo?.storage_path));
  const withPhoto = (data || []).filter((e) => e.photo).length;
  const total = (data || []).length;

  const uploadOne = async (e, file) => {
    if (!file) return;
    if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size > 15 * 1024 * 1024) { setMsg({ code: 'invalid_image' }); return; }
    setBusy(true); setMsg(null);
    try { await adminUploadPhoto(e.id, await fileToSquareJpeg(file), file.name, false); setMsg({ tone: 'success', title: `Photo saved for ${e.full_name}` }); reload(); }
    catch (er) { setMsg({ code: er.code || 'upload_failed' }); } finally { setBusy(false); }
  };
  const remove = async (e) => {
    setBusy(true); setMsg(null);
    try { await adminRemovePhoto(e.id); setMsg({ tone: 'success', title: `Photo removed for ${e.full_name}` }); reload(); }
    catch (er) { setMsg({ code: er.code }); } finally { setBusy(false); setConfirmRemove(null); }
  };

  const onBulkFiles = async (files) => {
    if (!files?.length) return;
    setMsg(null);
    const entries = [];
    for (const f of files) {
      if (/\.zip$/i.test(f.name)) {
        const JSZip = (await import('jszip')).default;
        const zip = await JSZip.loadAsync(f);
        for (const [name, entry] of Object.entries(zip.files)) {
          if (entry.dir || name.startsWith('__MACOSX') || name.split('/').pop().startsWith('.')) continue;
          entries.push({ name: name.split('/').pop(), getBlob: async () => { const b = await entry.async('blob'); return new File([b], name.split('/').pop(), { type: /png$/i.test(name) ? 'image/png' : /webp$/i.test(name) ? 'image/webp' : 'image/jpeg' }); } });
        }
      } else entries.push({ name: f.name, getBlob: async () => f });
    }
    const matched = matchPhotoFiles(entries.map((x) => x.name), data || []);
    setBulk({ items: matched.map((m, i) => ({ ...m, getBlob: entries[i].getBlob })) });
  };
  const runBulk = async () => {
    const todo = bulk.items.filter((x) => x.status === 'matched');
    let ok = 0, fail = 0;
    setProgress({ done: 0, total: todo.length });
    for (const it of todo) {
      try { const f = await it.getBlob(); await adminUploadPhoto(it.employee.id, await fileToSquareJpeg(f), it.name, true); ok += 1; it.result = 'uploaded'; }
      catch { fail += 1; it.result = 'failed'; }
      setProgress({ done: ok + fail, total: todo.length });
    }
    setProgress(null); setBulk(null);
    setMsg({ tone: fail ? 'warning' : 'success', title: `Bulk upload finished: ${ok} uploaded${fail ? `, ${fail} failed` : ''}` });
    reload();
  };
  const downloadAllPhotos = async () => {
    const list = (data || []).filter((e) => e.photo);
    if (!list.length) return;
    const ctrl = new AbortController();
    zipAbort.current = ctrl;
    setZipResult(null); setMsg(null);
    setZipState({ done: 0, total: list.length, phase: 'preparing' });
    try {
      const r = await buildPhotosZip(list, { signal: ctrl.signal, onProgress: (p) => { if (!ctrl.signal.aborted) setZipState(p); } });
      if (r.cancelled || ctrl.signal.aborted) { setMsg({ tone: 'info', title: 'Photo ZIP download cancelled. Nothing was downloaded.' }); return; }
      downloadPhotosZip(r);
      setZipResult(r);
    } catch { setMsg({ code: 'export_failed' }); } finally { setZipState(null); zipAbort.current = null; }
  };

  const exportReport = async () => {
    setBusy(true);
    try { const master = await fetchMaster(); await saveReport(await buildPhotoReport({ master }), REPORT_FILES.photo); }
    catch { setMsg({ code: 'export_failed' }); } finally { setBusy(false); }
  };

  if (loading && !data) return <Spinner />;
  if (error) return <StatusAlert code={error} />;
  const counts = bulk ? bulk.items.reduce((a, x) => ({ ...a, [x.status]: (a[x.status] || 0) + 1 }), {}) : {};

  return (
    <div>
      <AdminTitle title="Employee Photos" Icon={Camera} actions={<>
        <button type="button" className="btn btn-secondary" onClick={exportReport} disabled={busy} data-testid="photo-report"><FileSpreadsheet className="h-4 w-4" aria-hidden="true" /> Photo status report</button>
        <button type="button" className="btn btn-secondary" onClick={downloadAllPhotos} disabled={busy || !!zipState || !withPhoto} data-testid="photos-zip"><Download className="h-4 w-4" aria-hidden="true" /> Download All Photos (ZIP)</button>
        {canWrite && <label className="btn btn-primary cursor-pointer"><FileArchive className="h-4 w-4" aria-hidden="true" /> Bulk upload (ZIP / images)
          <input type="file" multiple accept=".zip,image/jpeg,image/png,image/webp" className="sr-only" data-testid="bulk-input" onChange={(e) => { onBulkFiles([...e.target.files]); e.target.value = ''; }} /></label>}
      </>}>
        Photos are optional and stored privately (signed links expire after a few minutes). {withPhoto} of {total} active employees have a photo ({total ? Math.round((100 * withPhoto) / total) : 0}%).
      </AdminTitle>
      {msg && (msg.code ? <StatusAlert code={msg.code} className="mb-4" /> : <Alert tone={msg.tone} title={msg.title} className="mb-4" testId="photos-msg" />)}
      {zipState && (
        <div className="card mb-4 flex flex-col gap-3 p-4 sm:flex-row sm:items-center" role="status" aria-live="polite" data-testid="photos-zip-progress">
          <div className="flex-1">
            <p className="font-semibold text-ocean">{zipState.phase === 'packing' ? `Creating ZIP file${zipState.percent != null ? ` ${zipState.percent}%` : '…'}` : `Preparing ZIP ${zipState.done}/${zipState.total}…`}</p>
            <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-sky"><div className="h-full rounded-full bg-sea transition-all" style={{ width: `${zipState.total ? Math.round((100 * zipState.done) / zipState.total) : 0}%` }} /></div>
          </div>
          <button type="button" className="btn btn-secondary" onClick={() => zipAbort.current?.abort()} data-testid="photos-zip-cancel">Cancel</button>
        </div>
      )}
      {zipResult && !zipState && (zipResult.failed.length ? (
        <Alert tone="warning" title={`ZIP downloaded with ${zipResult.failed.length} photo(s) missing`} className="mb-4" testId="photos-zip-result">
          <p>{zipResult.ok} of {zipResult.total} photos were added. These photos could not be downloaded (they are also listed in missing_or_failed.txt inside the ZIP):</p>
          <ul className="mt-1 list-disc pl-5" data-testid="photos-zip-failed">{zipResult.failed.map((f) => <li key={f.employee.id}>{photoLabel(f.employee)}</li>)}</ul>
        </Alert>
      ) : (
        <Alert tone="success" title={`Downloaded ${zipResult.ok} photo(s) in Furoclav_Employee_Photos_2026.zip`} className="mb-4" testId="photos-zip-result" />
      ))}
      <div className="mb-4 flex flex-col gap-2 sm:flex-row">
        <label className="relative flex-1"><Search className="absolute left-3 top-3.5 h-5 w-5 text-ink/40" aria-hidden="true" /><input className="input pl-10" placeholder="Search code, name, region" value={q} onChange={(e) => { setQ(e.target.value); setPage(0); }} aria-label="Search" /></label>
        <select className="input sm:w-56" value={filter} onChange={(e) => { setFilter(e.target.value); setPage(0); }} aria-label="Filter" data-testid="photo-filter">
          <option value="all">All employees</option><option value="missing">Missing photo</option><option value="has">Has photo</option>
        </select>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4" data-testid="photo-grid">
        {visible.map((e) => (
          <div key={e.id} className="card flex items-center gap-3 p-3" data-testid={`photo-row-${e.designation}-${e.employee_code}`}>
            <div className="h-16 w-16 shrink-0 overflow-hidden rounded-xl border border-ocean/10">{e.photo && urls[e.photo.storage_path] ? <img src={urls[e.photo.storage_path]} alt="" className="h-full w-full object-cover" /> : <DefaultAvatar className="h-full w-full" />}</div>
            <div className="min-w-0 flex-1">
              <p className="truncate font-semibold">{e.full_name}</p>
              <p className="text-xs text-ink/60">{e.designation} · <span className="font-mono">{e.employee_code}</span> · {e.region_name}</p>
              <p className={`text-xs ${e.photo ? 'text-emerald-700' : 'text-amber-700'}`}>{e.photo ? `Photo · ${formatBST(e.photo.created_at)}` : 'No photo'}</p>
              {canWrite && (
                <div className="mt-1 flex gap-1">
                  <label className="btn btn-ghost min-h-0 cursor-pointer px-2 py-1 text-xs"><Upload className="h-3 w-3" aria-hidden="true" /> {e.photo ? 'Replace' : 'Upload'}
                    <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={busy} data-testid={`photo-upload-${e.designation}-${e.employee_code}`} onChange={(ev) => { uploadOne(e, ev.target.files?.[0]); ev.target.value = ''; }} /></label>
                  {e.photo && <button type="button" className="btn btn-ghost min-h-0 px-2 py-1 text-xs text-red-700" onClick={() => setConfirmRemove(e)} disabled={busy}><Trash2 className="h-3 w-3" aria-hidden="true" /> Remove</button>}
                </div>
              )}
            </div>
          </div>
        ))}
      </div>
      {rows.length > PAGE && (
        <div className="mt-4 flex items-center justify-center gap-2">
          <button type="button" className="btn btn-secondary" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>Previous</button>
          <span className="text-sm">Page {page + 1} of {Math.ceil(rows.length / PAGE)}</span>
          <button type="button" className="btn btn-secondary" disabled={(page + 1) * PAGE >= rows.length} onClick={() => setPage((p) => p + 1)}>Next</button>
        </div>
      )}
      <Modal open={!!bulk} onClose={() => !progress && setBulk(null)} title="Bulk photo upload — preview" wide
        footer={<><button type="button" className="btn btn-secondary" onClick={() => setBulk(null)} disabled={!!progress}>Cancel</button>
          <button type="button" className="btn btn-primary" onClick={runBulk} disabled={!!progress || !counts.matched} data-testid="bulk-confirm">{progress ? `Uploading ${progress.done}/${progress.total}…` : `Upload ${counts.matched || 0} matched photo(s)`}</button></>}>
        {bulk && (
          <div className="space-y-3">
            <p className="text-sm text-ink/70">Files are matched by file name: <span className="font-mono">PSO_47.jpg</span>, <span className="font-mono">DSM-13.png</span> or just the code (<span className="font-mono">47.jpg</span>) when the code belongs to only one person. Each photo is resized to 800×800 before upload; existing photos are replaced.</p>
            <p className="text-sm font-semibold" data-testid="bulk-summary">Matched {counts.matched || 0} · Ambiguous {counts.ambiguous || 0} · Unmatched {counts.unmatched || 0} · Duplicates {counts.duplicate || 0} · Invalid {counts.invalid || 0}</p>
            <div className="table-wrap max-h-[50vh]"><table className="table"><thead><tr><th>File</th><th>Result</th><th>Employee</th></tr></thead>
              <tbody>{bulk.items.map((x, i) => <tr key={i}><td className="font-mono text-xs">{x.name}</td><td><span className={`chip ${x.status === 'matched' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-900'}`}>{x.status}</span> <span className="text-xs text-ink/60">{x.note || ''}</span></td><td>{x.employee ? `${x.employee.designation} ${x.employee.employee_code} — ${x.employee.full_name}` : ''}</td></tr>)}</tbody></table></div>
          </div>
        )}
      </Modal>
      <Modal open={!!confirmRemove} onClose={() => setConfirmRemove(null)} title="Remove photo?"
        footer={<><button type="button" className="btn btn-secondary" onClick={() => setConfirmRemove(null)}>Cancel</button><button type="button" className="btn btn-danger" onClick={() => remove(confirmRemove)} disabled={busy}>Remove</button></>}>
        {confirmRemove && <p>The photo of <b>{confirmRemove.full_name}</b> will be deleted from storage.</p>}
      </Modal>
    </div>
  );
}
