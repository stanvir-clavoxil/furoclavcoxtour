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

  // 01 Primary sheet — T-shirt Registration (exactly 5 columns)
  const ws1 = wb.addWorksheet('T-shirt Registration');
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
    const lastData = ws.rowCount;
    if (s.totalRow) styleTotal(ws.addRow(s.totalRow));
    if (s.filter === false) ws.autoFilter = undefined;
    else ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: Math.max(1, lastData), column: s.header.length } };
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


// Audit "Details": readable "field: value" text. Internal ids, URLs/paths, hashes and secrets are dropped.
const HIDDEN_KEY = /(^id$|_id$|hash|token|secret|password|pin|_url$|^path$|_path$)/i;
function auditDetails(v) {
  if (v == null) return '';
  if (typeof v !== 'object') return String(v);
  const parts = [];
  for (const [k, val] of Object.entries(v)) {
    if (HIDDEN_KEY.test(k)) continue;
    let t = val == null ? '' : typeof val === 'object' ? JSON.stringify(val) : String(val);
    if (/https?:\/\/|storage\/v1/i.test(t)) t = '(file)';
    parts.push(`${k.replace(/^_/, '').replaceAll('_', ' ')}: ${t}`);
  }
  return parts.join('; ').slice(0, 1000);
}

// ═══════════════════════ Section 33 — the four Excel reports ═══════════════════════
const CODE_HEAD = ['DSM/PSO Code', 'Full Name', 'Designation', 'Region Name'];
const SIZE_ROWS = ['S', 'M', 'L', 'XL', 'XXL', 'XXXL'];
const uploadDate = (v) => excelBST(v);                  // 'YYYY-MM-DD HH:MM' BST
const giftNo = (n) => n;
const byGiftDesc = (a, b) => b.gift_number - a.gift_number || (a.draw_attempt || 0) - (b.draw_attempt || 0);
const winnerStatusLabel = (w) => ({ selected: 'Selected — awaiting confirmation', confirmed: 'Confirmed', voided: 'Voided (redrawn)' }[w.winner_status] || w.winner_status || '');
const collectionLabel = (w) => ({ collected: 'Collected', pending: 'Pending Collection', not_applicable: '' }[w.gift_collection_status] || '');
const snap = (w) => w.raffle_participants || {};
const winnerPhoto = (w, photoIds) => {
  if (w.photo_path) return 'Uploaded';
  const id = w.employee_id || snap(w).employee_id;
  return id && photoIds.has(id) ? 'Uploaded' : 'Missing';
};
const groupCount = (list, key) => {
  const m = new Map();
  list.forEach((x) => { const k = key(x) || ''; m.set(k, (m.get(k) || 0) + 1); });
  return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
};

// Shared T-shirt sheet bodies -------------------------------------------------
function sizeSummarySheet(active) {
  const sub = active.filter((e) => e.size);
  return { header: ['Size', 'Total Quantity'], rows: SIZE_ROWS.map((s) => [s, sub.filter((e) => e.size === s).length]),
    totalRow: ['Grand Total', sub.length], widths: [16, 16] };
}
function regionTshirtSheet(active) {
  const regions = [...new Set(active.map((e) => e.region_name))].sort((a, b) => (a || '').localeCompare(b || ''));
  const rows = regions.map((r) => {
    const inR = active.filter((e) => e.region_name === r);
    const sub = inR.filter((e) => e.size);
    return [r, inR.length, ...SIZE_ROWS.map((s) => sub.filter((e) => e.size === s).length), sub.length, inR.length - sub.length, pct(sub.length, inR.length)];
  });
  const sub = active.filter((e) => e.size);
  return { header: ['Region Name', 'Total Employees', ...SIZE_ROWS, 'Total Submitted', 'Pending', 'Completion %'], rows,
    totalRow: ['Grand Total', active.length, ...SIZE_ROWS.map((s) => sub.filter((e) => e.size === s).length), sub.length, active.length - sub.length, pct(sub.length, active.length)],
    widths: [26, 16, 8, 8, 8, 8, 8, 8, 16, 10, 14] };
}
function photoStatusRows(active) {
  return active.map((e) => [e.employee_code, e.full_name, e.designation, e.region_name, photoLabel(e), uploadDate(e.photo_uploaded_at)]);
}

// Raffle sheet bodies ----------------------------------------------------------
function raffleParts(session, gifts, winners, participants, photoIds) {
  const g = new Map(gifts.map((x) => [x.id, x]));
  const giftName = (w) => g.get(w.gift_id)?.gift_name || (w.gift_number === 1 ? 'Grand Prize' : `Gift No. ${w.gift_number}`);
  const confirmed = winners.filter((w) => w.winner_status === 'confirmed').sort(byGiftDesc);
  const giftNumbers = gifts.length ? gifts.map((x) => x.gift_number).sort((a, b) => b - a)
    : Array.from({ length: session?.total_gifts || 0 }, (_, i) => (session.total_gifts - i));
  // primary: one row per gift; the current (selected/confirmed) winner, else blank
  const primary = giftNumbers.map((n) => {
    const w = winners.find((x) => x.gift_number === n && x.winner_status !== 'voided');
    const gf = gifts.find((x) => x.gift_number === n);
    const name = gf?.gift_name || (n === 1 ? 'Grand Prize' : `Gift No. ${n}`);
    if (!w) return [giftNo(n), name, '', '', '', '', '', '', '', ''];
    const p = snap(w);
    return [giftNo(n), name, p.employee_code_snapshot, p.full_name_snapshot, p.designation_snapshot, p.region_name_snapshot,
      winnerPhoto(w, photoIds), excelBST(w.selected_at), winnerStatusLabel(w), collectionLabel(w)];
  });
  const winnerHead = ['Gift No.', 'Gift Name', 'DSM/PSO Code', 'Full Name', 'Designation', 'Region Name', 'Photo Status', 'Draw Time', 'Winner Status', 'Collection Status'];
  const collectionRows = confirmed.map((w) => {
    const p = snap(w);
    return [giftNo(w.gift_number), giftName(w), p.employee_code_snapshot, p.full_name_snapshot, p.designation_snapshot, p.region_name_snapshot, collectionLabel(w), excelBST(w.collected_at)];
  });
  const collectionHead = ['Gift No.', 'Gift Name', ...CODE_HEAD, 'Collection Status', 'Collected At (BST)'];
  return { g, giftName, confirmed, primary, winnerHead, collectionRows, collectionHead };
}

/** Report 02 — Furoclav_Employee_Photo_Status_2026.xlsx */
export async function buildPhotoReport({ master }, ExcelJSArg) {
  const active = master.filter((e) => e.is_active !== false).sort(bySortRegion);
  return buildSheets([
    { name: 'Photo Status', header: [...CODE_HEAD, 'Photo Status', 'Upload Date'], rows: photoStatusRows(active), widths: [16, 30, 14, 24, 14, 20], textCols: [1] },
  ], ExcelJSArg);
}

/** Report 03 — Furoclav_Raffle_Draw_Winners_2026.xlsx
 *  raffle = { session, gifts, winners, participants, audit } (null when no session exists) */
export async function buildRaffleReport({ raffle }, ExcelJSArg) {
  const ExcelJS = ExcelJSArg || await loadExcel();
  if (!raffle || !raffle.session) {
    return buildSheets([{ name: 'Winners', header: ['Gift No.', 'Gift Name', ...CODE_HEAD, 'Photo Status', 'Draw Time', 'Winner Status', 'Collection Status'],
      rows: [['', '', '', '', '', '', '', '', 'No raffle session yet', '']], widths: [20, 22, 16, 30, 14, 24, 14, 20, 30, 20] }], ExcelJS);
  }
  const { session, gifts = [], winners = [], participants = [], audit = [], photoIds = new Set() } = raffle;
  const R = raffleParts(session, gifts, winners, participants, photoIds);
  const eligible = participants.filter((p) => p.eligibility_status !== 'excluded');
  return buildSheets([
    { name: 'Winners', header: R.winnerHead, rows: R.primary, widths: [20, 22, 16, 30, 14, 24, 14, 20, 30, 20], textCols: [3] },
    { name: 'Eligible Participants', header: [...CODE_HEAD, 'Eligibility', 'Exclusion Reason', 'Attendance'],
      rows: participants.map((p) => [p.employee_code_snapshot, p.full_name_snapshot, p.designation_snapshot, p.region_name_snapshot,
        p.eligibility_status === 'excluded' ? 'Excluded' : 'Eligible', p.exclusion_reason || '',
        p.attendance_status && p.attendance_status !== 'not_tracked' ? p.attendance_status : '']),
      totalRow: [`Total: ${participants.length} · Eligible: ${eligible.length} · Excluded: ${participants.length - eligible.length}`],
      widths: [16, 30, 14, 24, 12, 30, 14], textCols: [1] },
    { name: 'Gift Summary', header: ['Gift No.', 'Gift Name', 'Gift Status', 'Winner', 'Winner Status', 'Draw Attempts', 'Collection Status'],
      rows: [...gifts].sort((a, b) => b.gift_number - a.gift_number).map((gf) => {
        const cur = winners.find((w) => w.gift_number === gf.gift_number && w.winner_status !== 'voided');
        const attempts = winners.filter((w) => w.gift_number === gf.gift_number).length;
        return [giftNo(gf.gift_number), gf.gift_name, { pending: 'Pending', selected: 'Drawn — awaiting confirmation', completed: 'Completed' }[gf.status] || gf.status,
          cur ? snap(cur).full_name_snapshot : '', cur ? winnerStatusLabel(cur) : '', attempts, cur && cur.winner_status === 'confirmed' ? collectionLabel(cur) : ''];
      }), widths: [20, 22, 28, 30, 30, 14, 20] },
    { name: 'Region-wise Winners', header: ['Region Name', 'Winners'], rows: groupCount(R.confirmed, (w) => snap(w).region_name_snapshot),
      totalRow: ['Grand Total', R.confirmed.length], widths: [26, 12] },
    { name: 'Designation-wise Winners', header: ['Designation', 'Winners'], rows: groupCount(R.confirmed, (w) => snap(w).designation_snapshot),
      totalRow: ['Grand Total', R.confirmed.length], widths: [18, 12] },
    { name: 'Gift Collection', header: R.collectionHead, rows: R.collectionRows,
      totalRow: [`Total confirmed winners: ${R.confirmed.length} · Collected: ${R.confirmed.filter((w) => w.gift_collection_status === 'collected').length} · Pending Collection: ${R.confirmed.filter((w) => w.gift_collection_status !== 'collected').length}`], widths: [20, 22, 16, 30, 14, 24, 20, 22], textCols: [3] },
    { name: 'Draw Audit Log', header: ['Time (BST)', 'Action', 'Gift No.', 'Reason', 'Eligible Candidates', 'Algorithm', 'Details'],
      rows: [[excelBST(session.created_at), `Session "${session.session_name}" (${session.is_rehearsal ? 'REHEARSAL' : 'production'}) — status ${session.status}`, '', '', session.eligible_participant_count ?? '', '', ''],
        ...[...audit].sort((a, b) => new Date(a.created_at) - new Date(b.created_at)).map((a) => [excelBST(a.created_at), String(a.action_type || '').replaceAll('_', ' '),
          a.gift_id ? (R.g.get(a.gift_id)?.gift_number ?? '') : '', a.reason || '', a.eligible_candidate_count ?? a.candidate_count ?? '', a.algorithm_version || '',
          auditDetails(a.new_value)])],
      widths: [20, 30, 20, 30, 18, 36, 60] },
  ], ExcelJS);
}

/** Report 04 — Furoclav_Celebration_2026_Master_Report.xlsx
 *  audit = all audit_logs rows; raffleAudit = raffle_audit_logs of the chosen session */
export async function buildMasterReport({ master, raffle = null, audit = [], admins = [] }, ExcelJSArg) {
  const active = master.filter((e) => e.is_active !== false).sort(bySortRegion);
  const submitted = active.filter((e) => e.size);
  const pending = active.filter((e) => !e.size);
  const withPhoto = active.filter((e) => e.has_photo);
  const empById = new Map(master.map((e) => [e.id, e]));
  const adminById = new Map(admins.map((a) => [a.user_id, a.full_name || a.email || '']));
  const has = !!(raffle && raffle.session);
  const session = has ? raffle.session : null;
  const photoIds = new Set(withPhoto.map((e) => e.id));
  const R = raffleParts(session, has ? raffle.gifts || [] : [], has ? raffle.winners || [] : [], has ? raffle.participants || [] : [], photoIds);
  const participants = has ? raffle.participants || [] : [];
  const ss = sizeSummarySheet(active);
  const rt = regionTshirtSheet(active);
  const collected = R.confirmed.filter((w) => w.gift_collection_status === 'collected').length;
  const summary = [
    ['Total employees', active.length],
    ['Total PSOs', active.filter((e) => e.designation === 'PSO').length],
    ['Total DSMs', active.filter((e) => e.designation === 'DSM').length],
    ['T-shirt sizes submitted', submitted.length],
    ['Pending T-shirt submissions', pending.length],
    ['T-shirt registration completion %', pct(submitted.length, active.length)],
    ['Employees with photographs', withPhoto.length],
    ['Employees without photographs', active.length - withPhoto.length],
    ['Photograph completion %', pct(withPhoto.length, active.length)],
    ['Raffle session', has ? `${session.session_name}${session.is_rehearsal ? ' (REHEARSAL)' : ''} — ${session.status}` : 'No raffle session yet'],
    ['Eligible raffle participants', participants.filter((p) => p.eligibility_status !== 'excluded').length],
    ['Total gifts', has ? session.total_gifts : 0],
    ['Confirmed raffle winners', R.confirmed.length],
    ['Remaining gifts', has ? Math.max(0, session.total_gifts - R.confirmed.length) : 0],
    ['Gifts collected', collected],
    ['Pending gift collection', R.confirmed.length - collected],
    ['Report generated (BST)', excelBST(new Date())],
  ];
  const raffleAudit = has ? raffle.audit || [] : [];
  const auditRows = [
    ...audit.map((a) => {
      const e = empById.get(a.employee_id);
      return [excelBST(a.created_at), 'Campaign', String(a.action_type || '').replaceAll('_', ' '), e ? `${e.designation} ${e.employee_code} — ${e.full_name}` : '',
        a.actor_type === 'public' ? 'Employee' : (adminById.get(a.actor_id) || 'Admin'), '', auditDetails(a.new_value)];
    }),
    ...raffleAudit.map((a) => [excelBST(a.created_at), 'Raffle', String(a.action_type || '').replaceAll('_', ' '), '', adminById.get(a.administrator_id) || 'Admin', a.reason || '', auditDetails(a.new_value)]),
  ].sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  return buildSheets([
    { name: 'Employee Master', header: [...CODE_HEAD, 'T-shirt Size', 'Photo Status'], rows: active.map((e) => [e.employee_code, e.full_name, e.designation, e.region_name, e.size || '', photoLabel(e)]),
      widths: [16, 30, 14, 24, 12, 14], textCols: [1] },
    { name: 'T-shirt Submissions', header: [...CODE_HEAD, 'Size', 'Submitted At (BST)'],
      rows: submitted.map((e) => [e.employee_code, e.full_name, e.designation, e.region_name, e.size, excelBST(e.submitted_at)]), widths: [16, 30, 14, 24, 8, 20], textCols: [1] },
    { name: 'Pending T-shirt Submissions', header: CODE_HEAD, rows: pending.map((e) => [e.employee_code, e.full_name, e.designation, e.region_name]), widths: [16, 30, 14, 24], textCols: [1] },
    { name: 'T-shirt Size Summary', header: ss.header, rows: ss.rows, totalRow: ss.totalRow, widths: ss.widths },
    { name: 'Region-wise T-shirt Summary', ...rt },
    { name: 'Employee Photo Status', header: [...CODE_HEAD, 'Photo Status', 'Upload Date'], rows: photoStatusRows(active), widths: [16, 30, 14, 24, 14, 20], textCols: [1] },
    { name: 'Raffle Participants', header: [...CODE_HEAD, 'Eligibility', 'Exclusion Reason'],
      rows: participants.length ? participants.map((p) => [p.employee_code_snapshot, p.full_name_snapshot, p.designation_snapshot, p.region_name_snapshot,
        p.eligibility_status === 'excluded' ? 'Excluded' : 'Eligible', p.exclusion_reason || '']) : [], widths: [16, 30, 14, 24, 12, 30], textCols: [1] },
    { name: 'Raffle Winners', header: R.winnerHead, rows: has ? R.primary : [], widths: [20, 22, 16, 30, 14, 24, 14, 20, 30, 20], textCols: [3] },
    { name: 'Gift Collection', header: R.collectionHead, rows: R.collectionRows,
      totalRow: [`Total confirmed winners: ${R.confirmed.length} · Collected: ${collected} · Pending Collection: ${R.confirmed.length - collected}`], widths: [20, 22, 16, 30, 14, 24, 20, 22], textCols: [3] },
    { name: 'Campaign Summary', header: ['Metric', 'Value'], rows: summary, widths: [40, 40] },
    { name: 'Audit Logs', header: ['Time (BST)', 'Area', 'Action', 'Employee', 'Actor', 'Reason', 'Details'], rows: auditRows, widths: [20, 12, 28, 36, 22, 30, 60] },
  ], ExcelJSArg);
}

export const REPORT_FILES = {
  tshirt: 'Furoclav_Tshirt_Size_2026.xlsx',
  photo: 'Furoclav_Employee_Photo_Status_2026.xlsx',
  raffle: 'Furoclav_Raffle_Draw_Winners_2026.xlsx',
  master: 'Furoclav_Celebration_2026_Master_Report.xlsx',
};

export async function saveReport(wb, filename) { return saveWorkbook(wb, filename); }

/** Loads the raffle data for the reports: the chosen session, else the running/latest production session, else the latest session. */
export async function loadRaffleForReport(sessionId = null) {
  const svc = await import('./raffleService.js');
  const sessions = await svc.listSessions();
  if (!sessions.length) return null;
  const prod = sessions.filter((x) => !x.is_rehearsal);
  const session = (sessionId && sessions.find((x) => x.id === sessionId))
    || prod.find((x) => ['live', 'paused'].includes(x.status)) || prod.find((x) => x.status === 'completed') || prod[0] || sessions[0];
  const [gifts, winners, participants, audit] = await Promise.all([svc.getGifts(session.id), svc.getWinners(session.id), svc.getParticipants(session.id), svc.getAudit(session.id)]);
  return { session, gifts, winners, participants, audit };
}
