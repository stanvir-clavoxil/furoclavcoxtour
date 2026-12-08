import { useState } from 'react';
import { Frame, RotateCcw, Upload } from 'lucide-react';
import { AdminTitle } from '../../components/AdminLayout';
import AssetImage from '../../components/AssetImage';
import { useAdmin } from '../../components/ProtectedRoute';
import { Alert, Spinner, StatusAlert } from '../../components/Ui';
import { DEFAULT_ASSETS } from '../../config';
import { fetchSettings, updateSettings, uploadAsset } from '../../services/adminService';
import { analyzeAlpha } from '../../services/imageService';
import { clearSettingsCache } from '../../services/settingsService';
import { useAdminData } from './useAdminData';

const ITEMS = [
  { key: 'profile_frame_url', name: 'profile-frame', label: 'Profile picture frame', def: DEFAULT_ASSETS.profileFrame, needsAlpha: true, aspect: 'aspect-square' },
  { key: 'timeline_frame_url', name: 'timeline-frame', label: 'Timeline photo frame', def: DEFAULT_ASSETS.timelineFrame, needsAlpha: true, aspect: 'aspect-[3/1]' },
  { key: 'tshirt_image_url', name: 'tshirt-design', label: 'T-shirt mockup', def: DEFAULT_ASSETS.tshirt, needsAlpha: false, aspect: 'aspect-[4/3]' },
  { key: 'logo_url', name: 'furoclav-logo', label: 'Furoclav logo', def: DEFAULT_ASSETS.logo, needsAlpha: false, aspect: 'aspect-[43/10]' },
];

function readImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => resolve({ img, url });
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('decode')); };
    img.src = url;
  });
}

export default function FrameManagement() {
  const { canWrite } = useAdmin();
  const { data, error, loading, reload } = useAdminData(() => fetchSettings(), []);
  const [busy, setBusy] = useState(null);
  const [msg, setMsg] = useState({});

  if (loading && !data) return <Spinner />;
  if (error) return <StatusAlert code={error} />;

  const replace = async (item, file) => {
    if (!file) return;
    setMsg((m) => ({ ...m, [item.key]: null }));
    if (!/^image\/(webp|png)$/.test(file.type) && item.needsAlpha) { setMsg((m) => ({ ...m, [item.key]: { tone: 'error', title: 'Frames must be WEBP or PNG with transparency' } })); return; }
    if (file.size > 10 * 1024 * 1024) { setMsg((m) => ({ ...m, [item.key]: { tone: 'error', title: 'File is larger than 10 MB' } })); return; }
    setBusy(item.key);
    try {
      const { img, url } = await readImage(file);
      if (item.needsAlpha) {
        const a = analyzeAlpha(img);
        URL.revokeObjectURL(url);
        if (!a.hasAlpha || !a.hole || a.hole.areaRatio < 0.01) {
          setMsg((m) => ({ ...m, [item.key]: { tone: 'error', title: 'Rejected: this image has no transparent area', text: 'Black or checkerboard areas are not transparency. Please export the frame as PNG/WEBP with a real alpha channel.' } }));
          return;
        }
        if (item.key === 'timeline_frame_url' && a.hole.x + a.hole.w / 2 < a.width / 2) {
          setMsg((m) => ({ ...m, [item.key]: { tone: 'error', title: 'Rejected: the transparent photo area must be on the right side of the timeline frame' } }));
          return;
        }
      } else URL.revokeObjectURL(url);
      const publicUrl = await uploadAsset(file, item.name);
      await updateSettings(data.id, { [item.key]: publicUrl });
      clearSettingsCache();
      setMsg((m) => ({ ...m, [item.key]: { tone: 'success', title: 'Replaced and published' } }));
      reload();
    } catch (e) {
      setMsg((m) => ({ ...m, [item.key]: { code: e.code || 'database' } }));
    } finally { setBusy(null); }
  };
  const restore = async (item) => {
    setBusy(item.key);
    try { await updateSettings(data.id, { [item.key]: null }); clearSettingsCache(); setMsg((m) => ({ ...m, [item.key]: { tone: 'success', title: 'Approved default restored' } })); reload(); }
    catch (e) { setMsg((m) => ({ ...m, [item.key]: { code: e.code || 'database' } })); } finally { setBusy(null); }
  };

  return (
    <div>
      <AdminTitle title="Campaign Assets" Icon={Frame}>The approved campaign assets (frames, T-shirt mockup, official logo) are the defaults. Replacement frames are checked for real transparency before they are accepted.</AdminTitle>
      <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-4">
        {ITEMS.map((item) => {
          const current = data[item.key] || item.def;
          const m = msg[item.key];
          return (
            <div key={item.key} className="card p-5 space-y-3">
              <h2 className="font-display font-semibold">{item.label}</h2>
              <AssetImage src={current} alt={item.label} placeholder="Approved file not published yet" aspect={item.aspect} />
              <p className="text-xs text-ink/60">{data[item.key] ? 'Custom replacement in use' : 'Using the approved default from the website'}</p>
              <label className={`btn btn-secondary w-full ${canWrite ? 'cursor-pointer' : 'opacity-50 pointer-events-none'}`}>
                {busy === item.key ? <Spinner label="Checking…" /> : <><Upload className="h-4 w-4" aria-hidden="true" /> Replace</>}
                <input type="file" accept={item.needsAlpha ? 'image/webp,image/png' : 'image/webp,image/png,image/jpeg'} className="sr-only" disabled={!canWrite || !!busy} onChange={(e) => replace(item, e.target.files?.[0])} />
              </label>
              {data[item.key] && canWrite && <button type="button" className="btn btn-ghost w-full" onClick={() => restore(item)} disabled={!!busy}><RotateCcw className="h-4 w-4" aria-hidden="true" /> Restore approved default</button>}
              {m && (m.code ? <StatusAlert code={m.code} /> : <Alert tone={m.tone} title={m.title}>{m.text}</Alert>)}
            </div>
          );
        })}
      </div>
    </div>
  );
}
