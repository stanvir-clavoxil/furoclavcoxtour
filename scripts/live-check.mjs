import { chromium, devices } from '@playwright/test';
const BASE = 'https://stanvir-clavoxil.github.io/furoclavcoxtour/';
const routes = { home: '', profile: '#/profile-picture', timeline: '#/timeline-photo', tshirt: '#/tshirt-registration', privacy: '#/privacy', reset: '#/admin/reset-password', admin: '#/admin', admin_login: '#/admin/login', notfound: '#/nope' };
const b = await chromium.launch();
for (const [vp, opts] of [['mobile', { ...devices['Pixel 7'], viewport: { width: 390, height: 844 } }], ['desktop', { viewport: { width: 1440, height: 900 } }]]) {
  const ctx = await b.newContext(opts); const p = await ctx.newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('response', (r) => { if (r.status() >= 400) errs.push(`${r.status()} ${r.url()}`); });
  for (const [k, h] of Object.entries(routes)) {
    await p.goto('about:blank'); const r = await p.goto(BASE + h, { waitUntil: 'networkidle' }); await p.waitForTimeout(500);
    const h1 = await p.locator('main h1').first().textContent().catch(() => '(no h1)');
    const ov = await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    console.log(vp, k, r.status(), JSON.stringify(h1?.trim()), ov ? 'OVERFLOW' : '');
    await p.screenshot({ path: `qa-shots/live-${vp}-${k}.png`, fullPage: true, animations: 'disabled' });
  }
  console.log(vp, 'errors:', JSON.stringify([...new Set(errs)]));
  await ctx.close();
}
await b.close();
