// FULL-STACK E2E against a local Supabase emulation (real PostgreSQL schema + RLS + RPCs via
// PostgREST, the real `registration` Edge Function under Deno). Synthetic test data only.
// Run with: bash tests/local-backend/run-e2e.sh
import { test, expect, devices } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { FIX, SHOTS } from './helpers.js';
import { ANON_KEY } from './local-backend/jwt.mjs';

test.describe.configure({ mode: 'serial' });
const API = 'http://localhost:54321';
const SUPER = { email: 'super@test.invalid', password: 'Super-Pass-123!' };
const VIEWER = { email: 'viewer@test.invalid', password: 'Viewer-Pass-123!' };
const RANDOM = { email: 'random@test.invalid', password: 'Random-Pass-123!' };
const sql = (q) => execFileSync('psql', ['-h', '/tmp', '-p', '54329', '-U', 'postgres', '-d', 'furo_e2e', '-At', '-c', q]).toString().trim();
const shot = async (page, name) => { await page.evaluate(() => window.scrollTo(0, 0)); await page.waitForTimeout(1200); return page.screenshot({ path: path.join(SHOTS, `e2e-${name}.png`), fullPage: true, animations: 'disabled' }); };
const PINS = {};

const EMPLOYEES = [
  ['00123', 'Test Employee One', 'PSO', 'Test Region A'],
  ['00456', 'Test Employee Two', 'DSM', 'Test Region A'],
  ['AB-77', 'Test Employee Three', 'PSO', 'Test Region B'],
  ['PSO0004', 'Test Employee Four', 'PSO', 'Test Region B'],
  ['PSO0005', 'Test Employee Five', 'PSO', 'Test Region B'],
  ['MOB01', 'Test Mobile User', 'PSO', 'Test Region C'],
  ['DSM-C1', 'Test Employee Seven', 'DSM', 'Test Region C'],
];

async function makeXlsx(file, rows, { numericCode } = {}) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Employee Master');
  ws.addRow(['DSM/PSO Code', 'Full Name', 'Designation', 'Region Name', 'Size']);
  ws.getColumn(1).numFmt = '@';
  rows.forEach((r) => ws.addRow([r[0], r[1], r[2], r[3], r[4] || null]));
  if (numericCode) { const r = ws.addRow([789, 'Test Numeric Code', 'PSO', 'Test Region C', null]); r.getCell(1).numFmt = '00000'; }
  await wb.xlsx.writeFile(file);
  return file;
}
async function login(page, who) {
  await page.goto('#/admin/login');
  await page.getByTestId('admin-email').fill(who.email);
  await page.getByTestId('admin-password').fill(who.password);
  await page.getByTestId('admin-login-btn').click();
}
async function nav(page, label) {
  await page.getByRole('navigation', { name: 'Admin' }).first().getByRole('link', { name: label }).click();
}

test('unauthorized: wrong password and non-admin account are refused', async ({ page }) => {
  await login(page, { email: SUPER.email, password: 'wrong' });
  await expect(page.getByTestId('login-error')).toContainText('Incorrect email or password');
  await login(page, RANDOM);
  await expect(page.getByText('Unauthorized admin access').first()).toBeVisible();
  await page.goto('#/admin');
  await expect(page.getByTestId('unauthorized')).toBeVisible();
});

test('admin login, empty dashboard, template download', async ({ page }, info) => {
  await login(page, SUPER);
  await expect(page).toHaveURL(/#\/admin$/);
  await expect(page.getByTestId('kpi-total')).toHaveText('0');
  await nav(page, 'Employee Master');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByTestId('download-template').click()]);
  expect(dl.suggestedFilename()).toBe('Furoclav_Employee_Master_Template.xlsx');
  const f = info.outputPath('template.xlsx'); await dl.saveAs(f);
  const wb = new ExcelJS.Workbook(); await wb.xlsx.readFile(f);
  expect(wb.worksheets[0].getRow(1).values.slice(1)).toEqual(['DSM/PSO Code', 'Full Name', 'Designation', 'Region Name', 'Size']);
});

test('Excel import: validation errors block import; valid file previews then saves', async ({ page }, info) => {
  await login(page, SUPER);
  await nav(page, 'Employee Master');
  const bad = await makeXlsx(info.outputPath('bad.xlsx'), [...EMPLOYEES, ['00123', 'Duplicate Person', 'PSO', 'Test Region A'], ['X9', '', 'PSO', 'Test Region A'], ['X10', 'Bad Size', 'PSO', 'Test Region A', 'XS']]);
  await page.getByTestId('master-file').setInputFiles(bad);
  await expect(page.getByTestId('validation-errors')).toBeVisible();
  await expect(page.getByText('Duplicate employee records')).toBeVisible();
  await expect(page.getByText('Missing Full Name')).toBeVisible();
  await expect(page.getByText('Invalid T-shirt size "XS"')).toBeVisible();
  await expect(page.getByTestId('confirm-import')).toHaveCount(0);
  expect(sql('select count(*) from employees')).toBe('0');

  const good = await makeXlsx(info.outputPath('good.xlsx'), EMPLOYEES, { numericCode: true });
  await page.getByTestId('master-file').setInputFiles(good);
  await expect(page.getByTestId('sum-new-employees')).toHaveText('8');
  await shot(page, 'admin-import-preview');
  expect(sql('select count(*) from employees')).toBe('0');            // preview only
  await page.getByTestId('confirm-import').click();
  await expect(page.getByTestId('import-done')).toBeVisible();
  expect(sql("select string_agg(employee_code, ',' order by employee_code) from employees")).toBe('00123,00456,00789,AB-77,DSM-C1,MOB01,PSO0004,PSO0005');
});

test('generate verification PINs (downloaded once, stored hashed)', async ({ page }, info) => {
  await login(page, SUPER);
  await nav(page, 'Employee Master');
  await page.getByRole('button', { name: 'Generate PINs' }).click();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Generate & download' }).click()]);
  const f = info.outputPath('pins.xlsx'); await dl.saveAs(f);
  const wb = new ExcelJS.Workbook(); await wb.xlsx.readFile(f);
  wb.worksheets[0].eachRow((r, n) => { if (n > 1) PINS[`${r.getCell(3).text}:${r.getCell(1).text}`] = r.getCell(5).text; });
  expect(Object.keys(PINS).length).toBe(8);
  expect(PINS['PSO:00123']).toMatch(/^\d{6}$/);
  expect(sql("select count(*) from employee_verification where pin_hash like '$2%'")).toBe('8');
  expect(sql(`select count(*) from audit_logs where new_value::text like '%${PINS['PSO:00123']}%'`)).toBe('0');
});

test('employee registration (PIN mode): lookup, confirm, size, review, save, duplicate', async ({ browser }) => {
  const ctx = await browser.newContext({ baseURL: test.info().project.use.baseURL });
  const page = await ctx.newPage();
  await page.goto('#/tshirt-registration');
  await page.getByTestId('find-btn').click();
  await expect(page.getByTestId('status-role_required')).toBeVisible();      // role must be chosen first
  await page.getByTestId('role-PSO').click();
  await expect(page.getByTestId('role-PSO')).toHaveAttribute('aria-checked', 'true');
  await page.getByTestId('code-input').fill('00123');
  await page.getByTestId('find-btn').click();                             // Find My Information → PIN step
  await expect(page.getByTestId('verify-step')).toBeVisible();
  await page.getByTestId('verify-btn').click();
  await expect(page.getByTestId('status-pin_required')).toBeVisible();
  await page.getByTestId('pin-input').fill('000000');
  await page.getByTestId('verify-btn').click();
  await expect(page.getByTestId('status-verification_failed')).toBeVisible();
  await page.getByTestId('verify-back').click();
  await page.getByTestId('code-input').fill('123');                       // leading zeros matter
  await page.getByTestId('find-btn').click();
  await page.getByTestId('pin-input').fill(PINS['PSO:00123']);
  await page.getByTestId('verify-btn').click();
  await expect(page.getByTestId('status-verification_failed')).toBeVisible();
  await page.getByTestId('verify-back').click();
  await page.getByTestId('code-input').fill(' 00123 ');
  await page.getByTestId('find-btn').click();
  await page.getByTestId('pin-input').fill(PINS['PSO:00123']);
  await page.getByTestId('verify-btn').click();
  const card = page.getByTestId('employee-card');
  await expect(card).toContainText('Test Employee One');
  await expect(card).toContainText('PSO');
  await expect(card).toContainText('Test Region A');
  await expect(card.locator('input')).toHaveCount(0);                     // details are not editable
  await page.getByTestId('yes-me').click();
  await page.getByTestId('photo-skip').click();                    // photo is optional
  await page.getByTestId('review-btn').click();
  await expect(page.getByTestId('status-size_required')).toBeVisible();
  for (const s of ['S', 'M', 'L', 'XL', 'XXL', 'XXXL']) await expect(page.getByTestId(`size-${s}`)).toHaveAttribute('aria-checked', 'false');
  await page.getByTestId('size-L').click();
  await expect(page.getByTestId('size-L')).toHaveAttribute('aria-checked', 'true');
  await page.getByTestId('review-btn').click();
  const details = page.getByTestId('confirm-details');
  for (const t of ['00123', 'Test Employee One', 'PSO', 'Test Region A', 'L']) await expect(details).toContainText(t);
  await expect(page.getByTestId('go-back')).toHaveText(/Edit Information/);
  await page.getByTestId('go-back').click();                              // Edit Information → back to the details
  await expect(page.getByTestId('employee-card')).toBeVisible();
  expect(sql("select count(*) from tshirt_submissions")).toBe('0');       // nothing saved before confirmation
  await page.getByTestId('yes-me').click();
  await page.getByTestId('photo-skip').click();
  await expect(page.getByTestId('size-L')).toHaveAttribute('aria-checked', 'true');   // choice kept
  await page.getByTestId('review-btn').click();
  await page.getByTestId('confirm-submit').click();
  await expect(page.getByTestId('success')).toContainText('Thank you, Test Employee One!');
  await expect(page.getByTestId('success')).toContainText('Your T-shirt size has been successfully registered.');
  await expect(page.getByTestId('success-size')).toHaveText('L');
  await expect(page.getByTestId('success')).toContainText('Test Region A');
  await expect(page.getByTestId('success')).toContainText('See you at Cox’s Bazar on 14–15 December 2026!');
  expect(sql("select t.size||'/'||t.submission_status from tshirt_submissions t join employees e on e.id=t.employee_id where e.employee_code='00123'")).toBe('L/submitted');
  await shot(page, 'desktop-registration-success');

  // duplicate
  await page.goto('#/');
  await page.goto('#/tshirt-registration');
  await page.getByTestId('role-PSO').click();
  await page.getByTestId('code-input').fill('00123');
  await page.getByTestId('find-btn').click();
  await page.getByTestId('pin-input').fill(PINS['PSO:00123']);
  await page.getByTestId('verify-btn').click();
  await expect(page.getByTestId('already-registered')).toContainText('Your T-shirt size has already been registered.');
  await expect(page.getByTestId('already-registered')).toContainText('L');
  // Excel number-formatted code kept its leading zeros
  await page.goto('#/');
  await page.goto('#/tshirt-registration');
  await page.getByTestId('role-PSO').click();
  await page.getByTestId('code-input').fill('00789');
  await page.getByTestId('find-btn').click();
  await page.getByTestId('pin-input').fill(PINS['PSO:00789']);
  await page.getByTestId('verify-btn').click();
  await expect(page.getByTestId('employee-card')).toContainText('Test Numeric Code');
  // no client-side storage of employee data
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toMatch(/Test Employee|00123/);
  await ctx.close();
});

test('mobile (390×844) registration flow', async ({ browser }) => {
  const ctx = await browser.newContext({ ...devices['Pixel 7'], viewport: { width: 390, height: 844 }, baseURL: test.info().project.use.baseURL });
  const page = await ctx.newPage();
  await page.goto('#/tshirt-registration');
  await page.getByTestId('role-PSO').tap();
  await page.getByTestId('code-input').fill('MOB01');
  await page.getByTestId('find-btn').tap();
  await page.getByTestId('pin-input').fill(PINS['PSO:MOB01']);
  await page.getByTestId('verify-btn').tap();
  await page.getByTestId('yes-me').tap();
  await page.getByTestId('photo-skip').tap();                    // photo is optional
  await page.getByTestId('size-XXL').tap();
  await shot(page, 'mobile-size-selected');
  await page.getByTestId('review-btn').tap();
  await shot(page, 'mobile-confirm-dialog');
  await page.getByTestId('confirm-submit').tap();
  await expect(page.getByTestId('success-size')).toHaveText('XXL');
  await shot(page, 'mobile-registration-success');
  await ctx.close();
});

test('simultaneous submissions through the public API save exactly one row', async ({ request }) => {
  const calls = Array.from({ length: 12 }, (_, i) => request.post(`${API}/rest/v1/rpc/submit_tshirt_size`, {
    headers: { apikey: ANON_KEY, Authorization: `Bearer ${ANON_KEY}`, 'x-test-ip': `10.20.0.${i}` },
    data: { p_role: 'PSO', p_code: 'PSO0005', p_size: ['S', 'M', 'L', 'XL', 'XXL', 'XXXL'][i % 6], p_pin: PINS['PSO:PSO0005'] },
  }).then((r) => r.json()));
  const res = await Promise.all(calls);
  expect(res.filter((r) => r.status === 'ok').length).toBe(1);
  expect(res.filter((r) => r.status === 'duplicate').length).toBe(11);
  expect(sql("select count(*) from tshirt_submissions t join employees e on e.id=t.employee_id where e.employee_code='PSO0005'")).toBe('1');
});

test('anonymous API cannot read or modify tables directly', async ({ request }) => {
  const h = { apikey: ANON_KEY, Authorization: `Bearer ${ANON_KEY}` };
  for (const t of ['employees', 'tshirt_submissions', 'v_employee_master', 'audit_logs', 'employee_verification', 'admin_profiles']) {
    const r = await request.get(`${API}/rest/v1/${t}?select=*`, { headers: h });
    expect([401, 403]).toContain(r.status());
  }
  const del = await request.delete(`${API}/rest/v1/tshirt_submissions?id=not.is.null`, { headers: h });
  expect([401, 403]).toContain(del.status());
  const imp = await request.post(`${API}/rest/v1/rpc/admin_import_employees`, { headers: h, data: { p_rows: [], p_options: {} } });
  expect([401, 403]).toContain(imp.status());
});

test('Edge Function `registration`: lookup/submit with real client IP rate limiting', async ({ request }) => {
  const fn = (data, ip) => request.post(`${API}/functions/v1/registration`, { headers: { 'x-test-ip': ip, Origin: 'http://localhost:4174' }, data }).then((r) => r.json());
  expect((await fn({ action: 'lookup', role: 'PSO', code: 'AB-77', pin: PINS['PSO:AB-77'] }, '10.30.0.1')).employee.full_name).toBe('Test Employee Three');
  expect((await fn({ action: 'lookup', role: 'PSO', code: 'AB-77', pin: '999999' }, '10.30.0.1')).status).toBe('verification_failed');
  expect((await fn({ action: 'submit', role: 'PSO', code: 'AB-77', pin: PINS['PSO:AB-77'] }, '10.30.0.1')).status).toBe('size_required');
  expect((await fn({ action: 'submit', role: 'PSO', code: 'AB-77', pin: PINS['PSO:AB-77'], size: 'M' }, '10.30.0.1')).status).toBe('ok');
  let limited = 0;
  for (let i = 0; i < 42; i++) if ((await fn({ action: 'lookup', role: 'PSO', code: `NOPE${i}`, pin: '1234' }, '10.30.0.99')).status === 'rate_limited') limited++;
  expect(limited).toBeGreaterThanOrEqual(1);
  expect((await fn({ action: 'lookup', role: 'PSO', code: 'AB-77', pin: PINS['PSO:AB-77'] }, '10.30.0.2')).status).toBe('ok'); // other device unaffected
});

test('dashboard, reports and submissions reflect the database; admin correction is audited', async ({ page }) => {
  await login(page, SUPER);
  await expect(page.getByTestId('kpi-total')).toHaveText('8');
  await expect(page.getByTestId('kpi-submitted')).toHaveText('4');      // 00123 L, MOB01 XXL, PSO0005 one, AB-77 M
  await expect(page.getByTestId('kpi-pending')).toHaveText('4');
  await expect(page.getByTestId('kpi-dsm')).toHaveText('2');
  await expect(page.getByTestId('kpi-pso')).toHaveText('6');
  await expect(page.getByTestId('kpi-rh')).toHaveCount(0);
  await expect(page.getByTestId('kpi-pct')).toHaveText('50.0%');
  await expect(page.getByTestId('region-table')).toContainText('Test Region A');
  await shot(page, 'admin-dashboard');

  await nav(page, 'Size-wise Reports');
  await expect(page.getByTestId('size-grand-total')).toHaveText('4');
  await nav(page, 'Region-wise Reports');
  await expect(page.getByTestId('matrix-region_name')).toContainText('Test Region C');

  await nav(page, 'T-shirt Submissions');
  await page.getByTestId('filter-code').fill('00123');
  await expect(page.getByTestId('row-count')).toHaveText(/^1 of 8/);
  await page.getByTestId('edit-size-00123').click();
  await page.getByTestId('size-XL').click();
  await page.getByPlaceholder('e.g. Employee requested change by phone').fill('Employee asked by phone');
  await page.getByTestId('save-size').click();
  await expect(page.getByTestId('admin-toast')).toContainText('saved as XL');
  expect(sql("select t.size||'/'||t.submission_status from tshirt_submissions t join employees e on e.id=t.employee_id where e.employee_code='00123'")).toBe('XL/admin_corrected');
  await page.getByTestId('filter-code').fill('');
  await page.getByTestId('filter-status').selectOption('Pending');
  await expect(page.getByTestId('row-count')).toHaveText(/^4 of 8/);
  await shot(page, 'admin-submissions');

  await nav(page, 'Audit Logs');
  await expect(page.getByTestId('audit-table')).toContainText('size corrected');
  await expect(page.getByTestId('audit-table')).toContainText('size L → XL');
  await expect(page.getByTestId('audit-table')).toContainText('Employee asked by phone');
  await expect(page.getByTestId('audit-table')).toContainText('Employee (public form)');
});

test('Excel export: 7 formatted sheets from live data', async ({ page }, info) => {
  await login(page, SUPER);
  await nav(page, 'Excel Export');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-workbook').click()]);
  expect(dl.suggestedFilename()).toBe('Furoclav_Tshirt_Size_2026.xlsx');
  const f = info.outputPath('export.xlsx'); await dl.saveAs(f);
  await expect(page.getByTestId('export-ok')).toBeVisible();
  const wb = new ExcelJS.Workbook(); await wb.xlsx.readFile(f);
  expect(wb.worksheets.map((w) => w.name)).toEqual(['T-shirt Registration', 'Submitted Employees', 'Pending Employees', 'Size Summary', 'Region-wise Summary', 'Designation-wise Summary', 'Submission Log']);
  const m = wb.getWorksheet('T-shirt Registration');
  expect(m.getRow(1).values.slice(1)).toEqual(['DSM/PSO Code', 'Full Name', 'Designation', 'Region Name', 'Size']);
  expect(m.columnCount).toBe(5);
  expect(m.rowCount).toBe(9);
  const r123 = m.getRows(2, 8).find((r) => r.getCell(1).value === '00123');
  expect(typeof r123.getCell(1).value).toBe('string');
  expect(r123.getCell(5).value).toBe('XL');
  const pendingRow = m.getRows(2, 8).find((r) => r.getCell(1).value === 'PSO0004');
  expect(pendingRow.getCell(5).value ?? null).toBe(null);               // pending → blank size
  expect(m.views[0]).toMatchObject({ state: 'frozen', ySplit: 1 });
  expect(m.autoFilter).toBeTruthy();
  expect(m.getRow(1).getCell(1).fill.fgColor.argb).toBe('FF007EA7');
  expect(m.getRow(1).font.bold).toBe(true);
  const sz = wb.getWorksheet('Size Summary');
  expect(sz.getRow(8).getCell(1).value).toBe('Grand Total');
  expect(sz.getRow(8).getCell(2).value.result).toBe(4);
  expect(wb.getWorksheet('Pending Employees').rowCount).toBe(5);
  expect(wb.getWorksheet('Region-wise Summary').getRow(1).values.slice(1)).toEqual(['Region', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL', 'Total Submitted', 'Pending']);
  expect(wb.getWorksheet('Designation-wise Summary').getRow(1).values.slice(1)).toEqual(['Designation', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL', 'Total']);
  const log = wb.getWorksheet('Submission Log');
  const logText = log.getRows(2, log.rowCount - 1).map((r) => r.values.join('|')).join('\n');
  expect(logText).toMatch(/00123.*submitted L[\s\S]*L → XL \(admin\) — Employee asked by phone/);
  expect(logText).toMatch(/\d{4}-\d{2}-\d{2} \d{2}:\d{2} BST/);
  expect(sql("select count(*) from audit_logs where action_type='excel_export'")).toBe('1');
  await shot(page, 'admin-export');
});

test('settings: registration closed / code-only mode / size chart message', async ({ page, browser }) => {
  await login(page, SUPER);
  await nav(page, 'Campaign Settings');
  await page.getByTestId('toggle-registration').uncheck();
  await page.getByTestId('save-settings').click();
  await expect(page.getByTestId('settings-msg')).toHaveText('Settings saved');
  const ctx = await browser.newContext({ baseURL: test.info().project.use.baseURL });
  const pub = await ctx.newPage();
  await pub.goto('#/tshirt-registration');
  await expect(pub.getByTestId('status-registration_closed')).toBeVisible();
  await expect(pub.getByTestId('find-btn')).toBeDisabled();

  await page.getByTestId('toggle-registration').check();
  await page.getByTestId('verification-mode').selectOption('none');
  await page.getByTestId('save-settings').click();
  await expect(page.getByTestId('settings-msg')).toHaveText('Settings saved');
  await pub.goto('#/');
  await pub.goto('#/tshirt-registration');
  await pub.reload();
  await expect(pub.getByTestId('pin-input')).toHaveCount(0);
  await pub.getByTestId('role-PSO').click();
  await pub.getByTestId('code-input').fill('NOBODY1');
  await pub.getByTestId('find-btn').click();
  await expect(pub.getByTestId('status-not_found')).toContainText('Employee not found');
  await page.getByTestId('verification-mode').selectOption('pin');
  await page.getByTestId('save-settings').click();
  await expect(page.getByTestId('settings-msg')).toHaveText('Settings saved');
  expect(sql("select count(*) from audit_logs where action_type='settings_updated'")).toBe('3');
  await ctx.close();
});

test('frame management: rejects a frame without transparency, accepts a real one, restore default', async ({ page }) => {
  await login(page, SUPER);
  await nav(page, 'Campaign Assets');
  const input = page.locator('input[type=file]').first();
  await input.setInputFiles(path.join(FIX, 'opaque-frame-test.png'));
  await expect(page.getByText('Rejected: this image has no transparent area')).toBeVisible();
  await input.setInputFiles(path.join(FIX, 'profile-frame-test.webp'));
  await expect(page.getByText('Replaced and published')).toBeVisible();
  expect(sql('select profile_frame_url from campaign_settings')).toMatch(/\/storage\/v1\/object\/public\/campaign-assets\/profile-frame-/);
  await page.goto('#/profile-picture');
  await page.reload();
  await expect(page.getByTestId('upload-cta')).toBeVisible();            // frame loaded from storage + alpha verified
  await page.goto('#/admin/frames');
  await page.getByRole('button', { name: 'Restore approved default' }).click();
  await expect(page.getByText('Approved default restored')).toBeVisible();
  expect(sql('select coalesce(profile_frame_url, \'null\') from campaign_settings')).toBe('null');
});

test('viewer is read-only; logout ends the session', async ({ page }) => {
  await login(page, VIEWER);
  await nav(page, 'Employee Master');
  await expect(page.getByText('Read-only access')).toBeVisible();
  await expect(page.getByTestId('master-file')).toBeDisabled();
  await page.getByTestId('logout').click();
  await expect(page).toHaveURL(/#\/admin\/login$/);
  await page.goto('#/admin');
  await expect(page.getByTestId('unauthorized')).toBeVisible();
});


test('role-scoped codes: PSO 47 and DSM 47 are different people; RH role removed; PIN = own code', async ({ page, browser }, info) => {
  await login(page, SUPER);
  await nav(page, 'Employee Master');
  // The same code under two designations is valid in a file; the same designation + code twice is not.
  const dup = await makeXlsx(info.outputPath('dup47.xlsx'), [['47', 'Collision PSO', 'pso', 'Test Region A'], ['47', 'Collision PSO Again', 'PSO', 'Test Region A']]);
  await page.getByTestId('master-file').setInputFiles(dup);
  await expect(page.getByText('Duplicate Designation + Code in file').first()).toBeVisible();
  const badRole = await makeXlsx(info.outputPath('badrole.xlsx'), [['48', 'Nobody', 'MANAGER', 'Test Region A']]);
  await page.getByTestId('master-file').setInputFiles(badRole);
  await expect(page.getByText('Designation must be PSO or DSM')).toBeVisible();
  const rhFile = await makeXlsx(info.outputPath('rh47.xlsx'), [['47', 'Removed Role', 'RH', 'Test Region C']]);
  await page.getByTestId('master-file').setInputFiles(rhFile);
  await expect(page.getByText('Designation must be PSO or DSM (found "RH")')).toBeVisible();
  const ok = await makeXlsx(info.outputPath('both47.xlsx'), [['47', 'Collision PSO', 'pso', 'Test Region A'], ['47', 'Collision DSM', 'DSM', 'Test Region C']]);
  await page.getByTestId('master-file').setInputFiles(ok);
  await expect(page.getByTestId('sum-new-employees')).toHaveText('2');
  await page.getByTestId('confirm-import').click();
  await expect(page.getByTestId('import-done')).toBeVisible();
  expect(sql("select string_agg(designation||':'||employee_code, ',' order by designation) from employees where employee_code='47'")).toBe('DSM:47,PSO:47');

  // PIN = each person's own code (only the two people without a PIN)
  await page.getByRole('button', { name: 'Generate PINs' }).click();
  await page.getByTestId('pin-use-code').check();
  await page.getByRole('button', { name: 'Set PINs to codes' }).click();
  await expect(page.getByText('2 PIN(s) set to the employee code')).toBeVisible();
  expect(sql("select count(*) from employee_verification v join employees e on e.id=v.employee_id where e.employee_code='47' and v.pin_hash = extensions.crypt('47', v.pin_hash)")).toBe('2');
  await page.getByRole('button', { name: 'Close' }).first().click();
  await page.goto('#/admin');
  await expect(page.getByTestId('kpi-rh')).toHaveCount(0);          // RH KPI removed
  await expect(page.getByTestId('kpi-total')).toHaveText('10');

  // Public form: the role decides who the code belongs to
  const ctx = await browser.newContext({ baseURL: test.info().project.use.baseURL });
  const pub = await ctx.newPage();
  await pub.goto('#/tshirt-registration');
  await pub.getByTestId('role-PSO').click();
  await pub.getByTestId('code-input').fill('47');
  await pub.getByTestId('find-btn').click();
  await pub.getByTestId('pin-input').fill('47');
  await pub.getByTestId('verify-btn').click();
  await expect(pub.getByTestId('employee-card')).toContainText('Collision PSO');
  await pub.goto('#/'); await pub.goto('#/tshirt-registration');
  await pub.getByTestId('role-DSM').click();
  await pub.getByTestId('code-input').fill('47');
  await pub.getByTestId('find-btn').click();
  await pub.getByTestId('pin-input').fill('47');
  await pub.getByTestId('verify-btn').click();
  await expect(pub.getByTestId('employee-card')).toContainText('Collision DSM');
  await pub.goto('#/'); await pub.goto('#/tshirt-registration');
  await expect(pub.getByTestId('role-group').getByRole('radio')).toHaveCount(2);   // only PSO and DSM
  await expect(pub.getByTestId('role-RH')).toHaveCount(0);
  expect(sql("select count(*) from tshirt_submissions t join employees e on e.id=t.employee_id where e.employee_code='47'")).toBe('0');
  await ctx.close();
});

// ───────────────────────── Photos, roles and the Grand Raffle Draw ─────────────────────────
const OPERATOR = { email: 'operator@test.invalid', password: 'Operator-Pass-123!' };
const GIFTS = { email: 'gifts@test.invalid', password: 'Gifts-Pass-123!' };
const PHOTO = path.join(path.dirname(FIX), 'sample-photo.jpg');
const storageKeys = async (request) => (await (await request.get(`${API}/__test/storage`)).json()).keys;

test('employee photo: optional upload during registration, private storage, photo-only update', async ({ browser, request }) => {
  const ctx = await browser.newContext({ baseURL: test.info().project.use.baseURL });
  const page = await ctx.newPage();
  await page.goto('#/tshirt-registration');
  await page.getByTestId('role-DSM').click();
  await page.getByTestId('code-input').fill('DSM-C1');
  await page.getByTestId('find-btn').click();
  await page.getByTestId('pin-input').fill(PINS['DSM:DSM-C1']);
  await page.getByTestId('verify-btn').click();
  await page.getByTestId('yes-me').click();
  await expect(page.getByTestId('photo-step')).toBeVisible();
  await page.getByTestId('photo-input').setInputFiles(PHOTO);
  await page.getByTestId('photo-use').click();
  await page.getByTestId('size-M').click();
  await page.getByTestId('review-btn').click();
  await page.getByTestId('confirm-submit').click();
  await expect(page.getByTestId('success-size')).toHaveText('M');
  await expect(page.getByTestId('photo-saved')).toBeVisible();
  const p1 = sql("select storage_path from employee_photos p join employees e on e.id=p.employee_id where e.employee_code='DSM-C1' and p.photo_status='active'");
  expect(p1).toMatch(/^emp\/[0-9a-f-]{36}\/.+\.jpg$/);
  expect((await storageKeys(request)).some((k) => k.endsWith(p1))).toBe(true);
  // the private bucket is not publicly readable, and anon cannot list photos
  expect((await request.get(`${API}/storage/v1/object/public/employee-photos/${p1}`)).status()).not.toBe(200);
  const anon = await request.get(`${API}/rest/v1/employee_photos?select=*`, { headers: { apikey: ANON_KEY, Authorization: `Bearer ${ANON_KEY}` } });
  expect(anon.status() >= 400 || (await anon.json()).length === 0).toBe(true);
  // wrong PIN cannot upload through the edge function
  const bad = await request.post(`${API}/functions/v1/employee-photo`, { headers: { apikey: ANON_KEY, 'content-type': 'application/json' },
    data: { action: 'upload', role: 'DSM', code: 'DSM-C1', pin: '000000', image: 'AAAA', filename: 'x.jpg' } });
  expect((await bad.json()).status).not.toBe('ok');

  // photo-only update after registration
  await page.goto('#/'); await page.goto('#/tshirt-registration');
  await page.getByTestId('role-DSM').click();
  await page.getByTestId('code-input').fill('DSM-C1');
  await page.getByTestId('find-btn').click();
  await page.getByTestId('pin-input').fill(PINS['DSM:DSM-C1']);
  await page.getByTestId('verify-btn').click();
  await expect(page.getByTestId('already-registered')).toBeVisible();
  await expect(page.getByTestId('photo-on-file')).toContainText('on file');
  await page.getByTestId('update-photo-only').click();
  await expect(page.getByTestId('photo-existing')).toBeVisible();            // short-lived signed URL works
  await page.getByTestId('photo-input').setInputFiles(PHOTO);
  await page.getByTestId('photo-use').click();
  await page.getByTestId('confirm-submit').click();
  await expect(page.getByTestId('success')).toContainText('Your photograph has been successfully saved.');
  expect(sql("select string_agg(p.photo_status, ',' order by p.created_at) from employee_photos p join employees e on e.id=p.employee_id where e.employee_code='DSM-C1'")).toBe('replaced,active');
  const keys = await storageKeys(request);
  expect(keys.some((k) => k.endsWith(p1))).toBe(false);                   // replaced object deleted
  expect(sql("select size from tshirt_submissions t join employees e on e.id=t.employee_id where e.employee_code='DSM-C1'")).toBe('M');
  expect(sql("select count(*) from information_schema.columns where table_schema='public' and column_name ilike '%consent%'")).toBe('0');
  await ctx.close();
});

test('admin photos: single upload and bulk ZIP with ambiguous / unmatched files', async ({ page }, info) => {
  const JSZip = (await import('jszip')).default;
  await login(page, SUPER);
  await nav(page, 'Employee Photos');
  await page.getByTestId('photo-upload-PSO-00123').setInputFiles(PHOTO);
  await expect(page.getByTestId('photos-msg')).toContainText('Photo saved for Test Employee One');
  const zip = new JSZip();
  const img = readFileSync(PHOTO);
  for (const n of ['PSO_AB-77.jpg', 'photos/DSM_00456.JPG', '47.jpg', 'ZZZ999.jpg', 'readme.txt']) zip.file(n, n.endsWith('.txt') ? 'hi' : img);
  const zf = info.outputPath('photos.zip');
  (await import('node:fs')).writeFileSync(zf, await zip.generateAsync({ type: 'nodebuffer' }));
  await page.getByTestId('bulk-input').setInputFiles(zf);
  await expect(page.getByTestId('bulk-summary')).toHaveText('Matched 2 · Ambiguous 1 · Unmatched 1 · Duplicates 0 · Invalid 1');
  await page.getByTestId('bulk-confirm').click();
  await expect(page.getByTestId('photos-msg')).toContainText('Bulk upload finished: 2 uploaded');
  expect(sql("select count(*) from employee_photos where photo_status='active' and upload_source='admin_bulk'")).toBe('2');
  expect(sql("select count(*) from employee_photos p join employees e on e.id=p.employee_id where e.employee_code='47'")).toBe('0');
  await page.getByTestId('photo-filter').selectOption('missing');
  await expect(page.getByTestId('photo-row-PSO-00123')).toHaveCount(0);
  await page.goto('#/admin');
  await expect(page.getByTestId('kpi-photos')).toHaveText('4');
  // viewer cannot upload (UI hidden, database refuses)
  await page.getByTestId('logout').click();
  await expect(page).toHaveURL(/#\/admin\/login$/);
  await login(page, VIEWER);
  await nav(page, 'Employee Photos');
  await expect(page.getByTestId('photo-upload-PSO-00123')).toHaveCount(0);
});

test('Grand Raffle rehearsal: draw, presentation sync, redraw, confirm, final, cards, gift collection, reset', async ({ page, request }, info) => {
  test.setTimeout(300_000);
  // public status page before anything is live
  await page.goto('#/raffle');
  await expect(page.getByTestId('raffle-status')).toContainText(/Coming Soon/i);

  await login(page, OPERATOR);
  await nav(page, 'Grand Raffle Draw');
  await page.getByTestId('new-rehearsal').click();
  await page.getByTestId('session-name').fill('E2E Rehearsal');
  await page.getByTestId('session-gifts').fill('3');
  await page.getByTestId('create-session').click();
  await expect(page.getByTestId('session-status')).toHaveText('draft');
  const sid = page.url().split('/').pop();
  await page.getByTestId('tab-control').click();
  await page.getByTestId('start-session').click();
  await expect(page.getByTestId('session-status')).toHaveText('live');
  await page.getByTestId('anim-select').selectOption('3');
  expect(sql(`select count(*)||'/'||sum(is_fictional::int) from raffle_participants where session_id='${sid}'`)).toBe('40/40');

  // presentation screen (same admin session) follows the control panel
  const pres = await page.context().newPage();
  await pres.goto(`#/raffle/presentation/${sid}`);
  await pres.getByTestId('start-presentation').click();
  await expect(pres.getByTestId('rehearsal-badge')).toBeVisible();
  await expect(pres.getByTestId('presentation')).toHaveAttribute('data-stage', 'session_open', { timeout: 15_000 });

  // Gift No. 3: announce, draw, redraw (absent), draw again, confirm
  await page.getByTestId('announce-btn').click();
  await expect(pres.getByTestId('presentation')).toHaveAttribute('data-stage', 'announce', { timeout: 15_000 });
  await page.getByTestId('draw-btn').click();
  await expect(page.getByTestId('selected-winner')).toBeVisible();
  await expect(pres.getByTestId('presentation')).toHaveAttribute('data-stage', 'draw', { timeout: 15_000 });
  await expect(pres.getByTestId('screen-rolling')).toBeVisible({ timeout: 15_000 });
  const first = (await page.getByTestId('control-winner-name').textContent()).trim();
  await expect(pres.getByTestId('winner-name')).toHaveText(first, { timeout: 30_000 });
  await shot(pres, 'raffle-presentation-winner');
  await page.getByTestId('redraw-btn').click();
  await page.getByTestId('reason-absent').check();
  await page.getByTestId('redraw-explanation').fill('Not present in the hall');
  await page.getByTestId('confirm-redraw').click();
  await expect(pres.getByTestId('screen-redraw')).toBeVisible({ timeout: 15_000 });
  await page.getByTestId('draw-btn').click();
  await expect(page.getByTestId('selected-winner')).toContainText('attempt 2');
  const second = (await page.getByTestId('control-winner-name').textContent()).trim();
  expect(second).not.toBe(first);                                          // voided person cannot win again
  await page.getByTestId('confirm-winner').click();
  await expect(pres.getByTestId('winner-confirmed')).toBeVisible({ timeout: 30_000 });

  // Gifts 2 and 1 (top-3 and grand-prize reveals)
  for (const n of [2, 1]) {
    await page.getByTestId('draw-btn').click();
    await expect(page.getByTestId('selected-winner')).toBeVisible();
    const name = (await page.getByTestId('control-winner-name').textContent()).trim();
    await expect(pres.getByTestId('winner-name')).toHaveText(name, { timeout: 40_000 });
    await page.getByTestId('confirm-winner').click();
    await expect(page.getByTestId('last-confirmed')).toContainText(name);
    expect(sql(`select status from raffle_gifts where session_id='${sid}' and gift_number=${n}`)).toBe('completed');
  }
  expect(sql(`select count(distinct participant_id) from raffle_winners where session_id='${sid}'`)).toBe('4');
  expect(sql(`select count(*) from raffle_winners where session_id='${sid}' and winner_status='voided' and void_reason like 'absent%'`)).toBe('1');
  await page.getByTestId('final-btn').click();
  await expect(pres.getByTestId('final-title')).toHaveText('3 GIFTS. 3 LUCKY STARS.', { timeout: 15_000 });
  await shot(pres, 'raffle-presentation-final');
  await page.getByTestId('complete-btn').click();
  await expect(page.getByTestId('session-status')).toHaveText('completed');

  // winners tab: card download + Excel report
  await page.getByTestId('tab-winners').click();
  await expect(page.getByTestId('winner-gallery').locator('[data-testid^="winner-card-"]')).toHaveCount(3);
  const [card] = await Promise.all([page.waitForEvent('download'), page.getByTestId('card-1-landscape-png').click()]);
  expect(card.suggestedFilename()).toBe("Furoclav_Lucky_Winner_Gift_1_landscape.png");
  const cf = info.outputPath('card.png'); await card.saveAs(cf);
  const png = readFileSync(cf); expect(png.readUInt32BE(16)).toBe(1920); expect(png.readUInt32BE(20)).toBe(1080);
  const [rep] = await Promise.all([page.waitForEvent('download'), page.getByTestId('raffle-report').click()]);
  expect(rep.suggestedFilename()).toBe("Furoclav_Raffle_Draw_Winners_2026_REHEARSAL.xlsx");
  const rf = info.outputPath('raffle.xlsx'); await rep.saveAs(rf);
  const wb = new ExcelJS.Workbook(); await wb.xlsx.readFile(rf);
  expect(wb.worksheets.map((w) => w.name)).toEqual(['Winners', 'Eligible Participants', 'Gift Summary', 'Region-wise Winners', 'Designation-wise Winners', 'Gift Collection', 'Draw Audit Log']);
  expect(wb.getWorksheet('Winners').rowCount).toBe(4);
  expect(wb.getWorksheet('Gift Summary').getRow(2).getCell(6).value).toBe(2);     // Gift No. 3 drawn twice (1 redraw)
  await pres.close();

  // gift coordinator marks collection but cannot draw
  await page.getByTestId('logout').click();
  await expect(page).toHaveURL(/#\/admin\/login$/);
  await login(page, GIFTS);
  await nav(page, 'Gift Collection');
  await page.getByTestId('show-rehearsal').check();
  await page.getByTestId('gift-toggle-1').click();
  await expect(page.getByTestId('gift-table')).toContainText('Collected');
  expect(sql(`select gift_collection_status from raffle_winners where session_id='${sid}' and gift_number=1 and winner_status='confirmed'`)).toBe('collected');
  await page.goto(`#/admin/raffle/${sid}`);
  await expect(page.getByText('View only')).toBeVisible();
  await expect(page.getByTestId('draw-btn')).toHaveCount(0);

  // operator resets the rehearsal
  await page.getByTestId('logout').click();
  await expect(page).toHaveURL(/#\/admin\/login$/);
  await login(page, OPERATOR);
  await nav(page, 'Grand Raffle Draw');
  await page.getByTestId('reset-rehearsal').click();
  await page.getByTestId('confirm-reset-rehearsal').click();
  await expect(page.getByTestId('raffle-msg')).toContainText('Rehearsal data reset (1 session(s) removed)');
  expect(sql('select count(*) from raffle_sessions')).toBe('0');
  expect(sql('select count(*) from raffle_participants')).toBe('0');
});

test('raffle permissions: viewer can open the presentation but not draw; anon gets status only', async ({ page, request }) => {
  await login(page, VIEWER);
  await nav(page, 'Grand Raffle Draw');
  await expect(page.getByTestId('new-session')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Users & Roles' })).toHaveCount(0);
  await page.goto('#/raffle/live');
  await expect(page.getByText('No raffle session is running yet.')).toBeVisible();
  // anon: public status RPC only, no raffle tables
  const h = { apikey: ANON_KEY, Authorization: `Bearer ${ANON_KEY}`, 'content-type': 'application/json' };
  const st = await request.post(`${API}/rest/v1/rpc/public_raffle_status`, { headers: h, data: {} });
  expect(st.status()).toBe(200);
  expect(JSON.stringify(await st.json())).not.toMatch(/full_name|employee_code/);
  for (const t of ['raffle_sessions', 'raffle_participants', 'raffle_winners', 'raffle_live_state']) {
    const r = await request.get(`${API}/rest/v1/${t}?select=*`, { headers: h });
    expect(r.status() >= 400 || (await r.json()).length === 0).toBe(true);
  }
  const d = await request.post(`${API}/rest/v1/rpc/raffle_create_session`, { headers: h, data: { p_name: 'x', p_total_gifts: 1, p_is_rehearsal: true, p_rules: null } });
  expect(d.status()).toBeGreaterThanOrEqual(400);
});

// ───────────────────────── Section 33 — the four Excel reports (exact filenames / sheets / headers) ─────────────────────────
const R_TSHIRT = ['T-shirt Registration', 'Submitted Employees', 'Pending Employees', 'Size Summary', 'Region-wise Summary', 'Designation-wise Summary', 'Submission Log'];
const R_RAFFLE = ['Winners', 'Eligible Participants', 'Gift Summary', 'Region-wise Winners', 'Designation-wise Winners', 'Gift Collection', 'Draw Audit Log'];
const R_MASTER = ['Employee Master', 'T-shirt Submissions', 'Pending T-shirt Submissions', 'T-shirt Size Summary', 'Region-wise T-shirt Summary', 'Employee Photo Status',
  'Raffle Participants', 'Raffle Winners', 'Gift Collection', 'Campaign Summary', 'Audit Logs'];
const FIVE = ['DSM/PSO Code', 'Full Name', 'Designation', 'Region Name', 'Size'];
const WIN_HEAD = ['Gift No.', 'Gift Name', 'DSM/PSO Code', 'Full Name', 'Designation', 'Region Name', 'Photo Status', 'Draw Time', 'Winner Status', 'Collection Status'];
const PHOTO_HEAD = ['DSM/PSO Code', 'Full Name', 'Designation', 'Region Name', 'Photo Status', 'Upload Date'];
const head = (ws) => ws.getRow(1).values.slice(1);
const saveDl = async (page, testId, info, name) => {
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByTestId(testId).click()]);
  const f = info.outputPath(name); await dl.saveAs(f);
  const wb = new ExcelJS.Workbook(); await wb.xlsx.readFile(f);
  return { filename: dl.suggestedFilename(), wb, f };
};

test('Section 33 reports: exact filenames, sheet lists and primary columns (real production raffle on LOCAL stack)', async ({ page }, info) => {
  test.setTimeout(300_000);
  await login(page, OPERATOR);
  await nav(page, 'Grand Raffle Draw');
  await page.getByTestId('new-session').click();
  await page.getByTestId('session-name').fill('E2E Production Report Session');
  await page.getByTestId('session-gifts').fill('3');
  await page.getByTestId('create-session').click();
  await expect(page.getByTestId('session-status')).toHaveText('draft');
  const sid = page.url().split('/').pop();
  expect(sql(`select is_rehearsal from raffle_sessions where id='${sid}'`)).toBe('f');
  await page.getByTestId('tab-control').click();
  await page.getByTestId('start-session').click();
  await expect(page.getByTestId('session-status')).toHaveText('live');
  for (const n of [3, 2, 1]) {
    await page.getByTestId('draw-btn').click();
    await expect(page.getByTestId('selected-winner')).toBeVisible();
    await page.getByTestId('confirm-winner').click();
    await expect(page.getByTestId('last-confirmed')).toBeVisible();
  }
  await page.getByTestId('complete-btn').click();
  await expect(page.getByTestId('session-status')).toHaveText('completed');

  await nav(page, 'Reports (Excel)');
  await expect(page.getByTestId('report-session')).toBeVisible();
  const t = await saveDl(page, 'report-tshirt', info, 'r01.xlsx');
  const p = await saveDl(page, 'report-photo', info, 'r02.xlsx');
  const r = await saveDl(page, 'report-raffle', info, 'r03.xlsx');
  const m = await saveDl(page, 'report-master', info, 'r04.xlsx');
  expect([t.filename, p.filename, r.filename, m.filename]).toEqual([
    'Furoclav_Tshirt_Size_2026.xlsx', 'Furoclav_Employee_Photo_Status_2026.xlsx', 'Furoclav_Raffle_Draw_Winners_2026.xlsx', 'Furoclav_Celebration_2026_Master_Report.xlsx']);
  expect(t.wb.worksheets.map((w) => w.name)).toEqual(R_TSHIRT);
  expect(p.wb.worksheets.map((w) => w.name)).toEqual(['Photo Status']);
  expect(r.wb.worksheets.map((w) => w.name)).toEqual(R_RAFFLE);
  expect(m.wb.worksheets.map((w) => w.name)).toEqual(R_MASTER);

  const prim = t.wb.getWorksheet('T-shirt Registration');
  expect(head(prim)).toEqual(FIVE);
  expect(prim.columnCount).toBe(5);
  expect(prim.rowCount - 1).toBe(Number(sql('select count(*) from employees where is_active')));     // every employee
  expect(head(p.wb.worksheets[0])).toEqual(PHOTO_HEAD);
  expect(head(r.wb.getWorksheet('Winners'))).toEqual(WIN_HEAD);
  expect(head(m.wb.getWorksheet('Employee Photo Status'))).toEqual(PHOTO_HEAD);
  expect(head(m.wb.getWorksheet('Raffle Winners'))).toEqual(WIN_HEAD);
  const rw = r.wb.getWorksheet('Winners');
  expect(rw.rowCount - 1).toBe(3);                                                                   // one row per gift (3..1)
  expect([rw.getCell('A2').value, rw.getCell('A4').value]).toEqual([3, 1]);
  expect(rw.getCell('I2').value).toBe('Confirmed');
  expect(rw.getCell('H2').value).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);                          // BST text timestamp
  for (const wb of [t.wb, p.wb, r.wb, m.wb]) {
    for (const ws of wb.worksheets) {
      expect(ws.getRow(1).font.bold, ws.name).toBe(true);
      expect(ws.getRow(1).getCell(1).fill.fgColor.argb, ws.name).toBe('FF007EA7');
      expect(ws.views[0], ws.name).toMatchObject({ state: 'frozen', ySplit: 1 });
    }
  }
  const allText = [t.wb, p.wb, r.wb, m.wb].flatMap((wb) => wb.worksheets.flatMap((ws) => { const a = []; ws.eachRow((row) => a.push(row.values.join('|'))); return a; })).join('\n');
  expect(allText).not.toMatch(/consent|employee-photos\/|storage\/v1|token|password|https?:\/\//i);
});

test('Default gift names: new session is prefilled from the stored list (LOCAL stack)', async ({ page }) => {
  await login(page, OPERATOR);
  await nav(page, 'Grand Raffle Draw');
  await expect(page.getByTestId('default-gift-1')).toHaveValue('Android mobile');
  await expect(page.getByTestId('default-gift-15')).toHaveValue("Women's 3-piece");
  await expect(page.getByTestId('default-gift-12')).toHaveValue('Shirt + Pant Pices');
  await page.getByTestId('new-session').click();
  await page.getByTestId('session-name').fill('E2E Default Gifts');
  await page.getByTestId('create-session').click();
  await expect(page.getByTestId('session-status')).toHaveText('draft');
  await page.getByTestId('tab-gifts').click();
  await expect(page.getByTestId('gift-name-1')).toHaveValue('Android mobile');
  await expect(page.getByTestId('gift-name-2')).toHaveValue('Wrist watch');
  await expect(page.getByTestId('gift-name-7')).toHaveValue('Gold Nosepain');
  await expect(page.getByTestId('gift-name-15')).toHaveValue("Women's 3-piece");
});
