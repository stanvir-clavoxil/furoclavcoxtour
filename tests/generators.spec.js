import { test, expect } from '@playwright/test';
import path from 'node:path';
import { readFileSync, writeFileSync } from 'node:fs';
import sharp from 'sharp';
import { FIX, SHOTS, expectPixel, imageSize, near, useTestFrames, hideApprovedFrames } from './helpers.js';

const GREEN = [0, 200, 0], YELLOW = [255, 220, 0], MAGENTA = [255, 0, 255], BLUE = [20, 40, 200], WHITE = [255, 255, 255];
const photo = path.join(FIX, 'photo-test.jpg');

async function rawPixel(buf, x, y) {
  const { data, info } = await sharp(buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const i = (y * info.width + x) * 4;
  return [data[i], data[i + 1], data[i + 2], data[i + 3]];
}
async function download(page, testInfo, name) {
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByTestId('download').click()]);
  const file = testInfo.outputPath(name || dl.suggestedFilename());
  await dl.saveAs(file);
  return { name: dl.suggestedFilename(), buf: readFileSync(file) };
}
const attr = async (page, a) => Number(await page.getByTestId('preview-canvas').getAttribute(`data-${a}`));

test.describe('profile picture generator', () => {
  test.beforeEach(async ({ page }) => { await useTestFrames(page); await page.goto('#/profile-picture'); });

  test('layering: background → photo → locked frame; fill covers the window', async ({ page }) => {
    await page.getByTestId('photo-input').setInputFiles(photo);
    await expect(page.getByTestId('preview-canvas')).toHaveAttribute('data-lock', 'true');
    await expectPixel(page, 400, 600, [GREEN]);     // photo left half in the window
    await expectPixel(page, 800, 600, [YELLOW]);    // photo right half
    await expectPixel(page, 600, 100, [MAGENTA]);   // frame ring drawn ON TOP of the photo
    await expectPixel(page, 5, 5, [WHITE]);         // outside the window: background only (photo clipped)
    await expectPixel(page, 590, 200, [GREEN, YELLOW]);                // no empty space at top of window
  });

  test('flip, rotate, fit, fill, reset, zoom', async ({ page }) => {
    await page.getByTestId('photo-input').setInputFiles(photo);
    await page.getByTestId('flip').click();
    await expect(page.getByTestId('preview-canvas')).toHaveAttribute('data-flip', 'true');
    await expectPixel(page, 400, 600, [YELLOW]);
    await page.getByTestId('flip').click();
    await page.getByTestId('rotate-cw').click();
    await expect(page.getByTestId('preview-canvas')).toHaveAttribute('data-rotation', '90');
    await expectPixel(page, 600, 400, [GREEN]);     // left half now on top
    await expectPixel(page, 600, 800, [YELLOW]);
    await page.getByTestId('rotate-ccw').click();
    await expect(page.getByTestId('preview-canvas')).toHaveAttribute('data-rotation', '0');
    const s0 = await attr(page, 'scale');
    await page.getByTestId('zoom-in').click();
    expect(await attr(page, 'scale')).toBeGreaterThan(s0 * 1.05);
    await page.getByTestId('zoom-out').click();
    await page.getByTestId('zoom-out').click();
    expect(await attr(page, 'scale')).toBeCloseTo(s0, 3);            // fill mode never zooms below "cover"
    await page.getByTestId('fit').click();
    await expect(page.getByTestId('preview-canvas')).toHaveAttribute('data-lock', 'false');
    await expectPixel(page, 600, 200, [WHITE]);     // fit: whole photo visible, background shows
    await page.getByTestId('fill').click();
    await expectPixel(page, 590, 200, [WHITE], { not: true });
    await page.getByTestId('rotate-cw').click();
    await page.getByTestId('reset').click();
    await expect(page.getByTestId('preview-canvas')).toHaveAttribute('data-rotation', '0');
  });

  test('drag repositions the photo but stays clamped (no empty space)', async ({ page }, info) => {
    test.skip(info.project.name === 'mobile', 'mouse drag on tablet/desktop; touch is covered below');
    await page.getByTestId('photo-input').setInputFiles(photo);
    const c = page.getByTestId('preview-canvas');
    const b = await c.boundingBox();
    const cx0 = await attr(page, 'cx');
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width / 2 + 40, b.y + b.height / 2, { steps: 5 });
    await page.mouse.up();
    const cx1 = await attr(page, 'cx');
    expect(cx1).toBeGreaterThan(cx0 + 10);
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width - 2, b.y + b.height / 2, { steps: 8 });
    await page.mouse.up();
    expect(await attr(page, 'cx')).toBeCloseTo(740, 0);              // clamped: photo edge meets window edge
    await expectPixel(page, 185, 600, [GREEN]);
  });

  test('touch: one-finger drag and two-finger pinch zoom', async ({ page, browserName }, info) => {
    test.skip(info.project.name === 'desktop' || browserName !== 'chromium', 'touch devices only');
    await page.getByTestId('photo-input').setInputFiles(photo);
    const c = page.getByTestId('preview-canvas');
    await c.scrollIntoViewIfNeeded();
    const b = await c.boundingBox();
    const cdp = await page.context().newCDPSession(page);
    const mx = b.x + b.width / 2, my = b.y + b.height / 2;
    const s0 = await attr(page, 'scale');
    const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
    // pinch out
    await touch('touchStart', [[mx - 20, my], [mx + 20, my]]);
    for (let i = 1; i <= 10; i++) await touch('touchMove', [[mx - 20 - i * 8, my], [mx + 20 + i * 8, my]]);
    await touch('touchEnd', []);
    const s1 = await attr(page, 'scale');
    expect(s1).toBeGreaterThan(s0 * 1.5);
    // one-finger drag
    const cy0 = await attr(page, 'cy');
    await touch('touchStart', [[mx, my]]);
    for (let i = 1; i <= 6; i++) await touch('touchMove', [[mx, my + i * 6]]);
    await touch('touchEnd', []);
    expect(await attr(page, 'cy')).toBeGreaterThan(cy0 + 5);
  });

  test('exports PNG 1080×1080, JPG, and original resolution; artwork preserved on top', async ({ page }, info) => {
    await page.getByTestId('photo-input').setInputFiles(photo);
    const png = await download(page, info);
    expect(png.name).toBe('Furoclav_Profile_Picture_2026.png');
    expect(imageSize(png.buf)).toEqual({ type: 'png', w: 1080, h: 1080 });
    expect(near(await rawPixel(png.buf, 540, 90), [...MAGENTA, 255])).toBe(true);   // frame on top
    expect(near(await rawPixel(png.buf, 360, 540), [...GREEN, 255])).toBe(true);    // photo behind
    await page.getByTestId('format-jpg').check();
    const jpg = await download(page, info);
    expect(jpg.name).toBe('Furoclav_Profile_Picture_2026.jpg');
    expect(imageSize(jpg.buf)).toEqual({ type: 'jpeg', w: 1080, h: 1080 });
    await page.getByTestId('output-select').selectOption('original');
    await page.getByTestId('format-png').check();
    const orig = await download(page, info);
    expect(imageSize(orig.buf)).toEqual({ type: 'png', w: 1200, h: 1200 });
    await expect(page.getByTestId('export-done')).toBeVisible();
    await expect(page.getByTestId('circle-preview')).toBeVisible();
    if (info.project.name !== 'tablet') {
      writeFileSync(path.join(SHOTS, `${info.project.name}-export-profile-sample.png`), png.buf);
      await page.screenshot({ path: path.join(SHOTS, `${info.project.name}-profile-editor.png`), fullPage: true, animations: 'disabled' });
    }
  });

  test('remove and replace photo', async ({ page }) => {
    await page.getByTestId('photo-input').setInputFiles(photo);
    await page.getByTestId('remove-photo').click();
    await expect(page.getByTestId('upload-cta')).toBeVisible();
    await expect(page.getByTestId('download')).toBeDisabled();
    await page.getByTestId('photo-input').setInputFiles(photo);
    await expect(page.getByTestId('download')).toBeEnabled();
  });

  test('rejects invalid format and oversized images', async ({ page }) => {
    await page.getByTestId('photo-input').setInputFiles({ name: 'notes.gif', mimeType: 'image/gif', buffer: Buffer.from('GIF89a') });
    await expect(page.getByTestId('status-invalid_image')).toContainText('Invalid image format');
    await page.getByTestId('photo-input').setInputFiles({ name: 'huge.jpg', mimeType: 'image/jpeg', buffer: Buffer.alloc(16 * 1024 * 1024, 1) });
    await expect(page.getByTestId('status-image_too_large')).toContainText('Oversized image');
  });
});

test('missing frame: clear message, upload disabled when the frame file cannot be loaded', async ({ page }) => {
  await hideApprovedFrames(page);
  await page.goto('#/profile-picture');
  await expect(page.getByTestId('frame-error')).toBeVisible();
  await expect(page.getByTestId('status-missing_frame')).toContainText('Missing frame');
  await expect(page.getByTestId('photo-input')).toHaveCount(0);
});

test('frame without real alpha is rejected (black is not treated as transparent)', async ({ page }) => {
  await useTestFrames(page, { profile: 'opaque-frame-test.png' });
  await page.goto('#/profile-picture');
  await expect(page.getByTestId('status-frame_no_alpha')).toContainText('no transparency');
});

test.describe('timeline photo generator', () => {
  test.beforeEach(async ({ page }) => { await useTestFrames(page); await page.goto('#/timeline-photo'); });

  test('photo only appears in the transparent right-side window; aspect preserved; all exports', async ({ page }, info) => {
    await page.getByTestId('photo-input').setInputFiles(photo);
    await expectPixel(page, 990, 250, [BLUE], { frameW: 1500 });       // left of window: artwork
    await expectPixel(page, 300, 250, [BLUE], { frameW: 1500 });       // left side never shows the photo
    await expectPixel(page, 1225, 250, [GREEN, YELLOW], { frameW: 1500 }); // window shows the photo
    await page.getByTestId('fit').click();
    await expectPixel(page, 300, 250, [BLUE], { frameW: 1500 });       // even in fit mode, still clipped to the window

    const orig = await download(page, info);
    expect(orig.name).toBe('Furoclav_Timeline_Photo_2026.png');
    expect(imageSize(orig.buf)).toEqual({ type: 'png', w: 1500, h: 500 });
    await page.getByTestId('output-select').selectOption('hires');
    const hi = await download(page, info);
    expect(imageSize(hi.buf)).toEqual({ type: 'png', w: 3000, h: 1000 });   // 3:1
    expect(near(await rawPixel(hi.buf, 600, 500), [...BLUE, 255])).toBe(true);
    await page.getByTestId('output-select').selectOption('facebook');
    await page.getByTestId('format-jpg').check();
    const fb = await download(page, info);
    expect(imageSize(fb.buf)).toEqual({ type: 'jpeg', w: 1702, h: 630 });
    await expect(page.getByTestId('desktop-preview')).toBeVisible();
    await expect(page.getByTestId('mobile-preview')).toBeVisible();
    if (info.project.name !== 'tablet') {
      writeFileSync(path.join(SHOTS, `${info.project.name}-export-timeline-sample.png`), orig.buf);
      await page.screenshot({ path: path.join(SHOTS, `${info.project.name}-timeline-editor.png`), fullPage: true, animations: 'disabled' });
    }
  });

  test('warns that Facebook mobile crop hides part of the cover', async ({ page }) => {
    await page.getByTestId('photo-input').setInputFiles(photo);
    await expect(page.getByTestId('crop-warning')).toBeVisible();
  });
});

// ---- approved (shipped) artwork, no route interception ----
test.describe('approved campaign frames', () => {
  test('profile: original export is 1254×1254; photo only in the centre opening, not the outer corners', async ({ page }, info) => {
    await page.goto('#/profile-picture');
    await expect(page.getByTestId('upload-cta')).toBeVisible();
    await page.getByTestId('photo-input').setInputFiles(photo);
    await page.getByTestId('output-select').selectOption('original');
    const orig = await download(page, info, 'approved-profile-original.png');
    expect(imageSize(orig.buf)).toEqual({ type: 'png', w: 1254, h: 1254 });
    // outer corners must stay background (white), never the test photo
    for (const [x, y] of [[8, 8], [1245, 8], [8, 1245], [1245, 1245]]) {
      const px = await rawPixel(orig.buf, x, y);
      expect(near(px, [...WHITE, 255], 20), `corner ${x},${y} = ${px}`).toBe(true);
      expect(near(px, [...GREEN, 255], 80)).toBe(false);
      expect(near(px, [...YELLOW, 255], 80)).toBe(false);
    }
    // centre of the interior opening (bbox ~169,208,876×725) shows the photo
    const mid = await rawPixel(orig.buf, 400, 570);
    expect(near(mid, [...GREEN, 255]) || near(mid, [...YELLOW, 255]), `centre ${mid}`).toBe(true);
    await page.getByTestId('output-select').selectOption('1080');
    const fb = await download(page, info, 'approved-profile-1080.png');
    expect(imageSize(fb.buf)).toEqual({ type: 'png', w: 1080, h: 1080 });
  });

  test('timeline: original export is 2172×724; photo only in the right-side opening', async ({ page }, info) => {
    await page.goto('#/timeline-photo');
    await expect(page.getByTestId('upload-cta')).toBeVisible();
    await page.getByTestId('photo-input').setInputFiles(photo);
    const orig = await download(page, info, 'approved-timeline-original.png');
    expect(imageSize(orig.buf)).toEqual({ type: 'png', w: 2172, h: 724 });
    // left-side artwork must not show the test photo
    const left = await rawPixel(orig.buf, 400, 360);
    expect(near(left, [...GREEN, 255], 80)).toBe(false);
    expect(near(left, [...YELLOW, 255], 80)).toBe(false);
    // default fill places the photo in the right-side window (~x1403–2170)
    const win = await rawPixel(orig.buf, 1786, 360);
    expect(near(win, [...GREEN, 255]) || near(win, [...YELLOW, 255]), `window ${win}`).toBe(true);
  });
});

test('write sample profile and timeline exports for review (desktop)', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'one sample set is enough');
  const samplePhoto = path.join(path.dirname(FIX), 'sample-photo.jpg');
  await page.goto('#/profile-picture');
  await page.getByTestId('photo-input').setInputFiles(samplePhoto);
  await page.getByTestId('output-select').selectOption('original');
  const profile = await download(page, info, 'sample-profile.png');
  writeFileSync(path.join(SHOTS, 'sample-profile.png'), profile.buf);
  await page.goto('#/timeline-photo');
  await page.getByTestId('photo-input').setInputFiles(samplePhoto);
  const timeline = await download(page, info, 'sample-timeline.png');
  writeFileSync(path.join(SHOTS, 'sample-timeline.png'), timeline.buf);
  expect(imageSize(profile.buf)).toEqual({ type: 'png', w: 1254, h: 1254 });
  expect(imageSize(timeline.buf)).toEqual({ type: 'png', w: 2172, h: 724 });
});
