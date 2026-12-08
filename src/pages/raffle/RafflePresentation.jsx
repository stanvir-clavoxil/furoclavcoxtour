import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Maximize, Play, Volume2, VolumeX, WifiOff, X } from 'lucide-react';
import Logo from '../../components/Logo';
import { loadPublicSettings } from '../../services/settingsService';
import { setEnabled, setVolume, sounds, unlockAudio } from '../../services/raffleSound';
import { useRaffleLive } from '../../services/useRaffleLive';
import { Confetti, Photo, Roller, Stars, Waves, usePhotoUrls, useReducedMotion } from './presentationParts';

const giftTitle = (n) => (n === 1 ? 'GRAND PRIZE' : `GIFT NO. ${n}`);

// Timeline of one draw (seconds from animation_started_at, server time)
export function drawTimeline(special, D, reduced) {
  const grand = special === 'grand', top = special === 'top3';
  if (reduced) return { announce: 1.5, countdown: 0, rolling: 1.5, suspense: 1, reveal: 0.5 };
  return { announce: grand ? 4 : top ? 3 : 2.5, countdown: 3, rolling: D, suspense: grand ? 4.5 : top ? 3 : 2, reveal: grand ? 2.5 : 1.5 };
}
export function phaseAt(t, tl) {
  let acc = 0;
  for (const k of ['announce', 'countdown', 'rolling', 'suspense', 'reveal']) {
    if (t < acc + tl[k]) return { phase: k, inPhase: t - acc, phaseLen: tl[k] };
    acc += tl[k];
  }
  return { phase: 'info', inPhase: t - acc, phaseLen: Infinity };
}

export default function RafflePresentation() {
  const { sessionId } = useParams();
  const L = useRaffleLive(sessionId);
  const reduced = useReducedMotion();
  const [started, setStarted] = useState(false);
  const [offset, setOffset] = useState(0);
  const [vol, setVol] = useState(0.7);
  const [muted, setMuted] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [showBar, setShowBar] = useState(true);
  useEffect(() => { loadPublicSettings().then((s) => setOffset(s.serverOffsetMs || 0)); }, []);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 100); return () => clearInterval(t); }, []);
  useEffect(() => { let t; const f = () => { setShowBar(true); clearTimeout(t); t = setTimeout(() => setShowBar(false), 3500); }; window.addEventListener('mousemove', f); f(); return () => { window.removeEventListener('mousemove', f); clearTimeout(t); }; }, []);

  const live = L.live;
  const payload = live?.presentation_payload || {};
  const stage = L.session?.status === 'paused' ? 'paused' : live?.current_stage || 'session_open';
  const winner = payload.winner;
  const soundOn = (payload.sound_enabled ?? L.session?.sound_enabled ?? true) && !muted;
  useEffect(() => { setEnabled(soundOn && started); setVolume(vol); }, [soundOn, started, vol]);

  const confirmed = useMemo(() => L.winners.filter((w) => w.winner_status === 'confirmed').sort((a, b) => b.gift_number - a.gift_number), [L.winners]);
  const urls = usePhotoUrls([winner?.photo_path, ...confirmed.map((w) => photoPathOf(w, L))]);

  const elapsed = live?.animation_started_at ? (now + offset - new Date(live.animation_started_at).getTime()) / 1000 : 999;
  const D = Number(payload.animation_duration || L.session?.animation_duration || 6);
  const special = winner?.special_reveal || 'standard';
  const tl = drawTimeline(special, D, reduced);
  const ph = stage === 'draw' ? phaseAt(elapsed, tl) : null;

  // sounds on phase transitions that happen while this screen is open
  const lastPhase = useRef(null);
  useEffect(() => {
    const key = `${live?.state_version}:${stage}:${ph?.phase || ''}`;
    if (lastPhase.current === key) return;
    const prev = lastPhase.current; lastPhase.current = key;
    if (!prev || !started) return;
    if (stage === 'draw' && ph && ph.inPhase < 0.6) {
      if (ph.phase === 'announce') sounds.whoosh();
      if (ph.phase === 'rolling') sounds.drumroll(tl.rolling + tl.suspense);
      if (ph.phase === 'reveal') { sounds.reveal(); if (special !== 'standard') sounds.fanfare(special === 'grand'); }
    }
    if (stage === 'confirmed' && prev.split(':')[1] !== 'confirmed') { sounds.confirm(); sounds.applause(3); }
    if (stage === 'announce' && prev.split(':')[1] !== 'announce') sounds.whoosh();
    if (stage === 'final' && prev.split(':')[1] !== 'final') { sounds.fanfare(true); sounds.applause(4); }
  }, [live?.state_version, stage, ph?.phase, ph?.inPhase, started, special, tl.rolling, tl.suspense]);
  // countdown ticks
  const lastTick = useRef(null);
  useEffect(() => {
    if (!started || ph?.phase !== 'countdown') return;
    const n = Math.floor(ph.inPhase);
    const k = `${live?.state_version}:${n}`;
    if (lastTick.current !== k && ph.inPhase - n < 0.3) { lastTick.current = k; sounds.tick(); }
  }, [ph?.phase, ph?.inPhase, started, live?.state_version]);

  const start = () => { unlockAudio(); setStarted(true); document.documentElement.requestFullscreen?.().catch(() => {}); };
  const total = L.session?.total_gifts || 15;

  let screen;
  if (L.error === 'not_found') screen = <Center><p className="text-2xl">Raffle session not found.</p></Center>;
  else if (!live) screen = <Center><p className="text-2xl text-white/80">Loading…</p></Center>;
  else if (stage === 'paused') screen = <Center testId="screen-paused"><p className="font-display text-5xl sm:text-7xl font-bold gold-text">Short Break</p><p className="mt-4 text-2xl text-white/80">The Grand Raffle Draw will resume shortly.</p></Center>;
  else if (stage === 'draw' && winner) screen = <DrawScreen ph={ph} tl={tl} winner={winner} url={urls[winner.photo_path]} reduced={reduced} />;
  else if ((stage === 'winner' || stage === 'confirmed') && winner) screen = <WinnerScreen winner={winner} url={urls[winner.photo_path]} confirmed={stage === 'confirmed'} reduced={reduced} allDone={payload.all_done} />;
  else if (stage === 'announce') screen = <AnnounceScreen n={payload.announce_gift} gifts={L.gifts} />;
  else if (stage === 'redraw_pending') screen = <Center testId="screen-redraw"><p className="font-display text-5xl font-bold gold-text">{giftTitle(payload.voided_winner?.gift_number)}</p><p className="mt-4 text-3xl text-white">will be drawn again.</p></Center>;
  else if (stage === 'slideshow') screen = <Slideshow winners={confirmed} urls={urls} seconds={Number(payload.slideshow_seconds || L.session?.slideshow_seconds || 5)} L={L} />;
  else if (stage === 'final') screen = <FinalScreen total={total} winners={confirmed} urls={urls} L={L} reduced={reduced} />;
  else if (stage === 'history') screen = <Board winners={confirmed} urls={urls} L={L} />;
  else screen = <Welcome session={L.session} gifts={L.gifts} />;

  return (
    <div className="hero-navy fixed inset-0 overflow-hidden text-white select-none" data-testid="presentation" data-stage={stage} data-phase={ph?.phase || ''}>
      <Stars />
      <Waves />
      <div className="absolute left-4 top-4 z-20 sm:left-8 sm:top-6"><Logo onDark className="h-10 sm:h-14" testId="presentation-logo" /></div>
      {L.session?.is_rehearsal && <div className="absolute right-4 top-4 z-20 chip bg-amber-400 text-navy text-sm" data-testid="rehearsal-badge">REHEARSAL — fictional participants</div>}
      {L.connectionLost && (
        <div className="absolute inset-x-0 top-0 z-40 flex items-center justify-center gap-2 bg-red-600 py-2 text-sm font-semibold" role="alert" data-testid="connection-lost">
          <WifiOff className="h-4 w-4" aria-hidden="true" /> Connection lost — reconnecting… (the screen keeps the last known state)
        </div>
      )}
      <div className="relative z-10 h-full">{screen}</div>
      {!started && (
        <button type="button" onClick={start} className="absolute inset-0 z-50 flex flex-col items-center justify-center gap-4 bg-navy/85 backdrop-blur-sm" data-testid="start-presentation">
          <Play className="h-16 w-16 gold-text" aria-hidden="true" />
          <span className="font-display text-3xl font-bold">Start presentation</span>
          <span className="text-white/70">Click to enable sound and full screen</span>
        </button>
      )}
      <div className={`absolute bottom-3 right-3 z-40 flex items-center gap-2 rounded-2xl bg-black/40 px-3 py-2 backdrop-blur transition-opacity ${showBar ? 'opacity-100' : 'opacity-0'}`}>
        <button type="button" className="p-2" onClick={() => setMuted((m) => !m)} aria-label={muted ? 'Unmute' : 'Mute'} data-testid="pres-mute">{muted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}</button>
        <input type="range" min="0" max="1" step="0.05" value={vol} onChange={(e) => setVol(Number(e.target.value))} aria-label="Volume" className="w-24 accent-[#EAC46C]" />
        <button type="button" className="rounded-lg px-2 py-1 text-xs font-semibold hover:bg-white/10" onClick={() => { unlockAudio(); setEnabled(true); sounds.test(); setEnabled(soundOn && started); }}>Test sound</button>
        <button type="button" className="p-2" onClick={() => document.documentElement.requestFullscreen?.().catch(() => {})} aria-label="Full screen"><Maximize className="h-5 w-5" /></button>
        <Link to={`/admin/raffle/${sessionId}`} className="p-2" aria-label="Exit presentation"><X className="h-5 w-5" /></Link>
        <span className={`h-2.5 w-2.5 rounded-full ${L.rt === 'live' ? 'bg-emerald-400' : 'bg-amber-400'}`} title={L.rt === 'live' ? 'Realtime connected' : 'Polling'} />
      </div>
    </div>
  );
}

function photoPathOf(w) {
  return w.photo_path || null;
}

function Center({ children, testId }) {
  return <div className="flex h-full flex-col items-center justify-center px-6 text-center" data-testid={testId}>{children}</div>;
}

function Welcome({ session, gifts }) {
  const next = gifts.filter((g) => g.status === 'pending').sort((a, b) => b.gift_number - a.gift_number)[0];
  return (
    <Center testId="screen-welcome">
      <p className="text-lg sm:text-2xl font-semibold uppercase tracking-[0.35em] gold-text">Furoclav Celebration 2026</p>
      <h1 className="mt-4 font-display text-6xl sm:text-8xl font-bold tracking-tight">Grand Raffle Draw</h1>
      <p className="mt-6 font-display text-3xl sm:text-5xl font-bold gold-shimmer">{session?.total_gifts || 15} Gifts. {session?.total_gifts || 15} Lucky Stars.</p>
      {next && <p className="mt-10 text-2xl text-white/80">Up next: <b className="gold-text">{giftTitle(next.gift_number)}</b></p>}
    </Center>
  );
}

function AnnounceScreen({ n, gifts }) {
  const g = gifts.find((x) => x.gift_number === n);
  return (
    <Center testId="screen-announce">
      <p className="text-2xl uppercase tracking-[0.3em] text-white/70">Now drawing</p>
      <p className={`mt-4 font-display text-7xl sm:text-9xl font-bold ${n === 1 ? 'gold-shimmer' : 'gold-text gold-glow'} pop-in`}>{giftTitle(n)}</p>
      {g && g.gift_name && !/^Gift No\. \d+$/.test(g.gift_name) && g.gift_name !== 'Grand Prize' && <p className="mt-4 text-3xl font-semibold rise">{g.gift_name}</p>}
      {g?.gift_image_url && <img src={g.gift_image_url} alt="" className="mt-6 max-h-[30vh] rounded-2xl rise" />}
    </Center>
  );
}

function DrawScreen({ ph, tl, winner, url, reduced }) {
  const special = winner.special_reveal;
  if (ph.phase === 'announce') {
    return (
      <Center testId="screen-draw-announce">
        <p className="text-2xl uppercase tracking-[0.3em] text-white/70">{special === 'grand' ? 'And now… the moment you have been waiting for' : 'Now drawing'}</p>
        <p className={`mt-4 font-display text-7xl sm:text-9xl font-bold ${special === 'grand' ? 'gold-shimmer' : 'gold-text gold-glow'} ${reduced ? '' : 'pop-in'}`}>{giftTitle(winner.gift_number)}</p>
        {winner.gift_name && !/^Gift No\. \d+$/.test(winner.gift_name) && winner.gift_name !== 'Grand Prize' && <p className="mt-4 text-3xl font-semibold">{winner.gift_name}</p>}
        {winner.gift_image_url && <img src={winner.gift_image_url} alt="" className="mt-6 max-h-[28vh] rounded-2xl" />}
        {url && <link rel="preload" as="image" href={url} />}
      </Center>
    );
  }
  if (ph.phase === 'countdown') {
    const n = Math.max(1, 3 - Math.floor(ph.inPhase));
    return <Center testId="screen-countdown"><p key={n} className="font-display text-[12rem] sm:text-[16rem] leading-none font-bold gold-text gold-glow pop-in">{n}</p></Center>;
  }
  if (ph.phase === 'rolling') {
    return (
      <Center testId="screen-rolling">
        <p className="mb-8 text-2xl uppercase tracking-[0.3em] text-white/70">{giftTitle(winner.gift_number)} · drawing from {winner.candidate_count} participants</p>
        {reduced ? <p className="font-display text-6xl font-bold">Drawing…</p> : <Roller running seconds={tl.rolling} />}
      </Center>
    );
  }
  if (ph.phase === 'suspense') {
    return (
      <Center testId="screen-suspense">
        <div className="relative flex h-56 w-56 items-center justify-center">
          {!reduced && <span className="absolute inset-0 rounded-full border-4 border-gold pulse-ring" />}
          <span className="font-display text-8xl font-bold gold-text">?</span>
        </div>
        <p className="mt-8 font-display text-4xl sm:text-6xl font-bold">{special === 'grand' ? 'The Grand Prize winner is…' : 'And the winner is…'}</p>
      </Center>
    );
  }
  return <WinnerScreen winner={winner} url={url} reveal={ph.phase === 'reveal'} reduced={reduced} />;
}

function WinnerScreen({ winner, url, confirmed = false, reveal = false, reduced, allDone }) {
  const special = winner.special_reveal;
  const big = special === 'grand';
  return (
    <div className="flex h-full flex-col items-center justify-center gap-6 px-6 text-center lg:flex-row lg:gap-16" data-testid="screen-winner">
      {!reduced && (reveal || confirmed) && <Confetti gold={special !== 'standard'} count={special === 'grand' ? 160 : special === 'top3' ? 120 : 80} />}
      <div className={`relative ${reduced ? '' : 'pop-in'}`}>
        <div className={`overflow-hidden rounded-full border-[10px] ${big ? 'border-gold shadow-[0_0_80px_rgba(234,196,108,.6)]' : 'border-gold/90 shadow-[0_0_50px_rgba(234,196,108,.35)]'} ${big ? 'h-72 w-72 sm:h-[26rem] sm:w-[26rem]' : 'h-64 w-64 sm:h-80 sm:w-80'}`}>
          <Photo url={url} className="h-full w-full" alt={winner.full_name} />
        </div>
      </div>
      <div className={`max-w-3xl ${reduced ? '' : 'rise'}`}>
        <p className={`font-display text-4xl sm:text-6xl font-bold ${big ? 'gold-shimmer' : 'gold-text'}`}>{giftTitle(winner.gift_number)}</p>
        {winner.gift_name && !/^Gift No\. \d+$/.test(winner.gift_name) && winner.gift_name !== 'Grand Prize' && <p className="mt-1 text-2xl text-sand">{winner.gift_name}</p>}
        <p className="mt-5 font-display text-5xl sm:text-7xl font-bold leading-tight" data-testid="winner-name">{winner.full_name}</p>
        <p className="mt-3 text-2xl sm:text-3xl text-sky">{winner.designation} · {winner.region_name}</p>
        <p className="mt-2 text-xl text-white/75">Code {winner.employee_code}</p>
        <p className="mt-6">
          {confirmed
            ? <span className="chip bg-emerald-500 text-white text-lg px-5 py-2" data-testid="winner-confirmed">Congratulations! ✓ Confirmed</span>
            : <span className="chip bg-white/15 text-white text-base px-4 py-1.5">Please come forward to the stage</span>}
        </p>
        {confirmed && allDone && <p className="mt-4 text-white/70">All gifts have been drawn.</p>}
      </div>
    </div>
  );
}

function Slideshow({ winners, urls, seconds }) {
  const [i, setI] = useState(0);
  useEffect(() => { const t = setInterval(() => setI((x) => x + 1), seconds * 1000); return () => clearInterval(t); }, [seconds]);
  if (!winners.length) return <Center><p className="text-3xl">No confirmed winners yet.</p></Center>;
  const w = winners[i % winners.length];
  const p = w.raffle_participants || {};
  return (
    <div className="h-full" data-testid="screen-slideshow" key={w.id}>
      <WinnerScreen winner={{ ...p, full_name: p.full_name_snapshot, designation: p.designation_snapshot, region_name: p.region_name_snapshot, employee_code: p.employee_code_snapshot, gift_number: w.gift_number, special_reveal: w.gift_number === 1 ? 'grand' : w.gift_number <= 3 ? 'top3' : 'standard' }}
                     url={urls[w.photo_path]} confirmed reduced />
    </div>
  );
}

function Board({ winners, urls }) {
  return (
    <div className="h-full overflow-auto px-6 pt-28 pb-16" data-testid="screen-history">
      <h2 className="text-center font-display text-4xl font-bold gold-text">Our Lucky Stars</h2>
      <div className="mx-auto mt-8 grid max-w-7xl grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-5">
        {winners.map((w) => <MiniCard key={w.id} w={w} url={urls[w.photo_path]} />)}
      </div>
    </div>
  );
}

function MiniCard({ w, url }) {
  const p = w.raffle_participants || {};
  return (
    <div className="rounded-2xl bg-white/10 p-4 text-center">
      <div className="mx-auto h-24 w-24 overflow-hidden rounded-full border-4 border-gold"><Photo url={url} className="h-full w-full" alt={p.full_name_snapshot} /></div>
      <p className="mt-2 text-sm font-bold gold-text">{giftTitle(w.gift_number)}</p>
      <p className="font-semibold leading-tight">{p.full_name_snapshot}</p>
      <p className="text-xs text-sky">{p.designation_snapshot} · {p.region_name_snapshot}</p>
    </div>
  );
}

function FinalScreen({ total, winners, urls, reduced }) {
  return (
    <div className="flex h-full flex-col items-center justify-center px-6 pt-20 text-center" data-testid="screen-final">
      {!reduced && <Confetti gold count={140} />}
      <p className="font-display text-5xl sm:text-8xl font-bold gold-shimmer" data-testid="final-title">{total} GIFTS. {total} LUCKY STARS.</p>
      <p className="mt-4 text-2xl text-white/85">Congratulations to all our winners — thank you, Team Furoclav!</p>
      <div className="mt-8 flex max-w-7xl flex-wrap justify-center gap-3 [&>*]:w-[30%] sm:[&>*]:w-[18%]">
        {winners.slice(0, 15).map((w) => <MiniCard key={w.id} w={w} url={urls[w.photo_path]} />)}
      </div>
    </div>
  );
}
