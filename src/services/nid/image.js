// Client-side NID file handling (employee upload + admin upload on behalf).
// Files are read in memory only — never written to localStorage / IndexedDB.
// Adjustments are limited to rotate, crop and zoom; the official content of
// the card is never altered and the ORIGINAL file is always uploaded as well.
export const NORMALIZED_LONG_SIDE = 2000;
export const NORMALIZED_QUALITY = 0.92;
export const MIN_SHORT_SIDE = 300;          // hard minimum (server enforces too)
export const WARN_SHORT_SIDE = 600;         // below this the text may be hard to read
export const MAX_PDF_PAGES = 10;

export async function sniffFile(file) {
  const b = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'png';
  if (String.fromCharCode(...b.slice(0, 5)) === '%PDF-') return 'pdf';
  return null;
}

const NAME_OK = /\.(jpe?g|png|pdf)$/i;
const MIME_OK = new Set(['image/jpeg', 'image/jpg', 'image/png', 'application/pdf', '']);

/** Validates type (extension + MIME + real content), size and, for PDFs, active content. */
export async function validateNidFile(file, maxMb) {
  if (!file || file.size === 0) return { ok: false, code: 'nid_file_empty' };
  if (file.size > maxMb * 1024 * 1024) return { ok: false, code: 'nid_file_too_large' };
  if (!NAME_OK.test(file.name || '') && !MIME_OK.has(file.type)) return { ok: false, code: 'nid_invalid_type' };
  if (file.type && !MIME_OK.has(file.type)) return { ok: false, code: 'nid_invalid_type' };
  const kind = await sniffFile(file);
  if (!kind) return { ok: false, code: 'nid_invalid_type' };
  if (kind === 'jpg' || kind === 'png') {
    // truncated / partially downloaded images still "decode" in browsers — require the end marker
    const tail = new Uint8Array(await file.slice(Math.max(0, file.size - 4096)).arrayBuffer());
    let end = false;
    if (kind === 'jpg') { for (let i = tail.length - 2; i >= 0; i--) if (tail[i] === 0xff && tail[i + 1] === 0xd9) { end = true; break; } } else {
      for (let i = tail.length - 8; i >= 0; i--) if (tail[i] === 0x49 && tail[i + 1] === 0x45 && tail[i + 2] === 0x4e && tail[i + 3] === 0x44) { end = true; break; }
    }
    if (!end) return { ok: false, code: 'nid_file_corrupted' };
  }
  if (kind === 'pdf') {
    const text = new TextDecoder('latin1').decode(new Uint8Array(await file.arrayBuffer()));
    if (/\/(JavaScript|JS|Launch|EmbeddedFile|EmbeddedFiles|RichMedia|XFA|SubmitForm|ImportData)\b/.test(text)) return { ok: false, code: 'nid_pdf_not_allowed' };
    if (/\/Encrypt\b/.test(text)) return { ok: false, code: 'nid_pdf_encrypted' };
    if (!text.slice(-2048).includes('%%EOF')) return { ok: false, code: 'nid_file_corrupted' };
  }
  return { ok: true, kind };
}

let pdfjsPromise = null;
async function pdfjs() {
  if (!pdfjsPromise) {
    pdfjsPromise = (async () => {
      const lib = await import('pdfjs-dist/legacy/build/pdf.mjs');
      const worker = await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url');
      lib.GlobalWorkerOptions.workerSrc = worker.default;
      return lib;
    })();
  }
  return pdfjsPromise;
}

/** Opens a PDF with pdf.js (scripting disabled). Returns { numPages, renderPage(n) → canvas }. */
export async function openPdf(file) {
  const lib = await pdfjs();
  const data = new Uint8Array(await file.arrayBuffer());
  let doc;
  const task = lib.getDocument({ data, isEvalSupported: false, enableXfa: false, disableFontFace: false });
  const destroy = () => { try { const p = task.destroy?.(); p?.catch?.(() => {}); } catch { /* ignore */ } };
  try {
    doc = await task.promise;
  } catch (e) {
    const err = new Error('pdf');
    err.code = /password/i.test(e?.name || e?.message || '') ? 'nid_pdf_encrypted' : 'nid_file_corrupted';
    throw err;
  }
  if (doc.numPages > MAX_PDF_PAGES) { destroy(); throw Object.assign(new Error('pages'), { code: 'nid_pdf_too_many_pages' }); }
  return {
    numPages: doc.numPages,
    async renderPage(n, longSide = 2400) {
      const page = await doc.getPage(n);
      const v1 = page.getViewport({ scale: 1 });
      const scale = Math.min(6, longSide / Math.max(v1.width, v1.height));
      const vp = page.getViewport({ scale });
      const c = document.createElement('canvas');
      c.width = Math.round(vp.width); c.height = Math.round(vp.height);
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
      await page.render({ canvasContext: ctx, viewport: vp, canvas: c }).promise;
      return c;
    },
    destroy,
  };
}

/** Decodes an image File (EXIF orientation applied by the browser). */
export async function openImage(file) {
  try {
    if ('createImageBitmap' in window) return await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch { /* fall back to <img> */ }
  const url = URL.createObjectURL(file);
  try {
    return await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(Object.assign(new Error('decode'), { code: 'nid_file_corrupted' })); i.src = url; });
  } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
}

export const srcSize = (src) => ({ w: src.naturalWidth || src.width, h: src.naturalHeight || src.height });

/**
 * Renders the source with rotation (0/90/180/270) and crop (fractions of the
 * ROTATED image: { l, t, r, b } each 0–0.45) to a canvas, at most maxLong px.
 */
export function renderAdjusted(src, { rotation = 0, crop = { l: 0, t: 0, r: 0, b: 0 } } = {}, maxLong = NORMALIZED_LONG_SIDE) {
  const { w, h } = srcSize(src);
  const rot = ((rotation % 360) + 360) % 360;
  const rw = rot % 180 === 0 ? w : h;
  const rh = rot % 180 === 0 ? h : w;
  const cx = crop.l * rw, cy = crop.t * rh;
  const cw = Math.max(1, rw * (1 - crop.l - crop.r)), ch = Math.max(1, rh * (1 - crop.t - crop.b));
  const s = Math.min(1, maxLong / Math.max(cw, ch));
  const out = document.createElement('canvas');
  out.width = Math.max(1, Math.round(cw * s)); out.height = Math.max(1, Math.round(ch * s));
  const ctx = out.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, out.width, out.height);
  ctx.imageSmoothingQuality = 'high';
  ctx.scale(s, s);
  ctx.translate(-cx, -cy);
  // rotate the full source into the "rotated" coordinate system
  ctx.translate(rw / 2, rh / 2);
  ctx.rotate((rot * Math.PI) / 180);
  ctx.drawImage(src, -w / 2, -h / 2);
  return out;
}

export function canvasToJpeg(canvas, quality = NORMALIZED_QUALITY) {
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(Object.assign(new Error('encode'), { code: 'nid_file_corrupted' }))), 'image/jpeg', quality));
}

/** Simple readability checks on the adjusted image: size, sharpness, brightness. */
export function qualityCheck(canvas) {
  const short = Math.min(canvas.width, canvas.height);
  const warnings = [];
  if (short < MIN_SHORT_SIDE) return { ok: false, code: 'nid_image_too_small', warnings };
  if (short < WARN_SHORT_SIDE) warnings.push('low_resolution');
  const S = 320;
  const k = Math.min(1, S / Math.max(canvas.width, canvas.height));
  const c = document.createElement('canvas');
  c.width = Math.max(8, Math.round(canvas.width * k)); c.height = Math.max(8, Math.round(canvas.height * k));
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(canvas, 0, 0, c.width, c.height);
  const d = ctx.getImageData(0, 0, c.width, c.height).data;
  const g = new Float32Array(c.width * c.height);
  let sum = 0;
  for (let i = 0; i < g.length; i++) { g[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]; sum += g[i]; }
  const mean = sum / g.length;
  let lap = 0, lap2 = 0, n = 0;
  for (let y = 1; y < c.height - 1; y++) for (let x = 1; x < c.width - 1; x++) {
    const i = y * c.width + x;
    const v = 4 * g[i] - g[i - 1] - g[i + 1] - g[i - c.width] - g[i + c.width];
    lap += v; lap2 += v * v; n++;
  }
  const variance = n ? lap2 / n - (lap / n) ** 2 : 0;
  if (variance < 25) warnings.push('blurry');
  if (mean < 45) warnings.push('too_dark');
  if (mean > 245) warnings.push('too_bright');
  return { ok: true, warnings, metrics: { short, sharpness: Math.round(variance), brightness: Math.round(mean) } };
}
