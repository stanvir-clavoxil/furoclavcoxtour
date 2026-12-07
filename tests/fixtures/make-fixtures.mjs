// Generates SYNTHETIC test images (never shipped as campaign assets):
// frames with real alpha, an opaque frame, and a two-colour test photo.
import sharp from 'sharp';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const FIX = path.join(path.dirname(fileURLToPath(import.meta.url)), 'generated');
export const COLORS = { frame: [255, 0, 255], timelineFrame: [20, 40, 200], photoLeft: [0, 200, 0], photoRight: [255, 220, 0] };

function rgba(w, h, fn) {
  const buf = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const [r, g, b, a] = fn(x, y); const i = (y * w + x) * 4;
    buf[i] = r; buf[i + 1] = g; buf[i + 2] = b; buf[i + 3] = a;
  }
  return sharp(buf, { raw: { width: w, height: h, channels: 4 } });
}

export async function makeFixtures() {
  mkdirSync(FIX, { recursive: true });
  // Profile frame 1200×1200: transparent circle r=420 in the centre, opaque magenta ring,
  // transparent outer corners (separate regions — the editor must pick the centre one).
  await rgba(1200, 1200, (x, y) => {
    const d = Math.hypot(x - 600, y - 600);
    if (d < 420 || d > 590) return [0, 0, 0, 0];
    return [...COLORS.frame, 255];
  }).webp({ lossless: true }).toFile(path.join(FIX, 'profile-frame-test.webp'));
  // Timeline frame 1500×500 (3:1): opaque blue, transparent window on the right.
  await rgba(1500, 500, (x, y) => (x >= 1000 && x < 1450 && y >= 40 && y < 460 ? [0, 0, 0, 0] : [...COLORS.timelineFrame, 255]))
    .webp({ lossless: true }).toFile(path.join(FIX, 'timeline-frame-test.webp'));
  // Opaque "frame" with black centre (no alpha) — must be rejected.
  await rgba(600, 600, (x, y) => (Math.hypot(x - 300, y - 300) < 200 ? [0, 0, 0, 255] : [...COLORS.frame, 255]))
    .removeAlpha().png().toFile(path.join(FIX, 'opaque-frame-test.png'));
  // Test photo 800×600: left half green, right half yellow.
  await rgba(800, 600, (x) => (x < 400 ? [...COLORS.photoLeft, 255] : [...COLORS.photoRight, 255]))
    .removeAlpha().jpeg({ quality: 95 }).toFile(path.join(FIX, 'photo-test.jpg'));
  return FIX;
}

if (process.argv[1] && process.argv[1].endsWith('make-fixtures.mjs')) {
  makeFixtures().then((d) => console.log('fixtures in', d));
}
