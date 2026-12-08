// Decorative raffle illustration (original vector art: gift box + stars on a wave).
export default function RaffleArt({ className = '' }) {
  return (
    <svg viewBox="0 0 360 240" className={className} role="img" aria-label="Gift box with stars over ocean waves">
      <defs>
        <linearGradient id="ra-bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#052C49" /><stop offset="1" stopColor="#005578" /></linearGradient>
        <linearGradient id="ra-gold" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#F5E5C8" /><stop offset=".5" stopColor="#EAC46C" /><stop offset="1" stopColor="#c99d3b" /></linearGradient>
      </defs>
      <rect width="360" height="240" rx="16" fill="url(#ra-bg)" />
      {[[40, 40, 3], [300, 50, 4], [80, 110, 2], [320, 130, 2.5], [200, 30, 2], [150, 70, 1.6], [260, 95, 1.8]].map(([x, y, r], i) => (
        <circle key={i} cx={x} cy={y} r={r} fill="#E3F5FC" opacity=".8" />
      ))}
      <path d="M180 22 l7 15 16 2 -12 11 3 16 -14 -8 -14 8 3 -16 -12 -11 16 -2z" fill="url(#ra-gold)" />
      <g transform="translate(125 82)">
        <rect x="0" y="40" width="110" height="80" rx="8" fill="#00B4D8" />
        <rect x="-8" y="22" width="126" height="26" rx="6" fill="#007EA7" />
        <rect x="47" y="22" width="16" height="98" fill="url(#ra-gold)" />
        <path d="M55 22 C30 -6 8 8 22 20 C30 26 46 24 55 22 Z" fill="url(#ra-gold)" />
        <path d="M55 22 C80 -6 102 8 88 20 C80 26 64 24 55 22 Z" fill="url(#ra-gold)" />
      </g>
      <path d="M0 196 C60 176 120 212 180 196 C240 180 300 210 360 192 L360 240 L0 240Z" fill="#00B4D8" opacity=".45" />
      <path d="M0 214 C70 198 130 230 200 214 C260 200 310 226 360 212 L360 240 L0 240Z" fill="#E3F5FC" opacity=".9" />
    </svg>
  );
}
