import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1500, height: 900 } });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type()==='error' && !m.text().includes('404')) errors.push(m.text()); });
await page.goto('http://127.0.0.1:5173/?demo=1', { waitUntil: 'networkidle' });
await page.waitForFunction(() => !!window.__cad);
await page.waitForTimeout(700);
const res = await page.evaluate(() => {
  const app = window.__cad;
  app.loadDocument({ version:1, unit:'mm', up:'Y', objects:{}, rootIds:[], counter:0 });
  const a = app.doc.createSolid('box', {width:100,height:50,depth:30}, [0,25,0]);
  const b = app.doc.createSolid('box', {width:100,height:50,depth:30}, [50,25,0]);
  app.refreshAll(); app.select([a.id,b.id]); app.booleanSelection('union');
  const mesh = app.doc.all().find(o=>o.type==='mesh');
  const c = app.doc.createSolid('box', {width:40,height:40,depth:40}, [200,20,0]);
  app.refreshAll(); app.select([mesh.id,c.id]); app.groupSelection();
  const group = app.doc.all().find(o=>o.type==='group');
  app.select([group.id]); app.mirrorSelection(0);
  const groups = app.doc.all().filter(o=>o.type==='group');
  const meshes = app.doc.all().filter(o=>o.type==='mesh');
  return {
    groupCount: groups.length, meshCount: meshes.length,
    copies: groups.map(g => ({ name:g.name, children:g.children.map(id=>app.doc.get(id)?.type), pos:g.transform.position })),
    meshBBoxes: meshes.map(m => { const bb = app.objectRenderer.getWorldBox(m.id); return { name:m.name, childrenOf: app.doc.get(m.id).parentId, bbox:[bb.min.toArray(),bb.max.toArray()], rendered: !!app.objectRenderer.nodeFor(m.id) }; }),
    errorsInside: [],
  };
});
console.log(JSON.stringify({ res, errors }, null, 2));
await browser.close();
