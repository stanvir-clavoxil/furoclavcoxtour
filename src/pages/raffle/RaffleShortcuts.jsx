import { useEffect, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { Alert, Spinner } from '../../components/Ui';
import { getGifts, listConfirmedWinners, listSessions } from '../../services/raffleService';
import { usePhotoUrls } from './presentationParts';
import { LocalSlideshow } from '../admin/raffle/WinnersTab';

const pick = (sessions, statuses) => sessions.find((s) => !s.is_rehearsal && statuses.includes(s.status)) || sessions.find((s) => statuses.includes(s.status));

// /raffle/live → the presentation screen of the session that is running now
export function RaffleLiveRedirect() {
  const [target, setTarget] = useState(null);
  useEffect(() => {
    listSessions().then((ss) => setTarget(pick(ss, ['live', 'paused']) || pick(ss, ['ready']) || pick(ss, ['completed']) || 'none')).catch(() => setTarget('none'));
  }, []);
  if (!target) return <Wrap><Spinner label="Finding the live session…" /></Wrap>;
  if (target === 'none') return <Wrap><Alert tone="info" title="No raffle session is running yet." /></Wrap>;
  return <Navigate to={`/raffle/presentation/${target.id}`} replace />;
}

// /raffle/winners → full-screen gallery slideshow of confirmed winners
export function RaffleWinnersGallery() {
  const nav = useNavigate();
  const [state, setState] = useState(null);
  useEffect(() => {
    (async () => {
      const ss = await listSessions();
      const s = pick(ss, ['completed', 'live', 'paused']);
      if (!s) return setState({ winners: [] });
      const [all, gifts] = await Promise.all([listConfirmedWinners(), getGifts(s.id)]);
      setState({ session: s, gifts, winners: all.filter((w) => w.session_id === s.id).sort((a, b) => b.gift_number - a.gift_number) });
    })().catch(() => setState({ winners: [] }));
  }, []);
  const urls = usePhotoUrls((state?.winners || []).map((w) => w.photo_path));
  if (!state) return <Wrap><Spinner /></Wrap>;
  if (!state.winners.length) return <Wrap><Alert tone="info" title="No confirmed winners yet." /></Wrap>;
  return <LocalSlideshow winners={state.winners} urls={urls} gifts={state.gifts} seconds={state.session.slideshow_seconds || 5} onClose={() => nav('/admin/raffle')} />;
}

function Wrap({ children }) { return <div className="hero-navy flex min-h-screen items-center justify-center p-6">{children}</div>; }
