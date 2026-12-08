import { useState } from 'react';
import { FileSpreadsheet } from 'lucide-react';
import { AdminTitle } from '../../components/AdminLayout';
import { Alert, Spinner, StatusAlert } from '../../components/Ui';
import { fetchAdmins, fetchAuditLogs, fetchMaster, fetchSizeHistory, logExport } from '../../services/adminService';
import { buildMasterReport, buildPhotoReport, buildProcurementWorkbook, buildRaffleReport, loadRaffleForReport, REPORT_FILES, saveReport } from '../../services/excelService';
import { listSessions } from '../../services/raffleService';
import { useAdminData } from './useAdminData';

export default function ReportsCenter() {
  const { data: sessions } = useAdminData(() => listSessions(), []);
  const [sid, setSid] = useState('');
  const [busy, setBusy] = useState(null);
  const [msg, setMsg] = useState(null);
  const prod = (sessions || []).filter((s) => !s.is_rehearsal);
  const run = async (id, fn) => { setBusy(id); setMsg(null); try { await fn(); setMsg({ ok: true }); } catch (e) { setMsg({ code: e.code || 'export_failed' }); } finally { setBusy(null); } };

  const tshirt = () => run('tshirt', async () => {
    const [m, history] = await Promise.all([fetchMaster(), fetchSizeHistory()]);
    await saveReport((await buildProcurementWorkbook({ master: m, history })).wb, REPORT_FILES.tshirt); logExport('tshirt_report', m.length);
  });
  const photo = () => run('photo', async () => { const m = await fetchMaster(); await saveReport(await buildPhotoReport({ master: m }), REPORT_FILES.photo); logExport('photo_report', m.length); });
  const raffle = () => run('raffle', async () => {
    const r = await loadRaffleForReport(sid || null);
    await saveReport(await buildRaffleReport({ raffle: r }), r?.session?.is_rehearsal ? REPORT_FILES.raffle.replace('.xlsx', '_REHEARSAL.xlsx') : REPORT_FILES.raffle);
    logExport('raffle_report', r?.winners?.length ?? 0);
  });
  const master = () => run('master', async () => {
    const [m, r, audit, admins] = await Promise.all([fetchMaster(), loadRaffleForReport(sid || null), fetchAuditLogs({ limit: 5000 }).catch(() => []), fetchAdmins().catch(() => [])]);
    await saveReport(await buildMasterReport({ master: m, raffle: r && !r.session.is_rehearsal ? r : null, audit, admins }), REPORT_FILES.master); logExport('master_report', m.length);
  });

  const Item = ({ id, title, file, children, onClick }) => (
    <div className="card p-5 flex flex-col">
      <h2 className="font-display font-semibold">{title}</h2>
      <p className="mt-1 font-mono text-xs text-ink/60">{file}</p>
      <div className="mt-2 flex-1 text-sm text-ink/75">{children}</div>
      <button type="button" className="btn btn-primary mt-4" onClick={onClick} disabled={!!busy} data-testid={`report-${id}`}>{busy === id ? <Spinner label="Building…" /> : <><FileSpreadsheet className="h-4 w-4" aria-hidden="true" /> Download</>}</button>
    </div>
  );
  return (
    <div>
      <AdminTitle title="Reports" Icon={FileSpreadsheet}>Four Excel reports built live from the latest database data. Codes are stored as text, times are Bangladesh Standard Time (BST), and no photo links are included.</AdminTitle>
      {msg && (msg.ok ? <Alert tone="success" title="Report downloaded" className="mb-4" testId="report-ok" /> : <StatusAlert code={msg.code} className="mb-4" />)}
      <label className="mb-4 flex flex-wrap items-center gap-2 text-sm">Raffle session for reports 03 and 04
        <select className="input w-auto" value={sid} onChange={(e) => setSid(e.target.value)} aria-label="Raffle session" data-testid="report-session">
          <option value="">Current / latest production session</option>
          {[...prod, ...(sessions || []).filter((s) => s.is_rehearsal)].map((s) => <option key={s.id} value={s.id}>{s.session_name}{s.is_rehearsal ? ' (rehearsal)' : ''} — {s.status}</option>)}
        </select>
      </label>
      <div className="grid gap-4 md:grid-cols-2">
        <Item id="tshirt" title="Report 01 — T-shirt registration report" file={REPORT_FILES.tshirt} onClick={tshirt}>Sheets: T-shirt Registration (DSM/PSO Code, Full Name, Designation, Region Name, Size — every employee, blank size when pending), Submitted Employees, Pending Employees, Size Summary, Region-wise Summary, Designation-wise Summary, Submission Log.</Item>
        <Item id="photo" title="Report 02 — Employee photograph status" file={REPORT_FILES.photo} onClick={photo}>DSM/PSO Code, Full Name, Designation, Region Name, Photo Status, Upload Date.</Item>
        <Item id="raffle" title="Report 03 — Raffle winner report" file={REPORT_FILES.raffle} onClick={raffle}>Sheets: Winners, Eligible Participants, Gift Summary, Region-wise Winners, Designation-wise Winners, Gift Collection, Draw Audit Log.</Item>
        <Item id="master" title="Report 04 — Combined campaign report" file={REPORT_FILES.master} onClick={master}>11 sheets: Employee Master, T-shirt Submissions, Pending T-shirt Submissions, T-shirt Size Summary, Region-wise T-shirt Summary, Employee Photo Status, Raffle Participants, Raffle Winners, Gift Collection, Campaign Summary, Audit Logs.</Item>
      </div>
    </div>
  );
}
