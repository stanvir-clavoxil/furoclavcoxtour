import { useEffect, useState } from 'react';
import { CalendarDays, Gift, MapPin, Sparkles } from 'lucide-react';
import Logo from '../components/Logo';
import RaffleArt from '../components/RaffleArt';
import { supabase } from '../services/supabase';
import { raffleStatusInfo } from '../utils/raffleStatus';

// PUBLIC page: raffle STATUS only — no participant or winner data is exposed here.
export default function RafflePublic() {
  const [st, setSt] = useState({ status: 'coming_soon', total_gifts: null, loaded: false });
  useEffect(() => {
    let alive = true;
    const load = async () => {
      if (!supabase) { setSt((x) => ({ ...x, loaded: true })); return; }
      const { data } = await supabase.rpc('public_raffle_status');
      if (alive && data) setSt({ ...data, loaded: true });
    };
    load();
    const t = setInterval(load, 30_000);
    return () => { alive = false; clearInterval(t); };
  }, []);
  const info = raffleStatusInfo(st.status);
  return (
    <section className="hero-navy text-white" aria-labelledby="raffle-title">
      <div className="mx-auto grid max-w-6xl items-center gap-10 px-4 sm:px-6 py-12 sm:py-20 lg:grid-cols-2">
        <div>
          <Logo onDark className="h-12 sm:h-16" testId="raffle-logo" />
          <p className="mt-6 text-sm font-semibold uppercase tracking-[0.25em] gold-text">Furoclav Celebration 2026</p>
          <h1 id="raffle-title" className="mt-2 font-display text-4xl sm:text-6xl font-bold tracking-tight">Grand Raffle Draw</h1>
          <p className="mt-3 text-xl font-display font-semibold gold-text">15 Gifts. 15 Lucky Stars.</p>
          <div className="mt-6 flex items-center gap-3">
            <span className="text-white/80">Status:</span>
            <span className={`chip text-sm px-4 py-1.5 ${info.cls}`} data-testid="raffle-status">{info.label}</span>
          </div>
          <p className="mt-4 text-lg text-white/85" aria-live="polite">{info.text}</p>
          <p className="mt-6 flex flex-wrap gap-x-5 gap-y-2 font-semibold">
            <span className="inline-flex items-center gap-2"><CalendarDays className="h-5 w-5 gold-text" aria-hidden="true" /> 14–15 December 2026</span>
            <span className="inline-flex items-center gap-2"><MapPin className="h-5 w-5 gold-text" aria-hidden="true" /> Cox’s Bazar</span>
          </p>
          <ul className="mt-8 space-y-2 text-white/80 text-sm">
            <li className="flex gap-2"><Sparkles className="h-4 w-4 mt-0.5 gold-text shrink-0" aria-hidden="true" /> Winners are selected live on stage by a secure, server-side random draw.</li>
            <li className="flex gap-2"><Gift className="h-4 w-4 mt-0.5 gold-text shrink-0" aria-hidden="true" /> Gifts are drawn from Gift No. 15 up to the Grand Prize.</li>
          </ul>
        </div>
        <RaffleArt className="w-full rounded-3xl shadow-2xl" />
      </div>
    </section>
  );
}
