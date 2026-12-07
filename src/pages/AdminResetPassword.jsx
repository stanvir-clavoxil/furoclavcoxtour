import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import BackendNotice from '../components/BackendNotice';
import { Alert, Spinner } from '../components/Ui';
import { isBackendConfigured } from '../config';
import { updatePassword } from '../services/adminService';

export default function AdminResetPassword() {
  const nav = useNavigate();
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  if (!isBackendConfigured) return <div className="mx-auto max-w-md px-4 py-12"><BackendNotice area="Password reset" /></div>;
  const submit = async (e) => {
    e.preventDefault();
    if (pw.length < 10) { setMsg({ tone: 'error', title: 'Use at least 10 characters' }); return; }
    if (pw !== pw2) { setMsg({ tone: 'error', title: 'The two passwords do not match' }); return; }
    setBusy(true);
    try { await updatePassword(pw); setMsg({ tone: 'success', title: 'Password updated' }); setTimeout(() => nav('/admin'), 1200); }
    catch { setMsg({ tone: 'error', title: 'The reset link has expired. Please request a new one.' }); }
    finally { setBusy(false); }
  };
  return (
    <div className="wave-bg min-h-[calc(100vh-4rem)] px-4 py-12">
      <form onSubmit={submit} className="card mx-auto max-w-md p-6 sm:p-8 space-y-4">
        <h1 className="font-display text-2xl font-bold">Set a new password</h1>
        <div><label htmlFor="np1" className="label">New password</label><input id="np1" type="password" autoComplete="new-password" className="input" value={pw} onChange={(e) => setPw(e.target.value)} /></div>
        <div><label htmlFor="np2" className="label">Repeat new password</label><input id="np2" type="password" autoComplete="new-password" className="input" value={pw2} onChange={(e) => setPw2(e.target.value)} /></div>
        {msg && <Alert tone={msg.tone} title={msg.title} />}
        <button type="submit" className="btn btn-primary w-full" disabled={busy}>{busy ? <Spinner label="Saving…" className="text-white" /> : 'Save password'}</button>
      </form>
    </div>
  );
}
