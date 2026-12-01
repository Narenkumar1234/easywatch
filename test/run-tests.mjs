import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import assert from 'assert/strict';
import { fileURLToPath } from 'url';
import puppeteer from 'puppeteer-core';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const EXT_SRC_DIR = path.join(ROOT_DIR, 'extension');
const FIXTURES_DIR = path.join(__dirname, 'fixtures');

const CHROME_CANDIDATES = [
  path.join(os.homedir(), '.cache/ms-playwright/chromium-1248/chrome-linux64/chrome'),
  '/usr/bin/google-chrome'
];

function findChrome() {
  for (const p of CHROME_CANDIDATES) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error('No Chrome/Chromium binary found');
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function createTempExtensionCopy() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'easywatch-test-ext-'));
  fs.cpSync(EXT_SRC_DIR, tmpDir, { recursive: true });
  const manifestPath = path.join(tmpDir, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  manifest.host_permissions = ['http://127.0.0.1/*', 'http://localhost/*'];
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  return tmpDir;
}

function startFixtureServer() {
  const state = {
    price: '₹1,499',
    priceMissing: false,
    resultsText: 'Pending: 0/3 checks',
    numberVal: '100',
    noiseSeq: 0,
    counts: {
      shop: 0,
      other: 0,
      results: 0,
      number: 0
    },
    timestamps: {
      shop: [],
      other: [],
      results: [],
      number: []
    },
    byTag: {}
  };

  const templates = {
    shop: fs.readFileSync(path.join(FIXTURES_DIR, 'shop.html'), 'utf8'),
    other: fs.readFileSync(path.join(FIXTURES_DIR, 'other.html'), 'utf8'),
    results: fs.readFileSync(path.join(FIXTURES_DIR, 'results.html'), 'utf8'),
    number: fs.readFileSync(path.join(FIXTURES_DIR, 'number.html'), 'utf8')
  };

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  const server = http.createServer((req, res) => {
    const u = new URL(req.url || '/', 'http://127.0.0.1');
    const pathname = u.pathname;
    const tag = u.searchParams.get('tag') || '';

    if (pathname === '/set-price') {
      if (u.searchParams.has('v')) state.price = u.searchParams.get('v') || '';
      if (u.searchParams.has('missing')) {
        state.priceMissing = u.searchParams.get('missing') === '1' || u.searchParams.get('missing') === 'true';
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, price: state.price, priceMissing: state.priceMissing }));
      return;
    }

    if (pathname === '/set-missing') {
      state.priceMissing = u.searchParams.get('missing') === '1' || u.searchParams.get('missing') === 'true';
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, priceMissing: state.priceMissing }));
      return;
    }

    if (pathname === '/set-results') {
      state.resultsText = u.searchParams.get('text') ?? '';
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, resultsText: state.resultsText }));
      return;
    }

    if (pathname === '/set-number') {
      state.numberVal = u.searchParams.get('v') ?? '0';
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, numberVal: state.numberVal }));
      return;
    }

    if (pathname === '/serve-count') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          counts: state.counts,
          timestamps: state.timestamps,
          byTag: state.byTag
        })
      );
      return;
    }

    if (pathname === '/reset-counts') {
      state.counts = { shop: 0, other: 0, results: 0, number: 0 };
      state.timestamps = { shop: [], other: [], results: [], number: [] };
      state.byTag = {};
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }

    const recordLoad = (key) => {
      state.counts[key] += 1;
      state.timestamps[key].push(Date.now());
      if (tag) {
        if (!state.byTag[tag]) state.byTag[tag] = [];
        state.byTag[tag].push(Date.now());
      }
    };

    if (pathname === '/shop.html' || pathname === '/') {
      recordLoad('shop');
      state.noiseSeq += 1;
      const priceBlock = state.priceMissing
        ? '<span class="sold-out-note">Unavailable</span>'
        : `<span class="price-now">${escapeHtml(state.price)}</span>`;
      const noiseText = `Promo #${state.noiseSeq} (${Date.now()})`;
      const html = templates.shop
        .replace('{{PRICE_BLOCK}}', priceBlock)
        .replace('{{NOISE}}', escapeHtml(noiseText));
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store'
      });
      res.end(html);
      return;
    }

    if (pathname === '/other.html') {
      recordLoad('other');
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store'
      });
      res.end(templates.other);
      return;
    }

    if (pathname === '/results.html') {
      recordLoad('results');
      const html = templates.results.replace('{{RESULTS}}', escapeHtml(state.resultsText));
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store'
      });
      res.end(html);
      return;
    }

    if (pathname === '/number.html') {
      recordLoad('number');
      const html = templates.number.replace('{{NUMBER}}', escapeHtml(state.numberVal));
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store'
      });
      res.end(html);
      return;
    }

    res.writeHead(404);
    res.end('Not found');
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}`, state });
    });
  });
}

async function httpGetJson(url) {
  return new Promise((resolve, reject) => {
    http
      .get(url, { agent: false }, (res) => {
        let data = '';
        res.on('data', (chunk) => (data += chunk));
        res.on('end', () => {
          try {
            resolve(JSON.parse(data));
          } catch (e) {
            reject(e);
          }
        });
      })
      .on('error', reject);
  });
}

async function waitUntil(fn, timeoutMs = 20000, intervalMs = 150, label = 'condition') {
  const deadline = Date.now() + timeoutMs;
  let lastVal;
  while (Date.now() < deadline) {
    lastVal = await fn();
    if (lastVal) return lastVal;
    await sleep(intervalMs);
  }
  throw new Error(`Timed out after ${timeoutMs}ms waiting for: ${label}`);
}

async function run() {
  const results = [];
  const extensionErrors = [];

  const record = (name, ok, detail = '') => {
    results.push({ name, ok, detail });
    const tag = ok ? 'PASS' : 'FAIL';
    console.log(`[${tag}] ${name}${detail ? ' — ' + detail : ''}`);
  };

  const runTest = async (name, fn) => {
    try {
      const detail = await fn();
      record(name, true, typeof detail === 'string' ? detail : '');
    } catch (err) {
      record(name, false, err && err.message ? err.message : String(err));
    }
  };

  // Test 1: Manifest constraints (before launching browser, against real extension/manifest.json)
  await runTest('1. Manifest constraints', async () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(EXT_SRC_DIR, 'manifest.json'), 'utf8'));
    assert.deepEqual(manifest.permissions, [
      'storage',
      'alarms',
      'notifications',
      'scripting',
      'activeTab',
      'offscreen'
    ]);
    assert.deepEqual(manifest.optional_host_permissions, ['http://*/*', 'https://*/*']);
    assert.equal(manifest.host_permissions, undefined);
    assert.equal(manifest.content_scripts, undefined);
    assert.equal(manifest.version, '1.0.0');
    assert.ok(manifest.name.length <= 75, `name too long: ${manifest.name.length}`);
    assert.ok(manifest.description.length <= 132, `description too long: ${manifest.description.length}`);
    return `name=${manifest.name.length}ch, desc=${manifest.description.length}ch, v=${manifest.version}`;
  });

  const tmpExtDir = createTempExtensionCopy();
  const tmpDownloadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'easywatch-dl-'));
  const { server, baseUrl } = await startFixtureServer();
  const chromePath = findChrome();

  let browser;
  try {
    browser = await puppeteer.launch({
      executablePath: chromePath,
      headless: 'new',
      args: [
        `--disable-extensions-except=${tmpExtDir}`,
        `--load-extension=${tmpExtDir}`,
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage'
      ],
      defaultViewport: { width: 1280, height: 800 }
    });

    const swTarget = await browser.waitForTarget(
      (t) => t.type() === 'service_worker' && t.url().startsWith('chrome-extension://'),
      { timeout: 10000 }
    );
    const sw = await swTarget.worker();
    const extId = new URL(swTarget.url()).host;

    function attachErrorListeners(page, label) {
      page.on('pageerror', (err) => {
        extensionErrors.push(`[${label}] pageerror: ${err?.message || String(err)}`);
      });
      page.on('console', (msg) => {
        if (msg.type() === 'error') {
          const loc = msg.location()?.url || '';
          if (loc.startsWith(`chrome-extension://${extId}`) || label.startsWith('ext:')) {
            extensionErrors.push(`[${label}] console.error: ${msg.text()} (${loc})`);
          }
        }
      });
    }

    async function getTabIdByUrlFragment(fragment) {
      return sw.evaluate(async (frag) => {
        const tabs = await chrome.tabs.query({});
        const tab = tabs.find((t) => t.url && t.url.includes(frag));
        if (!tab || typeof tab.id !== 'number') {
          throw new Error('Tab not found for fragment: ' + frag);
        }
        return tab.id;
      }, fragment);
    }

    async function getSwState(tabId) {
      return sw.evaluate(async (id) => {
        const { watches } = await chrome.storage.local.get('watches');
        const { settings } = await chrome.storage.local.get('settings');
        const pendingRes = id != null ? await chrome.storage.session.get(`pending-${id}`) : {};
        let badgeText = null;
        if (id != null) {
          try {
            badgeText = await chrome.action.getBadgeText({ tabId: id });
          } catch {
            badgeText = null;
          }
        }
        return {
          watch: id != null ? watches?.[String(id)] || null : null,
          watches: watches || {},
          settings: settings || {},
          pendingPick: id != null ? pendingRes[`pending-${id}`] || null : null,
          testState: self.__ewTest,
          chromeNotifications: await chrome.notifications.getAll(),
          badgeText
        };
      }, tabId);
    }

    async function sendSwAction(tabId, action) {
      const popupPage = await browser.newPage();
      attachErrorListeners(popupPage, 'ext:action-helper');
      await popupPage.goto(`chrome-extension://${extId}/popup.html?tab=${tabId}`, {
        waitUntil: 'domcontentloaded'
      });
      const res = await popupPage.evaluate(
        (payload) => chrome.runtime.sendMessage(payload),
        { ...action, tabId }
      );
      await popupPage.close();
      return res;
    }

    // Open main shop tab and a second unwatched tab
    const shopPage = await browser.newPage();
    attachErrorListeners(shopPage, 'shop');
    await shopPage.goto(`${baseUrl}/shop.html?tag=shop-main`, { waitUntil: 'networkidle0' });
    const shopTabId = await getTabIdByUrlFragment('tag=shop-main');

    const otherPage = await browser.newPage();
    attachErrorListeners(otherPage, 'other');
    await otherPage.goto(`${baseUrl}/other.html?tag=other-tab`, { waitUntil: 'networkidle0' });

    // Test 2: SW starts; popup.html?tab=<id> renders with no console errors (light and dark)
    await runTest('2. SW starts & popup renders (light and dark, no console errors)', async () => {
      assert.ok(swTarget, 'Service worker target missing');
      const popupErrors = [];
      const popupPage = await browser.newPage();
      popupPage.on('pageerror', (err) => popupErrors.push(err.message));
      popupPage.on('console', (msg) => {
        if (msg.type() === 'error') popupErrors.push(msg.text());
      });

      await sendSwAction(shopTabId, { type: 'ew-update-settings', settings: { theme: 'light' } });
      await popupPage.goto(`chrome-extension://${extId}/popup.html?tab=${shopTabId}`, {
        waitUntil: 'networkidle0'
      });
      await sleep(150);
      const lightInfo = await popupPage.evaluate(() => ({
        theme: document.documentElement.getAttribute('data-theme'),
        bg: getComputedStyle(document.body).backgroundColor,
        hasStartBtn: Boolean(document.getElementById('btn-start')),
        hostText: document.getElementById('page-host')?.textContent?.trim()
      }));
      assert.equal(lightInfo.theme, 'light');
      assert.equal(lightInfo.bg, 'rgb(255, 255, 255)');
      assert.equal(lightInfo.hasStartBtn, true);

      await sendSwAction(shopTabId, { type: 'ew-update-settings', settings: { theme: 'dark' } });
      await sleep(150);
      const darkInfo = await popupPage.evaluate(() => ({
        theme: document.documentElement.getAttribute('data-theme'),
        bg: getComputedStyle(document.body).backgroundColor
      }));
      assert.equal(darkInfo.theme, 'dark');
      assert.equal(darkInfo.bg, 'rgb(13, 17, 23)');

      await sendSwAction(shopTabId, { type: 'ew-update-settings', settings: { theme: 'light' } });
      await popupPage.close();
      assert.equal(popupErrors.length, 0, `Popup errors: ${popupErrors.join(' | ')}`);
      return `tab=${shopTabId}, light=${lightInfo.bg}, dark=${darkInfo.bg}`;
    });

    // Test 3: Picker (real ew-start-picker path, mouse hover+click, ArrowUp/ArrowDown, confirm "Watch this")
    await runTest('3. Picker hover/click, ArrowUp/ArrowDown & Watch this confirm', async () => {
      const popupPage = await browser.newPage();
      attachErrorListeners(popupPage, 'ext:popup-picker');
      await popupPage.goto(`chrome-extension://${extId}/popup.html?tab=${shopTabId}`, {
        waitUntil: 'networkidle0'
      });
      await sleep(100);
      await popupPage.click('#btn-pick-element');
      await sleep(150);
      await popupPage.close();

      await shopPage.bringToFront();
      const pricePos = await shopPage.evaluate(() => {
        const el = document.querySelector('.price-now');
        const r = el.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      });

      await shopPage.mouse.move(pricePos.x, pricePos.y);
      await shopPage.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

      const hoverState = await sw.evaluate(async (id) => {
        const res = await chrome.scripting.executeScript({
          target: { tabId: id },
          world: 'ISOLATED',
          func: () => window.__ewPicker?._debugState() || null
        });
        return res[0]?.result;
      }, shopTabId);
      assert.ok(hoverState, 'Picker overlay did not mount');
      assert.equal(hoverState.boxVisible, true, 'Overlay highlight box not visible on hover');
      assert.ok(hoverState.tagLabelText.includes('span') && hoverState.tagLabelText.includes('.price-now'),
        `Unexpected tagLabelText: ${hoverState.tagLabelText}`);

      // Click .price-now to open confirm popover
      await shopPage.mouse.click(pricePos.x, pricePos.y);
      await sleep(100);

      // ArrowUp -> parent (.price-row)
      await shopPage.keyboard.press('ArrowUp');
      await sleep(80);
      const afterUp = await sw.evaluate(async (id) => {
        const res = await chrome.scripting.executeScript({
          target: { tabId: id },
          world: 'ISOLATED',
          func: () => ({
            className: window.__ewPicker?.getCurrent()?.className || '',
            debug: window.__ewPicker?._debugState()
          })
        });
        return res[0]?.result;
      }, shopTabId);
      assert.ok(afterUp.className.includes('price-row'), `ArrowUp expected .price-row, got: ${afterUp.className}`);

      // ArrowDown -> back to child (.price-now)
      await shopPage.keyboard.press('ArrowDown');
      await sleep(80);
      const afterDown = await sw.evaluate(async (id) => {
        const res = await chrome.scripting.executeScript({
          target: { tabId: id },
          world: 'ISOLATED',
          func: () => ({
            className: window.__ewPicker?.getCurrent()?.className || '',
            debug: window.__ewPicker?._debugState()
          })
        });
        return res[0]?.result;
      }, shopTabId);
      assert.ok(afterDown.className.includes('price-now'), `ArrowDown expected .price-now, got: ${afterDown.className}`);
      assert.equal(afterDown.debug.confirmOpen, true, 'Confirm popover should be open');
      assert.ok(afterDown.debug.confirmBtnRect && afterDown.debug.confirmBtnRect.width > 0, 'Watch this button rect missing');

      // Click "Watch this" with real mouse coordinates
      const btn = afterDown.debug.confirmBtnRect;
      await shopPage.mouse.click(btn.left + btn.width / 2, btn.top + btn.height / 2);
      await sleep(150);

      const st = await getSwState(shopTabId);
      assert.ok(st.pendingPick, 'pendingPick missing after confirming Watch this');
      const matchCheck = await shopPage.evaluate((sel) => {
        const els = document.querySelectorAll(sel);
        return {
          count: els.length,
          isPriceSpan: Boolean(els[0]?.classList?.contains('price-now')),
          text: els[0]?.innerText?.trim()
        };
      }, st.pendingPick.selector);
      assert.equal(matchCheck.count, 1, `Selector "${st.pendingPick.selector}" matched ${matchCheck.count} elements`);
      assert.equal(matchCheck.isPriceSpan, true, 'Matched element is not .price-now');
      assert.equal(st.pendingPick.preview, matchCheck.text, 'Preview text mismatch');
      return `selector="${st.pendingPick.selector}", preview="${st.pendingPick.preview}"`;
    });

    // Test 4 + 5 + 14: <30s watch (10s, rule 'any', stopAfterChange false) over ~35s, noise ignored, badge format
    let test4Started = false;
    await runTest('4. Refresh timer <30s (10s interval over ~35s, only watched tab reloads)', async () => {
      await httpGetJson(`${baseUrl}/reset-counts`);

      // Start via popup UI to also verify pre-granted origin skips permission prompt
      const popupPage = await browser.newPage();
      attachErrorListeners(popupPage, 'ext:popup-start');
      await popupPage.goto(`chrome-extension://${extId}/popup.html?tab=${shopTabId}`, {
        waitUntil: 'networkidle0'
      });
      await sleep(120);
      await popupPage.click('.interval-chip[data-sec="10"]');
      await sleep(50);
      const stopAfterChecked = await popupPage.$eval('#chk-stop-after', (el) => el.checked);
      if (stopAfterChecked) {
        await popupPage.$eval('#chk-stop-after', (el) => el.closest('label').click());
      }
      await popupPage.click('#btn-start');
      await waitUntil(async () => {
        const s = await getSwState(shopTabId);
        return s.watch && s.watch.status === 'watching';
      }, 4000, 100, 'watch started');
      await popupPage.close();
      test4Started = true;

      // Test 14 check early while watching
      const initSt = await getSwState(shopTabId);
      assert.match(initSt.badgeText, /^\d+[smh]$/, `Expected badge /^\\d+[smh]$/, got "${initSt.badgeText}"`);

      // Wait ~35s while collecting badge observations
      await sleep(35500);

      const countsRes = await httpGetJson(`${baseUrl}/serve-count`);
      const shopLoads = countsRes.byTag['shop-main'] || [];
      const otherLoads = countsRes.counts.other;
      assert.equal(otherLoads, 0, `Other tab unexpectedly reloaded ${otherLoads} times`);
      assert.ok(
        shopLoads.length >= 2 && shopLoads.length <= 4,
        `Expected 3±1 reloads in 35.5s, got ${shopLoads.length}`
      );
      const gaps = [];
      for (let i = 1; i < shopLoads.length; i++) {
        gaps.push(((shopLoads[i] - shopLoads[i - 1]) / 1000).toFixed(2) + 's');
      }
      return `reloads=${shopLoads.length}, gaps=[${gaps.join(', ')}], otherTabReloads=${otherLoads}`;
    });

    await runTest('5. Noise does NOT alert in element mode', async () => {
      assert.ok(test4Started, 'Prerequisite Test 4 did not run');
      const st = await getSwState(shopTabId);
      assert.equal(st.watch.history.length, 0, `Expected empty history, got ${st.watch.history.length}`);
      assert.equal(st.testState.notifications.length, 0, `Expected 0 notifications, got ${st.testState.notifications.length}`);
      return `refreshCount=${st.watch.refreshCount}, history=0, notifications=0`;
    });

    await runTest('14. Badge shows countdown /^\\d+[smh]$/ while watching', async () => {
      const st = await getSwState(shopTabId);
      assert.equal(st.watch.status, 'watching');
      assert.match(st.badgeText, /^\d+[smh]$/, `Badge "${st.badgeText}" did not match /^\\d+[smh]$/`);
      return `badge="${st.badgeText}"`;
    });

    // Test 6 + Test 15: Change detected + Offscreen sound
    let offscreenObserved = false;
    let offscreenError = null;
    await runTest('6. Change detected (₹1,499 → ₹1,199), history, popup, notifications', async () => {
      // Enable stopAfterChange=true for Test 6 so popup renders Change detected card
      await sendSwAction(shopTabId, {
        type: 'ew-merge-rule',
        stopAfterChange: true,
        sound: true,
        intervalSec: 5
      });

      const prevNotifCount = (await getSwState(shopTabId)).testState.notifications.length;
      await httpGetJson(`${baseUrl}/set-price?v=${encodeURIComponent('₹1,199')}`);

      // Poll tightly so we also catch the OFFSCREEN_DOCUMENT before its 900ms auto-close
      const deadline = Date.now() + 14000;
      let triggered = false;
      while (Date.now() < deadline) {
        const snap = await sw.evaluate(async () => {
          const contexts = chrome.runtime.getContexts
            ? await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] })
            : [];
          return {
            notifLen: self.__ewTest.notifications.length,
            offscreenCount: contexts.length,
            offscreenPlayedCount: self.__ewTest.offscreenPlayedCount,
            lastSoundError: self.__ewTest.lastSoundError
          };
        });
        if (snap.offscreenCount > 0) offscreenObserved = true;
        if (snap.lastSoundError) offscreenError = snap.lastSoundError;
        if (snap.notifLen > prevNotifCount) {
          triggered = true;
          // Give playAlertSound a brief moment to create offscreen doc if notification fired just before it
          if (!offscreenObserved) {
            for (let k = 0; k < 10; k++) {
              await sleep(80);
              const s2 = await sw.evaluate(async () => {
                const ctxs = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
                return {
                  offscreenCount: ctxs.length,
                  offscreenPlayedCount: self.__ewTest.offscreenPlayedCount,
                  lastSoundError: self.__ewTest.lastSoundError
                };
              });
              if (s2.offscreenCount > 0 || s2.offscreenPlayedCount > 0) {
                offscreenObserved = true;
              }
              if (s2.lastSoundError) offscreenError = s2.lastSoundError;
              if (offscreenObserved && s2.offscreenPlayedCount > 0) break;
            }
          }
          break;
        }
        await sleep(80);
      }
      assert.equal(triggered, true, 'Notification did not fire after price change');

      // Wait for watch status & history save to settle
      await waitUntil(async () => {
        const s = await getSwState(shopTabId);
        return s.watch && s.watch.status === 'changed' && s.watch.history.length >= 1;
      }, 4000, 100, 'watch status changed');

      const st = await getSwState(shopTabId);
      const entry = st.watch.history[0];
      assert.equal(entry.before, '₹1,499');
      assert.equal(entry.after, '₹1,199');

      const latestNotif = st.testState.notifications[st.testState.notifications.length - 1];
      assert.ok(latestNotif.options.message.includes('₹1,499'), `Notification message missing before: ${latestNotif.options.message}`);
      assert.ok(latestNotif.options.message.includes('₹1,199'), `Notification message missing after: ${latestNotif.options.message}`);
      assert.ok(st.chromeNotifications[latestNotif.id], 'chrome.notifications.getAll() missing notification id');

      // Verify popup shows the change
      const popupPage = await browser.newPage();
      attachErrorListeners(popupPage, 'ext:popup-changed');
      await popupPage.goto(`chrome-extension://${extId}/popup.html?tab=${shopTabId}`, {
        waitUntil: 'networkidle0'
      });
      await sleep(150);
      const popText = await popupPage.evaluate(() => document.body.innerText);
      await popupPage.close();
      assert.ok(popText.includes('Change detected'), 'Popup missing Change detected');
      assert.ok(popText.includes('₹1,499') && popText.includes('₹1,199'), 'Popup missing before/after values');

      return `history=[${entry.before} → ${entry.after}], notifId=${latestNotif.id}`;
    });

    await runTest('15. Sound: offscreen document created on alert with no errors', async () => {
      const st = await getSwState(shopTabId);
      assert.equal(offscreenError, null, `Offscreen error: ${offscreenError}`);
      assert.ok(offscreenObserved, 'OFFSCREEN_DOCUMENT context was not observed');
      assert.ok(st.testState.offscreenPlayedCount >= 1, `offscreenPlayedCount=${st.testState.offscreenPlayedCount}`);
      return `offscreenObserved=true, playedCount=${st.testState.offscreenPlayedCount}`;
    });

    // Test 7: Whole-page mode DOES alert on noise, using a separate tab
    await runTest('7. Whole-page mode alerts on noise (separate tab)', async () => {
      const pageTab = await browser.newPage();
      attachErrorListeners(pageTab, 'shop-wholepage');
      await pageTab.goto(`${baseUrl}/shop.html?tag=whole-page`, { waitUntil: 'networkidle0' });
      const pageTabId = await getTabIdByUrlFragment('tag=whole-page');

      const prevNotifs = (await getSwState(pageTabId)).testState.notifications.length;
      const startRes = await sendSwAction(pageTabId, {
        type: 'ew-start',
        config: {
          url: `${baseUrl}/shop.html?tag=whole-page`,
          origin: baseUrl,
          title: 'Shop Watch Fixture',
          mode: 'page',
          selector: '',
          intervalSec: 4,
          jitter: false,
          maxRefreshes: 0,
          rule: { type: 'any', text: '' },
          sound: false,
          stopAfterChange: true
        }
      });
      assert.equal(startRes.ok, true, startRes.error);

      await waitUntil(async () => {
        const s = await getSwState(pageTabId);
        return s.watch && s.watch.status === 'changed' && s.testState.notifications.length > prevNotifs;
      }, 12000, 200, 'whole-page noise alert');

      const st = await getSwState(pageTabId);
      assert.ok(st.watch.history.length >= 1, 'Expected whole-page history entry');
      await pageTab.close();
      await sleep(200);
      return `status=${st.watch.status}, historyLen=${st.watch.history.length}`;
    });

    // Test 8: Interval >=30s uses chrome.alarms, and fallback alarm exists for <30s
    await runTest('8. Alarms: >=30s uses ew-refresh-<tabId> & <30s has fallback alarm', async () => {
      const alarmPage = await browser.newPage();
      await alarmPage.goto(`${baseUrl}/other.html?tag=alarm-test`, { waitUntil: 'networkidle0' });
      const alarmTabId = await getTabIdByUrlFragment('tag=alarm-test');

      await sendSwAction(alarmTabId, {
        type: 'ew-start',
        config: {
          url: `${baseUrl}/other.html?tag=alarm-test`,
          origin: baseUrl,
          mode: 'page',
          intervalSec: 60,
          jitter: false,
          rule: { type: 'any', text: '' },
          sound: false,
          stopAfterChange: true
        }
      });

      const alarmInfo60 = await sw.evaluate(async (id) => {
        const { watches } = await chrome.storage.local.get('watches');
        const w = watches[String(id)];
        const refreshAlarm = await chrome.alarms.get(`ew-refresh-${id}`);
        const fallbackAlarm = await chrome.alarms.get(`ew-fallback-${id}`);
        return { nextAt: w?.nextAt, refreshAlarm, fallbackAlarm };
      }, alarmTabId);

      assert.ok(alarmInfo60.refreshAlarm, 'Missing ew-refresh-<tabId> for 60s watch');
      assert.ok(
        Math.abs(alarmInfo60.refreshAlarm.scheduledTime - alarmInfo60.nextAt) < 1500,
        `scheduledTime=${alarmInfo60.refreshAlarm.scheduledTime} vs nextAt=${alarmInfo60.nextAt}`
      );
      assert.ok(alarmInfo60.fallbackAlarm, 'Missing ew-fallback-<tabId> for 60s watch');

      // Switch to 10s (<30s) and verify fallback alarm exists (and refresh alarm cleared)
      await sendSwAction(alarmTabId, { type: 'ew-merge-rule', intervalSec: 10 });
      const alarmInfo10 = await sw.evaluate(async (id) => {
        const refreshAlarm = await chrome.alarms.get(`ew-refresh-${id}`);
        const fallbackAlarm = await chrome.alarms.get(`ew-fallback-${id}`);
        return { refreshAlarm, fallbackAlarm };
      }, alarmTabId);

      assert.equal(alarmInfo10.refreshAlarm, undefined, 'ew-refresh alarm should be cleared for <30s');
      assert.ok(alarmInfo10.fallbackAlarm, 'Missing ew-fallback-<tabId> for <30s watch');

      await sendSwAction(alarmTabId, { type: 'ew-stop' });
      await alarmPage.close();
      return '60s refresh+fallback alarms & <30s fallback alarm verified';
    });

    // Test 9: Jitter within 0.9x - 1.1x
    await runTest('9. Jitter within 0.9x–1.1x of interval', async () => {
      const jitterPage = await browser.newPage();
      await jitterPage.goto(`${baseUrl}/other.html?tag=jitter-test`, { waitUntil: 'networkidle0' });
      const jitterTabId = await getTabIdByUrlFragment('tag=jitter-test');

      // Test exported helper via self.__ewTest + observed nextAt deltas via ew-start
      const helperSamples = await sw.evaluate(() => {
        const out = [];
        for (let i = 0; i < 40; i++) {
          out.push(self.__ewTest.computeJitteredIntervalSec(60, true));
        }
        return out;
      });
      for (const s of helperSamples) {
        assert.ok(s >= 54 && s <= 66, `Helper jitter sample out of [54, 66]: ${s}`);
      }

      const deltas = [];
      for (let i = 0; i < 6; i++) {
        const before = Date.now();
        const res = await sendSwAction(jitterTabId, {
          type: 'ew-start',
          config: {
            url: `${baseUrl}/other.html?tag=jitter-test`,
            origin: baseUrl,
            mode: 'page',
            intervalSec: 60,
            jitter: true,
            rule: { type: 'any', text: '' },
            sound: false
          }
        });
        const deltaSec = (res.watch.nextAt - before) / 1000;
        assert.ok(deltaSec >= 53.5 && deltaSec <= 66.5, `Observed nextAt deltaSec=${deltaSec} out of [54, 66]`);
        deltas.push(deltaSec.toFixed(1) + 's');
      }

      await sendSwAction(jitterTabId, { type: 'ew-stop' });
      await jitterPage.close();
      return `helper[min=${Math.min(...helperSamples).toFixed(1)}, max=${Math.max(...helperSamples).toFixed(1)}], observed=[${deltas.join(', ')}]`;
    });

    // Test 10: maxRefreshes: 10s watch with maxRefreshes 2 stops after 2 reloads
    await runTest('10. maxRefreshes=2 (10s) stops after 2 reloads', async () => {
      const maxPage = await browser.newPage();
      await httpGetJson(`${baseUrl}/reset-counts`);
      await maxPage.goto(`${baseUrl}/shop.html?tag=max-ref`, { waitUntil: 'networkidle0' });
      const maxTabId = await getTabIdByUrlFragment('tag=max-ref');

      await sendSwAction(maxTabId, {
        type: 'ew-start',
        config: {
          url: `${baseUrl}/shop.html?tag=max-ref`,
          origin: baseUrl,
          mode: 'element',
          selector: 'span.price-now',
          intervalSec: 10,
          jitter: false,
          maxRefreshes: 2,
          rule: { type: 'any', text: '' },
          sound: false,
          stopAfterChange: false
        }
      });

      await waitUntil(async () => {
        const s = await getSwState(maxTabId);
        return s.watch && s.watch.status === 'stopped';
      }, 30000, 250, 'maxRefreshes=2 status stopped');

      const st = await getSwState(maxTabId);
      const counts = await httpGetJson(`${baseUrl}/serve-count`);
      // Initial load (1) + 2 reloads (2) = 3 total GETs with tag=max-ref
      const totalLoads = (counts.byTag['max-ref'] || []).length;
      assert.equal(st.watch.refreshCount, 2, `Expected refreshCount=2, got ${st.watch.refreshCount}`);
      assert.equal(totalLoads, 3, `Expected 1 initial + 2 reloads = 3 loads, got ${totalLoads}`);

      await sleep(3000);
      const countsAfter = await httpGetJson(`${baseUrl}/serve-count`);
      assert.equal((countsAfter.byTag['max-ref'] || []).length, 3, 'Reloaded again after stopping');

      await maxPage.close();
      return `status=${st.watch.status}, refreshCount=${st.watch.refreshCount}, totalLoads=${totalLoads}`;
    });

    // Test 11: Element not found -> status 'notfound', badge '?', no change alert
    await runTest('11. Element not found -> status notfound, badge "?", no alert', async () => {
      await httpGetJson(`${baseUrl}/set-price?v=${encodeURIComponent('₹1,499')}&missing=0`);
      const nfPage = await browser.newPage();
      try {
        await nfPage.goto(`${baseUrl}/shop.html?tag=not-found`, { waitUntil: 'networkidle0' });
        const nfTabId = await getTabIdByUrlFragment('tag=not-found');

        const prevNotifs = (await getSwState(nfTabId)).testState.notifications.length;
        await sendSwAction(nfTabId, {
          type: 'ew-start',
          config: {
            url: `${baseUrl}/shop.html?tag=not-found`,
            origin: baseUrl,
            mode: 'element',
            selector: 'span.price-now',
            intervalSec: 4,
            jitter: false,
            rule: { type: 'any', text: '' },
            sound: false,
            stopAfterChange: true
          }
        });
        await nfPage.bringToFront();
        await httpGetJson(`${baseUrl}/set-missing?missing=1`);

        try {
          await waitUntil(async () => {
            const s = await getSwState(nfTabId);
            return s.watch && s.watch.status === 'notfound';
          }, 18000, 200, 'status notfound');
        } catch (e) {
          const dbg = await getSwState(nfTabId);
          const cnt = await httpGetJson(`${baseUrl}/serve-count`);
          throw new Error(`${e.message} (status=${dbg.watch?.status}, refreshCount=${dbg.watch?.refreshCount}, lastValue=${dbg.watch?.lastValue}, loads=${(cnt.byTag['not-found'] || []).length})`);
        }

        const st = await getSwState(nfTabId);
        assert.equal(st.badgeText, '?', `Expected badge "?", got "${st.badgeText}"`);
        assert.equal(st.testState.notifications.length, prevNotifs, 'No change alert should fire on notfound');

        return `status=${st.watch.status}, badge="${st.badgeText}"`;
      } finally {
        await httpGetJson(`${baseUrl}/set-missing?missing=0`).catch(() => {});
        await nfPage.close().catch(() => {});
      }
    });

    // Test 12: Rules ('contains', 'down', 'up') including non-matching changes
    await runTest('12. Rules: contains, down, up (matching & non-matching changes)', async () => {
      // (a) contains
      await httpGetJson(`${baseUrl}/set-results?text=${encodeURIComponent('Pending: 0/3')}`);
      const resPage = await browser.newPage();
      await resPage.goto(`${baseUrl}/results.html?tag=rule-contains`, { waitUntil: 'networkidle0' });
      const resTabId = await getTabIdByUrlFragment('tag=rule-contains');

      await sendSwAction(resTabId, {
        type: 'ew-start',
        config: {
          url: `${baseUrl}/results.html?tag=rule-contains`,
          origin: baseUrl,
          mode: 'element',
          selector: '#results-list',
          intervalSec: 3,
          jitter: false,
          rule: { type: 'contains', text: 'PASS' },
          sound: false,
          stopAfterChange: true
        }
      });

      let notifsBefore = (await getSwState(resTabId)).testState.notifications.length;
      // Non-matching change
      await httpGetJson(`${baseUrl}/set-results?text=${encodeURIComponent('Running: 2/3')}`);
      await waitUntil(async () => {
        const s = await getSwState(resTabId);
        return s.watch && s.watch.lastValue.includes('Running: 2/3');
      }, 9000, 150, 'contains non-matching refresh');
      let stRes = await getSwState(resTabId);
      assert.equal(stRes.watch.status, 'watching', 'contains should not trigger on non-matching text');
      assert.equal(stRes.testState.notifications.length, notifsBefore, 'No notification for non-matching contains');

      // Matching change ("PASS")
      await httpGetJson(`${baseUrl}/set-results?text=${encodeURIComponent('Result: PASS (3/3)')}`);
      await waitUntil(async () => {
        const s = await getSwState(resTabId);
        return s.watch && s.watch.status === 'changed';
      }, 9000, 150, 'contains PASS match');
      stRes = await getSwState(resTabId);
      assert.equal(stRes.testState.notifications.length, notifsBefore + 1, 'Expected notification on PASS');
      await resPage.close();

      // (b) down
      await httpGetJson(`${baseUrl}/set-number?v=100`);
      const numPage = await browser.newPage();
      await numPage.goto(`${baseUrl}/number.html?tag=rule-num`, { waitUntil: 'networkidle0' });
      const numTabId = await getTabIdByUrlFragment('tag=rule-num');

      await sendSwAction(numTabId, {
        type: 'ew-start',
        config: {
          url: `${baseUrl}/number.html?tag=rule-num`,
          origin: baseUrl,
          mode: 'element',
          selector: '#metric-val',
          intervalSec: 3,
          jitter: false,
          rule: { type: 'down', text: '' },
          sound: false,
          stopAfterChange: true
        }
      });

      notifsBefore = (await getSwState(numTabId)).testState.notifications.length;
      // Non-matching change (goes UP 100 -> 125)
      await httpGetJson(`${baseUrl}/set-number?v=125`);
      await waitUntil(async () => {
        const s = await getSwState(numTabId);
        return s.watch && s.watch.lastValue === '125';
      }, 9000, 150, 'down non-matching up refresh');
      let stNum = await getSwState(numTabId);
      assert.equal(stNum.watch.status, 'watching', 'down rule must not alert when number goes up');
      assert.equal(stNum.testState.notifications.length, notifsBefore);

      // Matching change (goes DOWN 100 -> 80)
      await httpGetJson(`${baseUrl}/set-number?v=80`);
      await waitUntil(async () => {
        const s = await getSwState(numTabId);
        return s.watch && s.watch.status === 'changed';
      }, 9000, 150, 'down match');
      stNum = await getSwState(numTabId);
      assert.equal(stNum.testState.notifications.length, notifsBefore + 1);

      // (c) up
      await sendSwAction(numTabId, {
        type: 'ew-start',
        config: {
          url: `${baseUrl}/number.html?tag=rule-num`,
          origin: baseUrl,
          mode: 'element',
          selector: '#metric-val',
          intervalSec: 3,
          jitter: false,
          rule: { type: 'up', text: '' },
          sound: false,
          stopAfterChange: true
        }
      });

      notifsBefore = (await getSwState(numTabId)).testState.notifications.length;
      // Non-matching change (goes DOWN 80 -> 70)
      await httpGetJson(`${baseUrl}/set-number?v=70`);
      await waitUntil(async () => {
        const s = await getSwState(numTabId);
        return s.watch && s.watch.lastValue === '70';
      }, 9000, 150, 'up non-matching down refresh');
      stNum = await getSwState(numTabId);
      assert.equal(stNum.watch.status, 'watching', 'up rule must not alert when number goes down');
      assert.equal(stNum.testState.notifications.length, notifsBefore);

      // Matching change (goes UP 80 -> 110)
      await httpGetJson(`${baseUrl}/set-number?v=110`);
      await waitUntil(async () => {
        const s = await getSwState(numTabId);
        return s.watch && s.watch.status === 'changed';
      }, 9000, 150, 'up match');
      stNum = await getSwState(numTabId);
      assert.equal(stNum.testState.notifications.length, notifsBefore + 1);

      await numPage.close();
      return 'contains (ignore Running, alert PASS), down (ignore 125, alert 80), up (ignore 70, alert 110)';
    });

    // Test 13: Pause/Resume/Stop/Refresh now via messages
    await runTest('13. Pause/Resume/Stop/Refresh-now via messages', async () => {
      const ctrlPage = await browser.newPage();
      await httpGetJson(`${baseUrl}/reset-counts`);
      await ctrlPage.goto(`${baseUrl}/other.html?tag=ctrl-tab`, { waitUntil: 'networkidle0' });
      const ctrlTabId = await getTabIdByUrlFragment('tag=ctrl-tab');

      await sendSwAction(ctrlTabId, {
        type: 'ew-start',
        config: {
          url: `${baseUrl}/other.html?tag=ctrl-tab`,
          origin: baseUrl,
          mode: 'page',
          intervalSec: 5,
          jitter: false,
          rule: { type: 'any', text: '' },
          sound: false,
          stopAfterChange: false
        }
      });

      // Pause
      const pauseRes = await sendSwAction(ctrlTabId, { type: 'ew-pause' });
      assert.equal(pauseRes.watch.status, 'paused');
      const countAtPause = (await httpGetJson(`${baseUrl}/serve-count`)).byTag['ctrl-tab'].length;

      // Verify load count unchanged over 15s
      await sleep(15500);
      const countAfterPauseWait = (await httpGetJson(`${baseUrl}/serve-count`)).byTag['ctrl-tab'].length;
      assert.equal(countAfterPauseWait, countAtPause, `Reloaded while paused: ${countAtPause} -> ${countAfterPauseWait}`);

      // Resume -> reloads again
      const resumeRes = await sendSwAction(ctrlTabId, { type: 'ew-resume' });
      assert.equal(resumeRes.watch.status, 'watching');
      await waitUntil(async () => {
        const c = (await httpGetJson(`${baseUrl}/serve-count`)).byTag['ctrl-tab'].length;
        return c > countAfterPauseWait;
      }, 10000, 200, 'reload after resume');

      // Refresh now -> reloads at once
      const beforeNow = (await httpGetJson(`${baseUrl}/serve-count`)).byTag['ctrl-tab'].length;
      await sendSwAction(ctrlTabId, { type: 'ew-refresh-now' });
      await waitUntil(async () => {
        const c = (await httpGetJson(`${baseUrl}/serve-count`)).byTag['ctrl-tab'].length;
        return c > beforeNow;
      }, 4000, 100, 'refresh-now reload');

      // Stop -> removes watch
      await sendSwAction(ctrlTabId, { type: 'ew-stop' });
      const afterStop = await getSwState(ctrlTabId);
      assert.equal(afterStop.watch, null);
      assert.equal(afterStop.badgeText, '');

      await ctrlPage.close();
      return 'paused 15s (0 reloads), resumed, refresh-now immediate, stopped';
    });

    // Test 16: changes.html?tab=<id> diff highlights + options.html Export & Import validation
    await runTest('16. changes.html diff highlights & options.html Export/Import JSON', async () => {
      // Inspect changes.html for shopTabId (has ₹1,499 -> ₹1,199 from Test 6)
      const changesPage = await browser.newPage();
      attachErrorListeners(changesPage, 'ext:changes');
      await changesPage.goto(`chrome-extension://${extId}/changes.html?tab=${shopTabId}`, {
        waitUntil: 'networkidle0'
      });
      await sleep(150);

      const diffCheck = await changesPage.evaluate(() => ({
        delTexts: Array.from(document.querySelectorAll('del.tok-del')).map((e) => e.textContent.trim()),
        insTexts: Array.from(document.querySelectorAll('ins.tok-add')).map((e) => e.textContent.trim())
      }));
      assert.ok(diffCheck.delTexts.includes('₹1,499'), `Missing del ₹1,499, got ${JSON.stringify(diffCheck.delTexts)}`);
      assert.ok(diffCheck.insTexts.includes('₹1,199'), `Missing ins ₹1,199, got ${JSON.stringify(diffCheck.insTexts)}`);

      // Switch to Inline diff and verify both del & ins render
      await changesPage.click('[data-diff-mode="inline"]');
      await sleep(80);
      const inlineCheck = await changesPage.evaluate(() => ({
        delTexts: Array.from(document.querySelectorAll('del.tok-del')).map((e) => e.textContent.trim()),
        insTexts: Array.from(document.querySelectorAll('ins.tok-add')).map((e) => e.textContent.trim())
      }));
      assert.ok(inlineCheck.delTexts.includes('₹1,499'));
      assert.ok(inlineCheck.insTexts.includes('₹1,199'));
      await changesPage.close();

      // Open options.html and test Export + Import
      const optionsPage = await browser.newPage();
      attachErrorListeners(optionsPage, 'ext:options');
      const cdp = await optionsPage.target().createCDPSession();
      await cdp.send('Page.setDownloadBehavior', {
        behavior: 'allow',
        downloadPath: tmpDownloadDir
      });

      await optionsPage.goto(`chrome-extension://${extId}/options.html`, {
        waitUntil: 'networkidle0'
      });
      await sleep(150);

      await optionsPage.click('#btn-export-json');
      const exportedFile = await waitUntil(() => {
        const files = fs.readdirSync(tmpDownloadDir).filter((f) => f.endsWith('.json'));
        return files.length > 0 ? path.join(tmpDownloadDir, files[0]) : null;
      }, 5000, 100, 'exported JSON download');

      const exportedData = JSON.parse(fs.readFileSync(exportedFile, 'utf8'));
      assert.equal(exportedData.version, 1);
      assert.ok(
        Array.isArray(exportedData.watches) && exportedData.watches.some((w) => w.tabId === shopTabId),
        'Exported JSON does not contain shopTabId watch'
      );

      // Test Import validation with invalid JSON first
      const badJsonPath = path.join(tmpDownloadDir, 'bad.json');
      fs.writeFileSync(badJsonPath, '{"watches": "not-an-array"}');
      const fileInput = await optionsPage.$('#input-import-file');
      await fileInput.uploadFile(badJsonPath);
      await waitUntil(async () => {
        return optionsPage.evaluate(() => {
          const el = document.getElementById('data-feedback');
          return el && !el.hidden && el.classList.contains('err') ? el.textContent : null;
        });
      }, 3000, 100, 'invalid import error feedback');

      // Test Import with valid exported JSON
      await fileInput.uploadFile(exportedFile);
      const okFeedback = await waitUntil(async () => {
        return optionsPage.evaluate(() => {
          const el = document.getElementById('data-feedback');
          return el && !el.hidden && el.classList.contains('ok') ? el.textContent : null;
        });
      }, 3000, 100, 'valid import ok feedback');
      assert.ok(okFeedback.includes('Imported:'), `Unexpected feedback: ${okFeedback}`);

      await optionsPage.close();
      return `diff=[del:${diffCheck.delTexts[0]}, ins:${diffCheck.insTexts[0]}], import="${okFeedback}"`;
    });

    // Test 17: Tab close removes the watch
    await runTest('17. Tab close removes the watch', async () => {
      const before = await getSwState(shopTabId);
      const tabExistsBefore = await sw.evaluate(async (id) => {
        try {
          await chrome.tabs.get(id);
          return true;
        } catch {
          return false;
        }
      }, shopTabId);
      assert.ok(before.watch, `Expected watch to exist before closing shopPage (tabExists=${tabExistsBefore}, closed=${shopPage.isClosed()})`);
      await shopPage.close();
      await waitUntil(async () => {
        const s = await getSwState(shopTabId);
        return s.watch === null;
      }, 4000, 100, 'watch removed on tab close');
      await otherPage.close();
      return `watch for tab ${shopTabId} removed on close`;
    });

    if (extensionErrors.length > 0) {
      record('Extension console/page errors', false, extensionErrors.join(' | '));
    }
  } finally {
    if (browser) await browser.close().catch(() => {});
    server.close();
    fs.rmSync(tmpExtDir, { recursive: true, force: true });
    fs.rmSync(tmpDownloadDir, { recursive: true, force: true });
  }

  console.log('\n==================== SUMMARY TABLE ====================');
  for (const r of results) {
    const status = r.ok ? 'PASS' : 'FAIL';
    console.log(`${status.padEnd(4)} | ${r.name}${r.detail ? ' | ' + r.detail : ''}`);
  }
  const passed = results.filter((r) => r.ok).length;
  console.log(`=======================================================`);
  console.log(`Total: ${passed}/${results.length} passed`);

  if (passed !== results.length) {
    process.exit(1);
  }
}

run().catch((err) => {
  console.error('Fatal test runner error:', err);
  process.exit(1);
});
