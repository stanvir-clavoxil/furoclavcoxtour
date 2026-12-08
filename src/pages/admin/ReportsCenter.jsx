import { useState } from 'react';
import { Link } from 'react-router-dom';
import { FileSpreadsheet } from 'lucide-react';
import { AdminTitle } from '../../components/AdminLayout';
import { Alert, Spinner, StatusAlert } from '../../components/Ui';
import { fetchMaster, logExport } from '../../services/adminService';
import { buildMasterReport, buildPhotoReport, buildRaffleReport, REPORT_FILES, saveReport } from '../../services/excelService';
import { getAudit, getGifts, getParticipants, getWinners, listConfirmedWinners, listSessions } from '../../services/raffleService';
import { useAdminData } from './useAdminData';

export default function ReportsCenter() {
  const { data: sessions } = useAdminData(() => listSessions(), []);
  const [sid, setSid] = useState('');
  const [busy, setBusy] = useState(null);
  const [msg, setMsg] = useState(null);
  const prod = (sessions || []).filter((s) => !s.is_rehearsal);
  const run = async (id, fn) => { setBusy(id); setMsg(null); try { await fn(); setMsg({ ok: true }); } catch (e) { setMsg({ code: e.code || 'export_failed' }); } finally { setBusy(null); } };

  const master = () => run('master', async () => {
    const [m, winners] = await Promise.all([fetchMaster(), listConfirmedWinners()]);
    const real = winners.filter((w) => !w.raffle_sessions?.is_rehearsal);
    await saveReport(await buildMasterReport({ master: m, winners: real }), REPORT_FILES.master); logExport('master_report', m.length);
  });
  const photo = () => run('photo', async () => { const m = await fetchMaster(); await saveReport(await buildPhotoReport({ master: m }), REPORT_FILES.photo); logExport('photo_report', m.length); });
  const raffle = () => run('raffle', async () => {
    const s = (sessions || []).find((x) => x.id === (sid || prod[0]?.id));
    if (!s) throw Object.assign(new Error('none'), { code: 'export_failed' });
    const [gifts, winners, participants, audit] = await Promise.all([getGifts(s.id), getWinners(s.id), getParticipants(s.id), getAudit(s.id)]);
    await saveReport(await buildRaffleReport({ session: s, gifts, winners, participants, audit }), s.is_rehearsal ? REPORT_FILES.raffle.replace('.xlsx', '_REHEARSAL.xlsx') : REPORT_FILES.raffle);
    logExport('raffle_report', winners.length);
  });

  const Item = ({ id, title, file, children, onClick, disabled }) => (
    <div className="card p-5 flex flex-col">
      <h2 className="font-display font-semibold">{title}</h2>
      <p className="mt-1 font-mono text-xs text-ink/60">{file}</p>
      <div className="mt-2 flex-1 text-sm text-ink/75">{children}</div>
      {onClick ? <button type="button" className="btn btn-primary mt-4" onClick={onClick} disabled={!!busy || disabled} data-testid={`report-${id}`}>{busy === id ? <Spinner label="Building…" /> : <><FileSpreadsheet className="h-4 w-4" aria-hidden="true" /> Download</>}</button>
        : <Link to="/admin/export" className="btn btn-secondary mt-4">Open Excel Export</Link>}
    </div>
  );
  return (
    <div>
      <AdminTitle title="Reports" Icon={FileSpreadsheet}>Four Excel reports built live from the database. Codes are stored as text, times are Bangladesh time (BST), and no photo links are included.</AdminTitle>
      {msg && (msg.ok ? <Alert tone="success" title="Report downloaded" className="mb-4" testId="report-ok" /> : <StatusAlert code={msg.code} className="mb-4" />)}
      <div className="grid gap-4 md:grid-cols-2">
        <Item id="master" title="1. Campaign master report" file={REPORT_FILES.master} onClick={master}>Every active employee with T-shirt size, photo status and raffle result (production sessions only), plus region and designation summaries.</Item>
        <Item id="tshirt" title="2. T-shirt size / procurement" file={REPORT_FILES.tshirt}>The existing procurement workbook (size totals, region × size, submissions, pending list).</Item>
        <Item id="photo" title="3. Employee photo status" file={REPORT_FILES.photo} onClick={photo}>Who has uploaded a photo, who is missing, and completion by region.</Item>
        <Item id="raffle" title="4. Grand raffle results" file={REPORT_FILES.raffle} onClick={raffle} disabled={!(sessions || []).length}>
          Winners, every draw attempt (including redraw reasons), participant snapshot and the session audit trail.
          <select className="input mt-2" value={sid} onChange={(e) => setSid(e.target.value)} aria-label="Raffle session" data-testid="report-session">
            {!sessions?.length && <option value="">No sessions yet</option>}
            {[...prod, ...(sessions || []).filter((s) => s.is_rehearsal)].map((s) => <option key={s.id} value={s.id}>{s.session_name}{s.is_rehearsal ? ' (rehearsal)' : ''} — {s.status}</option>)}
          </select>
        </Item>
      </div>
    </div>
  );
}
