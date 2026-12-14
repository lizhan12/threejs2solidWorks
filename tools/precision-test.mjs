import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1500, height: 900 } });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type()==='error' && !m.text().includes('404')) errors.push(m.text()); });
await page.goto('http://127.0.0.1:5173/?demo=1', { waitUntil: 'networkidle' });
await page.waitForFunction(() => !!window.__cad);
await page.waitForTimeout(700);

async function hoverAxis(dir = 'X') {
  const data = await page.evaluate((dir) => {
    const app = window.__cad;
    app.loadDemoScene();
    const box = app.doc.all()[0];
    app.select([box.id]);
    app.setTool('translate');
    const cam = app.sceneManager.camera; cam.updateMatrixWorld();
    const rect = app.sceneManager.renderer.domElement.getBoundingClientRect();
    const c = app.doc.worldPosition(box.id);
    const project = (x,y,z) => { const p = c.clone().set(x,y,z).project(cam); return { x: rect.left+(p.x*.5+.5)*rect.width, y: rect.top+(-p.y*.5+.5)*rect.height }; };
    return { center: project(c.x,c.y,c.z), xdir: project(c.x+100,c.y,c.z), id: box.id };
  }, dir);
  const c = data.center, xd = data.xdir;
  const len = Math.hypot(xd.x-c.x, xd.y-c.y), ux=(xd.x-c.x)/len, uy=(xd.y-c.y)/len;
  for (let t=12;t<=140;t+=4) {
    const x=c.x+ux*t, y=c.y+uy*t;
    await page.mouse.move(x,y); await page.waitForTimeout(20);
    if (await page.evaluate(()=>window.__cad.transformControls.axis)==='X') return { x, y, ux, uy, id: data.id };
  }
  return null;
}
const results = {};

// 精确平移 50mm
let h = await hoverAxis();
await page.waitForTimeout(300);
if (h) {
  await page.mouse.move(h.x, h.y); await page.mouse.down();
  await page.mouse.move(h.x + h.ux*30, h.y + h.uy*30, { steps: 6 });
  await page.keyboard.type('50');
  await page.waitForTimeout(200);
  results.translateHud = await page.evaluate(() => ({ precision: window.__cad.getSnapshot().precision, hud: document.querySelector('.precision-hud')?.textContent }));
  await page.mouse.up();
  await page.waitForTimeout(350);
  results.translate = await page.evaluate((id) => ({ pos: window.__cad.doc.get(id).transform.position, undo: window.__cad.getSnapshot().undoLabel }), h.id);
}
await page.keyboard.press('Control+z');
await page.waitForTimeout(200);

// 精确旋转 90°
await page.evaluate(() => {
  const app = window.__cad;
  app.loadDemoScene();
  const box = app.doc.all()[0];
  app.select([box.id]);
  app.setTool('rotate');
});
await page.waitForTimeout(400);
const rot = await page.evaluate(() => {
  const app = window.__cad;
  const cam = app.sceneManager.camera; cam.updateMatrixWorld();
  const rect = app.sceneManager.renderer.domElement.getBoundingClientRect();
  const id = app.getSnapshot().selection[0];
  const p = app.doc.worldPosition(id).clone().project(cam);
  return { cx: rect.left+(p.x*.5+.5)*rect.width, cy: rect.top+(-p.y*.5+.5)*rect.height, id };
});
let ring = null;
outer: for (const r of [40,55,70,85,100]) {
  for (let a=0;a<360;a+=9) {
    const x=rot.cx+Math.cos(a*Math.PI/180)*r, y=rot.cy+Math.sin(a*Math.PI/180)*r;
    await page.mouse.move(x,y); await page.waitForTimeout(12);
    const axis = await page.evaluate(()=>window.__cad.transformControls.axis);
    if (axis==='X'||axis==='Y'||axis==='Z') { ring={x,y,a,axis}; break outer; }
  }
}
results.rotationRing = ring;
if (ring) {
  const a0 = ring.a*Math.PI/180;
  await page.mouse.move(ring.x, ring.y); await page.mouse.down();
  await page.mouse.move(ring.x - Math.sin(a0)*20, ring.y + Math.cos(a0)*20, { steps: 5 });
  await page.keyboard.type('90');
  await page.waitForTimeout(150);
  await page.mouse.up();
  await page.waitForTimeout(300);
  results.rotation = await page.evaluate((id) => ({ rotationDeg: window.__cad.doc.get(id).transform.rotation.map(r=>r*180/Math.PI), undo: window.__cad.getSnapshot().undoLabel }), rot.id);
}

// 精确尺寸 150mm
await page.evaluate(() => {
  const app = window.__cad;
  app.loadDemoScene();
  const box = app.doc.all()[0];
  app.select([box.id]);
  app.setTool('resize');
});
await page.waitForTimeout(400);
const sizePt = await page.evaluate(() => {
  const app = window.__cad;
  const box = app.doc.all()[0];
  const cam = app.sceneManager.camera; cam.updateMatrixWorld();
  const rect = app.sceneManager.renderer.domElement.getBoundingClientRect();
  const c = app.doc.worldPosition(box.id);
  const project = (x,y,z) => { const p = c.clone().set(x,y,z).project(cam); return { x: rect.left+(p.x*.5+.5)*rect.width, y: rect.top+(-p.y*.5+.5)*rect.height }; };
  return { handle: project(c.x+50, c.y, c.z), outer: project(c.x+62, c.y, c.z), id: box.id };
});
await page.mouse.move(sizePt.handle.x, sizePt.handle.y);
await page.mouse.down();
await page.mouse.move(sizePt.outer.x, sizePt.outer.y, { steps: 6 });
await page.keyboard.type('150');
await page.waitForTimeout(150);
await page.mouse.up();
await page.waitForTimeout(350);
results.resize = await page.evaluate((id) => {
  const app = window.__cad;
  const o = app.doc.get(id);
  const b = app.objectRenderer.getWorldBox(id);
  return { width: o.geometry.parameters.width, posX: o.transform.position[0], minX: b.min.x, maxX: b.max.x, undo: app.getSnapshot().undoLabel };
}, sizePt.id);

results.errors = errors;
console.log(JSON.stringify(results, null, 2));
await page.screenshot({ path: 'tools/shot-precision.png' });
await browser.close();
