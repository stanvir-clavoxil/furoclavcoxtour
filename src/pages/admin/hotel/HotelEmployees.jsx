import { useMemo, useState } from 'react';
import { BadgeCheck, ChevronDown, Download, Eye, FileText, IdCard, ImageDown, RefreshCw, Replace, Search, Undo2, UserPlus } from 'lucide-react';
import { AdminTitle } from '../../../components/AdminLayout';
import { useAdmin } from '../../../components/ProtectedRoute';
import { Alert, Modal, Spinner, StatusAlert } from '../../../components/Ui';
import { NID_STATUS, adminNidRemarks, adminNidResubmit, adminNidVerify } from '../../../services/hotelNidService';
import { sortEmployees } from '../../../services/nid/exporter';
import { formatBST } from '../../../utils/time';
import { AdminUploadModal, NidViewer, PdfPreview, StatusChip, downloadSingle, useLogoUrl, useNidData, verificationLabel } from './common';

function Actions({ r, can, onAction }) {
  const [open, setOpen] = useState(false);
  const has = !!(r.front_uploaded_at || r.back_uploaded_at);
  const items = [
    ['view-front', 'View Front Side', Eye, !!r.front_uploaded_at],
    ['view-back', 'View Back Side', Eye, !!r.back_uploaded_at],
    ['view-both', 'View Both Sides', Eye, has],
    ['preview-pdf', 'Preview Generated PDF', FileText, has],
    ['download-pdf', 'Download Individual PDF', Download, has],
    ['download-jpg', 'Download Individual JPG', ImageDown, has],
    ['verify', 'Verify Documents', BadgeCheck, can.manage && ['both_sides_submitted', 'under_review'].includes(r.submission_status)],
    ['resubmit', 'Request Resubmission', Undo2, can.manage && has],
    ['upload', 'Upload on Behalf of Employee', UserPlus, can.manage],
    ['replace-front', 'Replace Front Side', Replace, can.manage && !!r.front_uploaded_at],
    ['replace-back', 'Replace Back Side', Replace, can.manage && !!r.back_uploaded_at],
  ];
  return (
    <div className="relative">
      <button type="button" className="btn btn-secondary px-3 py-1.5 text-xs" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)} data-testid={`actions-${r.employee_code}`}>
        Actions <ChevronDown className="h-3.5 w-3.5" />
      </button>
      {open && (
        <>
          <button type="button" className="fixed inset-0 z-20 cursor-default" aria-label="Close menu" onClick={() => setOpen(false)} />
          <div role="menu" className="absolute right-0 z-30 mt-1 w-60 rounded-xl border border-ocean/10 bg-white p-1 shadow-xl">
            {items.map(([id, label, Icon, enabled]) => (
              <button key={id} type="button" role="menuitem" disabled={!enabled} data-testid={`action-${id}`}
                onClick={() => { setOpen(false); onAction(id, r); }}
                className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-ink hover:bg-sky disabled:cursor-not-allowed disabled:opacity-40">
                <Icon className="h-4 w-4 text-sea" /> {label}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

export default function HotelEmployees() {
  const { hotel } = useAdmin();
  const { rows, settings, error, reload } = useNidData();
  const logoUrl = useLogoUrl();
  const [q, setQ] = useState('');
  const [desig, setDesig] = useState('');
  const [region, setRegion] = useState('');
  const [status, setStatus] = useState('');
  const [view, setView] = useState(null);         // { employee, mode }
  const [pdf, setPdf] = useState(null);
  const [upload, setUpload] = useState(null);     // { employee, mode }
  const [dialog, setDialog] = useState(null);     // { kind: verify|resubmit, employee }
  const [text, setText] = useState('');
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);

  const regions = useMemo(() => [...new Set((rows || []).map((r) => r.region_name).filter(Boolean))].sort(), [rows]);
  const desigs = useMemo(() => [...new Set((rows || []).map((r) => r.designation).filter(Boolean))].sort(), [rows]);
  const list = useMemo(() => {
    if (!rows) return [];
    const t = q.trim().toLowerCase();
    return sortEmployees(rows, settings?.export_sort || 'region,designation,code').filter((r) =>
      (!t || r.employee_code.toLowerCase().includes(t) || r.full_name.toLowerCase().includes(t))
      && (!desig || r.designation === desig) && (!region || r.region_name === region) && (!status || r.submission_status === status));
  }, [rows, settings, q, desig, region, status]);

  const onAction = async (id, r) => {
    setMsg(null);
    if (id.startsWith('view-')) setView({ employee: r, mode: id.slice(5) });
    else if (id === 'preview-pdf') setPdf(r);
    else if (id === 'download-pdf' || id === 'download-jpg') {
      setBusy(true);
      try {
        const out = await downloadSingle(r, id === 'download-pdf' ? 'pdf' : 'jpg', logoUrl);
        setMsg({ tone: out.missing ? 'warning' : 'success', text: `${out.name} downloaded${out.missing ? ' (one side is not submitted)' : ''}.` });
      } catch (e) { setMsg({ tone: 'error', text: 'Download failed. Please try again.' }); } finally { setBusy(false); }
    } else if (id === 'verify' || id === 'resubmit') { setText(''); setDialog({ kind: id, employee: r }); }
    else if (id === 'upload') setUpload({ employee: r, mode: 'both' });
    else if (id === 'replace-front') setUpload({ employee: r, mode: 'front' });
    else if (id === 'replace-back') setUpload({ employee: r, mode: 'back' });
  };
  const confirmDialog = async () => {
    setBusy(true);
    try {
      const r = dialog.kind === 'verify' ? await adminNidVerify(dialog.employee.employee_id, text || null) : await adminNidResubmit(dialog.employee.employee_id, text);
      if (r.status !== 'ok') { setMsg({ tone: 'error', code: r.status }); } else {
        setMsg({ tone: 'success', text: dialog.kind === 'verify' ? `${dialog.employee.full_name}: NID verified.` : `${dialog.employee.full_name}: resubmission requested.` });
        setDialog(null); reload();
      }
    } catch (e) { setMsg({ tone: 'error', code: e.code }); } finally { setBusy(false); }
  };

  if (error) return <StatusAlert code={error} />;
  if (!rows) return <Spinner label="Loading NID submissions…" />;
  return (
    <div className="space-y-5">
      <AdminTitle title="NID Submissions" Icon={IdCard} actions={<button type="button" className="btn btn-secondary" onClick={reload}><RefreshCw className="h-4 w-4" /> Refresh</button>}>
        Hotel Room Booking — every employee in the master list. Documents open through secure links that expire in 2 minutes; every view and download is logged.
      </AdminTitle>
      <div className="card grid gap-3 p-4 md:grid-cols-4">
        <label className="relative md:col-span-1"><span className="sr-only">Search by code or name</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink/40" />
          <input className="input pl-9" placeholder="Search code or name" value={q} onChange={(e) => setQ(e.target.value)} data-testid="nid-search" />
        </label>
        <select className="input" value={desig} onChange={(e) => setDesig(e.target.value)} aria-label="Designation"><option value="">All designations</option>{desigs.map((d) => <option key={d}>{d}</option>)}</select>
        <select className="input" value={region} onChange={(e) => setRegion(e.target.value)} aria-label="Region"><option value="">All regions</option>{regions.map((d) => <option key={d}>{d}</option>)}</select>
        <select className="input" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Submission status" data-testid="nid-status-filter"><option value="">All statuses</option>{Object.entries(NID_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
      </div>
      {msg && <Alert tone={msg.tone} title={msg.text || undefined}>{msg.code && <StatusAlert code={msg.code} />}</Alert>}
      {busy && <Spinner label="Working…" />}
      <p className="text-sm text-ink/60">{list.length} of {rows.length} employees</p>
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[980px] text-sm" data-testid="nid-table">
          <thead className="bg-sky/70 text-left text-xs uppercase tracking-wide text-ocean">
            <tr>{['SL', 'Employee Code', 'Full Name', 'Designation', 'Region Name', 'NID Front', 'NID Back', 'Submission Status', 'Verification Status', 'Action'].map((h) => <th key={h} className="px-3 py-2.5 font-semibold">{h}</th>)}</tr>
          </thead>
          <tbody>
            {list.map((r, i) => (
              <tr key={r.employee_id} className="border-t border-ocean/10 align-top" data-testid={`nid-row-${r.employee_code}`}>
                <td className="px-3 py-2.5 text-ink/60">{i + 1}</td>
                <td className="px-3 py-2.5 font-mono font-semibold">{r.employee_code}</td>
                <td className="px-3 py-2.5 font-medium">{r.full_name}{r.resubmission_reason && r.submission_status === 'resubmission_required' && <p className="text-xs text-red-700">Reason: {r.resubmission_reason}</p>}</td>
                <td className="px-3 py-2.5">{r.designation}</td>
                <td className="px-3 py-2.5">{r.region_name}</td>
                <td className="px-3 py-2.5">{r.front_uploaded_at ? <span className="text-emerald-700">Uploaded<br /><span className="text-xs text-ink/50">{formatBST(r.front_uploaded_at)}</span></span> : <span className="text-ink/50">Not uploaded</span>}</td>
                <td className="px-3 py-2.5">{r.back_uploaded_at ? <span className="text-emerald-700">Uploaded<br /><span className="text-xs text-ink/50">{formatBST(r.back_uploaded_at)}</span></span> : <span className="text-ink/50">Not uploaded</span>}</td>
                <td className="px-3 py-2.5"><StatusChip status={r.submission_status} testId={`status-${r.employee_code}`} /></td>
                <td className="px-3 py-2.5">{verificationLabel(r.verification_status)}</td>
                <td className="px-3 py-2.5"><Actions r={r} can={hotel} onAction={onAction} /></td>
              </tr>
            ))}
            {list.length === 0 && <tr><td colSpan={10} className="px-3 py-8 text-center text-ink/60">No employees match the filters.</td></tr>}
          </tbody>
        </table>
      </div>

      <NidViewer employee={view?.employee} mode={view?.mode} onClose={() => setView(null)} />
      <PdfPreview employee={pdf} logoUrl={logoUrl} onClose={() => setPdf(null)} />
      {upload && <AdminUploadModal employee={upload.employee} mode={upload.mode} maxMb={settings?.max_file_size_mb || 10} onClose={() => { setUpload(null); reload(); }} onDone={reload} />}
      <Modal open={!!dialog} onClose={() => setDialog(null)} title={dialog?.kind === 'verify' ? 'Verify Documents' : 'Request Resubmission'} labelledBy="nid-dialog-title"
        footer={<>
          <button type="button" className="btn btn-ghost" onClick={() => setDialog(null)}>Cancel</button>
          <button type="button" className="btn btn-primary" disabled={busy || (dialog?.kind === 'resubmit' && !text.trim())} onClick={confirmDialog} data-testid="nid-dialog-confirm">{dialog?.kind === 'verify' ? 'Mark as Verified' : 'Request Resubmission'}</button>
        </>}>
        {dialog && (
          <div className="space-y-3">
            <p className="text-ink/80"><strong>{dialog.employee.employee_code}</strong> — {dialog.employee.full_name}</p>
            <label className="label" htmlFor="nid-dialog-text">{dialog.kind === 'verify' ? 'Internal remarks (optional)' : 'Reason shown to the employee (required)'}</label>
            <textarea id="nid-dialog-text" className="input min-h-[90px]" value={text} onChange={(e) => setText(e.target.value)} maxLength={500} data-testid="nid-dialog-text"
              placeholder={dialog.kind === 'verify' ? 'e.g. Checked against the master list' : 'e.g. Back side is blurred — please upload a clearer photo'} />
            {dialog.kind === 'verify' && <button type="button" className="text-xs text-sea underline" onClick={async () => { await adminNidRemarks(dialog.employee.employee_id, text); setMsg({ tone: 'success', text: 'Remarks saved.' }); setDialog(null); reload(); }}>Only save remarks</button>}
          </div>
        )}
      </Modal>
    </div>
  );
}
