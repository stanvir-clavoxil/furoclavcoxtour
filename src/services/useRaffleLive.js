import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from './supabase';
import { getGifts, getLiveState, getSession, getWinners } from './raffleService';

// Live raffle state shared by the control panel and the presentation screen.
// Primary channel: Supabase Realtime (postgres_changes on raffle_live_state / raffle_winners).
// Fallback + recovery: polling (fast while realtime is down, slow otherwise), full
// reload on reconnect / tab focus. Newer state_version always wins.
export function useRaffleLive(sessionId, { withWinners = true } = {}) {
  const [live, setLive] = useState(null);
  const [session, setSession] = useState(null);
  const [gifts, setGifts] = useState([]);
  const [winners, setWinners] = useState([]);
  const [rt, setRt] = useState('connecting');           // realtime status
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine);
  const [lastOk, setLastOk] = useState(Date.now());
  const [error, setError] = useState(null);
  const versionRef = useRef(0);

  const applyLive = useCallback((l) => {
    if (!l) return;
    if (Number(l.state_version) >= versionRef.current) { versionRef.current = Number(l.state_version); setLive(l); }
  }, []);

  const reloadAll = useCallback(async () => {
    if (!sessionId) return;
    try {
      const [s, g, l, w] = await Promise.all([getSession(sessionId), getGifts(sessionId), getLiveState(sessionId), withWinners ? getWinners(sessionId) : Promise.resolve([])]);
      setSession(s); setGifts(g || []); applyLive(l); if (withWinners) setWinners(w || []);
      setLastOk(Date.now()); setError(s ? null : 'not_found');
    } catch (e) { setError(e.code || 'network'); }
  }, [sessionId, withWinners, applyLive]);

  const pollLive = useCallback(async () => {
    if (!sessionId) return;
    try {
      const l = await getLiveState(sessionId);
      setLastOk(Date.now());
      if (l && Number(l.state_version) > versionRef.current) await reloadAll();
    } catch { /* keep last state; banner shows */ }
  }, [sessionId, reloadAll]);

  useEffect(() => { versionRef.current = 0; reloadAll(); }, [reloadAll]);

  useEffect(() => {
    if (!supabase || !sessionId) return undefined;
    const ch = supabase.channel(`raffle-${sessionId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'raffle_live_state', filter: `session_id=eq.${sessionId}` }, (p) => { applyLive(p.new); reloadAll(); })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'raffle_winners', filter: `session_id=eq.${sessionId}` }, () => reloadAll())
      .subscribe((status) => {
        setRt(status === 'SUBSCRIBED' ? 'live' : status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED' ? 'down' : 'connecting');
        if (status === 'SUBSCRIBED') reloadAll();   // recover anything missed while disconnected
      });
    return () => { supabase.removeChannel(ch); };
  }, [sessionId, applyLive, reloadAll]);

  // polling: every 2 s while realtime is not live, every 10 s otherwise
  useEffect(() => {
    const t = setInterval(pollLive, rt === 'live' ? 10_000 : 2_000);
    return () => clearInterval(t);
  }, [rt, pollLive]);

  useEffect(() => {
    const on = () => { setOnline(true); reloadAll(); };
    const off = () => setOnline(false);
    const vis = () => { if (document.visibilityState === 'visible') reloadAll(); };
    window.addEventListener('online', on); window.addEventListener('offline', off); document.addEventListener('visibilitychange', vis);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); document.removeEventListener('visibilitychange', vis); };
  }, [reloadAll]);

  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  const connectionLost = !online || now - lastOk > 12_000;

  return { live, session, gifts, winners, rt, online, connectionLost, error, reload: reloadAll };
}
