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

const setup = await page.evaluate(() => {
  const app = window.__cad;
  app.loadDemoScene();
  const box = app.doc.all().find(o=>o.name==='Box001');
  app.select([box.id]);
  app.setElementMode('face');
  const cam = app.sceneManager.camera; cam.updateMatrixWorld();
  const rect = app.sceneManager.renderer.domElement.getBoundingClientRect();
  const P = (x,y,z) => { const p = app.doc.worldPosition(box.id).clone().set(x,y,z).project(cam); return { x: rect.left+(p.x*.5+.5)*rect.width, y: rect.top+(-p.y*.5+.5)*rect.height }; };
  return { boxId: box.id, faceZ: P(0,25,15), faceX: P(50,25,0), edgeMid: P(0,50,15), vertex: P(50,50,15), sphere: (() => { const s = app.doc.all().find(o=>o.name==='Sphere001'); app.select([s.id]); const p = app.doc.worldPosition(s.id).clone().project(cam); return { id:s.id, x: rect.left+(p.x*.5+.5)*rect.width, y: rect.top+(-p.y*.5+.5)*rect.height }; })() };
});
await page.waitForTimeout(300);
// face
await page.evaluate((id) => { const app = window.__cad; app.select([id]); app.setElementMode('face'); }, setup.boxId);
await page.mouse.click(setup.faceZ.x, setup.faceZ.y);
await page.waitForTimeout(300);
results.face = await page.evaluate(() => ({ info: window.__cad.getSnapshot().elementInfo, mode: window.__cad.getSnapshot().elementMode, overlay: window.__cad.subElementOverlay.root.children.length, status: window.__cad.getSnapshot().status }));
await page.screenshot({ path: 'tools/shot-subelement-face.png' });

// edge
await page.evaluate(() => window.__cad.setElementMode('edge'));
await page.mouse.click(setup.edgeMid.x, setup.edgeMid.y);
await page.waitForTimeout(300);
results.edge = await page.evaluate(() => ({ info: window.__cad.getSnapshot().elementInfo, overlay: window.__cad.subElementOverlay.root.children.length }));
await page.screenshot({ path: 'tools/shot-subelement-edge.png' });

// vertex
await page.evaluate(() => window.__cad.setElementMode('vertex'));
await page.mouse.click(setup.vertex.x, setup.vertex.y);
await page.waitForTimeout(300);
results.vertex = await page.evaluate(() => ({ info: window.__cad.getSnapshot().elementInfo, overlay: window.__cad.subElementOverlay.root.children.length }));
await page.screenshot({ path: 'tools/shot-subelement-vertex.png' });

// 球体面模式提示
await page.evaluate((sid) => { const app = window.__cad; app.select([sid]); app.setElementMode('face'); }, setup.sphere.id);
await page.mouse.click(setup.sphere.x, setup.sphere.y);
await page.waitForTimeout(300);
results.sphereFace = await page.evaluate(() => ({ info: window.__cad.getSnapshot().elementInfo, status: window.__cad.getSnapshot().status }));

// 切换到移动工具退出子元素模式
results.exit = await page.evaluate(() => { const app = window.__cad; app.setTool('translate'); return { mode: app.getSnapshot().elementMode, overlay: app.subElementOverlay.root.children.length }; });

// 切换对象后清除
results.clearOnSelect = await page.evaluate((bid) => {
  const app = window.__cad;
  app.select([bid]); app.setElementMode('vertex');
  const other = app.doc.all().find(o=>o.type==='cylinder');
  app.select([other.id]);
  return { info: app.getSnapshot().elementInfo, mode: app.getSnapshot().elementMode };
}, setup.boxId);

results.errors = errors;
console.log(JSON.stringify(results, null, 2));
await browser.close();
