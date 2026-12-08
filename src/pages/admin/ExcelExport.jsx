import { useState } from 'react';
import { CheckCircle2, FileSpreadsheet } from 'lucide-react';
import { AdminTitle } from '../../components/AdminLayout';
import { Alert, Spinner, StatusAlert } from '../../components/Ui';
import { fetchMaster, fetchSizeHistory, logExport } from '../../services/adminService';
import { exportProcurementWorkbook } from '../../services/excelService';
import { formatBST } from '../../utils/time';

const SHEETS = ['T-shirt Registration (DSM/PSO Code, Full Name, Designation, Region Name, Size)', 'Submitted Employees', 'Pending Employees', 'Size Summary', 'Region-wise Summary', 'Designation-wise Summary', 'Submission Log'];

export default function ExcelExport() {
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState(null);
  const [err, setErr] = useState(null);
  const run = async () => {
    setBusy(true); setErr(null); setRes(null);
    try {
      const [master, history] = await Promise.all([fetchMaster(), fetchSizeHistory()]);
      const counts = await exportProcurementWorkbook({ master, history });
      logExport('procurement_workbook', counts.active);
      setRes({ ...counts, at: new Date() });
    } catch (e) {
      setErr(e.code && e.code !== 'unknown' ? e.code : 'export_failed');
    } finally { setBusy(false); }
  };
  return (
    <div>
      <AdminTitle title="Excel Export" Icon={FileSpreadsheet}>Download the complete, up-to-date procurement workbook. It is generated from the live database at the moment you click.</AdminTitle>
      <div className="card p-6 space-y-4 max-w-2xl">
        <p className="font-semibold">Furoclav_Tshirt_Size_2026.xlsx contains:</p>
        <ol className="list-decimal pl-6 text-sm space-y-1">{SHEETS.map((s) => <li key={s}>{s}</li>)}</ol>
        <p className="text-xs text-ink/60">Sea-blue headers, filters, frozen header row, employee codes kept as text, timestamps in Bangladesh Standard Time.</p>
        <button type="button" className="btn btn-gold w-full sm:w-auto" onClick={run} disabled={busy} data-testid="export-workbook">
          {busy ? <Spinner label="Building workbook…" /> : <><FileSpreadsheet className="h-5 w-5" aria-hidden="true" /> Download Furoclav_Tshirt_Size_2026.xlsx</>}
        </button>
        {res && <Alert tone="success" title="Workbook downloaded" testId="export-ok"><CheckCircle2 className="hidden" />{res.active} employees · {res.submitted} submitted · {res.pending} pending · generated {formatBST(res.at)}</Alert>}
        {err && <StatusAlert code={err} />}
      </div>
    </div>
  );
}
