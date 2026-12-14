import { chromium } from 'playwright-core';
import path from 'node:path';
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type()==='error' && !m.text().includes('404')) errors.push(m.text()); });
page.on('response', r => { if (r.url().includes('.wasm')) console.log('WASM', r.status(), r.url()); });
await page.goto('http://127.0.0.1:5173/?demo=1', { waitUntil: 'networkidle' });
await page.waitForFunction(() => !!window.__cad);
await page.waitForTimeout(700);
const results = {};

const fileInput = page.locator('.model-import-row input[type=file]');
await fileInput.setInputFiles(path.resolve('node_modules/occt-import-js/test/testfiles/cube-10x10mm/Cube 10x10.stp'));
await page.waitForFunction(() => {
  const app = window.__cad;
  return app.doc.all().some(o => o.type === 'model' && o.model?.sourceId?.startsWith('file-'));
}, null, { timeout: 60000 });
await page.waitForFunction(() => {
  const app = window.__cad;
  const m = app.doc.all().find(o => o.type === 'model' && o.model?.sourceId?.startsWith('file-'));
  const n = m ? app.objectRenderer.nodeFor(m.id) : null;
  return !!m && !!n && n.children.length > 0;
}, null, { timeout: 60000 });
await page.waitForTimeout(500);
results.step = await page.evaluate(() => {
  const app = window.__cad;
  const m = app.doc.all().find(o => o.type === 'model' && o.model?.sourceId?.startsWith('file-'));
  const b = app.objectRenderer.getWorldBox(m.id);
  let meshes = 0; app.objectRenderer.nodeFor(m.id).traverse(o => { if (o.isMesh) meshes++; });
  return { name:m.name, source:m.model.sourceId, size:m.model.sourceSize, bbox:[b.min.toArray(),b.max.toArray()], meshes, pos:m.transform.position, rows:[...document.querySelectorAll('.model-source-row')].map(e=>e.textContent), status:app.getSnapshot().status };
});
results.resize = await page.evaluate(() => {
  const app = window.__cad;
  const m = app.doc.all().find(o => o.type === 'model' && o.model?.sourceId?.startsWith('file-'));
  app.select([m.id]); app.setModelSize(m.id, 0, 50);
  const b = app.objectRenderer.getWorldBox(m.id);
  return { scale: app.doc.get(m.id).transform.scale, w: b.max.x-b.min.x };
});
await page.screenshot({ path: 'tools/shot-step.png' });
// 刷新后 STEP 源应通过 IndexedDB 恢复并重新解析
await page.waitForTimeout(1000);
await page.reload({ waitUntil: 'networkidle' });
await page.waitForFunction(() => !!window.__cad);
await page.waitForFunction(() => {
  const app = window.__cad;
  const m = app.doc.all().find(o => o.type === 'model' && o.model?.sourceId?.startsWith('file-'));
  const n = m ? app.objectRenderer.nodeFor(m.id) : null;
  return !!m && !!n && n.children.length > 0;
}, null, { timeout: 60000 });
await page.waitForTimeout(500);
results.persistence = await page.evaluate(() => {
  const app = window.__cad;
  const m = app.doc.all().find(o => o.type === 'model' && o.model?.sourceId?.startsWith('file-'));
  const b = app.objectRenderer.getWorldBox(m.id);
  return { scale:m.transform.scale, w:b.max.x-b.min.x, meshes:(()=>{let n=0;app.objectRenderer.nodeFor(m.id).traverse(o=>{if(o.isMesh)n++;});return n;})(), sourceRows:[...document.querySelectorAll('.model-source-row')].length };
});
// IGES 导入
await page.locator('.model-import-row select').selectOption('1');
await page.locator('.model-import-row input[type=file]').setInputFiles(path.resolve('node_modules/occt-import-js/test/testfiles/cube-10x10mm/Cube 10x10.igs'));
await page.waitForFunction(() => {
  const app = window.__cad;
  const models = app.doc.all().filter(o => o.type === 'model' && o.model?.sourceId?.startsWith('file-'));
  return models.length >= 2 && models.every(m => {
    const n = app.objectRenderer.nodeFor(m.id);
    return n && n.children.length > 0;
  });
}, null, { timeout: 60000 });
await page.waitForTimeout(500);
results.iges = await page.evaluate(() => {
  const app = window.__cad;
  const models = app.doc.all().filter(o => o.type === 'model' && o.model?.sourceId?.startsWith('file-'));
  const m = models[models.length - 1];
  const b = app.objectRenderer.getWorldBox(m.id);
  return { name:m.name, size:m.model.sourceSize, bbox:[b.min.toArray(),b.max.toArray()], meshes:(()=>{let n=0;app.objectRenderer.nodeFor(m.id).traverse(o=>{if(o.isMesh)n++;});return n;})() };
});

results.errors = errors;
console.log(JSON.stringify(results, null, 2));
await browser.close();
