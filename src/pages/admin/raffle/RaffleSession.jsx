import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Gift, MonitorPlay } from 'lucide-react';
import { AdminTitle } from '../../../components/AdminLayout';
import { useAdmin } from '../../../components/ProtectedRoute';
import { Spinner, StatusAlert } from '../../../components/Ui';
import { useRaffleLive } from '../../../services/useRaffleLive';
import { STATUS_CHIP } from './RaffleSessions';
import SetupTab from './SetupTab';
import GiftsTab from './GiftsTab';
import ControlTab from './ControlTab';
import WinnersTab from './WinnersTab';
import AuditTab from './AuditTab';

const TABS = [
  { id: 'control', label: 'Live Control' }, { id: 'setup', label: 'Setup & Participants' }, { id: 'gifts', label: 'Gifts' },
  { id: 'winners', label: 'Winners & Gallery' }, { id: 'audit', label: 'Audit Trail' },
];

export default function RaffleSession() {
  const { id } = useParams();
  const L = useRaffleLive(id);
  const { canOperate } = useAdmin();
  const [tab, setTab] = useState(() => (L.session?.status === 'draft' ? 'setup' : 'control'));
  const s = L.session;
  if (L.error && !s) return <StatusAlert code={L.error === 'not_found' ? 'unknown' : L.error} />;
  if (!s) return <Spinner />;
  return (
    <div>
      <Link to="/admin/raffle" className="btn btn-ghost mb-2"><ArrowLeft className="h-4 w-4" aria-hidden="true" /> All sessions</Link>
      <AdminTitle title={s.session_name} Icon={Gift} actions={
        <a href={`#/raffle/presentation/${s.id}`} target="_blank" rel="noopener noreferrer" className="btn btn-navy" data-testid="open-presentation"><MonitorPlay className="h-4 w-4" aria-hidden="true" /> Open presentation screen</a>}>
        <span className={`chip mr-2 ${STATUS_CHIP[s.status]}`} data-testid="session-status">{s.status}</span>
        {s.is_rehearsal ? <span className="chip bg-amber-100 text-amber-900 mr-2">Rehearsal — fictional participants</span> : <span className="chip bg-ocean text-white mr-2">Production</span>}
        {s.total_gifts} gifts · {s.eligible_participant_count ?? '—'} participants
      </AdminTitle>
      <div className="mb-5 flex flex-wrap gap-1 rounded-xl bg-white p-1 border border-ocean/10" role="tablist">
        {TABS.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)} data-testid={`tab-${t.id}`}
                  className={`rounded-lg px-4 py-2 text-sm font-semibold ${tab === t.id ? 'bg-ocean text-white' : 'text-ocean hover:bg-sky'}`}>{t.label}</button>
        ))}
      </div>
      {tab === 'control' && <ControlTab L={L} canOperate={canOperate} />}
      {tab === 'setup' && <SetupTab L={L} canOperate={canOperate} />}
      {tab === 'gifts' && <GiftsTab L={L} canOperate={canOperate} />}
      {tab === 'winners' && <WinnersTab L={L} />}
      {tab === 'audit' && <AuditTab id={s.id} />}
    </div>
  );
}
