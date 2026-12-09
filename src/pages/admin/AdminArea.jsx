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
import EmployeePhotos from './EmployeePhotos';
import GiftCollection from './GiftCollection';
import ReportsCenter from './ReportsCenter';
import UsersRoles from './UsersRoles';
import RaffleSessions from './raffle/RaffleSessions';
import RaffleSession from './raffle/RaffleSession';
import HotelDashboard from './hotel/HotelDashboard';
import HotelEmployees from './hotel/HotelEmployees';
import HotelDownloads from './hotel/HotelDownloads';
import HotelSettings from './hotel/HotelSettings';
import { HotelGuard } from './hotel/common';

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
          <Route path="photos" element={<EmployeePhotos />} />
          <Route path="raffle" element={<RaffleSessions />} />
          <Route path="raffle/:id" element={<RaffleSession />} />
          <Route path="hotel" element={<HotelGuard><HotelDashboard /></HotelGuard>} />
          <Route path="hotel/employees" element={<HotelGuard><HotelEmployees /></HotelGuard>} />
          <Route path="hotel/downloads" element={<HotelGuard><HotelDownloads /></HotelGuard>} />
          <Route path="hotel/settings" element={<HotelGuard><HotelSettings /></HotelGuard>} />
          <Route path="gifts" element={<GiftCollection />} />
          <Route path="reports" element={<ReportsCenter />} />
          <Route path="users" element={<UsersRoles />} />
        </Route>
      </Routes>
    </ProtectedRoute>
  );
}
