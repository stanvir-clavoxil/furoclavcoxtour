// Hotel Room Booking – Mandatory NID Submission: API layer.
// Employees talk ONLY to the hotel-nid Edge Function (token session, no URLs
// to their documents are ever returned). Admin reads go through RPCs that
// check hotel permissions in the database; document URLs come from the Edge
// Function as short-lived signed URLs.
import { SUPABASE_ANON_KEY, SUPABASE_URL } from '../config';
import { requireSupabase, toErrorCode } from './supabase';

const FN_URL = () => `${SUPABASE_URL}/functions/v1/hotel-nid`;

async function authHeader(admin) {
  if (!admin) return `Bearer ${SUPABASE_ANON_KEY}`;
  const { data } = await requireSupabase().auth.getSession();
  const t = data?.session?.access_token;
  if (!t) throw Object.assign(new Error('unauthorized'), { code: 'unauthorized' });
  return `Bearer ${t}`;
}

async function callJson(body, { admin = false } = {}) {
  requireSupabase();
  let res;
  try {
    res = await fetch(FN_URL(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: SUPABASE_ANON_KEY, Authorization: await authHeader(admin) },
      body: JSON.stringify(body),
    });
  } catch { return { status: 'network' }; }
  let data = null;
  try { data = await res.json(); } catch { /* ignore */ }
  if (res.status === 401 || res.status === 403) return { status: 'unauthorized' };
  if (!data) return { status: res.ok ? 'unknown' : 'server_error' };
  return data;
}

/** Multipart upload with progress (XMLHttpRequest exposes upload progress). */
async function callMultipart(fields, files, onProgress, { admin = false } = {}) {
  requireSupabase();
  const fd = new FormData();
  Object.entries(fields).forEach(([k, v]) => fd.append(k, v));
  Object.entries(files).forEach(([k, f]) => f && fd.append(k, f, f.name || `${k}.jpg`));
  const auth = await authHeader(admin);
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', FN_URL());
    xhr.setRequestHeader('apikey', SUPABASE_ANON_KEY);
    xhr.setRequestHeader('Authorization', auth);
    xhr.timeout = 180_000;
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress?.(Math.round((e.loaded / e.total) * 100)); };
    xhr.onload = () => {
      let data = null;
      try { data = JSON.parse(xhr.responseText); } catch { /* ignore */ }
      if (xhr.status === 401 || xhr.status === 403) return resolve({ status: 'unauthorized' });
      resolve(data || { status: xhr.status >= 500 ? 'server_error' : 'unknown' });
    };
    xhr.onerror = () => resolve({ status: 'network' });
    xhr.ontimeout = () => resolve({ status: 'network' });
    xhr.send(fd);
  });
}

// ------------------------------------------------------------ employee
export const nidVerify = (role, code, pin) => callJson({ action: 'verify', role, code, pin });
export const nidStatus = (token) => callJson({ action: 'status', token });
export const nidRemove = (token, side) => callJson({ action: 'remove', token, side });
export const nidSubmit = (token) => callJson({ action: 'submit', token });
/** side: front | back → files { original, normalized }; combined → { original (pdf), normalized_front, normalized_back } */
export const nidUpload = (token, side, files, onProgress) => callMultipart({ action: 'upload', token, side }, files, onProgress);

export async function publicNidSettings() {
  const { data, error } = await requireSupabase().rpc('public_hotel_nid_settings');
  if (error) return null;
  return data;
}

// ------------------------------------------------------------ admin
async function rpc(name, args) {
  const { data, error } = await requireSupabase().rpc(name, args);
  if (error) throw Object.assign(new Error(error.message), { code: toErrorCode(error) });
  return data;
}
export async function hotelMyAccess() {
  try { return await rpc('hotel_nid_my_access'); } catch { return { view: false, manage: false, export: false, super: false }; }
}
export const adminNidList = () => rpc('hotel_nid_admin_list');
export const adminNidVerify = (employeeId, remarks = null) => rpc('hotel_nid_admin_verify', { p_employee: employeeId, p_remarks: remarks });
export const adminNidResubmit = (employeeId, reason) => rpc('hotel_nid_admin_request_resubmission', { p_employee: employeeId, p_reason: reason });
export const adminNidRemarks = (employeeId, remarks) => rpc('hotel_nid_admin_set_remarks', { p_employee: employeeId, p_remarks: remarks });
export const adminNidSettings = () => rpc('hotel_nid_get_settings');
export const adminNidUpdateSettings = (patch) => rpc('hotel_nid_update_settings', { p: patch });
export const adminNidPermissions = () => rpc('hotel_nid_list_permissions');
export const adminNidSetPermission = (userId, view, manage, exp) => rpc('hotel_nid_set_permission', { p_user: userId, p_view: view, p_manage: manage, p_export: exp });
export const adminNidExportStart = (format, ids, filters, filename) => rpc('hotel_nid_export_start', { p_format: format, p_employee_ids: ids, p_filters: filters, p_filename: filename });
export const adminNidExportUpdate = (job, processed, status, errors = null, tempPath = null) => rpc('hotel_nid_export_update', { p_job: job, p_processed: processed, p_status: status, p_errors: errors, p_temp_path: tempPath });
export const adminNidExportList = () => rpc('hotel_nid_export_list');
export const adminNidAccessLogs = (limit = 300) => rpc('hotel_nid_access_log_list', { p_limit: limit });
export async function adminNidLog(employeeId, action, details = null) {
  try { await rpc('hotel_nid_log_admin', { p_employee: employeeId, p_action: action, p_details: details }); } catch { /* logging must not block */ }
}

/** Short-lived signed URLs for up to 40 employees: { [employee_id]: { front: {url}, back: {url}, front_original?, back_original?, combined_pdf? } } */
export async function adminNidSign(employeeIds, { purpose = 'view', originals = false } = {}) {
  const r = await callJson({ action: 'admin_sign', employee_ids: employeeIds, purpose, originals }, { admin: true });
  if (r.status !== 'ok') throw Object.assign(new Error(r.status), { code: r.status });
  return r.documents;
}
export const adminNidUpload = (employeeId, side, files, onProgress) =>
  callMultipart({ action: 'admin_upload', employee_id: employeeId, side }, files, onProgress, { admin: true });
export const adminNidPurge = (employeeId, confirm) => callJson({ action: 'admin_purge', employee_id: employeeId, confirm }, { admin: true });

// Temporary export copies (private bucket, deleted at expiry)
const EXPORT_BUCKET = 'hotel-nid-exports';
export async function storeTemporaryExport(jobId, filename, blob) {
  const sb = requireSupabase();
  const path = `jobs/${jobId}/${filename.replace(/[^\w.\-]+/g, '_')}`;
  const { error } = await sb.storage.from(EXPORT_BUCKET).upload(path, blob, { contentType: blob.type || 'application/octet-stream', upsert: false });
  if (error) return null;
  return path;
}
export async function temporaryExportUrl(path) {
  const { data, error } = await requireSupabase().storage.from(EXPORT_BUCKET).createSignedUrl(path, 120, { download: true });
  if (error) return null;
  return data.signedUrl;
}
/** Marks expired jobs and deletes their temporary files. */
export async function expireExports() {
  try {
    const paths = await rpc('hotel_nid_export_expire');
    if (paths?.length) await requireSupabase().storage.from(EXPORT_BUCKET).remove(paths);
    return paths?.length || 0;
  } catch { return 0; }
}

// ------------------------------------------------------------ labels
export const NID_STATUS = {
  not_submitted: 'Not Submitted',
  front_uploaded: 'Front Side Uploaded',
  back_uploaded: 'Back Side Uploaded',
  draft_incomplete: 'Draft – Incomplete',
  both_sides_submitted: 'Both Sides Submitted',
  under_review: 'Under Review',
  verified: 'Verified',
  resubmission_required: 'Resubmission Required',
};
export const VERIFICATION_STATUS = {
  not_reviewed: 'Not Reviewed', pending: 'Pending Verification', verified: 'Verified', resubmission_required: 'Resubmission Required',
};
export const COMPLETE = new Set(['both_sides_submitted', 'under_review', 'verified']);
export const isComplete = (r) => COMPLETE.has(r.submission_status);
export const hasAny = (r) => !!(r.front_uploaded_at || r.back_uploaded_at);
export const STATUS_TONE = {
  not_submitted: 'bg-slate-100 text-slate-700',
  front_uploaded: 'bg-amber-100 text-amber-900',
  back_uploaded: 'bg-amber-100 text-amber-900',
  draft_incomplete: 'bg-amber-100 text-amber-900',
  both_sides_submitted: 'bg-emerald-100 text-emerald-900',
  under_review: 'bg-sky text-ocean',
  verified: 'bg-emerald-600 text-white',
  resubmission_required: 'bg-red-100 text-red-800',
};
