import { useEffect, useMemo, useState } from 'react';
import DefaultAvatar from '../../components/DefaultAvatar';
import { signedPhotoUrls } from '../../services/photoService';

export function useReducedMotion() {
  const [r, setR] = useState(() => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    const m = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!m) return undefined;
    const f = () => setR(m.matches); m.addEventListener?.('change', f);
    return () => m.removeEventListener?.('change', f);
  }, []);
  return r;
}

// short-lived signed URLs for private employee photos (refreshed every 4 minutes)
export function usePhotoUrls(paths) {
  const key = [...new Set((paths || []).filter(Boolean))].sort().join('|');
  const [urls, setUrls] = useState({});
  useEffect(() => {
    if (!key) return undefined;
    let alive = true;
    const load = () => signedPhotoUrls(key.split('|'), 300).then((u) => alive && setUrls((x) => ({ ...x, ...u })));
    load();
    const t = setInterval(load, 240_000);
    return () => { alive = false; clearInterval(t); };
  }, [key]);
  return urls;
}

export function Photo({ url, className = '', alt }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [url]);
  if (!url || failed) return <DefaultAvatar className={className} label={alt || 'Default avatar'} />;
  return <img src={url} alt={alt || ''} className={`${className} object-cover`} onError={() => setFailed(true)} data-testid="winner-photo" />;
}

export function Confetti({ count = 90, gold = false }) {
  const pieces = useMemo(() => Array.from({ length: count }, (_, i) => ({
    left: Math.random() * 100, delay: Math.random() * 1.2, dur: 2.8 + Math.random() * 2.5, dx: (Math.random() - 0.5) * 300,
    color: gold ? ['#EAC46C', '#F5E5C8', '#ffffff', '#c99d3b'][i % 4] : ['#EAC46C', '#00B4D8', '#ffffff', '#E3F5FC', '#007EA7'][i % 5],
    rot: Math.random() * 360, w: 6 + Math.random() * 8,
  })), [count, gold]);
  return (
    <div className="pointer-events-none fixed inset-0 overflow-hidden z-30" aria-hidden="true">
      {pieces.map((p, i) => (
        <span key={i} className="confetti-piece" style={{ left: `${p.left}%`, background: p.color, width: p.w, animationDelay: `${p.delay}s`, animationDuration: `${p.dur}s`, '--dx': `${p.dx}px`, transform: `rotate(${p.rot}deg)` }} />
      ))}
    </div>
  );
}

export function Waves() {
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-0 h-40 overflow-hidden" aria-hidden="true">
      <svg viewBox="0 0 2880 160" className="wave-move absolute bottom-0 h-full w-[200%]" preserveAspectRatio="none">
        <path fill="#00B4D8" fillOpacity=".25" d="M0 80 C240 40 480 120 720 80 C960 40 1200 120 1440 80 C1680 40 1920 120 2160 80 C2400 40 2640 120 2880 80 L2880 160 L0 160Z" />
        <path fill="#E3F5FC" fillOpacity=".12" d="M0 110 C240 80 480 140 720 110 C960 80 1200 140 1440 110 C1680 80 1920 140 2160 110 C2400 80 2640 140 2880 110 L2880 160 L0 160Z" />
      </svg>
    </div>
  );
}

export function Stars() {
  const stars = useMemo(() => Array.from({ length: 70 }, () => ({ l: Math.random() * 100, t: Math.random() * 70, s: 1 + Math.random() * 2.5, o: 0.3 + Math.random() * 0.6 })), []);
  return (
    <div className="pointer-events-none absolute inset-0" aria-hidden="true">
      {stars.map((s, i) => <span key={i} className="absolute rounded-full bg-sky" style={{ left: `${s.l}%`, top: `${s.t}%`, width: s.s, height: s.s, opacity: s.o }} />)}
    </div>
  );
}

// Rolling masked numbers (purely visual; the winner is already fixed on the server)
export function Roller({ running, seconds }) {
  const [digits, setDigits] = useState('0000');
  useEffect(() => {
    if (!running) return undefined;
    let alive = true; let delay = 50; const start = Date.now();
    const step = () => {
      if (!alive) return;
      setDigits(String(Math.floor(Math.random() * 10000)).padStart(4, '0'));
      const p = (Date.now() - start) / (seconds * 1000);
      delay = 50 + Math.max(0, p - 0.6) * 400;
      setTimeout(step, delay);
    };
    step();
    return () => { alive = false; };
  }, [running, seconds]);
  return (
    <div className="flex items-center justify-center gap-3" data-testid="roller" aria-label="Drawing a winner">
      {['•', '•', ...digits.slice(2)].map((d, i) => (
        <span key={i} className="flex h-28 w-20 sm:h-36 sm:w-28 items-center justify-center rounded-2xl border-2 border-gold/60 bg-white/10 font-display text-6xl sm:text-8xl font-bold text-white shadow-[0_0_40px_rgba(234,196,108,.25)]">{d}</span>
      ))}
    </div>
  );
}
