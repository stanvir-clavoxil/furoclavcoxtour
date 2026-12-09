import { Bar } from 'react-chartjs-2';
import { Link } from 'react-router-dom';
import { BedDouble, FileSpreadsheet, FolderDown, IdCard, RefreshCw } from 'lucide-react';
import '../charts';
import { AdminTitle } from '../../../components/AdminLayout';
import { Alert, Spinner, StatusAlert } from '../../../components/Ui';
import { COMPLETE, hasAny } from '../../../services/hotelNidService';
import { classify, downloadNidReport } from '../../../services/nid/reports';
import { formatBST } from '../../../utils/time';
import { useNidData } from './common';

export function nidKpis(rows, settings) {
  const eligible = rows.filter((r) => r.is_active !== false);
  const complete = eligible.filter((r) => COMPLETE.has(r.submission_status)).length;
  const verified = eligible.filter((r) => r.submission_status === 'verified').length;
  return {
    eligible: eligible.length,
    dsm: eligible.filter((r) => String(r.designation).toUpperCase() === 'DSM').length,
    pso: eligible.filter((r) => String(r.designation).toUpperCase() === 'PSO').length,
    front: eligible.filter((r) => r.front_uploaded_at).length,
    back: eligible.filter((r) => r.back_uploaded_at).length,
    complete,
    incomplete: eligible.filter((r) => classify(r) === 'incomplete').length,
    none: eligible.filter((r) => !hasAny(r) && r.submission_status !== 'resubmission_required').length,
    verified,
    resubmission: eligible.filter((r) => r.submission_status === 'resubmission_required').length,
    pct: eligible.length ? Math.round((complete / eligible.length) * 1000) / 10 : 0,
    ready: settings?.admin_verification ? verified : eligible.filter((r) => r.hotel_booking_readiness === 'ready').length,
  };
}

function groupBy(rows, key) {
  const m = new Map();
  rows.filter((r) => r.is_active !== false).forEach((r) => {
    const k = r[key] || '—';
    const g = m.get(k) || { complete: 0, incomplete: 0, none: 0 };
    g[classify(r)] += 1;
    m.set(k, g);
  });
  return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
}

function StackChart({ groups, label }) {
  const data = {
    labels: groups.map(([k]) => k),
    datasets: [
      { label: 'Complete', data: groups.map(([, g]) => g.complete), backgroundColor: '#007EA7', borderRadius: 4 },
      { label: 'Incomplete', data: groups.map(([, g]) => g.incomplete), backgroundColor: '#FFB703', borderRadius: 4 },
      { label: 'No submission', data: groups.map(([, g]) => g.none), backgroundColor: '#CBD5E1', borderRadius: 4 },
    ],
  };
  return (
    <div className="h-72">
      <Bar data={data} role="img" aria-label={`${label} NID submission chart`}
        options={{ maintainAspectRatio: false, scales: { x: { stacked: true }, y: { stacked: true, beginAtZero: true, ticks: { precision: 0 } } } }} />
    </div>
  );
}

export default function HotelDashboard() {
  const { rows, settings, error, reload } = useNidData();
  if (error) return <StatusAlert code={error} />;
  if (!rows) return <Spinner label="Loading hotel booking data…" />;
  const k = nidKpis(rows, settings);
  const cards = [
    ['Total eligible employees', k.eligible], ['Total DSMs', k.dsm], ['Total PSOs', k.pso],
    ['Front-side uploads', k.front], ['Back-side uploads', k.back], ['Complete NID submissions', k.complete],
    ['Incomplete NID submissions', k.incomplete], ['Employees with no submission', k.none], ['Verified NID submissions', k.verified],
    ['Resubmission required', k.resubmission], ['NID submission completion', `${k.pct}%`], ['Employees ready for hotel booking', k.ready],
  ];
  const retentionDue = settings?.retention_days != null ? new Date(Date.UTC(2026, 11, 15, 18) + settings.retention_days * 86400000) : null;
  return (
    <div className="space-y-6">
      <AdminTitle title="Hotel Room Booking — NID" Icon={BedDouble}
        actions={<>
          <button type="button" className="btn btn-secondary" onClick={reload}><RefreshCw className="h-4 w-4" /> Refresh</button>
          <button type="button" className="btn btn-secondary" onClick={() => downloadNidReport(rows, settings?.export_sort)} data-testid="hotel-report"><FileSpreadsheet className="h-4 w-4" /> NID Report (Excel)</button>
          <Link to="/admin/hotel/downloads" className="btn btn-primary"><FolderDown className="h-4 w-4" /> NID Bulk Download Centre</Link>
        </>}>
        Mandatory NID submission for hotel room booking. {settings?.admin_verification ? 'Admin verification is ON — only Verified employees count as ready.' : 'Admin verification is OFF — a complete submission counts as ready for hotel booking.'}
      </AdminTitle>

      {retentionDue && Date.now() > retentionDue.getTime() && (
        <Alert tone="warning" title="NID retention period has ended">The retention period ended on {formatBST(retentionDue, { withTime: false })}. A Super Admin should delete NID data under Hotel NID Settings → Retention &amp; deletion.</Alert>
      )}

      <section className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4" aria-label="NID summary" data-testid="hotel-kpis">
        {cards.map(([t, v]) => (
          <div key={t} className="card p-4" data-testid={`kpi-${t.toLowerCase().replace(/[^a-z]+/g, '-')}`}>
            <p className="text-xs font-medium text-ink/60">{t}</p>
            <p className="mt-1 font-display text-2xl font-bold text-ocean">{v}</p>
          </div>
        ))}
      </section>

      <div className="grid gap-6 xl:grid-cols-2">
        <section className="card p-5"><h2 className="font-display text-lg font-semibold">Region-wise NID submissions</h2><StackChart groups={groupBy(rows, 'region_name')} label="Region-wise" /></section>
        <section className="card p-5"><h2 className="font-display text-lg font-semibold">Designation-wise NID submissions</h2><StackChart groups={groupBy(rows, 'designation')} label="Designation-wise" /></section>
      </div>
      <Link to="/admin/hotel/employees" className="btn btn-secondary"><IdCard className="h-4 w-4" /> Open the employee NID table</Link>
    </div>
  );
}
