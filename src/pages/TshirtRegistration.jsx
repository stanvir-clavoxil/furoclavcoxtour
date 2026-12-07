import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, BadgeCheck, CheckCircle2, Expand, Home as HomeIcon, KeyRound, Ruler, Search, UserCheck, UserX } from 'lucide-react';
import AssetImage from '../components/AssetImage';
import BackendNotice from '../components/BackendNotice';
import SizeSelector from '../components/SizeSelector';
import { Alert, Modal, PageHeader, Spinner, StatusAlert } from '../components/Ui';
import { ROLES, isBackendConfigured } from '../config';
import { isValidCode, lookupEmployee, normalizeCode } from '../services/employeeService';
import { submitSize } from '../services/submissionService';
import { useSettings } from '../utils/useSettings';
import { formatBST } from '../utils/time';

const STEPS = ['Your code', 'Confirm details', 'Choose size', 'Done'];

export default function TshirtRegistration() {
  const s = useSettings();
  const [zoom, setZoom] = useState(false);
  const [step, setStep] = useState(0);
  const [role, setRole] = useState(null);     // 'PSO' | 'DSM' | 'RH' — codes are unique per role
  const [code, setCode] = useState('');
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState(null);
  const [emp, setEmp] = useState(null);         // lookup result
  const [size, setSize] = useState(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [result, setResult] = useState(null);    // successful submit response
  const [updating, setUpdating] = useState(false);

  const pinMode = s.verification_mode === 'pin';
  const regBlocked = s.source === 'database' && s.registration_status && s.registration_status !== 'open' ? s.registration_status : null;

  const restart = () => {
    setStep(0); setEmp(null); setSize(null); setStatus(null); setResult(null); setUpdating(false); setPin(''); setRole(null);
  };

  const onFind = async (e) => {
    e.preventDefault();
    setStatus(null);
    if (!role) { setStatus('role_required'); return; }
    const c = normalizeCode(code);
    if (!c || !isValidCode(c)) { setStatus('invalid_code'); return; }
    if (pinMode && !pin.trim()) { setStatus('pin_required'); return; }
    setBusy(true);
    const r = await lookupEmployee(role, c, pinMode ? pin.trim() : null);
    setBusy(false);
    if (r.status !== 'ok') { setStatus(r.status); return; }
    setEmp(r);
    setStep(1);
  };

  const onSubmit = async () => {
    setBusy(true);
    const r = await submitSize({ role, code: emp.employee.employee_code, pin: pinMode ? pin.trim() : null, size });
    setBusy(false);
    setConfirmOpen(false);
    if (r.status === 'ok' || r.status === 'updated') {
      setResult(r);
      setStep(3);
    } else {
      setStatus(r.status);
      if (r.status === 'duplicate') setEmp((x) => ({ ...x, already_submitted: true, submitted_size: r.submitted_size ?? x.submitted_size }));
    }
  };

  return (
    <>
      <PageHeader eyebrow="Module 03" title="T-shirt Size Registration">
        Confirm your preferred size for the Furoclav Beach Wave Polo. One registration per employee.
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
              <ol className="grid grid-cols-4 gap-2" aria-label="Progress">
                {STEPS.map((label, i) => (
                  <li key={label} aria-current={i === step ? 'step' : undefined}
                      className={`rounded-lg px-2 py-2 text-center text-[11px] sm:text-xs font-semibold ${i < step ? 'bg-sea text-white' : i === step ? 'bg-ocean text-white' : 'bg-sky text-ocean/70'}`}>
                    {i + 1}. {label}
                  </li>
                ))}
              </ol>

              {regBlocked && <StatusAlert code={regBlocked} />}

              {step === 0 && (
                <form onSubmit={onFind} className="card p-5 sm:p-6 space-y-4" noValidate>
                  <fieldset>
                    <legend className="label">1. I am a…</legend>
                    <div className="grid grid-cols-3 gap-3" role="radiogroup" aria-label="Your role" data-testid="role-group">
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
                    <label htmlFor="emp-code" className="label">2. Your code</label>
                    <input id="emp-code" className="input font-mono text-lg tracking-wide" value={code} onChange={(e) => setCode(e.target.value)}
                           autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false} inputMode="text" maxLength={40}
                           placeholder="e.g. G20 or 47" data-testid="code-input" aria-describedby="code-help" />
                    <p id="code-help" className="mt-1 text-xs text-ink/60">Type exactly as issued, including any leading zeros and capital/small letters.</p>
                  </div>
                  {pinMode && (
                    <div>
                      <label htmlFor="emp-pin" className="label flex items-center gap-1.5"><KeyRound className="h-4 w-4 text-sea" aria-hidden="true" /> 3. Verification PIN</label>
                      <input id="emp-pin" className="input font-mono text-lg tracking-widest" value={pin} onChange={(e) => setPin(e.target.value.replace(/[^A-Za-z0-9._/-]/g, '').slice(0, 32))}
                             type="password" inputMode="text" autoCapitalize="off" autoCorrect="off" spellCheck={false} autoComplete="one-time-code" placeholder="••••••" data-testid="pin-input" aria-describedby="pin-help" />
                      <p id="pin-help" className="mt-1 text-xs text-ink/60">The PIN was shared with you by your regional admin. It keeps your information private.</p>
                    </div>
                  )}
                  {status && <StatusAlert code={status} />}
                  <button type="submit" className="btn btn-primary w-full" disabled={busy || !!regBlocked} data-testid="find-btn">
                    {busy ? <Spinner label="Checking…" className="text-white" /> : <><Search className="h-5 w-5" aria-hidden="true" /> Find My Information</>}
                  </button>
                </form>
              )}

              {step === 1 && emp && (
                <div className="card p-5 sm:p-6 space-y-4" data-testid="employee-card">
                  <h2 className="font-display text-lg font-semibold">Is this you?</h2>
                  <EmployeeDetails e={emp.employee} />
                  {emp.already_submitted && !updating ? (
                    <>
                      <Alert tone="warning" title="Your T-shirt size has already been registered." testId="already-registered">
                        {emp.submitted_size ? <>Registered size: <b>{emp.submitted_size}</b>{emp.submitted_at ? ` (on ${formatBST(emp.submitted_at)})` : ''}. </> : null}
                        {emp.can_update ? 'You may change it if needed.' : 'If it needs correcting, please contact your admin.'}
                      </Alert>
                      <div className="grid sm:grid-cols-2 gap-2">
                        <button type="button" className="btn btn-secondary" onClick={restart}><ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back</button>
                        {emp.can_update && <button type="button" className="btn btn-primary" onClick={() => { setUpdating(true); setStep(2); }}>Change my size</button>}
                      </div>
                    </>
                  ) : (
                    <div className="grid sm:grid-cols-2 gap-2">
                      <button type="button" className="btn btn-secondary" onClick={restart} data-testid="not-me"><UserX className="h-4 w-4" aria-hidden="true" /> No, this is not me</button>
                      <button type="button" className="btn btn-primary" onClick={() => setStep(2)} data-testid="yes-me"><UserCheck className="h-4 w-4" aria-hidden="true" /> Yes, this is me</button>
                    </div>
                  )}
                  {status && <StatusAlert code={status} />}
                </div>
              )}

              {step === 2 && emp && (
                <div className="card p-5 sm:p-6 space-y-5">
                  <div>
                    <h2 className="font-display text-lg font-semibold">Choose your T-shirt size</h2>
                    <p className="text-sm text-ink/70">For <b>{emp.employee.full_name}</b> ({emp.employee.employee_code})</p>
                  </div>
                  <SizeSelector value={size} onChange={(v) => { setSize(v); setStatus(null); }} />
                  {status && <StatusAlert code={status} />}
                  <div className="grid sm:grid-cols-2 gap-2">
                    <button type="button" className="btn btn-secondary" onClick={() => setStep(1)}><ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back</button>
                    <button type="button" className="btn btn-primary" data-testid="review-btn"
                            onClick={() => (size ? setConfirmOpen(true) : setStatus('size_required'))}>
                      Review &amp; Submit
                    </button>
                  </div>
                </div>
              )}

              {step === 3 && result && (
                <div className="card p-6 sm:p-8 text-center space-y-3 fade-up" data-testid="success">
                  <CheckCircle2 className="mx-auto h-14 w-14 text-emerald-600" aria-hidden="true" />
                  <h2 className="font-display text-2xl font-bold text-ink">Thank you, {result.employee.full_name}!</h2>
                  <p className="text-ink/80">{result.status === 'updated' ? 'Your T-shirt size has been successfully updated.' : 'Your T-shirt size has been successfully registered.'}</p>
                  <div className="mx-auto grid max-w-sm grid-cols-2 gap-3 pt-2">
                    <div className="rounded-xl bg-sky p-3"><p className="text-xs uppercase tracking-wider text-sea font-semibold">Selected Size</p><p className="font-display text-2xl font-bold text-ocean" data-testid="success-size">{result.size}</p></div>
                    <div className="rounded-xl bg-sky p-3"><p className="text-xs uppercase tracking-wider text-sea font-semibold">Region</p><p className="font-semibold text-ocean">{result.employee.region_name}</p></div>
                  </div>
                  <p className="pt-2 font-semibold text-ocean">See you at Cox’s Bazar on 14–15 December 2026!</p>
                  <Link to="/" className="btn btn-primary mt-2"><HomeIcon className="h-4 w-4" aria-hidden="true" /> Back to Home</Link>
                </div>
              )}
            </>
          )}
        </section>
      </div>

      <Modal open={confirmOpen} onClose={() => !busy && setConfirmOpen(false)} title="Please confirm your registration"
        footer={<>
          <button type="button" className="btn btn-secondary" onClick={() => setConfirmOpen(false)} disabled={busy} data-testid="go-back">Go Back</button>
          <button type="button" className="btn btn-primary" onClick={onSubmit} disabled={busy} data-testid="confirm-submit">
            {busy ? <Spinner label="Saving…" className="text-white" /> : <><BadgeCheck className="h-5 w-5" aria-hidden="true" /> Confirm &amp; Submit</>}
          </button>
        </>}>
        {emp && (
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm" data-testid="confirm-details">
            <dt className="text-ink/60">Employee code</dt><dd className="font-mono font-semibold">{emp.employee.employee_code}</dd>
            <dt className="text-ink/60">Full name</dt><dd className="font-semibold">{emp.employee.full_name}</dd>
            <dt className="text-ink/60">Designation</dt><dd>{emp.employee.designation}</dd>
            <dt className="text-ink/60">Region name</dt><dd>{emp.employee.region_name}</dd>
            <dt className="text-ink/60">T-shirt size</dt><dd><span className="chip bg-sea text-white text-base px-4">{size}</span></dd>
          </dl>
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
  const rows = [['Employee Code', e.employee_code, true], ['Full Name', e.full_name], ['Designation', e.designation], ['Region Name', e.region_name]];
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
