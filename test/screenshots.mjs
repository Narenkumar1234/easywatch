import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import puppeteer from 'puppeteer-core';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const EXT_SRC_DIR = path.join(ROOT_DIR, 'extension');
const FIXTURES_DIR = path.join(__dirname, 'fixtures');
const SHOTS_DIR = path.join(ROOT_DIR, 'screenshots');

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
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'easywatch-shots-ext-'));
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
    noiseSeq: 0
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

    if (pathname === '/shop.html' || pathname === '/') {
      state.noiseSeq += 1;
      const priceBlock = state.priceMissing
        ? '<span class="sold-out-note">Unavailable</span>'
        : `<span class="price-now">${escapeHtml(state.price)}</span>`;
      const noiseText = `Promo #${state.noiseSeq}`;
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
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(templates.other);
      return;
    }

    if (pathname === '/results.html') {
      const html = templates.results.replace('{{RESULTS}}', escapeHtml(state.resultsText));
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(html);
      return;
    }

    if (pathname === '/number.html') {
      const html = templates.number.replace('{{NUMBER}}', escapeHtml(state.numberVal));
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(html);
      return;
    }

    res.writeHead(404);
    res.end('Not found');
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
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
  while (Date.now() < deadline) {
    const val = await fn();
    if (val) return val;
    await sleep(intervalMs);
  }
  throw new Error(`Timed out after ${timeoutMs}ms waiting for: ${label}`);
}

async function main() {
  fs.mkdirSync(SHOTS_DIR, { recursive: true });
  const tmpExtDir = createTempExtensionCopy();
  const { server, baseUrl } = await startFixtureServer();
  const chromePath = findChrome();

  let browser;
  const saved = [];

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
      defaultViewport: { width: 1280, height: 800, deviceScaleFactor: 2 }
    });

    const swTarget = await browser.waitForTarget(
      (t) => t.type() === 'service_worker' && t.url().startsWith('chrome-extension://'),
      { timeout: 10000 }
    );
    const sw = await swTarget.worker();
    const extId = new URL(swTarget.url()).host;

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
        return {
          watch: id != null ? watches?.[String(id)] || null : null,
          watches: watches || {},
          settings: settings || {},
          pendingPick: id != null ? pendingRes[`pending-${id}`] || null : null
        };
      }, tabId);
    }

    const helperPage = await browser.newPage();
    await helperPage.goto(`chrome-extension://${extId}/offscreen.html`, {
      waitUntil: 'domcontentloaded'
    });

    async function sendSwAction(tabId, action) {
      return helperPage.evaluate(
        (payload) => chrome.runtime.sendMessage(payload),
        { ...action, tabId }
      );
    }

    async function capturePopup(tabId, filename, { theme = 'light', clickSelector = null } = {}) {
      await sendSwAction(tabId, { type: 'ew-update-settings', settings: { theme } });
      const p = await browser.newPage();
      await p.setViewport({ width: 360, height: 700, deviceScaleFactor: 2 });
      await p.goto(`chrome-extension://${extId}/popup.html?tab=${tabId}`, {
        waitUntil: 'networkidle0'
      });
      await sleep(180);
      if (clickSelector) {
        await p.click(clickSelector);
        await sleep(150);
      }
      const box = await p.evaluate(() => {
        const app = document.getElementById('app');
        const r = app.getBoundingClientRect();
        return { x: r.left, y: r.top, width: r.width, height: r.height };
      });
      const outPath = path.join(SHOTS_DIR, filename);
      await p.screenshot({
        path: outPath,
        clip: {
          x: Math.max(0, Math.floor(box.x)),
          y: Math.max(0, Math.floor(box.y)),
          width: 360,
          height: Math.ceil(box.height)
        }
      });
      await p.close();
      await sleep(50);
      saved.push(filename);
      console.log(`Saved ${filename} (${Math.ceil(box.height)}px tall @2x)`);
    }

    // Open main shop tab at 1280x800 @2x
    const shopPage = await browser.newPage();
    await shopPage.setViewport({ width: 1280, height: 800, deviceScaleFactor: 2 });
    await shopPage.goto(`${baseUrl}/shop.html?tag=shot-shop`, { waitUntil: 'networkidle0' });
    const shopTabId = await getTabIdByUrlFragment('tag=shot-shop');

    // 1. 01-popup-setup-light.png
    await capturePopup(shopTabId, '01-popup-setup-light.png', { theme: 'light' });

    // 2. Start real picker -> hover price for 09-picker-overlay.png -> click & confirm Watch this -> 02-popup-setup-dark.png
    await sendSwAction(shopTabId, { type: 'ew-start-picker' });
    await shopPage.bringToFront();
    const pricePos = await shopPage.evaluate(() => {
      const el = document.querySelector('.price-now');
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    });
    await shopPage.mouse.move(pricePos.x, pricePos.y);
    await shopPage.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    await sleep(120);

    await shopPage.screenshot({ path: path.join(SHOTS_DIR, '09-picker-overlay.png') });
    saved.push('09-picker-overlay.png');
    console.log('Saved 09-picker-overlay.png (1280x800 @2x)');

    // Click price and confirm "Watch this" to populate pendingPick naturally
    await shopPage.mouse.click(pricePos.x, pricePos.y);
    await sleep(120);
    const pickerDbg = await sw.evaluate(async (id) => {
      const res = await chrome.scripting.executeScript({
        target: { tabId: id },
        world: 'ISOLATED',
        func: () => window.__ewPicker?._debugState() || null
      });
      return res[0]?.result;
    }, shopTabId);
    const btnRect = pickerDbg.confirmBtnRect;
    await shopPage.mouse.click(btnRect.left + btnRect.width / 2, btnRect.top + btnRect.height / 2);
    await waitUntil(async () => (await getSwState(shopTabId)).pendingPick, 4000, 100, 'pendingPick');

    await capturePopup(shopTabId, '02-popup-setup-dark.png', { theme: 'dark' });

    // 3 & 4. Start real watch (16s interval) -> wait ~7s so countdown ring is mid-way (~0:09) -> capture 03 & 04
    const startRes = await sendSwAction(shopTabId, {
      type: 'ew-start',
      config: {
        url: `${baseUrl}/shop.html?tag=shot-shop`,
        origin: baseUrl,
        title: 'KeyCraft Pro 75% Mechanical Keyboard — Shop Watch Fixture',
        mode: 'element',
        selector: 'span.price-now',
        label: 'span.price-now',
        intervalSec: 16,
        jitter: false,
        maxRefreshes: 0,
        rule: { type: 'any', text: '' },
        sound: true,
        stopAfterChange: true
      }
    });
    if (!startRes?.ok) throw new Error('Failed to start watch: ' + startRes?.error);

    await sleep(6800);
    await capturePopup(shopTabId, '03-popup-watching-light.png', { theme: 'light' });
    await capturePopup(shopTabId, '04-popup-watching-dark.png', { theme: 'dark' });

    // 5 & 6. Change price ₹1,499 -> ₹1,199 and wait for real detection -> 05 & 06
    await sendSwAction(shopTabId, { type: 'ew-merge-rule', intervalSec: 3, stopAfterChange: true, sound: false });
    await httpGetJson(`${baseUrl}/set-price?v=${encodeURIComponent('₹1,199')}`);
    await waitUntil(async () => {
      const s = await getSwState(shopTabId);
      return s.watch && s.watch.status === 'changed' && s.watch.history.length >= 1;
    }, 15000, 150, 'price change ₹1,499 -> ₹1,199');

    await capturePopup(shopTabId, '05-popup-changed-light.png', { theme: 'light' });
    await capturePopup(shopTabId, '06-popup-changed-dark.png', { theme: 'dark' });

    // 7. Pause watch -> 07-popup-paused-light.png
    await sendSwAction(shopTabId, { type: 'ew-keep-watching' });
    await sendSwAction(shopTabId, { type: 'ew-pause' });
    await capturePopup(shopTabId, '07-popup-paused-light.png', { theme: 'light' });

    // 8. Missing element -> 08-popup-notfound-light.png
    await httpGetJson(`${baseUrl}/set-missing?missing=1`);
    await sendSwAction(shopTabId, { type: 'ew-merge-rule', intervalSec: 3 });
    await sendSwAction(shopTabId, { type: 'ew-resume' });
    await waitUntil(async () => {
      const s = await getSwState(shopTabId);
      return s.watch && s.watch.status === 'notfound';
    }, 18000, 200, 'status notfound');
    await capturePopup(shopTabId, '08-popup-notfound-light.png', { theme: 'light' });

    // Restore shop price and create 2 more real history entries so changes.html has 3 entries
    // (1: ₹1,499 -> ₹1,199 already recorded; add 2: ₹1,199 -> ₹1,349 and 3: ₹1,349 -> ₹1,199)
    await httpGetJson(`${baseUrl}/set-price?v=${encodeURIComponent('₹1,199')}&missing=0`);
    await shopPage.reload({ waitUntil: 'networkidle0' });
    await sendSwAction(shopTabId, {
      type: 'ew-start',
      config: {
        url: `${baseUrl}/shop.html?tag=shot-shop`,
        origin: baseUrl,
        title: 'KeyCraft Pro 75% Mechanical Keyboard — Shop Watch Fixture',
        mode: 'element',
        selector: 'span.price-now',
        label: 'span.price-now',
        intervalSec: 3,
        jitter: false,
        maxRefreshes: 0,
        rule: { type: 'any', text: '' },
        sound: false,
        stopAfterChange: false
      }
    });

    await httpGetJson(`${baseUrl}/set-price?v=${encodeURIComponent('₹1,349')}`);
    await waitUntil(async () => {
      const s = await getSwState(shopTabId);
      return s.watch && s.watch.history.length >= 2;
    }, 12000, 150, 'history entry 2');

    await sendSwAction(shopTabId, { type: 'ew-merge-rule', stopAfterChange: true });
    await httpGetJson(`${baseUrl}/set-price?v=${encodeURIComponent('₹1,199')}`);
    await waitUntil(async () => {
      const s = await getSwState(shopTabId);
      return s.watch && s.watch.status === 'changed' && s.watch.history.length >= 3;
    }, 12000, 150, 'history entry 3');

    // 10 & 11. changes.html?tab=<shopTabId> at 1280x800 (light & dark)
    const changesPage = await browser.newPage();
    await changesPage.setViewport({ width: 1280, height: 800, deviceScaleFactor: 2 });
    await sendSwAction(shopTabId, { type: 'ew-update-settings', settings: { theme: 'light' } });
    await changesPage.goto(`chrome-extension://${extId}/changes.html?tab=${shopTabId}`, {
      waitUntil: 'networkidle0'
    });
    await sleep(200);
    await changesPage.screenshot({ path: path.join(SHOTS_DIR, '10-changes-light.png') });
    saved.push('10-changes-light.png');
    console.log('Saved 10-changes-light.png (1280x800 @2x)');

    await sendSwAction(shopTabId, { type: 'ew-update-settings', settings: { theme: 'dark' } });
    await sleep(200);
    await changesPage.screenshot({ path: path.join(SHOTS_DIR, '11-changes-dark.png') });
    saved.push('11-changes-dark.png');
    console.log('Saved 11-changes-dark.png (1280x800 @2x)');
    await changesPage.close();

    // 12. 12-watchlist-popup-light.png (3 watches with different statuses: changed, watching, paused)
    const resultsPage = await browser.newPage();
    await resultsPage.goto(`${baseUrl}/results.html?tag=shot-res`, { waitUntil: 'networkidle0' });
    const resultsTabId = await getTabIdByUrlFragment('tag=shot-res');
    await sendSwAction(resultsTabId, {
      type: 'ew-start',
      config: {
        url: `${baseUrl}/results.html?tag=shot-res`,
        origin: baseUrl,
        title: 'CI Build Status — main',
        mode: 'element',
        selector: '#results-list',
        label: '#results-list',
        intervalSec: 60,
        jitter: false,
        rule: { type: 'contains', text: 'PASS' },
        sound: false,
        stopAfterChange: true
      }
    });

    const numberPage = await browser.newPage();
    await numberPage.goto(`${baseUrl}/number.html?tag=shot-num`, { waitUntil: 'networkidle0' });
    const numberTabId = await getTabIdByUrlFragment('tag=shot-num');
    await sendSwAction(numberTabId, {
      type: 'ew-start',
      config: {
        url: `${baseUrl}/number.html?tag=shot-num`,
        origin: baseUrl,
        title: 'Live Metric Monitor',
        mode: 'element',
        selector: '#metric-val',
        label: '#metric-val',
        intervalSec: 300,
        jitter: false,
        rule: { type: 'down', text: '' },
        sound: false,
        stopAfterChange: true
      }
    });
    await sendSwAction(numberTabId, { type: 'ew-pause' });

    await capturePopup(shopTabId, '12-watchlist-popup-light.png', {
      theme: 'light',
      clickSelector: '#btn-watchlist'
    });

    // 13 & 14. Settings full page (light & dark)
    const optionsPage = await browser.newPage();
    await optionsPage.setViewport({ width: 1280, height: 800, deviceScaleFactor: 2 });
    await sendSwAction(shopTabId, { type: 'ew-update-settings', settings: { theme: 'light' } });
    await optionsPage.goto(`chrome-extension://${extId}/options.html`, {
      waitUntil: 'networkidle0'
    });
    await sleep(200);
    await optionsPage.screenshot({
      path: path.join(SHOTS_DIR, '13-settings-light.png'),
      fullPage: true
    });
    saved.push('13-settings-light.png');
    console.log('Saved 13-settings-light.png (fullPage @2x)');

    await optionsPage.click('[data-theme-val="dark"]');
    await sleep(200);
    await optionsPage.screenshot({
      path: path.join(SHOTS_DIR, '14-settings-dark.png'),
      fullPage: true
    });
    saved.push('14-settings-dark.png');
    console.log('Saved 14-settings-dark.png (fullPage @2x)');
    await optionsPage.close();

    await resultsPage.close();
    await numberPage.close();
    await shopPage.close();

    // 15. 15-icons.png (16/32/48/128 icons on light and dark backgrounds)
    const iconData = {};
    for (const sz of [16, 32, 48, 128]) {
      const buf = fs.readFileSync(path.join(EXT_SRC_DIR, 'icons', `icon${sz}.png`));
      iconData[sz] = `data:image/png;base64,${buf.toString('base64')}`;
    }

    const iconsPage = await browser.newPage();
    await iconsPage.setViewport({ width: 760, height: 420, deviceScaleFactor: 2 });
    await iconsPage.setContent(`
      <!doctype html>
      <html>
      <head>
        <meta charset="utf-8">
        <style>
          * { box-sizing: border-box; }
          body {
            margin: 0;
            padding: 24px;
            background: #F1F5F9;
            font-family: Inter, -apple-system, "Segoe UI", system-ui, sans-serif;
            display: flex;
            flex-direction: column;
            gap: 16px;
          }
          .panel {
            border-radius: 8px;
            padding: 20px 24px;
            display: flex;
            flex-direction: column;
            gap: 16px;
          }
          .panel.light {
            background: #FFFFFF;
            border: 1px solid #E4E7EC;
            color: #101828;
          }
          .panel.dark {
            background: #0D1117;
            border: 1px solid #30363D;
            color: #E6EDF3;
          }
          .panel-title {
            font-size: 12px;
            font-weight: 600;
            text-transform: uppercase;
            letter-spacing: 0.04em;
            opacity: 0.72;
          }
          .row {
            display: flex;
            align-items: flex-end;
            justify-content: space-between;
            gap: 28px;
          }
          .item {
            display: flex;
            flex-direction: column;
            align-items: center;
            gap: 10px;
          }
          .frame {
            display: flex;
            align-items: center;
            justify-content: center;
            min-height: 136px;
          }
          .label {
            font-family: ui-monospace, Menlo, Consolas, monospace;
            font-size: 12px;
            font-weight: 500;
            opacity: 0.85;
          }
        </style>
      </head>
      <body>
        <div class="panel light">
          <div class="panel-title">EasyWatch Icons — Light Background</div>
          <div class="row">
            <div class="item"><div class="frame"><img src="${iconData[16]}" width="16" height="16"></div><span class="label">16×16</span></div>
            <div class="item"><div class="frame"><img src="${iconData[32]}" width="32" height="32"></div><span class="label">32×32</span></div>
            <div class="item"><div class="frame"><img src="${iconData[48]}" width="48" height="48"></div><span class="label">48×48</span></div>
            <div class="item"><div class="frame"><img src="${iconData[128]}" width="128" height="128"></div><span class="label">128×128</span></div>
          </div>
        </div>
        <div class="panel dark">
          <div class="panel-title">EasyWatch Icons — Dark Background</div>
          <div class="row">
            <div class="item"><div class="frame"><img src="${iconData[16]}" width="16" height="16"></div><span class="label">16×16</span></div>
            <div class="item"><div class="frame"><img src="${iconData[32]}" width="32" height="32"></div><span class="label">32×32</span></div>
            <div class="item"><div class="frame"><img src="${iconData[48]}" width="48" height="48"></div><span class="label">48×48</span></div>
            <div class="item"><div class="frame"><img src="${iconData[128]}" width="128" height="128"></div><span class="label">128×128</span></div>
          </div>
        </div>
      </body>
      </html>
    `);
    const bodyBox = await iconsPage.evaluate(() => {
      const r = document.body.getBoundingClientRect();
      return { width: Math.ceil(r.width), height: Math.ceil(r.height) };
    });
    await iconsPage.screenshot({
      path: path.join(SHOTS_DIR, '15-icons.png'),
      clip: { x: 0, y: 0, width: 760, height: bodyBox.height }
    });
    await iconsPage.close();
    await helperPage.close();
    saved.push('15-icons.png');
    console.log(`Saved 15-icons.png (760x${bodyBox.height} @2x)`);

    console.log(`\nAll ${saved.length} screenshots saved to screenshots/`);
  } finally {
    if (browser) await browser.close().catch(() => {});
    server.close();
    fs.rmSync(tmpExtDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('Screenshot generation error:', err);
  process.exit(1);
});
