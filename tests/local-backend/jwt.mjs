import { createHmac } from 'node:crypto';
export const JWT_SECRET = 'local-e2e-only-secret-not-for-production-0123456789';
const b64 = (o) => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url');
export function sign(payload, secret = JWT_SECRET) {
  const h = b64({ alg: 'HS256', typ: 'JWT' });
  const p = b64(payload);
  const s = createHmac('sha256', secret).update(`${h}.${p}`).digest('base64url');
  return `${h}.${p}.${s}`;
}
export function verify(token, secret = JWT_SECRET) {
  const [h, p, s] = (token || '').split('.');
  if (!s) return null;
  const exp = createHmac('sha256', secret).update(`${h}.${p}`).digest('base64url');
  if (exp !== s) return null;
  const payload = JSON.parse(Buffer.from(p, 'base64url').toString());
  if (payload.exp && payload.exp < Date.now() / 1000) return null;
  return payload;
}
const far = Math.floor(Date.now() / 1000) + 10 * 365 * 86400;
export const ANON_KEY = sign({ role: 'anon', iss: 'local-e2e', exp: far });
export const SERVICE_KEY = sign({ role: 'service_role', iss: 'local-e2e', exp: far });
