import { chromium } from 'playwright';
import { fileURLToPath } from 'url';
import path from 'path';
import fs from 'fs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.resolve(__dirname, '..', 'dist');
const BILIBILI_URL = 'https://www.bilibili.com/video/BV1MhEP6VEX2/';

function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

async function waitForVideo(page, timeout = 30000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const found = await page.evaluate(() => {
      const videos = document.querySelectorAll('video');
      for (const v of videos) {
        const rect = v.getBoundingClientRect();
        if (rect.width >= 160 && rect.height >= 90) return true;
      }
      return false;
    });
    if (found) return true;
    await sleep(1000);
  }
  return false;
}

async function main() {
  console.log('=== Sotaf Video Filter - Bilibili Test ===\n');

  if (!fs.existsSync(distDir)) {
    console.error('ERROR: dist/ not found. Run npm run build first.');
    process.exit(1);
  }

  console.log('Launching Chromium with extension...');
  const userDataDir = path.resolve(__dirname, '..', 'tmp-user-data');
  const browser = await chromium.launchPersistentContext(userDataDir, {
    headless: false,
    args: [
      `--disable-extensions-except=${distDir}`,
      `--load-extension=${distDir}`,
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--enable-unsafe-swiftshader',
      '--enable-webgpu',
      '--disable-gpu-sandbox',
      '--disable-blink-features=AutomationControlled',
    ],
    locale: 'zh-CN',
  });

  const page = await browser.newPage();

  page.on('console', msg => {
    const t = msg.text();
    if (t.includes('SOTAF') || t.includes('WebGPU') || t.includes('error') || msg.type() === 'error') {
      console.log(`[PAGE:${msg.type()}] ${t.substring(0, 300)}`);
    }
  });
  page.on('pageerror', err => console.log(`[PAGE_ERROR] ${err.message}`));

  // Navigate to Bilibili
  console.log(`\nNavigating to ${BILIBILI_URL} ...`);
  await page.goto(BILIBILI_URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
  console.log('Page loaded, waiting for video...');

  const found = await waitForVideo(page);
  if (!found) {
    console.log('WARNING: No video element found within timeout');
    await page.screenshot({ path: path.resolve(__dirname, 'bilibili-no-video.png'), fullPage: false });
  } else {
    console.log('Video element detected');
  }

  // Check content script presence by looking for canvas or dataset
  console.log('\n--- Test 1: Content Script Injected ---');
  await sleep(2000);
  const handled = await page.evaluate(() => {
    const v = document.querySelector('video');
    return v ? v.dataset.sotafHandled === 'true' : 'no video';
  });
  console.log(`video.dataset.sotafHandled: ${handled}`);

  // Try to find any canvas injected by extension
  const allCanvases = await page.evaluate(() => {
    const v = document.querySelector('video');
    if (!v) return [];
    const parent = v.parentElement;
    if (!parent) return [];
    return Array.from(parent.querySelectorAll('canvas')).map(c => ({
      id: c.id, w: c.width, h: c.height,
      style: c.getAttribute('style'),
      rect: c.getBoundingClientRect(),
    }));
  });
  console.log(`Canvases near video: ${JSON.stringify(allCanvases)}`);

  // Test 2: Enable via postMessage (test bridge)
  console.log('\n--- Test 2: Enable via window.postMessage ---');
  await page.evaluate(() => {
    window.postMessage({ type: 'SOTAF_SET_FILTER', enabled: true, filter: 'ravu' }, '*');
  });
  console.log('Sent SOTAF_SET_FILTER { enabled: true, filter: "ravu" }');
  await sleep(3000);

  // Check canvas after enable
  const canvasesAfter = await page.evaluate(() => {
    const v = document.querySelector('video');
    if (!v) return { found: false };
    const parent = v.parentElement;
    if (!parent) return { found: false };
    const canvases = parent.querySelectorAll('canvas');
    return {
      found: canvases.length > 0,
      count: canvases.length,
      details: Array.from(canvases).map(c => ({
        id: c.id, w: c.width, h: c.height,
        style: c.getAttribute('style'),
        rect: { x: c.getBoundingClientRect().x, y: c.getBoundingClientRect().y, w: c.getBoundingClientRect().width, h: c.getBoundingClientRect().height },
      })),
    };
  });
  console.log(`Canvas after enable: ${JSON.stringify(canvasesAfter)}`);

  // Test 3: Switch to artCNN
  console.log('\n--- Test 3: Switch to artCNN ---');
  await page.evaluate(() => {
    window.postMessage({ type: 'SOTAF_SET_FILTER', enabled: true, filter: 'artcnn' }, '*');
  });
  console.log('Sent SOTAF_SET_FILTER { enabled: true, filter: "artcnn" }');
  await sleep(1000);

  // Test 4: Disable
  console.log('\n--- Test 4: Disable ---');
  await page.evaluate(() => {
    window.postMessage({ type: 'SOTAF_SET_FILTER', enabled: false, filter: 'none' }, '*');
  });
  console.log('Sent SOTAF_SET_FILTER { enabled: false }');
  await sleep(1000);

  const canvasAfterDisable = await page.evaluate(() => {
    const v = document.querySelector('video');
    if (!v) return { found: false };
    const parent = v.parentElement;
    if (!parent) return { found: false };
    const canvases = parent.querySelectorAll('canvas');
    return { found: canvases.length > 0, count: canvases.length };
  });
  console.log(`Canvas after disable (should be 0): ${JSON.stringify(canvasAfterDisable)}`);

  // Test 5: Popup page
  console.log('\n--- Test 5: Popup Page ---');
  const extId = await page.evaluate(() => chrome.runtime.id).catch(() => null);
  console.log(`Extension ID from chrome.runtime.id: ${extId}`);

  // Try to find extension ID from service workers
  let foundExtId = extId;
  const swList = browser.serviceWorkers;
  if (swList && typeof swList.forEach === 'function') {
    swList.forEach((sw) => {
      const url = sw.url();
      if (!foundExtId && url.startsWith('chrome-extension://')) {
        foundExtId = url.split('/')[2];
      }
    });
  } else if (swList && swList.length !== undefined) {
    for (let i = 0; i < swList.length; i++) {
      const url = swList[i].url();
      if (url.startsWith('chrome-extension://')) {
        foundExtId = url.split('/')[2];
        break;
      }
    }
  }
  console.log(`Extension ID from service workers: ${foundExtId}`);

  if (foundExtId) {
    const popupUrl = `chrome-extension://${foundExtId}/popup.html`;
    console.log(`Opening popup: ${popupUrl}`);
    const popupPage = await browser.newPage();
    await popupPage.goto(popupUrl, { waitUntil: 'domcontentloaded', timeout: 10000 });
    await sleep(1500);
    const popupContent = await popupPage.evaluate(() => {
      const selects = document.querySelectorAll('select');
      const buttons = document.querySelectorAll('button');
      return {
        title: document.title,
        selectCount: selects.length,
        selectValues: Array.from(selects).map(s => s.value),
        buttonTexts: Array.from(buttons).map(b => b.textContent),
        bodyText: document.body?.innerText?.substring(0, 500),
      };
    });
    console.log(`Popup content: ${JSON.stringify(popupContent, null, 2)}`);
    await popupPage.close();
  } else {
    console.log('Could not determine extension ID, skipping popup test');
  }

  // Screenshot
  console.log('\n--- Screenshot ---');
  const shot = path.resolve(__dirname, 'bilibili-screenshot.png');
  await page.screenshot({ path: shot, fullPage: false });
  console.log(`Saved: ${shot}`);

  console.log('\n=== Test Complete ===');
  await sleep(500);
  await browser.close();
}

main().catch(err => {
  console.error('Test failed:', err);
  process.exit(1);
});
