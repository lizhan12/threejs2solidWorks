import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1500, height: 900 } });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type()==='error' && !m.text().includes('404')) errors.push(m.text()); });
await page.goto('http://127.0.0.1:5173/?demo=1', { waitUntil: 'networkidle' });
await page.waitForFunction(() => !!window.__cad);
await page.waitForTimeout(600);
const res = await page.evaluate(() => {
  const app = window.__cad;
  app.loadDemoScene();
  const box = app.doc.all().find(o=>o.name==='Box001');
  app.select([box.id]);
  app.setGeometryParam(box.id, 'fillet', 8);
  const node = app.objectRenderer.nodeFor(box.id);
  const afterFillet = {
    params: { ...app.doc.get(box.id).geometry.parameters },
    type: node.geometry.type,
    verts: node.geometry.attributes.position.count,
    box: (() => { const b = app.objectRenderer.getWorldBox(box.id); return [b.min.toArray(), b.max.toArray()]; })(),
  };
  app.setGeometryParam(box.id, 'chamfer', 6);
  const afterChamfer = {
    params: { ...app.doc.get(box.id).geometry.parameters },
    type: node.geometry.type,
    verts: node.geometry.attributes.position.count,
  };
  app.setGeometryParam(box.id, 'width', 10);
  const afterShrink = { ...app.doc.get(box.id).geometry.parameters };
  app.undo(); app.undo(); app.undo();
  const afterUndo = { ...app.doc.get(box.id).geometry.parameters };
  return { afterFillet, afterChamfer, afterShrink, afterUndo, undo: app.getSnapshot().undoLabel };
});
// 截图：恢复后设置一个可见圆角
await page.evaluate(() => {
  const app = window.__cad;
  app.loadDemoScene();
  const box = app.doc.all().find(o=>o.name==='Box001');
  app.select([box.id]);
  app.setGeometryParam(box.id, 'fillet', 10);
  app.setView('iso');
});
await page.waitForTimeout(500);
await page.screenshot({ path: 'tools/shot-fillet.png' });
console.log(JSON.stringify({ ...res, errors }, null, 2));
await browser.close();
