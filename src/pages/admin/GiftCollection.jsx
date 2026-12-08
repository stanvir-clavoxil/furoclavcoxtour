import { useState } from 'react';
import { PackageCheck, Search } from 'lucide-react';
import { AdminTitle } from '../../components/AdminLayout';
import { useAdmin } from '../../components/ProtectedRoute';
import { Alert, Spinner, StatusAlert } from '../../components/Ui';
import { listConfirmedWinners, markCollected } from '../../services/raffleService';
import { formatBST } from '../../utils/time';
import { useAdminData } from './useAdminData';

export default function GiftCollection() {
  const { canGifts } = useAdmin();
  const [showRehearsal, setShowRehearsal] = useState(false);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(null);
  const [msg, setMsg] = useState(null);
  const { data, error, loading, reload } = useAdminData(() => listConfirmedWinners(), []);
  if (loading && !data) return <Spinner />;
  if (error) return <StatusAlert code={error} />;
  const rows = (data || []).filter((w) => showRehearsal || !w.raffle_sessions?.is_rehearsal)
    .filter((w) => !q || JSON.stringify(w.raffle_participants || {}).toLowerCase().includes(q.toLowerCase()));
  const collected = rows.filter((w) => w.gift_collection_status === 'collected').length;
  const toggle = async (w) => {
    setBusy(w.id); setMsg(null);
    try { const r = await markCollected(w.id, w.gift_collection_status !== 'collected'); if (r.status !== 'ok') setMsg(r.status); await reload(); }
    catch (e) { setMsg(e.code); } finally { setBusy(null); }
  };
  return (
    <div>
      <AdminTitle title="Gift Collection" Icon={PackageCheck}>Confirmed raffle winners and whether they have collected their gift. {collected} of {rows.length} collected.</AdminTitle>
      {msg && <StatusAlert code={msg} className="mb-4" />}
      {!canGifts && <Alert tone="info" title="View only" className="mb-4">Only a Gift Coordinator, Raffle Operator or Super Admin can mark gifts as collected.</Alert>}
      <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center">
        <label className="relative flex-1"><Search className="absolute left-3 top-3.5 h-5 w-5 text-ink/40" aria-hidden="true" /><input className="input pl-10" placeholder="Search winner" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search winner" /></label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={showRehearsal} onChange={(e) => setShowRehearsal(e.target.checked)} data-testid="show-rehearsal" /> Include rehearsal sessions</label>
      </div>
      {!rows.length ? <Alert tone="info" title="No confirmed winners yet" /> : (
        <div className="table-wrap card"><table className="table" data-testid="gift-table">
          <thead><tr><th>Session</th><th>Gift</th><th>Winner</th><th>Code</th><th>Region</th><th>Collection</th><th /></tr></thead>
          <tbody>{rows.map((w) => (
            <tr key={w.id}>
              <td className="text-xs">{w.raffle_sessions?.session_name}{w.raffle_sessions?.is_rehearsal ? ' (rehearsal)' : ''}</td>
              <td className="font-semibold">{w.gift_number === 1 ? 'Grand Prize' : `Gift No. ${w.gift_number}`}<div className="text-xs font-normal text-ink/60">{w.raffle_gifts?.gift_name}</div></td>
              <td>{w.raffle_participants?.full_name_snapshot}<div className="text-xs text-ink/60">{w.raffle_participants?.designation_snapshot}</div></td>
              <td className="font-mono">{w.raffle_participants?.employee_code_snapshot}</td>
              <td>{w.raffle_participants?.region_name_snapshot}</td>
              <td>{w.gift_collection_status === 'collected' ? <span className="chip bg-emerald-100 text-emerald-800">Collected {formatBST(w.collected_at)}</span> : <span className="chip bg-amber-100 text-amber-900">Not yet collected</span>}</td>
              <td>{canGifts && <button type="button" className="btn btn-secondary min-h-0 py-1 text-xs" disabled={busy === w.id} onClick={() => toggle(w)} data-testid={`gift-toggle-${w.gift_number}`}>{w.gift_collection_status === 'collected' ? 'Undo' : 'Mark collected'}</button>}</td>
            </tr>))}</tbody>
        </table></div>
      )}
    </div>
  );
}
