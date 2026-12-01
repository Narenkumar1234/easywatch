import { computeDiff } from './diff.js';

const state = {
  tabId: null,
  watch: null,
  watches: {},
  settings: null,
  selectedIndex: 0,
  viewMode: 'side', // 'side' | 'inline'
  sessionUnseenAts: new Set()
};

const els = {
  crumbTitle: document.getElementById('crumb-title'),
  watchToggleBox: document.getElementById('watch-toggle-box'),
  statusDot: document.getElementById('status-dot'),
  statusText: document.getElementById('status-text'),
  chkWatchActive: document.getElementById('chk-watch-active'),
  btnOpenPage: document.getElementById('btn-open-page'),
  historyCount: document.getElementById('history-count'),
  historyList: document.getElementById('history-list'),
  sidebarInterval: document.getElementById('sidebar-interval'),
  sidebarLimit: document.getElementById('sidebar-limit'),
  mainPane: document.getElementById('main-pane')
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

function formatDurationShort(sec) {
  const s = Math.max(1, Math.round(sec));
  if (s < 60) return `${s}s`;
  if (s % 3600 === 0) return `${s / 3600}h`;
  if (s % 60 === 0) return `${s / 60}m`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}m ${rem}s`;
}

function formatClock(ts) {
  if (!ts) return '—';
  try {
    return new Date(ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  } catch {
    return '—';
  }
}

function formatHistoryTime(ts) {
  if (!ts) return '—';
  try {
    const d = new Date(ts);
    const now = new Date();
    const sameDay =
      d.getFullYear() === now.getFullYear() &&
      d.getMonth() === now.getMonth() &&
      d.getDate() === now.getDate();
    const timeStr = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    if (sameDay) return `Today, ${timeStr}`;
    const dateStr = d.toLocaleDateString([], { month: 'short', day: 'numeric' });
    return `${dateStr}, ${timeStr}`;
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

function truncateInline(text, maxLen = 40) {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!clean) return '(empty)';
  return clean.length > maxLen ? `${clean.slice(0, maxLen - 1)}…` : clean;
}

function renderTokens(tokens) {
  if (!tokens || tokens.length === 0) return '&nbsp;';
  return tokens
    .map((tok) => {
      const escaped = escapeHtml(tok.value);
      if (tok.type === 'remove') {
        return `<del class="tok-del">${escaped}</del>`;
      }
      if (tok.type === 'add') {
        return `<ins class="tok-add">${escaped}</ins>`;
      }
      return escaped;
    })
    .join('');
}

function parseTabParam() {
  const params = new URLSearchParams(location.search);
  const raw = params.get('tab');
  if (raw !== null && /^\d+$/.test(raw)) {
    return Number(raw);
  }
  return null;
}

async function loadState(markInitialUnseen = false) {
  const requestedTabId = parseTabParam();
  const res = await chrome.runtime.sendMessage({
    type: 'ew-get-state',
    tabId: requestedTabId
  });
  if (!res?.ok) return;

  state.watches = res.watches || {};
  state.settings = res.settings || {};
  applyTheme(state.settings.theme);

  if (requestedTabId !== null) {
    state.tabId = requestedTabId;
    state.watch = res.watch || state.watches[String(requestedTabId)] || null;
  } else {
    const all = Object.values(state.watches).sort(
      (a, b) => (b.lastCheckAt || b.createdAt || 0) - (a.lastCheckAt || a.createdAt || 0)
    );
    const preferred = all.find((w) => Array.isArray(w.history) && w.history.length > 0) || all[0] || null;
    state.watch = preferred;
    state.tabId = preferred ? preferred.tabId : null;
  }

  const history = Array.isArray(state.watch?.history) ? state.watch.history.slice(0, 20) : [];
  if (state.selectedIndex >= history.length) {
    state.selectedIndex = 0;
  }

  if (markInitialUnseen && state.watch && history.length > 0) {
    const hasUnseen = history.some((entry) => entry && entry.seen === false);
    if (hasUnseen) {
      history.forEach((entry, idx) => {
        if (idx > 0 && entry && entry.seen === false) {
          state.sessionUnseenAts.add(entry.at);
        }
      });
      await chrome.runtime.sendMessage({
        type: 'ew-mark-seen',
        tabId: state.watch.tabId
      }).catch(() => {});
    }
  }
}

function renderTopbar() {
  const w = state.watch;
  if (!w) {
    els.crumbTitle.textContent = 'No watch selected';
    els.watchToggleBox.hidden = true;
    els.btnOpenPage.hidden = true;
    return;
  }

  const host = safeHost(w.url);
  els.crumbTitle.textContent = w.title ? `${host} — ${w.title}` : host || `Tab #${w.tabId}`;
  document.title = `${w.title || host || 'Changes'} — EasyWatch`;

  els.btnOpenPage.hidden = !w.url;

  const canToggle =
    w.status === 'watching' ||
    w.status === 'paused' ||
    w.status === 'stopped' ||
    w.status === 'changed';

  els.watchToggleBox.hidden = false;
  els.chkWatchActive.checked = w.status === 'watching';
  els.chkWatchActive.disabled = !canToggle;

  const labels = {
    watching: 'Watching',
    paused: 'Paused',
    changed: 'Changed',
    stopped: 'Stopped',
    notfound: 'Element not found',
    'needs-permission': 'Needs permission'
  };
  els.statusText.textContent = labels[w.status] || 'Watching';
  els.statusDot.className = `status-dot ${w.status || ''}`;
}

function renderSidebar() {
  const w = state.watch;
  const history = Array.isArray(w?.history) ? w.history.slice(0, 20) : [];
  els.historyCount.textContent = String(history.length);

  if (w) {
    els.sidebarInterval.textContent = `Every ${formatDurationShort(w.intervalSec)}`;
    const limit = state.settings?.historyLimit || 20;
    els.sidebarLimit.textContent = `Max ${limit}`;
  } else {
    els.sidebarInterval.textContent = '';
    els.sidebarLimit.textContent = '';
  }

  els.historyList.innerHTML = '';
  if (!w || history.length === 0) {
    els.historyList.innerHTML = `<div class="sidebar-empty">No recorded changes yet.</div>`;
    return;
  }

  history.forEach((entry, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `history-item ${idx === state.selectedIndex ? 'active' : ''}`;
    const isUnseen = entry.seen === false || state.sessionUnseenAts.has(entry.at);
    const pct = computePercentDiff(entry.before, entry.after);

    btn.innerHTML = `
      <div class="history-item-top">
        <span class="history-time-wrap">
          ${isUnseen ? '<span class="unseen-dot" title="Unseen"></span>' : ''}
          <span class="history-time">${escapeHtml(formatHistoryTime(entry.at))}</span>
        </span>
        ${pct ? `<span class="chip chip-new mono">${escapeHtml(pct)}</span>` : ''}
      </div>
      <div class="history-preview">
        <span class="history-before">${escapeHtml(truncateInline(entry.before, 20))}</span>
        <span class="history-arrow">→</span>
        <span class="history-after">${escapeHtml(truncateInline(entry.after, 20))}</span>
      </div>
    `;

    btn.addEventListener('click', () => {
      state.selectedIndex = idx;
      state.sessionUnseenAts.delete(entry.at);
      if (entry.seen === false && w) {
        chrome.runtime.sendMessage({ type: 'ew-mark-seen', tabId: w.tabId }).catch(() => {});
      }
      renderSidebar();
      renderMain();
    });

    els.historyList.appendChild(btn);
  });
}

function renderDiffSideBySide(entry, diff) {
  const leftRowsHtml = diff.rows
    .map((row) => {
      if (row.kind === 'add') {
        return `<div class="diff-row row-empty"><span class="line-num"></span><span class="line-sign"></span><span class="line-text">&nbsp;</span></div>`;
      }
      const cls = row.kind === 'equal' ? '' : 'row-old';
      const sign = row.kind === 'equal' ? '' : '-';
      return `<div class="diff-row ${cls}"><span class="line-num">${row.oldLineNum ?? ''}</span><span class="line-sign">${sign}</span><span class="line-text">${renderTokens(row.leftTokens)}</span></div>`;
    })
    .join('');

  const rightRowsHtml = diff.rows
    .map((row) => {
      if (row.kind === 'remove') {
        return `<div class="diff-row row-empty"><span class="line-num"></span><span class="line-sign"></span><span class="line-text">&nbsp;</span></div>`;
      }
      const cls = row.kind === 'equal' ? '' : 'row-new';
      const sign = row.kind === 'equal' ? '' : '+';
      return `<div class="diff-row ${cls}"><span class="line-num">${row.newLineNum ?? ''}</span><span class="line-sign">${sign}</span><span class="line-text">${renderTokens(row.rightTokens)}</span></div>`;
    })
    .join('');

  return `
    <div class="diff-grid">
      <div class="diff-card">
        <div class="diff-card-head">
          <span class="diff-card-label"><span class="dot-old"></span>Before</span>
          <span class="mono" style="font-size:11px;color:var(--text-tertiary)">Previous value</span>
        </div>
        <div class="diff-lines">${leftRowsHtml || '<div class="diff-row"><span class="line-num">1</span><span class="line-sign"></span><span class="line-text">(empty)</span></div>'}</div>
      </div>

      <div class="diff-card">
        <div class="diff-card-head">
          <span class="diff-card-label"><span class="dot-new"></span>After</span>
          <span class="mono" style="font-size:11px;color:var(--new-fg)">${escapeHtml(formatClock(entry.at))}</span>
        </div>
        <div class="diff-lines">${rightRowsHtml || '<div class="diff-row"><span class="line-num">1</span><span class="line-sign"></span><span class="line-text">(empty)</span></div>'}</div>
      </div>
    </div>
  `;
}

function renderDiffInline(entry, diff) {
  const rowsHtml = diff.rows
    .map((row) => {
      let cls = '';
      let sign = '';
      if (row.kind === 'remove') {
        cls = 'row-old';
        sign = '-';
      } else if (row.kind === 'add') {
        cls = 'row-new';
        sign = '+';
      }
      const lineNum = row.newLineNum ?? row.oldLineNum ?? '';
      return `<div class="diff-row ${cls}"><span class="line-num">${lineNum}</span><span class="line-sign">${sign}</span><span class="line-text">${renderTokens(row.inlineTokens)}</span></div>`;
    })
    .join('');

  return `
    <div class="diff-card">
      <div class="diff-card-head">
        <span class="diff-card-label">Before → After</span>
        <span class="mono" style="font-size:11px;color:var(--text-secondary)">${escapeHtml(formatHistoryTime(entry.at))}</span>
      </div>
      <div class="diff-lines">${rowsHtml || '<div class="diff-row"><span class="line-num">1</span><span class="line-sign"></span><span class="line-text">(empty)</span></div>'}</div>
    </div>
  `;
}

function renderMain() {
  const w = state.watch;
  if (!w) {
    els.mainPane.innerHTML = `
      <div class="empty-pane">
        <div class="empty-icon-box">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/>
            <circle cx="12" cy="12" r="3"/>
          </svg>
        </div>
        <h1 class="empty-title">No watch selected</h1>
        <p class="empty-desc">
          There is no active watch for this tab. Open a web page and click Start watching in the EasyWatch popup, or check your watch list in Settings.
        </p>
        <a class="btn btn-secondary" href="options.html#watchlist" style="text-decoration:none;margin-top:4px">Open watch list</a>
      </div>
    `;
    return;
  }

  const history = Array.isArray(w.history) ? w.history.slice(0, 20) : [];
  const entry = history[state.selectedIndex] || null;
  const host = safeHost(w.url);
  const titleText = entry?.title || w.title || host || `Tab #${w.tabId}`;
  const urlText = entry?.url || w.url || '';

  const headerHtml = `
    <div class="target-header">
      <div class="target-info">
        <div class="target-title-row">
          <h1 class="target-title">${escapeHtml(titleText)}</h1>
          ${w.status === 'changed' ? '<span class="chip chip-changed">Changed</span>' : ''}
        </div>
        ${urlText ? `<div class="target-url" title="${escapeHtml(urlText)}">${escapeHtml(urlText)}</div>` : ''}
        <div class="target-meta">
          <span class="selector-pill" title="${escapeHtml(w.selector || w.label)}">${escapeHtml(w.label || w.selector || 'Whole page')}</span>
          <span>·</span>
          <span>${entry ? `Changed ${escapeHtml(formatClock(entry.at))}` : 'No change yet'} · checks every ${escapeHtml(formatDurationShort(w.intervalSec))}</span>
        </div>
      </div>
      ${
        entry
          ? `<div class="mode-toggle" role="tablist" aria-label="Diff layout">
              <button type="button" class="mode-btn ${state.viewMode === 'side' ? 'active' : ''}" data-diff-mode="side">Side by side</button>
              <button type="button" class="mode-btn ${state.viewMode === 'inline' ? 'active' : ''}" data-diff-mode="inline">Inline</button>
            </div>`
          : ''
      }
    </div>
  `;

  if (!entry) {
    const currentVal = w.lastValue ?? w.baseline ?? '';
    els.mainPane.innerHTML = `
      ${headerHtml}
      <div class="empty-pane">
        <div class="empty-icon-box">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="20 6 9 17 4 12"/>
          </svg>
        </div>
        <h2 class="empty-title">No changes yet</h2>
        <p class="empty-desc">
          EasyWatch is tracking this target. When it changes, the before and after comparison will appear here.
        </p>
        ${
          currentVal
            ? `<div class="baseline-card">
                <span class="baseline-label">Current value</span>
                <div class="baseline-value">${escapeHtml(currentVal)}</div>
              </div>`
            : ''
        }
      </div>
    `;
    return;
  }

  const diff = computeDiff(entry.before, entry.after);
  const pct = computePercentDiff(entry.before, entry.after);

  els.mainPane.innerHTML = `
    ${headerHtml}
    <div class="diff-section">
      <div class="diff-toolbar">
        <span class="diff-heading">Before / After</span>
        <div class="diff-summary">
          ${pct ? `<span class="chip chip-new">${escapeHtml(pct)}</span>` : ''}
          <span>${diff.removedWords} removed · ${diff.addedWords} added</span>
        </div>
      </div>
      ${state.viewMode === 'inline' ? renderDiffInline(entry, diff) : renderDiffSideBySide(entry, diff)}
    </div>
  `;

  els.mainPane.querySelectorAll('[data-diff-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.viewMode = btn.dataset.diffMode === 'inline' ? 'inline' : 'side';
      renderMain();
    });
  });
}

function render() {
  renderTopbar();
  renderSidebar();
  renderMain();
}

async function init() {
  els.chkWatchActive.addEventListener('change', async (e) => {
    const w = state.watch;
    if (!w) return;
    const type = e.target.checked ? 'ew-resume' : 'ew-pause';
    await chrome.runtime.sendMessage({ type, tabId: w.tabId });
    await loadState(false);
    render();
  });

  els.btnOpenPage.addEventListener('click', async () => {
    const w = state.watch;
    if (!w) return;
    try {
      const tab = await chrome.tabs.update(w.tabId, { active: true });
      if (tab?.windowId !== undefined) {
        await chrome.windows.update(tab.windowId, { focused: true });
      }
    } catch {
      if (w.url) {
        await chrome.tabs.create({ url: w.url });
      }
    }
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && (changes.watches || changes.settings)) {
      loadState(false).then(render).catch(() => {});
    }
  });

  if (window.matchMedia) {
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
      if (!state.settings || state.settings.theme === 'system') {
        applyTheme('system');
      }
    });
  }

  await loadState(true);
  render();
}

init();
