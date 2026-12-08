import { useEffect, useState } from 'react';
import { Download, FileSpreadsheet, Image as ImageIcon, PackageCheck, Play, Printer, X } from 'lucide-react';
import DefaultAvatar from '../../../components/DefaultAvatar';
import { useAdmin } from '../../../components/ProtectedRoute';
import { Alert, Modal, Spinner, StatusAlert } from '../../../components/Ui';
import { buildRaffleReport, REPORT_FILES, saveReport } from '../../../services/excelService';
import { getAudit, getParticipants, markCollected } from '../../../services/raffleService';
import { loadPublicSettings } from '../../../services/settingsService';
import { CARD_SIZES, canvasBlob, cardFilename, renderPoster, renderWinnerCard } from '../../../services/winnerCard';
import { downloadBlob } from '../../../utils/download';
import { formatBST } from '../../../utils/time';
import { usePhotoUrls } from '../../raffle/presentationParts';

export const winnerView = (w, gifts = []) => {
  const p = w.raffle_participants || {};
  return { full_name: p.full_name_snapshot, designation: p.designation_snapshot, region_name: p.region_name_snapshot, employee_code: p.employee_code_snapshot,
    gift_number: w.gift_number, gift_name: gifts.find((g) => g.id === w.gift_id)?.gift_name, photo_path: w.photo_path };
};

export default function WinnersTab({ L }) {
  const { canGifts } = useAdmin();
  const [busy, setBusy] = useState(null);
  const [msg, setMsg] = useState(null);
  const [slide, setSlide] = useState(false);
  const confirmed = L.winners.filter((w) => w.winner_status === 'confirmed').sort((a, b) => b.gift_number - a.gift_number);
  const voided = L.winners.filter((w) => w.winner_status === 'voided');
  const urls = usePhotoUrls(confirmed.map((w) => w.photo_path));

  const card = async (w, size, type) => {
    setBusy(`${w.id}-${size.id}-${type}`);
    try {
      const st = await loadPublicSettings();
      const c = await renderWinnerCard({ winner: winnerView(w, L.gifts), size, photoUrl: urls[w.photo_path], logoUrl: st.logo_url || null });
      downloadBlob(await canvasBlob(c, type === 'jpg' ? 'image/jpeg' : 'image/png'), cardFilename(winnerView(w), size.id, type));
    } catch { setMsg({ tone: 'error', title: 'Could not create the card' }); } finally { setBusy(null); }
  };
  const poster = async () => {
    setBusy('poster');
    try {
      const st = await loadPublicSettings();
      const list = [...confirmed].sort((a, b) => b.gift_number - a.gift_number).map((w) => winnerView(w, L.gifts));
      downloadBlob(await canvasBlob(await renderPoster(list, urls, st.logo_url || null)), 'Furoclav_Raffle_Winners_Poster_2026.png');
    } finally { setBusy(null); }
  };
  const report = async () => {
    setBusy('report');
    try {
      const [participants, audit] = await Promise.all([getParticipants(L.session.id), getAudit(L.session.id)]);
      const wb = await buildRaffleReport({ raffle: { session: L.session, gifts: L.gifts, winners: L.winners, participants, audit } });
      await saveReport(wb, L.session.is_rehearsal ? REPORT_FILES.raffle.replace('.xlsx', '_REHEARSAL.xlsx') : REPORT_FILES.raffle);
    } catch { setMsg({ code: 'export_failed' }); } finally { setBusy(null); }
  };
  const collect = async (w, v) => {
    setBusy(`c-${w.id}`);
    try { const r = await markCollected(w.id, v); if (r.status !== 'ok') setMsg({ code: r.status }); await L.reload(); }
    catch (e) { setMsg({ code: e.code }); } finally { setBusy(null); }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2 no-print">
        <button type="button" className="btn btn-primary" onClick={report} disabled={!!busy} data-testid="raffle-report"><FileSpreadsheet className="h-4 w-4" aria-hidden="true" /> Raffle results (Excel)</button>
        <button type="button" className="btn btn-secondary" onClick={poster} disabled={!!busy || !confirmed.length}><ImageIcon className="h-4 w-4" aria-hidden="true" /> All-winners poster (PNG)</button>
        <button type="button" className="btn btn-secondary" onClick={() => setSlide(true)} disabled={!confirmed.length} data-testid="local-slideshow"><Play className="h-4 w-4" aria-hidden="true" /> Slideshow</button>
        <button type="button" className="btn btn-secondary" onClick={() => window.print()} disabled={!confirmed.length}><Printer className="h-4 w-4" aria-hidden="true" /> Print winners list</button>
      </div>
      {msg && (msg.code ? <StatusAlert code={msg.code} /> : <Alert tone={msg.tone} title={msg.title} />)}
      {busy && <Spinner label="Working…" />}
      {!confirmed.length && <Alert tone="info" title="No confirmed winners yet" />}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" data-testid="winner-gallery">
        {confirmed.map((w) => {
          const v = winnerView(w, L.gifts);
          return (
            <div key={w.id} className="card overflow-hidden" data-testid={`winner-card-${w.gift_number}`}>
              <div className="hero-navy flex items-center gap-3 p-4 text-white">
                <div className="h-20 w-20 shrink-0 overflow-hidden rounded-full border-4 border-gold">{urls[w.photo_path] ? <img src={urls[w.photo_path]} alt="" className="h-full w-full object-cover" /> : <DefaultAvatar className="h-full w-full" />}</div>
                <div className="min-w-0">
                  <p className="text-xs font-bold gold-text">{w.gift_number === 1 ? 'GRAND PRIZE' : `GIFT NO. ${w.gift_number}`}{v.gift_name && !/^Gift No\./.test(v.gift_name) && v.gift_name !== 'Grand Prize' ? ` · ${v.gift_name}` : ''}</p>
                  <p className="font-display font-bold leading-tight">{v.full_name}</p>
                  <p className="text-xs text-sky">{v.designation} · {v.region_name} · {v.employee_code}</p>
                </div>
              </div>
              <div className="p-4 space-y-2 text-sm">
                <p className="text-ink/60">Confirmed {formatBST(w.confirmed_at)}{w.draw_attempt > 1 ? ` · draw attempt ${w.draw_attempt}` : ''}</p>
                <div className="flex flex-wrap gap-1 no-print">
                  {CARD_SIZES.map((sz) => ['png', 'jpg'].map((t) => (
                    <button key={sz.id + t} type="button" className="btn btn-ghost min-h-0 px-2 py-1 text-xs" onClick={() => card(w, sz, t)} disabled={!!busy} data-testid={`card-${w.gift_number}-${sz.id}-${t}`}>
                      <Download className="h-3 w-3" aria-hidden="true" /> {sz.w}×{sz.h} {t.toUpperCase()}
                    </button>
                  )))}
                </div>
                <div className="flex items-center justify-between rounded-lg bg-sky/50 px-3 py-2">
                  <span className="flex items-center gap-2"><PackageCheck className="h-4 w-4 text-sea" aria-hidden="true" /> Gift: <b data-testid={`collect-status-${w.gift_number}`}>{w.gift_collection_status === 'collected' ? `Collected ${formatBST(w.collected_at)}` : 'Not yet collected'}</b></span>
                  {canGifts && <button type="button" className="btn btn-secondary min-h-0 py-1 text-xs no-print" disabled={!!busy} onClick={() => collect(w, w.gift_collection_status !== 'collected')} data-testid={`collect-${w.gift_number}`}>{w.gift_collection_status === 'collected' ? 'Undo' : 'Mark collected'}</button>}
                </div>
              </div>
            </div>
          );
        })}
      </div>
      {voided.length > 0 && (
        <div className="card p-4">
          <h3 className="font-display font-semibold">Voided selections (redraws)</h3>
          <ul className="mt-2 space-y-1 text-sm">{voided.map((w) => <li key={w.id}>{w.gift_number === 1 ? 'Grand Prize' : `Gift No. ${w.gift_number}`} · attempt {w.draw_attempt}: {w.raffle_participants?.full_name_snapshot} — <i>{w.void_reason}</i> ({formatBST(w.voided_at)})</li>)}</ul>
        </div>
      )}
      {slide && <LocalSlideshow winners={confirmed} urls={urls} gifts={L.gifts} seconds={L.session.slideshow_seconds || 5} onClose={() => setSlide(false)} />}
    </div>
  );
}

export function LocalSlideshow({ winners, urls, gifts, seconds, onClose }) {
  const [i, setI] = useState(0);
  useEffect(() => { const t = setInterval(() => setI((x) => x + 1), seconds * 1000); return () => clearInterval(t); }, [seconds]);
  const w = winners[i % winners.length]; const v = winnerView(w, gifts);
  return (
    <div className="fixed inset-0 z-50 hero-navy flex flex-col items-center justify-center text-white text-center p-6" role="dialog" aria-label="Winner slideshow" data-testid="slideshow">
      <button type="button" className="absolute right-4 top-4 p-2" onClick={onClose} aria-label="Close slideshow"><X className="h-6 w-6" /></button>
      <div className="h-64 w-64 overflow-hidden rounded-full border-8 border-gold">{urls[w.photo_path] ? <img src={urls[w.photo_path]} alt="" className="h-full w-full object-cover" /> : <DefaultAvatar className="h-full w-full" />}</div>
      <p className="mt-6 font-display text-4xl font-bold gold-text">{w.gift_number === 1 ? 'GRAND PRIZE' : `GIFT NO. ${w.gift_number}`}</p>
      <p className="mt-3 font-display text-5xl font-bold">{v.full_name}</p>
      <p className="mt-2 text-2xl text-sky">{v.designation} · {v.region_name}</p>
      <div className="mt-6 flex gap-2"><button type="button" className="btn btn-secondary" onClick={() => setI((x) => x + winners.length - 1)}>Previous</button><button type="button" className="btn btn-gold" onClick={() => setI((x) => x + 1)}>Next</button></div>
    </div>
  );
}
