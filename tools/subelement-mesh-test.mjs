import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1500, height: 900 } });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type()==='error' && !m.text().includes('404')) errors.push(m.text()); });
await page.goto('http://127.0.0.1:5173/?demo=1', { waitUntil: 'networkidle' });
await page.waitForFunction(() => !!window.__cad);
await page.waitForTimeout(700);
const out = await page.evaluate(() => {
  const app = window.__cad;
  app.loadDocument({ version:1, unit:'mm', up:'Y', objects:{}, rootIds:[], counter:0 });
  const a = app.doc.createSolid('box', {width:100,height:50,depth:30}, [0,25,0]);
  const b = app.doc.createSolid('box', {width:100,height:50,depth:30}, [50,25,0]);
  app.refreshAll(); app.select([a.id,b.id]); app.booleanSelection('union');
  const mesh = app.doc.all()[0];
  app.select([mesh.id]);
  app.setElementMode('face');
  // 用射线在 +Z 面上取一点
  const node = app.objectRenderer.nodeFor(mesh.id);
  node.updateWorldMatrix(true, true);
  const cam = app.sceneManager.camera; cam.updateMatrixWorld();
  const rect = app.sceneManager.renderer.domElement.getBoundingClientRect();
  // 从相机向 +Z 面中心 (0,25,15) 投影
  const p = app.doc.worldPosition(mesh.id).clone().set(0,25,15).project(cam);
  return { meshId: mesh.id, point: { x: rect.left+(p.x*.5+.5)*rect.width, y: rect.top+(-p.y*.5+.5)*rect.height }, mode: app.getSnapshot().elementMode };
});
await page.mouse.click(out.point.x, out.point.y);
await page.waitForTimeout(400);
const result = await page.evaluate(() => ({ info: window.__cad.getSnapshot().elementInfo, status: window.__cad.getSnapshot().status, overlay: window.__cad.subElementOverlay.root.children.length }));
console.log(JSON.stringify({ out, result, errors }, null, 2));
await page.screenshot({ path: 'tools/shot-subelement-mesh.png' });
await browser.close();
