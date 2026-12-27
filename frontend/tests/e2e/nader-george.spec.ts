import { expect, test } from '@playwright/test';

test('history scenes support pause, keyboard navigation and lesson playback', async ({
  page,
}) => {
  await page.route('https://www.youtube-nocookie.com/**', (route) =>
    route.fulfill({ body: '' })
  );
  await page.goto('/nader-george');
  await page.getByRole('button', { name: 'إيقاف العرض التلقائي' }).click();
  const next = page.getByRole('button', { name: 'المشهد التالي' });
  await next.click();
  await expect(page.getByText('القاهرة التاريخية')).toBeVisible();
  await next.press('ArrowLeft');
  await expect(page.getByText('ساحل الإسكندرية')).toBeVisible();
  await page.getByRole('button', { name: 'شاهد محاضرة' }).click();
  const player = page.getByRole('dialog');
  await expect(player).toContainText('الصف الثالث الثانوي');
  await expect(player.locator('iframe')).toHaveAttribute(
    'src',
    /embed\/yODtM9u1IvU/
  );
  await page.keyboard.press('Escape');
  await expect(player).toHaveCount(0);
  await next.click();
  await expect(page.getByText('أهرامات الجيزة')).toBeVisible();
});

test('mobile menu and gallery work with reduced motion', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  await page.goto('/nader-george');
  await expect(
    page.getByRole('button', { name: 'إيقاف العرض التلقائي' })
  ).toBeHidden();
  await page.getByRole('button', { name: 'القائمة' }).click();
  await page.getByRole('link', { name: 'عن الأستاذ' }).click();
  await expect(page).toHaveURL(/#about$/);
  const deck = page.getByRole('button', { name: 'عرض الصورة التالية' });
  await deck.press('Enter');
  await expect(page.getByText('02 / 04')).toBeVisible();
  await page.getByRole('button', { name: 'الكادر السابق' }).click();
  await expect(page.getByText('01 / 04')).toBeVisible();
  expect(errors).toEqual([]);
});

test('the gallery stays pinned and students can browse by class year', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 800 });
  await page.goto('/nader-george');
  await page.getByRole('button', { name: 'إيقاف العرض التلقائي' }).click();
  const portraits = page.locator('#home img[src$="/nader-pharaonic.webp"]');
  await expect(portraits).toHaveCount(2);
  await page.evaluate(() =>
    window.scrollTo({ top: innerHeight * 0.13, behavior: 'instant' })
  );
  await expect
    .poll(() =>
      portraits.evaluateAll((nodes) => {
        const [hero, frame] = nodes.map((el) => el.getBoundingClientRect());
        return Math.max(
          Math.abs(frame.x - hero.x),
          Math.abs(frame.y - hero.y),
          Math.abs(frame.width - hero.width)
        );
      })
    )
    .toBeLessThan(4);
  await page.evaluate(() =>
    window.scrollTo({ top: innerHeight * 1.22, behavior: 'instant' })
  );
  const title = page.getByText('متحف التاريخ', { exact: true });
  await expect(title).toBeInViewport();
  await expect(title).toHaveCSS('opacity', '1');
  await expect(page.locator('#home picture img')).toBeInViewport();
  for (const portrait of await portraits.all()) {
    const box = await portrait.boundingBox();
    expect(box!.x + box!.width / 2).toBeLessThan(1366 / 2);
    await expect(portrait).toHaveCSS('transform', 'none');
  }
  await page.getByRole('button', { name: '٢٠٢٤' }).click();
  const winners = page.locator('#honors button:has(img)');
  await expect(winners).toHaveCount(5);
  await page.getByRole('button', { name: '٢٠٢١' }).click();
  await expect(winners).toHaveCount(2);
  await page.getByRole('button', { name: 'الكل', exact: true }).click();
  await expect(winners).toHaveCount(14);
  await expect(page.locator('#honors nav')).toHaveCount(0);
  await page
    .locator('#honors')
    .evaluate((node) => node.scrollIntoView({ behavior: 'instant' }));
  await expect(winners.first()).toBeInViewport({ ratio: 1 });
  await expect(winners.last()).toBeInViewport({ ratio: 1 });
  await expect(page.locator('#courses a[href*="/packages/"]')).toHaveCount(3);
  await expect(page.locator('#lessons button:has(img)')).toHaveCount(3);
  await page.getByRole('button', { name: 'حسب الصف' }).click();
  await expect(page.getByRole('heading', { name: 'حصص لكل صف' })).toBeVisible();
});

test('the local theme survives reload and student details return focus to the selected portrait', async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await page.goto('/nader-george');
  const theme = page.getByRole('button', { name: 'الوضع الفاتح' });
  const main = page.getByRole('main');
  await expect(main).toHaveCSS('color-scheme', 'dark');
  await theme.click();
  await expect(main).toHaveCSS('color-scheme', 'light');
  await page.reload();
  await expect(theme).toHaveAttribute('aria-pressed', 'true');
  await expect(main).toHaveCSS('color-scheme', 'light');

  const hall = page.locator('#honors');
  const first = hall.getByRole('button', { name: 'ملك علي السيد' });
  await first.click();
  await expect(hall.getByText('الأولى على الجمهورية مكرر')).toBeVisible();
  const dialog = hall.getByRole('dialog');
  await expect(
    dialog.getByRole('heading', { name: 'ملك علي السيد' })
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(first).toBeFocused();
});

test('all fourteen names and photos fit the phone wall without a slider', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/nader-george#honors');
  const hall = page.locator('#honors');
  await hall.evaluate((el) => el.scrollIntoView({ behavior: 'instant' }));
  const winners = hall.getByRole('listitem');
  await expect(winners).toHaveCount(14);
  await expect(
    hall.getByRole('button', { name: /الصفحة|التالي|السابق/ })
  ).toHaveCount(0);
  await expect
    .poll(() =>
      winners
        .locator('img')
        .evaluateAll(
          (imgs) =>
            imgs.filter((img) => (img as HTMLImageElement).naturalWidth >= 200)
              .length
        )
    )
    .toBe(14);
  const boxes = await winners.evaluateAll((nodes) =>
    nodes.map((node) => node.getBoundingClientRect().toJSON())
  );
  expect(boxes[0].top).toBeGreaterThan(
    await hall
      .getByRole('group')
      .evaluate((el) => el.getBoundingClientRect().bottom)
  );
  expect(boxes[0].top).toEqual(boxes[2].top);
  expect(boxes[3].top).toBeGreaterThan(boxes[2].bottom);
  for (const box of boxes) {
    expect(box.left).toBeGreaterThanOrEqual(0);
    expect(box.right).toBeLessThanOrEqual(390);
    expect(box.bottom).toBeLessThanOrEqual(844);
  }
  await hall.getByRole('button', { name: 'هدير رضا' }).click();
  const detail = hall.getByRole('dialog');
  await expect(detail.getByAltText('الصورة الأصلية من الغلاف')).toBeVisible();
  await detail.getByRole('button', { name: 'رجوع للقاعة' }).click();
  await expect(detail).toHaveCount(0);
});

test('the camera zooms the existing frame and returns to the same wall position', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 800 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/nader-george');
  const hall = page.locator('#honors');
  await hall.evaluate((node) => node.scrollIntoView({ behavior: 'instant' }));
  const wall = hall.locator('ul');
  const portrait = wall.locator('button[aria-label="منة جاد"]');
  const before = await portrait.boundingBox();
  const scroll = await page.evaluate(() => window.scrollY);
  await portrait.click();
  await expect(hall.getByRole('dialog')).toBeVisible();
  await expect(wall.locator('li')).toHaveCount(14);
  await expect
    .poll(async () => (await portrait.boundingBox())!.width)
    .toBeGreaterThan(before!.width * 2);
  await expect
    .poll(async () => {
      const { x, width } = (await portrait.boundingBox())!;
      return Math.abs(x + width / 2 - 1366 * 0.56);
    })
    .toBeLessThan(3);
  await hall.getByRole('button', { name: 'رجوع للقاعة' }).click();
  await expect.poll(() => portrait.boundingBox()).toEqual(before);
  await expect(portrait).toBeFocused();
  expect(await page.evaluate(() => window.scrollY)).toBe(scroll);
});

test('the museum keeps the native proportions of the wall on resize', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/nader-george');
  const gallery = page.locator('#home picture img');
  for (const [width, height] of [
    [1705, 1250],
    [390, 844],
    [768, 1024],
    [2560, 1080],
    [853, 625],
  ]) {
    await page.setViewportSize({ width, height });
    await gallery.scrollIntoViewIfNeeded();
    const source =
      width / height <= 1.1 ? 'gallery-upright.webp' : 'gallery-hall.webp';
    await expect
      .poll(() => gallery.evaluate((el) => (el as HTMLImageElement).currentSrc))
      .toContain(source);
    await gallery.evaluate((el) => (el as HTMLImageElement).decode());
    const ratioError = await gallery.evaluate((el) => {
      const img = el as HTMLImageElement;
      const box = img.getBoundingClientRect();
      return Math.abs(
        box.width / box.height - img.naturalWidth / img.naturalHeight
      );
    });
    expect(ratioError).toBeLessThan(0.002);
    await expect(page.locator('#home picture + div')).toBeInViewport({
      ratio: 1,
    });
  }
});

test('a tap can enable sound before the music finishes loading', async ({
  page,
}) => {
  // Model a browser that requires an explicit gesture, even under automation.
  await page.addInitScript(() => {
    let tapped = false;
    window.addEventListener(
      'click',
      () => {
        tapped = true;
      },
      true
    );
    window.AudioContext = class extends AudioContext {
      constructor(options?: AudioContextOptions) {
        super(options);
        void this.suspend();
      }
      override resume() {
        return tapped
          ? super.resume()
          : Promise.reject(
              new DOMException('Gesture required', 'NotAllowedError')
            );
      }
    };
  });
  let release!: () => void;
  const delay = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/procession.mp3', async (route) => {
    await delay;
    await route.continue();
  });
  await page.goto('/nader-george', { waitUntil: 'domcontentloaded' });
  const sound = page.getByRole('button', {
    name: 'الموسيقى والمؤثرات الصوتية',
  });
  try {
    await expect(sound).toHaveAttribute('data-playback', 'waiting');
    await expect(sound).toBeEnabled();
    await sound.click();
    await expect(sound).toHaveAttribute('data-playback', 'loading');
  } finally {
    release();
  }
  await expect(sound).toHaveAttribute('data-playback', 'on');
  await expect(page.locator('#sound-hint')).toHaveCount(0);
  await sound.click();
  await expect(sound).toHaveAttribute('data-playback', 'off');
  await expect(page.locator('#sound-hint')).toHaveCount(0);
});

test('music stays on in the background, ducks for lessons and respects mute', async ({
  page,
}) => {
  await page.route('https://www.youtube-nocookie.com/**', (route) =>
    route.fulfill({ body: '' })
  );
  const requests: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/audio/nader-george/'))
      requests.push(request.url());
  });
  // Keep the real browser decoder, clock and audio graph in use.
  await page.addInitScript(() => {
    const ramp = AudioParam.prototype.setTargetAtTime;
    AudioParam.prototype.setTargetAtTime = function (value, time, duration) {
      document.documentElement.dataset.targetVolume = String(value);
      return ramp.call(this, value, time, duration);
    };
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (
      ...args: Parameters<typeof start>
    ) {
      if (this.loop) {
        const root = document.documentElement;
        const update = () => {
          root.dataset.music = this.context.state;
        };
        this.context.addEventListener('statechange', update);
        update();
      } else {
        document.documentElement.dataset.cue = String(args[1]);
      }
      return start.apply(this, args);
    };
  });
  await page.goto('/nader-george');
  const sound = page.getByRole('button', {
    name: 'الموسيقى والمؤثرات الصوتية',
  });
  const root = page.locator('html');
  await expect(root).toHaveAttribute('data-music', /running|suspended/);
  await page.getByRole('button', { name: 'إيقاف العرض التلقائي' }).click();
  await expect(sound).toHaveAttribute('aria-pressed', 'true');
  await expect(root).toHaveAttribute('data-music', 'running');
  await page.getByRole('button', { name: 'المشهد التالي' }).click();
  await expect(root).toHaveAttribute('data-cue', '1.5');
  const visibility = (hidden: boolean) =>
    page.evaluate((hidden) => {
      Object.defineProperty(document, 'hidden', {
        configurable: true,
        value: hidden,
      });
      document.dispatchEvent(new Event('visibilitychange'));
    }, hidden);
  await visibility(true);
  await page.evaluate(() => new Promise(requestAnimationFrame));
  await expect(root).toHaveAttribute('data-music', 'running');
  await visibility(false);
  await page.getByRole('button', { name: 'شاهد محاضرة' }).click();
  await expect(root).toHaveAttribute('data-music', 'running');
  await expect(root).toHaveAttribute('data-target-volume', '0.018');
  await page.keyboard.press('Escape');
  await expect(root).toHaveAttribute('data-target-volume', '0.23');
  await expect(root).toHaveAttribute('data-music', 'running');
  await sound.click();
  await expect(root).toHaveAttribute('data-music', 'suspended');
  await visibility(true);
  await visibility(false);
  await page.getByRole('button', { name: 'المشهد السابق' }).click();
  await expect(root).toHaveAttribute('data-music', 'suspended');
  await sound.click();
  await expect(root).toHaveAttribute('data-music', 'running');
  expect(requests).toHaveLength(2);
});

test('the navbar and its sound control stay available through the museum and sections', async ({
  page,
}) => {
  await page.goto('/nader-george');
  const bar = page.locator('main > header');
  const sound = bar.getByRole('button', { name: 'الموسيقى والمؤثرات الصوتية' });
  await page.evaluate(() =>
    window.scrollTo({ top: innerHeight * 1.15, behavior: 'instant' })
  );
  await expect(bar).toHaveAttribute('data-compact', 'true');
  await expect(sound).toBeInViewport({ ratio: 1 });
  const menu = bar.getByRole('button', { name: 'القائمة' });
  for (const id of ['honors', 'courses', 'home']) {
    if (await menu.isVisible()) await menu.click();
    const link = bar.locator('nav a[href="#' + id + '"]');
    await link.click();
    await expect(link).toHaveAttribute('aria-current', 'location');
    if (id === 'home') {
      await expect(bar).toHaveAttribute('data-compact', 'false');
    } else {
      await expect
        .poll(() =>
          page
            .locator('#' + id)
            .evaluate((section) =>
              Math.abs(
                section.getBoundingClientRect().top -
                  document
                    .querySelector('main > header')!
                    .getBoundingClientRect().bottom
              )
            )
        )
        .toBeLessThan(2);
    }
    await expect(sound).toBeInViewport({ ratio: 1 });
  }
});
