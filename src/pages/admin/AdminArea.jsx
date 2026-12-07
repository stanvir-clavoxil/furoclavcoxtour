import { Route, Routes } from 'react-router-dom';
import AdminLayout from '../../components/AdminLayout';
import ProtectedRoute from '../../components/ProtectedRoute';
import AdminDashboard from './AdminDashboard';
import AuditLogs from './AuditLogs';
import CampaignSettings from './CampaignSettings';
import EmployeeMaster from './EmployeeMaster';
import ExcelExport from './ExcelExport';
import FrameManagement from './FrameManagement';
import Reports from './Reports';
import Submissions from './Submissions';

export default function AdminArea() {
  return (
    <ProtectedRoute>
      <Routes>
        <Route element={<AdminLayout />}>
          <Route index element={<AdminDashboard />} />
          <Route path="employees" element={<EmployeeMaster />} />
          <Route path="submissions" element={<Submissions mode="all" />} />
          <Route path="pending" element={<Submissions mode="pending" key="pending" />} />
          <Route path="reports/region" element={<Reports mode="region" />} />
          <Route path="reports/size" element={<Reports mode="size" key="size" />} />
          <Route path="export" element={<ExcelExport />} />
          <Route path="settings" element={<CampaignSettings />} />
          <Route path="frames" element={<FrameManagement />} />
          <Route path="audit" element={<AuditLogs />} />
        </Route>
      </Routes>
    </ProtectedRoute>
  );
}
