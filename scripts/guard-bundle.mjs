// Fails the build if any JWT in dist/ carries role=service_role, or a new-style secret key appears.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
const walk = (d) => readdirSync(d).flatMap((f) => { const p = path.join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
let bad = 0;
for (const f of walk('dist').filter((f) => /\.(js|html|css|json|map)$/.test(f))) {
  const s = readFileSync(f, 'utf8');
  if (/sb_secret_[A-Za-z0-9_-]+/.test(s)) { console.error(`secret key found in ${f}`); bad++; }
  for (const m of s.matchAll(/eyJ[A-Za-z0-9_-]+\.(eyJ[A-Za-z0-9_-]+)\.[A-Za-z0-9_-]+/g)) {
    try { if (JSON.parse(Buffer.from(m[1], 'base64url').toString()).role === 'service_role') { console.error(`service_role JWT found in ${f}`); bad++; } } catch {}
  }
}
if (bad) process.exit(1);
console.log('bundle guard: no service-role keys in dist/');
