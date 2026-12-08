import { useEffect, useState } from 'react';
import { ImagePlus, Save } from 'lucide-react';
import { Alert, StatusAlert } from '../../../components/Ui';
import { giftLabel, updateGift, uploadGiftImage } from '../../../services/raffleService';

export default function GiftsTab({ L, canOperate }) {
  const closed = ['completed', 'cancelled'].includes(L.session.status);
  return (
    <div className="space-y-3">
      <Alert tone="info" title="Gift details">Default names are “Gift No. N” and “Grand Prize”. Enter the real gift names, descriptions and photos supplied by the organisers. Gift count and order are locked once the session starts; a gift’s details are locked once it has been drawn.</Alert>
      <div className="grid gap-3 lg:grid-cols-2">
        {L.gifts.map((g) => <GiftRow key={g.id} g={g} sessionId={L.session.id} disabled={!canOperate || closed || g.status !== 'pending'} onSaved={L.reload} />)}
      </div>
    </div>
  );
}

function GiftRow({ g, sessionId, disabled, onSaved }) {
  const [v, setV] = useState(g);
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => setV(g), [g]);
  const save = async (patch = {}) => {
    setBusy(true); setMsg(null);
    try {
      const r = await updateGift(g.id, { gift_name: v.gift_name, gift_description: v.gift_description || '', gift_value: v.gift_value || '', gift_image_url: v.gift_image_url || '', special_reveal: v.special_reveal, ...patch });
      setMsg(r.status === 'ok' ? { tone: 'success', title: 'Saved' } : { code: r.status }); onSaved();
    } catch (e) { setMsg({ code: e.code }); } finally { setBusy(false); }
  };
  const upload = async (file) => {
    if (!file) return;
    if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > 10 * 1024 * 1024) { setMsg({ tone: 'error', title: 'Gift photo must be PNG/JPG/WEBP up to 10 MB' }); return; }
    setBusy(true);
    try { const url = await uploadGiftImage(sessionId, file); setV((x) => ({ ...x, gift_image_url: url })); await save({ gift_image_url: url }); }
    catch (e) { setMsg({ code: e.code }); setBusy(false); }
  };
  return (
    <fieldset disabled={disabled || busy} className="card p-4 space-y-2" data-testid={`gift-${g.gift_number}`}>
      <div className="flex items-center justify-between">
        <p className="font-display font-semibold text-ocean">{giftLabel(g)} <span className="text-xs text-ink/50">draw order {g.draw_order}</span></p>
        <span className={`chip ${g.status === 'completed' ? 'bg-emerald-100 text-emerald-800' : g.status === 'selected' ? 'bg-gold text-navy' : 'bg-sky text-ocean'}`}>{g.status}</span>
      </div>
      <div className="flex gap-3">
        <div className="h-20 w-20 shrink-0 overflow-hidden rounded-xl border border-ocean/10 bg-sky/50">{v.gift_image_url && <img src={v.gift_image_url} alt="" className="h-full w-full object-cover" />}</div>
        <div className="grid flex-1 gap-2 sm:grid-cols-2">
          <input className="input min-h-0 py-2" aria-label="Gift name" value={v.gift_name || ''} onChange={(e) => setV({ ...v, gift_name: e.target.value })} data-testid={`gift-name-${g.gift_number}`} />
          <input className="input min-h-0 py-2" aria-label="Gift value (optional)" placeholder="Value (optional)" value={v.gift_value || ''} onChange={(e) => setV({ ...v, gift_value: e.target.value })} />
          <input className="input min-h-0 py-2 sm:col-span-2" aria-label="Description (optional)" placeholder="Description (optional)" value={v.gift_description || ''} onChange={(e) => setV({ ...v, gift_description: e.target.value })} />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <select className="input min-h-0 py-2 w-auto" value={v.special_reveal} onChange={(e) => setV({ ...v, special_reveal: e.target.value })} aria-label="Reveal style">
          <option value="standard">Standard reveal</option><option value="top3">Top-3 enhanced reveal</option><option value="grand">Grand prize reveal</option>
        </select>
        <label className="btn btn-secondary min-h-[40px] py-2 cursor-pointer"><ImagePlus className="h-4 w-4" aria-hidden="true" /> Photo<input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => upload(e.target.files?.[0])} /></label>
        <button type="button" className="btn btn-primary min-h-[40px] py-2" onClick={() => save()} data-testid={`gift-save-${g.gift_number}`}><Save className="h-4 w-4" aria-hidden="true" /> Save</button>
      </div>
      {msg && (msg.code ? <StatusAlert code={msg.code} /> : <Alert tone={msg.tone} title={msg.title} />)}
    </fieldset>
  );
}
