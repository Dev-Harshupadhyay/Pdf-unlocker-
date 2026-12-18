// Benchmark for the background-removal engine.
// Reproduces the reported failure ("white clothes on white background erased")
// with synthetic ground-truth images and measures the portrait pipeline:
//   subject recall (never destroy the subject) + background removal rate.
// Usage: node scripts/bench-segmentation.mjs   (requires `npm run build` first)
import { chromium } from '@playwright/test';
import fs from 'node:fs/promises';
import path from 'node:path';

const root = process.cwd();
const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true });
await context.route('https://unfold.test/**', async route => {
  const pathname = new URL(route.request().url()).pathname;
  await route.fulfill({ path: path.join(root, pathname === '/' ? 'dist/index.html' : 'public' + pathname), contentType: pathname === '/' ? 'text/html' : undefined });
});
const page = await context.newPage();
const errors = [];
page.on('pageerror', err => errors.push(err.message));
const assert = (value, message) => { if (!value) throw new Error(message); };

async function fresh() {
  await page.goto('https://unfold.test/');
  await page.locator('.tool-nav-item').filter({ hasText: /^White Background/ }).first().click();
}
async function run() { await page.getByRole('checkbox').check(); await page.locator('.workspace-action').click(); }
async function result() { await page.locator('.output-row').first().waitFor({ timeout: 45000 }); }

// ---- generate a synthetic image in-page, save it, return GT mask data ----
async function makeSynthetic(kind) {
  const dataUrl = await page.evaluate(kind => {
    const canvas = document.createElement('canvas');
    canvas.width = 640; canvas.height = 480;
    const ctx = canvas.getContext('2d');
    const gt = document.createElement('canvas');
    gt.width = 640; gt.height = 480;
    const g = gt.getContext('2d');
    if (kind === 'white-on-white') {
      ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, 640, 480);
      // very light gradient to make the background non-trivial
      const grad = ctx.createLinearGradient(0, 0, 640, 480);
      grad.addColorStop(0, 'rgba(255,255,255,0)'); grad.addColorStop(1, 'rgba(250,250,252,1)');
      ctx.fillStyle = grad; ctx.fillRect(0, 0, 640, 480);
      const subject = c => {
        c.fillStyle = '#f1f1f3';                       // near-white shirt
        c.beginPath(); c.roundRect(200, 170, 240, 260, 40); c.fill();
        c.fillStyle = '#f6d9b8';                       // skin head
        c.beginPath(); c.arc(320, 118, 58, 0, Math.PI * 2); c.fill();
        c.fillStyle = '#e9e9ee';                       // near-white arms
        c.fillRect(168, 185, 44, 200); c.fillRect(428, 185, 44, 200);
        c.fillStyle = '#3a3a44';                       // dark detail (glasses/logo)
        c.fillRect(288, 104, 64, 12);
        c.fillStyle = '#c9a27a'; c.fillRect(296, 250, 48, 16); // hands
      };
      subject(ctx); subject(g);
    } else { // dark-on-light
      ctx.fillStyle = '#efefef'; ctx.fillRect(0, 0, 640, 480);
      const subject = c => {
        c.fillStyle = '#232833';
        c.beginPath(); c.arc(320, 120, 56, 0, Math.PI * 2); c.fill();
        c.beginPath(); c.roundRect(210, 175, 220, 250, 30); c.fill();
        c.fillRect(172, 190, 44, 190); c.fillRect(424, 190, 44, 190);
      };
      subject(ctx); subject(g);
    }
    const gtData = g.getImageData(0, 0, 640, 480).data;
    const gtArray = new Uint8Array(640 * 480);
    for (let i = 0; i < gtArray.length; i++) gtArray[i] = gtData[i * 4 + 3] > 128 ? 1 : 0;
    window.__gt = { width: 640, height: 480, pixels: Array.from(gtArray) };
    return canvas.toDataURL('image/png');
  }, kind);
  const base64 = dataUrl.split(',')[1];
  const file = path.join(root, `bench-${kind}.png`);
  await fs.writeFile(file, Buffer.from(base64, 'base64'));
  return file;
}

// ---- analyse the AFTER image vs GT inside the page ----
async function measureAgainstGt() {
  return page.evaluate(() => {
    const img = document.querySelector('img[alt="Background removed result"]');
    if (!img) return null;
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth; canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0);
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    const gt = window.__gt;
    let gtCount = 0, lost = 0, bgCount = 0, bgWhite = 0;
    for (let i = 0; i < gt.pixels.length; i++) {
      const white = data[i * 4] >= 250 && data[i * 4 + 1] >= 250 && data[i * 4 + 2] >= 250;
      if (gt.pixels[i]) { gtCount++; if (white) lost++; }
      else { bgCount++; if (white) bgWhite++; }
    }
    return { recall: 1 - lost / gtCount, removal: bgWhite / bgCount, gtCount, lost, bgCount, bgWhite };
  });
}

// ---- portrait metrics (no GT — region-aware sanity checks) ----
// The subject spans the bottom of the frame and the background contains both
// very bright (window) and very dark (shelf) pixels, so naive "all dark
// pixels must stay" checks are wrong. Instead: the face must be byte-exact,
// the shirt/hair region must be fully retained, and background-only bands
// (top strip, upper-left) must turn white.
async function measurePortrait() {
  return page.evaluate(async () => {
    const after = document.querySelector('img[alt="Background removed result"]');
    const before = document.querySelector('img[alt="Original image"]');
    if (!after || !before) return null;
    const load = img => new Promise(resolve => {
      const c = document.createElement('canvas');
      c.width = img.naturalWidth; c.height = img.naturalHeight;
      const x = c.getContext('2d'); x.drawImage(img, 0, 0);
      resolve(x.getImageData(0, 0, c.width, c.height));
    });
    const a = await load(after), b = await load(before);
    const w = a.width, h = a.height;
    const white = (d, i) => d[i] >= 250 && d[i + 1] >= 250 && d[i + 2] >= 250;
    const origNonWhite = (d, i) => !(d[i] >= 245 && d[i + 1] >= 245 && d[i + 2] >= 245);
    const topLeft = white(a.data, (2 * w + 2) * 4);
    const topRight = white(a.data, (2 * w + w - 4) * 4);

    // Face box (eyes/nose/mouth/cheeks): byte-identical, zero white holes.
    let face = 0, faceSame = 0, faceHoles = 0;
    for (let y = Math.floor(h * 0.33); y < Math.floor(h * 0.52); y++) {
      for (let x = Math.floor(w * 0.37); x < Math.floor(w * 0.63); x++) {
        const i = (y * w + x) * 4; face++;
        if (a.data[i] === b.data[i] && a.data[i + 1] === b.data[i + 1] && a.data[i + 2] === b.data[i + 2]) faceSame++;
        if (white(a.data, i)) faceHoles++;
      }
    }

    // Lower-centre box (shirt + hair): every originally non-white pixel must survive.
    let lower = 0, lowerKept = 0;
    for (let y = Math.floor(h * 0.7); y < Math.floor(h * 0.95); y++) {
      for (let x = Math.floor(w * 0.25); x < Math.floor(w * 0.75); x++) {
        const i = (y * w + x) * 4;
        if (origNonWhite(b.data, i)) { lower++; if (!white(a.data, i)) lowerKept++; }
      }
    }

    // Background-only bands: top strip (shelf/plants) and upper-left (window/plant).
    let top = 0, topGone = 0;
    for (let y = 0; y < Math.floor(h * 0.08); y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        if (origNonWhite(b.data, i)) { top++; if (white(a.data, i)) topGone++; }
      }
    }
    let left = 0, leftGone = 0;
    for (let y = 0; y < Math.floor(h * 0.5); y++) {
      for (let x = 0; x < Math.floor(w * 0.05); x++) {
        const i = (y * w + x) * 4;
        if (origNonWhite(b.data, i)) { left++; if (white(a.data, i)) leftGone++; }
      }
    }
    return {
      cornersTop: [topLeft, topRight],
      faceExact: faceSame / face,
      faceHoles,
      lowerKept: lowerKept / Math.max(1, lower),
      topRemoval: topGone / Math.max(1, top),
      leftRemoval: leftGone / Math.max(1, left),
    };
  });
}

const rows = [];
function report(name, metrics) {
  rows.push({ name, ...metrics });
  console.log(`\n── ${name}`);
  for (const [key, value] of Object.entries(metrics)) {
    console.log(`   ${key.padEnd(14)} ${typeof value === 'number' ? (Number.isInteger(value) ? value : value.toFixed(4)) : JSON.stringify(value)}`);
  }
}

try {
  await fresh();
  // ---------- synthetic: light subject on white background ----------
  const whiteFile = await makeSynthetic('white-on-white');
  await page.locator('input[type=file]').setInputFiles({ name: 'bench-white-on-white.png', mimeType: 'image/png', buffer: await fs.readFile(whiteFile) });
  // Cutout-quality benchmarks disable the soft shadow: shadow pixels are
  // intentionally non-white by design and would skew the removal metric.
  await page.locator('.bs-shadow-toggle').click();
  await run(); await result();
  const whiteMetrics = await measureAgainstGt();
  assert(whiteMetrics, 'white-on-white result image missing');
  report('white shirt on white background (THE bug repro)', whiteMetrics);
  assert(whiteMetrics.recall >= 0.97, `subject recall ${(whiteMetrics.recall * 100).toFixed(2)}% < 97% — subject destroyed`);
  assert(whiteMetrics.removal >= 0.9, `background removal ${(whiteMetrics.removal * 100).toFixed(2)}% < 90%`);
  console.log('PASS white-on-white: subject preserved, background removed');

  // ---------- synthetic: dark subject on light background ----------
  await fresh();
  const darkFile = await makeSynthetic('dark-on-light');
  await page.locator('input[type=file]').setInputFiles({ name: 'bench-dark-on-light.png', mimeType: 'image/png', buffer: await fs.readFile(darkFile) });
  await page.locator('.bs-shadow-toggle').click();
  await run(); await result();
  const darkMetrics = await measureAgainstGt();
  assert(darkMetrics, 'dark-on-light result image missing');
  report('dark subject on light background', darkMetrics);
  assert(darkMetrics.recall >= 0.99, `subject recall ${(darkMetrics.recall * 100).toFixed(2)}% < 99%`);
  assert(darkMetrics.removal >= 0.95, `background removal ${(darkMetrics.removal * 100).toFixed(2)}% < 95%`);
  console.log('PASS dark-on-light: subject preserved, background removed');

  // ---------- portrait regression (sample-portrait.jpg) ----------
  await fresh();
  await page.getByRole('button', { name: 'Try a sample image', exact: true }).click();
  await page.locator('.bs-file-row').waitFor();
  await run(); await result();
  const portrait = await measurePortrait();
  assert(portrait, 'portrait result image missing');
  report('portrait (sample-portrait.jpg)', portrait);
  assert(portrait.cornersTop.every(Boolean), 'both top corners must be pure white (background)');
  assert(portrait.faceExact >= 0.99, `face changed: exact match only ${(portrait.faceExact * 100).toFixed(2)}%`);
  assert(portrait.faceHoles === 0, `face has ${portrait.faceHoles} white holes`);
  assert(portrait.lowerKept >= 0.98, `shirt/hair region lost: kept only ${(portrait.lowerKept * 100).toFixed(2)}%`);
  assert(portrait.topRemoval >= 0.85, `top background removed only ${(portrait.topRemoval * 100).toFixed(2)}%`);
  assert(portrait.leftRemoval >= 0.6, `left background removed only ${(portrait.leftRemoval * 100).toFixed(2)}%`);
  console.log('PASS portrait: face byte-exact with no holes, shirt/hair intact, background bands removed');

  assert(errors.length === 0, `page errors: ${errors.join(' | ')}`);
  console.log('\nALL BENCHMARK CHECKS PASSED');
} finally {
  await fs.rm(path.join(root, 'bench-white-on-white.png'), { force: true });
  await fs.rm(path.join(root, 'bench-dark-on-light.png'), { force: true });
  await browser.close();
}
