import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { KeyRound, LogIn, Mail, ShieldCheck } from 'lucide-react';
import BackendNotice from '../components/BackendNotice';
import Logo from '../components/Logo';
import { Alert, Spinner, StatusAlert } from '../components/Ui';
import { isBackendConfigured } from '../config';
import { getMyAdminProfile, sendPasswordReset, signIn, signOut } from '../services/adminService';

export default function AdminLogin() {
  const nav = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [mode, setMode] = useState('login');
  const [resetSent, setResetSent] = useState(false);

  useEffect(() => {
    if (!isBackendConfigured) return;
    getMyAdminProfile().then((p) => p && nav('/admin', { replace: true })).catch(() => {});
  }, [nav]);

  const onLogin = async (e) => {
    e.preventDefault();
    setErr(null);
    if (!email || !password) { setErr('missing'); return; }
    setBusy(true);
    try {
      await signIn(email, password);
      const p = await getMyAdminProfile();
      if (!p) { await signOut(); setErr('unauthorized'); return; }
      nav('/admin', { replace: true });
    } catch (e2) {
      setErr(e2.code || 'unknown');
    } finally {
      setBusy(false);
    }
  };
  const onReset = async (e) => {
    e.preventDefault();
    setErr(null);
    if (!email) { setErr('missing_email'); return; }
    setBusy(true);
    try { await sendPasswordReset(email); setResetSent(true); } catch (e2) { setErr(e2.code || 'unknown'); } finally { setBusy(false); }
  };

  return (
    <div className="wave-bg min-h-[calc(100vh-4rem)] px-4 py-12">
      <div className="mx-auto max-w-md">
        <div className="text-center mb-6">
          <Logo className="h-12 mx-auto" />
          <h1 className="mt-2 font-display text-2xl font-bold">Admin Login</h1>
          <p className="text-sm text-ink/70">Furoclav Celebration 2026 — authorised administrators only</p>
        </div>
        {!isBackendConfigured ? <BackendNotice area="Admin sign-in" /> : (
          <div className="card p-6 sm:p-8">
            {mode === 'login' ? (
              <form onSubmit={onLogin} className="space-y-4" noValidate>
                <div>
                  <label htmlFor="admin-email" className="label">Email</label>
                  <div className="relative"><Mail className="pointer-events-none absolute left-3 top-3.5 h-5 w-5 text-ink/40" aria-hidden="true" />
                    <input id="admin-email" type="email" autoComplete="username" className="input pl-11" value={email} onChange={(e) => setEmail(e.target.value)} data-testid="admin-email" /></div>
                </div>
                <div>
                  <label htmlFor="admin-password" className="label">Password</label>
                  <div className="relative"><KeyRound className="pointer-events-none absolute left-3 top-3.5 h-5 w-5 text-ink/40" aria-hidden="true" />
                    <input id="admin-password" type="password" autoComplete="current-password" className="input pl-11" value={password} onChange={(e) => setPassword(e.target.value)} data-testid="admin-password" /></div>
                </div>
                {err === 'invalid_login' && <Alert tone="error" title="Incorrect email or password" testId="login-error" />}
                {err === 'missing' && <Alert tone="error" title="Please enter your email and password" />}
                {err && !['invalid_login', 'missing'].includes(err) && <StatusAlert code={err} />}
                <button type="submit" className="btn btn-primary w-full" disabled={busy} data-testid="admin-login-btn">
                  {busy ? <Spinner label="Signing in…" className="text-white" /> : <><LogIn className="h-5 w-5" aria-hidden="true" /> Login</>}
                </button>
                <button type="button" className="btn btn-ghost w-full" onClick={() => { setMode('reset'); setErr(null); }}>Forgot password?</button>
              </form>
            ) : (
              <form onSubmit={onReset} className="space-y-4" noValidate>
                <p className="text-sm text-ink/75">Enter your admin email. We will send you a secure link to set a new password.</p>
                <div>
                  <label htmlFor="reset-email" className="label">Email</label>
                  <input id="reset-email" type="email" autoComplete="email" className="input" value={email} onChange={(e) => setEmail(e.target.value)} />
                </div>
                {resetSent && <Alert tone="success" title="Check your inbox">If this email belongs to an administrator, a reset link has been sent.</Alert>}
                {err === 'missing_email' && <Alert tone="error" title="Please enter your email" />}
                {err && err !== 'missing_email' && <StatusAlert code={err} />}
                <button type="submit" className="btn btn-primary w-full" disabled={busy}>{busy ? <Spinner label="Sending…" className="text-white" /> : 'Send reset link'}</button>
                <button type="button" className="btn btn-ghost w-full" onClick={() => { setMode('login'); setResetSent(false); }}>Back to login</button>
              </form>
            )}
            <p className="mt-6 flex items-center justify-center gap-2 text-xs text-ink/60"><ShieldCheck className="h-4 w-4" aria-hidden="true" /> Secured by Supabase Auth. Passwords are never stored on this website.</p>
          </div>
        )}
      </div>
    </div>
  );
}
