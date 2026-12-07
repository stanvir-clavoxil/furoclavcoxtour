import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera, Download, FlipHorizontal2, ImagePlus, Maximize, Minimize, RefreshCcw, RotateCcw, RotateCw,
  Share2, Trash2, Upload, ZoomIn, ZoomOut, ExternalLink, ShieldCheck, Move,
} from 'lucide-react';
import {
  canvasToBlob, clampToCover, containScale, coverCropWindow, coverScale, initialState, loadFrame, loadPhoto,
  renderComposite, validatePhotoFile,
} from '../services/imageService';
import { trackEvent } from '../services/analyticsService';
import { canShareFiles, downloadBlob, openBlobInNewTab, shareBlob } from '../utils/download';
import { MAX_UPLOAD_MB } from '../config';
import { Alert, AssetPlaceholder, Spinner, StatusAlert } from './Ui';

const BACKGROUNDS = [
  { id: 'white', color: '#ffffff', label: 'White' },
  { id: 'sky', color: '#E3F5FC', label: 'Sky' },
  { id: 'sand', color: '#F5E5C8', label: 'Sand' },
  { id: 'ocean', color: '#005578', label: 'Ocean' },
];

const FB_DESKTOP = 851 / 315;   // Facebook cover on desktop
const FB_MOBILE = 640 / 360;    // Facebook cover on phones (centre crop)

/**
 * Shared editor for both generators.
 * props:
 *  kind: 'profile' | 'timeline'
 *  frameUrl, filenameBase, analyticsEvent
 *  getOutputs(frame) -> [{ id, label, w, h, content? }]
 */
export default function ImageEditor({ kind, frameUrl, filenameBase, analyticsEvent, getOutputs, defaultOutput }) {
  const [frameState, setFrameState] = useState({ status: 'loading' });
  const [photo, setPhoto] = useState(null);
  const [t, setT] = useState(null);
  const [bg, setBg] = useState(BACKGROUNDS[0].color);
  const [outputId, setOutputId] = useState(defaultOutput);
  const [format, setFormat] = useState('png');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [lastExport, setLastExport] = useState(null);
  const [dragOver, setDragOver] = useState(false);

  const previewRef = useRef(null);
  const fbRef = useRef(null);
  const mobRef = useRef(null);
  const fileRef = useRef(null);
  const camRef = useRef(null);
  const tRef = useRef(t);
  tRef.current = t;
  const pointers = useRef(new Map());

  const frame = frameState.status === 'ready' ? frameState.frame : null;

  // ---- load + validate the approved frame ----
  useEffect(() => {
    let alive = true;
    setFrameState({ status: 'loading' });
    loadFrame(frameUrl)
      .then((f) => alive && setFrameState({ status: 'ready', frame: f }))
      .catch((e) => alive && setFrameState({ status: 'error', code: e.code || 'missing_frame' }));
    return () => { alive = false; };
  }, [frameUrl]);

  const outputs = useMemo(() => (frame ? getOutputs(frame) : []), [frame, getOutputs]);
  const output = outputs.find((o) => o.id === outputId) || outputs[0];

  // ---- constraints ----
  const constrain = useCallback((s) => {
    if (!s || !photo || !frame) return s;
    let n = { ...s, rotation: (s.quarter || 0) * 90 + (s.fine || 0) };
    const cover = coverScale(photo, frame.hole, n.rotation);
    const max = cover * 10;
    const min = n.lock ? cover : Math.min(cover, containScale(photo, frame.hole, n.rotation)) * 0.5;
    n.scale = Math.min(max, Math.max(min, n.scale));
    if (n.lock) n = clampToCover(n, photo, frame.hole);
    return n;
  }, [photo, frame]);

  const update = useCallback((fn) => setT((prev) => constrain(fn(prev))), [constrain]);

  // ---- draw preview ----
  useEffect(() => {
    if (!frame) return undefined;
    const id = requestAnimationFrame(() => {
      const c = previewRef.current;
      if (!c) return;
      const pw = Math.min(frame.width, 1200);
      const ph = Math.round((pw * frame.height) / frame.width);
      renderComposite(c, { frame, photo, state: t, background: bg, outW: pw, outH: ph });

      if (kind === 'profile' && fbRef.current) {
        renderComposite(fbRef.current, { frame, photo, state: t, background: bg, outW: 240, outH: Math.round((240 * frame.height) / frame.width) });
      }
      if (kind === 'timeline' && output && fbRef.current && mobRef.current) {
        const s = 900 / output.w;
        const tmp = document.createElement('canvas');
        renderComposite(tmp, { frame, photo, state: t, background: bg, outW: Math.round(output.w * s), outH: Math.round(output.h * s), content: scaleBox(output.content || { x: 0, y: 0, w: output.w, h: output.h }, s) });
        drawCrop(fbRef.current, tmp, FB_DESKTOP, 560);
        drawCrop(mobRef.current, tmp, FB_MOBILE, 320);
      }
    });
    return () => cancelAnimationFrame(id);
  }, [frame, photo, t, bg, kind, output]);

  // ---- photo selection ----
  const onFiles = useCallback(async (files) => {
    const file = files && files[0];
    if (!file) return;
    setError(null);
    const v = validatePhotoFile(file);
    if (v) { setError(v); return; }
    setBusy(true);
    try {
      const p = await loadPhoto(file);
      setPhoto((old) => { if (old?.url) URL.revokeObjectURL(old.url); return p; });
      if (frame) setT({ ...initialState(p, frame.hole, 'fill'), quarter: 0, fine: 0 });
      setLastExport(null);
    } catch (e) {
      setError(e.code || 'image_decode');
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
      if (camRef.current) camRef.current.value = '';
    }
  }, [frame]);

  const removePhoto = () => {
    if (photo?.url) URL.revokeObjectURL(photo.url);
    setPhoto(null); setT(null); setLastExport(null);
  };

  // ---- controls ----
  const zoom = (f, cx, cy) => update((s) => {
    if (!s) return s;
    const nx = cx ?? s.cx, ny = cy ?? s.cy;
    return { ...s, scale: s.scale * f, cx: nx + (s.cx - nx) * f, cy: ny + (s.cy - ny) * f };
  });
  const rotate = (dir) => update((s) => s && ({ ...s, quarter: ((s.quarter || 0) + dir + 4) % 4 }));
  const flip = () => update((s) => s && ({ ...s, flipH: !s.flipH }));
  const fill = () => update((s) => s && ({ ...s, lock: true, scale: coverScale(photo, frame.hole, (s.quarter || 0) * 90 + (s.fine || 0)), cx: frame.hole.x + frame.hole.w / 2, cy: frame.hole.y + frame.hole.h / 2 }));
  const fit = () => update((s) => s && ({ ...s, lock: false, scale: containScale(photo, frame.hole, (s.quarter || 0) * 90 + (s.fine || 0)), cx: frame.hole.x + frame.hole.w / 2, cy: frame.hole.y + frame.hole.h / 2 }));
  const reset = () => photo && frame && setT(constrain({ ...initialState(photo, frame.hole, 'fill'), quarter: 0, fine: 0 }));
  const nudge = (dx, dy) => update((s) => s && ({ ...s, cx: s.cx + dx, cy: s.cy + dy }));

  // ---- pointer / touch gestures on the preview ----
  const toFrame = (clientX, clientY) => {
    const r = previewRef.current.getBoundingClientRect();
    const f = frame.width / r.width;
    return { x: (clientX - r.left) * f, y: (clientY - r.top) * f, f };
  };
  const onPointerDown = (e) => {
    if (!photo) return;
    previewRef.current.setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  };
  const onPointerMove = (e) => {
    if (!photo || !pointers.current.has(e.pointerId)) return;
    const prev = pointers.current.get(e.pointerId);
    const pts = [...pointers.current.entries()];
    if (pts.length === 1) {
      const { f } = toFrame(e.clientX, e.clientY);
      const dx = (e.clientX - prev.x) * f, dy = (e.clientY - prev.y) * f;
      pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      update((s) => s && ({ ...s, cx: s.cx + dx, cy: s.cy + dy }));
    } else if (pts.length >= 2) {
      const other = pts.find(([id]) => id !== e.pointerId)[1];
      const before = Math.hypot(prev.x - other.x, prev.y - other.y);
      const after = Math.hypot(e.clientX - other.x, e.clientY - other.y);
      pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const mid = toFrame((e.clientX + other.x) / 2, (e.clientY + other.y) / 2);
      const midPrev = toFrame((prev.x + other.x) / 2, (prev.y + other.y) / 2);
      if (before > 0) {
        const f = after / before;
        update((s) => s && ({ ...s, scale: s.scale * f, cx: mid.x + (s.cx - mid.x) * f + (mid.x - midPrev.x), cy: mid.y + (s.cy - mid.y) * f + (mid.y - midPrev.y) }));
      }
    }
  };
  const onPointerUp = (e) => { pointers.current.delete(e.pointerId); };
  useEffect(() => {
    const c = previewRef.current;
    if (!c) return undefined;
    const onWheel = (e) => {
      if (!tRef.current) return;
      e.preventDefault();
      const p = toFrame(e.clientX, e.clientY);
      zoom(Math.exp(-e.deltaY * 0.0015), p.x, p.y);
    };
    c.addEventListener('wheel', onWheel, { passive: false });
    return () => c.removeEventListener('wheel', onWheel);
  });
  const onKeyDown = (e) => {
    if (!photo) return;
    const step = e.shiftKey ? 50 : 10;
    const map = {
      ArrowLeft: () => nudge(-step, 0), ArrowRight: () => nudge(step, 0), ArrowUp: () => nudge(0, -step), ArrowDown: () => nudge(0, step),
      '+': () => zoom(1.1), '=': () => zoom(1.1), '-': () => zoom(1 / 1.1), r: () => rotate(1), R: () => rotate(-1), f: flip,
    };
    if (map[e.key]) { e.preventDefault(); map[e.key](); }
  };

  // ---- export ----
  const exportImage = async () => {
    if (!frame || !photo || !output) return;
    setBusy(true); setError(null);
    try {
      const c = document.createElement('canvas');
      renderComposite(c, { frame, photo, state: t, background: bg, outW: output.w, outH: output.h, content: output.content });
      const type = format === 'jpg' ? 'image/jpeg' : 'image/png';
      const blob = await canvasToBlob(c, type, 0.95);
      const filename = `${filenameBase}${output.suffix || ''}.${format === 'jpg' ? 'jpg' : 'png'}`;
      downloadBlob(blob, filename);
      setLastExport({ blob, filename, w: output.w, h: output.h, canShare: canShareFiles(blob, filename) });
      trackEvent(analyticsEvent);
    } catch {
      setError('export_failed');
    } finally {
      setBusy(false);
    }
  };

  // ---- crop warnings (timeline) ----
  const cropInfo = useMemo(() => {
    if (kind !== 'timeline' || !frame || !output) return null;
    const content = output.content || { x: 0, y: 0, w: output.w, h: output.h };
    const k = content.w / frame.width;
    const hole = { x: content.x + frame.hole.x * k, y: content.y + frame.hole.y * k, w: frame.hole.w * k, h: frame.hole.h * k };
    const res = {};
    for (const [name, aspect] of [['desktop', FB_DESKTOP], ['mobile', FB_MOBILE]]) {
      const win = coverCropWindow(output.w, output.h, aspect);
      const hiddenArt = 1 - (win.w * win.h) / (output.w * output.h);
      const visHoleW = Math.max(0, Math.min(hole.x + hole.w, win.x + win.w) - Math.max(hole.x, win.x));
      const visHoleH = Math.max(0, Math.min(hole.y + hole.h, win.y + win.h) - Math.max(hole.y, win.y));
      const holeHidden = 1 - (visHoleW * visHoleH) / (hole.w * hole.h);
      res[name] = { hiddenArt, holeHidden };
    }
    return res;
  }, [kind, frame, output]);

  // ---------------------------------------------------------------- render
  if (frameState.status === 'loading') {
    return <div className="card p-10 flex justify-center"><Spinner label="Loading the approved frame…" /></div>;
  }
  if (frameState.status === 'error') {
    return (
      <div className="card p-6 sm:p-8 space-y-4" data-testid="frame-error">
        <StatusAlert code={frameState.code} />
        <AssetPlaceholder label={frameState.code === 'frame_no_alpha' ? 'Frame file has no transparency' : 'Approved frame coming soon'}
                          aspect={kind === 'profile' ? 'aspect-square max-w-sm mx-auto' : 'aspect-[3/1]'} />
        <p className="text-sm text-ink/70">Photo upload is disabled until the approved campaign frame is available.</p>
      </div>
    );
  }

  const isProfile = kind === 'profile';
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
      {/* ---------- preview + gestures ---------- */}
      <section aria-label="Live preview" className="card p-3 sm:p-5">
        <div
          className={`relative mx-auto overflow-hidden rounded-xl checker ${isProfile ? 'max-w-[560px]' : ''} ${dragOver ? 'ring-4 ring-turq/60' : ''}`}
          onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => { e.preventDefault(); setDragOver(false); onFiles(e.dataTransfer.files); }}
        >
          <canvas
            ref={previewRef}
            data-testid="preview-canvas"
            data-scale={t ? t.scale.toFixed(4) : ''}
            data-cx={t ? t.cx.toFixed(1) : ''}
            data-cy={t ? t.cy.toFixed(1) : ''}
            data-rotation={t ? String((t.quarter || 0) * 90 + (t.fine || 0)) : ''}
            data-flip={t ? String(!!t.flipH) : ''}
            data-lock={t ? String(!!t.lock) : ''}
            tabIndex={photo ? 0 : -1}
            role="img"
            aria-label={photo ? 'Preview: your photo behind the approved frame. Drag to move, pinch or scroll to zoom, arrow keys to nudge.' : 'Preview of the approved frame'}
            onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}
            onKeyDown={onKeyDown}
            className={`block h-auto w-full ${photo ? 'cursor-grab active:cursor-grabbing touch-none-important' : ''}`}
            style={{ touchAction: photo ? 'none' : 'auto' }}
          />
          {!photo && (
            <div className="absolute inset-0 flex items-center justify-center p-4">
              <button type="button" onClick={() => fileRef.current?.click()} className="btn btn-primary shadow-lg" data-testid="upload-cta">
                <ImagePlus className="h-5 w-5" aria-hidden="true" /> Upload your photo
              </button>
            </div>
          )}
          {busy && <div className="absolute inset-0 flex items-center justify-center bg-white/60"><Spinner label="Working…" /></div>}
        </div>
        {photo && (
          <p className="mt-3 flex items-center justify-center gap-2 text-xs text-ink/60">
            <Move className="h-4 w-4" aria-hidden="true" /> Drag to reposition · pinch or scroll to zoom · the frame stays locked
          </p>
        )}
        <p className="mt-2 flex items-center justify-center gap-2 text-xs text-emerald-700">
          <ShieldCheck className="h-4 w-4" aria-hidden="true" /> Your photo stays on this device. Nothing is uploaded.
        </p>
      </section>

      {/* ---------- controls ---------- */}
      <section aria-label="Photo controls" className="space-y-5">
        <div className="card p-5 space-y-3">
          <h2 className="font-display text-lg font-semibold">1. Choose your photo</h2>
          <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp" className="sr-only"
                 id={`${kind}-file`} data-testid="photo-input" onChange={(e) => onFiles(e.target.files)} />
          <input ref={camRef} type="file" accept="image/*" capture="user" className="sr-only" id={`${kind}-camera`}
                 onChange={(e) => onFiles(e.target.files)} />
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className="btn btn-primary" onClick={() => fileRef.current?.click()} data-testid="choose-photo">
              <Upload className="h-4 w-4" aria-hidden="true" /> {photo ? 'Replace photo' : 'Choose photo'}
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => camRef.current?.click()}>
              <Camera className="h-4 w-4" aria-hidden="true" /> Camera
            </button>
          </div>
          <p className="text-xs text-ink/60">JPG, JPEG, PNG or WEBP · up to {MAX_UPLOAD_MB} MB. Your face and photo are never altered.</p>
          {error && <StatusAlert code={error} />}
          {photo && (
            <button type="button" className="btn btn-ghost w-full text-red-700 hover:bg-red-50" onClick={removePhoto} data-testid="remove-photo">
              <Trash2 className="h-4 w-4" aria-hidden="true" /> Remove photo
            </button>
          )}
        </div>

        <div className={`card p-5 space-y-4 ${photo ? '' : 'opacity-60'}`} aria-disabled={!photo}>
          <h2 className="font-display text-lg font-semibold">2. Adjust</h2>
          <div className="grid grid-cols-4 gap-2">
            <button type="button" className="btn-icon w-full" disabled={!photo} onClick={() => zoom(1.1)} aria-label="Zoom in" data-testid="zoom-in"><ZoomIn className="h-5 w-5" /></button>
            <button type="button" className="btn-icon w-full" disabled={!photo} onClick={() => zoom(1 / 1.1)} aria-label="Zoom out" data-testid="zoom-out"><ZoomOut className="h-5 w-5" /></button>
            <button type="button" className="btn-icon w-full" disabled={!photo} onClick={() => rotate(-1)} aria-label="Rotate anticlockwise" data-testid="rotate-ccw"><RotateCcw className="h-5 w-5" /></button>
            <button type="button" className="btn-icon w-full" disabled={!photo} onClick={() => rotate(1)} aria-label="Rotate clockwise" data-testid="rotate-cw"><RotateCw className="h-5 w-5" /></button>
            <button type="button" className="btn-icon w-full" disabled={!photo} onClick={flip} aria-label="Flip horizontally" data-testid="flip"><FlipHorizontal2 className="h-5 w-5" /></button>
            <button type="button" className="btn-icon w-full" disabled={!photo} onClick={fit} aria-label="Fit to frame (whole photo visible)" data-testid="fit"><Minimize className="h-5 w-5" /></button>
            <button type="button" className="btn-icon w-full" disabled={!photo} onClick={fill} aria-label="Fill frame (no empty space)" data-testid="fill"><Maximize className="h-5 w-5" /></button>
            <button type="button" className="btn-icon w-full" disabled={!photo} onClick={reset} aria-label="Reset position" data-testid="reset"><RefreshCcw className="h-5 w-5" /></button>
          </div>
          <div className="grid grid-cols-4 gap-2 text-center text-[11px] text-ink/60 -mt-2" aria-hidden="true">
            <span>Zoom in</span><span>Zoom out</span><span>Rotate ⟲</span><span>Rotate ⟳</span>
            <span>Flip</span><span>Fit</span><span>Fill</span><span>Reset</span>
          </div>
          <div>
            <label htmlFor={`${kind}-straighten`} className="label">Straighten ({t ? Math.round(t.fine || 0) : 0}°)</label>
            <input id={`${kind}-straighten`} type="range" min={-30} max={30} step={1} disabled={!photo}
                   value={t ? t.fine || 0 : 0} onChange={(e) => update((s) => s && ({ ...s, fine: Number(e.target.value) }))}
                   className="w-full accent-[#007EA7]" />
          </div>
          {t && !t.lock && <Alert tone="info">Fit mode shows your whole photo; the background colour may be visible around it. Tap <b>Fill</b> to cover the frame window completely.</Alert>}
          <fieldset>
            <legend className="label">Background layer</legend>
            <div className="flex flex-wrap gap-2">
              {BACKGROUNDS.map((b) => (
                <button key={b.id} type="button" onClick={() => setBg(b.color)} aria-pressed={bg === b.color}
                        className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-sm ${bg === b.color ? 'border-sea ring-2 ring-turq/40' : 'border-ink/15'}`}>
                  <span className="h-4 w-4 rounded-full border border-ink/20" style={{ background: b.color }} aria-hidden="true" /> {b.label}
                </button>
              ))}
            </div>
          </fieldset>
        </div>

        {/* previews */}
        <div className="card p-5 space-y-3">
          <h2 className="font-display text-lg font-semibold">3. Preview</h2>
          {isProfile ? (
            <div className="flex items-center gap-4">
              <canvas ref={fbRef} data-testid="circle-preview" className="h-28 w-28 rounded-full border-4 border-white shadow-[var(--shadow-card)]" aria-label="Facebook circular crop preview" role="img" />
              <p className="text-sm text-ink/70">This is how Facebook shows your profile picture (circular crop).</p>
            </div>
          ) : (
            <div className="space-y-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-sea mb-1">Facebook on desktop</p>
                <canvas ref={fbRef} data-testid="desktop-preview" className="w-full rounded-lg border border-ocean/10" role="img" aria-label="Desktop Facebook cover preview" />
              </div>
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-sea mb-1">Facebook on phones</p>
                <canvas ref={mobRef} data-testid="mobile-preview" className="w-2/3 rounded-lg border border-ocean/10" role="img" aria-label="Mobile Facebook cover preview" />
              </div>
              {cropInfo && (cropInfo.mobile.holeHidden > 0.05 || cropInfo.desktop.hiddenArt > 0.02) && (
                <Alert tone="warning" title="Facebook may crop this cover" testId="crop-warning">
                  {cropInfo.desktop.hiddenArt > 0.02 && <>On computers about {Math.round(cropInfo.desktop.hiddenArt * 100)}% of the artwork edges is hidden. </>}
                  {cropInfo.mobile.holeHidden > 0.05 && <>On phones Facebook shows only the centre, so about {Math.round(cropInfo.mobile.holeHidden * 100)}% of your photo area and the edges of the artwork may be hidden. </>}
                  Try the “Facebook cover (safe padding)” size for the best fit on computers.
                </Alert>
              )}
            </div>
          )}
        </div>

        <div className={`card p-5 space-y-4 ${photo ? '' : 'opacity-60'}`}>
          <h2 className="font-display text-lg font-semibold">4. Download</h2>
          <div>
            <label htmlFor={`${kind}-size`} className="label">Image size</label>
            <select id={`${kind}-size`} className="input" value={output?.id} onChange={(e) => setOutputId(e.target.value)} data-testid="output-select">
              {outputs.map((o) => <option key={o.id} value={o.id}>{o.label} — {o.w} × {o.h}</option>)}
            </select>
          </div>
          <fieldset>
            <legend className="label">File type</legend>
            <div className="grid grid-cols-2 gap-2">
              {[['png', 'PNG (best quality)'], ['jpg', 'JPG (smaller file)']].map(([v, l]) => (
                <label key={v} className={`flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-3 text-sm ${format === v ? 'border-sea bg-sky' : 'border-ink/15'}`}>
                  <input type="radio" name={`${kind}-format`} value={v} checked={format === v} onChange={() => setFormat(v)} className="accent-[#007EA7]" data-testid={`format-${v}`} /> {l}
                </label>
              ))}
            </div>
          </fieldset>
          <button type="button" className="btn btn-gold w-full text-base" disabled={!photo || busy} onClick={exportImage} data-testid="download">
            <Download className="h-5 w-5" aria-hidden="true" /> Download {format.toUpperCase()}
          </button>
          {lastExport && (
            <div className="space-y-2" data-testid="export-done">
              <Alert tone="success" title="Image ready">
                {lastExport.filename} ({lastExport.w} × {lastExport.h}). If the download did not start on your phone, use one of these:
              </Alert>
              <div className="grid grid-cols-2 gap-2">
                {lastExport.canShare && (
                  <button type="button" className="btn btn-secondary" onClick={() => shareBlob(lastExport.blob, lastExport.filename, 'Furoclav Celebration 2026').catch(() => {})}>
                    <Share2 className="h-4 w-4" aria-hidden="true" /> Share / Save
                  </button>
                )}
                <button type="button" className="btn btn-secondary" onClick={() => openBlobInNewTab(lastExport.blob)}>
                  <ExternalLink className="h-4 w-4" aria-hidden="true" /> Open image
                </button>
              </div>
              <p className="text-xs text-ink/60">On iPhone: tap “Open image”, then press and hold the picture and choose “Save to Photos”.</p>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

function scaleBox(b, s) {
  return { x: b.x * s, y: b.y * s, w: b.w * s, h: b.h * s };
}

function drawCrop(target, src, aspect, width) {
  const win = coverCropWindow(src.width, src.height, aspect);
  target.width = width;
  target.height = Math.round(width / aspect);
  const ctx = target.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, win.x, win.y, win.w, win.h, 0, 0, target.width, target.height);
}
