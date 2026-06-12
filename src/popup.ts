/**
 * Popup script for Sotaf Video Filter.
 * Drives the redesigned taskbar popup UI.
 */

type FilterType = 'none' | 'ravu' | 'artcnn';

interface VideoInfo {
  index: number;
  videoWidth: number;
  videoHeight: number;
  readyState: number;
}

interface Status {
  enabled: boolean;
  filter: FilterType;
  videoCount: number;
  videos?: VideoInfo[];
}

// ---- DOM refs ----
const $ = (id: string) => document.getElementById(id)!;

const loadingEl = $('loading') as HTMLDivElement;
const mainUI = $('mainUI') as HTMLDivElement;
const footerEl = $('footer') as HTMLDivElement;

const toggle = $('toggle') as HTMLInputElement;
const masterToggle = $('masterToggle') as HTMLDivElement;
const statusDot = $('statusDot') as HTMLSpanElement;
const toggleLabel = $('toggleLabel') as HTMLSpanElement;
const toggleSub = $('toggleSub') as HTMLSpanElement;

const videoCountEl = $('videoCount') as HTMLSpanElement;
const activeFilterEl = $('activeFilter') as HTMLSpanElement;
const filterStatCard = $('filterStatCard') as HTMLDivElement;

const filterCards = document.querySelectorAll('.filter-card') as NodeListOf<HTMLDivElement>;

const videoSection = $('videoSection') as HTMLDivElement;
const videoToggle = $('videoToggle') as HTMLSpanElement;
const videoHeader = $('videoHeader') as HTMLDivElement;
const videoItems = $('videoItems') as HTMLDivElement;

const footerDot = $('footerDot') as HTMLSpanElement;
const footerText = $('footerText') as HTMLSpanElement;

// ---- State ----
let currentFilter: FilterType = 'none';
let videoListOpen = false;

// ---- Messaging ----
async function sendMessage(msg: Record<string, unknown>): Promise<unknown> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) throw new Error('No active tab');
  return chrome.tabs.sendMessage(tab.id, msg);
}

// ---- UI updates ----
const FILTER_LABELS: Record<FilterType, string> = {
  none: 'None',
  ravu: 'RAVU',
  artcnn: 'artCNN',
};

function updateUI(status: Status): void {
  // Toggle
  toggle.checked = status.enabled;
  masterToggle.classList.toggle('active', status.enabled);

  if (status.enabled) {
    statusDot.className = 'dot on';
    toggleLabel.textContent = `Filter Active — ${FILTER_LABELS[status.filter]}`;
    toggleSub.textContent = 'Video rendering is being processed';
  } else {
    statusDot.className = 'dot off';
    toggleLabel.textContent = 'Filter Disabled';
    toggleSub.textContent = 'Click to enable video enhancement';
  }

  // Stats
  videoCountEl.textContent = String(status.videoCount);
  activeFilterEl.textContent = status.enabled ? FILTER_LABELS[status.filter] : '—';
  filterStatCard.classList.toggle('filter-active', status.enabled);

  // Filter cards
  currentFilter = status.filter;
  filterCards.forEach((card) => {
    const f = card.dataset.filter as FilterType;
    card.classList.toggle('active', f === status.filter);
    card.classList.toggle('disabled', !status.enabled);
  });

  // Video detail
  if (status.videoCount > 0 && status.videos) {
    videoSection.style.display = 'block';
    renderVideoList(status.videos);
  } else if (status.videoCount > 0) {
    videoSection.style.display = 'block';
    videoItems.innerHTML = `<div class="video-item"><span class="vid-icon">▶</span>${status.videoCount} video(s) detected</div>`;
  } else {
    videoSection.style.display = 'none';
  }

  // Footer
  updateFooter(status);
}

function updateFooter(status: Status): void {
  if (status.videoCount === 0) {
    footerDot.className = 'footer-dot inactive';
    footerText.textContent = 'No videos found on this page';
  } else if (status.enabled) {
    footerDot.className = 'footer-dot';
    footerText.textContent = `${status.videoCount} video(s) · ${FILTER_LABELS[status.filter]} active`;
  } else {
    footerDot.className = 'footer-dot inactive';
    footerText.textContent = `${status.videoCount} video(s) · filter off`;
  }
}

function renderVideoList(videos: VideoInfo[]): void {
  videoItems.innerHTML = '';
  videos.forEach((v) => {
    const item = document.createElement('div');
    item.className = 'video-item';
    item.innerHTML = `
      <span class="vid-icon">▶</span>
      <span class="vid-res">${v.videoWidth}×${v.videoHeight}</span>
      <span class="vid-status ${v.readyState >= 3 ? 'active' : 'idle'}">
        ${v.readyState >= 3 ? '● Playing' : '○ Loading'}
      </span>
    `;
    videoItems.appendChild(item);
  });
  videoItems.classList.toggle('open', videoListOpen);
}

function showError(msg: string): void {
  loadingEl.innerHTML = `
    <span style="color:#f43f5e;font-size:16px">✕</span>
    ${msg}
  `;
  footerDot.className = 'footer-dot error';
  footerText.textContent = msg;
}

// ---- Data loading ----
async function loadState(): Promise<void> {
  try {
    const status = (await sendMessage({ type: 'GET_STATUS' })) as Status;
    loadingEl.style.display = 'none';
    mainUI.style.display = 'block';
    footerEl.style.display = 'flex';
    updateUI(status);
  } catch (err) {
    showError('Failed to connect to page');
  }
}

// ---- Event listeners ----
toggle.addEventListener('change', async () => {
  const status = await sendMessage({ type: 'UPDATE_SETTINGS', enabled: toggle.checked, filter: currentFilter }) as Status;
  updateUI(status);
});

filterCards.forEach((card) => {
  card.addEventListener('click', async () => {
    if (!toggle.checked) return;
    const f = card.dataset.filter as FilterType;
    const status = await sendMessage({ type: 'UPDATE_SETTINGS', enabled: true, filter: f }) as Status;
    updateUI(status);
  });
});

videoHeader.addEventListener('click', () => {
  videoListOpen = !videoListOpen;
  videoToggle.classList.toggle('open', videoListOpen);
  videoItems.classList.toggle('open', videoListOpen);
});

// ---- Init ----
loadState();