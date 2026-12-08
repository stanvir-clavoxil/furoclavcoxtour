import { SUPABASE_ANON_KEY, SUPABASE_URL } from '../config';
import { requireSupabase, toErrorCode } from './supabase';

export const PHOTO_SIZE = 800;          // optimised square output (px)
export const PHOTO_QUALITY = 0.86;      // JPEG quality

// Renders the cropped/zoomed/rotated photo to an 800×800 JPEG Blob.
// state: { zoom (>=1), x, y (offset in output px), rotation (deg, multiple of 90) }
export function renderSquarePhoto(img, state, out = PHOTO_SIZE) {
  const c = document.createElement('canvas');
  c.width = out; c.height = out;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, out, out);
  drawPhoto(ctx, img, state, out);
  return new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error('encode'))), 'image/jpeg', PHOTO_QUALITY));
}

export function drawPhoto(ctx, img, { zoom = 1, x = 0, y = 0, rotation = 0 }, out) {
  const rot = ((rotation % 360) + 360) % 360;
  const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
  const rw = rot % 180 === 0 ? w : h, rh = rot % 180 === 0 ? h : w;
  const base = Math.max(out / rw, out / rh);             // cover
  const s = base * zoom;
  ctx.save();
  ctx.translate(out / 2 + x, out / 2 + y);
  ctx.rotate((rot * Math.PI) / 180);
  ctx.drawImage(img, (-w * s) / 2, (-h * s) / 2, w * s, h * s);
  ctx.restore();
}

// keep the square fully covered while panning
export function clampPan(img, state, out) {
  const rot = ((state.rotation % 360) + 360) % 360;
  const w = img.naturalWidth, h = img.naturalHeight;
  const rw = rot % 180 === 0 ? w : h, rh = rot % 180 === 0 ? h : w;
  const s = Math.max(out / rw, out / rh) * state.zoom;
  const mx = Math.max(0, (rw * s - out) / 2), my = Math.max(0, (rh * s - out) / 2);
  return { ...state, x: Math.min(mx, Math.max(-mx, state.x)), y: Math.min(my, Math.max(-my, state.y)) };
}

export function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1]);
    r.onerror = () => reject(new Error('read'));
    r.readAsDataURL(blob);
  });
}

async function callPhotoFn(payload) {
  try {
    const res = await fetch(`${SUPABASE_URL}/functions/v1/employee-photo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}` },
      body: JSON.stringify(payload),
    });
    if (res.status >= 500) return { status: 'server_error' };
    return await res.json();
  } catch {
    return { status: 'network' };
  }
}

// Employee self-service (re-verifies role + code + PIN on the server every time)
export const getMyPhoto = ({ role, code, pin }) => callPhotoFn({ action: 'get', role, code, pin });
export async function uploadMyPhoto({ role, code, pin, blob, filename }) {
  const image = await blobToBase64(blob);
  return callPhotoFn({ action: 'upload', role, code, pin, image, filename: filename || 'photo.jpg' });
}

// ---------------- admin ----------------
const BUCKET = 'employee-photos';

export async function adminUploadPhoto(employeeId, blob, filename, bulk = false) {
  const sb = requireSupabase();
  const path = `emp/${employeeId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
  const { error } = await sb.storage.from(BUCKET).upload(path, blob, { contentType: 'image/jpeg', upsert: false });
  if (error) throw Object.assign(new Error(error.message), { code: toErrorCode(error) });
  const { data, error: e2 } = await sb.rpc('admin_set_employee_photo', { p_employee_id: employeeId, p_path: path, p_filename: filename || null, p_bulk: bulk });
  if (e2 || data?.status !== 'ok') {
    await sb.storage.from(BUCKET).remove([path]);
    throw Object.assign(new Error('register'), { code: e2 ? toErrorCode(e2) : data?.status || 'unknown' });
  }
  if (data.replaced_paths?.length) await sb.storage.from(BUCKET).remove(data.replaced_paths);
  return data;
}

export async function adminRemovePhoto(employeeId) {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('admin_remove_employee_photo', { p_employee_id: employeeId });
  if (error) throw Object.assign(new Error(error.message), { code: toErrorCode(error) });
  if (data.removed_paths?.length) await sb.storage.from(BUCKET).remove(data.removed_paths);
  return data;
}

// Short-lived signed URLs (default 5 minutes); never stored or exported.
export async function signedPhotoUrls(paths, seconds = 300) {
  const sb = requireSupabase();
  const list = [...new Set(paths.filter(Boolean))];
  if (!list.length) return {};
  const { data, error } = await sb.storage.from(BUCKET).createSignedUrls(list, seconds);
  if (error) return {};
  const out = {};
  for (const d of data || []) if (d.signedUrl) out[d.path] = d.signedUrl.startsWith('http') ? d.signedUrl : `${SUPABASE_URL}/storage/v1${d.signedUrl}`;
  return out;
}

export async function fetchActivePhotos() {
  const sb = requireSupabase();
  const { data, error } = await sb.from('employee_photos').select('employee_id, storage_path, original_filename, upload_source, created_at').eq('photo_status', 'active');
  if (error) throw Object.assign(new Error(error.message), { code: toErrorCode(error) });
  return data;
}

// Load a File into an <img> and produce an 800×800 cover-cropped JPEG (bulk admin uploads)
export async function fileToSquareJpeg(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    return await renderSquarePhoto(img, { zoom: 1, x: 0, y: 0, rotation: 0 });
  } finally { URL.revokeObjectURL(url); }
}
