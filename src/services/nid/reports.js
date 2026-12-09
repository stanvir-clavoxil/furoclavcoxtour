// Excel reports for the Hotel Room Booking NID module.
// Contains statuses and dates only — never NID numbers, images or URLs.
import { exportSheets } from '../excelService';
import { excelBST } from '../../utils/time';
import { COMPLETE, NID_STATUS, VERIFICATION_STATUS, hasAny } from '../hotelNidService';
import { sortEmployees } from './exporter';

export const REPORT_FILE = 'Furoclav_Hotel_Booking_NID_Report_2026.xlsx';
export const PENDING_FILE = 'Furoclav_Hotel_Booking_Pending_NID_2026.xlsx';

const HEAD = ['SL', 'DSM/PSO Code', 'Full Name', 'Designation', 'Region Name', 'Front Side Status', 'Back Side Status',
  'NID Submission Status', 'Verification Status', 'Submission Date', 'Hotel Booking Readiness'];
const WIDTHS = [7, 16, 32, 14, 24, 18, 18, 24, 22, 20, 22];

const row = (r, i) => [i + 1, r.employee_code, r.full_name, r.designation, r.region_name,
  r.front_uploaded_at ? 'Uploaded' : 'Not Uploaded', r.back_uploaded_at ? 'Uploaded' : 'Not Uploaded',
  NID_STATUS[r.submission_status] || r.submission_status, VERIFICATION_STATUS[r.verification_status] || r.verification_status,
  excelBST(r.submitted_at), r.hotel_booking_readiness === 'ready' ? 'Ready' : 'Not Ready'];
const sheet = (name, list) => ({ name, header: HEAD, rows: list.map(row), widths: WIDTHS, textCols: [2], totalRow: [`Total: ${list.length}`] });

function summary(list, key, label) {
  const m = new Map();
  for (const r of list) {
    const k = r[key] || '—';
    const s = m.get(k) || { total: 0, complete: 0, incomplete: 0, none: 0, verified: 0, ready: 0 };
    s.total += 1;
    if (COMPLETE.has(r.submission_status)) s.complete += 1;
    else if (hasAny(r) || r.submission_status === 'resubmission_required') s.incomplete += 1;
    else s.none += 1;
    if (r.submission_status === 'verified') s.verified += 1;
    if (r.hotel_booking_readiness === 'ready') s.ready += 1;
    m.set(k, s);
  }
  const rows = [...m.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([k, s]) =>
    [k, s.total, s.complete, s.incomplete, s.none, s.verified, s.ready, s.total ? `${Math.round((s.complete / s.total) * 100)}%` : '0%']);
  const t = list.length, c = list.filter((r) => COMPLETE.has(r.submission_status)).length;
  return {
    name: `${label}-wise Summary`,
    header: [label === 'Region' ? 'Region Name' : 'Designation', 'Total Employees', 'Complete NID', 'Incomplete NID', 'No Submission', 'Verified', 'Ready for Hotel Booking', 'Completion %'],
    rows, widths: [26, 16, 16, 16, 16, 12, 22, 14],
    totalRow: ['Grand Total', t, c, rows.reduce((a, r) => a + r[3], 0), rows.reduce((a, r) => a + r[4], 0),
      rows.reduce((a, r) => a + r[5], 0), rows.reduce((a, r) => a + r[6], 0), t ? `${Math.round((c / t) * 100)}%` : '0%'],
  };
}

export function classify(r) {
  if (COMPLETE.has(r.submission_status)) return 'complete';
  if (hasAny(r) || r.submission_status === 'resubmission_required') return 'incomplete';
  return 'none';
}

export function reportSheets(rows, order) {
  const list = sortEmployees(rows, order);
  return [
    sheet('All Participants', list),
    sheet('Complete NID Submissions', list.filter((r) => classify(r) === 'complete')),
    sheet('Incomplete NID Submissions', list.filter((r) => classify(r) === 'incomplete')),
    sheet('Pending NID Submissions', list.filter((r) => classify(r) === 'none')),
    sheet('Verified NID Documents', list.filter((r) => r.submission_status === 'verified')),
    sheet('Resubmission Required', list.filter((r) => r.submission_status === 'resubmission_required')),
    summary(list, 'region_name', 'Region'),
    summary(list, 'designation', 'Designation'),
  ];
}

export const downloadNidReport = (rows, order) => exportSheets(REPORT_FILE, reportSheets(rows, order));
/** Pending list: everyone who still has to submit (no submission, incomplete or resubmission required). */
export const downloadPendingList = (rows, order) => exportSheets(PENDING_FILE,
  [sheet('Pending NID List', sortEmployees(rows, order).filter((r) => classify(r) !== 'complete'))]);
