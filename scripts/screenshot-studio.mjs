import { chromium } from '@playwright/test';
import fs from 'node:fs/promises';
import path from 'node:path';

const root = process.cwd();
const outDir = path.join(root, 'shots');
await fs.mkdir(outDir, { recursive: true });

const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
const context = await browser.newContext({ viewport: { width: 1440, height: 960 }, deviceScaleFactor: 2, acceptDownloads: true });
await context.route('https://unfold.test/**', async route => {
  const pathname = new URL(route.request().url()).pathname;
  await route.fulfill({ path: path.join(root, pathname === '/' ? 'dist/index.html' : 'public' + pathname), contentType: pathname === '/' ? 'text/html' : undefined });
});
const page = await context.newPage();
await page.goto('https://unfold.test/', { waitUntil: 'networkidle' });
await page.evaluate(() => document.fonts.ready);

// 1. Studio landing (premium dropzone)
await page.locator('.tool-nav-item').filter({ hasText: /^White Background/ }).first().click();
await page.waitForTimeout(400);
await page.screenshot({ path: path.join(outDir, 'studio-landing.png') });

// 2. Editor with sample processed — before/after + settings in view
await page.getByRole('button', { name: 'Try a sample image', exact: true }).click();
await page.locator('.bs-file-row').waitFor();
await page.getByRole('checkbox').check();
await page.locator('.workspace-action').click();
await page.locator('.output-row').first().waitFor({ timeout: 90000 });
await page.locator('.bs-topline').scrollIntoViewIfNeeded();
await page.waitForTimeout(400);
await page.screenshot({ path: path.join(outDir, 'studio-editor.png') });

// 3. Dark mode
await page.locator('.bs-theme-toggle').click();
await page.waitForTimeout(300);
await page.screenshot({ path: path.join(outDir, 'studio-dark.png') });
await page.locator('.bs-theme-toggle').click();

console.log('studio screenshots saved');
for (const f of ['studio-landing.png', 'studio-editor.png', 'studio-dark.png']) console.log(' -', f);
await browser.close();
