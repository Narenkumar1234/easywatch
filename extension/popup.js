import { playSound } from './sounds.js';

const PRESET_INTERVALS = [
  { label: '10s', sec: 10 },
  { label: '30s', sec: 30 },
  { label: '1m', sec: 60 },
  { label: '5m', sec: 300 },
  { label: '15m', sec: 900 },
  { label: '1h', sec: 3600 }
];

const RING_RADIUS = 50;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

const state = {
  tabId: null,
  tab: null,
  isTabOverride: false,
  restrictedReason: null,
  watch: null,
  watches: {},
  settings: null,
  pendingPick: null,
  view: 'auto', // 'auto' | 'watchlist' | 'permission'
  permError: '',
  pendingStartConfig: null,
  formError: '',
  watchlistQuery: '',
  setup: {
    intervalSec: 60,
    isCustom: false,
    customNum: 45,
    customUnit: 's',
    jitter: false,
    maxRefreshes: 0,
    mode: 'element',
    ruleType: 'any',
    ruleText: '',
    sound: true,
    stopAfterChange: true
  }
};

const els = {
  topbarLeft: document.getElementById('topbar-left'),
  btnWatchlist: document.getElementById('btn-watchlist'),
  watchlistCount: document.getElementById('watchlist-count'),
  btnSettings: document.getElementById('btn-settings'),
  pageRow: document.getElementById('page-row'),
  pageFavicon: document.getElementById('page-favicon'),
  pageHost: document.getElementById('page-host'),
  pageTitle: document.getElementById('page-title'),
  mainBody: document.getElementById('main-body'),
  footerVersion: document.getElementById('footer-version')
};

function applyTheme(theme) {
  let resolved = theme;
  if (!resolved || resolved === 'system') {
    resolved =
      window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches
        ? 'dark'
        : 'light';
  }
  document.documentElement.setAttribute('data-theme', resolved);
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatDurationShort(sec) {
  const s = Math.max(1, Math.round(sec));
  if (s < 60) return `${s}s`;
  if (s % 3600 === 0) return `${s / 3600}h`;
  if (s % 60 === 0) return `${s / 60}m`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}m ${rem}s`;
}

function formatCountdown(remSec) {
  const s = Math.max(0, Math.ceil(remSec));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function formatClock(ts) {
  if (!ts) return '—';
  try {
    return new Date(ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  } catch {
    return '—';
  }
}

function parseFirstNumber(text) {
  const m = String(text ?? '').match(/[-+]?\d[\d,]*(?:\s\d{3})*(?:\.\d+)?/);
  if (!m) return null;
  const cleaned = m[0].replace(/[,\s]/g, '');
  const num = Number.parseFloat(cleaned);
  return Number.isFinite(num) ? num : null;
}

function computePercentDiff(before, after) {
  const a = parseFirstNumber(before);
  const b = parseFirstNumber(after);
  if (a === null || b === null || a === 0) return null;
  const pct = Math.round(((b - a) / Math.abs(a)) * 100);
  if (!Number.isFinite(pct) || pct === 0) return null;
  return pct > 0 ? `+${pct}%` : `${pct}%`;
}

function safeHost(url) {
  try {
    return new URL(url).hostname || url;
  } catch {
    return url || '';
  }
}

function safeOrigin(url) {
  try {
    return new URL(url).origin;
  } catch {
    return '';
  }
}

async function checkRestrictedUrl(url) {
  if (!url) return 'No page loaded in this tab.';
  const lower = url.toLowerCase();
  if (
    lower.startsWith('chrome://') ||
    lower.startsWith('chrome-extension://') ||
    lower.startsWith('edge://') ||
    lower.startsWith('about:') ||
    lower.startsWith('view-source:') ||
    lower.startsWith('devtools://')
  ) {
    return 'Browser internal pages cannot be inspected by extensions.';
  }
  if (
    lower.startsWith('https://chromewebstore.google.com') ||
    lower.startsWith('https://chrome.google.com/webstore')
  ) {
    return 'The Chrome Web Store does not allow extensions to run on its pages.';
  }
  if (lower.startsWith('file://')) {
    const allowed = await new Promise((resolve) => {
      if (!chrome.extension?.isAllowedFileSchemeAccess) {
        resolve(false);
        return;
      }
      chrome.extension.isAllowedFileSchemeAccess(resolve);
    });
    if (!allowed) {
      return 'Local file access is off. Enable "Allow access to file URLs" in extension settings to watch local files.';
    }
    return null;
  }
  if (!lower.startsWith('http://') && !lower.startsWith('https://')) {
    return 'EasyWatch only supports standard web pages.';
  }
  return null;
}

const FAVICON_GLOBE_SVG =
  '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<circle cx="12" cy="12" r="10"/>' +
  '<path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/>' +
  '<path d="M2 12h20"/>' +
  '</svg>';

function renderFavicon(container, favIconUrl, host) {
  container.innerHTML = '';
  const applyFallback = () => {
    const cleanHost = String(host || '').trim();
    const isIp = /^\d+(?:\.\d+){3}$/.test(cleanHost) || cleanHost.includes(':');
    const first = cleanHost.charAt(0);
    if (!isIp && /^[a-zA-Z]$/.test(first)) {
      container.textContent = first.toUpperCase();
    } else {
      container.innerHTML = FAVICON_GLOBE_SVG;
    }
  };

  if (favIconUrl && (favIconUrl.startsWith('http://') || favIconUrl.startsWith('https://') || favIconUrl.startsWith('data:'))) {
    const img = document.createElement('img');
    img.src = favIconUrl;
    img.alt = '';
    img.addEventListener('error', applyFallback);
    container.appendChild(img);
  } else {
    applyFallback();
  }
}

async function resolveTargetTab() {
  const params = new URLSearchParams(location.search);
  const overrideId = params.get('tab');
  if (overrideId && /^\d+$/.test(overrideId)) {
    state.isTabOverride = true;
    const id = Number(overrideId);
    try {
      const tab = await chrome.tabs.get(id);
      return tab;
    } catch {
      return { id, url: '', title: `Tab #${id}` };
    }
  }
  state.isTabOverride = false;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab || null;
}

async function refreshState(syncDefaults = false) {
  if (!state.tab) {
    state.tab = await resolveTargetTab();
    state.tabId = state.tab?.id ?? null;
  } else if (state.tabId) {
    try {
      state.tab = await chrome.tabs.get(state.tabId);
    } catch {}
  }

  const res = await chrome.runtime.sendMessage({
    type: 'ew-get-state',
    tabId: state.tabId
  });
  if (!res?.ok) return;

  state.watch = res.watch || null;
  state.watches = res.watches || {};
  state.settings = res.settings || {};
  state.pendingPick = res.pendingPick || null;

  applyTheme(state.settings.theme);

  const tabUrl = state.tab?.url || state.watch?.url || '';
  state.restrictedReason = await checkRestrictedUrl(tabUrl);

  if (syncDefaults && state.settings) {
    const defSec = state.settings.defaultIntervalSec || 60;
    const isPreset = PRESET_INTERVALS.some((p) => p.sec === defSec);
    state.setup.intervalSec = defSec;
    state.setup.isCustom = !isPreset;
    if (!isPreset) {
      state.setup.customNum = defSec;
      state.setup.customUnit = 's';
    }
    state.setup.jitter = Boolean(state.settings.jitter);
    state.setup.mode = state.settings.defaultMode === 'page' ? 'page' : 'element';
    state.setup.stopAfterChange = state.settings.stopAfterChange !== false;
  }

  if (state.pendingPick) {
    state.setup.mode = state.pendingPick.mode === 'page' ? 'page' : 'element';
  }
}

function updateTopbar() {
  const count = Object.keys(state.watches || {}).length;
  if (count > 0 && state.view !== 'watchlist') {
    els.watchlistCount.hidden = false;
    els.watchlistCount.textContent = String(count);
  } else {
    els.watchlistCount.hidden = true;
  }

  if (state.view === 'watchlist') {
    els.topbarLeft.innerHTML = `
      <button type="button" class="btn btn-icon" id="btn-back-from-list" title="Back" aria-label="Back">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <line x1="19" y1="12" x2="5" y2="12"/>
          <polyline points="12 19 5 12 12 5"/>
        </svg>
      </button>
      <span class="brand-name">Watch list</span>
    `;
    els.topbarLeft.querySelector('#btn-back-from-list').addEventListener('click', () => {
      state.view = 'auto';
      render();
    });
  } else {
    els.topbarLeft.innerHTML = `
      <span class="brand-mark" aria-hidden="true">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/>
          <circle cx="12" cy="12" r="3"/>
        </svg>
      </span>
      <span class="brand-name">EasyWatch</span>
    `;
  }
}

function updatePageRow(visible) {
  if (!visible || !state.tab) {
    els.pageRow.hidden = true;
    return;
  }
  const url = state.tab.url || state.watch?.url || '';
  const title = state.tab.title || state.watch?.title || url || 'Current tab';
  const host = safeHost(url);
  els.pageRow.hidden = false;
  els.pageHost.textContent = host;
  els.pageTitle.textContent = title;
  renderFavicon(els.pageFavicon, state.tab.favIconUrl || state.watch?.favIconUrl, host);
}

function renderSetup() {
  const s = state.setup;
  const pick = state.pendingPick;
  const hasPick = Boolean(pick && pick.mode === 'element' && pick.selector);

  const chipsHtml = PRESET_INTERVALS.map((p) => {
    const active = !s.isCustom && s.intervalSec === p.sec;
    return `<button type="button" class="interval-chip ${active ? 'active' : ''}" data-sec="${p.sec}">${p.label}</button>`;
  }).join('');

  els.mainBody.innerHTML = `
    <section class="step">
      <div class="step-head">
        <span class="step-title">Step 1 · Refresh every</span>
        <span class="mono" style="font-size:11px;color:var(--accent)">${formatDurationShort(s.intervalSec)}</span>
      </div>
      <div class="chip-grid">
        ${chipsHtml}
        <button type="button" class="interval-chip span-2 ${s.isCustom ? 'active' : ''}" id="btn-custom-interval">Custom</button>
      </div>
      ${
        s.isCustom
          ? `<div class="custom-row">
              <input type="number" min="1" max="86400" class="input input-sm mono" id="input-custom-num" value="${s.customNum}">
              <select class="select" id="select-custom-unit">
                <option value="s" ${s.customUnit === 's' ? 'selected' : ''}>seconds</option>
                <option value="m" ${s.customUnit === 'm' ? 'selected' : ''}>minutes</option>
                <option value="h" ${s.customUnit === 'h' ? 'selected' : ''}>hours</option>
              </select>
            </div>`
          : ''
      }
      <div class="toggle-row">
        <span class="toggle-label">Random ±10%</span>
        <label class="switch">
          <input type="checkbox" id="chk-jitter" ${s.jitter ? 'checked' : ''}>
          <span class="switch-track"></span>
        </label>
      </div>
      <div class="inline-num-row">
        <span>Stop after</span>
        <div class="inline-num-input">
          <input type="number" min="0" max="9999" id="input-max-refreshes" value="${s.maxRefreshes}">
          <span>refreshes (0 = never)</span>
        </div>
      </div>
    </section>

    <section class="step">
      <div class="step-head">
        <span class="step-title">Step 2 · Watch</span>
        ${
          s.mode === 'element' && hasPick
            ? `<div class="step-actions">
                <button type="button" class="btn-link" id="btn-repick">Re-pick</button>
                <span class="sep-slash">/</span>
                <button type="button" class="btn-link" style="color:var(--old-fg)" id="btn-clear-pick">Clear</button>
              </div>`
            : ''
        }
      </div>
      <div class="segmented">
        <button type="button" class="seg-btn ${s.mode === 'element' ? 'active' : ''}" data-mode="element">One element</button>
        <button type="button" class="seg-btn ${s.mode === 'page' ? 'active' : ''}" data-mode="page">Whole page</button>
      </div>
      ${
        s.mode === 'element'
          ? hasPick
            ? `<div class="target-card">
                <div class="target-card-head">
                  <span class="selector-chip" title="${escapeHtml(pick.selector)}">${escapeHtml(pick.label || pick.selector)}</span>
                  <span class="value-label">Current value</span>
                </div>
                <div class="value-preview">${escapeHtml(pick.preview || '(empty)')}</div>
              </div>`
            : `<button type="button" class="btn pick-btn" id="btn-pick-element">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <circle cx="12" cy="12" r="10"/>
                  <line x1="22" y1="12" x2="18" y2="12"/>
                  <line x1="6" y1="12" x2="2" y2="12"/>
                  <line x1="12" y1="6" x2="12" y2="2"/>
                  <line x1="12" y1="22" x2="12" y2="18"/>
                </svg>
                Pick element on page
              </button>`
          : `<div class="target-card">
              <div class="target-card-head">
                <span class="selector-chip">Whole page</span>
              </div>
              <div class="value-label">Checks visible page text (up to 20,000 chars).</div>
            </div>`
      }
    </section>

    <section class="step">
      <div class="step-head">
        <span class="step-title">Step 3 · Alert me when</span>
      </div>
      <select class="select input-full" id="select-rule">
        <option value="any" ${s.ruleType === 'any' ? 'selected' : ''}>Anything changes</option>
        <option value="contains" ${s.ruleType === 'contains' ? 'selected' : ''}>Text appears…</option>
        <option value="up" ${s.ruleType === 'up' ? 'selected' : ''}>Number goes up</option>
        <option value="down" ${s.ruleType === 'down' ? 'selected' : ''}>Number goes down</option>
      </select>
      ${
        s.ruleType === 'contains'
          ? `<input type="text" class="input input-full" id="input-rule-text" placeholder="Text to match (case-insensitive)" value="${escapeHtml(s.ruleText)}">`
          : ''
      }
      <div class="toggle-row">
        <span class="toggle-label">Play sound</span>
        <div class="toggle-right">
          <button type="button" class="btn-link" id="btn-test-sound">Test</button>
          <label class="switch">
            <input type="checkbox" id="chk-sound" ${s.sound ? 'checked' : ''}>
            <span class="switch-track"></span>
          </label>
        </div>
      </div>
      <div class="toggle-row">
        <span class="toggle-label">Stop refreshing after a change</span>
        <label class="switch">
          <input type="checkbox" id="chk-stop-after" ${s.stopAfterChange ? 'checked' : ''}>
          <span class="switch-track"></span>
        </label>
      </div>
    </section>

    ${state.formError ? `<div class="form-error">${escapeHtml(state.formError)}</div>` : ''}

    <button type="button" class="btn btn-primary cta-full" id="btn-start">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <polygon points="5 3 19 12 5 21 5 3"/>
      </svg>
      Start watching
    </button>
  `;

  // Wire Step 1 events
  els.mainBody.querySelectorAll('.interval-chip[data-sec]').forEach((btn) => {
    btn.addEventListener('click', () => {
      s.isCustom = false;
      s.intervalSec = Number(btn.dataset.sec);
      state.formError = '';
      render();
    });
  });

  els.mainBody.querySelector('#btn-custom-interval').addEventListener('click', () => {
    s.isCustom = true;
    const mult = s.customUnit === 'h' ? 3600 : s.customUnit === 'm' ? 60 : 1;
    s.intervalSec = Math.max(1, (Number(s.customNum) || 1) * mult);
    render();
  });

  if (s.isCustom) {
    const updateCustom = () => {
      const n = Math.max(1, Number(els.mainBody.querySelector('#input-custom-num').value) || 1);
      const u = els.mainBody.querySelector('#select-custom-unit').value;
      s.customNum = n;
      s.customUnit = u;
      const mult = u === 'h' ? 3600 : u === 'm' ? 60 : 1;
      s.intervalSec = n * mult;
      const badge = els.mainBody.querySelector('.step-head .mono');
      if (badge) badge.textContent = formatDurationShort(s.intervalSec);
    };
    els.mainBody.querySelector('#input-custom-num').addEventListener('input', updateCustom);
    els.mainBody.querySelector('#select-custom-unit').addEventListener('change', updateCustom);
  }

  els.mainBody.querySelector('#chk-jitter').addEventListener('change', (e) => {
    s.jitter = e.target.checked;
  });

  els.mainBody.querySelector('#input-max-refreshes').addEventListener('input', (e) => {
    s.maxRefreshes = Math.max(0, Number(e.target.value) || 0);
  });

  // Wire Step 2 events
  els.mainBody.querySelectorAll('.seg-btn[data-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      s.mode = btn.dataset.mode;
      state.formError = '';
      render();
    });
  });

  const startPicker = async () => {
    if (!state.tabId) return;
    const res = await chrome.runtime.sendMessage({
      type: 'ew-start-picker',
      tabId: state.tabId
    });
    if (!res?.ok) {
      state.formError = 'Could not start element picker on this page.';
      render();
      return;
    }
    if (!state.isTabOverride) {
      window.close();
    }
  };

  els.mainBody.querySelector('#btn-pick-element')?.addEventListener('click', startPicker);
  els.mainBody.querySelector('#btn-repick')?.addEventListener('click', startPicker);
  els.mainBody.querySelector('#btn-clear-pick')?.addEventListener('click', async () => {
    await chrome.runtime.sendMessage({ type: 'ew-clear-pick', tabId: state.tabId });
    state.pendingPick = null;
    render();
  });

  // Wire Step 3 events
  els.mainBody.querySelector('#select-rule').addEventListener('change', (e) => {
    s.ruleType = e.target.value;
    state.formError = '';
    render();
  });

  els.mainBody.querySelector('#input-rule-text')?.addEventListener('input', (e) => {
    s.ruleText = e.target.value;
  });

  els.mainBody.querySelector('#btn-test-sound').addEventListener('click', () => {
    playSound(state.settings?.sound || 'chime', state.settings?.volume ?? 0.7).catch(() => {});
  });

  els.mainBody.querySelector('#chk-sound').addEventListener('change', (e) => {
    s.sound = e.target.checked;
  });

  els.mainBody.querySelector('#chk-stop-after').addEventListener('change', (e) => {
    s.stopAfterChange = e.target.checked;
  });

  // Start watching button
  els.mainBody.querySelector('#btn-start').addEventListener('click', async () => {
    if (s.mode === 'element' && !hasPick) {
      state.formError = 'Pick an element first, or switch to Whole page.';
      render();
      return;
    }
    if (s.ruleType === 'contains' && !s.ruleText.trim()) {
      state.formError = 'Enter text to match for the alert rule.';
      render();
      return;
    }

    const url = state.tab?.url || '';
    const origin = safeOrigin(url);
    const config = {
      url,
      origin,
      title: state.tab?.title || '',
      favIconUrl: state.tab?.favIconUrl || '',
      mode: s.mode,
      selector: s.mode === 'element' ? pick.selector : '',
      label: s.mode === 'element' ? pick.label : 'Whole page',
      intervalSec: s.intervalSec,
      jitter: s.jitter,
      maxRefreshes: s.maxRefreshes,
      rule: { type: s.ruleType, text: s.ruleText.trim() },
      sound: s.sound,
      stopAfterChange: s.stopAfterChange,
      baseline: s.mode === 'element' ? pick.preview : undefined
    };

    if (origin && (origin.startsWith('http://') || origin.startsWith('https://'))) {
      const granted = await chrome.permissions.contains({ origins: [`${origin}/*`] });
      if (!granted) {
        state.pendingStartConfig = config;
        state.permError = '';
        state.view = 'permission';
        render();
        return;
      }
    }

    await startWatchWithConfig(config);
  });
}

async function startWatchWithConfig(config) {
  const res = await chrome.runtime.sendMessage({
    type: 'ew-start',
    tabId: state.tabId,
    config
  });
  if (!res?.ok) {
    state.formError = res?.error || 'Could not start watching this page.';
    state.view = 'auto';
    render();
    return;
  }
  state.watch = res.watch;
  state.pendingPick = null;
  state.pendingStartConfig = null;
  state.formError = '';
  state.view = 'auto';
  await refreshState(false);
  render();
}

function renderPermissionPrompt() {
  const url = state.pendingStartConfig?.url || state.watch?.url || state.tab?.url || '';
  const origin = safeOrigin(url);
  const host = safeHost(url) || 'this site';
  const targetLabel =
    state.pendingStartConfig?.label || state.watch?.label || 'the picked part';

  els.mainBody.innerHTML = `
    <div class="state-card">
      <div class="state-card-head">
        <span style="color:var(--accent);flex-shrink:0">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <rect x="3" y="11" width="18" height="11" rx="2" ry="2"/>
            <path d="M7 11V7a5 5 0 0 1 10 0v4"/>
          </svg>
        </span>
        <div>
          <div class="state-card-title">Allow EasyWatch on ${escapeHtml(host)}?</div>
          <div class="state-card-desc" style="margin-top:4px">
            Needed to read the part you picked after each refresh. Only this site.
          </div>
        </div>
      </div>
      <div class="target-card" style="background:var(--bg)">
        <div class="target-card-head">
          <span class="value-label">Target</span>
          <span class="selector-chip">${escapeHtml(targetLabel)}</span>
        </div>
      </div>
      ${state.permError ? `<div class="form-error">${escapeHtml(state.permError)}</div>` : ''}
      <div style="display:flex;gap:8px;padding-top:4px">
        <button type="button" class="btn btn-primary" style="flex:1" id="btn-allow-site">Allow on this site</button>
        <button type="button" class="btn btn-secondary" id="btn-deny-site">Not now</button>
      </div>
    </div>
  `;

  els.mainBody.querySelector('#btn-allow-site').addEventListener('click', async () => {
    if (!origin) return;
    let granted = false;
    try {
      granted = await chrome.permissions.contains({ origins: [`${origin}/*`] });
      if (!granted) {
        granted = await chrome.permissions.request({ origins: [`${origin}/*`] });
      }
    } catch {
      granted = false;
    }
    if (!granted) {
      state.permError = 'Permission was not granted. EasyWatch needs access to this site to refresh and check it.';
      render();
      return;
    }
    if (state.pendingStartConfig) {
      await startWatchWithConfig(state.pendingStartConfig);
    } else if (state.watch?.status === 'needs-permission') {
      await chrome.runtime.sendMessage({ type: 'ew-resume', tabId: state.tabId });
      state.view = 'auto';
      await refreshState(false);
      render();
    }
  });

  els.mainBody.querySelector('#btn-deny-site').addEventListener('click', () => {
    state.pendingStartConfig = null;
    state.permError = '';
    state.view = 'auto';
    render();
  });
}

function renderWatchingOrPaused() {
  const w = state.watch;
  const isPaused = w.status === 'paused' || w.status === 'stopped';
  const totalSec = Math.max(1, w.intervalSec || 60);
  const remSec =
    !isPaused && w.nextAt ? Math.max(0, (w.nextAt - Date.now()) / 1000) : totalSec;
  const ratio = isPaused ? 0 : Math.min(1, Math.max(0, remSec / totalSec));
  const dashOffset = RING_CIRCUMFERENCE * (1 - ratio);

  const statusLabel =
    w.status === 'watching' ? '● Watching' : w.status === 'paused' ? 'Paused' : 'Stopped';
  const statusClass =
    w.status === 'watching' ? 'watching' : w.status === 'paused' ? 'paused' : 'stopped';

  const hasHistory = Array.isArray(w.history) && w.history.length > 0;

  els.mainBody.innerHTML = `
    <div class="status-bar">
      <span class="status-pill ${statusClass}">${statusLabel}</span>
    </div>

    <div class="ring-wrap">
      <div class="ring-box ${isPaused ? 'paused' : ''}">
        <svg class="ring-svg" viewBox="0 0 120 120">
          <circle class="ring-track" cx="60" cy="60" r="${RING_RADIUS}"/>
          <circle class="ring-progress" id="ring-progress" cx="60" cy="60" r="${RING_RADIUS}"
            stroke-dasharray="${RING_CIRCUMFERENCE.toFixed(2)}"
            stroke-dashoffset="${dashOffset.toFixed(2)}"/>
        </svg>
        <div class="ring-center">
          <span class="ring-digits" id="ring-digits">${isPaused ? (w.status === 'stopped' ? 'Done' : 'Paused') : formatCountdown(remSec)}</span>
          <span class="ring-sub">${isPaused ? (w.status === 'stopped' ? 'limit reached' : 'paused') : 'next refresh'}</span>
        </div>
      </div>
    </div>

    <div class="stats-triad">
      <div class="stat-cell">
        <span class="stat-k">Every</span>
        <span class="stat-v">${formatDurationShort(w.intervalSec)}</span>
      </div>
      <div class="stat-cell">
        <span class="stat-k">Checks</span>
        <span class="stat-v">${w.refreshCount || 0}${w.maxRefreshes ? `/${w.maxRefreshes}` : ''}</span>
      </div>
      <div class="stat-cell">
        <span class="stat-k">Last check</span>
        <span class="stat-v">${formatClock(w.lastCheckAt)}</span>
      </div>
    </div>

    <div class="target-card">
      <div class="target-card-head">
        <span class="selector-chip" title="${escapeHtml(w.selector || w.label)}">${escapeHtml(w.label || w.selector)}</span>
        ${
          hasHistory
            ? `<button type="button" class="btn-link" id="btn-open-history">View changes (${w.history.length})</button>`
            : `<span class="no-change-tag">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <polyline points="20 6 9 17 4 12"/>
                </svg>
                No change yet
              </span>`
        }
      </div>
      <span class="value-label">Current value</span>
      <div class="value-preview">${escapeHtml(w.lastValue ?? w.baseline ?? '(empty)')}</div>
    </div>

    <div class="action-row-3">
      ${
        isPaused
          ? `<button type="button" class="btn btn-primary" id="btn-resume">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <polygon points="5 3 19 12 5 21 5 3"/>
              </svg>
              Resume
            </button>`
          : `<button type="button" class="btn btn-secondary" id="btn-pause">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/>
              </svg>
              Pause
            </button>`
      }
      <button type="button" class="btn btn-secondary" id="btn-refresh-now">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>
        </svg>
        Refresh
      </button>
      <button type="button" class="btn btn-danger-text" id="btn-stop">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <rect x="3" y="3" width="18" height="18" rx="2" ry="2"/>
        </svg>
        Stop
      </button>
    </div>
  `;

  els.mainBody.querySelector('#btn-open-history')?.addEventListener('click', () => {
    chrome.tabs.create({ url: chrome.runtime.getURL(`changes.html?tab=${w.tabId}`) });
  });

  els.mainBody.querySelector('#btn-pause')?.addEventListener('click', async () => {
    await chrome.runtime.sendMessage({ type: 'ew-pause', tabId: w.tabId });
    await refreshState(false);
    render();
  });

  els.mainBody.querySelector('#btn-resume')?.addEventListener('click', async () => {
    await chrome.runtime.sendMessage({ type: 'ew-resume', tabId: w.tabId });
    await refreshState(false);
    render();
  });

  els.mainBody.querySelector('#btn-refresh-now')?.addEventListener('click', async () => {
    await chrome.runtime.sendMessage({ type: 'ew-refresh-now', tabId: w.tabId });
    await refreshState(false);
    render();
  });

  els.mainBody.querySelector('#btn-stop')?.addEventListener('click', async () => {
    await chrome.runtime.sendMessage({ type: 'ew-stop', tabId: w.tabId });
    await refreshState(true);
    render();
  });
}

function renderChanged() {
  const w = state.watch;
  const latest = w.history?.[0] || {
    at: w.lastCheckAt,
    before: w.baseline,
    after: w.lastValue
  };
  const pct = computePercentDiff(latest.before, latest.after);

  els.mainBody.innerHTML = `
    <div class="status-bar">
      <span class="status-pill changed">
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>
        </svg>
        Change detected
      </span>
      <button type="button" class="btn-link" style="color:var(--text-secondary)" id="btn-stop-changed">Stop</button>
    </div>

    <div class="change-banner">
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/>
        <path d="M13.73 21a2 2 0 0 1-3.46 0"/>
      </svg>
      <span>Changed at ${escapeHtml(formatClock(latest.at))}</span>
    </div>

    <div class="diff-card">
      <div class="target-card-head">
        <span class="selector-chip" title="${escapeHtml(w.selector || w.label)}">${escapeHtml(w.label || w.selector)}</span>
      </div>
      <div class="diff-pair">
        <div class="diff-side">
          <span class="diff-cap">Before</span>
          <span class="diff-chip before" title="${escapeHtml(latest.before)}">${escapeHtml(latest.before || '(empty)')}</span>
        </div>
        <span style="color:var(--text-tertiary);flex-shrink:0">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/>
          </svg>
        </span>
        <div class="diff-side right">
          <span class="diff-cap" style="color:var(--new-fg)">After</span>
          <span class="diff-chip after" title="${escapeHtml(latest.after)}">
            <span>${escapeHtml(latest.after || '(empty)')}</span>
            ${pct ? `<span class="pct-chip">${escapeHtml(pct)}</span>` : ''}
          </span>
        </div>
      </div>
    </div>

    <div class="notice-bar">
      <span>Stopped after change</span>
      <button type="button" class="btn-link" id="btn-keep-watching">Keep watching</button>
    </div>

    <div class="stack-actions">
      <button type="button" class="btn btn-primary cta-full" id="btn-view-changes">
        View changes
      </button>
      <button type="button" class="btn btn-secondary cta-full" id="btn-go-tab">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/>
        </svg>
        Go to tab
      </button>
    </div>
  `;

  els.mainBody.querySelector('#btn-keep-watching').addEventListener('click', async () => {
    await chrome.runtime.sendMessage({ type: 'ew-keep-watching', tabId: w.tabId });
    await refreshState(false);
    render();
  });

  els.mainBody.querySelector('#btn-view-changes').addEventListener('click', () => {
    chrome.tabs.create({ url: chrome.runtime.getURL(`changes.html?tab=${w.tabId}`) });
  });

  els.mainBody.querySelector('#btn-go-tab').addEventListener('click', async () => {
    try {
      const tab = await chrome.tabs.update(w.tabId, { active: true });
      if (tab?.windowId !== undefined) {
        await chrome.windows.update(tab.windowId, { focused: true });
      }
      if (!state.isTabOverride) window.close();
    } catch {}
  });

  els.mainBody.querySelector('#btn-stop-changed').addEventListener('click', async () => {
    await chrome.runtime.sendMessage({ type: 'ew-stop', tabId: w.tabId });
    await refreshState(true);
    render();
  });
}

function renderNotFound() {
  const w = state.watch;
  els.mainBody.innerHTML = `
    <div class="status-bar">
      <span class="status-pill notfound">Element not found</span>
      <button type="button" class="btn-link" style="color:var(--text-secondary)" id="btn-stop-nf">Stop</button>
    </div>

    <div class="state-card error-tint">
      <div class="state-card-head">
        <span style="color:var(--old-fg);flex-shrink:0">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>
          </svg>
        </span>
        <div>
          <div class="state-card-title">We couldn't find the element you picked after the last refresh</div>
          <div class="mono" style="font-size:11px;color:var(--old-fg);margin-top:6px;word-break:break-all">${escapeHtml(w.selector)}</div>
        </div>
      </div>
    </div>

    <div class="stack-actions">
      <button type="button" class="btn btn-primary cta-full" id="btn-repick-nf">Re-pick element</button>
      <button type="button" class="btn btn-secondary cta-full" id="btn-whole-page-nf">Watch whole page instead</button>
    </div>
  `;

  els.mainBody.querySelector('#btn-repick-nf').addEventListener('click', async () => {
    await chrome.runtime.sendMessage({ type: 'ew-start-picker', tabId: w.tabId });
    if (!state.isTabOverride) window.close();
  });

  els.mainBody.querySelector('#btn-whole-page-nf').addEventListener('click', async () => {
    await chrome.runtime.sendMessage({ type: 'ew-switch-to-page', tabId: w.tabId });
    await refreshState(false);
    render();
  });

  els.mainBody.querySelector('#btn-stop-nf').addEventListener('click', async () => {
    await chrome.runtime.sendMessage({ type: 'ew-stop', tabId: w.tabId });
    await refreshState(true);
    render();
  });
}

function renderRestricted() {
  const watchCount = Object.keys(state.watches || {}).length;
  els.mainBody.innerHTML = `
    <div class="empty-state">
      <div class="empty-icon">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="12" cy="12" r="10"/>
          <line x1="4.93" y1="4.93" x2="19.07" y2="19.07"/>
        </svg>
      </div>
      <div style="font-size:13px;font-weight:600;color:var(--text)">EasyWatch can't run on this page</div>
      <div style="font-size:12px;line-height:17px">${escapeHtml(state.restrictedReason)}</div>
      ${
        watchCount > 0
          ? `<button type="button" class="btn btn-secondary" style="margin-top:6px" id="btn-open-list-restricted">Open watch list (${watchCount})</button>`
          : ''
      }
    </div>
  `;
  els.mainBody.querySelector('#btn-open-list-restricted')?.addEventListener('click', () => {
    state.view = 'watchlist';
    render();
  });
}

function renderWatchlist() {
  const all = Object.values(state.watches || {}).sort(
    (a, b) => (b.createdAt || 0) - (a.createdAt || 0)
  );
  const q = state.watchlistQuery.trim().toLowerCase();
  const filtered = q
    ? all.filter(
        (w) =>
          (w.title || '').toLowerCase().includes(q) ||
          (w.url || '').toLowerCase().includes(q) ||
          (w.selector || '').toLowerCase().includes(q) ||
          (w.label || '').toLowerCase().includes(q)
      )
    : all;

  if (all.length === 0) {
    els.mainBody.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/>
            <circle cx="12" cy="12" r="3"/>
          </svg>
        </div>
        <div style="font-size:13px;font-weight:600;color:var(--text)">Nothing watched yet</div>
        <div style="font-size:12px;line-height:17px">Nothing watched yet. Open a page and press Start.</div>
      </div>
    `;
    return;
  }

  const activeCount = all.filter((w) => w.status === 'watching').length;

  els.mainBody.innerHTML = `
    <input type="text" class="watchlist-search" id="watchlist-search" placeholder="Filter by title, site, or selector…" value="${escapeHtml(state.watchlistQuery)}">
    <div class="watchlist-summary">
      <span>${activeCount} watching · ${all.length} total</span>
    </div>
    <div class="watch-items" id="watch-items"></div>
  `;

  const searchInput = els.mainBody.querySelector('#watchlist-search');
  searchInput.addEventListener('input', (e) => {
    state.watchlistQuery = e.target.value;
    const pos = e.target.selectionStart;
    renderWatchlist();
    const next = els.mainBody.querySelector('#watchlist-search');
    if (next) {
      next.focus();
      next.setSelectionRange(pos, pos);
    }
  });

  const container = els.mainBody.querySelector('#watch-items');
  for (const w of filtered) {
    const row = document.createElement('div');
    row.className = 'watch-row';
    const host = safeHost(w.url);
    const isOn = w.status === 'watching';
    const remSec = w.nextAt ? Math.max(0, (w.nextAt - Date.now()) / 1000) : w.intervalSec;

    let badgeHtml = '';
    if (w.status === 'watching') {
      badgeHtml = `<span class="chip chip-accent mono" data-wl-countdown="${w.tabId}">${formatCountdown(remSec)}</span>`;
    } else if (w.status === 'changed') {
      badgeHtml = `<span class="chip chip-changed">Changed</span>`;
    } else if (w.status === 'notfound') {
      badgeHtml = `<span class="chip chip-old">Element not found</span>`;
    } else if (w.status === 'paused') {
      badgeHtml = `<span class="chip chip-muted">Paused</span>`;
    } else if (w.status === 'stopped') {
      badgeHtml = `<span class="chip chip-muted">Stopped</span>`;
    } else {
      badgeHtml = `<span class="chip chip-old">Needs permission</span>`;
    }

    const hasChanges = w.status === 'changed' || (w.history && w.history.length > 0);
    const canToggle =
      w.status === 'watching' ||
      w.status === 'paused' ||
      w.status === 'stopped' ||
      w.status === 'changed';

    row.innerHTML = `
      <div class="watch-row-top">
        <div class="watch-row-info">
          <div class="favicon-box"></div>
          <div class="watch-row-titles">
            <div class="watch-row-title">${escapeHtml(w.title || host || `Tab #${w.tabId}`)}</div>
            <span class="watch-row-sel" title="${escapeHtml(w.selector || w.label)}">${escapeHtml(w.label || w.selector || 'Whole page')}</span>
          </div>
        </div>
        ${
          canToggle
            ? `<label class="switch" title="${isOn ? 'Pause' : 'Resume'}">
                <input type="checkbox" ${isOn ? 'checked' : ''} data-toggle-id="${w.tabId}">
                <span class="switch-track"></span>
              </label>`
            : ''
        }
      </div>
      <div class="watch-row-bot">
        ${badgeHtml}
        ${
          hasChanges
            ? `<button type="button" class="btn-link" data-changes-id="${w.tabId}">Open changes</button>`
            : `<span class="mono" style="font-size:11px;color:var(--text-tertiary)">${escapeHtml(host)}</span>`
        }
      </div>
    `;

    renderFavicon(row.querySelector('.favicon-box'), w.favIconUrl, host);

    row.querySelector('[data-toggle-id]')?.addEventListener('click', (e) => e.stopPropagation());
    row.querySelector('[data-toggle-id]')?.addEventListener('change', async (e) => {
      e.stopPropagation();
      const type = e.target.checked ? 'ew-resume' : 'ew-pause';
      await chrome.runtime.sendMessage({ type, tabId: w.tabId });
      await refreshState(false);
      render();
    });

    row.querySelector('[data-changes-id]')?.addEventListener('click', (e) => {
      e.stopPropagation();
      chrome.tabs.create({ url: chrome.runtime.getURL(`changes.html?tab=${w.tabId}`) });
    });

    row.addEventListener('click', async () => {
      try {
        const tab = await chrome.tabs.update(w.tabId, { active: true });
        if (tab?.windowId !== undefined) {
          await chrome.windows.update(tab.windowId, { focused: true });
        }
        if (!state.isTabOverride) window.close();
      } catch {}
    });

    container.appendChild(row);
  }
}

function render() {
  updateTopbar();

  if (state.view === 'watchlist') {
    updatePageRow(false);
    renderWatchlist();
    return;
  }

  if (state.view === 'permission') {
    updatePageRow(true);
    renderPermissionPrompt();
    return;
  }

  if (state.watch) {
    updatePageRow(true);
    if (state.watch.status === 'needs-permission') {
      renderPermissionPrompt();
    } else if (state.watch.status === 'changed') {
      renderChanged();
    } else if (state.watch.status === 'notfound') {
      renderNotFound();
    } else {
      renderWatchingOrPaused();
    }
    return;
  }

  if (state.restrictedReason) {
    updatePageRow(false);
    renderRestricted();
    return;
  }

  updatePageRow(true);
  renderSetup();
}

function tickCountdownUi() {
  if (state.view === 'watchlist') {
    document.querySelectorAll('[data-wl-countdown]').forEach((el) => {
      const id = el.getAttribute('data-wl-countdown');
      const w = state.watches[id];
      if (w && w.status === 'watching' && w.nextAt) {
        const rem = Math.max(0, (w.nextAt - Date.now()) / 1000);
        el.textContent = formatCountdown(rem);
      }
    });
    return;
  }

  if (state.view === 'auto' && state.watch && state.watch.status === 'watching') {
    const digitsEl = document.getElementById('ring-digits');
    const progEl = document.getElementById('ring-progress');
    if (digitsEl && progEl && state.watch.nextAt) {
      const totalSec = Math.max(1, state.watch.intervalSec || 60);
      const remSec = Math.max(0, (state.watch.nextAt - Date.now()) / 1000);
      digitsEl.textContent = formatCountdown(remSec);
      const ratio = Math.min(1, Math.max(0, remSec / totalSec));
      progEl.setAttribute('stroke-dashoffset', (RING_CIRCUMFERENCE * (1 - ratio)).toFixed(2));
    }
  }
}

async function init() {
  try {
    const manifest = chrome.runtime.getManifest();
    els.footerVersion.textContent = `v${manifest.version}`;
  } catch {}

  els.btnWatchlist.addEventListener('click', () => {
    state.view = state.view === 'watchlist' ? 'auto' : 'watchlist';
    render();
  });

  els.btnSettings.addEventListener('click', () => {
    const m = chrome.runtime.getManifest();
    if (m.options_ui || m.options_page) {
      chrome.runtime.openOptionsPage();
    } else {
      chrome.tabs.create({ url: chrome.runtime.getURL('options.html') });
    }
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && (changes.watches || changes.settings)) {
      refreshState(false).then(render).catch(() => {});
    }
  });

  if (window.matchMedia) {
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
      if (!state.settings || state.settings.theme === 'system') {
        applyTheme('system');
      }
    });
  }

  await refreshState(true);
  render();
  setInterval(tickCountdownUi, 1000);
}

init();
