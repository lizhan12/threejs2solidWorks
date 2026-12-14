import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1500, height: 900 } });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type() === 'error' && !m.text().includes('404')) errors.push(m.text()); });
await page.goto('http://127.0.0.1:5173/?demo=1', { waitUntil: 'networkidle' });
await page.waitForFunction(() => !!window.__cad);
await page.waitForTimeout(700);

const results = {};
const ev = (fn, arg) => page.evaluate(fn, arg);
await ev(() => window.__cad.loadDemoScene());
await page.waitForTimeout(200);

// ---------- 多选整体移动（代理枢轴） ----------
await ev(() => {
  const app = window.__cad;
  app.loadDemoScene();
  const solids = app.doc.all();
  app.select([solids[0].id, solids[1].id]);
  app.setTool('translate');
});
await page.waitForTimeout(500);

const multiInfo = await ev(() => {
  const app = window.__cad;
  const cam = app.sceneManager.camera; cam.updateMatrixWorld();
  const rect = app.sceneManager.renderer.domElement.getBoundingClientRect();
  const box = app.objectRenderer.getSelectionWorldBox(app.getSnapshot().selection);
  const c = box.getCenter(app.sceneManager.controls.target.clone());
  const project = (v) => { const p = v.clone().project(cam); return { x: rect.left+(p.x*.5+.5)*rect.width, y: rect.top+(-p.y*.5+.5)*rect.height }; };
  return {
    center: c.toArray(),
    screenCenter: project(c),
    screenXDir: project(c.clone().add({x:100,y:0,z:0})),
    before: app.getSnapshot().selection.map(id => { const p = app.doc.worldPosition(id); return { id, p:[p.x,p.y,p.z] }; }),
  };
});
let c = multiInfo.screenCenter, xd = multiInfo.screenXDir;
const len = Math.hypot(xd.x-c.x, xd.y-c.y), ux=(xd.x-c.x)/len, uy=(xd.y-c.y)/len;
let hover = null;
for (let t = 12; t <= 140; t += 4) {
  const x=c.x+ux*t, y=c.y+uy*t;
  await page.mouse.move(x,y); await page.waitForTimeout(25);
  if (await ev(() => window.__cad.transformControls.axis) === 'X') { hover={x,y}; break; }
}
results.multiHover = hover;
if (hover) {
  await page.mouse.move(hover.x, hover.y);
  await page.mouse.down();
  await page.mouse.move(hover.x + ux*50, hover.y + uy*50, { steps: 8 });
  await page.waitForTimeout(120);
  await page.mouse.up();
  await page.waitForTimeout(250);
}
results.multiMoved = await ev((before) => {
  const app = window.__cad;
  const after = before.map(b => { const p = app.doc.worldPosition(b.id); return { id: b.id, p:[p.x,p.y,p.z] }; });
  const deltas = after.map((a,i) => [a.p[0]-before[i].p[0], a.p[1]-before[i].p[1], a.p[2]-before[i].p[2]]);
  return { after, deltas, undoLabel: app.getSnapshot().undoLabel };
}, multiInfo.before);
await page.keyboard.press('Control+z');
await page.waitForTimeout(250);
results.multiUndo = await ev((before) => before.map(b => {
  const p = window.__cad.doc.worldPosition(b.id); return [p.x,p.y,p.z];
}), multiInfo.before);

// ---------- 旋转（TC 圆环） ----------
await ev(() => {
  const app = window.__cad;
  app.loadDemoScene();
  const box = app.doc.all()[0];
  app.select([box.id]);
  app.setTool('rotate');
});
await page.waitForTimeout(500);
const rotInfo = await ev(() => {
  const app = window.__cad;
  const cam = app.sceneManager.camera; cam.updateMatrixWorld();
  const rect = app.sceneManager.renderer.domElement.getBoundingClientRect();
  const id = app.getSnapshot().selection[0];
  const p = app.doc.worldPosition(id).clone().project(cam);
  return { cx: rect.left+(p.x*.5+.5)*rect.width, cy: rect.top+(-p.y*.5+.5)*rect.height, id };
});
let ring = null;
outer: for (const r of [40, 55, 70, 85, 100]) {
  for (let a = 0; a < 360; a += 9) {
    const x = rotInfo.cx + Math.cos(a*Math.PI/180)*r;
    const y = rotInfo.cy + Math.sin(a*Math.PI/180)*r;
    await page.mouse.move(x,y); await page.waitForTimeout(12);
    const axis = await ev(() => window.__cad.transformControls.axis);
    if (axis) { ring = { x, y, r, a, axis }; break outer; }
  }
}
results.rotateHover = ring;
if (ring) {
  const a0 = ring.a * Math.PI/180;
  const tx = -Math.sin(a0), ty = Math.cos(a0);
  await page.mouse.move(ring.x, ring.y);
  await page.mouse.down();
  await page.mouse.move(ring.x + tx*45, ring.y + ty*45, { steps: 12 });
  await page.waitForTimeout(120);
  await page.mouse.up();
  await page.waitForTimeout(250);
}
results.rotation = await ev(() => {
  const app = window.__cad;
  const o = app.doc.all()[0];
  return { deg: o.transform.rotation.map(r => r*180/Math.PI), undoLabel: app.getSnapshot().undoLabel };
});
await page.screenshot({ path: 'tools/shot-rotated.png' });
await page.keyboard.press('Control+z');
await page.waitForTimeout(200);

// ---------- 属性面板精确输入 ----------
await ev(() => {
  const app = window.__cad;
  app.loadDemoScene();
  const box = app.doc.all()[0];
  app.select([box.id]);
});
await page.waitForTimeout(300);
const widthRow = page.locator('.param-row', { hasText: '宽 W' });
const widthInput = widthRow.locator('input');
await widthInput.fill('130');
await widthInput.press('Enter');
await page.waitForTimeout(400);
results.propertyInput = await ev(() => {
  const o = window.__cad.doc.all().find(x => x.name === 'Box001');
  return { width: o.geometry.parameters.width, undoLabel: window.__cad.getSnapshot().undoLabel };
});

// ---------- 对齐 / 分布 ----------
results.align = await ev(() => {
  const app = window.__cad;
  app.loadDemoScene();
  const ids = app.doc.all().map(o => o.id);
  app.setWorldPosition(ids[1], 0, 260);
  app.setWorldPosition(ids[2], 0, 520);
  app.select(ids);
  app.align('x', 'min');
  const mins = ids.map(id => app.objectRenderer.getWorldBox(id).min.x);
  return { mins, spread: Math.max(...mins) - Math.min(...mins) };
});
results.distribute = await ev(() => {
  const app = window.__cad;
  app.loadDemoScene();
  const obj = app.doc.all();
  app.setWorldPosition(obj[0].id, 0, 0);
  app.setWorldPosition(obj[1].id, 0, 260);
  app.setWorldPosition(obj[2].id, 0, 520);
  const ids = obj.map(o => o.id);
  app.select(ids);
  app.distribute('x');
  const centers = ids
    .map(id => app.objectRenderer.getWorldBox(id).getCenter(app.sceneManager.controls.target.clone()).x)
    .sort((a,b)=>a-b);
  const steps = [];
  for (let i=1;i<centers.length;i++) steps.push(centers[i]-centers[i-1]);
  return { centers, steps, spread: Math.max(...steps)-Math.min(...steps) };
});

// ---------- 复制 / 删除 ----------
results.copyDelete = await ev(() => {
  const app = window.__cad;
  app.loadDemoScene();
  const box = app.doc.all()[0];
  app.select([box.id]);
  app.duplicateSelection();
  const afterCopy = { count: app.doc.all().length, selection: app.getSnapshot().selection.length };
  app.deleteSelection();
  return { afterCopy, afterDelete: app.doc.all().length };
});

// ---------- 锁定 / 隐藏 ----------
await ev(() => {
  const app = window.__cad;
  app.loadDemoScene();
  app.select([]);
  const box = app.doc.all().find(o => o.name === 'Box001');
  app.toggleLock(box.id);
});
await page.waitForTimeout(300);
const lockedPoint = await ev(() => {
  const app = window.__cad;
  const box = app.doc.all().find(o => o.name === 'Box001');
  const cam = app.sceneManager.camera; cam.updateMatrixWorld();
  const rect = app.sceneManager.renderer.domElement.getBoundingClientRect();
  const p = app.doc.worldPosition(box.id).clone().project(cam);
  return { x: rect.left+(p.x*.5+.5)*rect.width, y: rect.top+(-p.y*.5+.5)*rect.height };
});
await page.mouse.click(lockedPoint.x, lockedPoint.y);
await page.waitForTimeout(250);
results.lockedSelect = await ev(() => window.__cad.getSnapshot().selection);

// ---------- 视图 / 投影 ----------
await ev(() => { const app = window.__cad; app.loadDemoScene(); app.setView('top'); app.toggleProjection(); });
await page.waitForTimeout(300);
results.view = await ev(() => {
  const app = window.__cad;
  return { projection: app.getSnapshot().projection, cameraType: app.sceneManager.camera.type };
});
await page.screenshot({ path: 'tools/shot-top-ortho.png' });

// ---------- 持久化（刷新恢复） ----------
await ev(() => {
  const app = window.__cad;
  app.loadDemoScene();
  app.setTool('translate');
  const box = app.doc.all().find(o => o.name === 'Box001');
  app.setWorldPosition(box.id, 0, 123);
});
await page.waitForTimeout(900);
await page.reload({ waitUntil: 'networkidle' });
await page.waitForFunction(() => !!window.__cad);
await page.waitForTimeout(900);
results.persistence = await ev(() => {
  const app = window.__cad;
  const box = app.doc.all().find(o => o.name === 'Box001');
  return { count: app.doc.all().length, x: box ? box.transform.position[0] : null };
});

results.errors = errors;
console.log(JSON.stringify(results, null, 2));
await browser.close();
