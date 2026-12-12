import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const base = process.env.YOTRIP_WEB_URL || 'http://127.0.0.1:8188';
const browser = await chromium.launch({ args: ['--no-proxy-server', '--disable-gpu'] });
const readyGlobe = `<!doctype html><script>
  window.YoTripGlobe = { ready: true, receive() {} };
  parent.postMessage({ bridgeVersion: 1, event: 'rendererReady', data: { texturesReady: true } }, location.origin);
</script>`;

async function mobilePage() {
  const context = await browser.newContext({ locale: 'zh-CN', viewport: { width: 390, height: 844 }, hasTouch: true });
  await context.route('**/api/v1/**', route => {
    if (new URL(route.request().url()).pathname.includes('/users/')) {
      return route.fulfill({ status: 404, json: { message: 'No demo fixture' } });
    }
    return route.fulfill({ json: { items: [] } });
  });
  const page = await context.newPage();
  const start = new Date('2026-01-01T00:00:00Z');
  await page.clock.install({ time: start });
  await page.clock.pauseAt(new Date(start.getTime() + 100));
  return { context, page };
}

try {
  const { context, page } = await mobilePage();
  const globeResponse = Promise.withResolvers();
  const atlasResponse = Promise.withResolvers();
  let globeRequests = 0;
  const attemptedAtlases = new Set();
  await context.route('**/globe/index.html', async route => {
    globeRequests++;
    await globeResponse.promise;
    await route.fulfill({ contentType: 'text/html', body: readyGlobe });
  });
  await context.route('**/globe/textures/planet-*.png', async route => {
    const filename = new URL(route.request().url()).pathname.split('/').at(-1);
    attemptedAtlases.add(filename);
    await atlasResponse.promise;
    if (filename === 'planet-chat.png') return route.fulfill({ status: 503 });
    const body = await readFile(new URL(`../../../packages/globe/public/textures/${filename}`, import.meta.url));
    return route.fulfill({ contentType: 'image/png', body });
  });
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  const nav = page.locator('.bottom-nav .planet-atlas');
  const loadedStills = () => nav.evaluateAll(icons => Promise.all(icons.map(async icon => {
    const background = getComputedStyle(icon).backgroundImage;
    if (!background.startsWith('url("data:image/webp;')) return false;
    const image = new Image();
    image.src = background.slice(5, -2);
    await image.decode();
    return image.naturalWidth === 96;
  })));

  await nav.first().waitFor();
  const globeLoading=page.locator('.globe-entrance-loading .earth-spinner');
  const elapsed = await page.evaluate(() => performance.now());
  await page.clock.fastForward(799 - elapsed);
  assert.equal(await globeLoading.count(), 0, 'the first 799 ms show no loading globe');
  await page.clock.fastForward(1);
  await globeLoading.waitFor({timeout:3000});
  await page.clock.resume();
  assert.deepEqual(await loadedStills(), [true, true, true, true]);
  await page.getByRole('button', { name: '搜索国家或城市' }).tap();
  await page.getByPlaceholder('搜索国家或城市').waitFor();
  await page.getByRole('button', { name: '关闭', exact: true }).tap();

  await page.clock.fastForward(17_000);
  await page.getByRole('button', { name: '重新加载地球', exact: true }).waitFor();
  await globeLoading.waitFor();
  assert.equal(await globeLoading.evaluate(el=>getComputedStyle(el).animationName),'earth-loader-spin');
  assert.equal(globeRequests, 1, 'slow startup keeps the original iframe request');
  assert.equal(attemptedAtlases.size, 0, 'atlases do not compete with the startup downloads');
  assert.equal(await page.locator('.globe-fallback').count(), 0, 'the opening globe remains visible');

  globeResponse.resolve();
  await page.locator('.globe-entrance-scene[data-entrance=settled]').waitFor();
  await globeLoading.waitFor({state:'detached'});
  const communityRequest = page.waitForRequest(request => request.url().endsWith('planet-community.png'));
  await page.locator('[data-tab="community"]').click();
  await communityRequest;
  assert.deepEqual(await loadedStills(), [true, true, true, true], 'delayed atlases leave all four stills intact');
  atlasResponse.resolve();
  await page.waitForFunction(() => getComputedStyle(document.querySelector('[data-planet="community"]')).backgroundImage.includes('planet-community.png'));
  assert.ok(!attemptedAtlases.has('planet-chat.png'), 'the inactive chat atlas stays unloaded');
  const chatFailure = page.waitForResponse(response => response.url().endsWith('planet-chat.png') && response.status() === 503);
  await page.locator('[data-tab="chat"]').click();
  await chatFailure;
  assert.ok((await loadedStills())[2], 'a failed atlas leaves its still visible');
  await context.close();

  const fast = await mobilePage();
  await fast.page.addInitScript(() => {
    window.spinnerShown = false;
    new MutationObserver(() => {
      if (document.querySelector('.globe-entrance-loading')) window.spinnerShown = true;
    }).observe(document, { subtree: true, childList: true });
  });
  await fast.context.route('**/globe/index.html', route => route.fulfill({ contentType: 'text/html', body: readyGlobe }));
  await fast.page.goto(base);
  await fast.page.locator('.globe-entrance-scene:not([data-entrance=waiting])').waitFor();
  await fast.page.clock.fastForward(1000);
  assert.equal(await fast.page.evaluate(() => window.spinnerShown), false, 'a fast globe never shows the delayed indicator');
  await fast.context.close();

  const second = await mobilePage();
  const firstRequest = Promise.withResolvers();
  let attempts = 0;
  await second.context.route('**/globe/index.html', async route => {
    if (++attempts === 1) {
      await firstRequest.promise;
      return;
    }
    await route.fulfill({ contentType: 'text/html', body: readyGlobe });
  });
  await second.page.goto(base, { waitUntil: 'domcontentloaded' });
  await second.page.locator('.globe-frame').waitFor();
  await second.page.clock.fastForward(17_000);
  await second.page.clock.resume();
  await second.page.getByRole('button', { name: '重新加载地球', exact: true }).tap();
  await second.page.locator('.globe-entrance-scene[data-entrance=settled]').waitFor();
  assert.equal(attempts, 2, 'the visible retry button can restart a truly stalled attempt');
  firstRequest.resolve();
  await second.context.close();
  console.log('globe-first-open: stills, deferred atlases, slow startup and manual retry passed');
} finally {
  await browser.close();
}
