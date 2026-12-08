import { requireSupabase, toErrorCode } from './supabase';

async function rpc(name, args) {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc(name, args);
  if (error) throw Object.assign(new Error(error.message), { code: toErrorCode(error), raw: error });
  return data;
}
async function select(table, build) {
  const sb = requireSupabase();
  const { data, error } = await build(sb.from(table));
  if (error) throw Object.assign(new Error(error.message), { code: toErrorCode(error) });
  return data;
}

export const listSessions = () => select('raffle_sessions', (q) => q.select('*').order('created_at', { ascending: false }));
export const getSession = (id) => select('raffle_sessions', (q) => q.select('*').eq('id', id).maybeSingle());
export const getGifts = (id) => select('raffle_gifts', (q) => q.select('*').eq('session_id', id).order('gift_number', { ascending: false }));
export async function getWinners(id) {
  const rows = await select('raffle_winners', (q) => q.select('*, raffle_participants(full_name_snapshot, designation_snapshot, region_name_snapshot, employee_code_snapshot, is_fictional, employee_id)').eq('session_id', id).order('gift_number', { ascending: false }).order('draw_attempt'));
  return attachPhotoPaths(rows);
}
// current active photo path per winner (photos can be added after selection)
export async function attachPhotoPaths(rows) {
  const ids = [...new Set(rows.map((r) => r.employee_id).filter(Boolean))];
  if (!ids.length) return rows;
  const photos = await select('employee_photos', (q) => q.select('employee_id, storage_path').eq('photo_status', 'active').in('employee_id', ids));
  const m = Object.fromEntries(photos.map((p) => [p.employee_id, p.storage_path]));
  return rows.map((r) => ({ ...r, photo_path: m[r.employee_id] || null }));
}
export const getParticipants = (id) => select('raffle_participants', (q) => q.select('*').eq('session_id', id).order('region_name_snapshot').order('employee_code_snapshot').limit(5000));
export const getLiveState = (id) => select('raffle_live_state', (q) => q.select('*').eq('session_id', id).maybeSingle());
export const getAudit = (id) => select('raffle_audit_logs', (q) => q.select('*').eq('session_id', id).order('created_at', { ascending: false }).limit(1000));
export const listConfirmedWinners = () => select('raffle_winners', (q) => q.select('*, raffle_sessions!inner(session_name, is_rehearsal, status), raffle_gifts(gift_name), raffle_participants(full_name_snapshot, designation_snapshot, region_name_snapshot, employee_code_snapshot)').eq('winner_status', 'confirmed').order('gift_number')).then(attachPhotoPaths);

export const createSession = (name, totalGifts, isRehearsal, rules) => rpc('raffle_create_session', { p_name: name, p_total_gifts: totalGifts, p_is_rehearsal: isRehearsal, p_rules: rules ?? null });
export const updateSession = (id, patch) => rpc('raffle_update_session', { p_session: id, p_patch: patch });
export const updateGift = (id, patch) => rpc('raffle_update_gift', { p_gift: id, p_patch: patch });
export const previewParticipants = (rules) => rpc('raffle_preview_participants', { p_rules: rules });
export const setReady = (id) => rpc('raffle_set_ready', { p_session: id });
export const startSession = (id) => rpc('raffle_start_session', { p_session: id });
export const drawWinner = (id, giftNumber, key) => rpc('raffle_draw', { p_session: id, p_gift_number: giftNumber, p_idempotency_key: key });
export const confirmWinner = (winnerId) => rpc('raffle_confirm_winner', { p_winner: winnerId });
export const redrawWinner = (winnerId, reason, explanation) => rpc('raffle_redraw', { p_winner: winnerId, p_reason: reason, p_explanation: explanation });
export const setStage = (id, stage, payload) => rpc('raffle_set_stage', { p_session: id, p_stage: stage, p_payload: payload ?? null });
export const refreshWinner = (id) => rpc('raffle_refresh_winner', { p_session: id });
export const setStatus = (id, action) => rpc('raffle_set_status', { p_session: id, p_action: action });
export const markCollected = (winnerId, collected) => rpc('raffle_mark_collected', { p_winner: winnerId, p_collected: collected });
export const resetRehearsal = () => rpc('raffle_reset_rehearsal', {});

export async function uploadGiftImage(sessionId, file) {
  const sb = requireSupabase();
  const ext = (file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z]/g, '') || 'jpg';
  const path = `${sessionId}/${Date.now()}.${ext}`;
  const { error } = await sb.storage.from('raffle-gifts').upload(path, file, { contentType: file.type, upsert: false });
  if (error) throw Object.assign(new Error(error.message), { code: toErrorCode(error) });
  return sb.storage.from('raffle-gifts').getPublicUrl(path).data.publicUrl;
}

export const newIdempotencyKey = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

export const REDRAW_REASONS = [
  { id: 'absent', label: 'Winner absent' },
  { id: 'declined', label: 'Winner declined the gift' },
  { id: 'ineligible', label: 'Winner found ineligible' },
  { id: 'unidentified', label: 'Winner could not be identified' },
];
export const giftLabel = (g) => (g.gift_number === 1 ? 'Grand Prize' : `Gift No. ${g.gift_number}`);
