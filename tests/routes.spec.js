import { test, expect } from '@playwright/test';
import path from 'node:path';
import { SHOTS, noHorizontalOverflow, useTestFrames } from './helpers.js';

const ROUTES = [
  ['home', '#/', 'We Are Coming to Celebrate!'],
  ['profile', '#/profile-picture', 'Facebook Profile Picture'],
  ['timeline', '#/timeline-photo', 'Facebook Timeline Photo'],
  ['tshirt', '#/tshirt-registration', 'T-shirt Size Registration'],
  ['privacy', '#/privacy', 'Privacy Policy'],
  ['admin-login', '#/admin/login', 'Admin Login'],
  ['admin', '#/admin', 'Backend not yet connected'],
  ['admin-submissions', '#/admin/submissions', 'Backend not yet connected'],
  ['reset-password', '#/admin/reset-password', 'Backend not yet connected'],
  ['not-found', '#/does-not-exist', 'Page not found'],
];

test.describe('every route renders (backend not configured in this build)', () => {
  for (const [name, hash, text] of ROUTES) {
    test(`route ${name}`, async ({ page }, info) => {
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(hash);
      await expect(page.locator('main').getByText(text, { exact: false }).first()).toBeVisible();
      expect(await noHorizontalOverflow(page)).toBe(true);
      // refresh on a deep link must still work (HashRouter)
      await page.reload();
      await expect(page.locator('main').getByText(text, { exact: false }).first()).toBeVisible();
      expect(errors).toEqual([]);
      await page.screenshot({ path: path.join(SHOTS, `${info.project.name}-${name}.png`), fullPage: true, animations: 'disabled' });
    });
  }
});

test('homepage: hero text, three module cards, footer, and approved artwork', async ({ page }) => {
  await page.goto('#/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('We Are Coming to Celebrate!');
  await expect(page.getByText('14–15 December 2026').first()).toBeVisible();
  await expect(page.getByText('Celebrate Success. Create Memories. Together.').first()).toBeVisible();
  for (const [id, btn] of [['card-profile', 'Create My Profile Picture'], ['card-timeline', 'Create My Timeline Photo'], ['card-tshirt', 'Submit My T-shirt Size']]) {
    const card = page.getByTestId(id);
    await expect(card.getByRole('link', { name: btn })).toBeVisible();
    await expect(card.locator('img')).toBeVisible();
  }
  await expect(page.getByText('Profile frame coming soon')).toHaveCount(0);
  await expect(page.getByText('Timeline frame coming soon')).toHaveCount(0);
  await expect(page.getByText('Design image coming soon')).toHaveCount(0);
  const footer = page.locator('footer');
  for (const t of ['Furoclav Celebration 2026', '14–15 December 2026', 'Cox’s Bazar, Bangladesh', 'Privacy Policy', 'Admin Login', '©']) await expect(footer.getByText(t).first()).toBeVisible();
});

test('cards are horizontal on desktop and stacked on mobile', async ({ page }, info) => {
  await page.goto('#/');
  const boxes = await Promise.all(['card-profile', 'card-timeline', 'card-tshirt'].map((id) => page.getByTestId(id).boundingBox()));
  if (info.project.name === 'mobile') expect(boxes[1].y).toBeGreaterThan(boxes[0].y + boxes[0].height - 1);
  else expect(Math.abs(boxes[1].y - boxes[0].y)).toBeLessThan(2);
});

test('navigation works (collapsible menu on mobile)', async ({ page }, info) => {
  await page.goto('#/');
  if (info.project.name !== 'desktop') {
    await page.getByRole('button', { name: 'Open menu' }).click();
    await page.locator('#mobile-nav').getByRole('link', { name: 'Timeline Photo' }).click();
  } else {
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Timeline Photo' }).click();
  }
  await expect(page).toHaveURL(/#\/timeline-photo$/);
});

test('keyboard: skip link and focusable controls', async ({ page }, info) => {
  test.skip(info.project.name === 'mobile', 'keyboard test on desktop/tablet');
  await page.goto('#/');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
});

test('hotel room booking card: exact texts, Upload My NID opens the NID page (no NID data without verification)', async ({ page }, info) => {
  await page.goto('#/');
  const card = page.getByTestId('card-hotel');
  await expect(card.getByRole('heading', { name: 'Hotel Room Booking' })).toBeVisible();
  await expect(card.getByText('Mandatory NID Submission')).toBeVisible();
  await expect(card.getByText("Upload both sides of your NID card for hotel room booking at Cox's Bazar.")).toBeVisible();
  const box = await card.boundingBox();
  const four = await page.getByTestId('card-timeline').boundingBox();
  expect(box.y + box.height).toBeLessThanOrEqual(four.y + 1);              // 1st card comes before the other four
  await card.getByRole('link', { name: 'Upload My NID' }).click();
  await expect(page).toHaveURL(/#\/hotel-nid$/);
  await expect(page.getByRole('heading', { name: 'Upload Your NID Card' })).toBeVisible();
  await expect(page.getByTestId('nid-instructions')).toHaveText("Please upload clear and readable copies of both sides of your National Identity Card (NID). NID submission is mandatory for hotel room booking during the Furoclav Race to Excel Campaign Celebration at Cox's Bazar.");
  await expect(page.getByTestId('nid-privacy')).toContainText('Your NID documents will be used only for hotel room booking and will be accessible to authorized personnel.');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  await page.screenshot({ path: path.join(SHOTS, `${info.project.name}-hotel-nid.png`), fullPage: true, animations: 'disabled' });
});

test('approved frames shown on homepage cards when present (synthetic test frames)', async ({ page }) => {
  await useTestFrames(page);
  await page.goto('#/');
  await expect(page.getByTestId('card-profile').locator('img')).toBeVisible();
  await expect(page.getByTestId('card-timeline').locator('img')).toBeVisible();
});

test('module order: Hotel Room Booking, T-shirt Size, Grand Raffle Draw, Profile Picture, Timeline Photo (cards and header nav)', async ({ page }, info) => {
  await page.goto('#/');
  const cards = page.locator('[data-testid^="card-"]');
  await expect(cards).toHaveCount(5);
  const labels = await cards.evaluateAll((els) => els.map((e) => `${e.innerText.match(/\b0\d\b/)?.[0] || ''} ${e.querySelector('h3')?.innerText.trim() || ''}`));
  expect(labels).toEqual(['01 Hotel Room Booking', '02 T-shirt Size & Photo', '03 Grand Raffle Draw', '04 Create Profile Picture', '05 Create Timeline Photo']);
  const order = ['Home', 'T-shirt & Photo', 'Grand Raffle Draw', 'Profile Picture', 'Timeline Photo', 'Admin Login'];
  if (info.project.name === 'desktop') {
    expect(await page.getByRole('navigation', { name: 'Main' }).getByRole('link').allInnerTexts()).toEqual(order);
  } else {
    await page.getByRole('button', { name: 'Open menu' }).click();
    expect((await page.locator('#mobile-nav').getByRole('link').allInnerTexts()).map((t) => t.trim())).toEqual(order);
  }
});
