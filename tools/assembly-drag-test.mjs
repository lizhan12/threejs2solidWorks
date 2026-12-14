import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1500, height: 900 } });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type()==='error' && !m.text().includes('404')) errors.push(m.text()); });
await page.goto('http://127.0.0.1:5173/?demo=1', { waitUntil: 'networkidle' });
await page.waitForFunction(() => !!window.__cad);
await page.waitForTimeout(700);
const setup = await page.evaluate(() => {
  const app = window.__cad;
  app.loadDocument({ version:1, unit:'mm', up:'Y', objects:{}, rootIds:[], counter:0, constraints:[] });
  const a = app.doc.createSolid('box', {width:40,height:40,depth:40}, [0,20,0]);
  const b = app.doc.createSolid('box', {width:40,height:40,depth:40}, [200,20,0]);
  app.refreshAll(); app.select([a.id,b.id]); app.addAssemblyConstraint('distance','x',100);
  app.select([a.id]); app.setTool('translate');
  const cam = app.sceneManager.camera; cam.updateMatrixWorld();
  const rect = app.sceneManager.renderer.domElement.getBoundingClientRect();
  const c = app.doc.worldPosition(a.id);
  const project = (x) => { const p = c.clone().set(x,c.y,c.z).project(cam); return { x: rect.left+(p.x*.5+.5)*rect.width, y: rect.top+(-p.y*.5+.5)*rect.height }; };
  return { aId:a.id, bId:b.id, center: project(c.x), plus50: project(c.x+50), xDir: project(c.x+100) };
});
await page.waitForTimeout(400);
const c = setup.center, xd = setup.xDir;
const len = Math.hypot(xd.x-c.x, xd.y-c.y), ux=(xd.x-c.x)/len, uy=(xd.y-c.y)/len;
let handle=null;
for (let t=12;t<=140;t+=4) { const x=c.x+ux*t,y=c.y+uy*t; await page.mouse.move(x,y); await page.waitForTimeout(20); if (await page.evaluate(()=>window.__cad.transformControls.axis)==='X') {handle={x,y};break;} }
let result = { handle: !!handle };
if (handle) {
  await page.mouse.move(handle.x, handle.y);
  await page.mouse.down();
  await page.mouse.move(handle.x + ux*50, handle.y + uy*50, { steps: 12 });
  await page.mouse.up();
  await page.waitForTimeout(400);
  result.afterDrag = await page.evaluate(({aId,bId}) => ({ a: window.__cad.doc.worldPosition(aId).x, b: window.__cad.doc.worldPosition(bId).x, undo: window.__cad.getSnapshot().undoLabel }), setup);
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(250);
  result.afterUndo = await page.evaluate(({aId,bId}) => ({ a: window.__cad.doc.worldPosition(aId).x, b: window.__cad.doc.worldPosition(bId).x }), setup);
}
console.log(JSON.stringify({ result, errors }, null, 2));
await browser.close();
