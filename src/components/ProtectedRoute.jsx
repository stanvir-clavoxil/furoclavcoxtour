import { createContext, useContext, useEffect, useState } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';
import BackendNotice from './BackendNotice';
import { Spinner } from './Ui';
import { isBackendConfigured } from '../config';
import { getMyAdminProfile, signOut } from '../services/adminService';
import { hotelMyAccess } from '../services/hotelNidService';
import { supabase } from '../services/supabase';

const AdminCtx = createContext(null);
export const useAdmin = () => useContext(AdminCtx);

// Admin rights are verified against the database (admin_profiles + RLS);
// the browser check only decides what to render.
export default function ProtectedRoute({ children }) {
  const loc = useLocation();
  const [state, setState] = useState({ status: 'checking' });

  useEffect(() => {
    if (!isBackendConfigured) return undefined;
    let alive = true;
    const check = () => getMyAdminProfile()
      .then(async (p) => {
        const hotel = p ? await hotelMyAccess() : null;
        if (alive) setState(p ? { status: 'ok', profile: p, hotel } : { status: 'denied' });
      })
      .catch((e) => alive && setState({ status: e.code === 'network' ? 'network' : 'denied' }));
    check();
    const { data: sub } = supabase.auth.onAuthStateChange((evt) => {
      if (evt === 'SIGNED_OUT') alive && setState({ status: 'signed_out' });
    });
    return () => { alive = false; sub.subscription.unsubscribe(); };
  }, []);

  if (!isBackendConfigured) return <div className="mx-auto max-w-3xl px-4 py-12"><BackendNotice area="The admin portal" /></div>;
  if (state.status === 'checking') return <div className="flex justify-center py-24"><Spinner label="Checking admin access…" /></div>;
  if (state.status === 'signed_out') return <Navigate to="/admin/login" replace state={{ from: loc.pathname }} />;
  if (state.status !== 'ok') {
    return (
      <div className="mx-auto max-w-lg px-4 py-16" data-testid="unauthorized">
        <div className="card p-8 text-center">
          <ShieldAlert className="mx-auto h-10 w-10 text-red-600" aria-hidden="true" />
          <h1 className="mt-3 font-display text-xl font-semibold">Unauthorized admin access</h1>
          <p className="mt-2 text-ink/70">{state.status === 'network' ? 'We could not reach the server. Check your connection and try again.' : 'Please sign in with an active administrator account.'}</p>
          <button type="button" className="btn btn-primary mt-5" onClick={() => signOut().finally(() => setState({ status: 'signed_out' }))}>Go to Admin Login</button>
        </div>
      </div>
    );
  }
  const profile = state.profile;
  return (
    <AdminCtx.Provider value={adminFlags(profile, state.hotel)}>
      {children}
    </AdminCtx.Provider>
  );
}

// UI-only flags (the database enforces the same rules in RLS / RPCs)
export function adminFlags(profile, hotel = null) {
  const r = profile.role;
  const h = hotel || { view: false, manage: false, export: false, super: false };
  return {
    hotel: h,                                                          // Hotel Room Booking (NID): super admin or explicit grant
    profile,
    role: r,
    isSuper: r === 'super_admin',
    canWrite: r === 'super_admin' || r === 'campaign_admin',            // campaign data
    canOperate: r === 'super_admin' || r === 'raffle_operator',         // raffle control
    canGifts: ['super_admin', 'raffle_operator', 'gift_coordinator'].includes(r),
  };
}
