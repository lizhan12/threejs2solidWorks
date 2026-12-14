import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
const errors=[]; page.on('pageerror', e=>errors.push(e.message));
page.on('console', m=>{ if(m.type()==='error' && !m.text().includes('404')) errors.push(m.text()); });
await page.goto('http://127.0.0.1:5173/?demo=1', { waitUntil: 'networkidle' });
await page.waitForFunction(() => !!window.__cad);
await page.waitForFunction(() => { const a=window.__cad; const m=a.doc.all().find(o=>o.type==='model'); const n=m?a.objectRenderer.nodeFor(m.id):null; return !!m&&!!n&&n.children.length>0; }, null, {timeout:30000});
await page.waitForTimeout(800);

const built = await page.evaluate(async () => {
  const app = window.__cad;
  app.clearDocument();
  // 两个圆角盒 + 圆柱做布尔，制造一个面数较大的网格体
  const a = app.doc.createSolid('box', {width:200,height:80,depth:80,fillet:10,chamfer:0}, [0,40,0]);
  const b = app.doc.createSolid('cylinder', {radius:20,height:200}, [60,80,0]);
  app.refreshAll(); app.select([a.id,b.id]); app.booleanSelection('union');
  const mesh = app.doc.all().find(o=>o.type==='mesh');
  const count = app.doc.all().length;
  // 触发保存
  app.setStatus('准备刷新');
  return { count, triangles: mesh?.geometry.parameters.triangles, bytes: JSON.stringify(app.doc.toJSON()).length };
});
await page.waitForTimeout(1200);
const stored = await page.evaluate(async () => {
  const db = await new Promise((res, rej) => { const r = indexedDB.open('web-cad-document', 1); r.onsuccess=()=>res(r.result); r.onerror=()=>rej(r.error); });
  const doc = await new Promise((res, rej) => { const tx=db.transaction('documents','readonly'); const rq=tx.objectStore('documents').get('current'); rq.onsuccess=()=>res(rq.result); rq.onerror=()=>rej(rq.error); });
  return doc ? { objects: Object.keys(doc.objects).length, jsonLen: JSON.stringify(doc).length } : null;
});
await page.reload({ waitUntil: 'networkidle' });
await page.waitForFunction(() => !!window.__cad);
await page.waitForFunction(() => window.__cad.doc.all().length > 0, null, {timeout:30000});
await page.waitForTimeout(1200);
const restored = await page.evaluate(() => {
  const app=window.__cad; const mesh=app.doc.all().find(o=>o.type==='mesh');
  return { count: app.doc.all().length, name: mesh?.name, triangles: mesh?.geometry.parameters.triangles, rendered: !!mesh && !!app.objectRenderer.nodeFor(mesh.id), status: app.getSnapshot().status };
});
console.log(JSON.stringify({ built, stored, restored, errors }, null, 2));
await browser.close();
