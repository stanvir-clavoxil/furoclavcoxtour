import { test, expect } from '@playwright/test';
import JSZip from 'jszip';
import { buildPhotosZip, photoZipPath, safeName, PHOTO_ZIP_NAME } from '../src/services/photoZipService.js';

// Mock data only — no network, no database.
const emp = (id, designation, employee_code, full_name, region_name, path) => ({ id, designation, employee_code, full_name, region_name, photo: path ? { storage_path: path } : null });
const jpeg = (tag) => new Blob([`jpeg-${tag}`], { type: 'image/jpeg' });

test('photo ZIP: file and folder naming (region folders, designation_code_name, leading zeros, unsafe characters)', () => {
  expect(PHOTO_ZIP_NAME).toBe('Furoclav_Employee_Photos_2026.zip');
  expect(photoZipPath(emp('1', 'PSO', '0047', 'Md. Rahim Uddin', 'Dhaka North'))).toBe('Furoclav_Employee_Photos_2026/Dhaka North/PSO_0047_Md. Rahim Uddin.jpg');
  expect(safeName('A/B:C*?"<>|\\D')).toBe('ABCD');
  expect(photoZipPath(emp('2', 'DSM', '0077N', 'Test/Name', ''), 'png')).toBe('Furoclav_Employee_Photos_2026/No Region/DSM_0077N_TestName.png');
});

test('photo ZIP: downloads in batches of signed URLs, retries failures, lists failed photos and adds missing_or_failed.txt', async () => {
  const people = [
    emp('a', 'PSO', '0047', 'Alpha One', 'Chattogram', 'emp/a/p.jpg'),
    emp('b', 'DSM', '13', 'Bravo Two', 'Dhaka', 'emp/b/p.png'),
    emp('c', 'PSO', '99', 'Charlie Three', 'Dhaka', 'emp/c/p.jpg'),
    emp('d', 'PSO', '100', 'No Photo', 'Dhaka', null),
  ];
  const signCalls = [];
  const sign = async (paths, seconds) => { signCalls.push([paths.length, seconds]); return Object.fromEntries(paths.map((p) => [p, `https://mock.invalid/${p}`])); };
  const attempts = {};
  const fetchImpl = async (url) => {
    attempts[url] = (attempts[url] || 0) + 1;
    if (url.endsWith('emp/b/p.png')) return attempts[url] === 1 ? { ok: false, status: 503 } : { ok: true, blob: async () => new Blob(['png-b'], { type: 'image/png' }) };
    if (url.endsWith('emp/c/p.jpg')) return { ok: false, status: 404 };
    return { ok: true, blob: async () => jpeg('a') };
  };
  const progress = [];
  const r = await buildPhotosZip(people, { sign, fetchImpl, batchSize: 2, onProgress: (p) => progress.push(`${p.phase} ${p.done}/${p.total}`) });
  expect(r.cancelled).toBe(false);
  expect(r.filename).toBe('Furoclav_Employee_Photos_2026.zip');
  expect(r.total).toBe(3);                                   // employees without a photo are not included
  expect(r.ok).toBe(2);
  expect(r.failed.map((f) => f.employee.employee_code)).toEqual(['99']);
  expect(attempts['https://mock.invalid/emp/b/p.png']).toBe(2); // retried once, then OK
  expect(attempts['https://mock.invalid/emp/c/p.jpg']).toBe(3); // 1 try + 2 retries
  expect(signCalls.every(([, s]) => s === 300)).toBe(true);
  expect(signCalls.map(([n]) => n)).toEqual([2, 1]);

  const zip = await JSZip.loadAsync(Buffer.from(await r.blob.arrayBuffer()));
  const names = Object.keys(zip.files).filter((n) => !zip.files[n].dir).sort();
  expect(names).toEqual([
    'Furoclav_Employee_Photos_2026/Chattogram/PSO_0047_Alpha One.jpg',
    'Furoclav_Employee_Photos_2026/Dhaka/DSM_13_Bravo Two.png',
    'Furoclav_Employee_Photos_2026/missing_or_failed.txt',
  ]);
  expect(await zip.file('Furoclav_Employee_Photos_2026/Chattogram/PSO_0047_Alpha One.jpg').async('string')).toBe('jpeg-a');
  const txt = await zip.file('Furoclav_Employee_Photos_2026/missing_or_failed.txt').async('string');
  expect(txt).toContain('PSO 99 — Charlie Three');
  expect(progress.at(-1)).toMatch(/^packing/);
});

test('photo ZIP: all photos OK → no missing_or_failed.txt; cancel stops the build', async () => {
  const people = [emp('a', 'PSO', '1', 'Alpha', 'Dhaka', 'emp/a/p.jpg')];
  const sign = async (paths) => Object.fromEntries(paths.map((p) => [p, `https://mock.invalid/${p}`]));
  const fetchImpl = async () => ({ ok: true, blob: async () => jpeg('a') });
  const r = await buildPhotosZip(people, { sign, fetchImpl });
  const zip = await JSZip.loadAsync(Buffer.from(await r.blob.arrayBuffer()));
  expect(Object.keys(zip.files).some((n) => n.endsWith('missing_or_failed.txt'))).toBe(false);
  expect(r.failed).toHaveLength(0);

  const ctrl = new AbortController();
  ctrl.abort();
  const c = await buildPhotosZip(people, { sign, fetchImpl, signal: ctrl.signal });
  expect(c.cancelled).toBe(true);
});
