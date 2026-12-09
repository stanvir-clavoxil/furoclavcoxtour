// Decorative hotel-by-the-sea illustration for the Hotel Room Booking card (no official artwork altered).
export default function HotelArt({ className = '' }) {
  return (
    <svg viewBox="0 0 300 200" className={className} role="img" aria-label="Hotel by the sea at Cox's Bazar" data-testid="hotel-art">
      <defs>
        <linearGradient id="ha-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#CDEFF8" /><stop offset="1" stopColor="#F5FBFD" /></linearGradient>
        <linearGradient id="ha-sea" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#00B4D8" /><stop offset="1" stopColor="#007EA7" /></linearGradient>
      </defs>
      <rect width="300" height="200" rx="14" fill="url(#ha-sky)" />
      <circle cx="248" cy="44" r="20" fill="#FFB703" opacity=".9" />
      <rect x="70" y="52" width="92" height="104" rx="6" fill="#005578" />
      <rect x="162" y="82" width="58" height="74" rx="6" fill="#123047" />
      {[0, 1, 2, 3].map((r) => [0, 1, 2].map((c) => <rect key={`a${r}${c}`} x={82 + c * 26} y={64 + r * 20} width="16" height="11" rx="2" fill={(r + c) % 3 ? '#F5E5C8' : '#FFB703'} />))}
      {[0, 1, 2].map((r) => [0, 1].map((c) => <rect key={`b${r}${c}`} x={172 + c * 22} y={94 + r * 18} width="14" height="10" rx="2" fill="#F5E5C8" opacity=".9" />))}
      <rect x="104" y="136" width="24" height="20" rx="3" fill="#F5E5C8" />
      <path d="M0 150 C40 140 80 160 120 150 C160 140 200 160 240 150 C270 143 290 148 300 150 L300 200 L0 200Z" fill="url(#ha-sea)" />
      <path d="M0 168 C50 160 90 176 140 168 C190 160 240 176 300 166 L300 200 L0 200Z" fill="#005578" opacity=".55" />
      <g transform="translate(24 96)">
        <path d="M10 60 C12 36 14 22 20 6" stroke="#6B4F2A" strokeWidth="4" fill="none" />
        <path d="M20 6 C6 2 -4 10 -8 18 M20 6 C30 -2 42 2 48 10 M20 6 C14 -6 22 -12 30 -12 M20 6 C10 14 4 22 4 30" stroke="#1B8A5A" strokeWidth="5" fill="none" strokeLinecap="round" />
      </g>
      <g transform="translate(226 112)">
        <rect x="0" y="0" width="54" height="34" rx="5" fill="#fff" stroke="#005578" strokeWidth="2" />
        <rect x="5" y="6" width="14" height="18" rx="2" fill="#CDEFF8" />
        <rect x="23" y="8" width="26" height="3" rx="1.5" fill="#005578" />
        <rect x="23" y="15" width="20" height="3" rx="1.5" fill="#007EA7" />
        <rect x="23" y="22" width="24" height="3" rx="1.5" fill="#007EA7" />
      </g>
    </svg>
  );
}
