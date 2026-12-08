import { DEFAULT_ASSETS } from '../config';

export const CARD_SIZES = [
  { id: 'square', label: 'Square 1080×1080', w: 1080, h: 1080 },
  { id: 'portrait', label: 'Portrait 1080×1350', w: 1080, h: 1350 },
  { id: 'landscape', label: 'Landscape 1920×1080', w: 1920, h: 1080 },
];
const NAVY = '#052C49', OCEAN = '#005578', TURQ = '#00B4D8', GOLD = '#EAC46C', SAND = '#F5E5C8';

export function loadImage(src) {
  return new Promise((resolve) => {
    if (!src) return resolve(null);
    const i = new Image(); i.crossOrigin = 'anonymous';
    i.onload = () => resolve(i); i.onerror = () => resolve(null); i.src = src;
  });
}

function waves(ctx, w, h) {
  ctx.save();
  const band = (y, amp, color, alpha) => {
    ctx.globalAlpha = alpha; ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(0, h);
    for (let x = 0; x <= w; x += 10) ctx.lineTo(x, y + Math.sin((x / w) * Math.PI * 3) * amp);
    ctx.lineTo(w, h); ctx.closePath(); ctx.fill();
  };
  band(h * 0.86, h * 0.02, TURQ, 0.35); band(h * 0.9, h * 0.018, '#E3F5FC', 0.9);
  ctx.restore();
}
function roundRect(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
function fitText(ctx, text, maxW, size, weight = 700, family = 'Poppins, Arial, sans-serif') {
  let s = size; ctx.font = `${weight} ${s}px ${family}`;
  while (ctx.measureText(text).width > maxW && s > 14) { s -= 2; ctx.font = `${weight} ${s}px ${family}`; }
  return s;
}
function defaultAvatar(ctx, cx, cy, r) {
  const g = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r); g.addColorStop(0, '#007EA7'); g.addColorStop(1, NAVY);
  ctx.fillStyle = g; ctx.fillRect(cx - r, cy - r, 2 * r, 2 * r);
  ctx.fillStyle = GOLD; ctx.beginPath(); ctx.arc(cx, cy - r * 0.22, r * 0.34, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(cx, cy + r * 0.62, r * 0.62, r * 0.48, 0, Math.PI, 0); ctx.fill();
}

// winner: { full_name, designation, region_name, employee_code, gift_number, gift_name }
export async function renderWinnerCard({ winner, size, photoUrl, logoUrl }) {
  const { w, h } = size;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  if (document.fonts?.ready) await document.fonts.ready;
  const [photo, logo] = await Promise.all([loadImage(photoUrl), loadImage(logoUrl || DEFAULT_ASSETS.logo)]);

  const bg = ctx.createLinearGradient(0, 0, 0, h); bg.addColorStop(0, NAVY); bg.addColorStop(1, OCEAN);
  ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
  const glow = ctx.createRadialGradient(w / 2, h * 0.38, 10, w / 2, h * 0.38, Math.max(w, h) * 0.55);
  glow.addColorStop(0, 'rgba(234,196,108,.28)'); glow.addColorStop(1, 'rgba(234,196,108,0)');
  ctx.fillStyle = glow; ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 60; i++) { ctx.fillStyle = `rgba(227,245,252,${0.2 + ((i * 37) % 50) / 100})`; ctx.beginPath(); ctx.arc((i * 997) % w, (i * 613) % (h * 0.7), 1.5 + (i % 3), 0, Math.PI * 2); ctx.fill(); }
  waves(ctx, w, h);

  const land = w > h;
  const unit = Math.min(w, h) / 1080;
  // logo on a white pill (artwork unaltered, proportional scaling)
  if (logo) {
    const lh = 70 * unit, lw = (logo.naturalWidth / logo.naturalHeight) * lh, px = 26 * unit, py = 16 * unit;
    const x = (w - lw) / 2 - px, y = 46 * unit;
    ctx.fillStyle = '#fff'; roundRect(ctx, x, y, lw + 2 * px, lh + 2 * py, 22 * unit); ctx.fill();
    ctx.drawImage(logo, x + px, y + py, lw, lh);
  }
  ctx.textAlign = 'center'; ctx.fillStyle = GOLD;
  ctx.font = `600 ${30 * unit}px Poppins, Arial, sans-serif`;
  ctx.fillText('GRAND RAFFLE DRAW · FUROCLAV CELEBRATION 2026', w / 2, 210 * unit);

  const giftText = winner.gift_number === 1 ? 'GRAND PRIZE' : `GIFT NO. ${winner.gift_number}`;
  let cy, r, textTop, textX = w / 2, textW = w * 0.86;
  if (land) { r = 230 * unit; cy = h * 0.56; const cx = w * 0.3; drawPhoto(cx); textX = w * 0.66; textW = w * 0.56; textTop = h * 0.4; ctx.textAlign = 'center'; }
  else { r = (h > w ? 250 : 210) * unit; cy = (h > w ? 560 : 500) * unit; drawPhoto(w / 2); textTop = cy + r + 90 * unit; }

  function drawPhoto(cx) {
    ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, r + 14 * unit, 0, Math.PI * 2); ctx.fillStyle = GOLD; ctx.fill(); ctx.restore();
    ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.clip();
    if (photo) { const s = Math.max((2 * r) / photo.naturalWidth, (2 * r) / photo.naturalHeight); ctx.drawImage(photo, cx - (photo.naturalWidth * s) / 2, cy - (photo.naturalHeight * s) / 2, photo.naturalWidth * s, photo.naturalHeight * s); }
    else defaultAvatar(ctx, cx, cy, r);
    ctx.restore();
  }

  let y = textTop;
  ctx.fillStyle = GOLD; fitText(ctx, giftText, textW, 54 * unit, 700); ctx.fillText(giftText, textX, y);
  if (winner.gift_name && winner.gift_name !== giftText && !/^gift no\. \d+$/i.test(winner.gift_name) && winner.gift_name !== 'Grand Prize') {
    y += 50 * unit; ctx.fillStyle = SAND; fitText(ctx, winner.gift_name, textW, 34 * unit, 600); ctx.fillText(winner.gift_name, textX, y);
  }
  y += 86 * unit; ctx.fillStyle = '#fff'; fitText(ctx, winner.full_name, textW, 64 * unit, 700); ctx.fillText(winner.full_name, textX, y);
  y += 56 * unit; ctx.fillStyle = '#E3F5FC'; fitText(ctx, `${winner.designation} · ${winner.region_name}`, textW, 34 * unit, 500, 'Inter, Arial, sans-serif');
  ctx.fillText(`${winner.designation} · ${winner.region_name}`, textX, y);
  y += 46 * unit; ctx.font = `500 ${28 * unit}px Inter, Arial, sans-serif`; ctx.fillStyle = 'rgba(227,245,252,.8)'; ctx.fillText(`Code ${winner.employee_code}`, textX, y);
  ctx.textAlign = 'center'; ctx.fillStyle = NAVY; ctx.font = `700 ${30 * unit}px Poppins, Arial, sans-serif`;
  ctx.fillText('CONGRATULATIONS!  ·  14–15 December 2026 · Cox’s Bazar', w / 2, h - 44 * unit);
  return c;
}

export function canvasBlob(canvas, type = 'image/png') {
  return new Promise((res) => canvas.toBlob(res, type, 0.92));
}
// Suggested filename: Furoclav_Lucky_Winner_Gift_15.png (gift number; size suffix only for non-square cards, ext for JPG)
export const cardFilename = (winner, sizeId, ext) => `Furoclav_Lucky_Winner_Gift_${winner.gift_number}${sizeId && sizeId !== 'square' ? `_${sizeId}` : ''}.${ext}`;

// All confirmed winners on one 1920×1080 poster
export async function renderPoster(winners, photoUrls, logoUrl) {
  const w = 1920, h = 1080;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  if (document.fonts?.ready) await document.fonts.ready;
  const bg = ctx.createLinearGradient(0, 0, 0, h); bg.addColorStop(0, NAVY); bg.addColorStop(1, OCEAN);
  ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h); waves(ctx, w, h);
  const logo = await loadImage(logoUrl || DEFAULT_ASSETS.logo);
  if (logo) { const lh = 64, lw = (logo.naturalWidth / logo.naturalHeight) * lh; ctx.fillStyle = '#fff'; roundRect(ctx, 40, 30, lw + 40, lh + 24, 18); ctx.fill(); ctx.drawImage(logo, 60, 42, lw, lh); }
  ctx.fillStyle = GOLD; ctx.textAlign = 'right'; ctx.font = '700 52px Poppins, Arial'; ctx.fillText(`${winners.length} GIFTS. ${winners.length} LUCKY STARS.`, w - 50, 92);
  const cols = 5, rows = Math.ceil(winners.length / cols) || 1;
  const cw = (w - 100) / cols, ch = Math.min(290, (h - 200) / rows);
  const imgs = await Promise.all(winners.map((x) => loadImage(photoUrls[x.photo_path])));
  winners.forEach((x, i) => {
    const col = i % cols, row = Math.floor(i / cols);
    const cx = 50 + col * cw + cw / 2, top = 160 + row * ch;
    const r = Math.min(70, ch * 0.28);
    ctx.save(); ctx.beginPath(); ctx.arc(cx, top + r + 6, r + 5, 0, Math.PI * 2); ctx.fillStyle = GOLD; ctx.fill(); ctx.beginPath(); ctx.arc(cx, top + r + 6, r, 0, Math.PI * 2); ctx.clip();
    const im = imgs[i];
    if (im) { const s = Math.max((2 * r) / im.naturalWidth, (2 * r) / im.naturalHeight); ctx.drawImage(im, cx - (im.naturalWidth * s) / 2, top + r + 6 - (im.naturalHeight * s) / 2, im.naturalWidth * s, im.naturalHeight * s); }
    else defaultAvatar(ctx, cx, top + r + 6, r);
    ctx.restore();
    ctx.textAlign = 'center'; ctx.fillStyle = GOLD; ctx.font = '700 22px Poppins, Arial'; ctx.fillText(x.gift_number === 1 ? 'GRAND PRIZE' : `GIFT NO. ${x.gift_number}`, cx, top + 2 * r + 42);
    ctx.fillStyle = '#fff'; fitText(ctx, x.full_name, cw - 20, 22, 600); ctx.fillText(x.full_name, cx, top + 2 * r + 70);
    ctx.fillStyle = '#E3F5FC'; fitText(ctx, `${x.designation} · ${x.region_name}`, cw - 20, 17, 500, 'Inter, Arial'); ctx.fillText(`${x.designation} · ${x.region_name}`, cx, top + 2 * r + 94);
  });
  return c;
}
