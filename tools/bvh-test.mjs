import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type()==='error' && !m.text().includes('404')) errors.push(m.text()); });
await page.goto('http://127.0.0.1:5173/?demo=1', { waitUntil: 'networkidle' });
await page.waitForFunction(() => !!window.__cad);
await page.waitForFunction(() => {
  const app = window.__cad;
  const m = app.doc.all().find(o=>o.type==='model');
  const n = m ? app.objectRenderer.nodeFor(m.id) : null;
  return !!m && !!n && n.children.length > 0;
}, null, { timeout: 30000 });
await page.waitForTimeout(600);
const info = await page.evaluate(() => {
  const app = window.__cad;
  const solids = app.objectRenderer.getSolidNodes();
  const box = solids.find(m => app.doc.get(m.userData.cadId)?.type === 'box' || m.userData.cadId);
  const model = app.doc.all().find(o=>o.type==='model');
  let modelMesh = null;
  app.objectRenderer.nodeFor(model.id).traverse(o=>{ if(!modelMesh && o.isMesh) modelMesh=o; });
  const boxObj = app.doc.all().find(o=>o.type==='box');
  const boxNode = app.objectRenderer.nodeFor(boxObj.id);
  // 拾取测试：点击长方体中心
  const cam = app.sceneManager.camera; cam.updateMatrixWorld();
  const rect = app.sceneManager.renderer.domElement.getBoundingClientRect();
  const p = app.doc.worldPosition(boxObj.id).project(cam);
  return {
    boxBoundsTree: !!(boxNode?.geometry?.boundsTree),
    modelBoundsTree: !!(modelMesh?.geometry?.boundsTree),
    modelMeshName: modelMesh?.name ?? null,
    boxGeomType: boxNode?.geometry?.type,
    pick: { x: rect.left+(p.x*.5+.5)*rect.width, y: rect.top+(-p.y*.5+.5)*rect.height, id: boxObj.id },
  };
});
await page.mouse.click(info.pick.x, info.pick.y);
await page.waitForTimeout(300);
const after = await page.evaluate(() => window.__cad.getSnapshot().selection);
console.log(JSON.stringify({ info, after, errors }, null, 2));
await browser.close();
