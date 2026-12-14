import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type()==='error' && !m.text().includes('404')) errors.push(m.text()); });
await page.goto('http://127.0.0.1:5173/?demo=1', { waitUntil: 'networkidle' });
await page.waitForFunction(() => !!window.__cad);
await page.waitForTimeout(700);
const before = await page.evaluate(() => {
  const app = window.__cad;
  app.loadDemoScene();
  const box = app.doc.all().find(o=>o.type==='box');
  app.select([box.id]);
  return { extent: app.sceneManager.gridExtent, center: app.sceneManager.gridCenter.toArray(), id: box.id };
});
const far = await page.evaluate((id) => {
  const app = window.__cad;
  app.setWorldPosition(id, 0, 5000);
  app.setWorldPosition(id, 2, 3000);
  app.focusSelection();
  return { extent: app.sceneManager.gridExtent, center: app.sceneManager.gridCenter.toArray(), gridPos: app.sceneManager.grid.position.toArray(), majorPos: app.sceneManager.gridMajor.position.toArray() };
}, before.id);
await page.waitForTimeout(500);
await page.screenshot({ path: 'tools/shot-grid-far.png' });
const zoomed = await page.evaluate(() => {
  const app = window.__cad;
  const cam = app.sceneManager.camera;
  const target = app.sceneManager.controls.target.clone();
  cam.position.copy(target).add(new (target.constructor)(12000, 9000, 12000));
  app.sceneManager.controls.update();
  return { extent: app.sceneManager.gridExtent };
});
console.log(JSON.stringify({ before, far, zoomed, errors }, null, 2));
await browser.close();
