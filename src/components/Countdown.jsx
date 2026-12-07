import { useEffect, useState } from 'react';
import { PartyPopper, Heart } from 'lucide-react';
import { countdownParts } from '../utils/time';

// Live countdown to the event start in Bangladesh Standard Time (UTC+6).
// `offsetMs` corrects a wrong device clock using the server time when available.
export default function Countdown({ start, end, offsetMs = 0 }) {
  const startMs = new Date(start).getTime();
  const endMs = new Date(end).getTime();
  const [now, setNow] = useState(() => Date.now() + offsetMs);
  useEffect(() => {
    setNow(Date.now() + offsetMs);
    const id = setInterval(() => setNow(Date.now() + offsetMs), 1000);
    return () => clearInterval(id);
  }, [offsetMs]);

  if (now >= endMs) {
    return (
      <div data-testid="countdown-ended" className="flex items-center justify-center gap-3 rounded-2xl bg-white/95 px-6 py-6 text-center shadow-[var(--shadow-card)]">
        <Heart className="h-7 w-7 text-gold" aria-hidden="true" />
        <p className="font-display text-xl sm:text-2xl font-bold text-ocean">Thank You for Celebrating with Team Furoclav!</p>
      </div>
    );
  }
  if (now >= startMs) {
    return (
      <div data-testid="countdown-live" className="flex items-center justify-center gap-3 rounded-2xl bg-white/95 px-6 py-6 text-center shadow-[var(--shadow-card)]">
        <PartyPopper className="h-7 w-7 text-gold" aria-hidden="true" />
        <p className="font-display text-xl sm:text-2xl font-bold text-ocean">The Celebration Has Begun!</p>
      </div>
    );
  }
  const p = countdownParts(startMs, now);
  const units = [['Days', p.days], ['Hours', p.hours], ['Minutes', p.minutes], ['Seconds', p.seconds]];
  return (
    <div data-testid="countdown" role="timer" aria-live="off"
         aria-label={`${p.days} days, ${p.hours} hours, ${p.minutes} minutes until the celebration`}>
      <div className="grid grid-cols-4 gap-2 sm:gap-4">
        {units.map(([label, v]) => (
          <div key={label} className="rounded-2xl bg-white/95 px-1 py-3 sm:py-5 text-center shadow-[var(--shadow-card)]">
            <div data-testid={`cd-${label.toLowerCase()}`} className="font-display text-3xl sm:text-5xl font-bold tabular-nums text-ocean">
              {String(v).padStart(2, '0')}
            </div>
            <div className="mt-1 text-[11px] sm:text-xs font-semibold uppercase tracking-widest text-sea">{label}</div>
          </div>
        ))}
      </div>
      <p className="mt-3 text-center text-xs text-white/85">Counting down to 14 December 2026, 12:00 AM Bangladesh Standard Time (UTC+6)</p>
    </div>
  );
}
