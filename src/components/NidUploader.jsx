import { useEffect, useMemo, useRef, useState } from 'react';
import { Camera, CheckCircle2, FileUp, ImagePlus, RotateCcw, RotateCw, Trash2, UploadCloud, ZoomIn, Crop, RefreshCw, AlertTriangle } from 'lucide-react';
import { Alert, Spinner, StatusAlert } from './Ui';
import { canvasToJpeg, openImage, openPdf, qualityCheck, renderAdjusted, validateNidFile } from '../services/nid/image';

const NO_CROP = { l: 0, t: 0, r: 0, b: 0 };
const PRESETS = [
  ['Whole', NO_CROP], ['Top half', { l: 0, t: 0, r: 0, b: 0.5 }], ['Bottom half', { l: 0, t: 0.5, r: 0, b: 0 }],
  ['Left half', { l: 0, t: 0, r: 0.5, b: 0 }], ['Right half', { l: 0.5, t: 0, r: 0, b: 0 }],
];
const WARN_TEXT = {
  low_resolution: 'The image resolution is low — please make sure all text is readable.',
  blurry: 'The image looks blurry — please check that all text is sharp and readable.',
  too_dark: 'The image looks very dark — please check it is readable.',
  too_bright: 'The image looks very bright or washed out — please check it is readable.',
};

/** Source loader: image → bitmap; PDF → pages rendered on demand. */
async function loadSource(file, kind) {
  if (kind === 'pdf') {
    const pdf = await openPdf(file);
    const first = await pdf.renderPage(1);
    return { kind, file, pdf, numPages: pdf.numPages, pages: { 1: first } };
  }
  const img = await openImage(file);
  return { kind, file, image: img, numPages: 1 };
}
async function pageCanvas(src, n) {
  if (src.kind !== 'pdf') return src.image;
  if (!src.pages[n]) src.pages[n] = await src.pdf.renderPage(n);
  return src.pages[n];
}

/** Rotate / crop / zoom controls + live preview for ONE side. Calls onChange(adjusted canvas) */
export function Adjuster({ src, label, testId, initialCrop = NO_CROP, initialPage = 1, onChange }) {
  const [page, setPage] = useState(initialPage);
  const [rotation, setRotation] = useState(0);
  const [crop, setCrop] = useState(initialCrop);
  const [zoom, setZoom] = useState(1);
  const [showCrop, setShowCrop] = useState(initialCrop !== NO_CROP);
  const box = useRef(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    setBusy(true);
    (async () => {
      const source = await pageCanvas(src, page);
      if (!alive) return;
      const full = renderAdjusted(source, { rotation, crop });
      const preview = renderAdjusted(source, { rotation, crop }, 1100);
      preview.className = 'block w-full h-auto';
      preview.setAttribute('role', 'img');
      preview.setAttribute('aria-label', `${label} preview`);
      preview.dataset.testid = `${testId}-preview`;
      if (box.current) { box.current.replaceChildren(preview); }
      setBusy(false);
      onChange?.(full, { page, rotation, crop });
    })().catch(() => { if (alive) { setBusy(false); onChange?.(null, { error: 'nid_file_corrupted' }); } });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src, page, rotation, crop]);

  const setEdge = (k, v) => setCrop((c) => ({ ...c, [k]: Math.min(0.45, Math.max(0, v)) }));
  return (
    <div className="space-y-3" data-testid={testId}>
      {src.numPages > 1 && (
        <label className="flex items-center gap-2 text-sm font-medium text-ink">
          Page with the {label.toLowerCase()}:
          <select className="input w-auto py-1.5" value={page} onChange={(e) => setPage(Number(e.target.value))} data-testid={`${testId}-page`}>
            {Array.from({ length: src.numPages }, (_, i) => <option key={i + 1} value={i + 1}>Page {i + 1} of {src.numPages}</option>)}
          </select>
        </label>
      )}
      <div className="relative overflow-auto rounded-xl border border-ocean/15 bg-[repeating-conic-gradient(#f1f5f9_0_25%,#fff_0_50%)] bg-[length:16px_16px] max-h-[420px]">
        <div ref={box} style={{ width: `${zoom * 100}%` }} className="mx-auto" />
        {busy && <div className="absolute inset-0 flex items-center justify-center bg-white/60"><Spinner label="Preparing preview…" /></div>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn btn-secondary px-3 py-2 text-sm" onClick={() => setRotation((r) => (r + 270) % 360)} aria-label={`Rotate ${label} left`}><RotateCcw className="h-4 w-4" /> Rotate left</button>
        <button type="button" className="btn btn-secondary px-3 py-2 text-sm" onClick={() => setRotation((r) => (r + 90) % 360)} aria-label={`Rotate ${label} right`} data-testid={`${testId}-rotate`}><RotateCw className="h-4 w-4" /> Rotate right</button>
        <button type="button" className={`btn px-3 py-2 text-sm ${showCrop ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setShowCrop((v) => !v)} aria-expanded={showCrop}><Crop className="h-4 w-4" /> Crop</button>
        <label className="ml-auto flex items-center gap-2 text-sm text-ink/80"><ZoomIn className="h-4 w-4 text-sea" aria-hidden="true" /> Zoom
          <input type="range" min="1" max="3" step="0.25" value={zoom} onChange={(e) => setZoom(Number(e.target.value))} aria-label={`Zoom ${label} preview`} />
        </label>
      </div>
      {showCrop && (
        <div className="rounded-xl bg-sky/50 p-3 space-y-2">
          <div className="flex flex-wrap gap-1.5">
            {PRESETS.map(([name, c]) => (
              <button key={name} type="button" className="chip border border-sea/30 bg-white text-ocean hover:bg-sky" onClick={() => setCrop(c)} data-testid={`${testId}-crop-${name.toLowerCase().replace(' ', '-')}`}>{name}</button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs text-ink/80">
            {[['l', 'Trim left'], ['r', 'Trim right'], ['t', 'Trim top'], ['b', 'Trim bottom']].map(([k, t]) => (
              <label key={k} className="flex items-center gap-2">{t}
                <input type="range" min="0" max="0.45" step="0.01" value={crop[k]} onChange={(e) => setEdge(k, Number(e.target.value))} className="flex-1" aria-label={`${t} (${label})`} />
              </label>
            ))}
          </div>
          <p className="text-xs text-ink/60">Crop only removes the background around the card. Make sure the whole card stays visible.</p>
        </div>
      )}
    </div>
  );
}

function PickButtons({ id, onFile, disabled }) {
  const cam = useRef(null), gal = useRef(null), fil = useRef(null);
  const pick = (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onFile(f); };
  return (
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
      <input ref={cam} type="file" accept="image/*" capture="environment" className="sr-only" onChange={pick} tabIndex={-1} aria-hidden="true" />
      <input ref={gal} type="file" accept="image/jpeg,image/png" className="sr-only" onChange={pick} tabIndex={-1} aria-hidden="true" />
      <input ref={fil} type="file" accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf" className="sr-only" onChange={pick} data-testid={`${id}-file`} tabIndex={-1} aria-hidden="true" />
      <button type="button" className="btn btn-secondary" onClick={() => cam.current?.click()} disabled={disabled}><Camera className="h-5 w-5" /> Take Photo</button>
      <button type="button" className="btn btn-secondary" onClick={() => gal.current?.click()} disabled={disabled}><ImagePlus className="h-5 w-5" /> Gallery</button>
      <button type="button" className="btn btn-secondary" onClick={() => fil.current?.click()} disabled={disabled}><FileUp className="h-5 w-5" /> File (JPG/PNG/PDF)</button>
    </div>
  );
}

function Progress({ value, label }) {
  return (
    <div className="space-y-1" role="status" aria-live="polite">
      <div className="flex justify-between text-xs font-medium text-ocean"><span>{label}</span><span>{value}%</span></div>
      <div className="h-2.5 overflow-hidden rounded-full bg-sky" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={value}>
        <div className="h-full rounded-full bg-sea transition-all" style={{ width: `${value}%` }} />
      </div>
    </div>
  );
}

/**
 * One NID side: select (camera / gallery / file), adjust, validate, upload.
 * uploaded: server state for this side ({ uploaded_at } | null)
 * onSave({ original, normalized }, onProgress) → { status }
 */
export function NidSideUploader({ side, title, maxMb, uploaded, disabled, onSave, onRemove, testId }) {
  const [src, setSrc] = useState(null);
  const [err, setErr] = useState(null);
  const [loading, setLoading] = useState(false);
  const [adjusted, setAdjusted] = useState(null);
  const [check, setCheck] = useState(null);
  const [progress, setProgress] = useState(null);
  const [savedPreview, setSavedPreview] = useState(null);   // local object URL (this session only)
  useEffect(() => () => { if (savedPreview) URL.revokeObjectURL(savedPreview); }, [savedPreview]);

  const onFile = async (file) => {
    setErr(null); setCheck(null); setAdjusted(null); setLoading(true);
    try {
      const v = await validateNidFile(file, maxMb);
      if (!v.ok) { setErr(v.code); setSrc(null); return; }
      setSrc(await loadSource(file, v.kind));
    } catch (e) { setErr(e.code || 'nid_file_corrupted'); setSrc(null); } finally { setLoading(false); }
  };
  const onAdjusted = (canvas, meta) => {
    if (!canvas) { setErr(meta?.error || 'nid_file_corrupted'); setAdjusted(null); return; }
    setAdjusted(canvas);
    setCheck(qualityCheck(canvas));
  };
  const save = async () => {
    if (!adjusted || !check?.ok) return;
    setErr(null); setProgress(0);
    try {
      const normalized = await canvasToJpeg(adjusted);
      const r = await onSave({ original: src.file, normalized: new File([normalized], `${side}.jpg`, { type: 'image/jpeg' }) }, setProgress);
      if (r.status === 'ok') {
        setSavedPreview(URL.createObjectURL(normalized));
        src.pdf?.destroy?.();
        setSrc(null); setAdjusted(null); setCheck(null);
      } else setErr(r.status);
    } catch (e) { setErr(e.code || 'upload_failed'); } finally { setProgress(null); }
  };
  const remove = async () => {
    setErr(null);
    const r = await onRemove?.();
    if (r && r.status !== 'ok') setErr(r.status);
    else setSavedPreview(null);
  };
  const isUploaded = !!uploaded;

  return (
    <section className="card p-4 sm:p-5 space-y-4" aria-label={title} data-testid={testId}>
      <div className="flex items-start justify-between gap-3">
        <h3 className="font-display text-lg font-semibold text-ink">{title}</h3>
        {isUploaded
          ? <span className="chip bg-emerald-100 text-emerald-900" data-testid={`${testId}-status`}><CheckCircle2 className="h-4 w-4" /> Uploaded</span>
          : <span className="chip bg-slate-100 text-slate-700" data-testid={`${testId}-status`}>Not uploaded</span>}
      </div>

      {isUploaded && !src && (
        <div className="space-y-3">
          {savedPreview
            ? <img src={savedPreview} alt={`${title} — uploaded`} className="max-h-56 w-full rounded-xl border border-ocean/10 object-contain bg-sky/40" />
            : <Alert tone="success" title="Saved securely">This side is stored securely. For your privacy it cannot be viewed again here; upload a new file if you need to replace it.</Alert>}
          {!disabled && (
            <div className="flex flex-wrap gap-2">
              <PickButtons id={`${testId}-replace`} onFile={onFile} disabled={disabled} />
              {onRemove && <button type="button" className="btn btn-ghost text-red-700" onClick={remove} data-testid={`${testId}-remove`}><Trash2 className="h-4 w-4" /> Remove</button>}
            </div>
          )}
        </div>
      )}

      {!isUploaded && !src && !loading && <PickButtons id={testId} onFile={onFile} disabled={disabled} />}
      {loading && <Spinner label="Reading file…" />}

      {src && (
        <div className="space-y-3">
          <p className="text-sm text-ink/70 break-all">Selected: <span className="font-medium text-ink">{src.file.name}</span> ({(src.file.size / 1024 / 1024).toFixed(2)} MB{src.kind === 'pdf' ? `, PDF, ${src.numPages} page${src.numPages > 1 ? 's' : ''}` : ''})</p>
          <Adjuster src={src} label={title.replace('Upload ', '')} testId={`${testId}-adjust`} onChange={onAdjusted} />
          {check && check.ok && check.warnings.length === 0 && <p className="flex items-center gap-1.5 text-sm font-medium text-emerald-700" data-testid={`${testId}-valid`}><CheckCircle2 className="h-4 w-4" /> File is valid and ready to save.</p>}
          {check && check.ok && check.warnings.map((w) => <p key={w} className="flex items-center gap-1.5 text-sm text-amber-800"><AlertTriangle className="h-4 w-4" /> {WARN_TEXT[w]}</p>)}
          {check && !check.ok && <StatusAlert code={check.code} />}
          {progress !== null && <Progress value={progress} label="Uploading…" />}
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-primary" onClick={save} disabled={!check?.ok || progress !== null} data-testid={`${testId}-save`}>
              <UploadCloud className="h-5 w-5" /> Save {side === 'front' ? 'Front' : 'Back'} Side
            </button>
            <PickButtons id={`${testId}-change`} onFile={onFile} disabled={progress !== null} />
            <button type="button" className="btn btn-ghost" onClick={() => { src.pdf?.destroy?.(); setSrc(null); setAdjusted(null); setCheck(null); }} disabled={progress !== null}><Trash2 className="h-4 w-4" /> Remove selection</button>
          </div>
        </div>
      )}
      {err && <StatusAlert code={err} />}
    </section>
  );
}

/** One PDF with both sides: the employee picks the page/area for each side. */
export function NidCombinedPdf({ maxMb, disabled, onSave, testId = 'nid-combined' }) {
  const [src, setSrc] = useState(null);
  const [err, setErr] = useState(null);
  const [front, setFront] = useState(null);
  const [back, setBack] = useState(null);
  const [confirm, setConfirm] = useState(false);
  const [progress, setProgress] = useState(null);
  const [done, setDone] = useState(false);
  const fileRef = useRef(null);

  const onFile = async (file) => {
    setErr(null); setFront(null); setBack(null); setConfirm(false); setDone(false);
    try {
      const v = await validateNidFile(file, maxMb);
      if (!v.ok) { setErr(v.code); return; }
      if (v.kind !== 'pdf') { setErr('combined_pdf_required'); return; }
      setSrc(await loadSource(file, 'pdf'));
    } catch (e) { setErr(e.code || 'nid_file_corrupted'); }
  };
  const fc = useMemo(() => front && qualityCheck(front), [front]);
  const bc = useMemo(() => back && qualityCheck(back), [back]);
  const ready = fc?.ok && bc?.ok && confirm;
  const save = async () => {
    setErr(null); setProgress(0);
    try {
      const [fj, bj] = await Promise.all([canvasToJpeg(front), canvasToJpeg(back)]);
      const r = await onSave({
        original: src.file,
        normalized_front: new File([fj], 'front.jpg', { type: 'image/jpeg' }),
        normalized_back: new File([bj], 'back.jpg', { type: 'image/jpeg' }),
      }, setProgress);
      if (r.status === 'ok') { src.pdf?.destroy?.(); setSrc(null); setDone(true); } else setErr(r.status);
    } catch (e) { setErr(e.code || 'upload_failed'); } finally { setProgress(null); }
  };
  const twoPages = src && src.numPages >= 2;
  return (
    <section className="card p-4 sm:p-5 space-y-4" data-testid={testId}>
      <div>
        <h3 className="font-display text-lg font-semibold text-ink">Alternative: one PDF with both sides</h3>
        <p className="mt-1 text-sm text-ink/70">If you have a single PDF that contains both the front and back of your NID, upload it here and choose which page (or which part of the page) shows each side.</p>
      </div>
      <input ref={fileRef} type="file" accept=".pdf,application/pdf" className="sr-only" data-testid={`${testId}-file`} tabIndex={-1} aria-hidden="true"
             onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onFile(f); }} />
      {!src && <button type="button" className="btn btn-secondary" onClick={() => fileRef.current?.click()} disabled={disabled}><FileUp className="h-5 w-5" /> Choose combined PDF</button>}
      {done && <Alert tone="success" title="Combined PDF saved" testId={`${testId}-saved`}>Front and back sides were taken from your PDF and saved securely.</Alert>}
      {src && (
        <div className="space-y-4">
          <p className="text-sm text-ink/70 break-all">Selected: <span className="font-medium text-ink">{src.file.name}</span> — {src.numPages} page{src.numPages > 1 ? 's' : ''}</p>
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="space-y-2">
              <h4 className="font-semibold text-ocean">NID – Front Side</h4>
              <Adjuster src={src} label="Front side" testId={`${testId}-front`} initialPage={1} initialCrop={twoPages ? NO_CROP : PRESETS[1][1]} onChange={(c) => setFront(c)} />
            </div>
            <div className="space-y-2">
              <h4 className="font-semibold text-ocean">NID – Back Side</h4>
              <Adjuster src={src} label="Back side" testId={`${testId}-back`} initialPage={twoPages ? 2 : 1} initialCrop={twoPages ? NO_CROP : PRESETS[2][1]} onChange={(c) => setBack(c)} />
            </div>
          </div>
          {(fc && !fc.ok) && <StatusAlert code={fc.code} />}
          {(bc && !bc.ok) && <StatusAlert code={bc.code} />}
          <label className="flex items-start gap-2 rounded-xl bg-sky/50 p-3 text-sm text-ink">
            <input type="checkbox" className="mt-0.5 h-4 w-4" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} data-testid={`${testId}-confirm`} />
            I confirm that both the front side and the back side of my NID are included and readable.
          </label>
          {progress !== null && <Progress value={progress} label="Uploading…" />}
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-primary" disabled={!ready || progress !== null} onClick={save} data-testid={`${testId}-save`}><UploadCloud className="h-5 w-5" /> Save Both Sides from PDF</button>
            <button type="button" className="btn btn-ghost" onClick={() => { src.pdf?.destroy?.(); setSrc(null); }} disabled={progress !== null}><RefreshCw className="h-4 w-4" /> Choose another PDF</button>
          </div>
        </div>
      )}
      {err && <StatusAlert code={err} />}
    </section>
  );
}
