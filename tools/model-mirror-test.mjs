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
const results = {};

await page.evaluate(() => {
  const app = window.__cad;
  const m = app.doc.all().find(o=>o.type==='model');
  app.select([m.id]);
  app.setWorldPosition(m.id, 0, 100);
  app.mirrorSelection(0);
});
await page.waitForFunction(() => {
  const app = window.__cad;
  const models = app.doc.all().filter(o=>o.type==='model');
  return models.length >= 2 && models.every(m => {
    const n = app.objectRenderer.nodeFor(m.id);
    return n && n.children.length > 0;
  });
}, null, { timeout: 30000 });
await page.waitForTimeout(600);
results.source = await page.evaluate(() => {
  const app = window.__cad;
  const models = app.doc.all().filter(o=>o.type==='model');
  const copy = models.find(o=>o.id !== models[0].id);
  const b = app.objectRenderer.getWorldBox(copy.id);
  const materials = [];
  app.objectRenderer.nodeFor(copy.id).traverse(o=>{ if (o.isMesh) materials.push({side:o.material.side, shared:o.userData.sharedModel}); });
  return {
    models: models.map(x=>({name:x.name,pos:x.transform.position,mirror:x.model.mirror})),
    copyBBox: b ? [b.min.toArray(), b.max.toArray()] : null,
    copyScale: app.objectRenderer.nodeFor(copy.id).children[0]?.scale.toArray(),
    materials: materials.slice(0,3),
    undo: app.getSnapshot().undoLabel,
  };
});
await page.screenshot({ path: 'tools/shot-model-mirror.png' });

results.undo = await page.evaluate(() => {
  window.__cad.undo();
  return window.__cad.doc.all().filter(o=>o.type==='model').length;
});

// 再次镜像并刷新，验证持久化
await page.evaluate(() => {
  const app = window.__cad;
  const m = app.doc.all().find(o=>o.type==='model');
  app.select([m.id]);
  app.mirrorSelection(0);
});
await page.waitForTimeout(1000);
await page.reload({ waitUntil: 'networkidle' });
await page.waitForFunction(() => !!window.__cad);
await page.waitForFunction(() => {
  const app = window.__cad;
  const models = app.doc.all().filter(o=>o.type==='model');
  return models.length >= 2 && models.every(m => {
    const n = app.objectRenderer.nodeFor(m.id);
    return n && n.children.length > 0;
  });
}, null, { timeout: 30000 });
await page.waitForTimeout(600);
results.persistence = await page.evaluate(() => {
  const app = window.__cad;
  return app.doc.all().filter(o=>o.type==='model').map(m=>{
    const node = app.objectRenderer.nodeFor(m.id);
    let side = null;
    node.traverse(o=>{ if (o.isMesh && side === null) side = o.material.side; });
    return {
      name: m.name,
      pos: m.transform.position,
      mirror: m.model.mirror,
      instanceScale: node.children[0]?.scale.toArray(),
      materialSide: side,
    };
  });
});
results.errors = errors;
console.log(JSON.stringify(results, null, 2));
await browser.close();
