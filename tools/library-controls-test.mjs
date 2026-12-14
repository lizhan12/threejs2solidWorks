import { chromium } from 'playwright-core';
import path from 'node:path';
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
const errors=[]; page.on('pageerror', e=>errors.push(e.message));
page.on('console', m=>{ if(m.type()==='error' && !m.text().includes('404')) errors.push(m.text()); });
await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' });
await page.waitForFunction(() => !!window.__cad);
await page.waitForTimeout(1000);
const result = {};

// 1) 同一文件导入两次应复用同一个源
const input = page.locator('.model-import-row input[type=file]');
await input.setInputFiles(path.resolve('src/objects/reflow-oven.glb'));
await page.waitForFunction(() => {
  const a=window.__cad;
  const m=a.doc.all().find(o=>o.type==='model'&&o.model.sourceId.startsWith('file-'));
  const n=m?a.objectRenderer.nodeFor(m.id):null; return !!m&&!!n&&n.children.length>0;
}, null, {timeout:60000});
await page.waitForTimeout(600);
const firstImport = await page.evaluate(() => ({
  sources: window.__cad.getSnapshot().modelSources.map(s=>({id:s.id,name:s.name,unit:s.unitScale,runtime:s.runtime,count:s.instanceCount,size:s.sourceSize.map(v=>Math.round(v))})),
  models: window.__cad.doc.all().filter(o=>o.type==='model').length,
}));
await input.setInputFiles(path.resolve('src/objects/reflow-oven.glb'));
await page.waitForTimeout(2500);
const secondImport = await page.evaluate(() => ({
  sources: window.__cad.getSnapshot().modelSources.map(s=>({id:s.id,name:s.name,unit:s.unitScale,runtime:s.runtime,count:s.instanceCount})),
  models: window.__cad.doc.all().filter(o=>o.type==='model').length,
}));
result.dedupe = { firstImport, secondImport };

// 2) 修改单位：实例尺寸应随之换算
const srcId = firstImport.sources.find(s=>s.runtime).id;
const beforeUnit = await page.evaluate(() => {
  const a=window.__cad; const m=a.doc.all().find(o=>o.type==='model'&&o.model.sourceId.startsWith('file-'));
  const b=a.objectRenderer.getWorldBox(m.id); return { w:+(b.max.x-b.min.x).toFixed(1), unit:m.model.sourceSize[0] };
});
await page.evaluate((id) => window.__cad.setSourceUnitScale(id, 100), srcId);
await page.waitForFunction(() => {
  const a=window.__cad; const m=a.doc.all().find(o=>o.type==='model'&&o.model.sourceId.startsWith('file-'));
  const n=m?a.objectRenderer.nodeFor(m.id):null;
  return !!n && n.children.length>0 && m.model.sourceSize[0] < 5000;
}, null, {timeout:60000});
await page.waitForTimeout(600);
const afterUnit = await page.evaluate(() => {
  const a=window.__cad; const m=a.doc.all().find(o=>o.type==='model'&&o.model.sourceId.startsWith('file-'));
  const b=a.objectRenderer.getWorldBox(m.id);
  return { w:+(b.max.x-b.min.x).toFixed(1), unit:m.model.sourceSize[0], bottom:+b.min.y.toFixed(2), pos:m.transform.position.map(v=>+v.toFixed(1)), sources: a.getSnapshot().modelSources.map(s=>({id:s.id,unit:s.unitScale,size:s.sourceSize.map(v=>Math.round(v))})) };
});
result.unitChange = { beforeUnit, afterUnit };

// 3) 设置源精度：同步到所有实例
await page.evaluate((id) => window.__cad.setSourceSimplify(id, 0.25), srcId);
await page.waitForFunction(() => {
  const a=window.__cad;
  const models=a.doc.all().filter(o=>o.type==='model'&&o.model.sourceId.startsWith('file-'));
  return models.length>0 && models.every(m=>m.model.simplifyRatio===0.25);
}, null, {timeout:60000});
await page.waitForTimeout(2500);
const precision = await page.evaluate(() => {
  const a=window.__cad;
  const models=a.doc.all().filter(o=>o.type==='model'&&o.model.sourceId.startsWith('file-'));
  return { ratios: models.map(m=>m.model.simplifyRatio), sourceDefault: a.getSnapshot().modelSources.find(s=>s.runtime)?.defaultSimplify, counts: models.map(m=>{let t=0;a.objectRenderer.nodeFor(m.id).traverse(o=>{if(o.isMesh){const g=o.geometry;t+=(g.index?g.index.count:g.attributes.position.count)/3;}});return Math.round(t);}) };
});
result.precision = precision;
await page.screenshot({ path:'tools/shot-library-controls.png' });

// 4) 删除源（第二次点击确认），实例一并删除
const deleteBtn = page.locator('.model-source-delete').first();
await deleteBtn.click();
await page.waitForTimeout(150);
const confirmText = await deleteBtn.textContent();
await deleteBtn.click();
await page.waitForTimeout(800);
const afterDelete = await page.evaluate(() => ({
  sources: window.__cad.getSnapshot().modelSources.map(s=>s.id),
  models: window.__cad.doc.all().filter(o=>o.type==='model').length,
  status: window.__cad.getSnapshot().status,
}));
result.delete = { confirmText, afterDelete };
result.errors = errors;
console.log(JSON.stringify(result, null, 2));
await browser.close();
