import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1500, height: 900 } });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type()==='error' && !m.text().includes('404')) errors.push(m.text()); });
await page.goto('http://127.0.0.1:5173/?demo=1', { waitUntil: 'networkidle' });
await page.waitForFunction(() => !!window.__cad);
await page.waitForTimeout(700);
const results = {};

const center = await page.evaluate(() => {
  const app = window.__cad;
  app.loadDemoScene();
  app.select([]);
  const box = app.doc.all().find(o=>o.name==='Box001');
  const cam = app.sceneManager.camera; cam.updateMatrixWorld();
  const rect = app.sceneManager.renderer.domElement.getBoundingClientRect();
  const p = app.doc.worldPosition(box.id).clone().project(cam);
  return { x: rect.left+(p.x*.5+.5)*rect.width, y: rect.top+(-p.y*.5+.5)*rect.height, id: box.id };
});
await page.mouse.click(center.x, center.y, { button: 'right' });
await page.waitForTimeout(300);
results.menuOpened = await page.evaluate(() => ({
  menu: !!document.querySelector('.context-menu'),
  title: document.querySelector('.context-title')?.textContent,
  selection: window.__cad.getSnapshot().selection,
}));
await page.screenshot({ path: 'tools/shot-context-menu.png' });
// 点击“复制”
const copyBtn = page.locator('.context-menu button', { hasText: '复制' }).first();
await copyBtn.click();
await page.waitForTimeout(300);
results.afterCopy = await page.evaluate(() => ({ menu: !!document.querySelector('.context-menu'), count: window.__cad.doc.all().length, undo: window.__cad.getSnapshot().undoLabel }));
await page.keyboard.press('Control+z');
await page.waitForTimeout(200);

// 右键拖拽平移不应打开菜单
await page.mouse.move(700, 700);
await page.mouse.down({ button: 'right' });
await page.mouse.move(760, 720, { steps: 6 });
await page.mouse.up({ button: 'right' });
await page.waitForTimeout(250);
results.rightDrag = await page.evaluate(() => ({ menu: !!document.querySelector('.context-menu') }));

// 右键空白：场景菜单
await page.mouse.click(1100, 700, { button: 'right' });
await page.waitForTimeout(250);
results.emptyMenu = await page.evaluate(() => ({ menu: !!document.querySelector('.context-menu'), title: document.querySelector('.context-title')?.textContent }));
await page.keyboard.press('Escape');
await page.waitForTimeout(200);
results.escape = await page.evaluate(() => ({ menu: !!document.querySelector('.context-menu') }));

results.errors = errors;
console.log(JSON.stringify(results, null, 2));
await browser.close();
