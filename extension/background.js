/**
 * EasyWatch Background Service Worker (MV3 module)
 *
 * MESSAGING CONTRACT (chrome.runtime.sendMessage):
 *
 * Popup / UI -> Service Worker:
 * - { type: 'ew-get-state', tabId? }
 *     Returns { ok: true, watch, watches, settings, pendingPick, now }
 * - { type: 'ew-start', tabId, config }
 *     Starts (or restarts) a watch on tabId with config:
 *     { url, origin, title, favIconUrl, mode, selector, label, intervalSec,
 *       jitter, maxRefreshes, rule, sound, stopAfterChange, baseline? }
 *     Returns { ok: true, watch } or { ok: false, error }
 * - { type: 'ew-pause', tabId }
 *     Pauses the active watch on tabId. Returns { ok: true, watch }
 * - { type: 'ew-resume', tabId }
 *     Resumes a paused/stopped/changed watch on tabId. Returns { ok: true, watch }
 * - { type: 'ew-stop', tabId }
 *     Stops and removes the watch for tabId. Returns { ok: true }
 * - { type: 'ew-refresh-now', tabId }
 *     Immediately reloads tabId and runs snapshot check on load. Returns { ok: true }
 * - { type: 'ew-keep-watching', tabId }
 *     Clears 'changed' status and resumes watching on tabId. Returns { ok: true, watch }
 * - { type: 'ew-start-picker', tabId }
 *     Injects picker.js into tabId via chrome.scripting.executeScript.
 *     Returns { ok: true } or { ok: false, error }
 * - { type: 'ew-clear-pick', tabId }
 *     Clears any pending element pick for tabId. Returns { ok: true }
 * - { type: 'ew-update-settings', settings }
 *     Merges partial settings into chrome.storage.local settings. Returns { ok: true, settings }
 * - { type: 'ew-mark-seen', tabId }
 *     Marks all history entries for tabId as seen. Returns { ok: true, watch }
 * - { type: 'ew-clear-all-history' }
 *     Clears history arrays on all watches. Returns { ok: true }
 * - { type: 'ew-merge-rule', tabId, rule?, intervalSec?, jitter?, maxRefreshes?, sound?, stopAfterChange? }
 *     Updates rule/timing options on an existing watch. Returns { ok: true, watch }
 *
 * Picker (content script) -> Service Worker:
 * - { type: 'ew-picked', tabId?, mode?, selector, label, preview, url?, title? }
 *     Stores pending pick in chrome.storage.session ('pending-<tabId>') and sets
 *     badge to '✓', or resumes a 'notfound' watch with the newly picked target.
 *     Returns { ok: true }
 *
 * Ticker (content script) -> Service Worker:
 * - { type: 'ew-ticker-hello' }
 *     Sent on ticker injection; returns { ok: true, tabId, watch, settings }
 * - { type: 'ew-tick', tabId?, remainingSec? }
 *     Sent every 1s by ticker while tab is watched to keep toolbar badge updated.
 * - { type: 'ew-due', tabId? }
 *     Sent by ticker when Date.now() >= nextAt for <30s intervals; SW verifies and reloads.
 * - { type: 'ew-toggle-pill-pause' }
 *     Toggles pause/resume from the on-page countdown pill.
 *
 * Service Worker -> Offscreen (offscreen.js):
 * - { type: 'ew-play-sound', sound, volume }
 *     Plays the synthesized WebAudio alert sound via sounds.js.
 */

const DEFAULT_SETTINGS = {
  theme: 'system',
  defaultIntervalSec: 60,
  defaultMode: 'element',
  jitter: false,
  sound: 'chime',
  volume: 0.7,
  notify: true,
  stopAfterChange: true,
  ignoreWhitespace: true,
  pagePill: false,
  historyLimit: 20
};

const ALARM_REFRESH_PREFIX = 'ew-refresh-';
const ALARM_FALLBACK_PREFIX = 'ew-fallback-';

// Harmless local debugging state for automated tests (no network access)
self.__ewTest = {
  notifications: [],
  lastCheck: null,
  offscreenPlayedCount: 0,
  lastSoundError: null
};

// Serialize storage read-modify-write operations to prevent races
let stateLock = Promise.resolve();
function withLock(fn) {
  const next = stateLock.then(fn, fn);
  stateLock = next.catch(() => {});
  return next;
}

const reloadingTabs = new Set();
let offscreenCloseTimer = null;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function getSettings() {
  const { settings } = await chrome.storage.local.get('settings');
  return { ...DEFAULT_SETTINGS, ...(settings || {}) };
}

async function getWatches() {
  const { watches } = await chrome.storage.local.get('watches');
  return watches && typeof watches === 'object' ? watches : {};
}

async function saveWatches(watches) {
  await chrome.storage.local.set({ watches });
}

function pendingKey(tabId) {
  return `pending-${tabId}`;
}

function awaitingKey(tabId) {
  return `awaiting-${tabId}`;
}

function formatBadgeTime(remSec) {
  const sec = Math.max(0, Math.ceil(remSec));
  if (sec < 100) return `${sec}s`;
  if (sec < 3600) return `${Math.ceil(sec / 60)}m`;
  return `${Math.floor(sec / 3600)}h`;
}

async function setBadge(tabId, text, bgColor) {
  try {
    await chrome.action.setBadgeText({ tabId, text });
    if (text) {
      await chrome.action.setBadgeBackgroundColor({ tabId, color: bgColor });
      if (chrome.action.setBadgeTextColor) {
        await chrome.action.setBadgeTextColor({ tabId, color: '#FFFFFF' });
      }
    }
  } catch {
    // Tab may have closed
  }
}

async function updateBadgeForWatch(watch) {
  if (!watch) return;
  const tabId = watch.tabId;
  switch (watch.status) {
    case 'watching': {
      const remSec = watch.nextAt ? (watch.nextAt - Date.now()) / 1000 : watch.intervalSec;
      await setBadge(tabId, formatBadgeTime(remSec), '#2F5BEA');
      break;
    }
    case 'changed':
      await setBadge(tabId, '!', '#B54708');
      break;
    case 'paused':
      await setBadge(tabId, 'II', '#667085');
      break;
    case 'notfound':
      await setBadge(tabId, '?', '#B42318');
      break;
    case 'needs-permission':
      await setBadge(tabId, '!', '#B42318');
      break;
    case 'stopped':
    default:
      await setBadge(tabId, '', '#2F5BEA');
      break;
  }
}

async function clearAlarmsForTab(tabId) {
  await Promise.all([
    chrome.alarms.clear(`${ALARM_REFRESH_PREFIX}${tabId}`),
    chrome.alarms.clear(`${ALARM_FALLBACK_PREFIX}${tabId}`)
  ]).catch(() => {});
}

async function syncTicker(tabId, watch, settings) {
  try {
    await chrome.tabs.sendMessage(tabId, {
      type: 'ew-ticker-sync',
      watch,
      settings
    });
  } catch {
    // Ticker may not be injected yet
  }
}

async function ensureTickerInjected(tabId, watch, settings) {
  if (!watch || (watch.intervalSec >= 30 && !settings.pagePill)) return;
  if (watch.status !== 'watching' && !(settings.pagePill && watch.status === 'paused')) return;
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['ticker.js']
    });
    await syncTicker(tabId, watch, settings);
  } catch {
    // Tab might be loading or lack permission
  }
}

export function computeJitteredIntervalSec(intervalSec, jitter) {
  const baseSec = Math.max(1, Number(intervalSec) || 60);
  if (!jitter) return baseSec;
  return Math.max(1, baseSec * (0.9 + Math.random() * 0.2));
}

self.__ewTest.computeJitteredIntervalSec = computeJitteredIntervalSec;

async function scheduleWatch(watch, settings, watches = null) {
  const tabId = watch.tabId;
  await clearAlarmsForTab(tabId);

  if (watch.status !== 'watching') {
    watch.nextAt = null;
    if (watches) {
      await saveWatches(watches);
    }
    await updateBadgeForWatch(watch);
    await syncTicker(tabId, watch, settings);
    return;
  }

  const baseSec = Math.max(1, Number(watch.intervalSec) || 60);
  const effectiveSec = computeJitteredIntervalSec(baseSec, watch.jitter);
  watch.nextAt = Date.now() + Math.round(effectiveSec * 1000);

  if (watches) {
    await saveWatches(watches);
  }

  if (baseSec >= 30) {
    await chrome.alarms.create(`${ALARM_REFRESH_PREFIX}${tabId}`, {
      when: watch.nextAt
    });
  }

  // Always maintain a 30s fallback alarm (safety net for <30s, badge updater for >=30s)
  await chrome.alarms.create(`${ALARM_FALLBACK_PREFIX}${tabId}`, {
    delayInMinutes: 0.5,
    periodInMinutes: 0.5
  });

  await updateBadgeForWatch(watch);
  await ensureTickerInjected(tabId, watch, settings);
}

/**
 * Snapshot function injected into the watched tab (isolated world).
 */
function captureSnapshotInPage(mode, selector, ignoreWhitespace) {
  const normalize = (str) => {
    const raw = String(str ?? '');
    return ignoreWhitespace ? raw.replace(/\s+/g, ' ').trim() : raw.trim();
  };

  if (mode === 'page') {
    const text = normalize(document.body?.innerText ?? '').slice(0, 20000);
    return { found: true, text };
  }

  if (!selector) {
    return { found: false, text: '' };
  }
  let el = null;
  try {
    el = document.querySelector(selector);
  } catch {
    return { found: false, text: '' };
  }
  if (!el) {
    return { found: false, text: '' };
  }
  const text = normalize(el.innerText ?? el.textContent ?? '').slice(0, 20000);
  return { found: true, text };
}

async function runSnapshot(tabId, mode, selector, ignoreWhitespace) {
  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId },
      func: captureSnapshotInPage,
      args: [mode, selector, ignoreWhitespace]
    });
    const result = results?.[0]?.result;
    if (!result) return { found: false, text: '', error: 'no-result' };
    return result;
  } catch (err) {
    return { found: false, text: '', error: String(err) };
  }
}

/**
 * Parse the first number in text (strips currency symbols and thousands separators).
 */
export function parseFirstNumber(text) {
  const m = String(text ?? '').match(/[-+]?\d[\d,]*(?:\s\d{3})*(?:\.\d+)?/);
  if (!m) return null;
  const cleaned = m[0].replace(/[,\s]/g, '');
  const num = Number.parseFloat(cleaned);
  return Number.isFinite(num) ? num : null;
}

export function evaluateRule(rule, baseline, value) {
  const type = rule?.type || 'any';
  if (type === 'contains') {
    const needle = String(rule?.text || '').trim().toLowerCase();
    if (!needle) return false;
    const prevHas = String(baseline ?? '').toLowerCase().includes(needle);
    const currHas = String(value ?? '').toLowerCase().includes(needle);
    return currHas && !prevHas;
  }
  if (type === 'up') {
    const prevNum = parseFirstNumber(baseline);
    const currNum = parseFirstNumber(value);
    return prevNum !== null && currNum !== null && currNum > prevNum;
  }
  if (type === 'down') {
    const prevNum = parseFirstNumber(baseline);
    const currNum = parseFirstNumber(value);
    return prevNum !== null && currNum !== null && currNum < prevNum;
  }
  return value !== baseline;
}

function truncateText(text, maxLen = 60) {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!clean) return '(empty)';
  return clean.length > maxLen ? `${clean.slice(0, maxLen - 1)}…` : clean;
}

async function playAlertSound(sound, volume) {
  if (!volume || volume <= 0) return;
  try {
    if (offscreenCloseTimer) {
      clearTimeout(offscreenCloseTimer);
      offscreenCloseTimer = null;
    }
    let hasOffscreen = false;
    if (chrome.runtime.getContexts) {
      const contexts = await chrome.runtime.getContexts({
        contextTypes: ['OFFSCREEN_DOCUMENT']
      });
      hasOffscreen = contexts.length > 0;
    }
    if (!hasOffscreen) {
      await chrome.offscreen.createDocument({
        url: 'offscreen.html',
        reasons: ['AUDIO_PLAYBACK'],
        justification: 'Play change alert audio notification'
      });
    }
    const res = await chrome.runtime.sendMessage({
      type: 'ew-play-sound',
      sound: sound || 'chime',
      volume
    });
    if (res?.ok) {
      self.__ewTest.offscreenPlayedCount += 1;
    } else if (res?.error) {
      self.__ewTest.lastSoundError = res.error;
    }
  } catch (err) {
    self.__ewTest.lastSoundError = String(err);
  } finally {
    offscreenCloseTimer = setTimeout(() => {
      offscreenCloseTimer = null;
      chrome.offscreen.closeDocument().catch(() => {});
    }, 900);
  }
}

async function createChangeNotification(watch, before, after) {
  let host = '';
  try {
    host = new URL(watch.url).hostname;
  } catch {
    host = watch.origin || 'page';
  }
  const id = `ew-change-${watch.tabId}-${Date.now()}`;
  const options = {
    type: 'basic',
    iconUrl: 'icons/icon128.png',
    title: `Change on ${host}`,
    message: `${truncateText(before, 55)} → ${truncateText(after, 55)}`,
    buttons: [{ title: 'View changes' }, { title: 'Go to tab' }],
    requireInteraction: false
  };
  self.__ewTest.notifications.push({ id, options });
  if (self.__ewTest.notifications.length > 50) {
    self.__ewTest.notifications.shift();
  }
  try {
    await chrome.notifications.create(id, options);
  } catch {
    // Ignore notification errors on unsupported platforms
  }
}

async function hasSitePermission(origin) {
  if (!origin || (!origin.startsWith('http://') && !origin.startsWith('https://'))) {
    return false;
  }
  try {
    return await chrome.permissions.contains({ origins: [`${origin}/*`] });
  } catch {
    return false;
  }
}

async function triggerReload(tabId, force = false) {
  if (!force && reloadingTabs.has(tabId)) return;
  reloadingTabs.add(tabId);
  try {
    const watches = await getWatches();
    const watch = watches[String(tabId)];
    if (!watch || watch.status !== 'watching') return;

    const granted = await hasSitePermission(watch.origin);
    if (!granted) {
      await withLock(async () => {
        const currentWatches = await getWatches();
        const w = currentWatches[String(tabId)];
        if (!w) return;
        w.status = 'needs-permission';
        w.nextAt = null;
        await saveWatches(currentWatches);
        await clearAlarmsForTab(tabId);
        await updateBadgeForWatch(w);
      });
      return;
    }

    await chrome.storage.session.set({ [awaitingKey(tabId)]: Date.now() });
    await chrome.tabs.reload(tabId);
  } catch {
    // Tab no longer exists; clean up
    await chrome.storage.session.remove(awaitingKey(tabId)).catch(() => {});
    await withLock(async () => {
      const currentWatches = await getWatches();
      if (currentWatches[String(tabId)]) {
        delete currentWatches[String(tabId)];
        await saveWatches(currentWatches);
        await clearAlarmsForTab(tabId);
      }
    });
  } finally {
    setTimeout(() => reloadingTabs.delete(tabId), 1000);
  }
}

async function performCheckAfterLoad(tabId) {
  // Settle delay for SPA / dynamic content after load complete
  await sleep(800);

  let snap = { found: false, text: '' };
  let watchSnapshotMeta = null;

  // Retry up to 3 times within ~5s if element is missing (4 attempts total)
  for (let attempt = 0; attempt < 4; attempt++) {
    const watches = await getWatches();
    const watch = watches[String(tabId)];
    if (!watch || watch.status !== 'watching') return;
    const settings = await getSettings();
    watchSnapshotMeta = {
      mode: watch.mode,
      selector: watch.selector,
      ignoreWhitespace: settings.ignoreWhitespace
    };

    snap = await runSnapshot(
      tabId,
      watchSnapshotMeta.mode,
      watchSnapshotMeta.selector,
      watchSnapshotMeta.ignoreWhitespace
    );
    if (snap.found) break;
    if (attempt < 3) {
      await sleep(1200);
    }
  }

  let notificationPayload = null;
  let soundPayload = null;

  await withLock(async () => {
    const watches = await getWatches();
    const watch = watches[String(tabId)];
    if (!watch || watch.status !== 'watching') return;
    const settings = await getSettings();

    if (!snap.found) {
      watch.status = 'notfound';
      watch.lastCheckAt = Date.now();
      watch.nextAt = null;
      await saveWatches(watches);
      await clearAlarmsForTab(tabId);
      await updateBadgeForWatch(watch);
      self.__ewTest.lastCheck = {
        tabId,
        at: watch.lastCheckAt,
        found: false,
        changed: false,
        value: '',
        baseline: watch.baseline
      };
      return;
    }

    const now = Date.now();
    const value = snap.text;
    watch.lastCheckAt = now;
    watch.refreshCount = (watch.refreshCount || 0) + 1;

    const prevBaseline = watch.baseline;
    const hasBaseline = prevBaseline !== null && prevBaseline !== undefined;
    const changed = hasBaseline ? evaluateRule(watch.rule, prevBaseline, value) : false;

    watch.lastValue = value;
    self.__ewTest.lastCheck = {
      tabId,
      at: now,
      found: true,
      changed,
      value,
      baseline: prevBaseline
    };

    if (changed) {
      const entry = {
        at: now,
        before: prevBaseline,
        after: value,
        url: watch.url,
        title: watch.title,
        seen: false
      };
      const limit = Math.max(1, Number(settings.historyLimit) || 20);
      watch.history = [entry, ...(Array.isArray(watch.history) ? watch.history : [])].slice(0, limit);
      watch.baseline = value;

      if (watch.stopAfterChange) {
        watch.status = 'changed';
        watch.nextAt = null;
        await clearAlarmsForTab(tabId);
        await updateBadgeForWatch(watch);
      } else if (watch.maxRefreshes > 0 && watch.refreshCount >= watch.maxRefreshes) {
        watch.status = 'stopped';
        watch.nextAt = null;
        await clearAlarmsForTab(tabId);
        await updateBadgeForWatch(watch);
      } else {
        await scheduleWatch(watch, settings, watches);
      }

      if (settings.notify !== false) {
        notificationPayload = { watch: { ...watch }, before: prevBaseline, after: value };
      }
      if (watch.sound && settings.volume > 0) {
        soundPayload = { sound: settings.sound, volume: settings.volume };
      }
    } else {
      if (!hasBaseline) {
        watch.baseline = value;
      }
      if (watch.maxRefreshes > 0 && watch.refreshCount >= watch.maxRefreshes) {
        watch.status = 'stopped';
        watch.nextAt = null;
        await clearAlarmsForTab(tabId);
        await updateBadgeForWatch(watch);
      } else {
        await scheduleWatch(watch, settings, watches);
      }
    }

    await saveWatches(watches);
  });

  if (notificationPayload) {
    await createChangeNotification(
      notificationPayload.watch,
      notificationPayload.before,
      notificationPayload.after
    );
  }
  if (soundPayload) {
    await playAlertSound(soundPayload.sound, soundPayload.volume);
  }
}

async function focusTab(tabId) {
  try {
    const tab = await chrome.tabs.update(tabId, { active: true });
    if (tab?.windowId !== undefined) {
      await chrome.windows.update(tab.windowId, { focused: true });
    }
  } catch {
    // Tab may no longer exist
  }
}

// --- Event Listeners ---

chrome.alarms.onAlarm.addListener(async (alarm) => {
  const name = alarm.name || '';
  if (name.startsWith(ALARM_REFRESH_PREFIX)) {
    const tabId = Number(name.slice(ALARM_REFRESH_PREFIX.length));
    if (!Number.isFinite(tabId)) return;
    const watches = await getWatches();
    const watch = watches[String(tabId)];
    if (!watch || watch.status !== 'watching') {
      await clearAlarmsForTab(tabId);
      return;
    }
    await triggerReload(tabId);
    return;
  }

  if (name.startsWith(ALARM_FALLBACK_PREFIX)) {
    const tabId = Number(name.slice(ALARM_FALLBACK_PREFIX.length));
    if (!Number.isFinite(tabId)) return;
    const watches = await getWatches();
    const watch = watches[String(tabId)];
    if (!watch || watch.status !== 'watching') {
      await clearAlarmsForTab(tabId);
      return;
    }
    if (watch.nextAt && Date.now() >= watch.nextAt - 250) {
      await triggerReload(tabId);
    } else {
      await updateBadgeForWatch(watch);
      const settings = await getSettings();
      await ensureTickerInjected(tabId, watch, settings);
    }
  }
});

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  const watches = await getWatches();
  const watch = watches[String(tabId)];
  if (!watch) return;

  if (changeInfo.title || changeInfo.url || changeInfo.favIconUrl) {
    await withLock(async () => {
      const current = await getWatches();
      const w = current[String(tabId)];
      if (!w) return;
      if (tab.title) w.title = tab.title;
      if (tab.url) {
        w.url = tab.url;
        try {
          w.origin = new URL(tab.url).origin;
        } catch {}
      }
      if (tab.favIconUrl) w.favIconUrl = tab.favIconUrl;
      await saveWatches(current);
    });
  }

  if (changeInfo.status === 'complete') {
    const awaiting = await chrome.storage.session.get(awaitingKey(tabId));
    if (awaiting[awaitingKey(tabId)]) {
      await chrome.storage.session.remove(awaitingKey(tabId));
      await performCheckAfterLoad(tabId);
    } else if (watch.status === 'watching') {
      const settings = await getSettings();
      await ensureTickerInjected(tabId, watch, settings);
      await updateBadgeForWatch(watch);
    } else {
      await updateBadgeForWatch(watch);
    }
  }
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  await clearAlarmsForTab(tabId);
  await chrome.storage.session.remove([pendingKey(tabId), awaitingKey(tabId)]).catch(() => {});
  await withLock(async () => {
    const watches = await getWatches();
    if (watches[String(tabId)]) {
      delete watches[String(tabId)];
      await saveWatches(watches);
    }
  });
});

chrome.notifications.onClicked.addListener(async (notificationId) => {
  const m = notificationId.match(/^ew-change-(\d+)-/);
  if (m) {
    const tabId = Number(m[1]);
    await focusTab(tabId);
  }
  await chrome.notifications.clear(notificationId).catch(() => {});
});

chrome.notifications.onButtonClicked.addListener(async (notificationId, buttonIndex) => {
  const m = notificationId.match(/^ew-change-(\d+)-/);
  if (m) {
    const tabId = Number(m[1]);
    if (buttonIndex === 0) {
      await chrome.tabs.create({
        url: chrome.runtime.getURL(`changes.html?tab=${tabId}`)
      });
    } else if (buttonIndex === 1) {
      await focusTab(tabId);
    }
  }
  await chrome.notifications.clear(notificationId).catch(() => {});
});

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== 'toggle-watch') return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return;
  const tabId = tab.id;

  await withLock(async () => {
    const watches = await getWatches();
    const watch = watches[String(tabId)];
    if (!watch) return;
    const settings = await getSettings();

    if (watch.status === 'watching') {
      watch.status = 'paused';
      watch.nextAt = null;
      await clearAlarmsForTab(tabId);
      await updateBadgeForWatch(watch);
      await syncTicker(tabId, watch, settings);
    } else if (
      watch.status === 'paused' ||
      watch.status === 'stopped' ||
      watch.status === 'changed'
    ) {
      watch.status = 'watching';
      await scheduleWatch(watch, settings, watches);
    }
    await saveWatches(watches);
  });
});

async function reconcileOnBoot() {
  await withLock(async () => {
    const watches = await getWatches();
    const settings = await getSettings();
    let changed = false;
    for (const key of Object.keys(watches)) {
      const tabId = Number(key);
      let tabExists = false;
      try {
        await chrome.tabs.get(tabId);
        tabExists = true;
      } catch {
        tabExists = false;
      }
      if (!tabExists) {
        delete watches[key];
        await clearAlarmsForTab(tabId);
        changed = true;
        continue;
      }
      const watch = watches[key];
      if (watch.status === 'watching') {
        await scheduleWatch(watch, settings, watches);
        changed = true;
      } else {
        await updateBadgeForWatch(watch);
      }
    }
    if (changed) {
      await saveWatches(watches);
    }
  });
}

chrome.runtime.onInstalled.addListener(() => {
  reconcileOnBoot().catch(() => {});
});

chrome.runtime.onStartup.addListener(() => {
  reconcileOnBoot().catch(() => {});
});

// --- Message Router ---

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || typeof msg.type !== 'string') return false;

  const handle = async () => {
    const tabId = msg.tabId ?? sender.tab?.id;

    switch (msg.type) {
      case 'ew-get-state': {
        const watches = await getWatches();
        const settings = await getSettings();
        let pendingPick = null;
        if (tabId !== undefined && tabId !== null) {
          const res = await chrome.storage.session.get(pendingKey(tabId));
          pendingPick = res[pendingKey(tabId)] || null;
        }
        return {
          ok: true,
          watch: tabId !== undefined && tabId !== null ? watches[String(tabId)] || null : null,
          watches,
          settings,
          pendingPick,
          now: Date.now()
        };
      }

      case 'ew-start': {
        if (!tabId) return { ok: false, error: 'Missing tabId' };
        const config = msg.config || {};
        const mode = config.mode === 'page' ? 'page' : 'element';
        const selector = mode === 'element' ? String(config.selector || '') : '';
        if (mode === 'element' && !selector) {
          return { ok: false, error: 'Pick an element first, or switch to Whole page.' };
        }

        const settings = await getSettings();
        const snap = await runSnapshot(tabId, mode, selector, settings.ignoreWhitespace);
        let baseline = '';
        if (snap.found) {
          baseline = snap.text;
        } else if (typeof config.baseline === 'string') {
          baseline = config.baseline;
        } else {
          return { ok: false, error: 'Could not read target element on the page.' };
        }

        let watch = null;
        await withLock(async () => {
          const watches = await getWatches();
          const existing = watches[String(tabId)];
          let origin = config.origin || '';
          if (!origin && config.url) {
            try {
              origin = new URL(config.url).origin;
            } catch {}
          }
          watch = {
            tabId,
            url: config.url || existing?.url || '',
            origin: origin || existing?.origin || '',
            title: config.title || existing?.title || '',
            favIconUrl: config.favIconUrl ?? existing?.favIconUrl ?? '',
            mode,
            selector,
            label:
              mode === 'page'
                ? 'Whole page'
                : config.label || selector,
            intervalSec: Math.max(1, Number(config.intervalSec) || settings.defaultIntervalSec || 60),
            jitter: Boolean(config.jitter),
            maxRefreshes: Math.max(0, Number(config.maxRefreshes) || 0),
            refreshCount: 0,
            rule: {
              type: config.rule?.type || 'any',
              text: String(config.rule?.text || '')
            },
            sound: config.sound !== undefined ? Boolean(config.sound) : true,
            stopAfterChange:
              config.stopAfterChange !== undefined
                ? Boolean(config.stopAfterChange)
                : Boolean(settings.stopAfterChange),
            status: 'watching',
            baseline,
            lastValue: baseline,
            lastCheckAt: Date.now(),
            nextAt: null,
            createdAt: Date.now(),
            history: Array.isArray(existing?.history) ? existing.history : []
          };
          watches[String(tabId)] = watch;
          await scheduleWatch(watch, settings, watches);
          await saveWatches(watches);
        });

        await chrome.storage.session.remove(pendingKey(tabId)).catch(() => {});
        return { ok: true, watch };
      }

      case 'ew-pause': {
        if (!tabId) return { ok: false, error: 'Missing tabId' };
        let updated = null;
        await withLock(async () => {
          const watches = await getWatches();
          const watch = watches[String(tabId)];
          if (!watch) return;
          watch.status = 'paused';
          watch.nextAt = null;
          await saveWatches(watches);
          await clearAlarmsForTab(tabId);
          await updateBadgeForWatch(watch);
          const settings = await getSettings();
          await syncTicker(tabId, watch, settings);
          updated = watch;
        });
        return { ok: Boolean(updated), watch: updated };
      }

      case 'ew-resume':
      case 'ew-keep-watching': {
        if (!tabId) return { ok: false, error: 'Missing tabId' };
        let updated = null;
        await withLock(async () => {
          const watches = await getWatches();
          const watch = watches[String(tabId)];
          if (!watch) return;
          const settings = await getSettings();
          if (watch.status === 'stopped' && watch.maxRefreshes > 0 && watch.refreshCount >= watch.maxRefreshes) {
            watch.refreshCount = 0;
          }
          watch.status = 'watching';
          await scheduleWatch(watch, settings, watches);
          await saveWatches(watches);
          updated = watch;
        });
        return { ok: Boolean(updated), watch: updated };
      }

      case 'ew-stop': {
        if (!tabId) return { ok: false, error: 'Missing tabId' };
        await withLock(async () => {
          const watches = await getWatches();
          delete watches[String(tabId)];
          await saveWatches(watches);
          await clearAlarmsForTab(tabId);
          await setBadge(tabId, '', '#2F5BEA');
          const settings = await getSettings();
          await syncTicker(tabId, null, settings);
        });
        await chrome.storage.session.remove([pendingKey(tabId), awaitingKey(tabId)]).catch(() => {});
        return { ok: true };
      }

      case 'ew-refresh-now': {
        if (!tabId) return { ok: false, error: 'Missing tabId' };
        const watches = await getWatches();
        const watch = watches[String(tabId)];
        if (!watch) return { ok: false, error: 'Watch not found' };
        if (watch.status !== 'watching') {
          await withLock(async () => {
            const current = await getWatches();
            const w = current[String(tabId)];
            if (w) {
              w.status = 'watching';
              await saveWatches(current);
            }
          });
        }
        await triggerReload(tabId, true);
        return { ok: true };
      }

      case 'ew-switch-to-page': {
        if (!tabId) return { ok: false, error: 'Missing tabId' };
        let updated = null;
        await withLock(async () => {
          const watches = await getWatches();
          const watch = watches[String(tabId)];
          if (!watch) return;
          const settings = await getSettings();
          const snap = await runSnapshot(tabId, 'page', '', settings.ignoreWhitespace);
          watch.mode = 'page';
          watch.selector = '';
          watch.label = 'Whole page';
          if (snap.found) {
            watch.baseline = snap.text;
            watch.lastValue = snap.text;
            watch.lastCheckAt = Date.now();
          }
          watch.status = 'watching';
          await scheduleWatch(watch, settings, watches);
          await saveWatches(watches);
          updated = watch;
        });
        return { ok: Boolean(updated), watch: updated };
      }

      case 'ew-start-picker': {
        if (!tabId) return { ok: false, error: 'Missing tabId' };
        try {
          await chrome.scripting.executeScript({
            target: { tabId },
            files: ['picker.js']
          });
          return { ok: true };
        } catch (err) {
          return { ok: false, error: String(err) };
        }
      }

      case 'ew-picked': {
        if (!tabId) return { ok: false, error: 'Missing tabId' };
        const mode = msg.mode === 'page' ? 'page' : 'element';
        const selector = mode === 'page' ? '' : String(msg.selector || '');
        const label = mode === 'page' ? 'Whole page' : String(msg.label || selector);
        const preview = String(msg.preview || '');

        let resumedNotFound = false;
        await withLock(async () => {
          const watches = await getWatches();
          const watch = watches[String(tabId)];
          if (watch && watch.status === 'notfound') {
            const settings = await getSettings();
            watch.mode = mode;
            watch.selector = selector;
            watch.label = label;
            watch.baseline = preview;
            watch.lastValue = preview;
            watch.lastCheckAt = Date.now();
            watch.status = 'watching';
            await scheduleWatch(watch, settings, watches);
            await saveWatches(watches);
            resumedNotFound = true;
          }
        });

        if (!resumedNotFound) {
          await chrome.storage.session.set({
            [pendingKey(tabId)]: {
              mode,
              selector,
              label,
              preview,
              url: msg.url || sender.tab?.url || '',
              title: msg.title || sender.tab?.title || '',
              pickedAt: Date.now()
            }
          });
          const watches = await getWatches();
          if (!watches[String(tabId)]) {
            await setBadge(tabId, '✓', '#2F5BEA');
          }
        }
        return { ok: true, resumedNotFound };
      }

      case 'ew-clear-pick': {
        if (!tabId) return { ok: false, error: 'Missing tabId' };
        await chrome.storage.session.remove(pendingKey(tabId));
        const watches = await getWatches();
        if (!watches[String(tabId)]) {
          await setBadge(tabId, '', '#2F5BEA');
        }
        return { ok: true };
      }

      case 'ew-ticker-hello': {
        if (!tabId) return { ok: false };
        const watches = await getWatches();
        const settings = await getSettings();
        return {
          ok: true,
          tabId,
          watch: watches[String(tabId)] || null,
          settings
        };
      }

      case 'ew-tick': {
        if (!tabId) return { ok: false };
        const watches = await getWatches();
        const watch = watches[String(tabId)];
        if (watch && watch.status === 'watching') {
          await updateBadgeForWatch(watch);
        }
        return { ok: true };
      }

      case 'ew-due': {
        if (!tabId) return { ok: false };
        const watches = await getWatches();
        const watch = watches[String(tabId)];
        if (!watch || watch.status !== 'watching') {
          return { ok: false };
        }
        if (watch.nextAt && Date.now() >= watch.nextAt - 250) {
          await triggerReload(tabId);
          return { ok: true, reloaded: true };
        }
        return { ok: true, reloaded: false, nextAt: watch.nextAt };
      }

      case 'ew-toggle-pill-pause': {
        if (!tabId) return { ok: false };
        let updated = null;
        await withLock(async () => {
          const watches = await getWatches();
          const watch = watches[String(tabId)];
          if (!watch) return;
          const settings = await getSettings();
          if (watch.status === 'watching') {
            watch.status = 'paused';
            watch.nextAt = null;
            await clearAlarmsForTab(tabId);
            await updateBadgeForWatch(watch);
            await syncTicker(tabId, watch, settings);
          } else if (watch.status === 'paused') {
            watch.status = 'watching';
            await scheduleWatch(watch, settings, watches);
          }
          await saveWatches(watches);
          updated = watch;
        });
        return { ok: true, watch: updated };
      }

      case 'ew-update-settings': {
        const current = await getSettings();
        const updated = { ...current, ...(msg.settings || {}) };
        await chrome.storage.local.set({ settings: updated });
        const watches = await getWatches();
        for (const w of Object.values(watches)) {
          if (w.status === 'watching' || w.status === 'paused') {
            if (updated.pagePill) {
              await ensureTickerInjected(w.tabId, w, updated);
            } else {
              await syncTicker(w.tabId, w, updated);
            }
          }
        }
        return { ok: true, settings: updated };
      }

      case 'ew-mark-seen': {
        if (!tabId) return { ok: false };
        let updated = null;
        await withLock(async () => {
          const watches = await getWatches();
          const watch = watches[String(tabId)];
          if (!watch || !Array.isArray(watch.history)) return;
          watch.history = watch.history.map((h) => ({ ...h, seen: true }));
          await saveWatches(watches);
          updated = watch;
        });
        return { ok: Boolean(updated), watch: updated };
      }

      case 'ew-clear-all-history': {
        await withLock(async () => {
          const watches = await getWatches();
          for (const key of Object.keys(watches)) {
            watches[key].history = [];
          }
          await saveWatches(watches);
        });
        return { ok: true };
      }

      case 'ew-merge-rule': {
        if (!tabId) return { ok: false, error: 'Missing tabId' };
        let updated = null;
        await withLock(async () => {
          const watches = await getWatches();
          const watch = watches[String(tabId)];
          if (!watch) return;
          if (msg.rule && typeof msg.rule === 'object') {
            watch.rule = {
              type: msg.rule.type || 'any',
              text: String(msg.rule.text || '')
            };
          }
          if (msg.intervalSec !== undefined) {
            watch.intervalSec = Math.max(1, Number(msg.intervalSec) || 60);
          }
          if (msg.jitter !== undefined) watch.jitter = Boolean(msg.jitter);
          if (msg.maxRefreshes !== undefined) {
            watch.maxRefreshes = Math.max(0, Number(msg.maxRefreshes) || 0);
          }
          if (msg.sound !== undefined) watch.sound = Boolean(msg.sound);
          if (msg.stopAfterChange !== undefined) {
            watch.stopAfterChange = Boolean(msg.stopAfterChange);
          }
          const settings = await getSettings();
          if (watch.status === 'watching') {
            await scheduleWatch(watch, settings, watches);
          }
          await saveWatches(watches);
          updated = watch;
        });
        return { ok: Boolean(updated), watch: updated };
      }

      default:
        return { ok: false, error: `Unknown message type: ${msg.type}` };
    }
  };

  handle()
    .then((res) => sendResponse(res))
    .catch((err) => sendResponse({ ok: false, error: String(err) }));
  return true;
});
