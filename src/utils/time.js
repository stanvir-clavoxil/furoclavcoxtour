// Bangladesh Standard Time helpers (UTC+6, no daylight saving).
export const BST_TZ = 'Asia/Dhaka';

export function formatBST(value, { withTime = true } = {}) {
  if (!value) return '';
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  const opts = { timeZone: BST_TZ, year: 'numeric', month: 'short', day: '2-digit' };
  if (withTime) Object.assign(opts, { hour: '2-digit', minute: '2-digit', hour12: true });
  return `${new Intl.DateTimeFormat('en-GB', opts).format(d)}${withTime ? ' BST' : ''}`;
}

// "2026-12-08 14:05" in BST — stable format for Excel.
export function excelBST(value) {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  const t = new Date(d.getTime() + 6 * 3600 * 1000);
  return t.toISOString().slice(0, 16).replace('T', ' ');
}

// For <input type="datetime-local"> values interpreted in BST.
export function toBSTInput(value) {
  return value ? excelBST(value).replace(' ', 'T') : '';
}
export function fromBSTInput(local) {
  if (!local) return null;
  return new Date(`${local}:00+06:00`).toISOString();
}

export function countdownParts(target, now) {
  let ms = Math.max(0, target - now);
  const days = Math.floor(ms / 86400000); ms -= days * 86400000;
  const hours = Math.floor(ms / 3600000); ms -= hours * 3600000;
  const minutes = Math.floor(ms / 60000); ms -= minutes * 60000;
  const seconds = Math.floor(ms / 1000);
  return { days, hours, minutes, seconds };
}
