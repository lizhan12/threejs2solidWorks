import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1500, height: 900 } });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type()==='error' && !m.text().includes('404')) errors.push(m.text()); });
await page.goto('http://127.0.0.1:5173/?demo=1', { waitUntil: 'networkidle' });
await page.waitForFunction(() => !!window.__cad);
await page.waitForTimeout(700);
const volumeFn = (id) => page.evaluate((id) => {
  const app = window.__cad;
  const node = app.objectRenderer.nodeFor(id);
  const geo = node.geometry; const pos = geo.attributes.position.array; const idx = geo.index ? geo.index.array : null;
  let v = 0; const tri = idx ? idx.length/3 : pos.length/9;
  for (let i=0;i<tri;i++) {
    const ia=idx?idx[i*3]*3:i*9, ib=idx?idx[i*3+1]*3:i*9+3, ic=idx?idx[i*3+2]*3:i*9+6;
    const ax=pos[ia],ay=pos[ia+1],az=pos[ia+2], bx=pos[ib],by=pos[ib+1],bz=pos[ib+2], cx=pos[ic],cy=pos[ic+1],cz=pos[ic+2];
    v += (ax*(by*cz-bz*cy) - ay*(bx*cz-bz*cx) + az*(bx*cy-by*cx))/6;
  }
  const b = app.objectRenderer.getWorldBox(id);
  return { volume: Math.abs(v), bbox: [b.min.toArray(), b.max.toArray()], name: app.doc.get(id).name, type: app.doc.get(id).type };
}, id);

const base = await page.evaluate(() => {
  const app = window.__cad;
  app.loadDocument({ version:1, unit:'mm', up:'Y', objects:{}, rootIds:[], counter:0, constraints:[] });
  const a = app.doc.createSolid('box', {width:100,height:50,depth:30}, [0,25,0]);
  const b = app.doc.createSolid('box', {width:100,height:50,depth:30}, [50,25,0]);
  app.refreshAll(); app.select([a.id,b.id]); app.booleanSelection('union');
  return { id: app.getSnapshot().selection[0] };
});
const baseVol = await volumeFn(base.id);

async function pickTop(worldPoint, id) {
  const pt = await page.evaluate(({point}) => {
    const app = window.__cad;
    const cam = app.sceneManager.camera; cam.updateMatrixWorld();
    const rect = app.sceneManager.renderer.domElement.getBoundingClientRect();
    const p = app.doc.worldPosition(app.getSnapshot().selection[0]).clone().set(...point).project(cam);
    return { x: rect.left+(p.x*.5+.5)*rect.width, y: rect.top+(-p.y*.5+.5)*rect.height };
  }, { point: worldPoint });
  await page.evaluate((id) => { const app = window.__cad; app.select([id]); app.setElementMode('face'); }, id);
  await page.waitForTimeout(300);
  await page.mouse.click(pt.x, pt.y);
  await page.waitForTimeout(300);
  return page.evaluate(() => window.__cad.getSnapshot().elementInfo);
}

let info = await pickTop([10,50,15], base.id);
const face1 = info;
await page.evaluate((id) => window.__cad.extrudeSelectedFace(10, 'extrude'), base.id);
await page.waitForTimeout(1000);
const afterExtrude = await page.evaluate(() => {
  const app = window.__cad;
  const mesh = app.doc.all().find(o=>o.type==='mesh');
  return mesh ? { id: mesh.id, name: mesh.name, selection: app.getSnapshot().selection, status: app.getSnapshot().status } : null;
});
const extrudeVol = afterExtrude ? await volumeFn(afterExtrude.id) : null;

let cutInfo = null;
if (afterExtrude) {
  cutInfo = await pickTop([10,50,25], afterExtrude.id);
  await page.evaluate((id) => window.__cad.extrudeSelectedFace(10, 'cut'), afterExtrude.id);
  await page.waitForTimeout(1200);
}
const afterCut = await page.evaluate(() => {
  const app = window.__cad;
  const mesh = app.doc.all().find(o=>o.type==='mesh');
  return mesh ? { id: mesh.id, name: mesh.name, status: app.getSnapshot().status } : null;
});
const cutVol = afterCut ? await volumeFn(afterCut.id) : null;
await page.evaluate(() => window.__cad.undo());
await page.waitForTimeout(600);
const undoVol = await page.evaluate(() => { const m = window.__cad.doc.all().find(o=>o.type==='mesh'); return m ? m.id : null; });
const undoVolData = undoVol ? await volumeFn(undoVol) : null;
console.log(JSON.stringify({ baseVol, face1, afterExtrude, extrudeVol, cutInfo, afterCut, cutVol, undoVolData, errors }, null, 2));
await page.screenshot({ path: 'tools/shot-mesh-extrude.png' });
await browser.close();
