/**
 * Content script for Sotaf Video Filter.
 * Detects video elements on the page and manages the WebGL overlay rendering.
 */

import { VideoRenderer } from './renderer';
import type { FilterType } from './shaders';

/** Store active renderers per video element */
const renderers = new Map<HTMLVideoElement, VideoRenderer>();

/** Current global settings */
interface Settings {
  enabled: boolean;
  filter: FilterType;
}

let currentSettings: Settings = {
  enabled: false,
  filter: 'none',
};

/**
 * Load settings from chrome.storage
 */
async function loadSettings(): Promise<void> {
  return new Promise((resolve) => {
    chrome.storage.sync.get(
      { enabled: false, filter: 'none' },
      (items: { enabled?: boolean; filter?: string }) => {
        currentSettings.enabled = items.enabled ?? false;
        currentSettings.filter = (items.filter as FilterType) || 'none';
        resolve();
      }
    );
  });
}

/**
 * Apply renderer to a single video element
 */
function applyToVideo(video: HTMLVideoElement): void {
  // Skip if already handled or not suitable
  if (renderers.has(video)) return;
  if (video.dataset.sotafHandled === 'true') return;

  // Skip very small elements (likely avatars / icons)
  const rect = video.getBoundingClientRect();
  if (rect.width < 160 || rect.height < 90) return;

  const renderer = new VideoRenderer();
  renderers.set(video, renderer);

  if (currentSettings.enabled) {
    renderer.attach(video);
    renderer.setFilter(currentSettings.filter);
  }

  video.dataset.sotafHandled = 'true';
}

/**
 * Scan page for video elements
 */
function scanForVideos(): void {
  const videos = document.querySelectorAll<HTMLVideoElement>('video');
  for (const video of videos) {
    applyToVideo(video);
  }
}

/**
 * Observe dynamically added video elements
 */
function setupObserver(): void {
  const observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      for (const node of mutation.addedNodes) {
        if (node instanceof HTMLVideoElement) {
          applyToVideo(node);
        } else if (node instanceof Element) {
          const videos = node.querySelectorAll<HTMLVideoElement>('video');
          for (const video of videos) {
            applyToVideo(video);
          }
        }
      }
    }
  });

  observer.observe(document.body, {
    childList: true,
    subtree: true,
  });
}

/**
 * Apply current settings to all known renderers
 */
function syncSettingsToAll(): void {
  for (const [video, renderer] of renderers) {
    if (currentSettings.enabled) {
      renderer.attach(video);
      renderer.setFilter(currentSettings.filter);
    } else {
      renderer.detach();
    }
  }
}

/**
 * Apply settings update
 */
function applySettings(msg: { enabled?: boolean; filter?: string }): void {
  if (msg.enabled !== undefined) {
    currentSettings.enabled = msg.enabled;
  }
  if (msg.filter !== undefined) {
    currentSettings.filter = msg.filter as FilterType;
  }
  syncSettingsToAll();
}

/**
 * Listen for settings changes from popup (chrome.runtime)
 */
function setupMessageListener(): void {
  chrome.runtime.onMessage.addListener(
    (message: { type: string; enabled?: boolean; filter?: string }, _sender, sendResponse) => {
      if (message.type === 'UPDATE_SETTINGS') {
        applySettings(message);
        sendResponse({ success: true });
      } else if (message.type === 'GET_STATUS') {
        sendResponse({
          enabled: currentSettings.enabled,
          filter: currentSettings.filter,
          videoCount: renderers.size,
        });
      }
      return true;
    }
  );
}

/**
 * Listen for test commands via window.postMessage (for Playwright testing)
 */
function setupTestBridge(): void {
  window.addEventListener('message', (event) => {
    if (event.source !== window) return;
    const data = event.data || {};
    if (data.type === 'SOTAF_SET_FILTER') {
      applySettings({ enabled: data.enabled, filter: data.filter });
    }
  });
}

/**
 * Main initialization
 */
async function main(): Promise<void> {
  await loadSettings();

  // Initial scan
  scanForVideos();

  // Watch for new videos
  if (document.body) {
    setupObserver();
  } else {
    document.addEventListener('DOMContentLoaded', () => setupObserver());
  }

  setupMessageListener();
  setupTestBridge();
}

// Start
main().catch(console.error);
