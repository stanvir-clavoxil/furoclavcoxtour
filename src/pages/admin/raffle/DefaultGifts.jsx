import { useEffect, useState } from 'react';
import { Gift, Save } from 'lucide-react';
import { Alert, Spinner, StatusAlert } from '../../../components/Ui';
import { fetchSettings } from '../../../services/adminService';
import { supabase } from '../../../services/supabase';

// Default gift names (and images, when stored) for NEW raffle sessions (stored in campaign_settings.default_gifts).
// Existing sessions keep their own gift names.
export default function DefaultGifts({ canOperate }) {
  const [rows, setRows] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  useEffect(() => {
    fetchSettings().then((s) => setRows([...(s.default_gifts || [])].sort((a, b) => b.gift_number - a.gift_number))).catch(() => setRows([]));
  }, []);
  const save = async () => {
    setBusy(true); setMsg(null);
    try {
      const { data, error } = await supabase.rpc('raffle_set_default_gifts', { p_gifts: rows.map((r) => ({ gift_number: r.gift_number, gift_name: r.gift_name })) });
      if (error) throw Object.assign(new Error(error.message), { code: 'save_failed' });
      setMsg(data?.status === 'ok' ? { tone: 'success', title: 'Default gift names saved. They are used for new sessions only.' } : { code: data?.status || 'save_failed' });
    } catch (e) { setMsg({ code: e.code }); } finally { setBusy(false); }
  };
  if (!rows) return null;
  return (
    <div className="card mt-6 p-5" data-testid="default-gifts">
      <h2 className="flex items-center gap-2 font-display font-semibold"><Gift className="h-5 w-5 text-sea" aria-hidden="true" /> Default gift names for new sessions</h2>
      <p className="mt-1 text-sm text-ink/70">New production and rehearsal sessions start with these names (Gift No. 1 is the Grand Prize). Changing them does not change sessions that already exist.</p>
      {msg && (msg.code ? <StatusAlert code={msg.code} className="mt-3" /> : <Alert tone={msg.tone} title={msg.title} className="mt-3" testId="default-gifts-msg" />)}
      {rows.length === 0 ? <p className="mt-3 text-sm text-ink/60">No default gift names stored yet.</p> : (
        <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {rows.map((r, i) => (
            <label key={r.gift_number} className="flex items-center gap-2 text-sm">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-ocean/10 bg-sky/40" data-testid={`default-gift-image-${r.gift_number}`}>
                {r.gift_image_url
                  ? <img src={r.gift_image_url} alt={`Gift No. ${r.gift_number}: ${r.gift_name}`} className="h-full w-full object-contain" loading="lazy" />
                  : <Gift className="h-5 w-5 text-sea/50" aria-hidden="true" />}
              </span>
              <span className="w-24 shrink-0 font-semibold">{r.gift_number === 1 ? 'Grand Prize (1)' : `Gift No. ${r.gift_number}`}</span>
              <input className="input min-h-0 py-1.5" maxLength={120} value={r.gift_name} disabled={!canOperate} data-testid={`default-gift-${r.gift_number}`}
                     onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, gift_name: e.target.value } : x)))} />
            </label>
          ))}
        </div>
      )}
      {canOperate && rows.length > 0 && <button type="button" className="btn btn-primary mt-4" onClick={save} disabled={busy} data-testid="save-default-gifts">{busy ? <Spinner label="Saving…" /> : <><Save className="h-4 w-4" aria-hidden="true" /> Save default gift names</>}</button>}
    </div>
  );
}
