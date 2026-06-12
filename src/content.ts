import { VideoRenderer } from './core/renderer';
import { FilterRegistry } from './core/types';
import './filters/pass';
import './filters/ravu';
import './filters/artcnn';

type FilterType = string;

const renderers = new Map<HTMLVideoElement, VideoRenderer>();

interface Settings {
  enabled: boolean;
  filter: FilterType;
}

let currentSettings: Settings = {
  enabled: false,
  filter: 'none',
};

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

function applyToVideo(video: HTMLVideoElement): void {
  if (renderers.has(video)) return;
  if (video.dataset.sotafHandled === 'true') return;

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

function scanForVideos(): void {
  for (const video of document.querySelectorAll<HTMLVideoElement>('video')) {
    applyToVideo(video);
  }
}

function setupObserver(): void {
  const observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      for (const node of mutation.addedNodes) {
        if (node instanceof HTMLVideoElement) {
          applyToVideo(node);
        } else if (node instanceof Element) {
          for (const video of node.querySelectorAll<HTMLVideoElement>('video')) {
            applyToVideo(video);
          }
        }
      }
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });
}

async function syncSettingsToAll(): Promise<void> {
  for (const [video, renderer] of renderers) {
    if (currentSettings.enabled) {
      await renderer.attach(video);
      await renderer.setFilter(currentSettings.filter);
    } else {
      renderer.detach();
    }
  }
}

async function applySettings(msg: { enabled?: boolean; filter?: string }): Promise<void> {
  if (msg.enabled !== undefined) currentSettings.enabled = msg.enabled;
  if (msg.filter !== undefined) currentSettings.filter = msg.filter as FilterType;
  await syncSettingsToAll();
}

function setupMessageListener(): void {
  chrome.runtime.onMessage.addListener(
    (message: { type: string; enabled?: boolean; filter?: string }, _sender, sendResponse) => {
      if (message.type === 'UPDATE_SETTINGS') {
        applySettings(message).then(() => {
          sendResponse({
            enabled: currentSettings.enabled,
            filter: currentSettings.filter,
            videoCount: renderers.size,
          });
        });
        return true;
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

function setupTestBridge(): void {
  window.addEventListener('message', (event) => {
    if (event.source !== window) return;
    const data = event.data || {};
    if (data.type === 'SOTAF_SET_FILTER') {
      applySettings({ enabled: data.enabled, filter: data.filter });
    }
  });
}

async function main(): Promise<void> {
  await loadSettings();
  scanForVideos();
  if (document.body) {
    setupObserver();
  } else {
    document.addEventListener('DOMContentLoaded', () => setupObserver());
  }
  setupMessageListener();
  setupTestBridge();
}

main().catch(console.error);
