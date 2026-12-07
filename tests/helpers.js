import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';

export const FIX = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'generated');
export const SHOTS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'qa-shots');

// Serve synthetic test frames in place of the approved assets (png or webp paths).
export async function useTestFrames(page, { profile = 'profile-frame-test.webp', timeline = 'timeline-frame-test.webp' } = {}) {
  const type = (f) => (f.endsWith('png') ? 'image/png' : 'image/webp');
  const fulfill = (file) => (r) => r.fulfill({ body: readFileSync(path.join(FIX, file)), contentType: type(file) });
  await page.route('**/assets/profile-frame.png', fulfill(profile));
  await page.route('**/assets/profile-frame.webp', fulfill(profile));
  await page.route('**/assets/timeline-frame.png', fulfill(timeline));
  await page.route('**/assets/timeline-frame.webp', fulfill(timeline));
}

export async function hideApprovedFrames(page) {
  await page.route('**/assets/profile-frame.*', (r) => r.abort());
  await page.route('**/assets/timeline-frame.*', (r) => r.abort());
}

export async function pixel(page, x, y, selector = '[data-testid="preview-canvas"]') {
  return page.locator(selector).evaluate((c, [px, py]) => Array.from(c.getContext('2d').getImageData(px, py, 1, 1).data), [x, y]);
}

export function near(actual, expected, tol = 40) {
  return expected.every((v, i) => Math.abs(actual[i] - v) <= tol);
}

export async function noHorizontalOverflow(page) {
  return page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
}

// Image dimensions from PNG / JPEG headers.
export function imageSize(buf) {
  if (buf.slice(1, 4).toString() === 'PNG') return { type: 'png', w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i < buf.length) {
      if (buf[i] !== 0xff) { i++; continue; }
      const m = buf[i + 1];
      if (m >= 0xc0 && m <= 0xc3) return { type: 'jpeg', h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) };
      i += 2 + buf.readUInt16BE(i + 2);
    }
  }
  return null;
}

// Polls the preview canvas until the pixel at FRAME coordinates (x, y) matches one of `colors`
// (or, with not=true, matches none). frameW = the frame's natural width.
export async function expectPixel(page, x, y, colors, { frameW = 1200, not = false, tol = 40 } = {}) {
  const { expect } = await import('@playwright/test');
  await expect.poll(async () => {
    const p = await page.getByTestId('preview-canvas').evaluate((c, [fx, fy, fw]) => {
      const k = c.width / fw;
      return Array.from(c.getContext('2d').getImageData(Math.round(fx * k), Math.round(fy * k), 1, 1).data);
    }, [x, y, frameW]);
    const hit = colors.some((col) => near(p, col, tol));
    return not ? !hit : hit;
  }, { timeout: 5000, message: `pixel (${x},${y}) ${not ? 'not ' : ''}in ${JSON.stringify(colors)}` }).toBe(true);
}
