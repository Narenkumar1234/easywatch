import { playSound } from './sounds.js';

const VALID_THEMES = new Set(['system', 'light', 'dark']);
const VALID_MODES = new Set(['element', 'page']);
const VALID_SOUNDS = new Set(['chime', 'ping', 'alarm']);
const VALID_RULE_TYPES = new Set(['any', 'contains', 'up', 'down']);

const state = {
  settings: null,
  watches: {},
  savedWatches: []
};

const els = {
  themeSeg: document.getElementById('theme-segmented'),
  intervalChips: document.getElementById('default-interval-chips'),
  modeSeg: document.getElementById('mode-segmented'),
  optJitter: document.getElementById('opt-jitter'),
  optNotify: document.getElementById('opt-notify'),
  optSound: document.getElementById('opt-sound'),
  optVolume: document.getElementById('opt-volume'),
  optVolumeVal: document.getElementById('opt-volume-val'),
  btnTestSound: document.getElementById('btn-test-sound'),
  optStopAfterChange: document.getElementById('opt-stop-after-change'),
  optPagePill: document.getElementById('opt-page-pill'),
  optIgnoreWhitespace: document.getElementById('opt-ignore-whitespace'),
  optHistoryLimit: document.getElementById('opt-history-limit'),
  commandsList: document.getElementById('commands-list'),
  btnChangeShortcut: document.getElementById('btn-change-shortcut'),
  watchlistSummary: document.getElementById('watchlist-summary'),
  watchlistContainer: document.getElementById('watchlist-container'),
  savedContainer: document.getElementById('saved-watchlist-container'),
  btnExportJson: document.getElementById('btn-export-json'),
  btnImportJson: document.getElementById('btn-import-json'),
  inputImportFile: document.getElementById('input-import-file'),
  btnClearHistory: document.getElementById('btn-clear-history'),
  clearConfirmBar: document.getElementById('clear-confirm-bar'),
  btnConfirmClear: document.getElementById('btn-confirm-clear'),
  btnCancelClear: document.getElementById('btn-cancel-clear'),
  dataFeedback: document.getElementById('data-feedback'),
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

function safeHost(url) {
  try {
    return new URL(url).hostname || url;
  } catch {
    return url || '';
  }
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

function formatDurationShort(sec) {
  const s = Math.max(1, Math.round(sec));
  if (s < 60) return `${s}s`;
  if (s % 3600 === 0) return `${s / 3600}h`;
  if (s % 60 === 0) return `${s / 60}m`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}m ${rem}s`;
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

  if (
    favIconUrl &&
    (favIconUrl.startsWith('http://') ||
      favIconUrl.startsWith('https://') ||
      favIconUrl.startsWith('data:'))
  ) {
    const img = document.createElement('img');
    img.src = favIconUrl;
    img.alt = '';
    img.addEventListener('error', applyFallback);
    container.appendChild(img);
  } else {
    applyFallback();
  }
}

function showFeedback(message, isError = false) {
  els.dataFeedback.hidden = false;
  els.dataFeedback.className = `data-feedback ${isError ? 'err' : 'ok'}`;
  els.dataFeedback.textContent = message;
}

async function saveSettings(partial) {
  const res = await chrome.runtime.sendMessage({
    type: 'ew-update-settings',
    settings: partial
  });
  if (res?.ok) {
    state.settings = res.settings;
    applyTheme(state.settings.theme);
  }
}

async function loadAll() {
  const res = await chrome.runtime.sendMessage({ type: 'ew-get-state' });
  if (res?.ok) {
    state.settings = res.settings || {};
    state.watches = res.watches || {};
  }
  const { savedWatches } = await chrome.storage.local.get('savedWatches');
  state.savedWatches = Array.isArray(savedWatches) ? savedWatches : [];
  applyTheme(state.settings?.theme);
}

function renderSettingsControls() {
  const s = state.settings || {};
  const theme = VALID_THEMES.has(s.theme) ? s.theme : 'system';
  els.themeSeg.querySelectorAll('[data-theme-val]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.themeVal === theme);
  });

  const defSec = Number(s.defaultIntervalSec) || 60;
  els.intervalChips.querySelectorAll('[data-sec]').forEach((btn) => {
    btn.classList.toggle('active', Number(btn.dataset.sec) === defSec);
  });

  const mode = s.defaultMode === 'page' ? 'page' : 'element';
  els.modeSeg.querySelectorAll('[data-mode-val]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.modeVal === mode);
  });

  els.optJitter.checked = Boolean(s.jitter);
  els.optNotify.checked = s.notify !== false;
  els.optSound.value = VALID_SOUNDS.has(s.sound) ? s.sound : 'chime';

  const vol = Math.round((s.volume ?? 0.7) * 100);
  els.optVolume.value = String(vol);
  els.optVolumeVal.textContent = `${vol}%`;

  els.optStopAfterChange.checked = s.stopAfterChange !== false;
  els.optPagePill.checked = Boolean(s.pagePill);
  els.optIgnoreWhitespace.checked = s.ignoreWhitespace !== false;
  els.optHistoryLimit.value = String(Number(s.historyLimit) === 10 ? 10 : 20);
}

async function renderCommands() {
  els.commandsList.innerHTML = '';
  let commands = [];
  try {
    commands = await chrome.commands.getAll();
  } catch {
    commands = [];
  }

  if (!commands.length) {
    els.commandsList.innerHTML = `<div class="setting-desc">No keyboard shortcuts configured.</div>`;
    return;
  }

  for (const cmd of commands) {
    const row = document.createElement('div');
    row.className = 'command-row';
    const label =
      cmd.description ||
      (cmd.name === '_execute_action' ? 'Open EasyWatch' : cmd.name);
    const shortcut = cmd.shortcut ? cmd.shortcut : 'Not set';
    row.innerHTML = `
      <span class="setting-label">${escapeHtml(label)}</span>
      <span class="shortcut-chip ${cmd.shortcut ? '' : 'unset'}">${escapeHtml(shortcut)}</span>
    `;
    els.commandsList.appendChild(row);
  }
}

function renderWatchlist() {
  const all = Object.values(state.watches || {}).sort(
    (a, b) => (b.createdAt || 0) - (a.createdAt || 0)
  );
  const activeCount = all.filter((w) => w.status === 'watching').length;
  els.watchlistSummary.textContent = `${activeCount} active · ${all.length} total`;

  els.watchlistContainer.innerHTML = '';
  if (all.length === 0) {
    els.watchlistContainer.innerHTML = `<div class="empty-watchlist">Nothing watched yet. Open a page and press Start.</div>`;
  } else {
    for (const w of all) {
      const row = document.createElement('div');
      row.className = 'watch-row';
      const host = safeHost(w.url);
      const isOn = w.status === 'watching';
      const remSec = w.nextAt ? Math.max(0, (w.nextAt - Date.now()) / 1000) : w.intervalSec;

      let badgeHtml = '';
      if (w.status === 'watching') {
        badgeHtml = `<span class="chip chip-accent mono" data-opt-countdown="${w.tabId}">${formatCountdown(remSec)}</span>`;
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
        <div class="watch-row-left">
          <div class="favicon-box"></div>
          <div class="watch-meta">
            <div class="watch-title">${escapeHtml(w.title || host || `Tab #${w.tabId}`)}</div>
            <div class="watch-sub">
              <span class="selector-chip" title="${escapeHtml(w.selector || w.label)}">${escapeHtml(w.label || w.selector || 'Whole page')}</span>
              <span class="watch-host">${escapeHtml(host)}</span>
            </div>
          </div>
        </div>
        <div class="watch-row-right">
          ${badgeHtml}
          ${
            hasChanges
              ? `<button type="button" class="btn-link" data-changes-id="${w.tabId}">Open changes</button>`
              : ''
          }
          ${
            canToggle
              ? `<label class="switch" title="${isOn ? 'Pause' : 'Resume'}">
                  <input type="checkbox" ${isOn ? 'checked' : ''} data-toggle-id="${w.tabId}">
                  <span class="switch-track"></span>
                </label>`
              : ''
          }
        </div>
      `;

      renderFavicon(row.querySelector('.favicon-box'), w.favIconUrl, host);

      row.querySelector('[data-toggle-id]')?.addEventListener('click', (e) => e.stopPropagation());
      row.querySelector('[data-toggle-id]')?.addEventListener('change', async (e) => {
        e.stopPropagation();
        const type = e.target.checked ? 'ew-resume' : 'ew-pause';
        await chrome.runtime.sendMessage({ type, tabId: w.tabId });
        await loadAll();
        renderWatchlist();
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
        } catch {}
      });

      els.watchlistContainer.appendChild(row);
    }
  }

  // Saved (imported) watches whose tabs did not exist
  if (state.savedWatches.length === 0) {
    els.savedContainer.hidden = true;
    els.savedContainer.innerHTML = '';
    return;
  }

  els.savedContainer.hidden = false;
  els.savedContainer.innerHTML = `<div class="saved-head">Saved rules (${state.savedWatches.length})</div>`;

  state.savedWatches.forEach((sw, idx) => {
    const row = document.createElement('div');
    row.className = 'watch-row';
    const host = safeHost(sw.url);
    row.innerHTML = `
      <div class="watch-row-left">
        <div class="favicon-box"></div>
        <div class="watch-meta">
          <div class="watch-title">${escapeHtml(sw.title || host || sw.url)}</div>
          <div class="watch-sub">
            <span class="selector-chip" title="${escapeHtml(sw.selector || sw.label)}">${escapeHtml(sw.label || sw.selector || 'Whole page')}</span>
            <span class="watch-host">Every ${escapeHtml(formatDurationShort(sw.intervalSec || 60))}</span>
          </div>
        </div>
      </div>
      <div class="watch-row-right">
        <button type="button" class="btn btn-secondary" data-open-saved="${idx}">Open page</button>
        <button type="button" class="btn btn-danger-text" data-remove-saved="${idx}">Remove</button>
      </div>
    `;
    renderFavicon(row.querySelector('.favicon-box'), sw.favIconUrl, host);

    row.querySelector('[data-open-saved]').addEventListener('click', (e) => {
      e.stopPropagation();
      chrome.tabs.create({ url: sw.url });
    });

    row.querySelector('[data-remove-saved]').addEventListener('click', async (e) => {
      e.stopPropagation();
      const next = state.savedWatches.filter((_, i) => i !== idx);
      await chrome.storage.local.set({ savedWatches: next });
      state.savedWatches = next;
      renderWatchlist();
    });

    row.addEventListener('click', () => {
      chrome.tabs.create({ url: sw.url });
    });

    els.savedContainer.appendChild(row);
  });
}

function validateImportPayload(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { ok: false, error: 'Invalid file format: expected a JSON object.' };
  }

  const cleanSettings = {};
  if (data.settings !== undefined) {
    if (!data.settings || typeof data.settings !== 'object' || Array.isArray(data.settings)) {
      return { ok: false, error: 'Invalid settings object in JSON file.' };
    }
    const s = data.settings;
    if (s.theme !== undefined) {
      if (!VALID_THEMES.has(s.theme)) return { ok: false, error: 'Invalid theme value.' };
      cleanSettings.theme = s.theme;
    }
    if (s.defaultIntervalSec !== undefined) {
      const n = Number(s.defaultIntervalSec);
      if (!Number.isFinite(n) || n < 1 || n > 86400) {
        return { ok: false, error: 'Invalid defaultIntervalSec value.' };
      }
      cleanSettings.defaultIntervalSec = Math.round(n);
    }
    if (s.defaultMode !== undefined) {
      if (!VALID_MODES.has(s.defaultMode)) return { ok: false, error: 'Invalid defaultMode value.' };
      cleanSettings.defaultMode = s.defaultMode;
    }
    if (s.jitter !== undefined) cleanSettings.jitter = Boolean(s.jitter);
    if (s.sound !== undefined) {
      if (!VALID_SOUNDS.has(s.sound)) return { ok: false, error: 'Invalid sound value.' };
      cleanSettings.sound = s.sound;
    }
    if (s.volume !== undefined) {
      const v = Number(s.volume);
      if (!Number.isFinite(v) || v < 0 || v > 1) {
        return { ok: false, error: 'Invalid volume value (must be 0 to 1).' };
      }
      cleanSettings.volume = v;
    }
    if (s.notify !== undefined) cleanSettings.notify = Boolean(s.notify);
    if (s.stopAfterChange !== undefined) cleanSettings.stopAfterChange = Boolean(s.stopAfterChange);
    if (s.ignoreWhitespace !== undefined) cleanSettings.ignoreWhitespace = Boolean(s.ignoreWhitespace);
    if (s.pagePill !== undefined) cleanSettings.pagePill = Boolean(s.pagePill);
    if (s.historyLimit !== undefined) {
      const lim = Number(s.historyLimit);
      if (lim !== 10 && lim !== 20) {
        return { ok: false, error: 'Invalid historyLimit value (expected 10 or 20).' };
      }
      cleanSettings.historyLimit = lim;
    }
  }

  const rawWatches = [];
  if (data.watches !== undefined) {
    if (!Array.isArray(data.watches)) {
      return { ok: false, error: 'Invalid watches list: expected an array.' };
    }
    rawWatches.push(...data.watches);
  }
  if (data.savedWatches !== undefined) {
    if (!Array.isArray(data.savedWatches)) {
      return { ok: false, error: 'Invalid savedWatches list: expected an array.' };
    }
    rawWatches.push(...data.savedWatches);
  }

  const cleanWatches = [];
  for (const item of rawWatches) {
    if (!item || typeof item !== 'object') {
      return { ok: false, error: 'Invalid watch entry in JSON file.' };
    }
    let parsedUrl = null;
    try {
      parsedUrl = new URL(String(item.url || ''));
    } catch {
      return { ok: false, error: 'Watch entry is missing a valid URL.' };
    }
    if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
      return { ok: false, error: `Unsupported URL protocol: ${parsedUrl.protocol}` };
    }
    const mode = item.mode === 'page' ? 'page' : 'element';
    const selector = mode === 'page' ? '' : String(item.selector || '').trim();
    if (mode === 'element' && !selector) {
      return { ok: false, error: `Element watch for ${parsedUrl.hostname} is missing a selector.` };
    }
    const intervalSec = Math.max(1, Math.round(Number(item.intervalSec) || 60));
    const ruleType = VALID_RULE_TYPES.has(item.rule?.type) ? item.rule.type : 'any';

    cleanWatches.push({
      tabId: Number.isInteger(item.tabId) ? item.tabId : null,
      url: parsedUrl.href,
      origin: parsedUrl.origin,
      title: String(item.title || parsedUrl.hostname),
      favIconUrl: typeof item.favIconUrl === 'string' ? item.favIconUrl : '',
      mode,
      selector,
      label: mode === 'page' ? 'Whole page' : String(item.label || selector),
      intervalSec,
      jitter: Boolean(item.jitter),
      maxRefreshes: Math.max(0, Math.round(Number(item.maxRefreshes) || 0)),
      rule: {
        type: ruleType,
        text: String(item.rule?.text || '')
      },
      sound: item.sound !== undefined ? Boolean(item.sound) : true,
      stopAfterChange: item.stopAfterChange !== undefined ? Boolean(item.stopAfterChange) : true
    });
  }

  return { ok: true, cleanSettings, cleanWatches };
}

async function handleImport(text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    showFeedback('Could not parse file: invalid JSON.', true);
    return;
  }

  const check = validateImportPayload(parsed);
  if (!check.ok) {
    showFeedback(check.error, true);
    return;
  }

  if (Object.keys(check.cleanSettings).length > 0) {
    await saveSettings(check.cleanSettings);
  }

  let mergedActiveCount = 0;
  let addedSavedCount = 0;
  const nextSaved = [...state.savedWatches];

  for (const w of check.cleanWatches) {
    let tabMatches = false;
    if (w.tabId !== null) {
      try {
        const tab = await chrome.tabs.get(w.tabId);
        if (tab && tab.url === w.url && state.watches[String(w.tabId)]) {
          tabMatches = true;
        }
      } catch {
        tabMatches = false;
      }
    }

    if (tabMatches) {
      const res = await chrome.runtime.sendMessage({
        type: 'ew-merge-rule',
        tabId: w.tabId,
        rule: w.rule,
        intervalSec: w.intervalSec,
        jitter: w.jitter,
        maxRefreshes: w.maxRefreshes,
        sound: w.sound,
        stopAfterChange: w.stopAfterChange
      });
      if (res?.ok) mergedActiveCount++;
    } else {
      const exists = nextSaved.some(
        (s) => s.url === w.url && s.mode === w.mode && s.selector === w.selector
      );
      if (!exists) {
        nextSaved.push({
          ...w,
          savedAt: Date.now()
        });
        addedSavedCount++;
      }
    }
  }

  if (addedSavedCount > 0) {
    await chrome.storage.local.set({ savedWatches: nextSaved });
  }

  await loadAll();
  renderSettingsControls();
  renderWatchlist();

  const parts = [];
  if (Object.keys(check.cleanSettings).length > 0) parts.push('settings updated');
  if (mergedActiveCount > 0) parts.push(`${mergedActiveCount} active rule(s) merged`);
  if (addedSavedCount > 0) parts.push(`${addedSavedCount} watch(es) added to Saved rules`);
  showFeedback(parts.length ? `Imported: ${parts.join(', ')}.` : 'Import complete (no new items).');
}

function wireEvents() {
  els.themeSeg.querySelectorAll('[data-theme-val]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await saveSettings({ theme: btn.dataset.themeVal });
      renderSettingsControls();
    });
  });

  els.intervalChips.querySelectorAll('[data-sec]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await saveSettings({ defaultIntervalSec: Number(btn.dataset.sec) });
      renderSettingsControls();
    });
  });

  els.modeSeg.querySelectorAll('[data-mode-val]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await saveSettings({ defaultMode: btn.dataset.modeVal });
      renderSettingsControls();
    });
  });

  els.optJitter.addEventListener('change', (e) => {
    saveSettings({ jitter: e.target.checked });
  });

  els.optNotify.addEventListener('change', (e) => {
    saveSettings({ notify: e.target.checked });
  });

  els.optSound.addEventListener('change', (e) => {
    saveSettings({ sound: e.target.value });
  });

  els.optVolume.addEventListener('input', (e) => {
    const pct = Number(e.target.value);
    els.optVolumeVal.textContent = `${pct}%`;
    saveSettings({ volume: pct / 100 });
  });

  els.btnTestSound.addEventListener('click', () => {
    const sound = els.optSound.value || 'chime';
    const vol = Number(els.optVolume.value) / 100;
    playSound(sound, vol).catch(() => {});
  });

  els.optStopAfterChange.addEventListener('change', (e) => {
    saveSettings({ stopAfterChange: e.target.checked });
  });

  els.optPagePill.addEventListener('change', (e) => {
    saveSettings({ pagePill: e.target.checked });
  });

  els.optIgnoreWhitespace.addEventListener('change', (e) => {
    saveSettings({ ignoreWhitespace: e.target.checked });
  });

  els.optHistoryLimit.addEventListener('change', (e) => {
    saveSettings({ historyLimit: Number(e.target.value) === 10 ? 10 : 20 });
  });

  els.btnChangeShortcut.addEventListener('click', () => {
    chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });
  });

  els.btnExportJson.addEventListener('click', async () => {
    await loadAll();
    const payload = {
      version: 1,
      exportedAt: new Date().toISOString(),
      settings: state.settings,
      watches: Object.values(state.watches || {}),
      savedWatches: state.savedWatches || []
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `easywatch-export-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showFeedback('Exported settings and watches to JSON.');
  });

  els.btnImportJson.addEventListener('click', () => {
    els.inputImportFile.value = '';
    els.inputImportFile.click();
  });

  els.inputImportFile.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    await handleImport(text);
  });

  els.btnClearHistory.addEventListener('click', () => {
    els.clearConfirmBar.hidden = false;
  });

  els.btnCancelClear.addEventListener('click', () => {
    els.clearConfirmBar.hidden = true;
  });

  els.btnConfirmClear.addEventListener('click', async () => {
    els.clearConfirmBar.hidden = true;
    await chrome.runtime.sendMessage({ type: 'ew-clear-all-history' });
    await loadAll();
    renderWatchlist();
    showFeedback('Cleared change history for all watches.');
  });
}

function tickCountdowns() {
  document.querySelectorAll('[data-opt-countdown]').forEach((el) => {
    const id = el.getAttribute('data-opt-countdown');
    const w = state.watches[id];
    if (w && w.status === 'watching' && w.nextAt) {
      const rem = Math.max(0, (w.nextAt - Date.now()) / 1000);
      el.textContent = formatCountdown(rem);
    }
  });
}

async function init() {
  try {
    const m = chrome.runtime.getManifest();
    els.footerVersion.textContent = `EasyWatch v${m.version}`;
  } catch {}

  wireEvents();
  await loadAll();
  renderSettingsControls();
  await renderCommands();
  renderWatchlist();

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && (changes.watches || changes.settings || changes.savedWatches)) {
      loadAll()
        .then(() => {
          renderSettingsControls();
          renderWatchlist();
        })
        .catch(() => {});
    }
  });

  if (window.matchMedia) {
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
      if (!state.settings || state.settings.theme === 'system') {
        applyTheme('system');
      }
    });
  }

  setInterval(tickCountdowns, 1000);
}

init();
