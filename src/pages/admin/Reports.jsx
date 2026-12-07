import { Bar } from 'react-chartjs-2';
import { BarChart3, Download, Map } from 'lucide-react';
import './charts';
import { AdminTitle } from '../../components/AdminLayout';
import { Spinner, StatusAlert } from '../../components/Ui';
import { SIZES } from '../../config';
import { fetchDesignationSummary, fetchRegionSummary, fetchSizeSummary } from '../../services/adminService';
import { useAdminData } from './useAdminData';

const KEYS = ['s', 'm', 'l', 'xl', 'xxl', 'xxxl'];

export default function Reports({ mode = 'region' }) {
  const { data, error, loading } = useAdminData(async () => {
    const [regions, desigs, sizes] = await Promise.all([fetchRegionSummary(), fetchDesignationSummary(), fetchSizeSummary()]);
    return { regions, desigs, sizes };
  }, []);
  if (loading) return <Spinner />;
  if (error) return <StatusAlert code={error} />;
  const { regions, desigs, sizes } = data;

  if (mode === 'size') {
    const total = sizes.reduce((a, s) => a + s.total_quantity, 0);
    return (
      <div>
        <AdminTitle title="Size-wise Reports" Icon={BarChart3}>Procurement quantities by size (active employees).</AdminTitle>
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="card p-5">
            <div className="table-wrap"><table className="table" data-testid="size-table">
              <thead><tr><th>Size</th><th>Total Quantity</th><th>Share</th></tr></thead>
              <tbody>{sizes.map((s) => <tr key={s.size}><td className="font-semibold">{s.size}</td><td className="tabular-nums">{s.total_quantity}</td><td>{total ? ((100 * s.total_quantity) / total).toFixed(1) : '0.0'}%</td></tr>)}</tbody>
              <tfoot><tr className="font-bold bg-sky"><td className="px-3 py-2.5">Grand Total</td><td className="px-3 py-2.5" data-testid="size-grand-total">{total}</td><td className="px-3 py-2.5">100%</td></tr></tfoot>
            </table></div>
          </div>
          <div className="card p-5"><div className="h-72">
            <Bar data={{ labels: SIZES, datasets: [{ label: 'Quantity', data: SIZES.map((s) => sizes.find((x) => x.size === s)?.total_quantity || 0), backgroundColor: '#005578', borderRadius: 8 }] }}
                 options={{ maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true, ticks: { precision: 0 } } } }} />
          </div></div>
        </div>
        <SizeMatrix title="Designation × size" rows={desigs} labelKey="designation" />
      </div>
    );
  }

  return (
    <div>
      <AdminTitle title="Region-wise Reports" Icon={Map}>Submission progress and size mix per region.</AdminTitle>
      <div className="card p-5"><div className="h-80">
        <Bar data={{ labels: regions.map((r) => r.region_name), datasets: [
          { label: 'Submitted', data: regions.map((r) => r.submitted), backgroundColor: '#007EA7', borderRadius: 6 },
          { label: 'Pending', data: regions.map((r) => r.pending), backgroundColor: '#F5E5C8', borderRadius: 6 }] }}
          options={{ maintainAspectRatio: false, scales: { x: { stacked: true }, y: { stacked: true, beginAtZero: true, ticks: { precision: 0 } } } }} />
      </div></div>
      <SizeMatrix title="Region × size" rows={regions} labelKey="region_name" withPending />
    </div>
  );
}

function SizeMatrix({ title, rows, labelKey, withPending }) {
  const tot = (k) => rows.reduce((a, r) => a + (r[k] || 0), 0);
  return (
    <div className="card mt-6 p-5">
      <h2 className="font-display font-semibold">{title}</h2>
      <div className="table-wrap mt-3"><table className="table" data-testid={`matrix-${labelKey}`}>
        <thead><tr><th>{labelKey === 'region_name' ? 'Region' : 'Designation'}</th>{SIZES.map((s) => <th key={s}>{s}</th>)}<th>Total Submitted</th>{withPending && <><th>Pending</th><th>Completion %</th></>}</tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r[labelKey]}><td className="font-medium">{r[labelKey]}</td>{KEYS.map((k) => <td key={k} className="tabular-nums">{r[k]}</td>)}<td className="font-semibold">{r.submitted}</td>
            {withPending && <><td>{r.pending}</td><td>{Number(r.completion_pct || 0).toFixed(1)}%</td></>}</tr>
        ))}</tbody>
        <tfoot><tr className="bg-sky font-bold"><td className="px-3 py-2.5">Grand Total</td>{KEYS.map((k) => <td key={k} className="px-3 py-2.5">{tot(k)}</td>)}<td className="px-3 py-2.5">{tot('submitted')}</td>
          {withPending && <><td className="px-3 py-2.5">{tot('pending')}</td><td className="px-3 py-2.5">{tot('total_employees') ? ((100 * tot('submitted')) / tot('total_employees')).toFixed(1) : '0.0'}%</td></>}</tr></tfoot>
      </table></div>
    </div>
  );
}
