// Verifies the three approved campaign assets the moment they are added.
//   npm run check-assets            (checks public/assets/*)
//   node scripts/check-assets.mjs path/to/frame.webp   (check any file)
//
// For each frame it reports: size, aspect ratio, whether a REAL alpha channel
// exists, how much is transparent, and the bounding box of the largest
// transparent region (the photo window). Black or checkerboard pixels are NOT
// counted as transparency — only the alpha channel is read.
import sharp from 'sharp';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
function firstExisting(rel) {
  const base = rel.replace(/\.(webp|png)$/i, '');
  for (const ext of ['.png', '.webp']) {
    const f = base + ext;
    if (existsSync(path.isAbsolute(f) ? f : path.join(root, f))) return f;
  }
  return rel;
}
const DEFAULTS = [
  { file: firstExisting('public/assets/profile-frame.png'), kind: 'profile', needsAlpha: true },
  { file: firstExisting('public/assets/timeline-frame.png'), kind: 'timeline', needsAlpha: true },
  { file: firstExisting('public/assets/tshirt-design.webp'), kind: 'tshirt', needsAlpha: false },
];

async function analyze(file) {
  const img = sharp(file);
  const meta = await img.metadata();
  const W = meta.width, H = meta.height;
  const k = Math.min(1, 800 / Math.max(W, H));
  const w = Math.max(1, Math.round(W * k)), h = Math.max(1, Math.round(H * k));
  const { data } = await sharp(file).ensureAlpha().resize(w, h, { fit: 'fill', kernel: 'nearest' }).raw().toBuffer({ resolveWithObject: true });
  const tr = new Uint8Array(w * h);
  let t = 0, partial = 0, blackOpaque = 0;
  for (let p = 0; p < w * h; p++) {
    const a = data[p * 4 + 3];
    if (a < 128) { tr[p] = 1; t++; }
    if (a < 255) partial++;
    if (a === 255 && data[p * 4] < 12 && data[p * 4 + 1] < 12 && data[p * 4 + 2] < 12) blackOpaque++;
  }
  // largest 4-connected transparent component, preferring an interior (non-edge) window
  const lab = new Int32Array(w * h); const st = new Int32Array(w * h);
  let bestAll = null, bestInterior = null, id = 0, comps = 0;
  for (let p = 0; p < w * h; p++) {
    if (!tr[p] || lab[p]) continue;
    id++; comps++;
    let sp = 0, area = 0, x0 = w, y0 = h, x1 = -1, y1 = -1;
    st[sp++] = p; lab[p] = id;
    while (sp) {
      const q = st[--sp], x = q % w, y = (q / w) | 0; area++;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (const n of [x > 0 ? q - 1 : -1, x < w - 1 ? q + 1 : -1, y > 0 ? q - w : -1, y < h - 1 ? q + w : -1]) if (n >= 0 && tr[n] && !lab[n]) { lab[n] = id; st[sp++] = n; }
    }
    const cand = { area, x0, y0, x1, y1 };
    if (!bestAll || area > bestAll.area) bestAll = cand;
    const edge = x0 === 0 || y0 === 0 || x1 === w - 1 || y1 === h - 1;
    if (!edge && (!bestInterior || area > bestInterior.area)) bestInterior = cand;
  }
  const best = (bestInterior && bestInterior.area / (w * h) >= 0.01) ? bestInterior : bestAll;
  const inv = 1 / k;
  return {
    format: meta.format, width: W, height: H, aspect: +(W / H).toFixed(3), hasAlphaChannel: !!meta.hasAlpha,
    transparentPct: +(100 * t / (w * h)).toFixed(2), nonOpaquePct: +(100 * partial / (w * h)).toFixed(2),
    opaqueBlackPct: +(100 * blackOpaque / (w * h)).toFixed(2), transparentRegions: comps,
    photoWindow: best ? { x: Math.floor(best.x0 * inv), y: Math.floor(best.y0 * inv), w: Math.ceil((best.x1 - best.x0 + 1) * inv), h: Math.ceil((best.y1 - best.y0 + 1) * inv), pctOfImage: +(100 * best.area / (w * h)).toFixed(2) } : null,
  };
}

const args = process.argv.slice(2);
const targets = args.length ? args.map((f) => ({ file: f, kind: /timeline/i.test(f) ? 'timeline' : /tshirt|polo|mockup/i.test(f) ? 'tshirt' : 'profile', needsAlpha: !/tshirt|polo|mockup/i.test(f) })) : DEFAULTS;
let failed = 0;
for (const t of targets) {
  const abs = path.isAbsolute(t.file) ? t.file : path.join(root, t.file);
  console.log(`\n== ${t.file} (${t.kind})`);
  if (!existsSync(abs)) { console.log('   MISSING — file not found'); failed++; continue; }
  try {
    const r = await analyze(abs);
    console.log(`   ${r.format} ${r.width}×${r.height}  aspect ${r.aspect}:1  alpha channel: ${r.hasAlphaChannel ? 'yes' : 'NO'}`);
    console.log(`   transparent (alpha<128): ${r.transparentPct}%  any non-opaque: ${r.nonOpaquePct}%  opaque near-black: ${r.opaqueBlackPct}%  transparent regions: ${r.transparentRegions}`);
    if (r.photoWindow) console.log(`   photo window (largest transparent region): x=${r.photoWindow.x} y=${r.photoWindow.y} w=${r.photoWindow.w} h=${r.photoWindow.h} (${r.photoWindow.pctOfImage}% of image)`);
    const problems = [];
    if (t.needsAlpha) {
      if (!r.hasAlphaChannel || r.transparentPct === 0) problems.push('NO real transparency — the photo cannot show through. Do NOT treat black/checkerboard as transparent; ask for a transparent export.');
      else if (r.photoWindow && r.photoWindow.pctOfImage < 1) problems.push('transparent area is tiny (<1%)');
      if (r.opaqueBlackPct > 10 && r.transparentPct === 0) problems.push(`${r.opaqueBlackPct}% opaque black — looks like transparency was flattened to black`);
      if (t.kind === 'profile' && Math.abs(r.aspect - 1) > 0.02) problems.push('profile frame is not square — output will keep its aspect ratio');
      if (t.kind === 'timeline') {
        if (Math.abs(r.aspect - 3) / 3 > 0.05) problems.push(`timeline aspect ${r.aspect}:1 is not ~3:1`);
        if (r.photoWindow && r.photoWindow.x + r.photoWindow.w / 2 < r.width / 2) problems.push('photo window is NOT on the right side');
      }
    }
    if (problems.length) { failed++; problems.forEach((p) => console.log(`   FAIL: ${p}`)); } else console.log('   OK');
  } catch (e) {
    failed++; console.log(`   FAIL: could not decode (${e.message})`);
  }
}
console.log(failed ? `\n${failed} problem(s) found.` : '\nAll assets OK.');
process.exit(failed ? 1 : 0);
