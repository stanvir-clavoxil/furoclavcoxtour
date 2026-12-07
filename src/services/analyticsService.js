import { supabase } from './supabase';

// Anonymous aggregate counter (no personal data, no photo). Fire-and-forget.
export function trackEvent(type) {
  if (!supabase) return;
  supabase.rpc('track_event', { p_event_type: type }).then(() => {}, () => {});
}
