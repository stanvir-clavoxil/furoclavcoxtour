// Edge Function: hotel-nid
// Hotel Room Booking – Mandatory NID Submission.
//
// NID documents live in the PRIVATE bucket hotel-nid-documents, which has NO
// client policies: every read/write goes through this function with the
// service role.
//
// Employees (no account): role + code + PIN → a short upload session (45 min,
// only its SHA-256 hash is stored). Employees can upload, replace, remove a
// draft side and submit. They are NEVER given a URL to an NID document.
//
// Admins (Supabase Auth JWT): access is checked with hotel_nid_user_access()
// (super_admin, or an explicit hotel permission). Signed URLs are short-lived
// (120 s view / 300 s export) and every access is written to hotel_nid_access_logs.
//
// JSON actions:      verify, status, remove, submit, admin_sign, admin_purge
// multipart actions: upload, admin_upload
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { clientIp, corsHeaders, json, str } from '../_shared/cors.ts';

const ROLES = new Set(['PSO', 'DSM']);
const BUCKET = 'hotel-nid-documents';
const PHOTO_BUCKET = 'employee-photos';
const VIEW_SECONDS = 120;
const EXPORT_SECONDS = 300;
const MAX_NORMALIZED = 6 * 1024 * 1024;
const MIN_SIDE_PX = 300;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Kind = { type: 'image/jpeg' | 'image/png' | 'application/pdf'; ext: 'jpg' | 'png' | 'pdf' };

function sniff(b: Uint8Array): Kind | null {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { type: 'image/jpeg', ext: 'jpg' };
  if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a) return { type: 'image/png', ext: 'png' };
  if (b.length > 8 && String.fromCharCode(...b.slice(0, 5)) === '%PDF-') return { type: 'application/pdf', ext: 'pdf' };
  return null;
}

// image dimensions from the JPEG SOF / PNG IHDR header (no decoding)
function dimensions(b: Uint8Array, k: Kind): { w: number; h: number } | null {
  if (k.ext === 'png') {
    if (b.length < 24) return null;
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    return { w: dv.getUint32(16), h: dv.getUint32(20) };
  }
  if (k.ext === 'jpg') {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) { i++; continue; }
      const m = b[i + 1];
      if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }
      const len = (b[i + 2] << 8) | b[i + 3];
      if ((m >= 0xc0 && m <= 0xc3) || (m >= 0xc5 && m <= 0xc7) || (m >= 0xc9 && m <= 0xcb) || (m >= 0xcd && m <= 0xcf)) {
        return { h: (b[i + 5] << 8) | b[i + 6], w: (b[i + 7] << 8) | b[i + 8] };
      }
      i += 2 + len;
    }
    return null;
  }
  return null;
}

const PDF_DANGER = /\/(JavaScript|JS|Launch|EmbeddedFile|EmbeddedFiles|RichMedia|XFA|SubmitForm|ImportData|Encrypt)\b/;

function checkFile(b: Uint8Array, maxBytes: number, allowPdf = true): { ok: true; kind: Kind } | { ok: false; status: string } {
  if (b.length === 0) return { ok: false, status: 'file_empty' };
  if (b.length > maxBytes) return { ok: false, status: 'file_too_large' };
  const k = sniff(b);
  if (!k || (!allowPdf && k.ext === 'pdf')) return { ok: false, status: 'invalid_file_type' };
  if (k.ext === 'pdf') {
    const tail = new TextDecoder('latin1').decode(b.slice(Math.max(0, b.length - 2048)));
    if (!tail.includes('%%EOF')) return { ok: false, status: 'file_corrupted' };
    const text = new TextDecoder('latin1').decode(b);
    if (PDF_DANGER.test(text)) return { ok: false, status: 'pdf_not_allowed' };
    if (!/\/Type\s*\/Page\b/.test(text)) return { ok: false, status: 'file_corrupted' };
  } else {
    const d = dimensions(b, k);
    if (!d || !d.w || !d.h) return { ok: false, status: 'file_corrupted' };
    if (Math.min(d.w, d.h) < MIN_SIDE_PX) return { ok: false, status: 'image_too_small' };
    if (k.ext === 'png') {
      const t = new TextDecoder('latin1').decode(b.slice(Math.max(0, b.length - 4096)));
      if (!t.includes('IEND')) return { ok: false, status: 'file_corrupted' };
    }
    if (k.ext === 'jpg' && !(b[b.length - 2] === 0xff && b[b.length - 1] === 0xd9)) {
      // tolerate trailing padding after EOI, but require an EOI marker near the end
      const t = b.slice(Math.max(0, b.length - 4096));
      let found = false;
      for (let i = t.length - 2; i >= 0; i--) if (t[i] === 0xff && t[i + 1] === 0xd9) { found = true; break; }
      if (!found) return { ok: false, status: 'file_corrupted' };
    }
  }
  return { ok: true, kind: k };
}

async function sha256Hex(s: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

function randomToken(): string {
  const b = new Uint8Array(32);
  crypto.getRandomValues(b);
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
}

const safeName = (s: string | null, fallback: string) =>
  (s ?? fallback).replace(/[^\w.\- ]+/g, '_').slice(0, 120) || fallback;

async function fileBytes(v: FormDataEntryValue | null): Promise<{ bytes: Uint8Array; name: string } | null> {
  if (!v || typeof v === 'string') return null;
  return { bytes: new Uint8Array(await v.arrayBuffer()), name: v.name };
}

// Store the files of one upload (front | back | combined) and register them.
async function storeUpload(sb: SupabaseClient, employeeId: string, actor: string | null, source: 'employee' | 'admin',
                           side: string, fd: FormData, maxBytes: number): Promise<{ status: string; nid?: unknown }> {
  const ts = Date.now();
  const rnd = () => crypto.randomUUID().slice(0, 8);
  const uploads: { path: string; bytes: Uint8Array; type: string }[] = [];
  const docs: Record<string, unknown>[] = [];

  const original = await fileBytes(fd.get('original'));
  if (!original) return { status: 'file_required' };
  const oc = checkFile(original.bytes, maxBytes, true);
  if (!oc.ok) return { status: oc.status };
  const originalPath = `emp/${employeeId}/${side}-${ts}-${rnd()}-original.${oc.kind.ext}`;
  uploads.push({ path: originalPath, bytes: original.bytes, type: oc.kind.type });

  const sides = side === 'combined' ? ['front', 'back'] : [side];
  if (side === 'combined' && oc.kind.ext !== 'pdf') return { status: 'combined_pdf_required' };
  for (const s of sides) {
    const n = await fileBytes(fd.get(side === 'combined' ? `normalized_${s}` : 'normalized'));
    if (!n) return { status: 'file_required' };
    const nc = checkFile(n.bytes, MAX_NORMALIZED, false);
    if (!nc.ok) return { status: nc.status };
    if (nc.kind.ext !== 'jpg') return { status: 'invalid_file_type' };
    const normPath = `emp/${employeeId}/${s}-${ts}-${rnd()}-image.jpg`;
    uploads.push({ path: normPath, bytes: n.bytes, type: 'image/jpeg' });
    docs.push({ side: s, original_path: originalPath, normalized_path: normPath, filename: safeName(original.name, `${s}.${oc.kind.ext}`),
                mime_type: oc.kind.type, file_size: original.bytes.length });
  }
  if (side === 'combined') {
    docs.push({ side: 'combined_source_pdf', original_path: originalPath, normalized_path: null,
                filename: safeName(original.name, 'nid.pdf'), mime_type: 'application/pdf', file_size: original.bytes.length });
  }

  const done: string[] = [];
  for (const u of uploads) {
    const { error } = await sb.storage.from(BUCKET).upload(u.path, u.bytes, { contentType: u.type, upsert: false });
    if (error) {
      console.error('nid upload error', error.message);
      if (done.length) await sb.storage.from(BUCKET).remove(done);
      return { status: 'upload_failed' };
    }
    done.push(u.path);
  }
  const { data: reg, error: regErr } = await sb.rpc('hotel_nid_register_upload',
    { p_employee: employeeId, p_actor: actor, p_source: source, p_docs: docs });
  if (regErr || reg?.status !== 'ok') {
    if (regErr) console.error('nid register error', regErr.message);
    await sb.storage.from(BUCKET).remove(done);
    return { status: reg?.status ?? 'server_error' };
  }
  const old = (reg.replaced_paths ?? []) as string[];
  if (old.length) await sb.storage.from(BUCKET).remove(old);   // replaced files are deleted; only active documents are kept
  return { status: 'ok', nid: reg.nid };
}

Deno.serve(async (req: Request) => {
  const cors = corsHeaders(req);
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ status: 'method_not_allowed' }, 405, cors);

  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    { auth: { persistSession: false, autoRefreshToken: false } });

  const isMultipart = (req.headers.get('content-type') ?? '').toLowerCase().startsWith('multipart/form-data');
  let body: Record<string, unknown> = {};
  let fd: FormData | null = null;
  try {
    if (isMultipart) {
      const len = Number(req.headers.get('content-length') ?? '0');
      if (len > 48 * 1024 * 1024) return json({ status: 'file_too_large' }, 200, cors);
      fd = await req.formData();
      for (const [k, v] of fd.entries()) if (typeof v === 'string') body[k] = v;
    } else body = await req.json();
  } catch { return json({ status: 'bad_request' }, 400, cors); }
  const action = str(body.action, 20);

  // ------------------------------------------------------------- admin
  if (action?.startsWith('admin_')) {
    const jwt = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
    const { data: u } = await sb.auth.getUser(jwt);
    const uid = u?.user?.id;
    if (!uid) return json({ status: 'not_authorized' }, 401, cors);
    const can = async (level: string) => {
      const { data } = await sb.rpc('hotel_nid_user_access', { p_user: uid, p_level: level });
      return data === true;
    };

    if (action === 'admin_sign') {
      const ids = Array.isArray(body.employee_ids) ? (body.employee_ids as unknown[]).filter((x) => typeof x === 'string' && UUID.test(x)) as string[] : [];
      const purpose = body.purpose === 'export' ? 'export' : 'view';
      const originals = body.originals === true;
      if (ids.length === 0 || ids.length > 40) return json({ status: 'bad_request' }, 400, cors);
      if (!(await can(purpose === 'export' && ids.length > 1 ? 'export' : 'view'))) return json({ status: 'not_authorized' }, 403, cors);
      const { data: docs, error } = await sb.rpc('hotel_nid_doc_paths', { p_employee_ids: ids });
      if (error) { console.error('nid paths error', error.message); return json({ status: 'server_error' }, 500, cors); }
      const seconds = purpose === 'export' ? EXPORT_SECONDS : VIEW_SECONDS;
      const want: { emp: string; key: string; path: string }[] = [];
      for (const [emp, d] of Object.entries(docs as Record<string, Record<string, Record<string, string | null>>>)) {
        for (const side of ['front', 'back']) {
          if (d[side]?.normalized_path) want.push({ emp, key: side, path: d[side].normalized_path! });
          if (originals && d[side]?.original_path) want.push({ emp, key: `${side}_original`, path: d[side].original_path! });
        }
        if (originals && d.combined_source_pdf?.original_path) want.push({ emp, key: 'combined_pdf', path: d.combined_source_pdf.original_path! });
      }
      const out: Record<string, Record<string, unknown>> = {};
      for (const id of ids) out[id] = {};
      if (want.length) {
        const uniq = [...new Set(want.map((w) => w.path))];
        const { data: s, error: se } = await sb.storage.from(BUCKET).createSignedUrls(uniq, seconds);
        if (se) { console.error('nid sign error', se.message); return json({ status: 'server_error' }, 500, cors); }
        const map = new Map((s ?? []).map((x) => [x.path, x.signedUrl]));
        for (const w of want) {
          const d = (docs as Record<string, Record<string, Record<string, unknown>>>)[w.emp];
          const side = w.key.replace('_original', '').replace('combined_pdf', 'combined_source_pdf');
          out[w.emp][w.key] = { url: map.get(w.path) ?? null, mime_type: d[side]?.mime_type, filename: d[side]?.filename, uploaded_at: d[side]?.uploaded_at };
        }
      }
      const logAction = purpose === 'export' ? 'nid_export_access' : 'nid_viewed';
      if (ids.length === 1) await sb.rpc('hotel_nid_log', { p_actor: uid, p_actor_type: 'admin', p_employee: ids[0], p_action: logAction, p_details: { originals } });
      else await sb.rpc('hotel_nid_log', { p_actor: uid, p_actor_type: 'admin', p_employee: null, p_action: logAction, p_details: { originals, employee_ids: ids } });
      return json({ status: 'ok', expires_in: seconds, documents: out }, 200, cors);
    }

    if (action === 'admin_upload') {
      if (!fd) return json({ status: 'bad_request' }, 400, cors);
      if (!(await can('manage'))) return json({ status: 'not_authorized' }, 403, cors);
      const emp = str(body.employee_id, 40);
      const side = str(body.side, 10);
      if (!emp || !UUID.test(emp) || !side || !['front', 'back', 'combined'].includes(side)) return json({ status: 'bad_request' }, 400, cors);
      const { data: exists } = await sb.from('employees').select('id').eq('id', emp).maybeSingle();
      if (!exists) return json({ status: 'employee_not_found' }, 200, cors);
      const { data: st } = await sb.rpc('public_hotel_nid_settings');
      const max = Number(st?.max_file_size_mb ?? 10) * 1024 * 1024;
      const r = await storeUpload(sb, emp, uid, 'admin', side, fd, max);
      return json(r, 200, cors);
    }

    if (action === 'admin_purge') {
      if (!(await can('super'))) return json({ status: 'not_authorized' }, 403, cors);
      if (str(body.confirm, 40) !== 'DELETE NID DATA') return json({ status: 'confirmation_required' }, 200, cors);
      const emp = str(body.employee_id, 40);
      if (emp && !UUID.test(emp)) return json({ status: 'bad_request' }, 400, cors);
      const { data: r, error } = await sb.rpc('hotel_nid_purge', { p_employee: emp });
      if (error) { console.error('nid purge error', error.message); return json({ status: 'server_error' }, 500, cors); }
      const paths = (r.paths ?? []) as string[];
      let removed = 0;
      for (let i = 0; i < paths.length; i += 100) {
        const { data: rm } = await sb.storage.from(BUCKET).remove(paths.slice(i, i + 100));
        removed += rm?.length ?? 0;
      }
      await sb.rpc('hotel_nid_log', { p_actor: uid, p_actor_type: 'admin', p_employee: emp, p_action: 'nid_data_deleted',
                                      p_details: { submissions: r.submissions_deleted, files: removed, scope: emp ? 'employee' : 'all' } });
      return json({ status: 'ok', submissions_deleted: r.submissions_deleted, files_deleted: removed }, 200, cors);
    }
    return json({ status: 'bad_request' }, 400, cors);
  }

  // ---------------------------------------------------------- employee
  if (action === 'verify') {
    const role = str(body.role, 8)?.toUpperCase() ?? null;
    const code = str(body.code, 64);
    const pin = str(body.pin, 32);
    if (!role || !ROLES.has(role)) return json({ status: 'invalid_role' }, 200, cors);
    if (!code) return json({ status: 'invalid_code' }, 200, cors);
    if (!pin) return json({ status: 'pin_required' }, 200, cors);
    const token = randomToken();
    const { data: v, error } = await sb.rpc('hotel_nid_employee_begin',
      { p_role: role, p_code: code, p_pin: pin, p_ip: clientIp(req), p_token_hash: await sha256Hex(token) });
    if (error) { console.error('nid verify error', error.message); return json({ status: 'server_error' }, 500, cors); }
    if (v.status !== 'ok') return json({ status: v.status }, 200, cors);
    let photo: string | null = null;
    if (v.photo_path) {
      const { data: s } = await sb.storage.from(PHOTO_BUCKET).createSignedUrl(v.photo_path, 600);
      photo = s?.signedUrl ?? null;
    }
    return json({ status: 'ok', token, employee: v.employee, photo_url: photo, nid: v.nid }, 200, cors);
  }

  const token = str(body.token, 80);
  if (!token || !/^[0-9a-f]{64}$/.test(token)) return json({ status: 'session_expired' }, 200, cors);
  const { data: employeeId } = await sb.rpc('hotel_nid_session_employee', { p_token_hash: await sha256Hex(token) });
  if (!employeeId) return json({ status: 'session_expired' }, 200, cors);

  if (action === 'status') {
    const { data: st } = await sb.rpc('hotel_nid_state', { p_employee: employeeId });
    return json({ status: 'ok', nid: st }, 200, cors);
  }
  if (action === 'upload') {
    if (!fd) return json({ status: 'bad_request' }, 400, cors);
    const side = str(body.side, 10);
    if (!side || !['front', 'back', 'combined'].includes(side)) return json({ status: 'bad_request' }, 400, cors);
    const { data: st } = await sb.rpc('hotel_nid_state', { p_employee: employeeId });
    if (!st?.can_upload) return json({ status: st?.window_open ? 'nid_locked' : 'nid_closed', nid: st }, 200, cors);
    const max = Number(st?.settings?.max_file_size_mb ?? 10) * 1024 * 1024;
    const r = await storeUpload(sb, employeeId as string, null, 'employee', side, fd, max);
    return json(r, 200, cors);
  }
  if (action === 'remove') {
    const side = str(body.side, 10);
    if (side !== 'front' && side !== 'back') return json({ status: 'bad_request' }, 400, cors);
    const { data: r, error } = await sb.rpc('hotel_nid_employee_remove', { p_employee: employeeId, p_side: side });
    if (error) { console.error('nid remove error', error.message); return json({ status: 'server_error' }, 500, cors); }
    const rm = (r.removed_paths ?? []) as string[];
    if (rm.length) await sb.storage.from(BUCKET).remove(rm);
    return json({ status: r.status, nid: r.nid }, 200, cors);
  }
  if (action === 'submit') {
    const { data: r, error } = await sb.rpc('hotel_nid_employee_submit', { p_employee: employeeId });
    if (error) { console.error('nid submit error', error.message); return json({ status: 'server_error' }, 500, cors); }
    return json({ status: r.status, full_name: r.full_name, nid: r.nid }, 200, cors);
  }
  return json({ status: 'bad_request' }, 400, cors);
});
