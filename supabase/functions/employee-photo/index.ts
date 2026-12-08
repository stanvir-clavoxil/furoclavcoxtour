// Edge Function: employee-photo
// Optional employee photograph upload during T-shirt registration.
// The employee is RE-VERIFIED on the server (role + code + PIN) on every call;
// the photo is stored in the PRIVATE bucket employee-photos with the service
// role, and only a short-lived signed URL is ever returned.
//
// POST { action: 'get',    role, code, pin }                     → { status, has_photo, can_upload, url? }
// POST { action: 'upload', role, code, pin, image: <base64>, filename? } → { status }
import { createClient } from 'npm:@supabase/supabase-js@2';
import { clientIp, corsHeaders, json, str } from '../_shared/cors.ts';

const ROLES = new Set(['PSO', 'DSM']);
const MAX_BYTES = 3 * 1024 * 1024;   // the browser sends an optimised ~800×800 JPEG (≈100–300 KB)
const BUCKET = 'employee-photos';
const SIGNED_URL_SECONDS = 120;

function sniff(b: Uint8Array): { type: string; ext: string } | null {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { type: 'image/jpeg', ext: 'jpg' };
  if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return { type: 'image/png', ext: 'png' };
  if (b.length > 12 && String.fromCharCode(...b.slice(0, 4)) === 'RIFF' && String.fromCharCode(...b.slice(8, 12)) === 'WEBP') return { type: 'image/webp', ext: 'webp' };
  return null;
}

function decodeBase64(s: string): Uint8Array | null {
  try {
    const clean = s.replace(/^data:image\/[a-z]+;base64,/i, '').replace(/\s/g, '');
    if (clean.length > Math.ceil(MAX_BYTES / 3) * 4 + 8) return null;
    const bin = atob(clean);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch { return null; }
}

Deno.serve(async (req: Request) => {
  const cors = corsHeaders(req);
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ status: 'method_not_allowed' }, 405, cors);

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json({ status: 'bad_request' }, 400, cors); }

  const action = str(body.action, 10);
  const role = str(body.role, 8)?.toUpperCase() ?? null;
  const code = str(body.code, 64);
  const pin = str(body.pin, 32);
  if (action !== 'get' && action !== 'upload') return json({ status: 'bad_request' }, 400, cors);
  if (!role || !ROLES.has(role)) return json({ status: 'invalid_role' }, 200, cors);
  if (!code) return json({ status: 'invalid_code' }, 200, cors);
  if (!pin) return json({ status: 'pin_required' }, 200, cors);

  let bytes: Uint8Array | null = null;
  let kind: { type: string; ext: string } | null = null;
  if (action === 'upload') {
    if (typeof body.image !== 'string') return json({ status: 'image_required' }, 200, cors);
    bytes = decodeBase64(body.image);
    if (!bytes || bytes.length === 0 || bytes.length > MAX_BYTES) return json({ status: 'image_too_large' }, 200, cors);
    kind = sniff(bytes);
    if (!kind) return json({ status: 'invalid_image' }, 200, cors);
  }

  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    { auth: { persistSession: false, autoRefreshToken: false } });

  const { data: v, error: vErr } = await supabase.rpc('photo_verify_employee',
    { p_role: role, p_code: code, p_pin: pin, p_client_ip: clientIp(req) });
  if (vErr) { console.error('photo verify error', vErr.code, vErr.message); return json({ status: 'server_error' }, 500, cors); }
  if (v.status !== 'ok') return json({ status: v.status }, 200, cors);
  const employeeId = v.employee_id as string;

  if (action === 'get') {
    let url: string | null = null;
    if (v.has_photo) {
      const { data: p } = await supabase.rpc('photo_current_path', { p_employee_id: employeeId });
      if (p) {
        const { data: s } = await supabase.storage.from(BUCKET).createSignedUrl(p as string, SIGNED_URL_SECONDS);
        url = s?.signedUrl ?? null;
      }
    }
    return json({ status: 'ok', has_photo: v.has_photo, can_upload: v.can_upload, url }, 200, cors);
  }

  if (!v.can_upload) return json({ status: v.has_photo ? 'photo_locked' : 'photo_upload_closed' }, 200, cors);

  const path = `emp/${employeeId}/${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${kind!.ext}`;
  const { error: upErr } = await supabase.storage.from(BUCKET).upload(path, bytes!, { contentType: kind!.type, upsert: false });
  if (upErr) { console.error('photo upload error', upErr.message); return json({ status: 'upload_failed' }, 500, cors); }

  const filename = str(body.filename, 120) ?? `photo.${kind!.ext}`;
  const { data: reg, error: regErr } = await supabase.rpc('photo_register_employee_upload',
    { p_employee_id: employeeId, p_path: path, p_filename: filename });
  if (regErr || reg?.status !== 'ok') {
    console.error('photo register error', regErr?.message);
    await supabase.storage.from(BUCKET).remove([path]);
    return json({ status: 'server_error' }, 500, cors);
  }
  const old = (reg.replaced_paths ?? []) as string[];
  if (old.length) await supabase.storage.from(BUCKET).remove(old);   // keep only the active photo
  return json({ status: 'ok' }, 200, cors);
});
