import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
const errors = [];
const workers = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type()==='error' && !m.text().includes('404')) errors.push(m.text()); });
page.on('worker', w => workers.push(w.url()));
await page.goto('http://127.0.0.1:5173/?demo=1', { waitUntil: 'networkidle' });
await page.waitForFunction(() => !!window.__cad);
await page.waitForFunction(() => {
  const app = window.__cad;
  const m = app.doc.all().find(o=>o.type==='model');
  const n = m ? app.objectRenderer.nodeFor(m.id) : null;
  return !!m && !!n && n.children.length > 0;
}, null, { timeout: 30000 });
await page.waitForTimeout(600);

const countTriangles = () => page.evaluate(() => {
  const app = window.__cad;
  const m = app.doc.all().find(o=>o.type==='model');
  const node = app.objectRenderer.nodeFor(m.id);
  let tris = 0, geoms = new Set();
  node.traverse(o => { if (o.isMesh) { geoms.add(o.geometry.uuid); const g=o.geometry; tris += (g.index ? g.index.count : g.attributes.position.count)/3; } });
  return { triangles: tris, geometries: geoms.size, ratio: app.doc.get(m.id).model.simplifyRatio ?? 1 };
});

const before = await countTriangles();
await page.evaluate(() => {
  const app = window.__cad;
  const m = app.doc.all().find(o=>o.type==='model');
  app.select([m.id]);
  app.setModelSimplify(m.id, 0.25);
});
await page.waitForFunction(() => {
  const app = window.__cad;
  if (!app) return false;
  const m = app.doc.all().find(o=>o.type==='model');
  const n = m ? app.objectRenderer.nodeFor(m.id) : null;
  return !!n && n.children.length > 0 && !n.userData.modelLoading;
}, null, { timeout: 30000 });
await page.waitForTimeout(1200);
const after = await countTriangles();
await page.screenshot({ path: 'tools/shot-simplified.png' });

// 撤销恢复
await page.evaluate(() => window.__cad.undo());
await page.waitForTimeout(1200);
const undone = await countTriangles();

// 持久化
await page.evaluate(() => {
  const app = window.__cad;
  const m = app.doc.all().find(o=>o.type==='model');
  app.setModelSimplify(m.id, 0.25);
});
await page.waitForTimeout(1500);
await page.reload({ waitUntil: 'networkidle' });
await page.waitForFunction(() => !!window.__cad);
await page.waitForFunction(() => {
  const app = window.__cad;
  if (!app) return false;
  const m = app.doc.all().find(o=>o.type==='model');
  const n = m ? app.objectRenderer.nodeFor(m.id) : null;
  return !!m && !!n && n.children.length > 0 && !n.userData.modelLoading;
}, null, { timeout: 30000 });
await page.waitForTimeout(1500);
const persisted = await countTriangles();

console.log(JSON.stringify({ before, after, undone, persisted, workers, errors }, null, 2));
await browser.close();
