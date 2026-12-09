// NID exports — generated in the AUTHORIZED ADMIN'S BROWSER, in batches.
//
// Why client-side: Supabase Edge Functions have tight memory/CPU-time limits
// (≈150 MB / a few seconds of CPU), so building a 170-page PDF or a ZIP of
// 340 images there is not reliable. Instead the browser asks the hotel-nid
// Edge Function for short-lived signed URLs (300 s, permission-checked and
// logged), downloads ≤10 employees at a time, writes each page/file straight
// into a streaming PDF / ZIP writer and lets the memory go before the next
// batch. Progress, retries, cancel and an error report are built in, and the
// job is tracked in hotel_nid_export_jobs.
import { Zip, ZipPassThrough } from 'fflate';
import { adminNidExportStart, adminNidExportUpdate, adminNidSign, storeTemporaryExport } from '../hotelNidService';
import { downloadBlob } from '../../utils/download';
import { employeePage, indexPage, indexPageCount, INDEX_ROWS, drawOps } from './layout';
import { PdfWriter, jpegInfo } from './pdfWriter';

export const BATCH = 10;
export const TEMP_COPY_MAX = 45 * 1024 * 1024;
export const COMBINED_JPG = { w: 3508, h: 2480 };

export const FORMATS = {
  combined_pdf:       { label: 'Download All NID – PDF', file: 'Furoclav_Hotel_Booking_All_NID_2026.pdf', kind: 'pdf' },
  individual_pdf_zip: { label: 'Download All NID – Individual PDF', file: 'Furoclav_All_Employee_NID_PDF_2026.zip', kind: 'zip' },
  separate_jpg_zip:   { label: 'Download All NID – JPG', file: 'Furoclav_All_Employee_NID_JPG_2026.zip', kind: 'zip' },
  combined_jpg_zip:   { label: 'Download All NID – Combined JPG', file: 'Furoclav_All_Employee_Combined_NID_2026.zip', kind: 'zip' },
};

// ------------------------------------------------------------ names
export const safePart = (s) => String(s ?? '').normalize('NFKC').trim()
  .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '').replace(/\s+/g, '_').replace(/_+/g, '_').slice(0, 80) || 'Unknown';
export const codeName = (e) => `${safePart(e.employee_code)}_${safePart(e.full_name)}`;
export const individualPdfName = (e) => `${codeName(e)}_NID.pdf`;
export const combinedJpgName = (e) => `${codeName(e)}_Combined_NID.jpg`;
export const jpgFolder = (e) => `Furoclav_All_NID_JPG/${safePart(e.region_name || 'No Region')}/${codeName(e)}`;

const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
const KEYS = { region: 'region_name', designation: 'designation', code: 'employee_code', name: 'full_name' };
/** order: 'region,designation,code' | 'designation,region,code' | 'code' | 'name' | 'region,name' */
export function sortEmployees(rows, order = 'region,designation,code') {
  const keys = order.split(',').map((k) => KEYS[k]).filter(Boolean);
  return [...rows].sort((a, b) => {
    for (const k of keys) { const c = collator.compare(String(a[k] ?? ''), String(b[k] ?? '')); if (c) return c; }
    return 0;
  });
}

// ------------------------------------------------------------ assets
let logoCache = null;
/** Official logo, flattened onto white (no recolouring / cropping / stretching) → JPEG bytes + bitmap. */
export async function loadLogo(url) {
  if (logoCache?.url === url) return logoCache;
  try {
    const res = await fetch(url);
    const bmp = await createImageBitmap(await res.blob());
    const c = document.createElement('canvas');
    c.width = bmp.width; c.height = bmp.height;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(bmp, 0, 0);
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.95));
    const bytes = new Uint8Array(await blob.arrayBuffer());
    logoCache = { url, bytes, bitmap: bmp, w: bmp.width, h: bmp.height };
  } catch { logoCache = { url, bytes: null, bitmap: null, w: 0, h: 0 }; }
  return logoCache;
}

// ------------------------------------------------------------ sinks
/** Collects output in Blob parts, folding them into a Blob every ~32 MB so the browser can page it out. */
export function blobSink(type) {
  let parts = [];
  let pending = 0;
  const done = [];
  return {
    write: async (b) => {
      parts.push(b); pending += b.length;
      if (pending > 32 * 1024 * 1024) { done.push(new Blob(parts)); parts = []; pending = 0; }
    },
    close: async () => new Blob([...done, ...parts], { type }),
  };
}
/** Streams straight to a file the admin picked (File System Access API, Chrome/Edge desktop). */
export async function fileSink(handle) {
  const w = await handle.createWritable();
  return { write: (b) => w.write(b), close: async () => { await w.close(); return null; }, abort: () => w.abort?.() };
}
export async function pickSaveFile(filename, kind) {
  if (!window.showSaveFilePicker) return null;
  try {
    return await window.showSaveFilePicker({
      suggestedName: filename,
      types: [kind === 'pdf' ? { description: 'PDF', accept: { 'application/pdf': ['.pdf'] } } : { description: 'ZIP', accept: { 'application/zip': ['.zip'] } }],
    });
  } catch { return null; }
}

function zipWriter(sink) {
  let chain = Promise.resolve();
  let finished;
  let failed = null;
  const finishedP = new Promise((r) => { finished = r; });
  const zip = new Zip((err, chunk, final) => {
    if (err) { failed = err; finished(); return; }
    chain = chain.then(() => sink.write(chunk));
    if (final) chain.then(() => finished());
  });
  return {
    add(name, bytes) {
      const f = new ZipPassThrough(name);
      f.mtime = new Date();
      zip.add(f);
      f.push(bytes, true);
      return chain;   // await to apply back-pressure
    },
    async end() { zip.end(); await finishedP; await chain; if (failed) throw failed; },
  };
}

// ------------------------------------------------------------ fetching
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function fetchBytes(url, signal) {
  const res = await fetch(url, { signal, cache: 'no-store' });
  if (!res.ok) throw Object.assign(new Error(`http_${res.status}`), { status: res.status });
  return new Uint8Array(await res.arrayBuffer());
}

/**
 * Downloads the normalized front/back JPEGs of a batch of employees.
 * Returns Map(employee_id → { front: bytes|null, back: bytes|null, errors: [] }).
 */
async function fetchBatch(ids, signal) {
  const out = new Map(ids.map((id) => [id, { front: null, back: null, errors: [] }]));
  let docs = null;
  for (let attempt = 1; attempt <= 3 && !docs; attempt++) {
    try { docs = await adminNidSign(ids, { purpose: ids.length > 1 ? 'export' : 'view' }); } catch (e) {
      if (e.code === 'unauthorized' || e.code === 'not_authorized') throw e;
      if (attempt === 3) { ids.forEach((id) => out.get(id).errors.push('could not get download links')); return out; }
      await sleep(800 * attempt);
    }
  }
  for (const id of ids) {
    for (const side of ['front', 'back']) {
      const d = docs[id]?.[side];
      if (!d?.url) continue;
      let url = d.url;
      for (let attempt = 1; attempt <= 3; attempt++) {
        if (signal?.aborted) throw new DOMException('cancelled', 'AbortError');
        try {
          const bytes = await fetchBytes(url, signal);
          jpegInfo(bytes);   // must be a readable JPEG
          out.get(id)[side] = bytes;
          break;
        } catch (e) {
          if (e.name === 'AbortError') throw e;
          if (attempt === 3) { out.get(id).errors.push(`${side} side unreadable or failed to download`); break; }
          await sleep(600 * attempt);
          if (e.status === 400 || e.status === 403) {   // signature expired → re-sign this employee
            try { url = (await adminNidSign([id], { purpose: 'view' }))[id]?.[side]?.url || url; } catch { /* keep */ }
          }
        }
      }
    }
  }
  return out;
}

async function bitmap(bytes) { return bytes ? createImageBitmap(new Blob([bytes], { type: 'image/jpeg' })) : null; }

/** Combined JPG (3508 × 2480, same layout as the PDF page). */
export async function renderCombinedJpg(emp, front, back, logo, quality = 0.92, page = 1, pages = 1) {
  const fb = await bitmap(front), bb = await bitmap(back);
  const ops = employeePage(emp, { front: fb && { w: fb.width, h: fb.height }, back: bb && { w: bb.width, h: bb.height } },
    logo.bytes ? { w: logo.w, h: logo.h } : null, page, pages);
  const c = document.createElement('canvas');
  c.width = COMBINED_JPG.w; c.height = COMBINED_JPG.h;
  drawOps(c.getContext('2d'), ops, { logo: logo.bitmap, front: fb, back: bb }, c.width, c.height);
  const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', quality));
  fb?.close?.(); bb?.close?.();
  c.width = 1; c.height = 1;
  return new Uint8Array(await blob.arrayBuffer());
}

async function pdfPageFor(writer, emp, front, back, logo, logoId, page, pages) {
  const ids = { logo: logoId };
  if (front) ids.front = await writer.image(front);
  if (back) ids.back = await writer.image(back);
  const dims = (b) => { if (!b) return null; const i = jpegInfo(b); return { w: i.w, h: i.h }; };
  await writer.page(employeePage(emp, { front: dims(front), back: dims(back) }, logo.bytes ? { w: logo.w, h: logo.h } : null, page, pages), ids);
}

/** Single-employee PDF as bytes. */
export async function singlePdf(emp, front, back, logo) {
  const parts = [];
  const w = new PdfWriter(async (b) => parts.push(b), { title: `NID – ${emp.employee_code} ${emp.full_name}` });
  await w.begin();
  const logoId = logo.bytes ? await w.sharedImage('logo', logo.bytes) : null;
  await pdfPageFor(w, emp, front, back, logo, logoId, 1, 1);
  await w.end();
  return new Blob(parts, { type: 'application/pdf' });
}

export async function fetchOne(employeeId) {
  const m = await fetchBatch([employeeId]);
  return m.get(employeeId);
}

// ------------------------------------------------------------ main runner
/**
 * format: combined_pdf | individual_pdf_zip | separate_jpg_zip | combined_jpg_zip
 * employees: already filtered + sorted rows from hotel_nid_admin_list()
 * opts: { filename, filters, indexPage, jpgQuality, logoUrl, handle (FileSystemFileHandle|null), keepTemp, signal, onProgress }
 */
export async function runExport(format, employees, opts) {
  const F = FORMATS[format];
  const filename = opts.filename || F.file;
  const ids = employees.map((e) => e.employee_id);
  const jobId = await adminNidExportStart(format, ids, opts.filters || {}, filename);
  const errors = [];
  const progress = (done, phase) => opts.onProgress?.({ done, total: employees.length, phase, errors: errors.length });
  const logo = await loadLogo(opts.logoUrl);
  const sink = opts.handle ? await fileSink(opts.handle) : blobSink(F.kind === 'pdf' ? 'application/pdf' : 'application/zip');

  let pdf = null, zip = null, page = 0, pages = 0;
  if (format === 'combined_pdf') {
    pdf = new PdfWriter(sink.write, { title: 'Furoclav Hotel Booking – All NID 2026' });
    await pdf.begin();
    const idxPages = opts.indexPage ? indexPageCount(employees.length) : 0;
    pages = idxPages + employees.length;
    const logoId = logo.bytes ? await pdf.sharedImage('logo', logo.bytes) : null;
    pdf.logoId = logoId;
    for (let p = 0; p < idxPages; p++) {
      const rows = employees.slice(p * INDEX_ROWS, (p + 1) * INDEX_ROWS).map((e, i) => ({
        sl: p * INDEX_ROWS + i + 1, employee_code: e.employee_code, full_name: e.full_name,
        designation: e.designation, region_name: e.region_name, page: idxPages + p * INDEX_ROWS + i + 1,
      }));
      await pdf.page(indexPage(rows, logo.bytes ? { w: logo.w, h: logo.h } : null, p + 1, pages), { logo: logoId });
    }
    page = idxPages;
  } else zip = zipWriter(sink);

  let processed = 0;
  let status = 'completed';
  try {
    for (let i = 0; i < employees.length; i += BATCH) {
      if (opts.signal?.aborted) throw new DOMException('cancelled', 'AbortError');
      const batch = employees.slice(i, i + BATCH);
      progress(processed, 'downloading');
      const docs = await fetchBatch(batch.map((e) => e.employee_id), opts.signal);
      for (const e of batch) {
        const d = docs.get(e.employee_id);
        const missing = [];
        if (!d.front) missing.push('front side missing');
        if (!d.back) missing.push('back side missing');
        const problems = [...new Set([...d.errors, ...(d.errors.length ? [] : missing)])];
        if (problems.length) errors.push({ employee_code: e.employee_code, full_name: e.full_name, designation: e.designation, region_name: e.region_name, error: problems.join('; ') });
        if (format === 'combined_pdf') {
          page += 1;
          await pdfPageFor(pdf, e, d.front, d.back, logo, pdf.logoId, page, pages);
        } else if (format === 'individual_pdf_zip') {
          const b = await singlePdf(e, d.front, d.back, logo);
          await zip.add(individualPdfName(e), new Uint8Array(await b.arrayBuffer()));
        } else if (format === 'separate_jpg_zip') {
          if (d.front) await zip.add(`${jpgFolder(e)}/${codeName(e)}_NID_Front.jpg`, d.front);
          if (d.back) await zip.add(`${jpgFolder(e)}/${codeName(e)}_NID_Back.jpg`, d.back);
        } else if (format === 'combined_jpg_zip') {
          const j = await renderCombinedJpg(e, d.front, d.back, logo, (opts.jpgQuality || 92) / 100);
          await zip.add(combinedJpgName(e), j);
        }
        processed += 1;
        progress(processed, 'writing');
      }
      await adminNidExportUpdate(jobId, processed, 'running', null).catch(() => {});
    }
    if (errors.length) status = 'completed_with_errors';
  } catch (e) {
    status = e.name === 'AbortError' ? 'cancelled' : 'failed';
    if (status === 'failed') errors.push({ error: e.code || e.message || 'export failed' });
  }

  const report = errorReportCsv(errors);
  let blob = null;
  if (status === 'completed' || status === 'completed_with_errors') {
    if (pdf) await pdf.end();
    if (zip) {
      if (errors.length) await zip.add('Export_Error_Report.csv', new TextEncoder().encode(report));
      await zip.end();
    }
    blob = await sink.close();
  } else {
    try { sink.abort?.(); } catch { /* ignore */ }
  }
  let tempPath = null;
  if (blob && opts.keepTemp && blob.size <= TEMP_COPY_MAX) tempPath = await storeTemporaryExport(jobId, filename, blob);
  await adminNidExportUpdate(jobId, processed, status, errors.slice(0, 500), tempPath).catch(() => {});
  if (blob) downloadBlob(blob, filename);
  if (errors.length && (pdf || !blob)) downloadBlob(new Blob([report], { type: 'text/csv' }), filename.replace(/\.(pdf|zip)$/, '_Error_Report.csv'));
  progress(processed, status);
  return { jobId, status, processed, errors, size: blob?.size ?? null, savedToFile: !!opts.handle, tempPath };
}

export function errorReportCsv(errors) {
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  return ['Employee Code,Full Name,Designation,Region Name,Problem',
    ...errors.map((e) => [e.employee_code, e.full_name, e.designation, e.region_name, e.error].map(esc).join(','))].join('\r\n');
}
