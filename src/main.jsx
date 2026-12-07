import React from 'react';
import ReactDOM from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import App from './App';
import { supabase } from './services/supabase';
import './index.css';

// Supabase e-mail links (password recovery / admin invitation) return with
// "#access_token=...&type=recovery". That fragment is not a route, so let the
// auth client consume it first, then continue on the right admin page.
async function consumeAuthRedirect() {
  const h = window.location.hash;
  if (!supabase || !/access_token=|error_description=/.test(h)) return;
  const params = new URLSearchParams(h.replace(/^#\/?/, ''));
  const type = params.get('type');
  try { await supabase.auth.getSession(); } catch { /* ignore */ }
  const target = type === 'recovery' || type === 'invite' ? '#/admin/reset-password' : '#/admin';
  window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}${target}`);
}

consumeAuthRedirect().finally(() => {
  ReactDOM.createRoot(document.getElementById('root')).render(
    <React.StrictMode>
      <HashRouter>
        <App />
      </HashRouter>
    </React.StrictMode>,
  );
});
