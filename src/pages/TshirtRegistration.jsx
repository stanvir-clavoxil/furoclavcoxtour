import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, BadgeCheck, Camera, CheckCircle2, Expand, Home as HomeIcon, ImagePlus, KeyRound, PencilLine, Ruler, Search, ShieldCheck, UserCheck, UserX } from 'lucide-react';
import AssetImage from '../components/AssetImage';
import BackendNotice from '../components/BackendNotice';
import DefaultAvatar from '../components/DefaultAvatar';
import PhotoCropper from '../components/PhotoCropper';
import SizeSelector from '../components/SizeSelector';
import { Alert, Modal, PageHeader, Spinner, StatusAlert } from '../components/Ui';
import { ROLES, isBackendConfigured } from '../config';
import { isValidCode, lookupEmployee, normalizeCode } from '../services/employeeService';
import { loadPhoto, validatePhotoFile } from '../services/imageService';
import { getMyPhoto, renderSquarePhoto, uploadMyPhoto } from '../services/photoService';
import { submitSize } from '../services/submissionService';
import { messageFor } from '../utils/messages';
import { useSettings } from '../utils/useSettings';
import { formatBST } from '../utils/time';

const STEPS = [
  { id: 'find', label: 'Code' }, { id: 'verify', label: 'PIN' }, { id: 'details', label: 'Details' },
  { id: 'photo', label: 'Photo' }, { id: 'size', label: 'Size' }, { id: 'done', label: 'Done' },
];

export default function TshirtRegistration() {
  const s = useSettings();
  const [zoom, setZoom] = useState(false);
  const [step, setStep] = useState('find');
  const [role, setRole] = useState(null);     // 'PSO' | 'DSM' — codes are unique per role
  const [code, setCode] = useState('');
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState(null);
  const [emp, setEmp] = useState(null);         // lookup result
  const [size, setSize] = useState(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [result, setResult] = useState(null);    // successful submit response
  const [updating, setUpdating] = useState(false);
  const [photoOnly, setPhotoOnly] = useState(false);
  // photo
  const [existingPhoto, setExistingPhoto] = useState(null);   // signed URL (short-lived)
  const [srcImg, setSrcImg] = useState(null);
  const [crop, setCrop] = useState({ zoom: 1, x: 0, y: 0, rotation: 0 });
  const [photoBlob, setPhotoBlob] = useState(null);
  const [photoUrl, setPhotoUrl] = useState(null);
  const [photoStatus, setPhotoStatus] = useState(null);       // result of the upload
  const fileRef = useRef(null);
  const camRef = useRef(null);

  const pinMode = s.verification_mode === 'pin';
  const regBlocked = s.source === 'database' && s.registration_status && s.registration_status !== 'open' ? s.registration_status : null;
  const photoEnabled = !!(emp?.photo_upload_enabled);
  const stepIndex = STEPS.findIndex((x) => x.id === step);
  const visibleSteps = STEPS.filter((x) => (pinMode || x.id !== 'verify') && (photoEnabled || x.id !== 'photo' || !emp));

  useEffect(() => () => { if (photoUrl) URL.revokeObjectURL(photoUrl); }, [photoUrl]);

  const clearPhoto = () => { setSrcImg(null); setPhotoBlob(null); setPhotoUrl(null); setCrop({ zoom: 1, x: 0, y: 0, rotation: 0 }); };
  const restart = () => {
    setStep('find'); setEmp(null); setSize(null); setStatus(null); setResult(null); setUpdating(false); setPin(''); setRole(null);
    setPhotoOnly(false); setExistingPhoto(null); setPhotoStatus(null); clearPhoto();
  };

  const doLookup = async (pinValue) => {
    setBusy(true);
    const r = await lookupEmployee(role, normalizeCode(code), pinValue);
    setBusy(false);
    if (r.status !== 'ok') { setStatus(r.status); return; }
    setEmp(r);
    setStep('details');
  };

  // Step 1: DSM/PSO code → Find My Information
  const onFind = async (e) => {
    e.preventDefault();
    setStatus(null);
    if (!role) { setStatus('role_required'); return; }
    const c = normalizeCode(code);
    if (!c || !isValidCode(c)) { setStatus('invalid_code'); return; }
    if (pinMode) { setStep('verify'); return; }
    await doLookup(null);
  };

  // Step 2: PIN verification
  const onVerify = async (e) => {
    e.preventDefault();
    setStatus(null);
    if (!pin.trim()) { setStatus('pin_required'); return; }
    await doLookup(pin.trim());
  };

  const enterPhoto = async (only = false) => {
    setPhotoOnly(only); setStatus(null); setStep('photo');
    if (emp?.has_photo && pinMode && !existingPhoto) {
      const r = await getMyPhoto({ role, code: emp.employee.employee_code, pin: pin.trim() });
      if (r.status === 'ok' && r.url) setExistingPhoto(r.url);
    }
  };
  const afterDetails = () => (photoEnabled ? enterPhoto(false) : setStep('size'));

  const onPickFile = async (file) => {
    setStatus(null);
    const err = validatePhotoFile(file);
    if (err) { setStatus(err); return; }
    try {
      const p = await loadPhoto(file);
      setSrcImg(p.img); setCrop({ zoom: 1, x: 0, y: 0, rotation: 0 }); setPhotoBlob(null);
    } catch (e2) { setStatus(e2.code || 'image_decode'); }
  };

  const usePhoto = async () => {
    if (!srcImg) { setStatus('image_required'); return; }
    const blob = await renderSquarePhoto(srcImg, crop);
    setPhotoBlob(blob);
    if (photoUrl) URL.revokeObjectURL(photoUrl);
    setPhotoUrl(URL.createObjectURL(blob));
    setSrcImg(null);
    if (photoOnly) setConfirmOpen(true); else setStep('size');
  };
  const skipPhoto = () => { clearPhoto(); if (photoOnly) setStep('details'); else setStep('size'); };

  const uploadPhoto = async () => {
    if (!photoBlob) return null;
    setPhotoStatus('uploading');
    const r = await uploadMyPhoto({ role, code: emp.employee.employee_code, pin: pin.trim(), blob: photoBlob, filename: 'photo.jpg' });
    setPhotoStatus(r.status);
    return r.status;
  };

  const onSubmit = async () => {
    setBusy(true);
    setStatus(null);
    if (photoOnly) {
      const ps = await uploadPhoto();
      setBusy(false); setConfirmOpen(false);
      if (ps === 'ok') { setResult({ status: 'photo', employee: emp.employee, size: emp.submitted_size }); setStep('done'); }
      else setStatus(ps);
      return;
    }
    const r = await submitSize({ role, code: emp.employee.employee_code, pin: pinMode ? pin.trim() : null, size });
    if (r.status === 'ok' || r.status === 'updated') {
      if (photoBlob) await uploadPhoto();
      setBusy(false); setConfirmOpen(false);
      setResult(r);
      setStep('done');
    } else {
      setBusy(false); setConfirmOpen(false);
      setStatus(r.status);
      if (r.status === 'duplicate') setEmp((x) => ({ ...x, already_submitted: true, submitted_size: r.submitted_size ?? x.submitted_size }));
    }
  };

  return (
    <>
      <PageHeader eyebrow="Module 03" title="T-shirt Size & Photo Registration">
        Confirm your preferred size for the Furoclav Beach Wave Polo and, optionally, add your photograph. One registration per employee.
      </PageHeader>

      <div className="mx-auto max-w-6xl px-4 sm:px-6 py-8 grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        {/* Mockup */}
        <section aria-label="T-shirt design" className="card p-4 sm:p-5 h-fit lg:sticky lg:top-24">
          <div className="relative">
            <AssetImage src={s.assets.tshirt} alt="Approved Furoclav Beach Wave Polo mockup (front and back)"
                        placeholder="Design image coming soon" aspect="aspect-[3/2]" testId="tshirt-image" />
            <button type="button" onClick={() => setZoom(true)} className="btn btn-secondary absolute bottom-3 right-3 min-h-[40px] py-2 bg-white/95">
              <Expand className="h-4 w-4" aria-hidden="true" /> Enlarge
            </button>
          </div>
          <p className="mt-3 text-sm text-ink/70">Tap <b>Enlarge</b> to see the front and back design in detail.</p>
          <div className="mt-4 rounded-xl bg-sand/60 p-4">
            <p className="flex items-center gap-2 font-semibold text-ink"><Ruler className="h-4 w-4 text-ocean" aria-hidden="true" /> Size chart</p>
            {s.size_chart_url ? (
              <a href={s.size_chart_url} target="_blank" rel="noopener noreferrer" className="mt-1 inline-block text-sea underline underline-offset-4">
                View the manufacturer’s size chart
              </a>
            ) : (
              <p className="mt-1 text-sm text-ink/80" data-testid="size-chart-default">Please confirm your preferred size based on your usual polo T-shirt fitting.</p>
            )}
          </div>
        </section>

        {/* Flow */}
        <section aria-label="Registration" className="space-y-5">
          {!isBackendConfigured ? (
            <BackendNotice area="T-shirt size registration" />
          ) : (
            <>
              <ol className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${visibleSteps.length}, minmax(0, 1fr))` }} aria-label="Progress">
                {visibleSteps.map((x, i) => {
                  const idx = STEPS.findIndex((y) => y.id === x.id);
                  return (
                    <li key={x.id} aria-current={x.id === step ? 'step' : undefined}
                        className={`rounded-lg px-1 py-2 text-center text-[11px] sm:text-xs font-semibold ${idx < stepIndex ? 'bg-sea text-white' : x.id === step ? 'bg-ocean text-white' : 'bg-sky text-ocean/70'}`}>
                      {i + 1}. {x.label}
                    </li>
                  );
                })}
              </ol>

              {regBlocked && <StatusAlert code={regBlocked} />}

              {step === 'find' && (
                <form onSubmit={onFind} className="card p-5 sm:p-6 space-y-4" noValidate>
                  <fieldset>
                    <legend className="label">1. I am a…</legend>
                    <div className="grid grid-cols-2 gap-3" role="radiogroup" aria-label="Your role" data-testid="role-group">
                      {ROLES.map((r) => (
                        <button key={r.id} type="button" role="radio" aria-checked={role === r.id} data-testid={`role-${r.id}`}
                                onClick={() => { setRole(r.id); if (status === 'role_required' || status === 'invalid_role') setStatus(null); }}
                                className={`min-h-[64px] rounded-2xl border-2 px-2 py-3 text-center font-display text-2xl font-bold transition focus:outline-none focus-visible:ring-4 focus-visible:ring-turq/40
                                  ${role === r.id ? 'border-ocean bg-ocean text-white shadow-md' : 'border-ocean/20 bg-white text-ocean hover:border-sea hover:bg-sky'}`}>
                          {r.label}
                          <span className={`block text-[10px] font-semibold leading-tight tracking-normal ${role === r.id ? 'text-white/85' : 'text-ink/55'}`}>{r.hint}</span>
                        </button>
                      ))}
                    </div>
                  </fieldset>
                  <div>
                    <label htmlFor="emp-code" className="label">2. DSM/PSO Code</label>
                    <input id="emp-code" className="input font-mono text-lg tracking-wide" value={code} onChange={(e) => setCode(e.target.value)}
                           autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false} inputMode="text" maxLength={40}
                           placeholder="e.g. G20 or 47" data-testid="code-input" aria-describedby="code-help" />
                    <p id="code-help" className="mt-1 text-xs text-ink/60">Type exactly as issued, including any leading zeros and capital/small letters.</p>
                  </div>
                  {status && <StatusAlert code={status} />}
                  <button type="submit" className="btn btn-primary w-full" disabled={busy || !!regBlocked} data-testid="find-btn">
                    {busy ? <Spinner label="Checking…" className="text-white" /> : <><Search className="h-5 w-5" aria-hidden="true" /> Find My Information</>}
                  </button>
                </form>
              )}

              {step === 'verify' && (
                <form onSubmit={onVerify} className="card p-5 sm:p-6 space-y-4" noValidate data-testid="verify-step">
                  <p className="text-sm text-ink/70">Verifying <b>{role}</b> code <b className="font-mono">{normalizeCode(code)}</b></p>
                  <div>
                    <label htmlFor="emp-pin" className="label flex items-center gap-1.5"><KeyRound className="h-4 w-4 text-sea" aria-hidden="true" /> Verification PIN</label>
                    <input id="emp-pin" className="input font-mono text-lg tracking-widest" value={pin} autoFocus
                           onChange={(e) => setPin(e.target.value.replace(/[^A-Za-z0-9._/-]/g, '').slice(0, 32))}
                           type="password" inputMode="text" autoCapitalize="off" autoCorrect="off" spellCheck={false} autoComplete="one-time-code" placeholder="••••••" data-testid="pin-input" aria-describedby="pin-help" />
                    <p id="pin-help" className="mt-1 text-xs text-ink/60">Your verification PIN is the same as your DSM/PSO code unless your admin gave you a different one. It keeps your information private.</p>
                  </div>
                  {status && <StatusAlert code={status} />}
                  <div className="grid sm:grid-cols-2 gap-2">
                    <button type="button" className="btn btn-secondary" onClick={() => { setStatus(null); setPin(''); setStep('find'); }} data-testid="verify-back"><ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back</button>
                    <button type="submit" className="btn btn-primary" disabled={busy || !!regBlocked} data-testid="verify-btn">
                      {busy ? <Spinner label="Verifying…" className="text-white" /> : <><ShieldCheck className="h-5 w-5" aria-hidden="true" /> Verify PIN</>}
                    </button>
                  </div>
                </form>
              )}

              {step === 'details' && emp && (
                <div className="card p-5 sm:p-6 space-y-4" data-testid="employee-card">
                  <h2 className="font-display text-lg font-semibold">Is this you?</h2>
                  <EmployeeDetails e={emp.employee} />
                  {emp.already_submitted && !updating ? (
                    <>
                      <Alert tone="warning" title="Your T-shirt size has already been registered." testId="already-registered">
                        {emp.submitted_size ? <>Registered size: <b>{emp.submitted_size}</b>{emp.submitted_at ? ` (on ${formatBST(emp.submitted_at)})` : ''}. </> : null}
                        {emp.can_update ? 'You may change it if needed.' : 'If it needs correcting, please contact your admin.'}
                      </Alert>
                      {photoEnabled && (
                        <p className="text-sm text-ink/75" data-testid="photo-on-file">Photograph: <b>{emp.has_photo ? 'on file' : 'not added yet'}</b></p>
                      )}
                      <div className="grid sm:grid-cols-2 gap-2">
                        <button type="button" className="btn btn-secondary" onClick={restart}><ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back</button>
                        {emp.can_update && <button type="button" className="btn btn-primary" onClick={() => { setUpdating(true); afterDetails(); }}>Change my size</button>}
                        {emp.can_update_photo && (
                          <button type="button" className="btn btn-gold" onClick={() => enterPhoto(true)} data-testid="update-photo-only">
                            <Camera className="h-4 w-4" aria-hidden="true" /> {emp.has_photo ? 'Update my photo' : 'Add my photo'}
                          </button>
                        )}
                      </div>
                    </>
                  ) : (
                    <div className="grid sm:grid-cols-2 gap-2">
                      <button type="button" className="btn btn-secondary" onClick={restart} data-testid="not-me"><UserX className="h-4 w-4" aria-hidden="true" /> No, this is not me</button>
                      <button type="button" className="btn btn-primary" onClick={afterDetails} data-testid="yes-me"><UserCheck className="h-4 w-4" aria-hidden="true" /> Yes, this is me</button>
                    </div>
                  )}
                  {status && <StatusAlert code={status} />}
                </div>
              )}

              {step === 'photo' && emp && (
                <div className="card p-5 sm:p-6 space-y-4" data-testid="photo-step">
                  <div>
                    <h2 className="font-display text-lg font-semibold">Your photograph <span className="text-sm font-normal text-ink/60">(optional)</span></h2>
                    <p className="text-sm text-ink/70">A clear, front-facing photo. It is stored privately and used only for the celebration (e.g. the Grand Raffle Draw screen).</p>
                  </div>
                  {srcImg ? (
                    <PhotoCropper img={srcImg} state={crop} onChange={setCrop} />
                  ) : (
                    <div className="flex items-center gap-4">
                      <div className="h-28 w-28 shrink-0 overflow-hidden rounded-2xl border border-ocean/15">
                        {photoUrl ? <img src={photoUrl} alt="Your new photo" className="h-full w-full object-cover" data-testid="photo-new-preview" />
                          : existingPhoto ? <img src={existingPhoto} alt="Your current photo" className="h-full w-full object-cover" data-testid="photo-existing" />
                          : <DefaultAvatar className="h-full w-full" />}
                      </div>
                      <p className="text-sm text-ink/70">{photoUrl ? 'New photo ready.' : emp.has_photo ? 'Your current photo is on file.' : 'No photo yet.'}
                        {emp.has_photo && !emp.can_update_photo ? ' Changes are closed — contact your admin to replace it.' : ''}</p>
                    </div>
                  )}
                  {(emp.can_update_photo) && !srcImg && (
                    <div className="grid grid-cols-2 gap-2">
                      <button type="button" className="btn btn-secondary" onClick={() => fileRef.current?.click()} data-testid="photo-choose"><ImagePlus className="h-4 w-4" aria-hidden="true" /> Upload photo</button>
                      <button type="button" className="btn btn-secondary" onClick={() => camRef.current?.click()}><Camera className="h-4 w-4" aria-hidden="true" /> Take photo</button>
                    </div>
                  )}
                  <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" data-testid="photo-input" tabIndex={-1}
                         onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onPickFile(f); }} />
                  <input ref={camRef} type="file" accept="image/*" capture="user" className="sr-only" tabIndex={-1}
                         onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onPickFile(f); }} />
                  {status && <StatusAlert code={status} />}
                  <div className="grid sm:grid-cols-2 gap-2">
                    {srcImg ? (
                      <>
                        <button type="button" className="btn btn-secondary" onClick={() => setSrcImg(null)}>Cancel</button>
                        <button type="button" className="btn btn-primary" onClick={usePhoto} data-testid="photo-use">Use this photo</button>
                      </>
                    ) : (
                      <>
                        <button type="button" className="btn btn-secondary" onClick={skipPhoto} data-testid="photo-skip">{photoUrl ? 'Remove new photo' : photoOnly ? 'Back' : 'Skip photo'}</button>
                        <button type="button" className="btn btn-primary" disabled={photoOnly && !photoUrl}
                                onClick={() => (photoOnly ? setConfirmOpen(true) : setStep('size'))} data-testid="photo-continue">
                          {photoOnly ? 'Review & Submit' : 'Continue'}
                        </button>
                      </>
                    )}
                  </div>
                </div>
              )}

              {step === 'size' && emp && (
                <div className="card p-5 sm:p-6 space-y-5">
                  <div>
                    <h2 className="font-display text-lg font-semibold">Choose your T-shirt size</h2>
                    <p className="text-sm text-ink/70">For <b>{emp.employee.full_name}</b> ({emp.employee.employee_code})</p>
                  </div>
                  <SizeSelector value={size} onChange={(v) => { setSize(v); setStatus(null); }} />
                  {status && <StatusAlert code={status} />}
                  <div className="grid sm:grid-cols-2 gap-2">
                    <button type="button" className="btn btn-secondary" onClick={() => (photoEnabled ? setStep('photo') : setStep('details'))}><ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back</button>
                    <button type="button" className="btn btn-primary" data-testid="review-btn"
                            onClick={() => (size ? setConfirmOpen(true) : setStatus('size_required'))}>
                      Review &amp; Submit
                    </button>
                  </div>
                </div>
              )}

              {step === 'done' && result && (
                <div className="card p-6 sm:p-8 text-center space-y-3 fade-up" data-testid="success">
                  <CheckCircle2 className="mx-auto h-14 w-14 text-emerald-600" aria-hidden="true" />
                  <h2 className="font-display text-2xl font-bold text-ink">Thank you, {result.employee.full_name}!</h2>
                  <p className="text-ink/80">{result.status === 'photo' ? 'Your photograph has been successfully saved.' : result.status === 'updated' ? 'Your T-shirt size has been successfully updated.' : 'Your T-shirt size has been successfully registered.'}</p>
                  <div className="mx-auto grid max-w-sm grid-cols-2 gap-3 pt-2">
                    <div className="rounded-xl bg-sky p-3"><p className="text-xs uppercase tracking-wider text-sea font-semibold">Selected Size</p><p className="font-display text-2xl font-bold text-ocean" data-testid="success-size">{result.size || '—'}</p></div>
                    <div className="rounded-xl bg-sky p-3"><p className="text-xs uppercase tracking-wider text-sea font-semibold">Region</p><p className="font-semibold text-ocean">{result.employee.region_name}</p></div>
                  </div>
                  {photoStatus === 'ok' && <p className="text-emerald-700 font-semibold" data-testid="photo-saved">Photo saved.</p>}
                  {photoStatus && photoStatus !== 'ok' && photoStatus !== 'uploading' && (
                    <Alert tone="warning" title="Your size is saved, but the photo was not uploaded." testId="photo-failed">
                      {messageFor(photoStatus).text}
                      <button type="button" className="btn btn-secondary mt-2 w-full" onClick={uploadPhoto} data-testid="retry-photo">Retry photo upload</button>
                    </Alert>
                  )}
                  <p className="pt-2 font-semibold text-ocean">See you at Cox’s Bazar on 14–15 December 2026!</p>
                  <Link to="/" className="btn btn-primary mt-2"><HomeIcon className="h-4 w-4" aria-hidden="true" /> Back to Home</Link>
                </div>
              )}
            </>
          )}
        </section>
      </div>

      <Modal open={confirmOpen} onClose={() => !busy && setConfirmOpen(false)} title="Please review your registration"
        footer={<>
          <button type="button" className="btn btn-secondary" onClick={() => { setConfirmOpen(false); setStep('details'); setUpdating(emp?.already_submitted); }} disabled={busy} data-testid="go-back">
            <PencilLine className="h-4 w-4" aria-hidden="true" /> Edit Information
          </button>
          <button type="button" className="btn btn-primary" onClick={onSubmit} disabled={busy} data-testid="confirm-submit">
            {busy ? <Spinner label="Saving…" className="text-white" /> : <><BadgeCheck className="h-5 w-5" aria-hidden="true" /> Confirm &amp; Submit</>}
          </button>
        </>}>
        {emp && (
          <div className="flex flex-col sm:flex-row gap-4" data-testid="confirm-details">
            {photoEnabled && (
              <div className="h-24 w-24 shrink-0 overflow-hidden rounded-xl border border-ocean/15">
                {photoUrl ? <img src={photoUrl} alt="Photo to upload" className="h-full w-full object-cover" /> : existingPhoto ? <img src={existingPhoto} alt="Current photo" className="h-full w-full object-cover" /> : <DefaultAvatar className="h-full w-full" />}
              </div>
            )}
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
              <dt className="text-ink/60">DSM/PSO Code</dt><dd className="font-mono font-semibold">{emp.employee.employee_code}</dd>
              <dt className="text-ink/60">Full name</dt><dd className="font-semibold">{emp.employee.full_name}</dd>
              <dt className="text-ink/60">Designation</dt><dd>{emp.employee.designation}</dd>
              <dt className="text-ink/60">Region name</dt><dd>{emp.employee.region_name}</dd>
              {!photoOnly && <><dt className="text-ink/60">T-shirt size</dt><dd><span className="chip bg-sea text-white text-base px-4">{size}</span></dd></>}
              {photoEnabled && <><dt className="text-ink/60">Photo</dt><dd>{photoUrl ? 'New photo will be uploaded' : emp.has_photo ? 'Keep current photo' : 'No photo (optional)'}</dd></>}
            </dl>
          </div>
        )}
      </Modal>

      <Modal open={zoom} onClose={() => setZoom(false)} title="Furoclav Beach Wave Polo" wide>
        <div className="max-h-[75vh] overflow-auto">
          <AssetImage src={s.assets.tshirtFull || s.assets.tshirt} alt="Approved Furoclav Beach Wave Polo mockup, front and back, enlarged"
                      placeholder="Design image coming soon" aspect="aspect-[3/2]" />
        </div>
      </Modal>
    </>
  );
}

function EmployeeDetails({ e }) {
  const rows = [['DSM/PSO Code', e.employee_code, true], ['Full Name', e.full_name], ['Designation', e.designation], ['Region Name', e.region_name]];
  return (
    <dl className="divide-y divide-ocean/10 rounded-xl border border-ocean/10 bg-sky/40">
      {rows.map(([k, v, mono]) => (
        <div key={k} className="grid grid-cols-[130px_1fr] gap-2 px-4 py-3">
          <dt className="text-sm text-ink/60">{k}</dt>
          <dd className={`font-semibold text-ink ${mono ? 'font-mono' : ''}`}>{v}</dd>
        </div>
      ))}
    </dl>
  );
}
