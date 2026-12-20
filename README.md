# EasyWatch – Auto Refresh & Change Alerts

Auto refresh any tab and get alerted when the part you care about changes. Click an element to watch, get notified when it updates, and inspect old vs. new text side by side. Everything stays locally in your browser—no account, no cloud, no analytics.

## Install from the Chrome Web Store

[![Chrome Web Store](https://img.shields.io/chrome-web-store/v/edihipkikodajchlpcpacillpcmolhpd?label=Chrome%20Web%20Store)](https://chromewebstore.google.com/detail/edihipkikodajchlpcpacillpcmolhpd)

Get EasyWatch directly from the Chrome Web Store:

**[Add to Chrome](https://chromewebstore.google.com/detail/edihipkikodajchlpcpacillpcmolhpd)**

## Screenshots

| Watching a tab (light) | Change detected (dark) | Before / After diff view |
|---|---|---|
| ![EasyWatch popup watching a tab](screenshots/03-popup-watching-light.png) | ![EasyWatch popup showing a detected change](screenshots/06-popup-changed-dark.png) | ![EasyWatch full-tab side-by-side diff view](screenshots/10-changes-light.png) |

## Features

- **Visual element picker**: Click any element on a page to watch just that price, status, seat count, or list—or switch to watching the whole page. Includes keyboard parent/child navigation (`ArrowUp` / `ArrowDown`) and `Esc` to cancel.
- **Flexible refresh intervals**: Presets (`10s`, `30s`, `1m`, `5m`, `15m`, `1h`) or custom intervals, optional random `±10%` jitter, and an optional refresh limit.
- **Alert rules**: Trigger on any change, when specific text appears, or when a number goes up or down.
- **Notifications & synthesized sound**: Chrome notifications with **View changes** and **Go to tab** actions, plus three built-in WebAudio sounds (`Chime`, `Ping`, `Alarm`) with volume control.
- **Before / After diff view**: Full-tab change history (up to 20 snapshots per watch) with a word-level LCS diff in side-by-side or inline layout and line numbers.
- **Watch list & Settings**: Per-tab pause/resume switches in the popup and Settings page, live badge countdowns, optional on-page countdown pill, Light/Dark/System theme, and JSON export/import.

## Permissions & Why Each Is Needed

EasyWatch requests only the permissions required to refresh the tab you choose and compare text locally:

| Permission | Why it is needed |
|---|---|
| `storage` | Save watches, settings, and local change history (`chrome.storage.local`) plus temporary element picks (`chrome.storage.session`). |
| `alarms` | Keep refresh timers reliable across MV3 service worker sleep for intervals of 30 seconds or longer, plus a 30s safety fallback alarm. |
| `notifications` | Show desktop alerts when a watched element or page changes. |
| `scripting` | Inject the element picker overlay, the snapshot text reader after a reload, and the sub-30s ticker/countdown pill into watched tabs. |
| `activeTab` | Let you pick an element on the current tab right after clicking the toolbar icon, without needing install-time access to all sites. |
| `offscreen` | Play synthesized WebAudio alert sounds when a change is detected (MV3 service workers do not have audio output). |
| `optional_host_permissions` (`http://*/*`, `https://*/*`) | Requested **per site only when you click Start watching** so EasyWatch can still read the picked element after that tab reloads. |

EasyWatch intentionally does **not** request the `tabs` permission or install-time `<all_urls>` host access.

## How to Load Unpacked in Chrome

1. Open `chrome://extensions` in Chrome (version 116 or newer).
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and select the `extension/` directory in this repository.
4. Pin **EasyWatch** from the extensions puzzle menu for quick access to the badge countdown.

## Development & Tests

- **Syntax check** all extension JavaScript files:
  ```bash
  node --check extension/*.js
  ```
- **Regenerate PNG icons** from `design/icon/easywatch.svg` and `design/icon/easywatch-16.svg`:
  ```bash
  cd test && npm install && cd ..
  node scripts/make-icons.mjs
  ```
- **Automated tests** (Puppeteer against Playwright Chromium):
  ```bash
  cd test && npm install && npm test
  ```
  *(Note: Chrome's branded `/usr/bin/google-chrome` ignores `--load-extension`, so headless extension testing uses Playwright Chromium.)*

## Privacy

See the [Privacy Policy](https://narenkumar1234.github.io/easywatch/privacy.html) (or [extension/docs/privacy.html](extension/docs/privacy.html)). No data leaves your browser.
