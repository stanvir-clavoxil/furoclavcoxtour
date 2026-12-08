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
  // Lossless WebP copies, verified pixel-identical (RGBA) to the approved PNG originals.
  profileFrame: asset('assets/profile-frame.webp'),
  timelineFrame: asset('assets/timeline-frame.webp'),
  // Official Furoclav logo (unaltered; proportional scaling only).
  logo: asset('assets/furoclav-logo.png'),
  logoWebp: asset('assets/furoclav-logo.webp'),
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
  logo_url: null,
  photo_upload_enabled: true,
  allow_photo_update: true,
  raffle: { status: 'coming_soon', total_gifts: null },
};

export const ADMIN_ROLES = [
  { id: 'super_admin', label: 'Super Admin', text: 'Full access: users and roles, settings, employee data, photos, reports, raffle configuration, redraw approvals, audit logs.' },
  { id: 'campaign_admin', label: 'Campaign Admin', text: 'Employee data, T-shirt submissions, photographs, reports and campaign settings.' },
  { id: 'raffle_operator', label: 'Raffle Operator', text: 'Create and run raffle sessions: draw, confirm, redraw with reason, control the presentation screen.' },
  { id: 'gift_coordinator', label: 'Gift Coordinator', text: 'View confirmed winners and record gift collection.' },
  { id: 'viewer', label: 'Viewer', text: 'Read-only dashboards and reports; may open the presentation screen.' },
];
export const roleLabel = (r) => ADMIN_ROLES.find((x) => x.id === r)?.label || r;

export const MAX_UPLOAD_MB = Number(env.VITE_MAX_UPLOAD_MB || 15);
export const SIZES = ['S', 'M', 'L', 'XL', 'XXL', 'XXXL'];
// Codes are unique per role.
export const ROLES = [
  { id: 'PSO', label: 'PSO', hint: 'Pharmaceutical Sales Officer' },
  { id: 'DSM', label: 'DSM', hint: 'District Sales Manager' },
];
