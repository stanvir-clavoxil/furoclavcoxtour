// Client-side image processing. Personal photos NEVER leave the browser:
// no upload, no storage — everything happens on <canvas>.
import { MAX_UPLOAD_MB } from '../config';

const OK_TYPES = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
const OK_EXT = /\.(jpe?g|png|webp)$/i;

export function validatePhotoFile(file, maxMb = MAX_UPLOAD_MB) {
  if (!file) return 'invalid_image';
  const typeOk = OK_TYPES.includes((file.type || '').toLowerCase()) || (!file.type && OK_EXT.test(file.name || ''));
  if (!typeOk) return 'invalid_image';
  if (file.size > maxMb * 1024 * 1024) return 'image_too_large';
  return null;
}

function loadImg(src, { crossOrigin = true } = {}) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (crossOrigin) img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('load_failed'));
    img.src = src;
  });
}

// Browsers apply EXIF orientation automatically when drawing <img> to canvas.
export async function loadPhoto(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImg(url, { crossOrigin: false });
    if (!img.naturalWidth || !img.naturalHeight) throw new Error('decode');
    return { img, url, width: img.naturalWidth, height: img.naturalHeight };
  } catch {
    URL.revokeObjectURL(url);
    throw Object.assign(new Error('image_decode'), { code: 'image_decode' });
  }
}

/**
 * Inspects the alpha channel of a frame.
 * Finds the largest connected transparent region (alpha < 128) — the photo window.
 * Returns null-safe stats; `hasAlpha` is false if the file has NO transparent pixels
 * (we never treat black or a checkerboard pattern as transparency).
 */
export function analyzeAlpha(img, maxSide = 640) {
  const W = img.naturalWidth || img.width;
  const H = img.naturalHeight || img.height;
  const k = Math.min(1, maxSide / Math.max(W, H));
  const w = Math.max(1, Math.round(W * k));
  const h = Math.max(1, Math.round(H * k));
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h).data;

  const transparent = new Uint8Array(w * h);
  let tCount = 0, partial = 0;
  for (let i = 0, p = 0; p < w * h; i += 4, p++) {
    const a = data[i + 3];
    if (a < 128) { transparent[p] = 1; tCount++; }
    if (a < 255) partial++;
  }
  // connected components (4-neighbour). Prefer the largest INTERIOR region
  // (it does not touch the canvas edge) so a profile frame whose outer corners
  // are also transparent still uses the centre opening as the photo window.
  const label = new Int32Array(w * h);
  let bestAll = null, bestInterior = null, cur = 0;
  const stack = new Int32Array(w * h);
  for (let p = 0; p < w * h; p++) {
    if (!transparent[p] || label[p]) continue;
    cur++;
    let sp = 0, area = 0, minX = w, minY = h, maxX = -1, maxY = -1;
    stack[sp++] = p; label[p] = cur;
    while (sp) {
      const q = stack[--sp];
      const x = q % w, y = (q / w) | 0;
      area++;
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
      const nb = [x > 0 ? q - 1 : -1, x < w - 1 ? q + 1 : -1, y > 0 ? q - w : -1, y < h - 1 ? q + w : -1];
      for (const n of nb) if (n >= 0 && transparent[n] && !label[n]) { label[n] = cur; stack[sp++] = n; }
    }
    const cand = { area, minX, minY, maxX, maxY };
    if (!bestAll || area > bestAll.area) bestAll = cand;
    const touchesEdge = minX === 0 || minY === 0 || maxX === w - 1 || maxY === h - 1;
    if (!touchesEdge && (!bestInterior || area > bestInterior.area)) bestInterior = cand;
  }
  const best = (bestInterior && bestInterior.area / (w * h) >= 0.01) ? bestInterior : bestAll;
  const inv = 1 / k;
  return {
    width: W, height: H,
    hasAlpha: tCount > 0,
    anyNonOpaque: partial > 0,
    transparentRatio: tCount / (w * h),
    hole: best ? {
      x: Math.max(0, Math.floor(best.minX * inv)),
      y: Math.max(0, Math.floor(best.minY * inv)),
      w: Math.min(W, Math.ceil((best.maxX - best.minX + 1) * inv)),
      h: Math.min(H, Math.ceil((best.maxY - best.minY + 1) * inv)),
      areaRatio: best.area / (w * h),
    } : null,
  };
}

export async function loadFrame(url) {
  let img;
  try {
    img = await loadImg(url);
  } catch {
    throw Object.assign(new Error('missing_frame'), { code: 'missing_frame' });
  }
  let alpha;
  try {
    alpha = analyzeAlpha(img);
  } catch {
    throw Object.assign(new Error('missing_frame'), { code: 'missing_frame' });
  }
  if (!alpha.hasAlpha || !alpha.hole || alpha.hole.areaRatio < 0.01) {
    throw Object.assign(new Error('frame_no_alpha'), { code: 'frame_no_alpha', alpha });
  }
  return { img, width: alpha.width, height: alpha.height, alpha, hole: alpha.hole };
}

// ----- geometry -----------------------------------------------------------
const rad = (deg) => (deg * Math.PI) / 180;

// Scale so the rotated photo fully covers the hole rectangle (no empty space).
export function coverScale(photo, hole, rotationDeg) {
  const t = rad(rotationDeg), c = Math.abs(Math.cos(t)), s = Math.abs(Math.sin(t));
  const needW = hole.w * c + hole.h * s;
  const needH = hole.w * s + hole.h * c;
  return Math.max(needW / photo.width, needH / photo.height);
}
// Scale so the whole (rotated) photo fits inside the hole.
export function containScale(photo, hole, rotationDeg) {
  const t = rad(rotationDeg), c = Math.abs(Math.cos(t)), s = Math.abs(Math.sin(t));
  const bw = photo.width * c + photo.height * s;
  const bh = photo.width * s + photo.height * c;
  return Math.min(hole.w / bw, hole.h / bh);
}

// Moves the photo centre the minimum amount so it still covers the hole.
export function clampToCover(state, photo, hole) {
  const t = rad(state.rotation);
  const cos = Math.cos(t), sin = Math.sin(t);
  const hw = (photo.width * state.scale) / 2, hh = (photo.height * state.scale) / 2;
  const corners = [[hole.x, hole.y], [hole.x + hole.w, hole.y], [hole.x, hole.y + hole.h], [hole.x + hole.w, hole.y + hole.h]];
  let minLx = Infinity, maxLx = -Infinity, minLy = Infinity, maxLy = -Infinity;
  for (const [px, py] of corners) {
    const dx = px - state.cx, dy = py - state.cy;
    const lx = dx * cos + dy * sin;      // rotate by -θ into photo space
    const ly = -dx * sin + dy * cos;
    minLx = Math.min(minLx, lx); maxLx = Math.max(maxLx, lx);
    minLy = Math.min(minLy, ly); maxLy = Math.max(maxLy, ly);
  }
  const clamp = (v, lo, hi) => (lo > hi ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, v)));
  const dLx = clamp(0, maxLx - hw, minLx + hw);
  const dLy = clamp(0, maxLy - hh, minLy + hh);
  return { ...state, cx: state.cx + dLx * cos - dLy * sin, cy: state.cy + dLx * sin + dLy * cos };
}

export function initialState(photo, hole, mode = 'fill') {
  const rotation = 0;
  const scale = mode === 'fit' ? containScale(photo, hole, rotation) : coverScale(photo, hole, rotation);
  return { cx: hole.x + hole.w / 2, cy: hole.y + hole.h / 2, scale, rotation, flipH: false, lock: mode !== 'fit' };
}

/**
 * Draws the composite. Layer order is fixed:
 *   1. background colour  2. personal photo (clipped to the frame's window)  3. approved frame (locked)
 * `content` = where the frame is placed inside the output canvas (allows safe padding).
 */
export function renderComposite(canvas, { frame, photo, state, background = '#ffffff', outW, outH, content }) {
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  const box = content || { x: 0, y: 0, w: outW, h: outH };
  const k = box.w / frame.width;

  ctx.fillStyle = background;                                   // 1. background
  ctx.fillRect(0, 0, outW, outH);

  if (photo && state) {                                          // 2. photo
    ctx.save();
    const hole = frame.hole;
    ctx.beginPath();
    ctx.rect(box.x + hole.x * k, box.y + hole.y * k, hole.w * k, hole.h * k);
    ctx.clip();
    ctx.translate(box.x + state.cx * k, box.y + state.cy * k);
    ctx.rotate(rad(state.rotation));
    if (state.flipH) ctx.scale(-1, 1);
    const w = photo.width * state.scale * k, h = photo.height * state.scale * k;
    ctx.drawImage(photo.img, -w / 2, -h / 2, w, h);
    ctx.restore();
  }

  ctx.drawImage(frame.img, box.x, box.y, box.w, box.h);         // 3. frame on top
  return canvas;
}

export function canvasToBlob(canvas, type = 'image/png', quality = 0.95) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('export_failed'))), type, quality);
  });
}

// Centre "object-fit: cover" crop window of an image inside a viewport aspect.
export function coverCropWindow(imgW, imgH, viewAspect) {
  const imgAspect = imgW / imgH;
  if (imgAspect > viewAspect) {
    const visW = imgH * viewAspect;
    return { x: (imgW - visW) / 2, y: 0, w: visW, h: imgH };
  }
  const visH = imgW / viewAspect;
  return { x: 0, y: (imgH - visH) / 2, w: imgW, h: visH };
}
