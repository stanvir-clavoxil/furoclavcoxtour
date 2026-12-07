import { lazy, Suspense, useEffect } from 'react';
import { Outlet, Route, Routes, useLocation } from 'react-router-dom';
import Footer from './components/Footer';
import Header from './components/Header';
import { Spinner } from './components/Ui';
import Home from './pages/Home';
import NotFound from './pages/NotFound';
import PrivacyPolicy from './pages/PrivacyPolicy';

const ProfileGenerator = lazy(() => import('./pages/ProfileGenerator'));
const TimelineGenerator = lazy(() => import('./pages/TimelineGenerator'));
const TshirtRegistration = lazy(() => import('./pages/TshirtRegistration'));
const AdminLogin = lazy(() => import('./pages/AdminLogin'));
const AdminResetPassword = lazy(() => import('./pages/AdminResetPassword'));
const AdminArea = lazy(() => import('./pages/admin/AdminArea'));

function Shell() {
  const { pathname } = useLocation();
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);
  const isAdmin = pathname.startsWith('/admin') && pathname !== '/admin/login' && pathname !== '/admin/reset-password';
  return (
    <div className="flex min-h-screen flex-col">
      <Header />
      <main id="main" className="flex-1" tabIndex={-1}>
        <Suspense fallback={<div className="flex justify-center py-24"><Spinner /></div>}>
          <Outlet />
        </Suspense>
      </main>
      {!isAdmin && <Footer />}
    </div>
  );
}

export default function App() {
  return (
    <Routes>
      <Route element={<Shell />}>
        <Route index element={<Home />} />
        <Route path="profile-picture" element={<ProfileGenerator />} />
        <Route path="timeline-photo" element={<TimelineGenerator />} />
        <Route path="tshirt-registration" element={<TshirtRegistration />} />
        <Route path="privacy" element={<PrivacyPolicy />} />
        <Route path="admin/login" element={<AdminLogin />} />
        <Route path="admin/reset-password" element={<AdminResetPassword />} />
        <Route path="admin/*" element={<AdminArea />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}
