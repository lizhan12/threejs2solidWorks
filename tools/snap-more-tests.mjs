import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1500, height: 900 } });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type()==='error' && !m.text().includes('404')) errors.push(m.text()); });
await page.goto('http://127.0.0.1:5173/?demo=1', { waitUntil: 'networkidle' });
await page.waitForFunction(() => !!window.__cad);
await page.waitForTimeout(600);
const results = {};

// Z 轴面吸附（直接调用）
results.zAxis = await page.evaluate(() => {
  const app = window.__cad;
  app.loadDocument({ version:1, unit:'mm', up:'Y', objects:{}, rootIds:[], counter:0 });
  const a = app.doc.createSolid('box', { width:100, height:50, depth:30 }, [0,25,0]);
  const b = app.doc.createSolid('box', { width:100, height:50, depth:30 }, [0,25,34]);
  app.refreshAll();
  app.snapEngine.beginDrag([b.id]);
  const box = app.objectRenderer.getWorldBox(b.id);
  const center = app.doc.worldPosition(b.id);
  const quat = app.doc.worldQuaternion(b.id);
  const hit = app.snapEngine.findSnap(center, {x:0,y:0}, {gridStep:0,pixelThreshold:12,enabled:true}, { quaternion: quat, mask: [false,false,true] }, box);
  app.snapEngine.endDrag();
  return { aMaxZ: app.objectRenderer.getWorldBox(a.id).max.z, bMinZ: box.min.z, hit: hit ? {type:hit.type, pos:hit.position.toArray(), px:hit.screenDistance} : null };
});

// 不同尺寸 + 网格 10mm：物体吸附应优先于网格，且面贴面
const setup = await page.evaluate(() => {
  const app = window.__cad;
  app.loadDocument({ version:1, unit:'mm', up:'Y', objects:{}, rootIds:[], counter:0 });
  const a = app.doc.createSolid('box', { width:100, height:50, depth:30 }, [0,25,0]);
  const b = app.doc.createSolid('box', { width:95, height:50, depth:30 }, [300,25,0]);
  app.refreshAll();
  app.select([b.id]); app.setTool('translate'); app.setGridStep(10);
  const cam = app.sceneManager.camera; cam.updateMatrixWorld();
  const rect = app.sceneManager.renderer.domElement.getBoundingClientRect();
  const project = (x,y,z) => { const p = app.doc.worldPosition(b.id).clone().set(x,y,z).project(cam); return { x: rect.left+(p.x*.5+.5)*rect.width, y: rect.top+(-p.y*.5+.5)*rect.height }; };
  const c = app.doc.worldPosition(b.id);
  return { aId:a.id, bId:b.id, start:project(c.x,c.y,c.z), end:project(105,c.y,c.z), xDir:project(c.x+100,c.y,c.z) };
});
await page.waitForTimeout(400);
const c = setup.start, xd = setup.xDir;
const len = Math.hypot(xd.x-c.x, xd.y-c.y), ux=(xd.x-c.x)/len, uy=(xd.y-c.y)/len;
let handle = null;
for (let t=12;t<=140;t+=4) {
  const x=c.x+ux*t, y=c.y+uy*t;
  await page.mouse.move(x,y); await page.waitForTimeout(20);
  if (await page.evaluate(()=>window.__cad.transformControls.axis)==='X') { handle={x,y}; break; }
}
results.diffSize = { handle: !!handle };
if (handle) {
  await page.mouse.move(handle.x, handle.y);
  await page.mouse.down();
  await page.mouse.move(setup.end.x + ux*(handle.x-c.x), setup.end.y + uy*(handle.y-c.y), { steps: 20 });
  await page.waitForTimeout(200);
  results.diffSize.duringSnap = await page.evaluate(() => window.__cad.getSnapshot().snapType);
  await page.mouse.up();
  await page.waitForTimeout(300);
}
results.diffSize.after = await page.evaluate(({aId,bId}) => {
  const app = window.__cad;
  const a = app.objectRenderer.getWorldBox(aId);
  const b = app.objectRenderer.getWorldBox(bId);
  return { aMaxX: a.max.x, bMinX: b.min.x, bCenter: app.doc.get(bId).transform.position[0], gap: b.min.x - a.max.x };
}, setup);

results.errors = errors;
console.log(JSON.stringify(results, null, 2));
await browser.close();
