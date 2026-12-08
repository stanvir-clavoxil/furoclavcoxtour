import { Spinner, StatusAlert } from '../../../components/Ui';
import { getAudit } from '../../../services/raffleService';
import { formatBST } from '../../../utils/time';
import { useAdminData } from '../useAdminData';

export default function AuditTab({ id }) {
  const { data, error, loading } = useAdminData(() => getAudit(id), [id]);
  if (loading && !data) return <Spinner />;
  if (error) return <StatusAlert code={error} />;
  return (
    <div className="table-wrap bg-white"><table className="table" data-testid="raffle-audit">
      <thead><tr><th>Time (BST)</th><th>Action</th><th>Details</th><th>Reason</th><th>Candidates</th><th>Algorithm</th></tr></thead>
      <tbody>{data.map((a) => (
        <tr key={a.id}><td className="whitespace-nowrap">{formatBST(a.created_at)}</td><td className="font-semibold">{a.action_type.replaceAll('_', ' ')}</td>
          <td className="text-xs font-mono max-w-md truncate" title={JSON.stringify(a.new_value)}>{a.new_value ? JSON.stringify(a.new_value) : ''}</td>
          <td>{a.reason || ''}</td><td>{a.eligible_candidate_count ?? ''}</td><td className="text-xs">{a.algorithm_version || ''}</td></tr>
      ))}</tbody>
    </table></div>
  );
}
