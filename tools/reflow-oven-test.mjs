import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
const errors=[]; page.on('pageerror', e=>errors.push(e.message));
page.on('console', m=>{ if(m.type()==='error' && !m.text().includes('404')) errors.push(m.text()); });
await page.goto('http://127.0.0.1:5173/', { waitUntil: 'networkidle' });
await page.waitForFunction(() => !!window.__cad);
await page.waitForTimeout(1000);
await page.locator('.model-source-row', { hasText: '回流焊炉' }).locator('.small-btn').click();
await page.waitForFunction(() => {
  const a=window.__cad; const m=a.doc.all().find(o=>o.name==='回流焊炉');
  const n=m?a.objectRenderer.nodeFor(m.id):null; return !!m&&!!n&&n.children.length>0;
}, null, {timeout:60000});
await page.waitForTimeout(800);
const info = await page.evaluate(() => {
  const a=window.__cad; const m=a.doc.all().find(o=>o.name==='回流焊炉');
  const b=a.objectRenderer.getWorldBox(m.id);
  let meshes=0, tris=0; a.objectRenderer.nodeFor(m.id).traverse(o=>{ if(o.isMesh){ meshes++; const g=o.geometry; tris+=(g.index?g.index.count:g.attributes.position.count)/3; }});
  return { name:m.name, source:m.model.sourceId, size:m.model.sourceSize.map(v=>Math.round(v*10)/10), bbox:[b.min.toArray().map(v=>Math.round(v)),b.max.toArray().map(v=>Math.round(v))], meshes, tris:Math.round(tris), selected:a.getSnapshot().selection.includes(m.id) };
});
await page.screenshot({ path:'tools/reflow-oven.png' });
console.log(JSON.stringify({ info, errors }, null, 2));
await browser.close();
