import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, BedDouble, CalendarDays, CheckCircle2, Home as HomeIcon, KeyRound, LockKeyhole, MapPin, Send, ShieldCheck, UserCheck } from 'lucide-react';
import BackendNotice from '../components/BackendNotice';
import DefaultAvatar from '../components/DefaultAvatar';
import { NidCombinedPdf, NidSideUploader } from '../components/NidUploader';
import { Alert, Modal, PageHeader, Spinner, StatusAlert } from '../components/Ui';
import { ROLES, isBackendConfigured } from '../config';
import { isValidCode, normalizeCode } from '../services/employeeService';
import { COMPLETE, NID_STATUS, STATUS_TONE, nidRemove, nidStatus, nidSubmit, nidUpload, nidVerify } from '../services/hotelNidService';
import { formatBST } from '../utils/time';

// Hotel Room Booking — Mandatory NID Submission (employee page).
// Uploaded NID documents are never shown back to the employee after the
// session: only the status is visible. Nothing is kept in localStorage.
export default function HotelNid() {
  const [step, setStep] = useState('verify');      // verify | upload | done
  const [role, setRole] = useState(null);
  const [code, setCode] = useState('');
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState(null);
  const [session, setSession] = useState(null);    // { token, employee, photo_url }
  const [nid, setNid] = useState(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [doneName, setDoneName] = useState('');
  const top = useRef(null);

  useEffect(() => { top.current?.scrollIntoView?.({ block: 'start' }); }, [step]);
  // the session token lives only in memory; leaving the page ends it
  useEffect(() => () => setSession(null), []);

  const verify = async (e) => {
    e.preventDefault();
    setStatus(null);
    if (!role) return setStatus('role_required');
    const c = normalizeCode(code);
    if (!isValidCode(c)) return setStatus('invalid_code');
    if (!pin.trim()) return setStatus('pin_required');
    setBusy(true);
    const r = await nidVerify(role, c, pin.trim());
    setBusy(false);
    if (r.status !== 'ok') return setStatus(r.status);
    setSession({ token: r.token, employee: r.employee, photo_url: r.photo_url });
    setNid(r.nid);
    setPin('');
    setStep('upload');
  };

  const handle = (r) => {
    if (r.status === 'session_expired') { setStatus('session_expired'); setStep('verify'); setSession(null); }
    if (r.nid) setNid(r.nid);
    return r;
  };
  const upload = (side) => async (files, onProgress) => handle(await nidUpload(session.token, side, files, onProgress));
  const remove = (side) => async () => handle(await nidRemove(session.token, side));
  const refresh = async () => { const r = await nidStatus(session.token); handle(r); };

  const submit = async () => {
    setBusy(true); setStatus(null);
    const r = handle(await nidSubmit(session.token));
    setBusy(false); setConfirmOpen(false);
    // success is shown ONLY after the server confirmed both sides were stored
    if (r.status === 'ok' && COMPLETE.has(r.nid?.submission_status)) { setDoneName(r.full_name || session.employee.full_name); setStep('done'); setSession(null); }
    else setStatus(r.status === 'ok' ? 'unknown' : r.status);
  };
  const restart = () => { setStep('verify'); setSession(null); setNid(null); setStatus(null); setRole(null); setCode(''); setPin(''); };

  const emp = session?.employee;
  const st = nid?.submission_status || 'not_submitted';
  const complete = COMPLETE.has(st);
  const canUpload = !!nid?.can_upload;
  const bothUploaded = !!(nid?.front && nid?.back);
  const maxMb = nid?.settings?.max_file_size_mb || 10;

  return (
    <>
      <PageHeader eyebrow="Hotel Room Booking — Mandatory NID Submission" title="Upload Your NID Card">
        <p data-testid="nid-instructions">Please upload clear and readable copies of both sides of your National Identity Card (NID). NID submission is mandatory for hotel room booking during the Furoclav Race to Excel Campaign Celebration at Cox&apos;s Bazar.</p>
      </PageHeader>
      <div ref={top} className="mx-auto max-w-6xl px-4 sm:px-6 py-8 sm:py-10 space-y-6">
        <Alert tone="info" title="Your privacy" testId="nid-privacy">
          Your NID documents will be used only for hotel room booking and will be accessible to authorized personnel.
        </Alert>

        {!isBackendConfigured ? <BackendNotice area="NID submission" /> : (
          <>
            {step === 'verify' && (
              <form onSubmit={verify} className="card mx-auto max-w-xl p-5 sm:p-6 space-y-4" noValidate data-testid="nid-verify">
                <h2 className="flex items-center gap-2 font-display text-xl font-semibold text-ink"><ShieldCheck className="h-5 w-5 text-sea" /> Verify yourself</h2>
                <fieldset>
                  <legend className="label">1. I am a…</legend>
                  <div className="grid grid-cols-2 gap-3" role="radiogroup" aria-label="Your role">
                    {ROLES.map((r) => (
                      <button key={r.id} type="button" role="radio" aria-checked={role === r.id} data-testid={`nid-role-${r.id}`}
                              onClick={() => setRole(r.id)}
                              className={`min-h-[64px] rounded-2xl border-2 px-2 py-3 text-center font-display text-2xl font-bold transition focus:outline-none focus-visible:ring-4 focus-visible:ring-turq/40
                                ${role === r.id ? 'border-ocean bg-ocean text-white shadow-md' : 'border-ocean/20 bg-white text-ocean hover:border-sea hover:bg-sky'}`}>
                        {r.label}
                        <span className={`block text-[10px] font-semibold leading-tight tracking-normal ${role === r.id ? 'text-white/85' : 'text-ink/55'}`}>{r.hint}</span>
                      </button>
                    ))}
                  </div>
                </fieldset>
                <div>
                  <label htmlFor="nid-code" className="label">2. DSM/PSO Code</label>
                  <input id="nid-code" className="input font-mono text-lg tracking-wide" value={code} onChange={(e) => setCode(e.target.value)} maxLength={40}
                         autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false} placeholder="e.g. G20 or 47" data-testid="nid-code" />
                  <p className="mt-1 text-xs text-ink/60">Type exactly as issued, including any leading zeros.</p>
                </div>
                <div>
                  <label htmlFor="nid-pin" className="label flex items-center gap-1.5"><KeyRound className="h-4 w-4 text-sea" /> 3. Verification PIN</label>
                  <input id="nid-pin" className="input font-mono text-lg tracking-widest" value={pin} onChange={(e) => setPin(e.target.value)} maxLength={32}
                         type="password" autoComplete="one-time-code" autoCapitalize="off" autoCorrect="off" spellCheck={false} placeholder="••••••" data-testid="nid-pin" />
                  <p className="mt-1 text-xs text-ink/60">The same verification PIN you use for the T-shirt registration.</p>
                </div>
                {status && <StatusAlert code={status} />}
                <button type="submit" className="btn btn-primary w-full" disabled={busy} data-testid="nid-verify-btn">
                  {busy ? <Spinner label="Verifying…" className="text-white" /> : <><UserCheck className="h-5 w-5" /> Verify &amp; Continue</>}
                </button>
              </form>
            )}

            {step === 'upload' && emp && (
              <div className="space-y-6">
                <section className="card p-5 sm:p-6" aria-label="Your details" data-testid="nid-employee">
                  <div className="flex flex-col sm:flex-row gap-5 sm:items-center">
                    <div className="h-24 w-24 shrink-0 overflow-hidden rounded-2xl border border-ocean/10 bg-sky">
                      {session.photo_url ? <img src={session.photo_url} alt="Your photograph" className="h-full w-full object-cover" /> : <DefaultAvatar className="h-full w-full" />}
                    </div>
                    <dl className="grid flex-1 grid-cols-2 gap-x-6 gap-y-2 text-sm">
                      <div><dt className="text-ink/60">Employee Code</dt><dd className="font-mono text-base font-semibold text-ink" data-testid="nid-emp-code">{emp.employee_code}</dd></div>
                      <div><dt className="text-ink/60">Full Name</dt><dd className="text-base font-semibold text-ink" data-testid="nid-emp-name">{emp.full_name}</dd></div>
                      <div><dt className="text-ink/60">Designation</dt><dd className="font-semibold text-ink">{emp.designation}</dd></div>
                      <div><dt className="text-ink/60">Region Name</dt><dd className="font-semibold text-ink">{emp.region_name}</dd></div>
                    </dl>
                    <div className="sm:text-right">
                      <p className="text-xs text-ink/60">NID Submission Status</p>
                      <span className={`chip mt-1 ${STATUS_TONE[st]}`} data-testid="nid-status">{NID_STATUS[st]}</span>
                      {nid?.submitted_at && <p className="mt-1 text-xs text-ink/60">Submitted {formatBST(nid.submitted_at)}</p>}
                    </div>
                  </div>
                  <p className="mt-4 text-xs text-ink/60">These details come from the employee master and cannot be changed here. If something is wrong, please contact your admin.</p>
                </section>

                {st === 'resubmission_required' && (
                  <Alert tone="warning" title="Resubmission required" testId="nid-resubmit-reason">
                    {nid.resubmission_reason || 'Please upload your NID again.'} Upload new files for the side(s) mentioned, then press Submit NID.
                  </Alert>
                )}
                {complete && !canUpload && (
                  <Alert tone="success" title={`NID Submission Status: ${NID_STATUS[st]}`} testId="nid-locked">
                    Your NID has been submitted. For your privacy the documents cannot be viewed or downloaded here.
                    {nid?.window_open === false ? ' NID submission is now closed.' : ' Please contact your admin if you need to change it.'}
                  </Alert>
                )}
                {complete && canUpload && (
                  <Alert tone="success" title={`NID Submission Status: ${NID_STATUS[st]}`}>
                    Your NID has already been submitted. You only need to upload again if you want to replace a side — then press Submit NID again.
                  </Alert>
                )}
                {!canUpload && !complete && <StatusAlert code={nid?.window_open === false ? 'nid_closed' : 'nid_locked'} />}

                {canUpload && (
                  <>
                    <div className="grid gap-5 lg:grid-cols-2">
                      <NidSideUploader side="front" title="Upload Front Side" testId="nid-front" maxMb={maxMb} uploaded={nid.front}
                        onSave={upload('front')} onRemove={complete ? null : remove('front')} />
                      <NidSideUploader side="back" title="Upload Back Side" testId="nid-back" maxMb={maxMb} uploaded={nid.back}
                        onSave={upload('back')} onRemove={complete ? null : remove('back')} />
                    </div>
                    <NidCombinedPdf maxMb={maxMb} onSave={async (files, onProgress) => { const r = await upload('combined')(files, onProgress); await refresh(); return r; }} />
                    <p className="text-xs text-ink/60">Accepted: JPG, JPEG, PNG or PDF (any mix), up to {maxMb} MB per file. Saved sides are kept as a draft; your NID counts as submitted only after you press <strong>Submit NID</strong>.</p>
                    {status && <StatusAlert code={status} />}
                    <div className="card flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 p-4 sm:p-5">
                      <p className="text-sm text-ink/80" data-testid="nid-submit-hint">
                        {bothUploaded ? (complete ? 'Both sides are on file.' : 'Both sides are saved. Press Submit NID to finish.') : 'Upload both the front side and the back side to enable Submit NID.'}
                      </p>
                      <button type="button" className="btn btn-primary" disabled={!bothUploaded || complete || busy} onClick={() => setConfirmOpen(true)} data-testid="nid-submit">
                        <Send className="h-5 w-5" /> Submit NID
                      </button>
                    </div>
                  </>
                )}
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="btn btn-ghost" onClick={restart}><ArrowLeft className="h-4 w-4" /> Finish / verify another employee</button>
                </div>
              </div>
            )}

            {step === 'done' && (
              <section className="card mx-auto max-w-2xl overflow-hidden text-center" data-testid="nid-success">
                <div className="hero-ocean px-6 py-8 text-white">
                  <CheckCircle2 className="mx-auto h-14 w-14 text-gold" aria-hidden="true" />
                  <h2 className="mt-3 font-display text-2xl sm:text-3xl font-bold">Thank You, {doneName}!</h2>
                </div>
                <div className="space-y-3 px-6 py-6">
                  <p className="text-lg text-ink">Both sides of your NID card have been successfully submitted for hotel room booking.</p>
                  <p className="chip mx-auto bg-emerald-100 text-emerald-900 text-base" data-testid="nid-success-status">NID Submission Status: Completed</p>
                  <div className="rounded-2xl bg-sky/60 p-4">
                    <p className="font-display text-lg font-semibold text-ocean">Furoclav Race to Excel Campaign Celebration</p>
                    <p className="mt-1 flex flex-wrap items-center justify-center gap-2 text-ink"><CalendarDays className="h-4 w-4 text-sea" /> 14–15 December 2026 | <MapPin className="h-4 w-4 text-sea" /> Cox&apos;s Bazar</p>
                  </div>
                  <p className="font-display text-xl font-bold text-ocean">See You at Cox&apos;s Bazar!</p>
                  <div className="flex flex-col sm:flex-row justify-center gap-2 pt-2">
                    <Link to="/" className="btn btn-primary"><HomeIcon className="h-5 w-5" /> Back to Home</Link>
                    <button type="button" className="btn btn-secondary" onClick={restart}><BedDouble className="h-5 w-5" /> Submit for another employee</button>
                  </div>
                </div>
              </section>
            )}
          </>
        )}
      </div>

      <Modal open={confirmOpen} onClose={() => setConfirmOpen(false)} title="Submit your NID?" labelledBy="nid-confirm-title"
        footer={<>
          <button type="button" className="btn btn-ghost" onClick={() => setConfirmOpen(false)}>Cancel</button>
          <button type="button" className="btn btn-primary" onClick={submit} disabled={busy} data-testid="nid-confirm-submit">{busy ? <Spinner label="Submitting…" className="text-white" /> : <><LockKeyhole className="h-4 w-4" /> Submit NID</>}</button>
        </>}>
        <p className="text-ink/80">Please confirm that both uploaded sides are your own NID card and that all text is clear and readable.</p>
      </Modal>
    </>
  );
}
