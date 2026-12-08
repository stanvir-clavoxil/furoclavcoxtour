import { useEffect, useState } from 'react';
import { CheckCircle2, Eye, FileUp, Save, Users } from 'lucide-react';
import { Alert, Spinner, StatusAlert } from '../../../components/Ui';
import { fetchRegionSummary } from '../../../services/adminService';
import { exportSheets } from '../../../services/excelService';
import { getParticipants, previewParticipants, setReady, updateSession } from '../../../services/raffleService';
import { useAdminData } from '../useAdminData';

const parseList = (txt) => txt.split(/[\n,;]+/).map((x) => x.trim().toUpperCase().replace(/\s+/g, '')).filter(Boolean)
  .map((x) => x.replace(/^(PSO|DSM)[-_ ]?/, (m, r) => `${r}:`)).filter((x) => /^(PSO|DSM):.+/.test(x));

export default function SetupTab({ L, canOperate }) {
  const s = L.session;
  const editable = canOperate && ['draft', 'ready'].includes(s.status);
  const [cfg, setCfg] = useState({ session_name: s.session_name, animation_duration: s.animation_duration, sound_enabled: s.sound_enabled, slideshow_seconds: s.slideshow_seconds, total_gifts: s.total_gifts });
  const rules0 = s.eligibility_rules || {};
  const [rules, setRules] = useState({ regions: rules0.regions || [], designations: rules0.designations || [], submitted_only: !!rules0.submitted_only });
  const [include, setInclude] = useState((rules0.include || []).join('\n'));
  const [exclude, setExclude] = useState((rules0.exclude || []).join('\n'));
  const [preview, setPreview] = useState(null);
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const regions = useAdminData(() => fetchRegionSummary(), []);
  useEffect(() => { setCfg({ session_name: s.session_name, animation_duration: s.animation_duration, sound_enabled: s.sound_enabled, slideshow_seconds: s.slideshow_seconds, total_gifts: s.total_gifts }); }, [s]);

  const ruleObj = () => ({ mode: 'filtered', ...rules, include: parseList(include), exclude: parseList(exclude) });
  const run = async (fn) => { setBusy(true); setMsg(null); try { await fn(); } catch (e) { setMsg({ code: e.code || 'unknown' }); } finally { setBusy(false); } };

  const saveCfg = () => run(async () => {
    const patch = { session_name: cfg.session_name, animation_duration: Number(cfg.animation_duration), sound_enabled: cfg.sound_enabled, slideshow_seconds: Number(cfg.slideshow_seconds) };
    if (editable && Number(cfg.total_gifts) !== s.total_gifts) patch.total_gifts = Number(cfg.total_gifts);
    const r = await updateSession(s.id, patch); setMsg(r.status === 'ok' ? { tone: 'success', title: 'Session settings saved' } : { code: r.status }); L.reload();
  });
  const doPreview = () => run(async () => setPreview(await previewParticipants(ruleObj())));
  const saveRules = () => run(async () => {
    const r = await updateSession(s.id, { eligibility_rules: ruleObj() });
    setMsg(r.status === 'ok' ? { tone: 'success', title: 'Participant rules saved' } : { code: r.status }); L.reload();
  });
  const markReady = () => run(async () => {
    if (!s.is_rehearsal) { const r0 = await updateSession(s.id, { eligibility_rules: ruleObj() }); if (r0.status !== 'ok') { setMsg({ code: r0.status }); return; } }
    const r = await setReady(s.id);
    setMsg(r.status === 'ok' ? { tone: 'success', title: `Session ready — ${r.eligible} eligible participants` } : { code: r.status }); L.reload();
  });
  const uploadList = async (file, setter) => {
    if (!file) return;
    const { parseCodeListFile } = await import('../../../services/excelService');
    try {
      const list = await parseCodeListFile(file);
      setter((t) => [t, ...list].filter(Boolean).join('\n'));
    } catch { setMsg({ code: 'invalid_excel' }); }
  };
  const downloadParticipants = () => run(async () => {
    const rows = await getParticipants(s.id);
    await exportSheets(`Furoclav_Raffle_Participants_${s.is_rehearsal ? 'Rehearsal' : 'Production'}.xlsx`, [{ name: 'Participants',
      header: ['DSM/PSO Code', 'Full Name', 'Designation', 'Region Name', 'Eligibility', 'Exclusion Reason'],
      rows: rows.map((p) => [p.employee_code_snapshot, p.full_name_snapshot, p.designation_snapshot, p.region_name_snapshot, p.eligibility_status, p.exclusion_reason || '']), widths: [16, 30, 14, 24, 12, 40], textCols: [1] }]);
  });
  const toggle = (k, v) => setRules((r) => ({ ...r, [k]: r[k].includes(v) ? r[k].filter((x) => x !== v) : [...r[k], v] }));

  return (
    <div className="space-y-5 max-w-5xl">
      {msg && (msg.code ? <StatusAlert code={msg.code} /> : <Alert tone={msg.tone} title={msg.title} testId="setup-msg" />)}
      <fieldset disabled={!canOperate || busy || ['completed', 'cancelled'].includes(s.status)} className="card p-5 grid gap-4 sm:grid-cols-2">
        <h2 className="sm:col-span-2 font-display font-semibold">Session settings</h2>
        <label className="block"><span className="label">Session name</span><input className="input" value={cfg.session_name} onChange={(e) => setCfg({ ...cfg, session_name: e.target.value })} /></label>
        <label className="block"><span className="label">Number of gifts {editable ? '' : '(locked)'}</span><input type="number" min={1} max={50} className="input" disabled={!editable} value={cfg.total_gifts} onChange={(e) => setCfg({ ...cfg, total_gifts: e.target.value })} /></label>
        <label className="block"><span className="label">Rolling animation (seconds, 5–8 recommended)</span><input type="number" min={3} max={20} className="input" value={cfg.animation_duration} onChange={(e) => setCfg({ ...cfg, animation_duration: e.target.value })} data-testid="anim-seconds" /></label>
        <label className="block"><span className="label">Gallery slideshow (seconds per winner)</span><input type="number" min={2} max={60} className="input" value={cfg.slideshow_seconds} onChange={(e) => setCfg({ ...cfg, slideshow_seconds: e.target.value })} /></label>
        <label className="flex items-center gap-3"><input type="checkbox" className="h-5 w-5 accent-[#007EA7]" checked={cfg.sound_enabled} onChange={(e) => setCfg({ ...cfg, sound_enabled: e.target.checked })} /> Sound effects on the presentation screen</label>
        <div className="sm:col-span-2"><button type="button" className="btn btn-primary" onClick={saveCfg} data-testid="save-session"><Save className="h-4 w-4" aria-hidden="true" /> Save settings</button></div>
      </fieldset>

      {s.is_rehearsal ? (
        <div className="card p-5 space-y-3">
          <h2 className="font-display font-semibold">Participants (rehearsal)</h2>
          <p className="text-sm text-ink/70">{s.eligibility_rules?.fictional_count || 40} fictional participants (“Rehearsal Participant NN”, codes R001…) are generated when the session starts. No employee data is used.</p>
          {['draft', 'ready'].includes(s.status) && canOperate && <button type="button" className="btn btn-primary" onClick={markReady} disabled={busy} data-testid="mark-ready"><CheckCircle2 className="h-4 w-4" aria-hidden="true" /> Mark session ready</button>}
        </div>
      ) : (
        <fieldset disabled={!editable || busy} className="card p-5 space-y-4">
          <h2 className="font-display font-semibold flex items-center gap-2"><Users className="h-5 w-5 text-sea" aria-hidden="true" /> Participants {editable ? '' : '(snapshot taken — locked)'}</h2>
          <p className="text-sm text-ink/70">Default: all active employees. Narrow by region / designation / T-shirt submission, or limit to an attendance / manual list. Photos never affect eligibility.</p>
          <div>
            <p className="label">Designations</p>
            <div className="flex gap-3">{['PSO', 'DSM'].map((d) => <label key={d} className="flex items-center gap-2"><input type="checkbox" className="h-5 w-5 accent-[#007EA7]" checked={rules.designations.includes(d)} onChange={() => toggle('designations', d)} /> {d}</label>)}<span className="text-xs text-ink/50 self-center">(none ticked = both)</span></div>
          </div>
          <div>
            <p className="label">Regions <span className="text-xs font-normal text-ink/50">(none ticked = all)</span></p>
            <div className="grid max-h-56 grid-cols-2 gap-1 overflow-auto rounded-xl border border-ink/10 p-2 sm:grid-cols-3">
              {(regions.data || []).map((r) => <label key={r.region_name} className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-[#007EA7]" checked={rules.regions.includes(r.region_name)} onChange={() => toggle('regions', r.region_name)} /> {r.region_name} <span className="text-ink/40">({r.total_employees})</span></label>)}
            </div>
          </div>
          <label className="flex items-center gap-3"><input type="checkbox" className="h-5 w-5 accent-[#007EA7]" checked={rules.submitted_only} onChange={(e) => setRules({ ...rules, submitted_only: e.target.checked })} /> Only employees who registered a T-shirt size</label>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <p className="label">Attendance / manual list (optional)</p>
              <textarea className="input min-h-[110px] font-mono text-sm" placeholder={'One per line, e.g.\nPSO:47\nDSM:13'} value={include} onChange={(e) => setInclude(e.target.value)} data-testid="include-list" />
              <label className="btn btn-ghost mt-1 cursor-pointer"><FileUp className="h-4 w-4" aria-hidden="true" /> Add from Excel (Designation + DSM/PSO Code)<input type="file" accept=".xlsx,.csv" className="sr-only" onChange={(e) => uploadList(e.target.files?.[0], setInclude)} /></label>
            </div>
            <div>
              <p className="label">Manual exclusions (optional)</p>
              <textarea className="input min-h-[110px] font-mono text-sm" placeholder="DSM:13" value={exclude} onChange={(e) => setExclude(e.target.value)} />
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-secondary" onClick={doPreview} data-testid="preview-participants"><Eye className="h-4 w-4" aria-hidden="true" /> Preview participants</button>
            <button type="button" className="btn btn-secondary" onClick={saveRules}><Save className="h-4 w-4" aria-hidden="true" /> Save rules</button>
            <button type="button" className="btn btn-primary" onClick={markReady} data-testid="mark-ready"><CheckCircle2 className="h-4 w-4" aria-hidden="true" /> Save & mark session ready</button>
          </div>
          {busy && <Spinner />}
          {preview && (
            <div className="rounded-xl bg-sky/50 p-4 text-sm" data-testid="preview-result">
              <p className="font-semibold">Eligible: <span className="text-ocean text-lg">{preview.eligible}</span> of {preview.total_employees} active employees (excluded {preview.excluded}) · with photo {preview.with_photo}, without photo {preview.without_photo}</p>
              <p className="mt-1">By designation: {preview.by_designation.map((d) => `${d.designation} ${d.count}`).join(' · ') || '—'}</p>
              <p className="mt-1">By region: {preview.by_region.map((d) => `${d.region} ${d.count}`).join(' · ') || '—'}</p>
              {preview.unmatched_list_entries.length > 0 && <p className="mt-1 text-red-700">Not found in the employee master: {preview.unmatched_list_entries.join(', ')}</p>}
            </div>
          )}
        </fieldset>
      )}
      {!['draft', 'ready'].includes(s.status) && <button type="button" className="btn btn-secondary" onClick={downloadParticipants}><FileUp className="h-4 w-4" aria-hidden="true" /> Download participant snapshot</button>}
    </div>
  );
}
