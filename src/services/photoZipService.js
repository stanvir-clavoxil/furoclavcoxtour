// Admin → Employee Photos: "Download All Photos (ZIP)".
// Builds Furoclav_Employee_Photos_2026.zip in the admin's browser from short-lived signed URLs
// (no new server endpoints). Photos are never stored anywhere except the downloaded ZIP.
import { signedPhotoUrls } from './photoService';
import { downloadBlob } from '../utils/download';

export const PHOTO_ZIP_NAME = 'Furoclav_Employee_Photos_2026.zip';
export const PHOTO_ZIP_ROOT = 'Furoclav_Employee_Photos_2026';
export const FAILED_LIST_NAME = 'missing_or_failed.txt';
const BATCH = 25;
const RETRIES = 2;

// Safe file/folder name: removes characters that are illegal in file names, keeps spaces and leading zeros.
export const safeName = (s, fallback = 'Unknown') => String(s ?? '').normalize('NFKC')
  .replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').replace(/^[.\s]+|[.\s]+$/g, '').slice(0, 100) || fallback;

export function photoExtension(blob, storagePath) {
  const t = blob?.type || '';
  if (t === 'image/png') return 'png';
  if (t === 'image/webp') return 'webp';
  if (t === 'image/jpeg') return 'jpg';
  const m = String(storagePath || '').match(/\.(jpe?g|png|webp)$/i);
  return m ? m[1].toLowerCase().replace('jpeg', 'jpg') : 'jpg';
}

export function photoZipPath(e, ext = 'jpg') {
  return `${PHOTO_ZIP_ROOT}/${safeName(e.region_name, 'No Region')}/${safeName(e.designation)}_${safeName(e.employee_code)}_${safeName(e.full_name)}.${ext}`;
}

export const photoLabel = (e) => `${e.designation || ''} ${e.employee_code || ''} — ${e.full_name || ''}`.trim();

const abortError = () => Object.assign(new Error('cancelled'), { name: 'AbortError', cancelled: true });
const sleep = (ms, signal) => new Promise((res, rej) => {
  const t = setTimeout(res, ms);
  signal?.addEventListener('abort', () => { clearTimeout(t); rej(abortError()); }, { once: true });
});

async function fetchBlob(url, { signal, retries, fetchImpl }) {
  let last;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    if (signal?.aborted) throw abortError();
    try {
      const res = await fetchImpl(url, { signal, cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      if (!blob.size) throw new Error('empty file');
      return blob;
    } catch (err) {
      if (signal?.aborted || err?.name === 'AbortError') throw abortError();
      last = err;
      if (attempt < retries) await sleep(400 * (attempt + 1), signal);
    }
  }
  throw last || new Error('download failed');
}

/**
 * employees: active employees with .photo { storage_path }
 * returns { blob, filename, total, ok, failed: [{ employee, reason }], cancelled }
 */
export async function buildPhotosZip(employees, {
  sign = signedPhotoUrls, fetchImpl = (...a) => fetch(...a), signal, onProgress, batchSize = BATCH, retries = RETRIES,
} = {}) {
  const list = employees.filter((e) => e.photo?.storage_path)
    .sort((a, b) => String(a.region_name || '').localeCompare(String(b.region_name || ''))
      || String(a.designation || '').localeCompare(String(b.designation || ''))
      || String(a.employee_code || '').localeCompare(String(b.employee_code || ''), undefined, { numeric: false }));
  const JSZip = (await import('jszip')).default;
  const zip = new JSZip();
  const used = new Set();
  const failed = [];
  let done = 0, ok = 0;
  const progress = (phase) => onProgress?.({ done, total: list.length, phase });
  progress('preparing');

  for (let i = 0; i < list.length; i += batchSize) {
    if (signal?.aborted) return { cancelled: true };
    const batch = list.slice(i, i + batchSize);
    let urls = {};
    for (let attempt = 0; attempt <= retries; attempt += 1) {
      try { urls = await sign(batch.map((e) => e.photo.storage_path), 300); break; } catch { urls = {}; }
      if (attempt < retries) await sleep(400 * (attempt + 1), signal);
    }
    // download this batch in parallel (each with its own retries)
    const results = await Promise.all(batch.map(async (e) => {
      const url = urls[e.photo.storage_path];
      if (!url) return { e, error: 'could not create a download link' };
      try { return { e, blob: await fetchBlob(url, { signal, retries, fetchImpl }) }; } catch (err) {
        if (err?.cancelled) throw err;
        return { e, error: err?.message || 'download failed' };
      }
    })).catch((err) => { if (err?.cancelled) return null; throw err; });
    if (results === null || signal?.aborted) return { cancelled: true };

    for (const r of results) {
      done += 1;
      if (!r.blob) { failed.push({ employee: r.e, reason: r.error }); progress('downloading'); continue; }
      let p = photoZipPath(r.e, photoExtension(r.blob, r.e.photo.storage_path));
      if (used.has(p.toLowerCase())) {            // extremely unlikely name clash: keep both, suffix the employee id
        const id = String(r.e.id || '').slice(0, 8) || String(used.size);
        p = p.replace(/\.(\w+)$/, `_${id}.$1`);
      }
      used.add(p.toLowerCase());
      zip.file(p, r.blob);
      ok += 1;
      progress('downloading');
    }
  }

  if (failed.length) {
    const lines = [
      'Furoclav Celebration 2026 — Employee photos that could not be added to this ZIP',
      `Created: ${new Date().toISOString()}`,
      `Photos expected: ${list.length} · Added: ${ok} · Failed: ${failed.length}`,
      '',
      'Designation Code — Name | Region | Reason',
      ...failed.map((f) => `${photoLabel(f.employee)} | ${f.employee.region_name || ''} | ${f.reason}`),
      '',
    ];
    zip.file(`${PHOTO_ZIP_ROOT}/${FAILED_LIST_NAME}`, lines.join('\n'));
  }
  progress('packing');
  const blob = await zip.generateAsync({ type: 'blob', compression: 'STORE' }, (m) => onProgress?.({ done, total: list.length, phase: 'packing', percent: Math.round(m.percent) }));
  if (signal?.aborted) return { cancelled: true };
  return { blob, filename: PHOTO_ZIP_NAME, total: list.length, ok, failed, cancelled: false };
}

export function downloadPhotosZip(result) {
  if (result?.blob) downloadBlob(result.blob, result.filename || PHOTO_ZIP_NAME);
}
