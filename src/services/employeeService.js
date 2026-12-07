import { REGISTRATION_VIA, ROLES, SUPABASE_ANON_KEY, SUPABASE_URL } from '../config';
import { requireSupabase, toErrorCode } from './supabase';

// Same normalisation as the database: keep text + leading zeros + case, remove all spaces.
export function normalizeCode(code) {
  return String(code ?? '').replace(/\s+/g, '');
}
export function isValidCode(code) {
  return /^[A-Za-z0-9._/-]{1,32}$/.test(code);
}
export const isValidRole = (role) => ROLES.some((r) => r.id === role);

async function callEdge(payload) {
  const res = await fetch(`${SUPABASE_URL}/functions/v1/registration`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}` },
    body: JSON.stringify(payload),
  });
  if (res.status >= 500) return { status: 'server_error' };
  return res.json();
}

// Calls the restricted backend API. Returns { status, ... } — never throws raw errors.
export async function registrationCall(action, { role, code, pin, size }) {
  try {
    const sb = requireSupabase();
    if (!isValidRole(role)) return { status: 'role_required' };
    const c = normalizeCode(code);
    if (!isValidCode(c)) return { status: 'invalid_code' };
    if (REGISTRATION_VIA === 'edge') return await callEdge({ action, role, code: c, pin: pin || null, size: size || null });
    const { data, error } = action === 'lookup'
      ? await sb.rpc('lookup_employee', { p_role: role, p_code: c, p_pin: pin || null })
      : await sb.rpc('submit_tshirt_size', { p_role: role, p_code: c, p_size: size || null, p_pin: pin || null });
    if (error) return { status: toErrorCode(error) === 'network' ? 'network' : 'database' };
    return data || { status: 'unknown' };
  } catch (err) {
    return { status: toErrorCode(err) };
  }
}

export const lookupEmployee = (role, code, pin) => registrationCall('lookup', { role, code, pin });
