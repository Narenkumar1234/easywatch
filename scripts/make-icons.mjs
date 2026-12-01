import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const require = createRequire(path.join(rootDir, 'test', 'package.json'));
const puppeteer = require('puppeteer-core');

const CHROME_PATH = '/home/box/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome';
const ICON_SIZES = [16, 32, 48, 128];

function readPngDimensions(buf) {
  const sig = buf.subarray(0, 8);
  const expectedSig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (!sig.equals(expectedSig)) {
    throw new Error('Invalid PNG signature');
  }
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  return { width, height };
}

async function main() {
  const fullSvg = await fs.readFile(path.join(rootDir, 'design/icon/easywatch.svg'), 'utf8');
  const smallSvg = await fs.readFile(path.join(rootDir, 'design/icon/easywatch-16.svg'), 'utf8');
  const outDir = path.join(rootDir, 'extension/icons');
  await fs.mkdir(outDir, { recursive: true });

  const browser = await puppeteer.launch({
    executablePath: CHROME_PATH,
    headless: 'new',
    args: ['--no-sandbox', '--disable-setuid-sandbox']
  });

  try {
    for (const size of ICON_SIZES) {
      const page = await browser.newPage();
      await page.setViewport({ width: size, height: size, deviceScaleFactor: 1 });
      const svgMarkup = size <= 16 ? smallSvg : fullSvg;

      await page.setContent(`
        <!doctype html>
        <html>
          <head>
            <style>
              html, body {
                margin: 0;
                padding: 0;
                width: ${size}px;
                height: ${size}px;
                background: transparent;
                overflow: hidden;
              }
              svg {
                display: block;
                width: ${size}px;
                height: ${size}px;
              }
            </style>
          </head>
          <body>${svgMarkup}</body>
        </html>
      `);

      const outPath = path.join(outDir, `icon${size}.png`);
      await page.screenshot({
        path: outPath,
        type: 'png',
        omitBackground: true
      });
      await page.close();

      const buf = await fs.readFile(outPath);
      const dims = readPngDimensions(buf);
      if (dims.width !== size || dims.height !== size) {
        throw new Error(`Expected ${size}x${size} for ${outPath}, got ${dims.width}x${dims.height}`);
      }
      console.log(`Generated ${path.relative(rootDir, outPath)} (${dims.width}x${dims.height}, ${buf.length} bytes)`);
    }
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
