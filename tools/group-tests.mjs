import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1500, height: 900 } });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type() === 'error' && !m.text().includes('404')) errors.push(m.text()); });
await page.goto('http://127.0.0.1:5173/?demo=1', { waitUntil: 'networkidle' });
await page.waitForFunction(() => !!window.__cad);
await page.waitForTimeout(600);
const ev = (fn, arg) => page.evaluate(fn, arg);
const results = {};

// ---------- 嵌套组合 ----------
results.nested = await ev(() => {
  const app = window.__cad;
  app.loadDemoScene();
  const boxes = [];
  for (let i = 0; i < 4; i++) {
    const b = app.doc.createSolid('box', { width: 60, height: 40, depth: 40 }, [i * 150, 20, 0]);
    boxes.push(b.id);
  }
  app.refreshAll();
  const before = boxes.map(id => { const p = app.doc.worldPosition(id); return [p.x,p.y,p.z]; });

  app.select(boxes.slice(0, 2)); app.groupSelection();
  app.select(boxes.slice(2, 4)); app.groupSelection();
  const groups = app.doc.all().filter(o => o.type === 'group');
  app.select(groups.map(g => g.id)); app.groupSelection();
  const outer = app.doc.all().filter(o => o.type === 'group').find(g => g.children.some(c => app.doc.get(c)?.type === 'group'));
  const after = boxes.map(id => { const p = app.doc.worldPosition(id); return [p.x,p.y,p.z]; });
  return { before, after, groupCount: app.doc.all().filter(o => o.type === 'group').length, outerId: outer?.id, outerChildren: outer?.children.map(c => app.doc.get(c)?.type) };
});
results.nestedPreserved = JSON.stringify(results.nested.before) === JSON.stringify(results.nested.after);

if (results.nested.outerId) {
  results.enterNested = await ev((outerId) => {
    const app = window.__cad;
    app.enterGroup(outerId);
    const inner = app.doc.get(outerId).children[0];
    const innerBefore = app.doc.worldPosition(inner).toArray();
    const grandchild = app.doc.get(inner).children[0];
    const gcBefore = app.doc.worldPosition(grandchild).toArray();
    app.select([inner]);
    app.setWorldPosition(inner, 0, innerBefore[0] + 100);
    const gcAfter = app.doc.worldPosition(grandchild).toArray();
    return { context: app.getSnapshot().editContext, innerBefore, innerAfter: app.doc.worldPosition(inner).toArray(), gcBefore, gcAfter, delta: [gcAfter[0]-gcBefore[0], gcAfter[1]-gcBefore[1], gcAfter[2]-gcBefore[2]] };
  }, results.nested.outerId);
}

results.ungroupNested = await ev(() => {
  const app = window.__cad;
  app.ungroupSelection();
  return { roots: app.doc.roots().map(o => ({ type: o.type, name: o.name })), groups: app.doc.all().filter(o => o.type === 'group').length };
});

// ---------- 组合整体旋转 ----------
results.rotateGroup = await ev(() => {
  const app = window.__cad;
  app.loadDemoScene();
  const ids = app.doc.all().slice(0, 2).map(o => o.id);
  app.select(ids);
  app.groupSelection();
  const gid = app.getSnapshot().selection[0];
  const pivot = app.doc.worldPosition(gid).toArray();
  const before = ids.map(id => app.doc.worldPosition(id).toArray());
  const relBefore = before.map(p => [p[0]-pivot[0], p[1]-pivot[1], p[2]-pivot[2]]);
  app.setTransformField(gid, 'rotation', 1, Math.PI / 2);
  const after = ids.map(id => app.doc.worldPosition(id).toArray());
  const relAfter = after.map(p => [p[0]-pivot[0], p[1]-pivot[1], p[2]-pivot[2]]);
  return { pivot, relBefore, relAfter, lenBefore: relBefore.map(r => Math.hypot(...r)), lenAfter: relAfter.map(r => Math.hypot(...r)) };
});

// ---------- 圆柱 / 球体尺寸拖动 ----------
async function dragResize(name, faceOffset, dragWorld) {
  await ev((name) => {
    const app = window.__cad;
    app.loadDemoScene();
    const o = app.doc.all().find(x => x.name === name);
    app.select([o.id]);
    app.setTool('resize');
  }, name);
  await page.waitForTimeout(450);
  const pt = await ev(({ name, faceOffset, dragWorld }) => {
    const app = window.__cad;
    const o = app.doc.all().find(x => x.name === name);
    const cam = app.sceneManager.camera; cam.updateMatrixWorld();
    const rect = app.sceneManager.renderer.domElement.getBoundingClientRect();
    const center = app.doc.worldPosition(o.id);
    const V = center.clone();
    const start = V.clone().set(center.x+faceOffset[0], center.y+faceOffset[1], center.z+faceOffset[2]);
    const end = V.clone().set(center.x+faceOffset[0]+dragWorld[0], center.y+faceOffset[1]+dragWorld[1], center.z+faceOffset[2]+dragWorld[2]);
    const project = (v) => { const p = v.project(cam); return { x: rect.left+(p.x*.5+.5)*rect.width, y: rect.top+(-p.y*.5+.5)*rect.height }; };
    return { start: project(start), end: project(end), id: o.id };
  }, { name, faceOffset, dragWorld });
  await page.mouse.move(pt.start.x, pt.start.y);
  await page.mouse.down();
  await page.mouse.move(pt.end.x, pt.end.y, { steps: 12 });
  await page.mouse.up();
  await page.waitForTimeout(350);
  return ev((name) => {
    const app = window.__cad;
    const o = app.doc.all().find(x => x.name === name);
    const b = app.objectRenderer.getWorldBox(o.id);
    return { geo: o.geometry.parameters, pos: o.transform.position, min: b.min.toArray(), max: b.max.toArray(), undoLabel: app.getSnapshot().undoLabel };
  }, name);
}

results.cylinderX = await dragResize('Cylinder001', [30, 0, 0], [20, 0, 0]);
results.cylinderY = await dragResize('Cylinder001', [0, 40, 0], [0, 20, 0]);
results.sphereX = await dragResize('Sphere001', [35, 0, 0], [20, 0, 0]);
await page.screenshot({ path: 'tools/shot-sphere-resized.png' });

// ---------- 隐藏对象不可点选 ----------
results.hidden = await ev(() => {
  const app = window.__cad;
  app.loadDemoScene();
  const box = app.doc.all().find(o => o.name === 'Box001');
  app.toggleVisibility(box.id);
  return { visible: box.properties.visible, id: box.id };
});
const hiddenPt = await ev(() => {
  const app = window.__cad;
  const box = app.doc.all().find(o => o.name === 'Box001');
  const cam = app.sceneManager.camera; cam.updateMatrixWorld();
  const rect = app.sceneManager.renderer.domElement.getBoundingClientRect();
  const p = app.doc.worldPosition(box.id).clone().project(cam);
  return { x: rect.left+(p.x*.5+.5)*rect.width, y: rect.top+(-p.y*.5+.5)*rect.height };
});
await page.mouse.click(hiddenPt.x, hiddenPt.y);
await page.waitForTimeout(250);
results.hiddenSelect = await ev(() => window.__cad.getSnapshot().selection);

results.errors = errors;
console.log(JSON.stringify(results, null, 2));
await browser.close();
