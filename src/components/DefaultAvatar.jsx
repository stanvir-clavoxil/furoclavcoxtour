// Branded default avatar (used when no photograph is available).
export default function DefaultAvatar({ className = '', label = 'No photograph' }) {
  return (
    <svg viewBox="0 0 200 200" className={className} role="img" aria-label={label} data-testid="default-avatar">
      <defs>
        <linearGradient id="da-bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#007EA7" /><stop offset="1" stopColor="#052C49" /></linearGradient>
        <linearGradient id="da-gold" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#F5E5C8" /><stop offset="1" stopColor="#EAC46C" /></linearGradient>
      </defs>
      <rect width="200" height="200" fill="url(#da-bg)" />
      <circle cx="100" cy="78" r="34" fill="url(#da-gold)" />
      <path d="M38 176 C44 132 72 116 100 116 C128 116 156 132 162 176 Z" fill="url(#da-gold)" />
      <path d="M0 176 C40 166 70 186 110 176 C150 166 176 184 200 176 L200 200 L0 200Z" fill="#00B4D8" opacity=".55" />
    </svg>
  );
}
