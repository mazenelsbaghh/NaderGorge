import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium, expect } from '@playwright/test';

const previewUrl = process.env.HLS_PREVIEW_URL || 'http://127.0.0.1:8738/dev/youtube-hls';

function isQualityMedia(response, quality) {
  const url = new URL(response.url());
  return url.pathname === '/api/dev/youtube-hls'
    && url.searchParams.get('media') === quality
    && url.searchParams.has('part')
    && response.ok();
}

test('live YouTube HLS quality changes keep playback and speed in the platform player',
  { timeout: 90_000 }, async () => {
    const browser = await chromium.launch(process.env.HLS_CHROME_EXECUTABLE
      ? { executablePath: process.env.HLS_CHROME_EXECUTABLE, headless: true }
      : { channel: 'chrome', headless: true });
    try {
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      page.on('response', response => {
        if (response.url().includes('/api/dev/youtube-hls') && response.status() >= 400) {
          errors.push(`Preview media HTTP ${response.status()}`);
        }
      });

      await page.goto(previewUrl, { waitUntil: 'domcontentloaded' });
      const quality = page.getByRole('combobox', { name: 'جودة الفيديو' });
      await quality.waitFor({ timeout: 20_000 });
      await expect(page.getByText('الجودة', { exact: true })).toBeVisible();
      assert.equal(await quality.inputValue(), 'auto');
      const available = await quality.locator('option').evaluateAll(options =>
        options.map(option => option.value));
      assert.ok(available.includes('144') && available.includes('360'),
        'The live preview must expose both 144p and 360p');

      const video = page.frameLocator('iframe[src*="youtube-hls"]').locator('video');
      await page.getByRole('button', { name: 'تشغيل الفيديو', exact: true }).click();
      await expect.poll(() => video.evaluate(v => v.currentTime), { timeout: 20_000 }).toBeGreaterThan(1);

      await Promise.all([
        page.waitForResponse(response => isQualityMedia(response, '144'), { timeout: 15_000 }),
        quality.selectOption('144'),
      ]);
      await expect.poll(() => video.evaluate(v => v.videoHeight), { timeout: 15_000 }).toBe(144);
      await page.getByRole('combobox', { name: 'سرعة التشغيل' }).selectOption('1.25');
      const before = await video.evaluate(element => ({
        time: element.currentTime, source: element.currentSrc,
      }));
      await Promise.all([
        page.waitForResponse(response => isQualityMedia(response, '360'), { timeout: 15_000 }),
        quality.selectOption('360'),
      ]);
      await expect.poll(() => video.evaluate(v => v.videoHeight), { timeout: 15_000 }).toBe(360);
      await expect.poll(() => video.evaluate(v => v.currentTime), { timeout: 15_000 }).toBeGreaterThan(before.time + 1);
      const after = await video.evaluate(element => ({
        time: element.currentTime, source: element.currentSrc,
        paused: element.paused, rate: element.playbackRate, error: element.error?.message ?? null,
      }));
      assert.equal(await quality.inputValue(), '360');
      assert.equal(after.source, before.source);
      assert.ok(after.time > before.time + 1);
      assert.equal(after.paused, false);
      assert.equal(after.rate, 1.25);
      assert.equal(after.error, null);

      await page.getByRole('button', { name: 'معاينة عرض الموبايل' }).click();
      assert.ok((await page.getByRole('region', { name: 'معاينة مشغل الدرس' }).boundingBox()).width <= 390);
      await expect(quality).toBeInViewport({ ratio: 1 });

      // Simulate WebKit offering video-only fullscreen alongside container fullscreen.
      await video.evaluate(v => { Object.defineProperty(v, 'webkitEnterFullscreen', { value() {} }); });
      await page.getByRole('button', { name: 'ملء الشاشة', exact: true }).click();
      const surface = page.getByRole('region', { name: 'مشغل الفيديو', exact: true });
      await expect.poll(async () => (await surface.boundingBox())?.width).toBeGreaterThanOrEqual(1438);
      await expect(quality).toBeInViewport({ ratio: 1 });
      assert.equal(await quality.inputValue(), '360');
      const fullscreenTime = await video.evaluate(v => v.currentTime);
      await quality.selectOption('auto');
      await expect(quality).toHaveValue('auto');
      await expect.poll(() => video.evaluate(v => v.currentTime), { timeout: 15_000 }).toBeGreaterThan(fullscreenTime + 1);
      assert.deepEqual(errors, []);
    } finally {
      await browser.close();
    }
  });
