import { DEFAULT_ASSETS, DEFAULT_SETTINGS } from '../config';
import { supabase } from './supabase';

let cache = null;

// Public campaign settings: from the database when connected, otherwise the
// approved defaults. Never throws — the public site must always render.
export async function loadPublicSettings({ force = false } = {}) {
  if (cache && !force) return cache;
  let s = { ...DEFAULT_SETTINGS, source: 'defaults', serverOffsetMs: 0 };
  if (supabase) {
    try {
      const t0 = Date.now();
      const { data, error } = await supabase.rpc('public_campaign_settings');
      if (!error && data) {
        const t1 = Date.now();
        const server = data.server_time ? new Date(data.server_time).getTime() : NaN;
        s = { ...s, ...data, source: 'database',
              serverOffsetMs: Number.isFinite(server) ? server - (t0 + t1) / 2 : 0 };
      } else {
        s.source = 'defaults_backend_error';
      }
    } catch {
      s.source = 'defaults_backend_error';
    }
  }
  s.assets = {
    profileFrame: s.profile_frame_url || DEFAULT_ASSETS.profileFrame,
    timelineFrame: s.timeline_frame_url || DEFAULT_ASSETS.timelineFrame,
    tshirt: s.tshirt_image_url || DEFAULT_ASSETS.tshirt,
    tshirtFull: s.tshirt_image_url || DEFAULT_ASSETS.tshirtFull,
    logo: s.logo_url || DEFAULT_ASSETS.logo,
    logoWebp: s.logo_url ? null : DEFAULT_ASSETS.logoWebp,
  };
  cache = s;
  return s;
}

export function clearSettingsCache() {
  cache = null;
}
