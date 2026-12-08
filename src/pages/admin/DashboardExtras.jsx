import { Bar } from 'react-chartjs-2';
import { Camera, CameraOff, Gift, PackageCheck, Percent, Trophy } from 'lucide-react';
import './charts';
import { fetchMaster } from '../../services/adminService';
import { listConfirmedWinners, listSessions } from '../../services/raffleService';
import { useAdminData } from './useAdminData';

// Photo + raffle KPIs computed live from the database
export default function DashboardExtras() {
  const { data } = useAdminData(async () => {
    const [master, sessions, winners] = await Promise.all([fetchMaster(), listSessions().catch(() => []), listConfirmedWinners().catch(() => [])]);
    return { master, sessions, winners };
  }, []);
  if (!data) return null;
  const active = data.master.filter((e) => e.is_active !== false);
  const withPhoto = active.filter((e) => e.has_photo).length;
  const prodSessions = data.sessions.filter((s) => !s.is_rehearsal);
  const current = prodSessions.find((s) => ['live', 'paused'].includes(s.status)) || prodSessions[0];
  const prodWinners = data.winners.filter((w) => !w.raffle_sessions?.is_rehearsal && (!current || w.session_id === current.id));
  const collected = prodWinners.filter((w) => w.gift_collection_status === 'collected').length;
  const regions = [...new Set(active.map((e) => e.region_name))].sort();
  const kpis = [
    ['Photos uploaded', withPhoto, Camera, 'kpi-photos'],
    ['Photos missing', active.length - withPhoto, CameraOff, 'kpi-photos-missing'],
    ['Photo completion', `${active.length ? ((100 * withPhoto) / active.length).toFixed(1) : '0.0'}%`, Percent, 'kpi-photo-pct'],
    ['Raffle status', current ? current.status : 'not set up', Gift, 'kpi-raffle'],
    ['Winners confirmed', current ? `${prodWinners.length}/${current.total_gifts}` : '—', Trophy, 'kpi-winners'],
    ['Gifts collected', current ? `${collected}/${prodWinners.length}` : '—', PackageCheck, 'kpi-collected'],
  ];
  return (
    <div className="mt-6">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {kpis.map(([label, value, Icon, id]) => (
          <div key={id} className="card p-4">
            <div className="flex items-center justify-between"><p className="text-xs font-semibold uppercase tracking-wide text-ink/60">{label}</p><Icon className="h-5 w-5 text-sea" aria-hidden="true" /></div>
            <p className="mt-2 font-display text-2xl font-bold text-ocean tabular-nums capitalize" data-testid={id}>{value}</p>
          </div>
        ))}
      </div>
      <div className="card mt-6 p-5">
        <h2 className="font-display font-semibold">Employee photos by region</h2>
        <div className="mt-3 h-64"><Bar data={{ labels: regions, datasets: [
          { label: 'With photo', data: regions.map((r) => active.filter((e) => e.region_name === r && e.has_photo).length), backgroundColor: '#007EA7', borderRadius: 6 },
          { label: 'Missing', data: regions.map((r) => active.filter((e) => e.region_name === r && !e.has_photo).length), backgroundColor: '#F5E5C8', borderRadius: 6 }] }}
          options={{ maintainAspectRatio: false, scales: { x: { stacked: true }, y: { stacked: true, beginAtZero: true, ticks: { precision: 0 } } } }} aria-label="Photos by region" role="img" /></div>
      </div>
    </div>
  );
}
