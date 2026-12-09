// Hotel Room Booking – NID document layout (A4 landscape, 297 × 210 mm).
// One layout description is rendered two ways, so the PDF page and the
// combined JPG (3508 × 2480 px) look the same:
//   • pdf.js  → streaming PDF writer (images embedded as-is, real text)
//   • canvas  → combined JPG
// Units are millimetres from the top-left corner.
export const PAGE_W = 297;
export const PAGE_H = 210;
export const MARGIN = 11;
export const OCEAN = [0, 85, 120];
export const INK = [18, 48, 71];
export const GREY = [110, 125, 138];
export const LINE = [190, 205, 215];

// Standard Helvetica / Helvetica-Bold advance widths (1/1000 em), chars 32–126 then the en dash.
const AFM = {"Helvetica":[278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584,556],"Helvetica-Bold":[278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584,556]};

// Only WinAnsi text can be written with the standard PDF fonts; anything else becomes '?'.
export function winAnsi(s) {
  return String(s ?? '').replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/—/g, '–')
    .replace(/[^\x20-\x7e–]/g, '?');
}
export function textWidthMm(text, sizePt, bold = false) {
  const w = AFM[bold ? 'Helvetica-Bold' : 'Helvetica'];
  let units = 0;
  for (const ch of winAnsi(text)) {
    const c = ch === '–' ? 95 : ch.charCodeAt(0) - 32;
    units += w[c] ?? 556;
  }
  return (units / 1000) * sizePt * 0.352778;
}
// Shrink to fit, then truncate with an ellipsis as a last resort (never overflow a box).
export function fitText(text, sizePt, bold, maxMm, minPt = 9) {
  let size = sizePt;
  const t = winAnsi(text);
  while (size > minPt && textWidthMm(t, size, bold) > maxMm) size -= 0.5;
  if (textWidthMm(t, size, bold) <= maxMm) return { text: t, size };
  let s = t;
  while (s.length > 1 && textWidthMm(`${s}...`, size, bold) > maxMm) s = s.slice(0, -1);
  return { text: `${s.trimEnd()}...`, size };
}

// Fit an image of w×h into a box, preserving the aspect ratio (never stretched, never cropped).
export function fitBox(w, h, box, pad = 3) {
  const bw = box.w - pad * 2, bh = box.h - pad * 2;
  const s = Math.min(bw / w, bh / h);
  const dw = w * s, dh = h * s;
  return { x: box.x + pad + (bw - dw) / 2, y: box.y + pad + (bh - dh) / 2, w: dw, h: dh };
}

function header(ops, logo) {
  if (logo) {
    const h = 13;
    const w = Math.min(70, (logo.w / logo.h) * h);
    ops.push({ t: 'image', key: 'logo', x: MARGIN, y: MARGIN + 1, w, h: (logo.h / logo.w) * w });
  }
  ops.push({ t: 'text', x: PAGE_W / 2, y: MARGIN + 7, size: 17, bold: true, color: OCEAN, align: 'center', text: 'Hotel Booking – NID Document' });
  ops.push({ t: 'text', x: PAGE_W / 2, y: MARGIN + 13.5, size: 11, color: INK, align: 'center', text: 'Campaign Celebration' });
  ops.push({ t: 'text', x: PAGE_W - MARGIN, y: MARGIN + 6, size: 12, bold: true, color: OCEAN, align: 'right', text: "Cox's Bazar" });
  ops.push({ t: 'text', x: PAGE_W - MARGIN, y: MARGIN + 12, size: 11, color: INK, align: 'right', text: '14–15 December 2026' });
  ops.push({ t: 'line', x1: MARGIN, y1: MARGIN + 18, x2: PAGE_W - MARGIN, y2: MARGIN + 18, w: 0.6, color: OCEAN });
}
function footer(ops, page, pages) {
  const y = PAGE_H - MARGIN - 1;
  ops.push({ t: 'line', x1: MARGIN, y1: y - 5.5, x2: PAGE_W - MARGIN, y2: y - 5.5, w: 0.3, color: LINE });
  ops.push({ t: 'text', x: MARGIN, y, size: 9, bold: true, color: OCEAN, text: 'For Hotel Room Booking Only' });
  ops.push({ t: 'text', x: PAGE_W / 2, y, size: 9, color: INK, align: 'center', text: 'Furoclav Race to Excel Campaign Celebration 2026' });
  ops.push({ t: 'text', x: PAGE_W - MARGIN, y, size: 9, color: INK, align: 'right', text: `Page ${page} of ${pages}` });
}

/**
 * One employee page.
 * emp: { employee_code, full_name, designation, region_name }
 * imgs: { front: {w,h}|null, back: {w,h}|null }, logo: {w,h}|null
 */
export function employeePage(emp, imgs, logo, page, pages) {
  const ops = [];
  header(ops, logo);
  const gap = 8;
  const top = MARGIN + 27;
  const boxW = (PAGE_W - MARGIN * 2 - gap) / 2;
  const boxH = 108;
  [['front', 'NID – FRONT SIDE', MARGIN], ['back', 'NID – BACK SIDE', MARGIN + boxW + gap]].forEach(([side, label, x]) => {
    ops.push({ t: 'text', x: x + boxW / 2, y: top - 3, size: 12, bold: true, color: OCEAN, align: 'center', text: label });
    const box = { x, y: top, w: boxW, h: boxH };
    ops.push({ t: 'rect', ...box, w: box.w, stroke: LINE, lw: 0.4 });
    const im = imgs[side];
    if (im) ops.push({ t: 'image', key: side, ...fitBox(im.w, im.h, box) });
    else ops.push({ t: 'text', x: x + boxW / 2, y: top + boxH / 2 + 2, size: 14, bold: true, color: GREY, align: 'center', text: 'Not submitted' });
  });
  // employee details (from the employee master) — large and bold
  const y0 = top + boxH + 8;
  const colW = (PAGE_W - MARGIN * 2 - gap) / 2;
  const cell = (label, value, x, y) => {
    ops.push({ t: 'text', x, y, size: 9.5, color: GREY, text: label });
    const f = fitText(value || '—', 17, true, colW - 2, 10);
    ops.push({ t: 'text', x, y: y + 7.5, size: f.size, bold: true, color: INK, text: f.text });
  };
  cell('Name', emp.full_name, MARGIN, y0);
  cell('Employee Code', emp.employee_code, MARGIN + colW + gap, y0);
  cell('Designation', emp.designation, MARGIN, y0 + 17);
  cell('Region Name', emp.region_name, MARGIN + colW + gap, y0 + 17);
  footer(ops, page, pages);
  return ops;
}

export const INDEX_ROWS = 24;
export function indexPageCount(n) { return Math.max(1, Math.ceil(n / INDEX_ROWS)); }

/** rows: [{ sl, employee_code, full_name, designation, region_name, page }] */
export function indexPage(rows, logo, page, pages) {
  const ops = [];
  header(ops, logo);
  const top = MARGIN + 26;
  ops.push({ t: 'text', x: MARGIN, y: top, size: 13, bold: true, color: OCEAN, text: 'Index' });
  const cols = [
    ['SL', 12], ['Employee Code', 34], ['Full Name', 88], ['Designation', 30], ['Region Name', 80], ['Page No.', 31],
  ];
  let y = top + 8;
  let x = MARGIN;
  ops.push({ t: 'rect', x: MARGIN, y: y - 4.6, w: PAGE_W - MARGIN * 2, h: 6.4, fill: [230, 243, 248] });
  cols.forEach(([h, w]) => { ops.push({ t: 'text', x: x + 1.5, y, size: 9.5, bold: true, color: OCEAN, text: h }); x += w; });
  rows.forEach((r) => {
    y += 5.6;
    x = MARGIN;
    [r.sl, r.employee_code, r.full_name, r.designation, r.region_name, r.page].forEach((v, i) => {
      const f = fitText(String(v ?? ''), 9.5, i === 1 || i === 2, cols[i][1] - 3, 7);
      ops.push({ t: 'text', x: x + 1.5, y, size: f.size, bold: i === 1 || i === 2, color: INK, text: f.text });
      x += cols[i][1];
    });
    ops.push({ t: 'line', x1: MARGIN, y1: y + 1.6, x2: PAGE_W - MARGIN, y2: y + 1.6, w: 0.15, color: LINE });
  });
  footer(ops, page, pages);
  return ops;
}

// ------------------------------------------------------------ canvas
const css = (c) => `rgb(${c[0]},${c[1]},${c[2]})`;
/** Draw ops to a 2D context of pxW × pxH. images: { key: CanvasImageSource } */
export function drawOps(ctx, ops, images, pxW = 3508, pxH = 2480) {
  const k = pxW / PAGE_W;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, pxW, pxH);
  ctx.imageSmoothingQuality = 'high';
  for (const o of ops) {
    if (o.t === 'image' && images[o.key]) ctx.drawImage(images[o.key], o.x * k, o.y * k, o.w * k, o.h * k);
    else if (o.t === 'rect') {
      if (o.fill) { ctx.fillStyle = css(o.fill); ctx.fillRect(o.x * k, o.y * k, o.w * k, o.h * k); }
      if (o.stroke) { ctx.strokeStyle = css(o.stroke); ctx.lineWidth = o.lw * k; ctx.strokeRect(o.x * k, o.y * k, o.w * k, o.h * k); }
    } else if (o.t === 'line') {
      ctx.strokeStyle = css(o.color); ctx.lineWidth = o.w * k;
      ctx.beginPath(); ctx.moveTo(o.x1 * k, o.y1 * k); ctx.lineTo(o.x2 * k, o.y2 * k); ctx.stroke();
    } else if (o.t === 'text') {
      const px = o.size * 0.352778 * k;
      ctx.font = `${o.bold ? 'bold ' : ''}${px}px Helvetica, Arial, "Liberation Sans", sans-serif`;
      ctx.fillStyle = css(o.color || INK);
      ctx.textAlign = o.align || 'left';
      ctx.textBaseline = 'alphabetic';
      const maxW = textWidthMm(o.text, o.size, o.bold) * k * 1.04;
      ctx.fillText(o.text, o.x * k, o.y * k, maxW);
    }
  }
}
