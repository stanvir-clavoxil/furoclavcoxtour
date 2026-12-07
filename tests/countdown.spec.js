import { test, expect } from '@playwright/test';

// The device time zone must not matter: the countdown targets 14 Dec 2026 00:00 BST (UTC+6).
test.use({ timezoneId: 'America/New_York' });

test('counts down to 14 Dec 2026 00:00 BST', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-10T11:59:00+06:00') });
  await page.goto('#/');
  await page.clock.pauseAt(new Date('2026-12-10T12:00:00+06:00'));
  await expect(page.getByTestId('cd-days')).toHaveText('03');
  await expect(page.getByTestId('cd-hours')).toHaveText('12');
  await expect(page.getByTestId('cd-minutes')).toHaveText('00');
  await page.clock.runFor(61_000);
  await expect(page.getByTestId('cd-minutes')).toHaveText('58');
});

test('last seconds tick correctly in BST', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-13T23:59:50+06:00') });
  await page.goto('#/');
  await expect(page.getByTestId('cd-days')).toHaveText('00');
  await expect(page.getByTestId('cd-seconds')).toHaveText(/^(10|09)$/);
  await page.clock.runFor(11_000);
  await expect(page.getByTestId('countdown-live')).toHaveText(/The Celebration Has Begun!/);
});

test('during the event shows "The Celebration Has Begun!"', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-15T18:00:00+06:00') });
  await page.goto('#/');
  await expect(page.getByTestId('countdown-live')).toContainText('The Celebration Has Begun!');
});

test('after the event shows the thank-you message', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-16T00:00:01+06:00') });
  await page.goto('#/');
  await expect(page.getByTestId('countdown-ended')).toContainText('Thank You for Celebrating with Team Furoclav!');
});
