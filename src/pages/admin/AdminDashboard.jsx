import { Bar, Doughnut } from 'react-chartjs-2';
import { BadgeCheck, Clock3, Image, LayoutDashboard, PanelsTopLeft, Percent, RefreshCw, UserCheck, UserCog, Users, UserSquare } from 'lucide-react';
import './charts';
import { AdminTitle } from '../../components/AdminLayout';
import { Spinner, StatusAlert } from '../../components/Ui';
import { fetchAnalytics, fetchDesignationSummary, fetchRegionSummary, fetchSizeSummary } from '../../services/adminService';
import { useAdminData } from './useAdminData';
import { SIZES } from '../../config';

export const isDSM = (d) => /\bdsm\b/i.test(d || '');
export const isPSO = (d) => /\bpso\b/i.test(d || '');
export const isRH = (d) => /\brh\b/i.test(d || '');

export default function AdminDashboard() {
  const { data, error, loading, reload } = useAdminData(async () => {
    const [regions, desigs, sizes, analytics] = await Promise.all([fetchRegionSummary(), fetchDesignationSummary(), fetchSizeSummary(), fetchAnalytics().catch(() => [])]);
    return { regions, desigs, sizes, analytics };
  });

  if (loading && !data) return <Spinner label="Loading live dashboard…" />;
  if (error) return <StatusAlert code={error} />;
  const { regions, desigs, sizes, analytics } = data;
  const total = regions.reduce((a, r) => a + r.total_employees, 0);
  const submitted = regions.reduce((a, r) => a + r.submitted, 0);
  const pending = total - submitted;
  const dsm = desigs.filter((d) => isDSM(d.designation)).reduce((a, d) => a + d.total_employees, 0);
  const pso = desigs.filter((d) => isPSO(d.designation)).reduce((a, d) => a + d.total_employees, 0);
  const rh = desigs.filter((d) => isRH(d.designation)).reduce((a, d) => a + d.total_employees, 0);
  const pct = total ? (100 * submitted) / total : 0;
  const sumEvt = (t) => analytics.filter((a) => a.event_type === t).reduce((a, r) => a + r.event_count, 0);

  const kpis = [
    ['Total registered employees', total, Users, 'kpi-total'],
    ['Total DSMs', dsm, UserCog, 'kpi-dsm'],
    ['Total PSOs', pso, UserSquare, 'kpi-pso'],
    ['Total RHs', rh, UserCheck, 'kpi-rh'],
    ['Total size submissions', submitted, BadgeCheck, 'kpi-submitted'],
    ['Pending submissions', pending, Clock3, 'kpi-pending'],
    ['Completion', `${pct.toFixed(1)}%`, Percent, 'kpi-pct'],
    ['Profile pictures generated', analytics.length ? sumEvt('profile_generated') : '—', Image, 'kpi-profile'],
    ['Timeline photos generated', analytics.length ? sumEvt('timeline_generated') : '—', PanelsTopLeft, 'kpi-timeline'],
  ];
  const sizeQty = SIZES.map((s) => sizes.find((x) => x.size === s)?.total_quantity ?? 0);

  return (
    <div>
      <AdminTitle title="Dashboard" Icon={LayoutDashboard} actions={<button type="button" className="btn btn-secondary min-h-[40px] py-2" onClick={reload}><RefreshCw className="h-4 w-4" aria-hidden="true" /> Refresh</button>}>
        Live figures from the database (active employees only).
      </AdminTitle>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        {kpis.map(([label, value, Icon, id]) => (
          <div key={label} className="card p-4">
            <div className="flex items-center justify-between"><p className="text-xs font-semibold uppercase tracking-wide text-ink/60">{label}</p><Icon className="h-5 w-5 text-sea" aria-hidden="true" /></div>
            <p className="mt-2 font-display text-2xl sm:text-3xl font-bold text-ocean tabular-nums" data-testid={id}>{typeof value === 'number' ? value.toLocaleString('en-US') : value}</p>
          </div>
        ))}
      </div>
      {total === 0 && <p className="mt-4 rounded-xl bg-white p-4 text-sm text-ink/70">No employees yet. Go to <b>Employee Master</b> to upload the employee Excel file.</p>}

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <div className="card p-5 lg:col-span-2">
          <h2 className="font-display font-semibold">T-shirt size distribution</h2>
          <div className="mt-3 h-64"><Bar data={{ labels: SIZES, datasets: [{ label: 'Submissions', data: sizeQty, backgroundColor: '#007EA7', borderRadius: 8 }] }}
            options={{ maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true, ticks: { precision: 0 } } } }} aria-label="Bar chart of T-shirt sizes" role="img" /></div>
        </div>
        <div className="card p-5">
          <h2 className="font-display font-semibold">Submission status</h2>
          <div className="mt-3 h-64"><Doughnut data={{ labels: ['Submitted', 'Pending'], datasets: [{ data: [submitted, pending], backgroundColor: ['#007EA7', '#F5E5C8'], borderWidth: 0 }] }}
            options={{ maintainAspectRatio: false, cutout: '62%', plugins: { legend: { position: 'bottom' } } }} aria-label="Doughnut chart submitted vs pending" role="img" /></div>
        </div>
      </div>

      <div className="mt-6 card p-5">
        <h2 className="font-display font-semibold">Region-wise submission progress</h2>
        <div className="table-wrap mt-3">
          <table className="table" data-testid="region-table">
            <thead><tr><th>Region</th><th>Total Employees</th><th>Submitted</th><th>Pending</th><th className="min-w-[180px]">Completion %</th></tr></thead>
            <tbody>
              {regions.map((r) => (
                <tr key={r.region_name}>
                  <td className="font-medium">{r.region_name}</td><td>{r.total_employees}</td><td>{r.submitted}</td><td>{r.pending}</td>
                  <td>
                    <div className="flex items-center gap-2">
                      <div className="h-2.5 flex-1 rounded-full bg-sky" role="progressbar" aria-valuenow={Number(r.completion_pct || 0)} aria-valuemin={0} aria-valuemax={100} aria-label={`${r.region_name} completion`}>
                        <div className="h-2.5 rounded-full bg-sea" style={{ width: `${r.completion_pct || 0}%` }} />
                      </div>
                      <span className="w-12 text-right tabular-nums">{Number(r.completion_pct || 0).toFixed(1)}%</span>
                    </div>
                  </td>
                </tr>
              ))}
              {!regions.length && <tr><td colSpan={5} className="text-center text-ink/60">No data yet</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      <div className="mt-6 card p-5">
        <h2 className="font-display font-semibold">Designation-wise summary</h2>
        <div className="table-wrap mt-3">
          <table className="table" data-testid="designation-table">
            <thead><tr><th>Designation</th><th>Total Employees</th><th>Submitted</th><th>Pending</th></tr></thead>
            <tbody>
              {desigs.map((d) => <tr key={d.designation}><td className="font-medium">{d.designation}</td><td>{d.total_employees}</td><td>{d.submitted}</td><td>{d.pending}</td></tr>)}
              {!desigs.length && <tr><td colSpan={4} className="text-center text-ink/60">No data yet</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
