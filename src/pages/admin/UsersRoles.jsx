import { UserCog } from 'lucide-react';
import { AdminTitle } from '../../components/AdminLayout';
import { useAdmin } from '../../components/ProtectedRoute';
import { Alert } from '../../components/Ui';
import { Admins } from './CampaignSettings';

const ROLE_HELP = [
  ['Super Admin', 'Everything, including users & roles.'],
  ['Campaign Admin', 'Employees, sizes, photos, settings, assets and reports. Cannot run the raffle draw.'],
  ['Raffle Operator', 'Creates and runs raffle sessions (draw, confirm, redraw) and marks gift collection.'],
  ['Gift Coordinator', 'Marks gifts as collected; read-only elsewhere.'],
  ['Viewer', 'Read-only dashboards and reports; can open the raffle presentation screen.'],
];

export default function UsersRoles() {
  const { isSuper } = useAdmin();
  return (
    <div>
      <AdminTitle title="Users & Roles" Icon={UserCog}>Admin accounts and what each role may do. Roles are enforced by the database, not only the menu.</AdminTitle>
      <div className="card mb-5 p-5"><ul className="grid gap-2 sm:grid-cols-2 text-sm">{ROLE_HELP.map(([r, t]) => <li key={r}><b>{r}</b> — {t}</li>)}</ul></div>
      {isSuper ? <Admins /> : <Alert tone="info" title="Only a Super Admin can manage users." />}
    </div>
  );
}
