(() => {
  if (window.__ewTicker && typeof window.__ewTicker.destroy === 'function') {
    window.__ewTicker.destroy();
  }

  let destroyed = false;
  let watch = null;
  let settings = null;
  let tabId = null;
  let dueSentForNextAt = null;
  let dueScheduledForNextAt = null;
  let pillDismissed = false;

  let pillHost = null;
  let pillShadow = null;
  let pillEl = null;
  let pillTextEl = null;
  let pillToggleBtn = null;
  let pillDotEl = null;

  function resolveTheme(theme) {
    if (theme === 'dark') return 'dark';
    if (theme === 'light') return 'light';
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches
      ? 'dark'
      : 'light';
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

  function ensurePill() {
    if (pillHost) return;
    pillHost = document.createElement('div');
    pillHost.setAttribute('data-ew-pill', '1');
    pillHost.style.cssText = 'position:fixed;bottom:16px;right:16px;z-index:2147483646;pointer-events:auto;';
    pillShadow = pillHost.attachShadow({ mode: 'closed' });

    const style = document.createElement('style');
    style.textContent = `
      :host { all: initial; }
      .pill {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        height: 30px;
        padding: 0 8px 0 10px;
        border-radius: 6px;
        border: 1px solid #E4E7EC;
        background: #FFFFFF;
        color: #101828;
        font-family: Inter, -apple-system, "Segoe UI", system-ui, sans-serif;
        font-size: 12px;
        line-height: 16px;
        box-shadow: 0 2px 8px rgba(16, 24, 40, 0.10);
        user-select: none;
      }
      .pill.dark {
        border-color: #30363D;
        background: #161B22;
        color: #E6EDF3;
        box-shadow: 0 2px 10px rgba(0, 0, 0, 0.45);
      }
      .dot {
        width: 7px;
        height: 7px;
        border-radius: 50%;
        background: #2F5BEA;
        flex-shrink: 0;
      }
      .pill.dark .dot { background: #6C8CFF; }
      .dot.paused { background: #667085 !important; }
      .time {
        font-family: ui-monospace, "JetBrains Mono", Menlo, Consolas, monospace;
        font-variant-numeric: tabular-nums;
        font-size: 11px;
        font-weight: 500;
        white-space: nowrap;
      }
      .btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 20px;
        height: 20px;
        padding: 0;
        border: none;
        border-radius: 4px;
        background: transparent;
        color: inherit;
        opacity: 0.72;
        cursor: pointer;
      }
      .btn:hover {
        opacity: 1;
        background: rgba(128, 128, 128, 0.14);
      }
    `;

    pillEl = document.createElement('div');
    pillEl.className = 'pill';

    pillDotEl = document.createElement('span');
    pillDotEl.className = 'dot';

    pillTextEl = document.createElement('span');
    pillTextEl.className = 'time';
    pillTextEl.textContent = 'Refresh in 0:00';

    pillToggleBtn = document.createElement('button');
    pillToggleBtn.type = 'button';
    pillToggleBtn.className = 'btn';
    pillToggleBtn.title = 'Pause / Resume';
    pillToggleBtn.innerHTML =
      '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg>';
    pillToggleBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      chrome.runtime.sendMessage({ type: 'ew-toggle-pill-pause' }).catch(() => {});
    });

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'btn';
    closeBtn.title = 'Hide pill';
    closeBtn.innerHTML =
      '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';
    closeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      pillDismissed = true;
      removePill();
    });

    pillEl.append(pillDotEl, pillTextEl, pillToggleBtn, closeBtn);
    pillShadow.append(style, pillEl);
    (document.body || document.documentElement).appendChild(pillHost);
  }

  function removePill() {
    if (pillHost) {
      pillHost.remove();
      pillHost = null;
      pillShadow = null;
      pillEl = null;
      pillTextEl = null;
      pillToggleBtn = null;
      pillDotEl = null;
    }
  }

  function renderPill() {
    const show =
      !pillDismissed &&
      settings?.pagePill &&
      watch &&
      (watch.status === 'watching' || watch.status === 'paused');

    if (!show) {
      removePill();
      return;
    }

    ensurePill();
    const theme = resolveTheme(settings?.theme);
    pillEl.className = theme === 'dark' ? 'pill dark' : 'pill';

    if (watch.status === 'paused') {
      pillDotEl.className = 'dot paused';
      pillTextEl.textContent = 'Paused';
      pillToggleBtn.innerHTML =
        '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="5 3 19 12 5 21 5 3"/></svg>';
    } else {
      pillDotEl.className = 'dot';
      const remSec = watch.nextAt ? (watch.nextAt - Date.now()) / 1000 : watch.intervalSec;
      pillTextEl.textContent = `Refresh in ${formatCountdown(remSec)}`;
      pillToggleBtn.innerHTML =
        '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg>';
    }
  }

  function step() {
    if (destroyed) return;
    if (!watch || watch.status !== 'watching') {
      renderPill();
      return;
    }

    const now = Date.now();
    const remMs = watch.nextAt ? watch.nextAt - now : watch.intervalSec * 1000;
    const remSec = Math.max(0, Math.ceil(remMs / 1000));

    renderPill();

    if (watch.intervalSec < 30 || settings?.pagePill) {
      chrome.runtime.sendMessage({ type: 'ew-tick', tabId, remainingSec: remSec }).catch(() => {});
    }

    if (watch.intervalSec < 30 && watch.nextAt) {
      if (remMs <= 150 && dueSentForNextAt !== watch.nextAt) {
        dueSentForNextAt = watch.nextAt;
        chrome.runtime.sendMessage({ type: 'ew-due', tabId }).catch(() => {});
      } else if (remMs > 150 && remMs < 1100 && dueScheduledForNextAt !== watch.nextAt) {
        dueScheduledForNextAt = watch.nextAt;
        const targetNextAt = watch.nextAt;
        setTimeout(() => {
          if (destroyed || !watch || watch.status !== 'watching' || watch.nextAt !== targetNextAt) return;
          if (dueSentForNextAt !== targetNextAt) {
            dueSentForNextAt = targetNextAt;
            chrome.runtime.sendMessage({ type: 'ew-due', tabId }).catch(() => {});
          }
        }, Math.max(0, remMs));
      }
    }
  }

  const intervalId = setInterval(step, 1000);

  function onMessage(msg) {
    if (destroyed || !msg || msg.type !== 'ew-ticker-sync') return;
    watch = msg.watch || null;
    if (msg.settings) settings = msg.settings;
    if (watch && watch.nextAt !== dueSentForNextAt) {
      dueSentForNextAt = null;
      dueScheduledForNextAt = null;
    }
    if (!watch) {
      destroy();
      return;
    }
    renderPill();
  }

  chrome.runtime.onMessage.addListener(onMessage);

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    clearInterval(intervalId);
    chrome.runtime.onMessage.removeListener(onMessage);
    removePill();
    if (window.__ewTicker && window.__ewTicker.destroy === destroy) {
      delete window.__ewTicker;
    }
  }

  window.__ewTicker = { destroy };

  chrome.runtime
    .sendMessage({ type: 'ew-ticker-hello' })
    .then((res) => {
      if (destroyed || !res?.ok) return;
      tabId = res.tabId;
      watch = res.watch;
      settings = res.settings;
      if (!watch) {
        destroy();
        return;
      }
      step();
    })
    .catch(() => {});
})();
