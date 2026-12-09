// LOCAL E2E BACKEND — emulates the parts of Supabase the app uses:
//   /rest/v1/*       → real PostgREST on the real PostgreSQL schema (RLS + RPCs)
//   /auth/v1/*       → minimal password-login emulator that mints real JWTs
//   /functions/v1/*  → the real Edge Function code running under Deno
//   /storage/v1/*    → in-memory object store (public read)
// Never used in production.
import http from 'node:http';
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ANON_KEY, JWT_SECRET, SERVICE_KEY, sign, verify } from './jwt.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const PORT = Number(process.env.BACKEND_PORT || 54321);
const PGRST_PORT = 54330, DENO_PORT = 54331, PHOTO_PORT = 54332, NID_PORT = 54333;
const DB = process.env.E2E_DB || 'furo_e2e';
const ORIGIN = process.env.E2E_ORIGIN || 'http://localhost:4174';

export const USERS = {
  'super@test.invalid': { id: '11111111-1111-1111-1111-111111111111', password: 'Super-Pass-123!' },
  'viewer@test.invalid': { id: '33333333-3333-3333-3333-333333333333', password: 'Viewer-Pass-123!' },
  'random@test.invalid': { id: '44444444-4444-4444-4444-444444444444', password: 'Random-Pass-123!' },
  'operator@test.invalid': { id: '55555555-5555-5555-5555-555555555555', password: 'Operator-Pass-123!' },
  'gifts@test.invalid': { id: '66666666-6666-6666-6666-666666666666', password: 'Gifts-Pass-123!' },
};

// ---- PostgREST
const conf = path.join('/tmp', 'furo-pgrst.conf');
writeFileSync(conf, [
  `db-uri = "postgres://authenticator:authenticator@localhost:54329/${DB}"`,
  'db-schemas = "public"', 'db-anon-role = "anon"', `jwt-secret = "${JWT_SECRET}"`,
  `server-port = ${PGRST_PORT}`, 'db-pool = 10', 'log-level = "warn"',
].join('\n'));
const pgrst = spawn(process.env.POSTGREST_BIN || '/tmp/pgrst/postgrest', [conf], { stdio: 'inherit' });

// ---- Deno edge function (registration)
const deno = spawn(process.env.DENO_BIN || '/tmp/denobin/deno', ['run', '--node-modules-dir=none', '--allow-net', '--allow-env', '--allow-read', path.join(here, 'deno-wrapper.ts')], {
  stdio: 'inherit',
  env: { ...process.env, SUPABASE_URL: `http://localhost:${PORT}`, SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY, ALLOWED_ORIGINS: ORIGIN, PORT: String(DENO_PORT) },
});
const denoPhoto = spawn(process.env.DENO_BIN || '/tmp/denobin/deno', ['run', '--node-modules-dir=none', '--allow-net', '--allow-env', '--allow-read', path.join(here, 'deno-wrapper.ts')], {
  stdio: 'inherit',
  env: { ...process.env, FN: 'employee-photo', SUPABASE_URL: `http://localhost:${PORT}`, SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY, ALLOWED_ORIGINS: ORIGIN, PORT: String(PHOTO_PORT) },
});
const denoNid = spawn(process.env.DENO_BIN || '/tmp/denobin/deno', ['run', '--node-modules-dir=none', '--allow-net', '--allow-env', '--allow-read', path.join(here, 'deno-wrapper.ts')], {
  stdio: 'inherit',
  env: { ...process.env, FN: 'hotel-nid', SUPABASE_URL: `http://localhost:${PORT}`, SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY, ALLOWED_ORIGINS: ORIGIN, PORT: String(NID_PORT) },
});
process.on('exit', () => { pgrst.kill(); deno.kill(); denoPhoto.kill(); denoNid.kill(); });
['SIGINT', 'SIGTERM'].forEach((s) => process.on(s, () => process.exit(0)));

const storage = new Map();
const signed = new Map();
export const objectCount = (prefix) => [...storage.keys()].filter((k) => k.startsWith(prefix)).length;
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': '*',
  'Access-Control-Allow-Methods': 'GET,POST,PATCH,PUT,DELETE,OPTIONS,HEAD',
  'Access-Control-Expose-Headers': 'Content-Range, Content-Profile, X-Total-Count',
};
const readBody = (req) => new Promise((res) => { const c = []; req.on('data', (d) => c.push(d)); req.on('end', () => res(Buffer.concat(c))); });
const json = (res, code, body) => { res.writeHead(code, { ...cors, 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };

function session(email) {
  const u = USERS[email];
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const user = { id: u.id, aud: 'authenticated', role: 'authenticated', email, app_metadata: { provider: 'email' }, user_metadata: {}, created_at: '2026-12-01T00:00:00Z' };
  return { access_token: sign({ sub: u.id, role: 'authenticated', aud: 'authenticated', email, exp }), token_type: 'bearer', expires_in: 3600, expires_at: exp, refresh_token: `rt-${email}`, user };
}

function forward(req, res, port, pathName, body, extraHeaders = {}) {
  const headers = { ...req.headers, ...extraHeaders, host: `localhost:${port}` };
  if (!headers.authorization && headers.apikey) headers.authorization = `Bearer ${headers.apikey}`;
  headers['x-forwarded-for'] = req.headers['x-test-ip'] || req.socket.remoteAddress || '127.0.0.1';
  delete headers['content-length'];
  const p = http.request({ host: '127.0.0.1', port, path: pathName, method: req.method, headers: { ...headers, 'content-length': body.length } }, (r) => {
    const lc = Object.fromEntries(Object.entries(cors).map(([k, v]) => [k.toLowerCase(), v]));
    const h = { ...lc, ...r.headers };
    res.writeHead(r.statusCode, h);
    r.pipe(res);
  });
  p.on('error', () => json(res, 502, { message: 'upstream unavailable' }));
  p.end(body);
}

http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const body = await readBody(req);

  if (url.pathname.startsWith('/rest/v1/')) return forward(req, res, PGRST_PORT, req.url.replace('/rest/v1', ''), body);
  if (url.pathname.startsWith('/functions/v1/registration')) return forward(req, res, DENO_PORT, '/', body);
  if (url.pathname.startsWith('/functions/v1/employee-photo')) return forward(req, res, PHOTO_PORT, '/', body);
  if (url.pathname.startsWith('/functions/v1/hotel-nid')) return forward(req, res, NID_PORT, '/', body);

  if (url.pathname === '/auth/v1/token') {
    const b = JSON.parse(body.toString() || '{}');
    if (url.searchParams.get('grant_type') === 'password') {
      const u = USERS[(b.email || '').toLowerCase()];
      if (!u || u.password !== b.password) return json(res, 400, { error: 'invalid_grant', error_description: 'Invalid login credentials', msg: 'Invalid login credentials', code: 'invalid_credentials' });
      return json(res, 200, session(b.email.toLowerCase()));
    }
    if (url.searchParams.get('grant_type') === 'refresh_token') {
      const email = (b.refresh_token || '').replace(/^rt-/, '');
      if (!USERS[email]) return json(res, 400, { error: 'invalid_grant' });
      return json(res, 200, session(email));
    }
  }
  if (url.pathname === '/auth/v1/user') {
    const p = verify((req.headers.authorization || '').replace('Bearer ', ''));
    if (!p || !p.email) return json(res, 401, { msg: 'invalid token' });
    return json(res, 200, session(p.email).user);
  }
  if (url.pathname === '/auth/v1/logout') { res.writeHead(204, cors); return res.end(); }
  if (url.pathname === '/auth/v1/recover') return json(res, 200, {});

  // storage (emulated). Private bucket employee-photos: no public reads, signed URLs only.
  // hotel-nid-documents mirrors production: NO client policies → service role only.
  // hotel-nid-exports: authenticated (production restricts it further with RLS to hotel 'export' permission).
  const PRIVATE = new Set(['employee-photos', 'hotel-nid-documents', 'hotel-nid-exports']);
  const SERVICE_ONLY = new Set(['hotel-nid-documents']);
  const who = () => verify((req.headers.authorization || '').replace('Bearer ', ''));
  const allowed = (bucket) => { const p = who(); if (!p) return false; return SERVICE_ONLY.has(bucket) ? p.role === 'service_role' : ['authenticated', 'service_role'].includes(p.role); };
  const signMany = url.pathname.match(/^\/storage\/v1\/object\/sign\/([^/]+)\/?$/);
  if (signMany && req.method === 'POST') {
    if (!allowed(signMany[1])) return json(res, 403, { message: 'unauthorized' });
    const { paths = [], expiresIn = 120 } = JSON.parse(body.toString() || '{}');
    return json(res, 200, paths.map((k) => {
      const key = `${signMany[1]}/${k}`;
      if (!storage.has(key)) return { path: k, error: 'Object not found', signedURL: null };
      const token = Math.random().toString(36).slice(2);
      signed.set(token, { key, exp: Date.now() + expiresIn * 1000 });
      return { path: k, error: null, signedURL: `/object/sign/${signMany[1]}/${k}?token=${token}` };
    }));
  }
  const sign = url.pathname.match(/^\/storage\/v1\/object\/sign\/([^/]+)\/(.+)$/);
  if (sign && req.method === 'POST') {
    if (!allowed(sign[1])) return json(res, 403, { message: 'unauthorized' });
    const key = `${sign[1]}/${decodeURIComponent(sign[2])}`;
    if (!storage.has(key)) return json(res, 404, { message: 'Object not found' });
    const token = Math.random().toString(36).slice(2);
    const { expiresIn = 120 } = JSON.parse(body.toString() || '{}');
    signed.set(token, { key, exp: Date.now() + expiresIn * 1000 });
    return json(res, 200, { signedURL: `/object/sign/${sign[1]}/${sign[2]}?token=${token}` });
  }
  if (sign && req.method === 'GET') {
    const t = signed.get(url.searchParams.get('token'));
    if (!t || t.exp < Date.now() || !storage.has(t.key)) return json(res, 400, { message: 'invalid signature' });
    const o = storage.get(t.key); res.writeHead(200, { ...cors, 'Content-Type': o.type }); return res.end(o.body);
  }
  const del = url.pathname.match(/^\/storage\/v1\/object\/([^/]+)\/?$/);
  if (del && req.method === 'DELETE') {
    if (!allowed(del[1])) return json(res, 403, { message: 'unauthorized' });
    const { prefixes = [] } = JSON.parse(body.toString() || '{}');
    const out = prefixes.filter((k) => storage.delete(`${del[1]}/${k}`)).map((name) => ({ name }));
    return json(res, 200, out);
  }
  const up = url.pathname.match(/^\/storage\/v1\/object\/(?!public\/|sign\/)([^/]+)\/(.+)$/);
  if (up && (req.method === 'POST' || req.method === 'PUT')) {
    if (!allowed(up[1])) return json(res, 403, { message: 'unauthorized' });
    let obj = { body, type: req.headers['content-type'] };
    if (/multipart\/form-data/.test(obj.type || '')) {            // supabase-js sends File/Blob as multipart
      const fd = await new Request('http://x', { method: 'POST', headers: { 'content-type': obj.type }, body }).formData();
      const file = [...fd.values()].find((v) => typeof v === 'object');
      obj = { body: Buffer.from(await file.arrayBuffer()), type: file.type || 'application/octet-stream' };
    }
    storage.set(`${up[1]}/${up[2]}`, obj);
    return json(res, 200, { Key: `${up[1]}/${up[2]}` });
  }
  const pub = url.pathname.match(/^\/storage\/v1\/object\/public\/(.+)$/);
  if (pub && !PRIVATE.has(pub[1].split('/')[0]) && storage.has(pub[1])) { const o = storage.get(pub[1]); res.writeHead(200, { ...cors, 'Content-Type': o.type }); return res.end(o.body); }

  if (url.pathname === '/__test/storage') return json(res, 200, { keys: [...storage.keys()] });
  json(res, 404, { message: 'not emulated', path: url.pathname });
}).listen(PORT, () => console.log(`local supabase emulator on http://localhost:${PORT}  anon=${ANON_KEY.slice(0, 16)}…`));
