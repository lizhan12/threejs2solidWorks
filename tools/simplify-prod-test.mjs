import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
const errors=[]; const workers=[];
page.on('pageerror', e=>errors.push(e.message));
page.on('console', m=>{ if(m.type()==='error') errors.push(m.text()); });
page.on('worker', w=>workers.push(w.url()));
await page.goto('http://127.0.0.1:4173/?debug=1&demo=1', { waitUntil: 'networkidle' });
await page.waitForSelector('.tree-row', { timeout: 30000 });
await page.waitForTimeout(3000);
const before = await page.evaluate(() => {
  const a=window.__cad; const m=a.doc.all().find(o=>o.type==='model'); const n=a.objectRenderer.nodeFor(m.id);
  let tris=0; n.traverse(o=>{if(o.isMesh){const g=o.geometry;tris+=(g.index?g.index.count:g.attributes.position.count)/3;}});
  return { id:m.id, tris };
});
await page.evaluate((id)=>window.__cad.setModelSimplify(id,0.25), before.id);
await page.waitForTimeout(4000);
const after = await page.evaluate(() => {
  const a=window.__cad; const m=a.doc.all().find(o=>o.type==='model'); const n=a.objectRenderer.nodeFor(m.id);
  let tris=0; n.traverse(o=>{if(o.isMesh){const g=o.geometry;tris+=(g.index?g.index.count:g.attributes.position.count)/3;}});
  return { tris, ratio:m.model.simplifyRatio };
});
console.log(JSON.stringify({ before, after, workers, errors }, null, 2));
await browser.close();
