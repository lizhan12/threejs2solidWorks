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
await page.waitForTimeout(500);
const results = {};
results.initial = await page.evaluate(() => {
  const app = window.__cad;
  const model = app.doc.all().find(o=>o.type==='model');
  const node = app.objectRenderer.nodeFor(model.id);
  const bb = app.objectRenderer.getWorldBox(model.id);
  return {
    count: app.doc.all().length,
    selection: app.getSnapshot().selection,
    model: { id:model.id, name:model.name, type:model.type, sourceId:model.model.sourceId, sourceSize:model.model.sourceSize, pos:model.transform.position, scale:model.transform.scale },
    nodeChildren: node.children.length,
    instanceMeshes: (()=>{ let n=0; node.traverse(o=>{ if(o.isMesh) n++; }); return n; })(),
    bbox: [bb.min.toArray(), bb.max.toArray()],
    modelPickMeshes: app.objectRenderer.getPickMeshes().filter(m=>m.userData.cadId===model.id).length,
    libraryPanel: document.querySelector('.model-library')?.textContent,
    treeRow: [...document.querySelectorAll('.tree-row')].map(e=>e.textContent).find(t=>t.includes('NXTR')),
    status: app.getSnapshot().status,
  };
});
await page.screenshot({ path: 'tools/shot-model-object.png' });

const center = await page.evaluate(() => {
  const app = window.__cad;
  const model = app.doc.all().find(o=>o.type==='model');
  const cam = app.sceneManager.camera; cam.updateMatrixWorld();
  const rect = app.sceneManager.renderer.domElement.getBoundingClientRect();
  const p = app.doc.worldPosition(model.id).project(cam);
  return { x: rect.left+(p.x*.5+.5)*rect.width, y: rect.top+(-p.y*.5+.5)*rect.height, id: model.id };
});
await page.mouse.click(center.x, center.y);
await page.waitForTimeout(400);
results.clickSelect = await page.evaluate(() => ({ selection: window.__cad.getSnapshot().selection, tool: window.__cad.getSnapshot().tool }));
await page.screenshot({ path: 'tools/shot-model-selected.png' });

results.move = await page.evaluate((id) => {
  const app = window.__cad;
  app.select([id]); app.setWorldPosition(id, 0, 100);
  const b = app.objectRenderer.getWorldBox(id);
  return { pos: app.doc.get(id).transform.position, bbox: [b.min.toArray(), b.max.toArray()], undo: app.getSnapshot().undoLabel };
}, center.id);
await page.evaluate(() => window.__cad.undo());
await page.waitForTimeout(300);

results.sizeNumeric = await page.evaluate((id) => {
  const app = window.__cad;
  app.select([id]); app.setModelSize(id, 0, 600);
  const model = app.doc.get(id); const b = app.objectRenderer.getWorldBox(id);
  return { scale: model.transform.scale, w: b.max.x-b.min.x, h: b.max.y-b.min.y, d: b.max.z-b.min.z };
}, center.id);
await page.evaluate(() => window.__cad.undo());
await page.waitForTimeout(300);

await page.evaluate((id) => { const app=window.__cad; app.select([id]); app.setTool('resize'); }, center.id);
await page.waitForTimeout(500);
const handle = await page.evaluate((id) => {
  const app = window.__cad;
  const cam = app.sceneManager.camera; cam.updateMatrixWorld();
  const rect = app.sceneManager.renderer.domElement.getBoundingClientRect();
  const b = app.objectRenderer.getWorldBox(id);
  const c = app.doc.worldPosition(id);
  const project = (v) => { const p=v.clone().project(cam); return { x: rect.left+(p.x*.5+.5)*rect.width, y: rect.top+(-p.y*.5+.5)*rect.height }; };
  const V = c.constructor;
  return { start: project(new V(c.x, b.max.y, c.z)), end: project(new V(c.x, b.max.y + 60, c.z)), bbox:[b.min.toArray(),b.max.toArray()] };
}, center.id);
await page.mouse.move(handle.start.x, handle.start.y);
await page.mouse.down();
await page.mouse.move(handle.end.x, handle.end.y, { steps: 12 });
await page.mouse.up();
await page.waitForTimeout(500);
results.sizeGizmo = await page.evaluate((id) => {
  const app = window.__cad;
  const model = app.doc.get(id); const b = app.objectRenderer.getWorldBox(id);
  return { scale: model.transform.scale, pos: model.transform.position, h: b.max.y-b.min.y, minY: b.min.y, maxY: b.max.y, undo: app.getSnapshot().undoLabel };
}, center.id);
await page.screenshot({ path: 'tools/shot-model-resized.png' });
await page.keyboard.press('Control+z');
await page.waitForTimeout(300);

results.duplicate = await page.evaluate((id) => { const app=window.__cad; app.select([id]); app.duplicateSelection(); return app.doc.all().filter(o=>o.type==='model').map(m=>({id:m.id,name:m.name,pos:m.transform.position})); }, center.id);
await page.waitForTimeout(900);
results.duplicateInstances = await page.evaluate(() => window.__cad.doc.all().filter(o=>o.type==='model').map(m=>{ const n=window.__cad.objectRenderer.nodeFor(m.id); return { name:m.name, children:n?.children.length ?? null, meshes:(()=>{let c=0;n?.traverse(o=>{if(o.isMesh)c++;});return c;})() }; }));
await page.evaluate(() => window.__cad.undo());
await page.waitForTimeout(300);

await page.evaluate((id) => { const app=window.__cad; app.select([id]); app.setModelSize(id, 0, 600); }, center.id);
await page.waitForTimeout(1000);
await page.reload({ waitUntil: 'networkidle' });
await page.waitForFunction(() => !!window.__cad);
await page.waitForFunction(() => { const app=window.__cad; const m=app.doc.all().find(o=>o.type==='model'); const n=m?app.objectRenderer.nodeFor(m.id):null; return !!m&&!!n&&n.children.length>0; }, null, { timeout: 30000 });
await page.waitForTimeout(500);
results.persistence = await page.evaluate(() => {
  const app = window.__cad; const models = app.doc.all().filter(o=>o.type==='model'); const m = models[0]; const b = app.objectRenderer.getWorldBox(m.id);
  return { docCount: app.doc.all().length, modelCount: models.length, name: m.name, scale: m.transform.scale, w: b.max.x-b.min.x, meshes:(()=>{let c=0;app.objectRenderer.nodeFor(m.id).traverse(o=>{if(o.isMesh)c++;});return c;})() };
});

await page.evaluate(() => { const app=window.__cad; const m=app.doc.all().find(o=>o.type==='model'); app.select([m.id]); app.deleteSelection(); });
await page.waitForTimeout(300);
const beforeAdd = await page.evaluate(() => window.__cad.doc.all().filter(o=>o.type==='model').length);
await page.locator('.model-source-row', { hasText: 'NXTR' }).first().locator('.small-btn').click();
await page.waitForTimeout(1200);
results.deleteAdd = await page.evaluate((beforeAdd) => {
  const app = window.__cad; const models = app.doc.all().filter(o=>o.type==='model');
  return { beforeAdd, afterAdd: models.length, name: models[0]?.name, children: models[0] ? app.objectRenderer.nodeFor(models[0].id)?.children.length : null, undo: app.getSnapshot().undoLabel };
}, beforeAdd);

results.errors = errors;
console.log(JSON.stringify(results, null, 2));
await page.screenshot({ path: 'tools/shot-model-final.png' });
await browser.close();
