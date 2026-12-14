import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1500, height: 900 } });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
await page.goto('http://127.0.0.1:5173/?demo=1', { waitUntil: 'networkidle' });
await page.waitForFunction(() => !!window.__cad);
await page.waitForTimeout(600);

const setup = await page.evaluate(() => {
  const app = window.__cad;
  app.loadDocument({ version:1, unit:'mm', up:'Y', objects:{}, rootIds:[], counter:0 });
  const a = app.doc.createSolid('box', { width:100, height:50, depth:30 }, [0,25,0]);
  const b = app.doc.createSolid('box', { width:100, height:50, depth:30 }, [300,25,0]);
  const c = app.doc.createSolid('box', { width:100, height:50, depth:30 }, [450,25,0]);
  app.refreshAll();
  app.select([b.id, c.id]);
  app.setTool('translate');
  app.setGridStep(1);
  const cam = app.sceneManager.camera; cam.updateMatrixWorld();
  const rect = app.sceneManager.renderer.domElement.getBoundingClientRect();
  const box = app.objectRenderer.getSelectionWorldBox([b.id, c.id]);
  const center = box.getCenter(app.doc.worldPosition(b.id).clone());
  const project = (x,y,z) => { const p = app.doc.worldPosition(b.id).clone().set(x,y,z).project(cam); return { x: rect.left+(p.x*.5+.5)*rect.width, y: rect.top+(-p.y*.5+.5)*rect.height }; };
  return { aId:a.id, bId:b.id, cId:c.id, start:project(center.x,center.y,center.z), end:project(center.x-196,center.y,center.z), xDir:project(center.x+100,center.y,center.z), before: { boxMin: box.min.toArray(), boxMax: box.max.toArray() } };
});
await page.waitForTimeout(500);
const c = setup.start, xd = setup.xDir;
const len = Math.hypot(xd.x-c.x, xd.y-c.y), ux=(xd.x-c.x)/len, uy=(xd.y-c.y)/len;
let handle = null;
for (let t=12;t<=140;t+=4) {
  const x=c.x+ux*t, y=c.y+uy*t;
  await page.mouse.move(x,y); await page.waitForTimeout(20);
  if (await page.evaluate(()=>window.__cad.transformControls.axis)==='X') { handle={x,y}; break; }
}
const out = { handleFound: !!handle };
if (handle) {
  await page.mouse.move(handle.x, handle.y);
  await page.mouse.down();
  await page.mouse.move(setup.end.x + ux*(handle.x-c.x), setup.end.y + uy*(handle.y-c.y), { steps: 20 });
  await page.waitForTimeout(200);
  out.during = await page.evaluate(() => ({ snap: window.__cad.getSnapshot().snapType, b: window.__cad.doc.get(window.__cad.getSnapshot().selection[0])?.transform.position }));
  await page.mouse.up();
  await page.waitForTimeout(300);
}
out.after = await page.evaluate(({aId,bId,cId}) => {
  const app = window.__cad;
  const a = app.objectRenderer.getWorldBox(aId);
  const b = app.objectRenderer.getWorldBox(bId);
  const c = app.objectRenderer.getWorldBox(cId);
  return {
    aMaxX: a.max.x, bMinX: b.min.x,
    bPos: app.doc.get(bId).transform.position, cPos: app.doc.get(cId).transform.position,
    combinedMin: Math.min(b.min.x, c.min.x), gap: Math.min(b.min.x, c.min.x) - a.max.x,
  };
}, setup);
out.errors = errors;
console.log(JSON.stringify(out, null, 2));
await browser.close();
