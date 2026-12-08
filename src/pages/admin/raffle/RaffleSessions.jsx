import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { FlaskConical, Gift, Plus, RotateCcw } from 'lucide-react';
import { AdminTitle } from '../../../components/AdminLayout';
import { useAdmin } from '../../../components/ProtectedRoute';
import { Alert, Modal, Spinner, StatusAlert } from '../../../components/Ui';
import { createSession, listSessions, resetRehearsal } from '../../../services/raffleService';
import { formatBST } from '../../../utils/time';
import { useAdminData } from '../useAdminData';
import DefaultGifts from './DefaultGifts';

export const STATUS_CHIP = {
  draft: 'bg-sky text-ocean', ready: 'bg-gold text-navy', live: 'bg-red-600 text-white', paused: 'bg-amber-100 text-amber-900',
  completed: 'bg-emerald-600 text-white', cancelled: 'bg-ink/10 text-ink/60',
};

export default function RaffleSessions() {
  const { canOperate } = useAdmin();
  const { data, error, loading, reload } = useAdminData(() => listSessions(), []);
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const nav = useNavigate();

  const create = async (e) => {
    e.preventDefault(); setBusy(true); setMsg(null);
    try {
      const id = await createSession(form.name.trim(), Number(form.gifts), form.rehearsal, form.rehearsal ? { mode: 'rehearsal', fictional_count: Number(form.fictional) } : { mode: 'all' });
      setForm(null); nav(`/admin/raffle/${id}`);
    } catch (e2) { setMsg({ code: e2.code }); } finally { setBusy(false); }
  };
  const doReset = async () => {
    setBusy(true);
    try { const r = await resetRehearsal(); setMsg({ tone: 'success', title: `Rehearsal data reset (${r.deleted_sessions} session(s) removed). Production sessions were not touched.` }); reload(); }
    catch (e) { setMsg({ code: e.code }); } finally { setBusy(false); setConfirmReset(false); }
  };

  return (
    <div>
      <AdminTitle title="Raffle Sessions" Icon={Gift} actions={canOperate && <>
        <button type="button" className="btn btn-secondary" onClick={() => setForm({ name: 'Rehearsal', gifts: 15, rehearsal: true, fictional: 40 })} data-testid="new-rehearsal"><FlaskConical className="h-4 w-4" aria-hidden="true" /> New rehearsal</button>
        <button type="button" className="btn btn-primary" onClick={() => setForm({ name: 'Grand Raffle Draw 2026', gifts: 15, rehearsal: false, fictional: 40 })} data-testid="new-session"><Plus className="h-4 w-4" aria-hidden="true" /> New session</button>
      </>}>
        Production sessions draw from the real employee list. Rehearsal sessions use fictional participants and can be reset at any time.
      </AdminTitle>
      {msg && (msg.code ? <StatusAlert code={msg.code} className="mb-4" /> : <Alert tone={msg.tone} title={msg.title} className="mb-4" testId="raffle-msg" />)}
      {loading && !data ? <Spinner /> : error ? <StatusAlert code={error} /> : (
        <div className="table-wrap bg-white"><table className="table" data-testid="sessions-table">
          <thead><tr><th>Session</th><th>Mode</th><th>Status</th><th>Gifts</th><th>Participants</th><th>Created (BST)</th><th /></tr></thead>
          <tbody>
            {(data || []).length === 0 && <tr><td colSpan={7} className="text-center text-ink/60 py-6">No raffle sessions yet.</td></tr>}
            {(data || []).map((s) => (
              <tr key={s.id}>
                <td className="font-semibold">{s.session_name}</td>
                <td>{s.is_rehearsal ? <span className="chip bg-amber-100 text-amber-900">Rehearsal</span> : <span className="chip bg-ocean text-white">Production</span>}</td>
                <td><span className={`chip ${STATUS_CHIP[s.status]}`}>{s.status}</span></td>
                <td>{s.total_gifts}</td><td>{s.eligible_participant_count ?? '—'}</td><td>{formatBST(s.created_at)}</td>
                <td><Link className="btn btn-secondary min-h-[36px] py-1.5" to={`/admin/raffle/${s.id}`} data-testid={`open-session-${s.session_name}`}>Open</Link></td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
      <DefaultGifts canOperate={canOperate} />
      {canOperate && (
        <div className="card mt-6 p-5 max-w-2xl">
          <h2 className="font-display font-semibold">Reset Rehearsal</h2>
          <p className="text-sm text-ink/70">Deletes every rehearsal session and its fictional participants and winners. Production sessions are never affected and completed production sessions can never be reset.</p>
          <button type="button" className="btn btn-danger mt-3" onClick={() => setConfirmReset(true)} disabled={busy} data-testid="reset-rehearsal"><RotateCcw className="h-4 w-4" aria-hidden="true" /> Reset Rehearsal</button>
        </div>
      )}
      <Modal open={!!form} onClose={() => setForm(null)} title={form?.rehearsal ? 'New rehearsal session' : 'New production session'}
        footer={<><button type="button" className="btn btn-secondary" onClick={() => setForm(null)}>Cancel</button><button type="submit" form="new-session-form" className="btn btn-primary" disabled={busy} data-testid="create-session">Create</button></>}>
        {form && (
          <form id="new-session-form" onSubmit={create} className="space-y-3">
            <label className="block"><span className="label">Session name</span><input className="input" required maxLength={120} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} data-testid="session-name" /></label>
            <label className="block"><span className="label">Number of gifts</span><input type="number" min={1} max={50} className="input" value={form.gifts} onChange={(e) => setForm({ ...form, gifts: e.target.value })} data-testid="session-gifts" /></label>
            {form.rehearsal && <label className="block"><span className="label">Fictional participants</span><input type="number" min={form.gifts} max={500} className="input" value={form.fictional} onChange={(e) => setForm({ ...form, fictional: e.target.value })} /></label>}
            <p className="text-xs text-ink/60">Gifts are prefilled from the default gift list below (Gift No. 1 = Grand Prize). You can rename them for this session in the Gifts tab.</p>
          </form>
        )}
      </Modal>
      <Modal open={confirmReset} onClose={() => setConfirmReset(false)} title="Reset all rehearsal data?"
        footer={<><button type="button" className="btn btn-secondary" onClick={() => setConfirmReset(false)}>Cancel</button><button type="button" className="btn btn-danger" onClick={doReset} disabled={busy} data-testid="confirm-reset-rehearsal">Reset Rehearsal</button></>}>
        <p>All rehearsal sessions will be deleted. Production sessions are not affected.</p>
      </Modal>
    </div>
  );
}
