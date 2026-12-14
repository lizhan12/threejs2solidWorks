import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type()==='error' && !m.text().includes('404')) errors.push(m.text()); });
await page.goto('http://127.0.0.1:5173/?demo=1', { waitUntil: 'networkidle' });
await page.waitForFunction(() => !!window.__cad);
await page.waitForTimeout(700);
const results = {};

const screenOf = async (x,y,z) => page.evaluate(({x,y,z}) => {
  const app = window.__cad;
  const cam = app.sceneManager.camera; cam.updateMatrixWorld();
  const rect = app.sceneManager.renderer.domElement.getBoundingClientRect();
  const p = app.doc.worldPosition(app.doc.all()[0].id).clone().set(x,y,z).project(cam);
  return { x: rect.left+(p.x*.5+.5)*rect.width, y: rect.top+(-p.y*.5+.5)*rect.height };
}, {x,y,z});

await page.evaluate(() => { const app=window.__cad; app.loadDemoScene(); app.setSketchHeight(60); app.setSketchShape('rect'); });
await page.waitForTimeout(300);
const p1 = await screenOf(0,0,0), p2 = await screenOf(200,0,100);
await page.mouse.click(p1.x, p1.y);
await page.waitForTimeout(200);
await page.mouse.move(p2.x, p2.y);
await page.waitForTimeout(200);
results.preview = await page.evaluate(() => ({ points: window.__cad.getSnapshot().sketchPointCount, preview: window.__cad.sketchOverlay.root.visible, label: document.querySelector('.sketch-label')?.textContent }));
await page.mouse.click(p2.x, p2.y);
await page.waitForTimeout(500);
results.rect = await page.evaluate(() => {
  const app = window.__cad;
  const sel = app.getSnapshot().selection[0];
  const o = app.doc.get(sel);
  const b = app.objectRenderer.getWorldBox(sel);
  return { selected: !!o, name: o?.name, type: o?.type, params: o?.geometry?.parameters, pos: o?.transform.position, bbox:[b.min.toArray(),b.max.toArray()], undo: app.getSnapshot().undoLabel, status: app.getSnapshot().status };
});
await page.screenshot({ path: 'tools/shot-sketch-rect.png' });
await page.keyboard.press('Control+z');
await page.waitForTimeout(300);

// 圆形
await page.evaluate(() => { const app=window.__cad; app.setSketchHeight(40); app.setSketchShape('circle'); });
await page.waitForTimeout(300);
const c1 = await screenOf(-100,0,0), c2 = await screenOf(-50,0,0);
await page.mouse.click(c1.x, c1.y);
await page.waitForTimeout(200);
await page.mouse.move(c2.x, c2.y);
await page.waitForTimeout(200);
await page.mouse.click(c2.x, c2.y);
await page.waitForTimeout(500);
results.circle = await page.evaluate(() => {
  const app = window.__cad;
  const sel = app.getSnapshot().selection[0];
  const o = app.doc.get(sel);
  const b = app.objectRenderer.getWorldBox(sel);
  return { name: o?.name, type: o?.type, params: o?.geometry?.parameters, pos: o?.transform.position, bbox:[b.min.toArray(),b.max.toArray()], undo: app.getSnapshot().undoLabel };
});
await page.screenshot({ path: 'tools/shot-sketch-circle.png' });
await page.keyboard.press('Control+z');
await page.waitForTimeout(200);

// UI: 工具栏矩形按钮 + 点击
await page.locator('.chip-btn', { hasText: '矩形' }).first().click();
await page.waitForTimeout(200);
const u1 = await screenOf(-200,0,200), u2 = await screenOf(-100,0,300);
await page.mouse.click(u1.x, u1.y);
await page.waitForTimeout(200);
await page.mouse.click(u2.x, u2.y);
await page.waitForTimeout(400);
results.ui = await page.evaluate(() => {
  const app=window.__cad; const sel=app.getSnapshot().selection[0]; const o=app.doc.get(sel);
  return { tool: app.getSnapshot().tool, type:o?.type, params:o?.geometry?.parameters, pos:o?.transform.position, undo:app.getSnapshot().undoLabel };
});
// Esc 取消
await page.evaluate(() => window.__cad.setSketchShape('rect'));
const e1 = await screenOf(0,0,300);
await page.mouse.click(e1.x, e1.y);
await page.waitForTimeout(200);
await page.keyboard.press('Escape');
await page.waitForTimeout(200);
results.escape = await page.evaluate(() => ({ points: window.__cad.getSnapshot().sketchPointCount, tool: window.__cad.getSnapshot().tool }));
results.errors = errors;
console.log(JSON.stringify(results, null, 2));
await browser.close();
