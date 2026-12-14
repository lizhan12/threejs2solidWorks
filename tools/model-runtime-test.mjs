import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1500, height: 950 }, acceptDownloads: true });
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

// 导入本地 GLB（使用 src/objects/nxtr.glb，单位比例 100）
const scaleSelect = page.locator('.model-import-row select');
await scaleSelect.selectOption('100');
const fileInput = page.locator('.model-import-row input[type=file]');
await fileInput.setInputFiles(path.resolve('src/objects/nxtr.glb'));
await page.waitForFunction(() => {
  const app = window.__cad;
  const m = app.doc.all().find(o=>o.type==='model' && o.model?.sourceId?.startsWith('file-'));
  const n = m ? app.objectRenderer.nodeFor(m.id) : null;
  return !!m && !!n && n.children.length > 0;
}, null, { timeout: 30000 });
await page.waitForTimeout(600);
results.imported = await page.evaluate(() => {
  const app = window.__cad;
  const models = app.doc.all().filter(o=>o.type==='model');
  const runtime = models.find(o=>o.model.sourceId.startsWith('file-'));
  const b = app.objectRenderer.getWorldBox(runtime.id);
  let meshes = 0; app.objectRenderer.nodeFor(runtime.id).traverse(o=>{ if(o.isMesh) meshes++; });
  return {
    modelCount: models.length,
    models: models.map(m=>({name:m.name,source:m.model.sourceId,size:m.model.sourceSize,pos:m.transform.position})),
    runtimeMeshes: meshes,
    runtimeBBox: [b.min.toArray(), b.max.toArray()],
    sourceRows: [...document.querySelectorAll('.model-source-row')].map(e=>e.textContent),
    status: app.getSnapshot().status,
  };
});
await page.screenshot({ path: 'tools/shot-model-imported.png' });

// 修改导入模型尺寸
results.resize = await page.evaluate(() => {
  const app = window.__cad;
  const runtime = app.doc.all().find(o=>o.type==='model' && o.model.sourceId.startsWith('file-'));
  app.select([runtime.id]);
  app.setModelSize(runtime.id, 1, 300);
  const b = app.objectRenderer.getWorldBox(runtime.id);
  return { scale: app.doc.get(runtime.id).transform.scale, h: b.max.y-b.min.y };
});

// 导出 STL
const [download] = await Promise.all([
  page.waitForEvent('download', { timeout: 30000 }),
  page.locator('.plain-btn', { hasText: 'STL' }).click(),
]);
const downloadPath = await download.path();
const size = downloadPath ? fs.statSync(downloadPath).size : 0;
results.stl = { filename: download.suggestedFilename(), size };

// 刷新：运行时模型源应通过 IndexedDB 恢复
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
  const models = app.doc.all().filter(o=>o.type==='model');
  return {
    models: models.map(m=>{
      const b = app.objectRenderer.getWorldBox(m.id);
      let meshes=0; app.objectRenderer.nodeFor(m.id).traverse(o=>{ if(o.isMesh) meshes++; });
      return { name:m.name, source:m.model.sourceId, meshes, scale:m.transform.scale, size:[b.max.x-b.min.x,b.max.y-b.min.y,b.max.z-b.min.z] };
    }),
    sourceRows: [...document.querySelectorAll('.model-source-row')].length,
    status: app.getSnapshot().status,
  };
});
// 导入刚导出的 STL（单位按毫米 = 1）
const stlPath = path.resolve('tools/tmp-export.stl');
fs.copyFileSync(downloadPath, stlPath);
await page.locator('.model-import-row select').selectOption('1');
await page.locator('.model-import-row input[type=file]').setInputFiles(stlPath);
await page.waitForFunction(() => {
  const app = window.__cad;
  const models = app.doc.all().filter(o=>o.type==='model');
  return models.length >= 3 && models.every(m => {
    const n = app.objectRenderer.nodeFor(m.id);
    return n && n.children.length > 0;
  });
}, null, { timeout: 30000 });
results.stlImport = await page.evaluate(() => {
  const app = window.__cad;
  const models = app.doc.all().filter(o=>o.type==='model');
  const last = models[models.length - 1];
  const b = app.objectRenderer.getWorldBox(last.id);
  let meshes = 0; app.objectRenderer.nodeFor(last.id).traverse(o=>{ if(o.isMesh) meshes++; });
  return { modelCount: models.length, name: last.name, source: last.model.sourceId, size: [b.max.x-b.min.x,b.max.y-b.min.y,b.max.z-b.min.z], meshes };
});
// STL 源也应通过 IndexedDB 恢复
await page.waitForTimeout(1000);
await page.reload({ waitUntil: 'networkidle' });
await page.waitForFunction(() => !!window.__cad);
await page.waitForFunction(() => {
  const app = window.__cad;
  const models = app.doc.all().filter(o=>o.type==='model');
  return models.length >= 3 && models.every(m => {
    const n = app.objectRenderer.nodeFor(m.id);
    return n && n.children.length > 0;
  });
}, null, { timeout: 30000 });
await page.waitForTimeout(600);
results.stlPersistence = await page.evaluate(() => {
  const app = window.__cad;
  const models = app.doc.all().filter(o=>o.type==='model');
  return models.map(m => {
    let meshes = 0; app.objectRenderer.nodeFor(m.id).traverse(o=>{ if(o.isMesh) meshes++; });
    return { name: m.name, source: m.model.sourceId, meshes };
  });
});
fs.rmSync(stlPath, { force: true });

results.errors = errors;
console.log(JSON.stringify(results, null, 2));
await page.screenshot({ path: 'tools/shot-model-runtime.png' });
await browser.close();
