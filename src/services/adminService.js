import { SUPABASE_URL } from '../config';
import { requireSupabase, toErrorCode } from './supabase';

// ---------------- auth ----------------
export async function signIn(email, password) {
  const sb = requireSupabase();
  const { data, error } = await sb.auth.signInWithPassword({ email: email.trim(), password });
  if (error) {
    const code = /invalid login/i.test(error.message) ? 'invalid_login' : toErrorCode(error);
    throw Object.assign(new Error(code), { code });
  }
  return data.session;
}
export async function signOut() {
  const sb = requireSupabase();
  await sb.auth.signOut();
}
export async function sendPasswordReset(email) {
  const sb = requireSupabase();
  const redirectTo = `${window.location.origin}${import.meta.env.BASE_URL}`;
  const { error } = await sb.auth.resetPasswordForEmail(email.trim(), { redirectTo });
  if (error) throw Object.assign(new Error('reset_failed'), { code: toErrorCode(error) });
}
export async function updatePassword(password) {
  const sb = requireSupabase();
  const { error } = await sb.auth.updateUser({ password });
  if (error) throw Object.assign(new Error(error.message), { code: 'update_failed' });
}
export async function getSession() {
  const sb = requireSupabase();
  const { data } = await sb.auth.getSession();
  return data.session;
}
// Backend-verified admin profile of the current user (null = not an admin)
export async function getMyAdminProfile() {
  const sb = requireSupabase();
  const { data: s } = await sb.auth.getSession();
  if (!s.session) return null;
  const { data, error } = await sb.from('admin_profiles').select('user_id, email, full_name, role, is_active')
    .eq('user_id', s.session.user.id).maybeSingle();
  if (error) throw Object.assign(new Error('profile'), { code: toErrorCode(error) });
  return data && data.is_active ? data : null;
}

// ---------------- reads ----------------
async function fetchAll(table, select = '*', build = (q) => q, pageSize = 1000) {
  const sb = requireSupabase();
  const out = [];
  for (let from = 0; ; from += pageSize) {
    let q = sb.from(table).select(select).range(from, from + pageSize - 1);
    q = build(q);
    const { data, error } = await q;
    if (error) throw Object.assign(new Error(error.message), { code: toErrorCode(error) });
    out.push(...data);
    if (data.length < pageSize) break;
  }
  return out;
}

export const fetchMaster = () => fetchAll('v_employee_master', '*', (q) => q.order('region_name').order('employee_code'));
export const fetchRegionSummary = () => fetchAll('v_region_summary', '*', (q) => q.order('region_name'));
export const fetchDesignationSummary = () => fetchAll('v_designation_summary', '*', (q) => q.order('designation'));
export const fetchSizeSummary = () => fetchAll('v_size_summary', '*', (q) => q.order('sort_order'));
export const fetchAnalytics = () => fetchAll('campaign_analytics', '*');
export const fetchAuditLogs = ({ limit = 500, action, employeeId } = {}) => {
  const sb = requireSupabase();
  let q = sb.from('audit_logs').select('*').order('created_at', { ascending: false }).limit(limit);
  if (action) q = q.eq('action_type', action);
  if (employeeId) q = q.eq('employee_id', employeeId);
  return q.then(({ data, error }) => { if (error) throw Object.assign(new Error(error.message), { code: toErrorCode(error) }); return data; });
};
export const fetchSizeHistory = () => fetchAll('audit_logs', 'employee_id, action_type, old_value, new_value, created_at, actor_type',
  (q) => q.in('action_type', ['size_submitted', 'size_set_by_admin', 'size_corrected', 'size_updated_by_employee', 'submission_reset']).order('created_at'));
export const fetchAdmins = () => fetchAll('admin_profiles', 'user_id, email, full_name, role, is_active, created_at');

export async function fetchSettings() {
  const sb = requireSupabase();
  const { data, error } = await sb.from('campaign_settings').select('*').limit(1).maybeSingle();
  if (error) throw Object.assign(new Error(error.message), { code: toErrorCode(error) });
  return data;
}
export async function verificationStats() {
  return rpc('admin_verification_stats');
}

// ---------------- writes ----------------
async function rpc(name, args) {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc(name, args);
  if (error) throw Object.assign(new Error(error.message), { code: toErrorCode(error), raw: error });
  return data;
}
export const importEmployees = (rows, options) => rpc('admin_import_employees', { p_rows: rows, p_options: options });
export const setSize = (employeeId, size, reason) => rpc('admin_set_size', { p_employee_id: employeeId, p_size: size, p_reason: reason || null });
export const resetSubmission = (employeeId, reason) => rpc('admin_reset_submission', { p_employee_id: employeeId, p_reason: reason || null });
export const generatePins = (onlyMissing) => rpc('admin_generate_pins', { p_only_missing: onlyMissing });
export const setPinsToCode = (onlyMissing) => rpc('admin_set_pins_to_code', { p_only_missing: !!onlyMissing });
export const setEmployeePin = (employeeId, pin) => rpc('admin_set_employee_pin', { p_employee_id: employeeId, p_pin: pin || null });
export const logExport = (kind, rows) => rpc('admin_log_export', { p_kind: kind, p_rows: rows ?? null }).catch(() => null);

export async function updateEmployee(id, patch) {
  const sb = requireSupabase();
  const { data, error } = await sb.from('employees').update(patch).eq('id', id).select().maybeSingle();
  if (error) throw Object.assign(new Error(error.message), { code: error.code === '23505' ? 'duplicate_code' : toErrorCode(error) });
  if (!data) throw Object.assign(new Error('not_authorized'), { code: 'unauthorized' });
  return data;
}
export async function updateSettings(id, patch) {
  const sb = requireSupabase();
  const { data: s } = await sb.auth.getSession();
  const { data, error } = await sb.from('campaign_settings').update({ ...patch, updated_by: s.session?.user?.id ?? null })
    .eq('id', id).select().maybeSingle();
  if (error) throw Object.assign(new Error(error.message), { code: toErrorCode(error) });
  if (!data) throw Object.assign(new Error('not_authorized'), { code: 'unauthorized' });
  return data;
}

// Uploads a campaign asset to the public `campaign-assets` bucket (admin only via storage RLS).
export async function uploadAsset(file, name) {
  const sb = requireSupabase();
  const ext = (file.name.split('.').pop() || 'bin').toLowerCase();
  const path = `${name}-${Date.now()}.${ext}`;
  const { error } = await sb.storage.from('campaign-assets').upload(path, file, { upsert: false, contentType: file.type, cacheControl: '3600' });
  if (error) throw Object.assign(new Error(error.message), { code: toErrorCode(error) });
  return `${SUPABASE_URL}/storage/v1/object/public/campaign-assets/${path}`;
}

// Invite another admin through the server-side Edge Function (super admins only).
export async function inviteAdmin({ email, fullName, role }) {
  const sb = requireSupabase();
  const { data, error } = await sb.functions.invoke('admin-users', {
    body: { action: 'invite', email, full_name: fullName, role, redirect_to: `${window.location.origin}${import.meta.env.BASE_URL}` },
  });
  if (error) throw Object.assign(new Error('invite_failed'), { code: 'invite_failed' });
  return data;
}

async function adminUsers(body) {
  const sb = requireSupabase();
  const { data, error } = await sb.functions.invoke('admin-users', { body });
  if (error) throw Object.assign(new Error('admin_users_failed'), { code: 'unknown' });
  return data;
}
export const setAdminRole = (userId, role) => adminUsers({ action: 'set_role', user_id: userId, role });
export const setAdminActive = (userId, isActive) => adminUsers({ action: 'set_active', user_id: userId, is_active: isActive });
export { rpc as adminRpc };
