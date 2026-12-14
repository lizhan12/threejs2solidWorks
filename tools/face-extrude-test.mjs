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

async function clickLocalFace(name, local) {
  const pt = await page.evaluate(({name, local}) => {
    const app = window.__cad;
    const obj = app.doc.all().find(o=>o.name===name);
    app.select([obj.id]); app.setElementMode('face');
    const node = app.objectRenderer.nodeFor(obj.id); node.updateWorldMatrix(true,true);
    const cam = app.sceneManager.camera; cam.updateMatrixWorld();
    const rect = app.sceneManager.renderer.domElement.getBoundingClientRect();
    const world = app.doc.worldPosition(obj.id).clone().set(...local).applyMatrix4(node.matrixWorld);
    const p = world.project(cam);
    return { x: rect.left+(p.x*.5+.5)*rect.width, y: rect.top+(-p.y*.5+.5)*rect.height, id: obj.id };
  }, { name, local });
  await page.waitForTimeout(400);
  await page.mouse.click(pt.x, pt.y);
  await page.waitForTimeout(300);
  return { ...pt, info: await page.evaluate(() => window.__cad.getSnapshot().elementInfo) };
}

await page.evaluate(() => window.__cad.loadDemoScene());
await page.waitForTimeout(300);
let f = await clickLocalFace('Box001', [50,0,0]);
results.face = f.info;
await page.evaluate((id) => window.__cad.extrudeSelectedFace(20, 'extrude'), f.id);
await page.waitForTimeout(350);
results.boxExtrude = await page.evaluate((id) => {
  const app = window.__cad; const o = app.doc.get(id); const b = app.objectRenderer.getWorldBox(id);
  return { width: o.geometry.parameters.width, pos: o.transform.position, minX: b.min.x, maxX: b.max.x, undo: app.getSnapshot().undoLabel };
}, f.id);

// 在当前状态选 +X 面（中心 x=10, 宽 120 -> 面世界 x=70），切除 30
f = await clickLocalFace('Box001', [60,0,0]);
results.cutFace = f.info;
await page.evaluate((id) => window.__cad.extrudeSelectedFace(30, 'cut'), f.id);
await page.waitForTimeout(350);
results.boxCut = await page.evaluate(() => {
  const app = window.__cad; const o = app.doc.all().find(x=>x.name==='Box001'); const b = app.objectRenderer.getWorldBox(o.id);
  return { width: o.geometry.parameters.width, pos: o.transform.position, minX: b.min.x, maxX: b.max.x, undo: app.getSnapshot().undoLabel };
});
await page.keyboard.press('Control+z');
await page.waitForTimeout(250);
results.cutUndo = await page.evaluate(() => { const o = window.__cad.doc.all().find(x=>x.name==='Box001'); return { width: o.geometry.parameters.width, pos: o.transform.position }; });

// 圆柱端面
f = await clickLocalFace('Cylinder001', [0,40,0]);
results.cylFace = f.info;
await page.evaluate((id) => window.__cad.extrudeSelectedFace(20, 'extrude'), f.id);
await page.waitForTimeout(350);
results.cylExtrude = await page.evaluate((id) => {
  const app = window.__cad; const o = app.doc.get(id); const b = app.objectRenderer.getWorldBox(id);
  return { height: o.geometry.parameters.height, pos: o.transform.position, minY: b.min.y, maxY: b.max.y };
}, f.id);

// UI
f = await clickLocalFace('Box001', [50,0,0]);
await page.waitForTimeout(200);
const uiInput = page.locator('.face-extrude input');
const uiVisible = await uiInput.count();
if (uiVisible) {
  await uiInput.fill('15');
  await page.locator('.face-extrude .small-btn.primary').click();
  await page.waitForTimeout(350);
}
results.ui = { visible: uiVisible, ...(await page.evaluate(() => {
  const o = window.__cad.doc.all().find(x=>x.name==='Box001');
  return { width: o.geometry.parameters.width, status: window.__cad.getSnapshot().status };
})) };
results.errors = errors;
console.log(JSON.stringify(results, null, 2));
await page.screenshot({ path: 'tools/shot-face-extrude.png' });
await browser.close();
