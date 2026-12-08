// Excel import/export (ExcelJS, loaded on demand so the public site stays light).
import { SIZES } from '../config.js';
import { excelBST } from '../utils/time.js';
import { downloadBlob } from '../utils/download.js';

const loadExcel = async () => (await import('exceljs')).default;

export const MASTER_COLUMNS = ['DSM/PSO Code', 'Full Name', 'Designation', 'Region Name', 'Size'];
const HEADER_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF007EA7' } };
const TOTAL_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE3F5FC' } };
const BORDER = { style: 'thin', color: { argb: 'FFB9D9E6' } };

// ------------------------------------------------------------------ helpers
export function cleanText(v) {
  return String(v ?? '').replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim();
}
const normHeader = (h) => cleanText(h).toLowerCase().replace(/[^a-z0-9]/g, '');
const ALIASES = {
  employee_code: ['dsmpsocode', 'dsmpsocodes', 'code', 'employeecode', 'empcode', 'dsmcode', 'psocode', 'pso', 'territorycode', 'employeeid', 'staffcode', 'idcode'],
  full_name: ['fullname', 'name', 'employeename', 'nameofemployee'],
  designation: ['designation', 'role', 'title', 'post'],
  region_name: ['regionname', 'region'],
  size: ['size', 'tshirtsize', 'tshirt', 'polosize'],
  pin: ['verificationpin', 'pin', 'employeepin'],
};
const REQUIRED = { employee_code: 'DSM/PSO Code', full_name: 'Full Name', designation: 'Designation', region_name: 'Region Name' };

function cellToString(cell) {
  const v = cell?.value;
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') {
    const fmt = cell.numFmt || '';
    if (/^0+$/.test(fmt) && Number.isInteger(v)) return String(v).padStart(fmt.length, '0'); // "00000" keeps leading zeros
    return Number.isInteger(v) ? String(v) : String(v);
  }
  if (typeof v === 'string') return v;
  if (v instanceof Date) return v.toISOString();
  if (v.richText) return v.richText.map((r) => r.text).join('');
  if (v.text !== undefined) return String(v.text);
  if (v.result !== undefined) return String(v.result);
  return String(v);
}

function parseCsv(text) {
  const rows = [];
  let row = [], field = '', q = false;
  const s = text.replace(/^\uFEFF/, '');
  const delim = (s.split('\n')[0].match(/;/g) || []).length > (s.split('\n')[0].match(/,/g) || []).length ? ';' : ',';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) {
      if (ch === '"' && s[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') q = false;
      else field += ch;
    } else if (ch === '"') q = true;
    else if (ch === delim) { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && s[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += ch;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows;
}

// ------------------------------------------------------------------ import
/** Reads .xlsx/.csv → { rows, errors, columns, sheetName } (never throws raw errors). */
export async function parseEmployeeFile(file) {
  const name = (file?.name || '').toLowerCase();
  if (!file || !(name.endsWith('.xlsx') || name.endsWith('.csv'))) throw Object.assign(new Error('invalid_excel'), { code: 'invalid_excel', detail: 'Please upload a .xlsx or .csv file (old .xls files must be saved as .xlsx first).' });
  if (file.size > 10 * 1024 * 1024) throw Object.assign(new Error('invalid_excel'), { code: 'invalid_excel', detail: 'The file is larger than 10 MB.' });

  let grid = [];
  let sheetName = 'CSV';
  try {
    if (name.endsWith('.csv')) {
      grid = parseCsv(await file.text());
    } else {
      const ExcelJS = await loadExcel();
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(await file.arrayBuffer());
      const ws = wb.worksheets.find((w) => w.state !== 'hidden' && w.rowCount > 0) || wb.worksheets[0];
      if (!ws) throw new Error('no sheet');
      sheetName = ws.name;
      ws.eachRow({ includeEmpty: true }, (r, rn) => {
        const arr = [];
        for (let c = 1; c <= ws.columnCount; c++) arr.push(cellToString(r.getCell(c)));
        grid[rn - 1] = arr;
      });
      grid = Array.from(grid, (r) => r || []);
    }
  } catch {
    throw Object.assign(new Error('invalid_excel'), { code: 'invalid_excel', detail: 'The file could not be read. Is it a valid Excel (.xlsx) or CSV file?' });
  }

  // find header row (first 15 rows)
  let headerIdx = -1, map = null;
  for (let i = 0; i < Math.min(15, grid.length); i++) {
    const hs = (grid[i] || []).map(normHeader);
    const m = {};
    for (const [key, aliases] of Object.entries(ALIASES)) {
      const idx = hs.findIndex((h) => aliases.includes(h));
      if (idx >= 0) m[key] = idx;
    }
    if (m.employee_code !== undefined && m.full_name !== undefined) { headerIdx = i; map = m; break; }
  }
  if (!map) throw Object.assign(new Error('invalid_excel'), { code: 'invalid_excel', detail: 'Could not find the header row. The first row must contain: DSM/PSO Code, Full Name, Designation, Region Name, Size.' });
  const missing = Object.keys(REQUIRED).filter((k) => map[k] === undefined).map((k) => REQUIRED[k]);
  if (missing.length) throw Object.assign(new Error('invalid_excel'), { code: 'invalid_excel', detail: `Missing required column(s): ${missing.join(', ')}.` });

  const rows = [];
  for (let i = headerIdx + 1; i < grid.length; i++) {
    const r = grid[i] || [];
    const get = (k) => (map[k] === undefined ? '' : r[map[k]] ?? '');
    const rec = {
      row: i + 1,
      employee_code: String(get('employee_code')).replace(/\s+/g, ''),
      full_name: cleanText(get('full_name')),
      designation: cleanText(get('designation')).toUpperCase(),
      region_name: cleanText(get('region_name')),
      size: cleanText(get('size')).toUpperCase().replace(/\s/g, ''),
      pin: String(get('pin')).replace(/\s/g, ''),
    };
    if (!rec.employee_code && !rec.full_name && !rec.designation && !rec.region_name && !rec.size) continue; // blank row
    rows.push(rec);
  }
  return { rows, errors: validateRows(rows), columns: Object.keys(map), sheetName };
}

export function validateRows(rows) {
  const errors = [];
  const seen = new Map();
  // Identity = designation + code: the same code may legitimately exist for a PSO and a DSM.
  const key = (r) => `${r.designation}\u0000${r.employee_code}`;
  rows.forEach((r) => seen.set(key(r), (seen.get(key(r)) || 0) + 1));
  for (const r of rows) {
    const add = (message) => errors.push({ row: r.row, employee_code: r.employee_code, message });
    if (!r.employee_code) add('Missing DSM/PSO Code');
    else if (!/^[A-Za-z0-9._/-]{1,32}$/.test(r.employee_code)) add('Invalid DSM/PSO Code (letters, digits, . _ / - only; max 32)');
    if (!r.full_name) add('Missing Full Name');
    if (!r.designation) add('Missing Designation');
    else if (!['PSO', 'DSM'].includes(r.designation)) add(`Designation must be PSO or DSM (found "${r.designation}")`);
    if (!r.region_name) add('Missing Region Name');
    if (r.full_name.length > 120) add('Full Name longer than 120 characters');
    if (r.designation.length > 80 || r.region_name.length > 80) add('Designation/Region longer than 80 characters');
    if (r.size && !SIZES.includes(r.size)) add(`Invalid T-shirt size "${r.size}" (allowed: ${SIZES.join(', ')})`);
    if (r.pin && !/^[A-Za-z0-9._/-]{1,32}$/.test(r.pin)) add('Verification PIN may contain letters, digits and . _ / - only (max 32)');
    if (r.employee_code && r.designation && seen.get(key(r)) > 1) add('Duplicate Designation + Code in file');
  }
  return errors;
}

// ------------------------------------------------------------------ styling
function styleSheet(ws, { widths = [], textCols = [] } = {}) {
  const header = ws.getRow(1);
  header.font = { bold: true, color: { argb: 'FFFFFFFF' }, name: 'Calibri', size: 11 };
  header.fill = HEADER_FILL;
  header.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
  header.height = 22;
  header.eachCell((c) => { c.fill = HEADER_FILL; c.border = { bottom: BORDER }; });
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  if (ws.columnCount > 0 && ws.rowCount > 0) {
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: Math.max(1, ws.rowCount), column: ws.columnCount } };
  }
  widths.forEach((w, i) => { ws.getColumn(i + 1).width = w; });
  textCols.forEach((c) => { ws.getColumn(c).numFmt = '@'; });
}
function styleTotal(row) {
  row.font = { bold: true };
  row.eachCell({ includeEmpty: true }, (c) => { c.fill = TOTAL_FILL; c.border = { top: { style: 'medium', color: { argb: 'FF005578' } } }; });
}
const colLetter = (n) => { let s = ''; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };

async function saveWorkbook(wb, filename) {
  const buf = await wb.xlsx.writeBuffer();
  const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  downloadBlob(blob, filename);
  return blob;
}
function newWorkbook(ExcelJS) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Furoclav Celebration 2026 portal';
  wb.created = new Date();
  return wb;
}

// ------------------------------------------------------------------ template
export async function buildTemplateWorkbook(ExcelJSArg) {
  const ExcelJS = ExcelJSArg || await loadExcel();
  const wb = newWorkbook(ExcelJS);
  const ws = wb.addWorksheet('Employee Master');
  ws.addRow(MASTER_COLUMNS);
  styleSheet(ws, { widths: [16, 32, 16, 24, 8], textCols: [1, 2, 3, 4, 5] });
  for (let r = 2; r <= 3001; r++) {
    ws.getCell(r, 5).dataValidation = { type: 'list', allowBlank: true, formulae: [`"${SIZES.join(',')}"`], showErrorMessage: true, errorTitle: 'Invalid size', error: `Use one of: ${SIZES.join(', ')}` };
  }
  const info = wb.addWorksheet('Instructions');
  [
    ['Furoclav Celebration 2026 — Employee Master template'],
    [''],
    ['1. Fill one row per PSO / DSM in the "Employee Master" sheet. Do not rename or reorder the header row.'],
    ['2. DSM/PSO Code (header may also be named "PSO"): type it exactly as issued. The column is formatted as Text so leading zeros (e.g. 00123) are kept.'],
    ['3. Full Name, Designation (PSO or DSM) and Region Name are required. The same code may appear once per designation (e.g. PSO 19 and DSM 19 are two different people).'],
    ['4. Size is optional and normally left blank — employees choose their own size on the website. Allowed: S, M, L, XL, XXL, XXXL.'],
    ['5. Optional: add a 6th column named "Verification PIN" (letters/digits, max 32) if you want to set PINs yourself. Otherwise use Admin → Employee Master → Generate PINs, or choose "use each person\'s own code as PIN".'],
    ['6. Re-uploading never clears a size that was already registered. Blank Size cells are ignored.'],
    ['7. This file contains confidential employee information — do not share it publicly or upload it to GitHub.'],
  ].forEach((r) => info.addRow(r));
  info.getRow(1).font = { bold: true, size: 14, color: { argb: 'FF005578' } };
  info.getColumn(1).width = 120;
  return wb;
}
export async function downloadTemplate() {
  const wb = await buildTemplateWorkbook();
  return saveWorkbook(wb, 'Furoclav_Employee_Master_Template.xlsx');
}

// ------------------------------------------------------------------ exports
const ROW_HEAD = ['DSM/PSO Code', 'Full Name', 'Designation', 'Region Name', 'Size', 'Status', 'Submitted At (BST)', 'Last Updated (BST)'];
const statusLabel = (s) => ({ submitted: 'Submitted by employee', employee_updated: 'Updated by employee', admin_corrected: 'Corrected by admin', admin_imported: 'Set by admin import' }[s] || '');

export function employeeRow(e) {
  return [e.employee_code, e.full_name, e.designation, e.region_name, e.size || '', e.size ? 'Submitted' : 'Pending', excelBST(e.submitted_at), excelBST(e.size_updated_at)];
}

/** Simple export of a list (filtered / selected / pending). */
export async function exportRows(rows, filename, sheetName = 'Employees') {
  const ExcelJS = await loadExcel();
  const wb = newWorkbook(ExcelJS);
  const ws = wb.addWorksheet(sheetName);
  ws.addRow(ROW_HEAD);
  rows.forEach((e) => ws.addRow(employeeRow(e)));
  styleSheet(ws, { widths: [16, 30, 16, 24, 8, 12, 20, 20], textCols: [1] });
  return saveWorkbook(wb, filename);
}

export async function exportPins(rows) {
  const ExcelJS = await loadExcel();
  const wb = newWorkbook(ExcelJS);
  const ws = wb.addWorksheet('Verification PINs');
  ws.addRow(['DSM/PSO Code', 'Full Name', 'Designation', 'Region Name', 'Verification PIN']);
  rows.forEach((r) => ws.addRow([r.employee_code, r.full_name, r.designation, r.region_name, r.pin]));
  styleSheet(ws, { widths: [16, 30, 16, 24, 18], textCols: [1, 5] });
  const stamp = excelBST(new Date()).replace(/[: ]/g, '-');
  return saveWorkbook(wb, `Furoclav_Verification_PINs_${stamp}.xlsx`);
}

/**
 * Builds the procurement workbook from the latest database rows.
 * data = { master: v_employee_master rows, history: size audit rows }
 */
export async function buildProcurementWorkbook({ master, history = [] }, ExcelJSArg) {
  const ExcelJS = ExcelJSArg || await loadExcel();
  const wb = newWorkbook(ExcelJS);
  const active = master.filter((e) => e.is_active !== false)
    .sort((a, b) => (a.region_name || '').localeCompare(b.region_name || '') || String(a.employee_code).localeCompare(String(b.employee_code)));
  const submitted = active.filter((e) => e.size);
  const pending = active.filter((e) => !e.size);

  // 01 Complete Master — exactly 5 columns
  const ws1 = wb.addWorksheet('Complete Master');
  ws1.addRow(MASTER_COLUMNS);
  active.forEach((e) => ws1.addRow([e.employee_code, e.full_name, e.designation, e.region_name, e.size || null]));
  styleSheet(ws1, { widths: [16, 32, 16, 24, 8], textCols: [1] });

  // 02 Submitted
  const ws2 = wb.addWorksheet('Submitted Employees');
  ws2.addRow(['DSM/PSO Code', 'Full Name', 'Designation', 'Region Name', 'Size', 'Submission Type', 'Submitted At (BST)', 'Last Updated (BST)']);
  submitted.forEach((e) => ws2.addRow([e.employee_code, e.full_name, e.designation, e.region_name, e.size, statusLabel(e.submission_status), excelBST(e.submitted_at), excelBST(e.size_updated_at)]));
  styleSheet(ws2, { widths: [16, 30, 16, 24, 8, 22, 20, 20], textCols: [1] });

  // 03 Pending
  const ws3 = wb.addWorksheet('Pending Employees');
  ws3.addRow(['DSM/PSO Code', 'Full Name', 'Designation', 'Region Name']);
  pending.forEach((e) => ws3.addRow([e.employee_code, e.full_name, e.designation, e.region_name]));
  styleSheet(ws3, { widths: [16, 32, 16, 24], textCols: [1] });

  // 04 Size Summary
  const ws4 = wb.addWorksheet('Size Summary');
  ws4.addRow(['Size', 'Total Quantity']);
  SIZES.forEach((s) => ws4.addRow([s, submitted.filter((e) => e.size === s).length]));
  const t4 = ws4.addRow(['Grand Total', { formula: `SUM(B2:B${SIZES.length + 1})`, result: submitted.length }]);
  styleSheet(ws4, { widths: [16, 16] });
  ws4.autoFilter = undefined;
  styleTotal(t4);

  // 05 Region-wise
  const regions = [...new Set(active.map((e) => e.region_name))].sort((a, b) => a.localeCompare(b));
  const ws5 = wb.addWorksheet('Region-wise Summary');
  ws5.addRow(['Region', ...SIZES, 'Total Submitted', 'Pending']);
  regions.forEach((r) => {
    const inR = active.filter((e) => e.region_name === r);
    const sub = inR.filter((e) => e.size);
    ws5.addRow([r, ...SIZES.map((s) => sub.filter((e) => e.size === s).length), sub.length, inR.length - sub.length]);
  });
  const n5 = regions.length + 1;
  const t5 = ws5.addRow(['Grand Total', ...Array.from({ length: SIZES.length + 2 }, (_, i) => {
    const col = colLetter(i + 2);
    const result = i < SIZES.length ? submitted.filter((e) => e.size === SIZES[i]).length : i === SIZES.length ? submitted.length : pending.length;
    return { formula: `SUM(${col}2:${col}${n5})`, result };
  })]);
  styleSheet(ws5, { widths: [26, 8, 8, 8, 8, 8, 8, 16, 10] });
  ws5.autoFilter = { from: { row: 1, column: 1 }, to: { row: n5, column: SIZES.length + 3 } };
  styleTotal(t5);

  // 06 Designation-wise
  const desigRank = (d) => { const i = ['PSO', 'DSM'].indexOf(d); return i < 0 ? 9 : i; };
  const desigs = [...new Set(active.map((e) => e.designation))].sort((a, b) => desigRank(a) - desigRank(b) || a.localeCompare(b));
  const ws6 = wb.addWorksheet('Designation-wise Summary');
  ws6.addRow(['Designation', ...SIZES, 'Total']);
  desigs.forEach((d) => {
    const sub = submitted.filter((e) => e.designation === d);
    ws6.addRow([d, ...SIZES.map((s) => sub.filter((e) => e.size === s).length), sub.length]);
  });
  const n6 = desigs.length + 1;
  const t6 = ws6.addRow(['Grand Total', ...Array.from({ length: SIZES.length + 1 }, (_, i) => {
    const col = colLetter(i + 2);
    const result = i < SIZES.length ? submitted.filter((e) => e.size === SIZES[i]).length : submitted.length;
    return { formula: `SUM(${col}2:${col}${n6})`, result };
  })]);
  styleSheet(ws6, { widths: [22, 8, 8, 8, 8, 8, 8, 10] });
  ws6.autoFilter = { from: { row: 1, column: 1 }, to: { row: n6, column: SIZES.length + 2 } };
  styleTotal(t6);

  // 07 Submission Log
  const byEmp = new Map();
  history.forEach((h) => {
    if (!h.employee_id) return;
    if (!byEmp.has(h.employee_id)) byEmp.set(h.employee_id, []);
    byEmp.get(h.employee_id).push(h);
  });
  const describe = (h) => {
    const when = `${excelBST(h.created_at)} BST`;
    const from = h.old_value?.size, to = h.new_value?.size, why = h.new_value?._reason;
    const who = h.actor_type === 'public' ? 'employee' : 'admin';
    const what = {
      size_submitted: `submitted ${to}`,
      size_set_by_admin: `set to ${to} by admin`,
      size_corrected: `${from} → ${to} (${who})`,
      size_updated_by_employee: `${from} → ${to} (employee)`,
      submission_reset: `reset (was ${from}) by admin`,
    }[h.action_type] || h.action_type;
    return `${when}: ${what}${why && h.action_type !== 'size_submitted' ? ` — ${why}` : ''}`;
  };
  const ws7 = wb.addWorksheet('Submission Log');
  ws7.addRow(['DSM/PSO Code', 'Full Name', 'Designation', 'Region Name', 'Current Size', 'Submission Type', 'Submitted At (BST)', 'Updated At (BST)', 'Modification History']);
  const withHistory = master.filter((e) => e.size || byEmp.has(e.id));
  withHistory.forEach((e) => {
    const hist = (byEmp.get(e.id) || []).map(describe).join('\n');
    const row = ws7.addRow([e.employee_code, e.full_name, e.designation, e.region_name, e.size || '', statusLabel(e.submission_status) || (e.size ? '' : 'Pending'), excelBST(e.submitted_at), excelBST(e.size_updated_at), hist]);
    row.getCell(9).alignment = { wrapText: true, vertical: 'top' };
  });
  styleSheet(ws7, { widths: [16, 28, 14, 22, 12, 22, 20, 20, 70], textCols: [1] });

  return { wb, counts: { active: active.length, submitted: submitted.length, pending: pending.length } };
}

export async function exportProcurementWorkbook(data) {
  const { wb, counts } = await buildProcurementWorkbook(data);
  await saveWorkbook(wb, 'Furoclav_Tshirt_Size_2026.xlsx');
  return counts;
}

// ------------------------------------------------------------------ generic + new reports
/** sheets: [{ name, header: [], rows: [[]], widths: [], textCols: [] }] */
export async function buildSheets(sheets, ExcelJSArg) {
  const ExcelJS = ExcelJSArg || await loadExcel();
  const wb = newWorkbook(ExcelJS);
  for (const s of sheets) {
    const ws = wb.addWorksheet(s.name);
    ws.addRow(s.header);
    s.rows.forEach((r) => { const row = ws.addRow(r); if (s.wrapCol) row.getCell(s.wrapCol).alignment = { wrapText: true, vertical: 'top' }; });
    styleSheet(ws, { widths: s.widths || s.header.map(() => 18), textCols: s.textCols || [] });
    if (s.totalRow) styleTotal(ws.addRow(s.totalRow));
  }
  return wb;
}
export async function exportSheets(filename, sheets) {
  const wb = await buildSheets(sheets);
  return saveWorkbook(wb, filename);
}

/** Attendance / manual list: any sheet with a code column and a designation column → ['PSO:47', ...] */
export async function parseCodeListFile(file) {
  const name = (file?.name || '').toLowerCase();
  let grid = [];
  if (name.endsWith('.csv')) grid = parseCsv(await file.text());
  else {
    const ExcelJS = await loadExcel();
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await file.arrayBuffer());
    const ws = wb.worksheets[0];
    ws.eachRow({ includeEmpty: true }, (r, rn) => { const a = []; for (let c = 1; c <= ws.columnCount; c++) a.push(cellToString(r.getCell(c))); grid[rn - 1] = a; });
    grid = Array.from(grid, (r) => r || []);
  }
  for (let i = 0; i < Math.min(15, grid.length); i++) {
    const hs = (grid[i] || []).map(normHeader);
    const ci = hs.findIndex((h) => ALIASES.employee_code.includes(h));
    const di = hs.findIndex((h) => ALIASES.designation.includes(h));
    if (ci >= 0 && di >= 0) {
      return grid.slice(i + 1).map((r) => `${cleanText(r[di]).toUpperCase()}:${String(r[ci] ?? '').replace(/\s+/g, '')}`).filter((x) => /^(PSO|DSM):.+/.test(x));
    }
  }
  throw Object.assign(new Error('invalid_excel'), { code: 'invalid_excel' });
}

const pct = (a, b) => (b ? Math.round((1000 * a) / b) / 10 : 0);
const bySortRegion = (a, b) => (a.region_name || '').localeCompare(b.region_name || '') || String(a.employee_code).localeCompare(String(b.employee_code));
const photoLabel = (e) => (e.has_photo ? 'Uploaded' : 'Missing');
const sourceLabel = (s) => ({ employee: 'Employee (self-service)', admin: 'Admin upload', admin_bulk: 'Admin bulk upload' }[s] || '');

function regionRows(active) {
  const regions = [...new Set(active.map((e) => e.region_name))].sort((a, b) => a.localeCompare(b));
  return regions.map((r) => {
    const inR = active.filter((e) => e.region_name === r);
    const sz = inR.filter((e) => e.size).length, ph = inR.filter((e) => e.has_photo).length;
    return [r, inR.length, sz, inR.length - sz, pct(sz, inR.length), ph, inR.length - ph, pct(ph, inR.length)];
  });
}

/** Report 1 — Furoclav_Campaign_Master_Report_2026.xlsx */
export async function buildMasterReport({ master, winners = [] }, ExcelJSArg) {
  const active = master.filter((e) => e.is_active !== false).sort(bySortRegion);
  const win = new Map(winners.map((w) => [w.employee_id, w]));
  const tot = (f) => active.filter(f).length;
  return buildSheets([
    { name: 'Employee Master', header: ['DSM/PSO Code', 'Full Name', 'Designation', 'Region Name', 'T-shirt Size', 'T-shirt Status', 'Size Submitted At (BST)', 'Photo Status', 'Photo Uploaded At (BST)', 'Raffle Result'],
      rows: active.map((e) => [e.employee_code, e.full_name, e.designation, e.region_name, e.size || '', e.size ? 'Submitted' : 'Pending', excelBST(e.submitted_at), photoLabel(e), excelBST(e.photo_uploaded_at), win.has(e.id) ? (win.get(e.id).gift_number === 1 ? 'Winner — Grand Prize' : `Winner — Gift No. ${win.get(e.id).gift_number}`) : '']),
      widths: [16, 30, 14, 24, 12, 14, 22, 14, 22, 24], textCols: [1] },
    { name: 'Region Summary', header: ['Region', 'Total Employees', 'Size Submitted', 'Size Pending', 'Size Completion %', 'Photos Uploaded', 'Photos Missing', 'Photo Completion %'],
      rows: regionRows(active), widths: [26, 16, 16, 14, 18, 16, 16, 18],
      totalRow: ['Grand Total', active.length, tot((e) => e.size), tot((e) => !e.size), pct(tot((e) => e.size), active.length), tot((e) => e.has_photo), tot((e) => !e.has_photo), pct(tot((e) => e.has_photo), active.length)] },
    { name: 'Designation Summary', header: ['Designation', 'Total Employees', 'Size Submitted', 'Size Pending', 'Photos Uploaded', 'Photos Missing'],
      rows: ['PSO', 'DSM'].map((d) => { const x = active.filter((e) => e.designation === d); return [d, x.length, x.filter((e) => e.size).length, x.filter((e) => !e.size).length, x.filter((e) => e.has_photo).length, x.filter((e) => !e.has_photo).length]; }),
      widths: [16, 16, 16, 14, 16, 16] },
  ], ExcelJSArg);
}

/** Report 3 — Furoclav_Employee_Photo_Status_2026.xlsx (no photo URLs are exported) */
export async function buildPhotoReport({ master }, ExcelJSArg) {
  const active = master.filter((e) => e.is_active !== false).sort(bySortRegion);
  const row = (e) => [e.employee_code, e.full_name, e.designation, e.region_name, photoLabel(e), excelBST(e.photo_uploaded_at), sourceLabel(e.photo_source)];
  const head = ['DSM/PSO Code', 'Full Name', 'Designation', 'Region Name', 'Photo Status', 'Uploaded At (BST)', 'Upload Source'];
  return buildSheets([
    { name: 'Photo Status', header: head, rows: active.map(row), widths: [16, 30, 14, 24, 14, 22, 24], textCols: [1] },
    { name: 'Missing Photos', header: ['DSM/PSO Code', 'Full Name', 'Designation', 'Region Name'], rows: active.filter((e) => !e.has_photo).map((e) => [e.employee_code, e.full_name, e.designation, e.region_name]), widths: [16, 30, 14, 24], textCols: [1] },
    { name: 'Region Summary', header: ['Region', 'Total Employees', 'Photos Uploaded', 'Photos Missing', 'Completion %'],
      rows: regionRows(active).map((r) => [r[0], r[1], r[5], r[6], r[7]]), widths: [26, 16, 16, 16, 14],
      totalRow: ['Grand Total', active.length, active.filter((e) => e.has_photo).length, active.filter((e) => !e.has_photo).length, pct(active.filter((e) => e.has_photo).length, active.length)] },
  ], ExcelJSArg);
}

/** Report 4 — Furoclav_Grand_Raffle_Results_2026.xlsx */
export async function buildRaffleReport({ session, gifts, winners, participants, audit }, ExcelJSArg) {
  const g = new Map(gifts.map((x) => [x.id, x]));
  const p = (w) => w.raffle_participants || {};
  const collect = (w) => ({ collected: 'Collected', pending: 'Not yet collected' }[w.gift_collection_status] || '');
  const confirmed = winners.filter((w) => w.winner_status === 'confirmed').sort((a, b) => b.gift_number - a.gift_number);
  const label = (n) => (n === 1 ? 'Grand Prize' : `Gift No. ${n}`);
  return buildSheets([
    { name: 'Winners', header: ['Gift', 'Gift Name', 'DSM/PSO Code', 'Full Name', 'Designation', 'Region Name', 'Draw Attempt', 'Selected At (BST)', 'Confirmed At (BST)', 'Gift Collection', 'Collected At (BST)'],
      rows: confirmed.map((w) => [label(w.gift_number), g.get(w.gift_id)?.gift_name || '', p(w).employee_code_snapshot, p(w).full_name_snapshot, p(w).designation_snapshot, p(w).region_name_snapshot, w.draw_attempt, excelBST(w.selected_at), excelBST(w.confirmed_at), collect(w), excelBST(w.collected_at)]),
      widths: [14, 24, 16, 30, 14, 24, 12, 22, 22, 18, 22], textCols: [3] },
    { name: 'All Draw Attempts', header: ['Gift', 'Draw Attempt', 'DSM/PSO Code', 'Full Name', 'Designation', 'Region Name', 'Result', 'Eligible Candidates', 'Selected At (BST)', 'Voided At (BST)', 'Redraw Reason'],
      rows: [...winners].sort((a, b) => b.gift_number - a.gift_number || a.draw_attempt - b.draw_attempt).map((w) => [label(w.gift_number), w.draw_attempt, p(w).employee_code_snapshot, p(w).full_name_snapshot, p(w).designation_snapshot, p(w).region_name_snapshot, { selected: 'Selected (awaiting confirmation)', confirmed: 'Confirmed', voided: 'Voided — redrawn' }[w.winner_status], w.eligible_candidate_count, excelBST(w.selected_at), excelBST(w.voided_at), w.void_reason || '']),
      widths: [14, 12, 16, 30, 14, 24, 24, 18, 22, 22, 40], textCols: [3] },
    { name: 'Participants', header: ['DSM/PSO Code', 'Full Name', 'Designation', 'Region Name', 'Eligibility', 'Exclusion Reason'],
      rows: participants.map((x) => [x.employee_code_snapshot, x.full_name_snapshot, x.designation_snapshot, x.region_name_snapshot, x.eligibility_status === 'eligible' ? 'Eligible' : 'Excluded', x.exclusion_reason || '']),
      widths: [16, 30, 14, 24, 12, 40], textCols: [1] },
    { name: 'Session & Audit', header: ['Time (BST)', 'Action', 'Reason', 'Eligible Candidates', 'Algorithm', 'Details'],
      rows: [[excelBST(session.created_at), `Session "${session.session_name}" (${session.is_rehearsal ? 'REHEARSAL' : 'production'}) — status ${session.status}`, '', session.eligible_participant_count ?? '', '', ''],
        ...[...audit].reverse().map((a) => [excelBST(a.created_at), a.action_type.replaceAll('_', ' '), a.reason || '', a.eligible_candidate_count ?? '', a.algorithm_version || '', a.new_value ? JSON.stringify(a.new_value) : ''])],
      widths: [22, 26, 30, 18, 36, 60] },
  ], ExcelJSArg);
}

export const REPORT_FILES = {
  master: 'Furoclav_Campaign_Master_Report_2026.xlsx',
  tshirt: 'Furoclav_Tshirt_Size_2026.xlsx',
  photo: 'Furoclav_Employee_Photo_Status_2026.xlsx',
  raffle: 'Furoclav_Grand_Raffle_Results_2026.xlsx',
};
export async function saveReport(wb, filename) { return saveWorkbook(wb, filename); }
