import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  BarChart3, BedDouble, Camera, FolderDown, IdCard, SlidersHorizontal, ClipboardList, Gift, PackageCheck, UserCog, FileText, Clock3, FileSpreadsheet, Frame, History, LayoutDashboard, LogOut, Map, Menu, Settings, Shirt, Users, X,
} from 'lucide-react';
import Logo from './Logo';
import { roleLabel } from '../config';
import { useAdmin } from './ProtectedRoute';
import { signOut } from '../services/adminService';

export const ADMIN_NAV = [
  { to: '/admin', label: 'Dashboard', Icon: LayoutDashboard, end: true },
  { to: '/admin/employees', label: 'Employee Master', Icon: Users },
  { to: '/admin/submissions', label: 'T-shirt Submissions', Icon: Shirt },
  { to: '/admin/pending', label: 'Pending Submissions', Icon: Clock3 },
  { to: '/admin/photos', label: 'Employee Photos', Icon: Camera },
  { to: '/admin/raffle', label: 'Grand Raffle Draw', Icon: Gift },
  { to: '/admin/gifts', label: 'Gift Collection', Icon: PackageCheck },
  { to: '/admin/hotel', label: 'Hotel Booking (NID)', Icon: BedDouble, end: true, hotel: 'view' },
  { to: '/admin/hotel/employees', label: 'NID Submissions', Icon: IdCard, hotel: 'view' },
  { to: '/admin/hotel/downloads', label: 'NID Bulk Download', Icon: FolderDown, hotel: 'view' },
  { to: '/admin/hotel/settings', label: 'Hotel NID Settings', Icon: SlidersHorizontal, hotel: 'view' },
  { to: '/admin/reports/region', label: 'Region-wise Reports', Icon: Map },
  { to: '/admin/reports/size', label: 'Size-wise Reports', Icon: BarChart3 },
  { to: '/admin/reports', label: 'Reports (Excel)', Icon: FileText, end: true },
  { to: '/admin/export', label: 'Excel Export', Icon: FileSpreadsheet },
  { to: '/admin/settings', label: 'Campaign Settings', Icon: Settings, write: true },
  { to: '/admin/frames', label: 'Campaign Assets', Icon: Frame, write: true },
  { to: '/admin/users', label: 'Users & Roles', Icon: UserCog, superOnly: true },
  { to: '/admin/audit', label: 'Audit Logs', Icon: History },
];

export default function AdminLayout() {
  const { profile, canWrite, isSuper, hotel } = useAdmin();
  const [open, setOpen] = useState(false);
  const nav = useNavigate();
  const loc = useLocation();
  useEffect(() => setOpen(false), [loc.pathname]);

  const logout = async () => { await signOut(); nav('/admin/login', { replace: true }); };
  const item = ({ isActive }) => `flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition ${isActive ? 'bg-white text-ocean shadow-sm' : 'text-white/85 hover:bg-white/10 hover:text-white'}`;

  const Sidebar = (
    <nav aria-label="Admin" className="flex h-full flex-col gap-1 p-3">
      <div className="px-3 py-4"><Logo onDark className="h-9" testId="admin-logo" /><p className="mt-1 text-xs uppercase tracking-[0.18em] text-white/70">Admin portal</p></div>
      {ADMIN_NAV.filter((n) => (!n.write || canWrite) && (!n.superOnly || isSuper) && (!n.hotel || hotel?.[n.hotel])).map(({ to, label, Icon, end }) => (
        <NavLink key={to} to={to} end={end} className={item}><Icon className="h-4 w-4 shrink-0" aria-hidden="true" />{label}</NavLink>
      ))}
      <button type="button" onClick={logout} className="mt-2 flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-white/85 hover:bg-white/10" data-testid="logout">
        <LogOut className="h-4 w-4" aria-hidden="true" /> Logout
      </button>
      <div className="mt-auto rounded-lg bg-white/10 px-3 py-3 text-xs text-white/85">
        <p className="font-semibold text-white truncate">{profile.full_name || profile.email}</p>
        <p className="capitalize">{roleLabel(profile.role)}</p>
      </div>
    </nav>
  );

  return (
    <div className="min-h-[calc(100vh-4rem)] bg-sky/40 lg:grid lg:grid-cols-[250px_1fr]">
      <aside className="hidden lg:block hero-ocean">{Sidebar}</aside>
      <div className="lg:hidden sticky top-16 z-30 flex items-center justify-between border-b border-ocean/10 bg-white px-4 py-2">
        <p className="font-display font-semibold text-ocean">Admin portal</p>
        <button type="button" className="btn-icon" onClick={() => setOpen(true)} aria-label="Open admin menu" aria-expanded={open}><Menu className="h-5 w-5" /></button>
      </div>
      {open && (
        <div className="lg:hidden fixed inset-0 z-50 flex" role="dialog" aria-modal="true" aria-label="Admin menu">
          <div className="hero-ocean w-72 max-w-[85vw] h-full overflow-auto relative">
            <button type="button" className="absolute right-3 top-3 text-white p-2" onClick={() => setOpen(false)} aria-label="Close admin menu"><X className="h-5 w-5" /></button>
            {Sidebar}
          </div>
          <button type="button" className="flex-1 bg-ink/50" aria-label="Close menu" onClick={() => setOpen(false)} />
        </div>
      )}
      <main className="min-w-0 p-4 sm:p-6 lg:p-8"><Outlet /></main>
    </div>
  );
}

export function AdminTitle({ title, children, Icon = ClipboardList, actions }) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h1 className="flex items-center gap-2 font-display text-2xl font-bold text-ink"><Icon className="h-6 w-6 text-sea" aria-hidden="true" />{title}</h1>
        {children && <p className="mt-1 text-sm text-ink/70">{children}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}
