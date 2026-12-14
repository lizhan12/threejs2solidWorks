import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1500, height: 900 } });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type()==='error' && !m.text().includes('404')) errors.push(m.text()); });
await page.goto('http://127.0.0.1:5173/?demo=1', { waitUntil: 'networkidle' });
await page.waitForFunction(() => !!window.__cad);
await page.waitForTimeout(700);
const setup = await page.evaluate(() => {
  const app = window.__cad;
  app.loadDemoScene();
  app.setTool('measure');
  const cam = app.sceneManager.camera; cam.updateMatrixWorld();
  const rect = app.sceneManager.renderer.domElement.getBoundingClientRect();
  const box = app.doc.all()[0];
  const project = (x,y,z) => { const p = app.doc.worldPosition(box.id).clone().set(x,y,z).project(cam); return { x: rect.left+(p.x*.5+.5)*rect.width, y: rect.top+(-p.y*.5+.5)*rect.height }; };
  const v1 = project(50,50,15), v2 = project(-50,50,15), mid = project(0,50,15);
  const inward = (v) => {
    const dx=mid.x-v.x, dy=mid.y-v.y, len=Math.hypot(dx,dy)||1;
    return { x: v.x + dx/len*5, y: v.y + dy/len*5 };
  };
  return { p1: inward(v1), p2: inward(v2), tool: app.getSnapshot().tool };
});
await page.mouse.click(setup.p1.x, setup.p1.y);
await page.waitForTimeout(250);
const afterFirst = await page.evaluate(() => ({ points: window.__cad.getSnapshot().measurePoints, result: window.__cad.getSnapshot().measureResult, status: window.__cad.getSnapshot().status }));
await page.mouse.click(setup.p2.x, setup.p2.y);
await page.waitForTimeout(350);
const afterSecond = await page.evaluate(() => ({ points: window.__cad.getSnapshot().measurePoints, result: window.__cad.getSnapshot().measureResult, status: window.__cad.getSnapshot().status, overlay: window.__cad.measureOverlay.root.visible, label: document.querySelector('.measure-label')?.textContent }));
await page.screenshot({ path: 'tools/shot-measure.png' });
await page.keyboard.press('Escape');
await page.waitForTimeout(250);
const afterEsc = await page.evaluate(() => ({ points: window.__cad.getSnapshot().measurePoints, result: window.__cad.getSnapshot().measureResult, overlay: window.__cad.measureOverlay.root.visible }));
// 工具栏按钮
await page.locator('.tool-btn', { hasText: '测量' }).first().click();
await page.waitForTimeout(250);
const toolButton = await page.evaluate(() => window.__cad.getSnapshot().tool);
// 切回移动，测量清除
await page.evaluate(() => window.__cad.setTool('move')); // 无效工具名，应保持
console.log(JSON.stringify({ setup: { tool: setup.tool }, afterFirst, afterSecond, afterEsc, toolButton, errors }, null, 2));
await browser.close();
