// Runtime configuration. Only PUBLIC values may live here (they ship in the bundle).
const env = import.meta.env || { BASE_URL: '/' };

export const SUPABASE_URL = (env.VITE_SUPABASE_URL || '').trim();
export const SUPABASE_ANON_KEY = (env.VITE_SUPABASE_ANON_KEY || '').trim();
export const REGISTRATION_VIA = (env.VITE_REGISTRATION_VIA || 'rpc').trim() === 'edge' ? 'edge' : 'rpc';

export const isBackendConfigured =
  /^https?:\/\/.+/.test(SUPABASE_URL) && SUPABASE_ANON_KEY.length > 20 && !SUPABASE_URL.includes('YOUR-PROJECT');

// Absolute URL of a file in /public, respecting the GitHub Pages sub-path.
export const asset = (path) => `${env.BASE_URL}${path.replace(/^\//, '')}`;

export const DEFAULT_ASSETS = {
  profileFrame: asset('assets/profile-frame.png'),
  timelineFrame: asset('assets/timeline-frame.png'),
  tshirt: asset('assets/tshirt-design.webp'),
  // Full-resolution PNG for the enlarge/zoom view.
  tshirtFull: asset('assets/tshirt-design.png'),
};

// Campaign defaults (used until/unless the database provides settings).
export const DEFAULT_SETTINGS = {
  campaign_title: 'Furoclav Celebration 2026',
  campaign_message: 'We Are Coming to Celebrate!',
  tagline: 'Celebrate Success. Create Memories. Together.',
  destination: "Cox's Bazar",
  event_start_date: '2026-12-14T00:00:00+06:00',
  event_end_date: '2026-12-16T00:00:00+06:00', // end of 15 December (BST)
  registration_open: true,
  registration_status: 'open',
  allow_size_update: false,
  verification_mode: 'pin',
  analytics_enabled: false,
  profile_frame_url: null,
  timeline_frame_url: null,
  tshirt_image_url: null,
  size_chart_url: null,
  homepage_announcement: null,
};

export const MAX_UPLOAD_MB = Number(env.VITE_MAX_UPLOAD_MB || 15);
export const SIZES = ['S', 'M', 'L', 'XL', 'XXL', 'XXXL'];
// Codes are unique per role (the same code can belong to a PSO and to an RH).
export const ROLES = [
  { id: 'PSO', label: 'PSO', hint: 'Pharmaceutical Sales Officer' },
  { id: 'DSM', label: 'DSM', hint: 'District Sales Manager' },
  { id: 'RH', label: 'RH', hint: 'Regional Head' },
];
