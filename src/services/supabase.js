import { createClient } from '@supabase/supabase-js';
import { SUPABASE_ANON_KEY, SUPABASE_URL, isBackendConfigured } from '../config';

// One shared client. `null` when the backend has not been connected yet —
// every caller must handle that case and show "Backend not yet connected".
export const supabase = isBackendConfigured
  ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        flowType: 'implicit',
        storageKey: 'furoclav-admin-auth',
      },
    })
  : null;

export class BackendNotConfiguredError extends Error {
  constructor() {
    super('backend_not_configured');
    this.code = 'backend_not_configured';
  }
}

export function requireSupabase() {
  if (!supabase) throw new BackendNotConfiguredError();
  return supabase;
}

// Turns any thrown/returned error into a short code the UI can translate.
// Raw SQL / stack traces are never shown to public users.
export function toErrorCode(err) {
  if (!err) return 'unknown';
  if (err.code === 'backend_not_configured') return 'backend_not_configured';
  const msg = `${err.message || ''} ${err.details || ''}`.toLowerCase();
  if (err.name === 'TypeError' && msg.includes('fetch')) return 'network';
  if (msg.includes('failed to fetch') || msg.includes('networkerror') || msg.includes('load failed')) return 'network';
  if (err.code === '42501' || msg.includes('not_authorized') || msg.includes('permission denied')) return 'unauthorized';
  if (err.code === 'PGRST301' || err.status === 401) return 'unauthorized';
  if (err.status >= 500 || err.code === 'PGRST000' || err.code === 'PGRST002') return 'database';
  return 'unknown';
}
