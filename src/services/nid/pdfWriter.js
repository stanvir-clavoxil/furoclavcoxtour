// Minimal STREAMING PDF writer for the NID documents.
// • JPEGs are embedded unchanged (DCTDecode) — no re-compression, no quality loss.
// • Text uses the standard Helvetica fonts (WinAnsi).
// • Each page is written to the sink as soon as it is complete, so a
//   170-page document never has to be held in memory at once.
import { PAGE_H, textWidthMm, winAnsi } from './layout';

const MM = 72 / 25.4;
const enc = new TextEncoder();
const f = (n) => (Math.round(n * 100) / 100).toString();

// JPEG size + colour components from the SOF marker
export function jpegInfo(b) {
  if (!(b[0] === 0xff && b[1] === 0xd8)) throw new Error('not_jpeg');
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) { i++; continue; }
    const m = b[i + 1];
    if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7) || m === 0xff) { i += m === 0xff ? 1 : 2; continue; }
    const len = (b[i + 2] << 8) | b[i + 3];
    if ((m >= 0xc0 && m <= 0xc3) || (m >= 0xc5 && m <= 0xc7) || (m >= 0xc9 && m <= 0xcb) || (m >= 0xcd && m <= 0xcf)) {
      return { h: (b[i + 5] << 8) | b[i + 6], w: (b[i + 7] << 8) | b[i + 8], comps: b[i + 9] };
    }
    i += 2 + len;
  }
  throw new Error('jpeg_no_sof');
}

function pdfString(s) {
  const t = winAnsi(s);
  let out = '';
  for (const ch of t) {
    if (ch === '–') out += '\\226';
    else if (ch === '(' || ch === ')' || ch === '\\') out += `\\${ch}`;
    else out += ch;
  }
  return `(${out})`;
}

export class PdfWriter {
  /** sink: async (Uint8Array) => void */
  constructor(sink, { title = 'NID Document' } = {}) {
    this.sink = sink;
    this.offset = 0;
    this.offsets = [];
    this.pageIds = [];
    this.nextId = 6;          // 1 catalog, 2 pages, 3 Helvetica, 4 Helvetica-Bold, 5 info
    this.shared = new Map();  // key → image object id (logo is written once)
    this.title = title;
  }
  async raw(data) {
    const bytes = typeof data === 'string' ? enc.encode(data) : data;
    this.offset += bytes.length;
    await this.sink(bytes);
  }
  async obj(id, body, stream) {
    this.offsets[id] = this.offset;
    if (stream) {
      await this.raw(`${id} 0 obj\n${body}\nstream\n`);
      await this.raw(stream);
      await this.raw('\nendstream\nendobj\n');
    } else await this.raw(`${id} 0 obj\n${body}\nendobj\n`);
  }
  async begin() {
    await this.raw(new Uint8Array([...'%PDF-1.4\n'].map((c) => c.charCodeAt(0)).concat([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a])));
    await this.obj(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
    await this.obj(4, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  }
  async image(bytes) {
    const info = jpegInfo(bytes);
    const id = this.nextId++;
    const cs = info.comps === 1 ? '/DeviceGray' : info.comps === 4 ? '/DeviceCMYK /Decode [1 0 1 0 1 0 1 0]' : '/DeviceRGB';
    await this.obj(id, `<< /Type /XObject /Subtype /Image /Width ${info.w} /Height ${info.h} /ColorSpace ${cs} /BitsPerComponent 8 /Filter /DCTDecode /Length ${bytes.length} >>`, bytes);
    return id;
  }
  async sharedImage(key, bytes) {
    if (!this.shared.has(key)) this.shared.set(key, await this.image(bytes));
    return this.shared.get(key);
  }
  /** ops: layout operations; imageIds: { key: objectId } */
  async page(ops, imageIds) {
    const W = 297 * MM, H = PAGE_H * MM;
    const c = [];
    const rgb = (col) => col.map((v) => f(v / 255)).join(' ');
    for (const o of ops) {
      if (o.t === 'image' && imageIds[o.key]) {
        c.push(`q ${f(o.w * MM)} 0 0 ${f(o.h * MM)} ${f(o.x * MM)} ${f(H - (o.y + o.h) * MM)} cm /Im${imageIds[o.key]} Do Q`);
      } else if (o.t === 'rect') {
        if (o.fill) c.push(`${rgb(o.fill)} rg ${f(o.x * MM)} ${f(H - (o.y + o.h) * MM)} ${f(o.w * MM)} ${f(o.h * MM)} re f`);
        if (o.stroke) c.push(`${rgb(o.stroke)} RG ${f(o.lw * MM)} w ${f(o.x * MM)} ${f(H - (o.y + o.h) * MM)} ${f(o.w * MM)} ${f(o.h * MM)} re S`);
      } else if (o.t === 'line') {
        c.push(`${rgb(o.color)} RG ${f(o.w * MM)} w ${f(o.x1 * MM)} ${f(H - o.y1 * MM)} m ${f(o.x2 * MM)} ${f(H - o.y2 * MM)} l S`);
      } else if (o.t === 'text') {
        const wmm = textWidthMm(o.text, o.size, o.bold);
        const x = o.align === 'center' ? o.x - wmm / 2 : o.align === 'right' ? o.x - wmm : o.x;
        c.push(`BT /${o.bold ? 'F2' : 'F1'} ${f(o.size)} Tf ${rgb(o.color || [0, 0, 0])} rg ${f(x * MM)} ${f(H - o.y * MM)} Td ${pdfString(o.text)} Tj ET`);
      }
    }
    const content = enc.encode(c.join('\n'));
    const contentId = this.nextId++;
    await this.obj(contentId, `<< /Length ${content.length} >>`, content);
    const pageId = this.nextId++;
    const xo = Object.values(imageIds).filter(Boolean).map((id) => `/Im${id} ${id} 0 R`).join(' ');
    await this.obj(pageId, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${f(W)} ${f(H)}] /Contents ${contentId} 0 R `
      + `/Resources << /Font << /F1 3 0 R /F2 4 0 R >> /XObject << ${xo} >> /ProcSet [/PDF /Text /ImageC /ImageB] >> >>`);
    this.pageIds.push(pageId);
  }
  async end() {
    await this.obj(2, `<< /Type /Pages /Kids [${this.pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${this.pageIds.length} >>`);
    await this.obj(5, `<< /Title ${pdfString(this.title)} /Producer (Furoclav Celebration 2026 portal) /CreationDate (D:${new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)}Z) >>`);
    await this.obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
    const xref = this.offset;
    const n = this.nextId;
    let s = `xref\n0 ${n}\n0000000000 65535 f \n`;
    for (let i = 1; i < n; i++) s += `${String(this.offsets[i] ?? 0).padStart(10, '0')} 00000 ${this.offsets[i] === undefined ? 'f' : 'n'} \n`;
    s += `trailer\n<< /Size ${n} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    await this.raw(s);
  }
}
