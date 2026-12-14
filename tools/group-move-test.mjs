import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1500, height: 900 } });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
await page.goto('http://127.0.0.1:5173/?demo=1', { waitUntil: 'networkidle' });
await page.waitForFunction(() => !!window.__cad);
await page.waitForTimeout(500);

const setup = await page.evaluate(() => {
  const app = window.__cad;
  app.loadDemoScene();
  const ids = app.doc.all().slice(0,2).map(o=>o.id);
  const before = ids.map(id => ({ id, w: app.doc.worldPosition(id).toArray() }));
  app.select(ids); app.groupSelection(); app.setTool('translate');
  const gid = app.getSnapshot().selection[0];
  const cam = app.sceneManager.camera; cam.updateMatrixWorld();
  const rect = app.sceneManager.renderer.domElement.getBoundingClientRect();
  const c = app.doc.worldPosition(gid);
  const project = v => { const p=v.clone().project(cam); return { x: rect.left+(p.x*.5+.5)*rect.width, y: rect.top+(-p.y*.5+.5)*rect.height }; };
  return { gid, before, center: project(c), xdir: project(c.clone().add({x:100,y:0,z:0})), groupPos: c.toArray() };
});
const c = setup.center, xd = setup.xdir;
const len = Math.hypot(xd.x-c.x, xd.y-c.y), ux=(xd.x-c.x)/len, uy=(xd.y-c.y)/len;
let found = null;
for (let t=12;t<=140;t+=4) {
  const x=c.x+ux*t, y=c.y+uy*t;
  await page.mouse.move(x,y); await page.waitForTimeout(20);
  if (await page.evaluate(() => window.__cad.transformControls.axis) === 'X') { found={x,y}; break; }
}
let out = { hover: !!found };
if (found) {
  await page.mouse.move(found.x, found.y);
  await page.mouse.down();
  await page.mouse.move(found.x+ux*60, found.y+uy*60, { steps: 10 });
  await page.waitForTimeout(120);
  await page.mouse.up();
  await page.waitForTimeout(250);
}
out.after = await page.evaluate((s) => {
  const app = window.__cad;
  const ids = app.getSnapshot().selection[0] ? app.doc.get(app.getSnapshot().selection[0]).children : [];
  return {
    groupPos: app.doc.worldPosition(s.gid).toArray(),
    children: ids.map(id => ({ id, w: app.doc.worldPosition(id).toArray() })),
    before: s.before,
    undos: app.getSnapshot().undoLabel,
  };
}, setup);
await page.keyboard.press('Control+z');
await page.waitForTimeout(250);
out.undo = await page.evaluate((s) => ({ groupPos: window.__cad.doc.worldPosition(s.gid).toArray(), children: window.__cad.doc.get(s.gid).children.map(id => window.__cad.doc.worldPosition(id).toArray()) }), setup);
out.errors = errors;
console.log(JSON.stringify(out, null, 2));
await browser.close();
