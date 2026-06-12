/**
 * Playwright test for Sotaf Video Filter Chrome Extension on Bilibili.
 * Uses the real Chrome installation on the system.
 *
 * Usage:
 *   node test/bilibili-test.js
 */

const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const EXTENSION_PATH = path.resolve(__dirname, '..', 'dist');
const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BILIBILI_URL = 'https://www.bilibili.com/video/BV1GJ411x7z7';
const SCREENSHOT_DIR = path.resolve(__dirname, '..', 'screenshots');

function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

async function main() {
  console.log('=== Sotaf Video Filter - Bilibili Test (Real Chrome) ===\n');

  // Check extension
  if (!fs.existsSync(EXTENSION_PATH)) {
    console.error(`ERROR: Extension not found at ${EXTENSION_PATH}`);
    console.error('Run "npm run build" first.');
    process.exit(1);
  }

  // Check Chrome
  if (!fs.existsSync(CHROME_PATH)) {
    console.error(`ERROR: Chrome not found at ${CHROME_PATH}`);
    process.exit(1);
  }

  if (!fs.existsSync(SCREENSHOT_DIR)) {
    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  }

  // Launch real Chrome with extension loaded
  console.log(`Launching Chrome: ${CHROME_PATH}`);
  const userDataDir = path.resolve(__dirname, '..', '.test-user-data');

  const browser = await chromium.launchPersistentContext(userDataDir, {
    executablePath: CHROME_PATH,
    headless: false,
    args: [
      `--disable-extensions-except=${EXTENSION_PATH}`,
      `--load-extension=${EXTENSION_PATH}`,
      '--no-sandbox',
      '--disable-gpu',
      '--autoplay-policy=no-user-gesture-required', // allow autoplay for testing
    ],
    viewport: { width: 1280, height: 720 },
  });

  const page = await browser.newPage();

  // ============================================================
  // Step 1: Navigate to Bilibili
  // ============================================================
  console.log(`\n[1/5] Navigating to: ${BILIBILI_URL}`);
  try {
    await page.goto(BILIBILI_URL, { waitUntil: 'networkidle', timeout: 45000 });
  } catch (e) {
    console.log('  Navigation timeout, continuing...');
  }
  console.log('  Page loaded, waiting for content to settle...');
  await sleep(6000);

  await page.screenshot({
    path: path.join(SCREENSHOT_DIR, '01-bilibili-loaded.png'),
  });
  console.log('  Screenshot saved: 01-bilibili-loaded.png');

  // ============================================================
  // Step 2: Detect video elements
  // ============================================================
  console.log(`\n[2/5] Detecting video elements...`);
  const videoInfo = await page.evaluate(() => {
    const videos = document.querySelectorAll('video');
    return Array.from(videos).map((v, i) => ({
      index: i,
      readyState: v.readyState,
      videoWidth: v.videoWidth,
      videoHeight: v.videoHeight,
      paused: v.paused,
      duration: v.duration,
      rect: v.getBoundingClientRect(),
    }));
  });
  console.log(`  Videos found: ${videoInfo.length}`);
  videoInfo.forEach(v => console.log(`    [${v.index}] ${v.videoWidth}x${v.videoHeight} paused=${v.paused} rect=${JSON.stringify({w:Math.round(v.rect.width),h:Math.round(v.rect.height)})}`));

  if (videoInfo.length === 0) {
    console.log('  No videos found, aborting.');
    await browser.close();
    return;
  }

  // ============================================================
  // Step 3: Trigger video playback
  // ============================================================
  console.log(`\n[3/5] Triggering video playback...`);

  // Try clicking the video to start playback (Bilibili may need interaction)
  await page.evaluate(() => {
    const v = document.querySelector('video');
    if (v) {
      v.muted = true;
      v.play().catch(e => console.error('play error:', e));
    }
  });
  await sleep(3000);

  // Try clicking play button in Bilibili UI
  try {
    const playBtn = await page.$('.bpx-player-ctrl-play');
    if (playBtn) await playBtn.click();
  } catch (_) {}
  await sleep(3000);

  const playingState = await page.evaluate(() => {
    const v = document.querySelector('video');
    return v ? { paused: v.paused, currentTime: v.currentTime, readyState: v.readyState } : null;
  });
  console.log(`  Video state:`, JSON.stringify(playingState));

  await page.screenshot({
    path: path.join(SCREENSHOT_DIR, '02-video-playing.png'),
  });
  console.log('  Screenshot saved: 02-video-playing.png');

  // ============================================================
  // Step 4: Test RAVU filter
  // ============================================================
  console.log(`\n[4/5] Testing RAVU filter...`);

  // Enable + RAVU via postMessage bridge in content.ts
  await page.evaluate(() => {
    window.postMessage({
      type: 'SOTAF_SET_FILTER',
      enabled: true,
      filter: 'ravu',
    }, '*');
  });
  await sleep(3000);

  // Check if canvas overlay appeared
  const ravuState = await page.evaluate(() => {
    const canvases = document.querySelectorAll('canvas');
    const videoOpacity = document.querySelector('video')?.style.opacity;
    return {
      canvasCount: canvases.length,
      videoOpacity: videoOpacity,
      canvases: Array.from(canvases).map(c => ({
        w: c.width, h: c.height, zIndex: c.style.zIndex,
      })),
    };
  });
  console.log(`  RAVU state:`, JSON.stringify(ravuState));

  await page.screenshot({
    path: path.join(SCREENSHOT_DIR, '03-ravu-filter.png'),
  });
  console.log('  Screenshot saved: 03-ravu-filter.png');

  // ============================================================
  // Step 5: Test artCNN filter
  // ============================================================
  console.log(`\n[5/5] Testing artCNN filter...`);

  await page.evaluate(() => {
    window.postMessage({
      type: 'SOTAF_SET_FILTER',
      enabled: true,
      filter: 'artcnn',
    }, '*');
  });
  await sleep(3000);

  await page.screenshot({
    path: path.join(SCREENSHOT_DIR, '04-artcnn-filter.png'),
  });
  console.log('  Screenshot saved: 04-artcnn-filter.png');

  // Disable filter
  await page.evaluate(() => {
    window.postMessage({
      type: 'SOTAF_SET_FILTER',
      enabled: false,
      filter: 'none',
    }, '*');
  });
  await sleep(1500);

  await page.screenshot({
    path: path.join(SCREENSHOT_DIR, '05-filter-disabled.png'),
  });
  console.log('  Screenshot saved: 05-filter-disabled.png');

  // ============================================================
  // Summary
  // ============================================================
  console.log('\n=== Test Complete ===');
  console.log(`Screenshots: ${SCREENSHOT_DIR}`);
  console.log(`Filters tested: none -> ravu -> artcnn -> disabled`);

  await browser.close();

  // Clean temp profile
  try {
    fs.rmSync(userDataDir, { recursive: true, force: true });
  } catch (_) {}
}

main().catch(err => {
  console.error('Test failed:', err);
  process.exit(1);
});
