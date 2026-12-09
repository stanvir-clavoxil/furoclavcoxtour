import { useCallback, useEffect, useState } from 'react';
import { ExternalLink, RotateCw, ShieldAlert, ZoomIn } from 'lucide-react';
import { useAdmin } from '../../../components/ProtectedRoute';
import { NidCombinedPdf, NidSideUploader } from '../../../components/NidUploader';
import { Alert, Modal, Spinner } from '../../../components/Ui';
import { DEFAULT_ASSETS } from '../../../config';
import {
  NID_STATUS, STATUS_TONE, VERIFICATION_STATUS, adminNidList, adminNidLog, adminNidSettings, adminNidSign, adminNidUpload,
} from '../../../services/hotelNidService';
import { combinedJpgName, fetchOne, individualPdfName, loadLogo, renderCombinedJpg, singlePdf } from '../../../services/nid/exporter';
import { downloadBlob } from '../../../utils/download';
import { useSettings } from '../../../utils/useSettings';

/** Only admins with hotel permission (super admin or explicit grant) see NID pages. */
export function HotelGuard({ children, level = 'view' }) {
  const { hotel } = useAdmin();
  if (!hotel?.[level]) {
    return (
      <div className="card mx-auto max-w-lg p-8 text-center" data-testid="hotel-unauthorized">
        <ShieldAlert className="mx-auto h-10 w-10 text-red-600" aria-hidden="true" />
        <h1 className="mt-3 font-display text-xl font-semibold">No Hotel Booking (NID) permission</h1>
        <p className="mt-2 text-ink/70">NID documents are restricted. A Super Admin can grant access under Hotel NID Settings.</p>
      </div>
    );
  }
  return children;
}

export function StatusChip({ status, testId }) {
  return <span className={`chip whitespace-nowrap ${STATUS_TONE[status] || ''}`} data-testid={testId}>{NID_STATUS[status] || status}</span>;
}
export const verificationLabel = (v) => VERIFICATION_STATUS[v] || v;

export function useLogoUrl() {
  const s = useSettings();
  return s.assets?.logo || DEFAULT_ASSETS.logo;
}

/** Employee rows + settings, refreshed on demand. */
export function useNidData() {
  const [rows, setRows] = useState(null);
  const [settings, setSettings] = useState(null);
  const [error, setError] = useState(null);
  const load = useCallback(async () => {
    setError(null);
    try {
      const [r, s] = await Promise.all([adminNidList(), adminNidSettings()]);
      setRows(r); setSettings(s);
    } catch (e) { setError(e.code || 'unknown'); }
  }, []);
  useEffect(() => { load(); }, [load]);
  return { rows, settings, error, reload: load };
}

/** View front / back / both with zoom + rotate (view only — the stored file is never changed). */
export function NidViewer({ employee, mode = 'both', onClose }) {
  const [docs, setDocs] = useState(null);
  const [err, setErr] = useState(null);
  const [zoom, setZoom] = useState(1);
  const [rot, setRot] = useState({ front: 0, back: 0 });
  useEffect(() => {
    if (!employee) return;
    setDocs(null); setErr(null); setZoom(1); setRot({ front: 0, back: 0 });
    adminNidSign([employee.employee_id], { purpose: 'view', originals: true })
      .then((d) => setDocs(d[employee.employee_id] || {}))
      .catch((e) => setErr(e.code || 'unknown'));
  }, [employee]);
  const sides = mode === 'both' ? ['front', 'back'] : [mode];
  if (!employee) return null;
  return (
    <Modal open={!!employee} onClose={onClose} wide title={employee ? `${employee.employee_code} — ${employee.full_name}` : ''} labelledBy="nid-viewer-title">
      {err && <Alert tone="error" title="Could not load documents">{err === 'not_authorized' ? 'You do not have permission.' : 'Please try again.'}</Alert>}
      {!docs && !err && <Spinner label="Loading secure preview…" />}
      {docs && (
        <div className="space-y-3" data-testid="nid-viewer">
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <label className="flex items-center gap-2"><ZoomIn className="h-4 w-4 text-sea" /> Zoom
              <input type="range" min="1" max="4" step="0.25" value={zoom} onChange={(e) => setZoom(Number(e.target.value))} aria-label="Zoom" />
            </label>
            <span className="text-xs text-ink/60">Secure links expire in 2 minutes. Viewing is logged.</span>
          </div>
          <div className={`grid gap-4 ${sides.length === 2 ? 'md:grid-cols-2' : ''}`}>
            {sides.map((side) => {
              const d = docs[side];
              const orig = docs[`${side}_original`];
              return (
                <figure key={side} className="space-y-2">
                  <figcaption className="flex items-center justify-between gap-2 font-semibold text-ocean">
                    NID – {side === 'front' ? 'FRONT' : 'BACK'} SIDE
                    {d?.url && <button type="button" className="btn btn-ghost px-2 py-1 text-xs" onClick={() => setRot((r) => ({ ...r, [side]: (r[side] + 90) % 360 }))}><RotateCw className="h-4 w-4" /> Rotate view</button>}
                  </figcaption>
                  <div className="max-h-[60vh] overflow-auto rounded-xl border border-ocean/15 bg-sky/30 p-2">
                    {d?.url
                      ? <img src={d.url} alt={`NID ${side} side of ${employee?.full_name || "employee"}`} data-testid={`viewer-${side}`} style={{ width: `${zoom * 100}%`, transform: `rotate(${rot[side]}deg)` }} className="mx-auto block h-auto max-w-none transition-transform" />
                      : <p className="p-8 text-center text-ink/60">Not submitted</p>}
                  </div>
                  {orig?.url && <a href={orig.url} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 text-xs font-medium text-sea underline"><ExternalLink className="h-3.5 w-3.5" /> Open original file ({orig.mime_type === 'application/pdf' ? 'PDF' : 'image'})</a>}
                </figure>
              );
            })}
          </div>
          {docs.combined_pdf?.url && <a href={docs.combined_pdf.url} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 text-sm font-medium text-sea underline"><ExternalLink className="h-4 w-4" /> Open the original combined PDF</a>}
        </div>
      )}
    </Modal>
  );
}

/** Generated single-employee PDF / combined JPG (preview or download). */
export async function buildSingle(employee, kind, logoUrl) {
  const d = await fetchOne(employee.employee_id);
  const logo = await loadLogo(logoUrl);
  if (kind === 'pdf') return { blob: await singlePdf(employee, d.front, d.back, logo), name: individualPdfName(employee), missing: !d.front || !d.back };
  const bytes = await renderCombinedJpg(employee, d.front, d.back, logo, 0.92);
  return { blob: new Blob([bytes], { type: 'image/jpeg' }), name: combinedJpgName(employee), missing: !d.front || !d.back };
}
export async function downloadSingle(employee, kind, logoUrl) {
  const r = await buildSingle(employee, kind, logoUrl);
  downloadBlob(r.blob, r.name);
  adminNidLog(employee.employee_id, kind === 'pdf' ? 'nid_downloaded_pdf' : 'nid_downloaded_jpg', { file: r.name });
  return r;
}

export function PdfPreview({ employee, logoUrl, onClose }) {
  const [url, setUrl] = useState(null);
  const [err, setErr] = useState(null);
  useEffect(() => {
    if (!employee) return undefined;
    let u = null;
    setUrl(null); setErr(null);
    buildSingle(employee, 'pdf', logoUrl).then((r) => { u = URL.createObjectURL(r.blob); setUrl(u); adminNidLog(employee.employee_id, 'nid_pdf_previewed', null); })
      .catch((e) => setErr(e.code || 'unknown'));
    return () => { if (u) URL.revokeObjectURL(u); };
  }, [employee, logoUrl]);
  return (
    <Modal open={!!employee} onClose={onClose} wide title={employee ? `Generated PDF — ${employee.employee_code} ${employee.full_name}` : ''} labelledBy="nid-pdf-title">
      {err && <Alert tone="error" title="Could not generate the PDF" />}
      {!url && !err && <Spinner label="Generating PDF…" />}
      {url && <iframe title="Generated NID PDF" src={url} className="h-[70vh] w-full rounded-xl border border-ocean/10" data-testid="nid-pdf-preview" />}
    </Modal>
  );
}

/** Upload on behalf of an employee / replace one side (manage permission). */
export function AdminUploadModal({ employee, mode = 'both', maxMb = 10, onClose, onDone }) {
  const [state, setState] = useState(null);
  const [fresh, setFresh] = useState({});
  useEffect(() => { setFresh({}); setState(employee ? { front: employee.front_uploaded_at ? { uploaded_at: employee.front_uploaded_at } : null, back: employee.back_uploaded_at ? { uploaded_at: employee.back_uploaded_at } : null } : null); }, [employee]);
  if (!employee) return null;
  const save = (side) => async (files, onProgress) => {
    const r = await adminNidUpload(employee.employee_id, side, files, onProgress);
    if (r.status === 'ok') {
      setState({ front: r.nid?.front || null, back: r.nid?.back || null });
      setFresh((f) => ({ ...f, [side]: true }));
      onDone?.();
    }
    return r;
  };
  const title = mode === 'front' ? 'Replace Front Side' : mode === 'back' ? 'Replace Back Side' : 'Upload on Behalf of Employee';
  return (
    <Modal open onClose={onClose} wide title={`${title} — ${employee.employee_code} ${employee.full_name}`} labelledBy="nid-admin-upload-title">
      <div className="space-y-4" data-testid="admin-nid-upload">
        <p className="text-sm text-ink/70">Uploads are validated exactly like employee uploads. When both sides are on file the submission is completed automatically{employee.submission_status === 'verified' ? ' (verification will need to be repeated)' : ''}. Replaced files are deleted.</p>
        <div className={`grid gap-4 ${mode === 'both' ? 'lg:grid-cols-2' : ''}`}>
          {(mode === 'both' || mode === 'front') && <NidSideUploader side="front" title="Upload Front Side" testId="admin-front" maxMb={maxMb} uploaded={mode === 'front' && !fresh.front ? null : state?.front} onSave={save('front')} />}
          {(mode === 'both' || mode === 'back') && <NidSideUploader side="back" title="Upload Back Side" testId="admin-back" maxMb={maxMb} uploaded={mode === 'back' && !fresh.back ? null : state?.back} onSave={save('back')} />}
        </div>
        {mode === 'both' && <NidCombinedPdf maxMb={maxMb} onSave={save('combined')} testId="admin-combined" />}
      </div>
    </Modal>
  );
}
