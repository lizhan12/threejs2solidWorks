import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1500, height: 900 } });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type()==='error' && !m.text().includes('404')) errors.push(m.text()); });
await page.goto('http://127.0.0.1:5173/?demo=1', { waitUntil: 'networkidle' });
await page.waitForFunction(() => !!window.__cad);
await page.waitForTimeout(700);

const volumeFn = () => {
  const app = window.__cad;
  const meshObj = app.doc.all().find(o => o.type === 'mesh');
  const node = app.objectRenderer.nodeFor(meshObj.id);
  const geo = node.geometry;
  const pos = geo.attributes.position.array;
  const idx = geo.index ? geo.index.array : null;
  let vol = 0;
  const tri = idx ? idx.length / 3 : pos.length / 9;
  for (let i = 0; i < tri; i++) {
    const ia = idx ? idx[i*3]*3 : i*9;
    const ib = idx ? idx[i*3+1]*3 : i*9+3;
    const ic = idx ? idx[i*3+2]*3 : i*9+6;
    const ax=pos[ia], ay=pos[ia+1], az=pos[ia+2];
    const bx=pos[ib], by=pos[ib+1], bz=pos[ib+2];
    const cx=pos[ic], cy=pos[ic+1], cz=pos[ic+2];
    vol += (ax*(by*cz-bz*cy) - ay*(bx*cz-bz*cx) + az*(bx*cy-by*cx)) / 6;
  }
  const b = app.objectRenderer.getWorldBox(meshObj.id);
  return { name: meshObj.name, id: meshObj.id, triangles: tri, volume: Math.abs(vol), bbox: [b.min.toArray(), b.max.toArray()], bboxCenter: b.getCenter(new (app.sceneManager.controls.target.constructor)()).toArray(), transform: meshObj.transform.position, params: meshObj.geometry.parameters };
};

const run = async (op) => page.evaluate((op) => {
  const app = window.__cad;
  app.loadDocument({ version:1, unit:'mm', up:'Y', objects:{}, rootIds:[], counter:0 });
  const a = app.doc.createSolid('box', {width:100,height:50,depth:30}, [0,25,0]);
  const b = app.doc.createSolid('box', {width:100,height:50,depth:30}, [50,25,0]);
  app.refreshAll();
  app.select([a.id,b.id]);
  app.booleanSelection(op);
  return { count: app.doc.all().length, selection: app.getSnapshot().selection, status: app.getSnapshot().status };
}, op);

const results = {};
for (const op of ['union','subtract','intersect']) {
  results[op] = await run(op);
  results[op].mesh = await page.evaluate(volumeFn);
}
await page.screenshot({ path: 'tools/shot-boolean.png' });

// undo / redo
results.undo = await page.evaluate(() => {
  const app = window.__cad;
  app.undo();
  return { count: app.doc.all().length, types: app.doc.all().map(o=>o.type) };
});
results.redo = await page.evaluate(() => {
  const app = window.__cad;
  app.redo();
  return { count: app.doc.all().length, types: app.doc.all().map(o=>o.type), mesh: !!app.doc.all().find(o=>o.type==='mesh') };
});

// 三个盒子并集
results.union3 = await page.evaluate(() => {
  const app = window.__cad;
  app.loadDocument({ version:1, unit:'mm', up:'Y', objects:{}, rootIds:[], counter:0 });
  const ids = [];
  for (const x of [0, 40, 80]) ids.push(app.doc.createSolid('box', {width:100,height:50,depth:30}, [x,25,0]).id);
  app.refreshAll(); app.select(ids); app.booleanSelection('union');
  return { count: app.doc.all().length, selection: app.getSnapshot().selection, status: app.getSnapshot().status };
});

// 与上次布尔结果继续运算（链式）
results.chain = await page.evaluate(() => {
  const app = window.__cad;
  const mesh = app.doc.all().find(o=>o.type==='mesh');
  const c = app.doc.createSolid('box', {width:40,height:80,depth:40}, [120,40,0]);
  app.refreshAll(); app.select([mesh.id, c.id]); app.booleanSelection('subtract');
  return { count: app.doc.all().length, types: app.doc.all().map(o=>o.type), status: app.getSnapshot().status };
});

// 圆角盒 + 盒 布尔
results.filletBoolean = await page.evaluate(() => {
  const app = window.__cad;
  app.loadDocument({ version:1, unit:'mm', up:'Y', objects:{}, rootIds:[], counter:0 });
  const a = app.doc.createSolid('box', {width:100,height:50,depth:30,fillet:8,chamfer:0}, [0,25,0]);
  const b = app.doc.createSolid('box', {width:40,height:60,depth:40}, [40,30,0]);
  app.refreshAll(); app.select([a.id,b.id]); app.booleanSelection('intersect');
  const mesh = app.doc.all().find(o=>o.type==='mesh');
  return { count: app.doc.all().length, status: app.getSnapshot().status, triangles: mesh?.geometry.parameters.triangles };
});

// 持久化：刷新后网格体仍在
await page.waitForTimeout(800);
await page.reload({ waitUntil: 'networkidle' });
await page.waitForFunction(() => !!window.__cad);
await page.waitForTimeout(700);
results.persistence = await page.evaluate(() => {
  const app = window.__cad;
  const mesh = app.doc.all().find(o=>o.type==='mesh');
  return { count: app.doc.all().length, mesh: mesh ? { name: mesh.name, triangles: mesh.geometry.parameters.triangles, pointCount: mesh.geometry.mesh.positions.length/3 } : null,
    rendered: mesh ? !!app.objectRenderer.nodeFor(mesh.id) : false };
});

// 布尔结果枢轴必须位于世界包围盒中心
const pivots = ['union', 'subtract', 'intersect']
  .map((op) => results[op]?.mesh)
  .filter(Boolean);
results.pivotAtCenter = pivots.every((m) =>
  m.transform.every((v, i) => Math.abs(v - m.bboxCenter[i]) < 1e-6),
);
if (!results.pivotAtCenter) errors.push('boolean pivot is not at bbox center');

results.errors = errors;
console.log(JSON.stringify(results, null, 2));
await browser.close();
