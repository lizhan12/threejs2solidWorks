import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });

// 1) 默认（无参数）：空画布
let page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
const errors=[]; page.on('pageerror', e=>errors.push(e.message));
let dialogs=[]; page.on('dialog', d => { dialogs.push(d.message()); d.accept(); });
await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' });
await page.waitForFunction(() => !!window.__cad);
await page.waitForTimeout(1500);
const fresh = await page.evaluate(() => ({ count: window.__cad.doc.all().length, status: window.__cad.getSnapshot().status }));
await page.screenshot({ path: 'tools/empty-default.png' });

// 2) 加两个物体后点“清空”，应立刻清空且不弹框
await page.evaluate(() => { const a=window.__cad; a.addSolid('box'); a.addSolid('cylinder'); });
await page.waitForTimeout(400);
const beforeClear = await page.evaluate(() => window.__cad.doc.all().length);
await page.locator('.topbar .plain-btn', { hasText: '清空' }).click();
await page.waitForTimeout(600);
const afterClear = await page.evaluate(() => ({ count: window.__cad.doc.all().length, status: window.__cad.getSnapshot().status }));

// 3) 刷新后仍为空
await page.reload({ waitUntil: 'networkidle' });
await page.waitForFunction(() => !!window.__cad);
await page.waitForTimeout(1500);
const afterReload = await page.evaluate(() => window.__cad.doc.all().length);
await page.screenshot({ path: 'tools/empty-after-reload.png' });

// 4) ?demo=1 仍是示例场景
const page2 = await browser.newPage({ viewport: { width: 1500, height: 950 } });
await page2.goto('http://127.0.0.1:5173/?demo=1', { waitUntil: 'networkidle' });
await page2.waitForFunction(() => !!window.__cad);
await page2.waitForTimeout(2500);
const demo = await page2.evaluate(() => ({ count: window.__cad.doc.all().length, models: window.__cad.doc.all().filter(o=>o.type==='model').length }));

console.log(JSON.stringify({ fresh, beforeClear, afterClear, afterReload, demo, dialogs, errors }, null, 2));
await browser.close();
