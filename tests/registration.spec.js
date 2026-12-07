import { test, expect } from '@playwright/test';
import path from 'node:path';
import { SHOTS } from './helpers.js';

test('T-shirt page without backend shows "Backend not yet connected" — never a fake success', async ({ page }) => {
  await page.goto('#/tshirt-registration');
  await expect(page.getByTestId('backend-not-connected')).toBeVisible();
  await expect(page.getByTestId('code-input')).toHaveCount(0);
  await expect(page.getByTestId('success')).toHaveCount(0);
  await expect(page.getByTestId('size-chart-default')).toHaveText('Please confirm your preferred size based on your usual polo T-shirt fitting.');
  await expect(page.getByTestId('tshirt-image')).toBeVisible();
  await expect(page.getByText('Design image coming soon')).toHaveCount(0);
  // No localStorage database
  const keys = await page.evaluate(() => Object.keys(localStorage));
  expect(keys).toEqual([]);
});

test('admin login without backend shows the notice', async ({ page }) => {
  await page.goto('#/admin/login');
  await expect(page.getByTestId('backend-not-connected')).toBeVisible();
  await expect(page.getByTestId('admin-email')).toHaveCount(0);
});

test('built bundle contains no service-role key or secrets', async ({ request }) => {
  const html = await (await request.get('./')).text();
  const js = [...html.matchAll(/src="([^"]+\.js)"/g)].map((m) => m[1]);
  for (const src of js) {
    const body = await (await request.get(src.replace('/furoclavcoxtour/', './'))).text();
    expect(body).not.toMatch(/service_role|SERVICE_ROLE_KEY|sb_secret_/);
  }
});

test('mobile registration page shows the approved T-shirt mockup', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile', 'mobile screenshot only');
  await page.goto('#/tshirt-registration');
  await expect(page.getByTestId('tshirt-image')).toBeVisible();
  await page.screenshot({ path: path.join(SHOTS, 'mobile-tshirt-registration.png'), fullPage: true, animations: 'disabled' });
});
