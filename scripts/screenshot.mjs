import { chromium } from '@playwright/test';
import fs from 'node:fs/promises';
import path from 'node:path';

const root = process.cwd();
const outDir = path.join(root, 'shots');
await fs.mkdir(outDir, { recursive: true });

const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
const context = await browser.newContext({
  viewport: { width: 1440, height: 960 },
  deviceScaleFactor: 2,
  acceptDownloads: true,
});
await context.route('https://unfold.test/**', async route => {
  const pathname = new URL(route.request().url()).pathname;
  await route.fulfill({
    path: path.join(root, pathname === '/' ? 'dist/index.html' : 'public' + pathname),
    contentType: pathname === '/' ? 'text/html' : undefined,
  });
});
const page = await context.newPage();
await page.goto('https://unfold.test/', { waitUntil: 'networkidle' });
await page.evaluate(() => document.fonts.ready);
await page.waitForTimeout(500);

await page.screenshot({ path: path.join(outDir, 'home-hero.png') });
await page.evaluate(() => window.scrollTo(0, Math.round(window.innerHeight * 1.1)));
await page.waitForTimeout(400);
await page.screenshot({ path: path.join(outDir, 'home-tools.png') });

const unlock = page.locator('.tool-nav-item').filter({ hasText: /^Unlock/ }).first();
if (await unlock.count()) {
  await unlock.click();
  await page.waitForTimeout(300);
  await page.locator('#workspace').screenshot({ path: path.join(outDir, 'unlock-workspace.png') });
}

const photoTool = page.locator('.tool-nav-item').filter({ hasText: /^Passport Photo/ }).first();
if (await photoTool.count()) {
  await photoTool.click();
  await page.locator('#workspace').screenshot({ path: path.join(outDir, 'passport-photo-start.png') });
  await page.locator('.photo-sample-button').click();
  await page.locator('.photo-editor-grid').waitFor();
  await page.getByRole('checkbox', { name: 'I own this photo or have permission to edit it.' }).check();
  await page.locator('.photo-workspace .workspace-action').click();
  await page.locator('.photo-control-heading h3').waitFor({ timeout: 90000 });
  await page.waitForFunction(() => { const canvas = document.querySelector('.passport-canvas-frame canvas'); return canvas instanceof HTMLCanvasElement && canvas.width === 413 && canvas.height === 531; }, null, { timeout: 15000 });
  await page.locator('#workspace').screenshot({ path: path.join(outDir, 'passport-photo-editor.png') });
}

const whiteBgTool = page.locator('.tool-nav-item').filter({ hasText: /^White Background/ }).first();
if (await whiteBgTool.count()) {
  await whiteBgTool.click();
  await page.waitForTimeout(300);
  await page.getByRole('button', { name: 'Try a sample image', exact: true }).click();
  await page.locator('.file-row').waitFor();
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(outDir, 'whitebg-tool.png') });
  await page.getByRole('checkbox').check();
  await page.locator('.workspace-action').click();
  await page.locator('.output-row').first().waitFor({ timeout: 30000 });
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(outDir, 'whitebg-result.png') });
}

await browser.close();
console.log('Screenshots saved to', outDir);
for (const file of await fs.readdir(outDir)) console.log(' -', file);
