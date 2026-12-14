import { chromium } from 'playwright-core';
import path from 'node:path';
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
const errors=[]; page.on('pageerror', e=>errors.push(e.message));
page.on('console', m=>{ if(m.type()==='error' && !m.text().includes('404')) errors.push(m.text()); });
await page.goto('http://127.0.0.1:5173/?demo=1', { waitUntil: 'networkidle' });
await page.waitForSelector('.model-import-row input[type=file]', { state:'attached', timeout:30000 });
const t0=Date.now();
await page.locator('.model-import-row input[type=file]').setInputFiles(path.resolve('node_modules/occt-import-js/test/testfiles/cax-if/as1-oc-214.stp'));
await page.waitForFunction(() => {
  const a=window.__cad;
  const models=a.doc.all().filter(o=>o.type==='model'&&o.model.sourceId.startsWith('file-'));
  return models.length>0 && models.every(m=>{ const n=a.objectRenderer.nodeFor(m.id); return n && n.children.length>0; });
}, null, { timeout: 120000 });
const tImport=Date.now()-t0;
await page.waitForTimeout(500);
const base = await page.evaluate(() => {
  const a=window.__cad; const m=a.doc.all().find(o=>o.type==='model'&&o.model.sourceId.startsWith('file-'));
  const n=a.objectRenderer.nodeFor(m.id); let tris=0, meshes=0;
  n.traverse(o=>{ if(o.isMesh){meshes++; const g=o.geometry; tris+=(g.index?g.index.count:g.attributes.position.count)/3;}});
  return { id:m.id, name:m.name, meshes, tris, size:m.model.sourceSize };
});
const t1=Date.now();
await page.evaluate((id) => window.__cad.setModelSimplify(id, 0.25), base.id);
await page.waitForFunction(() => {
  const a=window.__cad; const m=a.doc.all().find(o=>o.type==='model'&&o.model.sourceId.startsWith('file-'));
  const n=m?a.objectRenderer.nodeFor(m.id):null;
  return !!n && n.children.length>0 && !n.userData.modelLoading && (a.doc.get(m.id).model.simplifyRatio===0.25);
}, null, { timeout: 120000 });
// 等待实例真正重建
await page.waitForTimeout(3000);
const simplified = await page.evaluate(() => {
  const a=window.__cad; const m=a.doc.all().find(o=>o.type==='model'&&o.model.sourceId.startsWith('file-'));
  const n=a.objectRenderer.nodeFor(m.id); let tris=0, meshes=0;
  n.traverse(o=>{ if(o.isMesh){meshes++; const g=o.geometry; tris+=(g.index?g.index.count:g.attributes.position.count)/3;}});
  return { meshes, tris, ratio:m.model.simplifyRatio };
});
const t2=Date.now()-t1;
await page.screenshot({ path:'tools/shot-step-simplified.png' });
console.log(JSON.stringify({ tImportMs:tImport, simplifyMs:t2, base, simplified, reduction:+(1-simplified.tris/base.tris).toFixed(3), errors }, null, 2));
await browser.close();
