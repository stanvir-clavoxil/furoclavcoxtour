import { useRef, useState } from 'react';
import { CheckCircle2, Megaphone, Pause, Play, PlayCircle, RefreshCw, Repeat, Shuffle, Sparkles, Trophy, Wifi, WifiOff } from 'lucide-react';
import DefaultAvatar from '../../../components/DefaultAvatar';
import { Alert, Modal, Spinner, StatusAlert } from '../../../components/Ui';
import { REDRAW_REASONS, confirmWinner, drawWinner, giftLabel, newIdempotencyKey, redrawWinner, refreshWinner, setStage, setStatus, startSession, updateSession } from '../../../services/raffleService';
import { usePhotoUrls } from '../../raffle/presentationParts';

export default function ControlTab({ L, canOperate }) {
  const s = L.session;
  const live = L.live;
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const [redraw, setRedraw] = useState(null);
  const keys = useRef({});                         // idempotency key per gift (kept across retries)
  const pending = L.gifts.filter((g) => g.status === 'pending').sort((a, b) => b.gift_number - a.gift_number);
  const next = pending[0];
  const selected = L.winners.find((w) => w.winner_status === 'selected');
  const confirmed = L.winners.filter((w) => w.winner_status === 'confirmed');
  const lastConfirmed = [...confirmed].sort((a, b) => a.gift_number - b.gift_number)[0];
  const focus = selected || (live?.current_winner_id && L.winners.find((w) => w.id === live.current_winner_id));
  const urls = usePhotoUrls([focus?.photo_path]);
  const offline = L.connectionLost;
  const isLive = s.status === 'live';
  const disabled = !canOperate || busy || offline;

  const act = async (fn, okMsg) => {
    setBusy(true); setMsg(null);
    try {
      const r = await fn();
      if (r && typeof r === 'object' && r.status && r.status !== 'ok') setMsg({ code: r.status });
      else if (okMsg) setMsg({ tone: 'success', title: okMsg });
      await L.reload();
      return r;
    } catch (e) { setMsg({ code: e.code || 'network', retry: true }); return null; } finally { setBusy(false); }
  };

  const draw = async () => {
    if (!next) return;
    const k = keys.current[next.gift_number] || (keys.current[next.gift_number] = newIdempotencyKey());
    const r = await act(() => drawWinner(s.id, next.gift_number, k));
    if (r && (r.status === 'ok' || r.status === 'already_drawn')) delete keys.current[next.gift_number];
  };

  if (!canOperate) return <Alert tone="info" title="View only">Your role can watch the session and open the presentation screen, but only a Raffle Operator or Super Admin can run the draw.</Alert>;

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
      <div className="space-y-4">
        <div className={`flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold ${offline ? 'bg-red-600 text-white' : L.rt === 'live' ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-900'}`} data-testid="control-connection">
          {offline ? <><WifiOff className="h-4 w-4" aria-hidden="true" /> Connection lost — controls are disabled until the connection returns.</>
            : <><Wifi className="h-4 w-4" aria-hidden="true" /> {L.rt === 'live' ? 'Realtime connected' : 'Connected (polling)'} · presentation stage: <b>{live?.current_stage}</b> · v{live?.state_version}</>}
        </div>
        {msg && (msg.code ? <StatusAlert code={msg.code}>{msg.retry ? ' You can safely press the button again — the same request will not draw twice.' : ''}</StatusAlert> : <Alert tone={msg.tone} title={msg.title} testId="control-msg" />)}

        {['draft', 'ready'].includes(s.status) && (
          <div className="card p-5 space-y-3">
            <p className="text-ink/75">{s.status === 'draft' ? 'Configure participants and gifts first (Setup tab), then start.' : 'The session is ready.'} Starting takes the participant snapshot and locks the gift count.</p>
            <button type="button" className="btn btn-primary text-lg" disabled={disabled} onClick={() => act(() => startSession(s.id), 'Session started — participants snapshot taken')} data-testid="start-session"><PlayCircle className="h-5 w-5" aria-hidden="true" /> Start Session</button>
          </div>
        )}

        {['live', 'paused'].includes(s.status) && (
          <div className="card p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-display text-lg font-semibold">{next ? <>Next: <span className="text-ocean">{giftLabel(next)}</span>{next.gift_name !== giftLabel(next) && <span className="text-ink/60"> — {next.gift_name}</span>}</> : 'All gifts drawn'}</p>
              <p className="text-sm text-ink/60">{confirmed.length}/{s.total_gifts} confirmed</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn btn-secondary" disabled={disabled || !isLive || !next || !!selected} onClick={() => act(() => setStage(s.id, 'announce'))} data-testid="announce-btn"><Megaphone className="h-4 w-4" aria-hidden="true" /> Announce next gift</button>
              <button type="button" className="btn btn-gold text-lg px-8" disabled={disabled || !isLive || !next || !!selected} onClick={draw} data-testid="draw-btn">
                {busy ? <Spinner label="Drawing…" /> : <><Shuffle className="h-5 w-5" aria-hidden="true" /> DRAW {next ? giftLabel(next) : ''}</>}
              </button>
            </div>
            {selected && (
              <div className="rounded-2xl border-2 border-gold bg-[#FFF8E6] p-4" data-testid="selected-winner">
                <p className="text-sm font-semibold uppercase tracking-wider text-[#8a6a1c]">Selected — awaiting confirmation · attempt {selected.draw_attempt}</p>
                <WinnerLine w={selected} url={urls[selected.photo_path]} />
                <div className="mt-3 flex flex-wrap gap-2">
                  <button type="button" className="btn btn-primary" disabled={disabled} onClick={() => act(() => confirmWinner(selected.id), 'Winner confirmed')} data-testid="confirm-winner"><CheckCircle2 className="h-4 w-4" aria-hidden="true" /> Confirm Winner</button>
                  <button type="button" className="btn btn-danger" disabled={disabled} onClick={() => setRedraw({ w: selected, reason: '', explanation: '' })} data-testid="redraw-btn"><Repeat className="h-4 w-4" aria-hidden="true" /> Redraw…</button>
                  <button type="button" className="btn btn-secondary" disabled={disabled} onClick={() => act(() => setStage(s.id, 'replay'))} data-testid="replay-btn"><RefreshCw className="h-4 w-4" aria-hidden="true" /> Replay animation</button>
                  <button type="button" className="btn btn-secondary" disabled={disabled} onClick={() => act(() => setStage(s.id, 'winner'))}>Skip to winner</button>
                  <button type="button" className="btn btn-ghost" disabled={disabled} onClick={() => act(() => refreshWinner(s.id), 'Winner photo refreshed')}>Refresh photo</button>
                </div>
              </div>
            )}
            {!selected && lastConfirmed && (
              <div className="rounded-2xl bg-emerald-50 p-4" data-testid="last-confirmed">
                <p className="text-sm font-semibold text-emerald-800">Last confirmed</p>
                <WinnerLine w={lastConfirmed} url={urls[lastConfirmed.photo_path]} />
                {lastConfirmed.gift_collection_status !== 'collected' && <button type="button" className="btn btn-ghost mt-2 text-red-700" disabled={disabled} onClick={() => setRedraw({ w: lastConfirmed, reason: '', explanation: '' })}><Repeat className="h-4 w-4" aria-hidden="true" /> Redraw this gift…</button>}
              </div>
            )}
            <div className="flex flex-wrap gap-2 border-t border-ocean/10 pt-4">
              {s.status === 'live'
                ? <button type="button" className="btn btn-secondary" disabled={disabled} onClick={() => act(() => setStatus(s.id, 'pause'))} data-testid="pause-btn"><Pause className="h-4 w-4" aria-hidden="true" /> Pause</button>
                : <button type="button" className="btn btn-primary" disabled={disabled} onClick={() => act(() => setStatus(s.id, 'resume'))} data-testid="resume-btn"><Play className="h-4 w-4" aria-hidden="true" /> Resume</button>}
              <button type="button" className="btn btn-secondary" disabled={disabled} onClick={() => act(() => setStage(s.id, 'session_open'))}>Welcome screen</button>
              <button type="button" className="btn btn-secondary" disabled={disabled || !confirmed.length} onClick={() => act(() => setStage(s.id, 'history'))}>Winners board</button>
              <button type="button" className="btn btn-secondary" disabled={disabled || !confirmed.length} onClick={() => act(() => setStage(s.id, 'slideshow'))} data-testid="slideshow-btn">Gallery slideshow</button>
              <button type="button" className="btn btn-secondary" disabled={disabled || !!next || !!selected} onClick={() => act(() => setStage(s.id, 'final'))} data-testid="final-btn"><Sparkles className="h-4 w-4" aria-hidden="true" /> Final screen</button>
              <button type="button" className="btn btn-navy" disabled={disabled || !!next || !!selected} onClick={() => act(() => setStatus(s.id, 'complete'), 'Session completed')} data-testid="complete-btn"><Trophy className="h-4 w-4" aria-hidden="true" /> Complete Session</button>
            </div>
          </div>
        )}
        {s.status === 'completed' && <Alert tone="success" title="Session completed">All gifts were drawn and confirmed. Completed production sessions are permanent and cannot be reset.</Alert>}
      </div>

      <div className="space-y-4">
        <div className="card p-5 space-y-3">
          <h3 className="font-display font-semibold">Presentation sound & timing</h3>
          <label className="flex items-center gap-3"><input type="checkbox" className="h-5 w-5 accent-[#007EA7]" checked={(live?.presentation_payload?.sound_enabled ?? s.sound_enabled) !== false} disabled={disabled}
            onChange={(e) => act(() => updateSession(s.id, { sound_enabled: e.target.checked }))} data-testid="sound-toggle" /> Sound effects on</label>
          <label className="flex items-center gap-3 text-sm">Rolling animation
            <select data-testid="anim-select" className="input min-h-0 py-1.5 w-auto" value={live?.presentation_payload?.animation_duration ?? s.animation_duration} disabled={disabled} onChange={(e) => act(() => updateSession(s.id, { animation_duration: Number(e.target.value) }))}>
              {[3, 4, 5, 6, 7, 8, 10, 12].map((n) => <option key={n} value={n}>{n} s</option>)}
            </select></label>
          <p className="text-xs text-ink/60">Volume, mute and “test sound” are on the presentation screen itself (move the mouse to show the bar).</p>
        </div>
        <div className="card p-5">
          <h3 className="font-display font-semibold">Gifts</h3>
          <ol className="mt-2 grid grid-cols-5 gap-1.5">
            {[...L.gifts].sort((a, b) => b.gift_number - a.gift_number).map((g) => (
              <li key={g.id} title={g.gift_name} className={`rounded-lg px-1 py-2 text-center text-xs font-bold ${g.status === 'completed' ? 'bg-emerald-600 text-white' : g.status === 'selected' ? 'bg-gold text-navy' : 'bg-sky text-ocean'}`}>{g.gift_number === 1 ? 'GP' : g.gift_number}</li>
            ))}
          </ol>
        </div>
      </div>

      <Modal open={!!redraw} onClose={() => setRedraw(null)} title={redraw ? `Redraw ${redraw.w.gift_number === 1 ? 'Grand Prize' : `Gift No. ${redraw.w.gift_number}`}` : ''}
        footer={<><button type="button" className="btn btn-secondary" onClick={() => setRedraw(null)}>Cancel</button>
          <button type="button" className="btn btn-danger" disabled={busy || !redraw?.reason || (redraw?.explanation || '').trim().length < 5} data-testid="confirm-redraw"
                  onClick={async () => { const r = await act(() => redrawWinner(redraw.w.id, redraw.reason, redraw.explanation), 'Winner voided — draw the gift again'); if (r?.status === 'ok') setRedraw(null); }}>Void winner &amp; allow redraw</button></>}>
        {redraw && (
          <div className="space-y-3">
            <Alert tone="warning" title="The original selection is kept in the audit trail as voided.">The voided person cannot be drawn again in this session.</Alert>
            <fieldset>
              <legend className="label">Reason</legend>
              {REDRAW_REASONS.map((r) => <label key={r.id} className="flex items-center gap-2 py-1"><input type="radio" name="reason" value={r.id} checked={redraw.reason === r.id} onChange={() => setRedraw({ ...redraw, reason: r.id })} data-testid={`reason-${r.id}`} /> {r.label}</label>)}
            </fieldset>
            <label className="block"><span className="label">Explanation (required)</span><textarea className="input min-h-[80px]" value={redraw.explanation} onChange={(e) => setRedraw({ ...redraw, explanation: e.target.value })} data-testid="redraw-explanation" /></label>
          </div>
        )}
      </Modal>
    </div>
  );
}

function WinnerLine({ w, url }) {
  const p = w.raffle_participants || {};
  return (
    <div className="mt-2 flex items-center gap-4">
      <div className="h-20 w-20 shrink-0 overflow-hidden rounded-full border-4 border-gold">
        {url ? <img src={url} alt="" className="h-full w-full object-cover" /> : <DefaultAvatar className="h-full w-full" />}
      </div>
      <div>
        <p className="font-display text-sm font-bold text-ocean">{w.gift_number === 1 ? 'GRAND PRIZE' : `GIFT NO. ${w.gift_number}`}</p>
        <p className="font-display text-xl font-bold" data-testid="control-winner-name">{p.full_name_snapshot}</p>
        <p className="text-sm text-ink/70">{p.designation_snapshot} · {p.region_name_snapshot} · Code <span className="font-mono">{p.employee_code_snapshot}</span></p>
        {!url && w.employee_id && <p className="text-xs text-amber-700">No photo — upload it in Employee Photos, then press “Refresh photo”.</p>}
      </div>
    </div>
  );
}
