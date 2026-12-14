import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1500, height: 900 } });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type() === 'error' && !m.text().includes('404')) errors.push(m.text()); });
await page.goto('http://127.0.0.1:5173/?demo=1', { waitUntil: 'networkidle' });
await page.waitForFunction(() => !!window.__cad);
await page.waitForTimeout(700);

const info = await page.evaluate(() => {
  const app = window.__cad;
  const box = app.doc.all().find(o => o.name === 'Box001');
  app.select([box.id]);
  app.setTool('translate');
  const cam = app.sceneManager.camera;
  cam.updateMatrixWorld();
  const canvas = app.sceneManager.renderer.domElement;
  const rect = canvas.getBoundingClientRect();
  const project = (v) => {
    const p = v.clone().project(cam);
    return { x: rect.left + (p.x*0.5+0.5)*rect.width, y: rect.top + (-p.y*0.5+0.5)*rect.height };
  };
  const center = app.doc.worldPosition(box.id);
  return {
    boxId: box.id,
    center: center.toArray(),
    screenCenter: project(center),
    xDir: project(center.clone().add({x: 100, y: 0, z: 0})),
    screenX: rect.left, screenY: rect.top, w: rect.width, h: rect.height,
    tcObject: !!app.transformControls.object,
  };
});
console.log('INFO', JSON.stringify(info));

const c = info.screenCenter;
const dx = info.xDir.x - c.x, dy = info.xDir.y - c.y;
const len = Math.hypot(dx, dy);
const ux = dx / len, uy = dy / len;

// 沿 X 轴屏幕方向扫描，找到 TC 的 X 轴手柄
let found = null;
for (let t = 12; t <= 120; t += 4) {
  const x = c.x + ux * t, y = c.y + uy * t;
  await page.mouse.move(x, y);
  await page.waitForTimeout(30);
  const axis = await page.evaluate(() => window.__cad.transformControls.axis);
  if (axis === 'X') { found = { x, y, t }; break; }
}
console.log('X AXIS HOVER:', JSON.stringify(found));

let afterMove = null;
if (found) {
  await page.mouse.move(found.x, found.y);
  await page.mouse.down();
  await page.waitForTimeout(60);
  await page.mouse.move(found.x + ux * 60, found.y + uy * 60, { steps: 10 });
  await page.waitForTimeout(150);
  afterMove = await page.evaluate(() => {
    const app = window.__cad;
    const o = app.doc.all().find(x => x.name === 'Box001');
    return { pos: o.transform.position, status: app.getSnapshot().status, snap: app.getSnapshot().snapType, dragging: app.transformControls.dragging };
  });
  await page.mouse.up();
  await page.waitForTimeout(250);
  afterMove.afterUp = await page.evaluate(() => {
    const app = window.__cad;
    const o = app.doc.all().find(x => x.name === 'Box001');
    return { pos: o.transform.position, canUndo: app.getSnapshot().canUndo, undoLabel: app.getSnapshot().undoLabel };
  });
}
console.log('AFTER X DRAG', JSON.stringify(afterMove));
await page.screenshot({ path: 'tools/shot-moved.png' });

// 撤销移动
await page.keyboard.press('Control+z');
await page.waitForTimeout(300);
const undone = await page.evaluate(() => {
  const o = window.__cad.doc.all().find(x => x.name === 'Box001');
  return o.transform.position;
});
console.log('AFTER UNDO POS', JSON.stringify(undone));

// 框选测试：拖拽空白区域框住球体
const sel = await page.evaluate(() => {
  const app = window.__cad;
  app.select([]);
  const cam = app.sceneManager.camera;
  cam.updateMatrixWorld();
  const canvas = app.sceneManager.renderer.domElement;
  const rect = canvas.getBoundingClientRect();
  const sphere = app.doc.all().find(o => o.name === 'Sphere001');
  const b = app.objectRenderer.getWorldBox(sphere.id);
  const pts = [];
  for (const x of [b.min.x, b.max.x]) for (const y of [b.min.y, b.max.y]) for (const z of [b.min.z, b.max.z]) {
    const p = new (app.sceneManager.controls.target.constructor)(x, y, z).project(cam);
    pts.push({ x: rect.left + (p.x*0.5+0.5)*rect.width, y: rect.top + (-p.y*0.5+0.5)*rect.height });
  }
  return {
    sphereId: sphere.id,
    left: Math.min(...pts.map(p=>p.x)) - 12,
    right: Math.max(...pts.map(p=>p.x)) + 12,
    top: Math.min(...pts.map(p=>p.y)) - 12,
    bottom: Math.max(...pts.map(p=>p.y)) + 12,
  };
});
await page.mouse.move(sel.left, sel.top);
await page.mouse.down();
await page.mouse.move(sel.right, sel.bottom, { steps: 10 });
await page.mouse.up();
await page.waitForTimeout(300);
const boxSel = await page.evaluate(() => window.__cad.getSnapshot().selection);
console.log('BOX SELECT', JSON.stringify({ expected: sel.sphereId, got: boxSel }));

// 组合并进入组
const groupTest = await page.evaluate(() => {
  const app = window.__cad;
  const ids = app.doc.all().filter(o => o.type !== 'group').slice(0, 2).map(o => o.id);
  app.select(ids);
  app.groupSelection();
  const g = app.doc.all().find(o => o.type === 'group');
  return g ? { groupId: g.id, children: g.children.map(id => app.doc.get(id).name) } : null;
});
console.log('GROUP CREATED', JSON.stringify(groupTest));
if (groupTest) {
  // 双击组内一个子对象，进入组合
  const childCenter = await page.evaluate((gid) => {
    const app = window.__cad;
    const g = app.doc.get(gid);
    const child = app.doc.get(g.children[0]);
    const cam = app.sceneManager.camera; cam.updateMatrixWorld();
    const rect = app.sceneManager.renderer.domElement.getBoundingClientRect();
    const p = app.doc.worldPosition(child.id).clone().project(cam);
    return { id: child.id, x: rect.left + (p.x*0.5+0.5)*rect.width, y: rect.top + (-p.y*0.5+0.5)*rect.height };
  }, groupTest.groupId);
  await page.mouse.dblclick(childCenter.x, childCenter.y);
  await page.waitForTimeout(400);
  const entered = await page.evaluate(() => ({
    context: window.__cad.getSnapshot().editContext,
    selection: window.__cad.getSnapshot().selection,
  }));
  console.log('ENTER GROUP', JSON.stringify(entered));
  await page.screenshot({ path: 'tools/shot-enter-group.png' });
}

console.log('ERRORS', JSON.stringify(errors));
await browser.close();
