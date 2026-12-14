import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type()==='error' && !m.text().includes('404')) errors.push(m.text()); });
await page.goto('http://127.0.0.1:5173/?demo=1', { waitUntil: 'networkidle' });
await page.waitForFunction(() => !!window.__cad);
await page.waitForTimeout(700);
const setup = await page.evaluate(() => {
  const app = window.__cad;
  app.loadDocument({ version:1, unit:'mm', up:'Y', objects:{}, rootIds:[], counter:0, constraints:[], modelSeedDone:true });
  const a = app.doc.createSolid('box', {width:40,height:40,depth:40}, [0,20,0]);
  const b = app.doc.createSolid('box', {width:40,height:40,depth:40}, [300,20,0]);
  app.refreshAll(); app.select([b.id]); app.setTool('translate');
  const cam = app.sceneManager.camera; cam.updateMatrixWorld();
  const rect = app.sceneManager.renderer.domElement.getBoundingClientRect();
  const project = (x) => { const p = app.doc.worldPosition(b.id).clone().set(x,20,0).project(cam); return { x: rect.left+(p.x*.5+.5)*rect.width, y: rect.top+(-p.y*.5+.5)*rect.height }; };
  return { aId:a.id, bId:b.id, start: project(300), end: project(0), xDir: project(400) };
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
const results = { handle: !!handle };
if (handle) {
  const dx = setup.end.x - setup.start.x, dy = setup.end.y - setup.start.y;
  await page.mouse.move(handle.x, handle.y);
  await page.mouse.down();
  await page.mouse.move(handle.x + dx, handle.y + dy, { steps: 20 });
  await page.waitForTimeout(500);
  results.during = await page.evaluate(() => {
    const app = window.__cad;
    const label = document.querySelector('.guide-label');
    const b = app.doc.get(app.getSnapshot().selection[0]);
    return {
      pos: b.transform.position,
      guideVisible: app.alignmentGuides.root.visible,
      guideLines: app.alignmentGuides.root.children.length,
      label: label?.textContent,
      labelVisible: label ? getComputedStyle(label).display !== 'none' : false,
    };
  });
  await page.screenshot({ path: 'tools/shot-guides.png' });
  await page.mouse.up();
  await page.waitForTimeout(300);
  results.afterRelease = await page.evaluate(() => ({ guideVisible: window.__cad.alignmentGuides.root.visible }));
}
// 关闭参考线
await page.evaluate(() => {
  const app=window.__cad;
  app.setGuidesEnabled(false);
  app.select([]);
  const a=app.doc.all()[0], b=app.doc.all()[1];
  app.select([b.id]); app.setTool('translate');
});
await page.waitForTimeout(300);
// 小范围拖动检查不显示
const s2 = await page.evaluate(() => {
  const app=window.__cad; const b=app.doc.get(app.getSnapshot().selection[0]);
  const cam=app.sceneManager.camera; cam.updateMatrixWorld();
  const rect=app.sceneManager.renderer.domElement.getBoundingClientRect();
  const p=app.doc.worldPosition(b.id).project(cam);
  return {x:rect.left+(p.x*.5+.5)*rect.width,y:rect.top+(-p.y*.5+.5)*rect.height};
});
const h2 = await page.evaluate(() => ({guideEnabled: window.__cad.getSnapshot().guidesEnabled}));
results.disabled = h2;
results.errors = errors;
console.log(JSON.stringify(results, null, 2));
await browser.close();
