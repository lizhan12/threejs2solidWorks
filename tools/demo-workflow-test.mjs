import { chromium } from 'playwright-core';
import path from 'node:path';

const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
const errors = [];
page.on('pageerror', e => errors.push('PAGEERROR ' + e.message));
page.on('console', m => { if (m.type()==='error' && !m.text().includes('404')) errors.push('CONSOLE ' + m.text()); });
page.on('dialog', d => d.accept());
await page.goto('http://127.0.0.1:5173/?demo=1', { waitUntil: 'networkidle' });
await page.waitForFunction(() => !!window.__cad);
await page.waitForFunction(() => { const a=window.__cad; const m=a.doc.all().find(o=>o.type==='model'); const n=m?a.objectRenderer.nodeFor(m.id):null; return !!m&&!!n&&n.children.length>0; }, null, {timeout:30000});
await page.waitForTimeout(800);

const result = { steps: [] };
const snap = async (name, extra = {}) => {
  await page.waitForTimeout(350);
  await page.screenshot({ path: `tools/demo-${name}.png` });
  result.steps.push({ step: name, ...extra });
};

// 1. 清空画布
await page.locator('.topbar .plain-btn', { hasText: '清空' }).click();
await page.waitForTimeout(700);
const cleared = await page.evaluate(() => ({ count: window.__cad.doc.all().length, status: window.__cad.getSnapshot().status }));
await snap('01-cleared', { cleared });

// 2. 导入两个不同格式的模型
const topInput = page.locator('.topbar input[type=file]');
await topInput.setInputFiles(path.resolve('node_modules/occt-import-js/test/testfiles/simple-basic-cube/cube.stp'));
await page.waitForFunction(() => window.__cad.doc.all().filter(o=>o.type==='model').length >= 1 &&
  window.__cad.doc.all().filter(o=>o.type==='model').every(m=>{const n=window.__cad.objectRenderer.nodeFor(m.id);return n&&n.children.length>0;}), null, {timeout:60000});
await page.waitForTimeout(600);

await topInput.setInputFiles(path.resolve('src/objects/nxtr.glb'));
await page.waitForFunction(() => window.__cad.doc.all().filter(o=>o.type==='model').length >= 2 &&
  window.__cad.doc.all().filter(o=>o.type==='model').every(m=>{const n=window.__cad.objectRenderer.nodeFor(m.id);return n&&n.children.length>0;}), null, {timeout:60000});
await page.waitForTimeout(800);
const imported = await page.evaluate(() => window.__cad.doc.all().filter(o=>o.type==='model').map(m => ({ name:m.name, size:m.model.sourceSize.map(v=>Math.round(v)), pos:m.transform.position.map(v=>Math.round(v)) })));
await snap('02-imported', { imported });

// 3. 添加基本体（长方体 / 圆柱 / 球）
await page.evaluate(() => {
  const app = window.__cad;
  app.addSolid('box');
  app.addSolid('cylinder');
  app.addSolid('sphere');
});
await page.waitForTimeout(500);
const primitives = await page.evaluate(() => window.__cad.doc.all().filter(o=>['box','cylinder','sphere'].includes(o.type)).map(o=>({ name:o.name, type:o.type, pos:o.transform.position })));
await snap('03-primitives', { primitives });

// 4. 移动 + 精确改尺寸（通过 API 模拟属性面板输入）
const ops = {};
ops.moveResize = await page.evaluate(() => {
  const app = window.__cad;
  const box = app.doc.all().find(o=>o.type==='box');
  app.select([box.id]);
  app.setWorldPosition(box.id, 0, 300);
  app.setGeometryParam(box.id, 'width', 160);
  app.setGeometryParam(box.id, 'fillet', 8);
  const b = app.objectRenderer.getWorldBox(box.id);
  return { name:box.name, pos:app.doc.worldPosition(box.id).toArray(), width:app.doc.get(box.id).geometry.parameters.width, fillet:app.doc.get(box.id).geometry.parameters.fillet, bbox:[b.min.toArray(),b.max.toArray()] };
});
await snap('04-move-resize', ops.moveResize);

// 5. 布尔并集：长方体 + 圆柱
ops.boolean = await page.evaluate(() => {
  const app = window.__cad;
  const box = app.doc.all().find(o=>o.type==='box');
  const cyl = app.doc.all().find(o=>o.type==='cylinder');
  if (!box || !cyl) return { skipped: true };
  app.setWorldPosition(cyl.id, 0, app.doc.worldPosition(box.id).x);
  app.setWorldPosition(cyl.id, 2, app.doc.worldPosition(box.id).z);
  app.select([box.id, cyl.id]);
  app.booleanSelection('union');
  const mesh = app.doc.all().find(o=>o.type==='mesh');
  return mesh ? { name:mesh.name, triangles:mesh.geometry.parameters.triangles, pos:mesh.transform.position, status:app.getSnapshot().status } : { failed:true };
});
await snap('05-boolean', ops.boolean);

// 6. 组合 + 对齐 + 分布
ops.groupAlign = await page.evaluate(() => {
  const app = window.__cad;
  const sphere = app.doc.all().find(o=>o.type==='sphere');
  const models = app.doc.all().filter(o=>o.type==='model');
  const ids = [sphere.id, ...models.map(m=>m.id)].filter(Boolean);
  app.select(ids);
  app.align('y', 'min');
  const mins = ids.map(id => app.objectRenderer.getWorldBox(id).min.y);
  app.groupSelection();
  const group = app.doc.all().find(o=>o.type==='group');
  return { alignedMinY: mins, spread: Math.max(...mins)-Math.min(...mins), group: group ? { name: group.name, children: group.children.length } : null };
});
await snap('06-group-align', ops.groupAlign);

// 7. 镜像 + 阵列
ops.mirrorArray = await page.evaluate(() => {
  const app = window.__cad;
  const mesh = app.doc.all().find(o=>o.type==='mesh');
  app.select([mesh.id]);
  app.mirrorSelection(0);
  const afterMirror = app.doc.all().filter(o=>o.type==='mesh').length;
  app.select([mesh.id]);
  app.arraySelection(2, 3, 200);
  const afterArray = app.doc.all().filter(o=>o.type==='mesh').length;
  return { afterMirror, afterArray, status: app.getSnapshot().status };
});
await snap('07-mirror-array', ops.mirrorArray);

// 8. 测量中心线
ops.measure = await page.evaluate(() => {
  const app = window.__cad;
  const meshes = app.doc.all().filter(o=>o.type==='mesh');
  if (meshes.length < 2) return { skipped: true };
  app.setTool('measure');
  app.setMeasureMode('centerline');
  app.setMeasureAxis('x');
  const boxes = meshes.slice(0,2).map(m => app.objectRenderer.getWorldBox(m.id));
  const centers = boxes.map(b => b.getCenter(new (app.sceneManager.controls.target.constructor)()));
  const cam = app.sceneManager.camera; cam.updateMatrixWorld();
  const rect = app.sceneManager.renderer.domElement.getBoundingClientRect();
  const project = (v) => { const p=v.clone().project(cam); return { x: rect.left+(p.x*.5+.5)*rect.width, y: rect.top+(-p.y*.5+.5)*rect.height }; };
  return { points: centers.map(project), labels: meshes.slice(0,2).map(m=>m.name) };
});
// 用真实点击测中心线
for (const pt of ops.measure.points ?? []) {
  await page.mouse.click(pt.x, pt.y);
  await page.waitForTimeout(250);
}
await page.waitForTimeout(400);
ops.measureResult = await page.evaluate(() => window.__cad.getSnapshot().measureResult);
await snap('08-measure', { measureResult: ops.measureResult ? { kind: ops.measureResult.kind, distance: ops.measureResult.perpendicular, along: ops.measureResult.along } : null });

// 9. 装配约束
ops.assembly = await page.evaluate(() => {
  const app = window.__cad;
  app.setTool('select');
  const meshes = app.doc.all().filter(o=>o.type==='mesh');
  if (meshes.length < 2) return { skipped: true };
  app.select([meshes[0].id, meshes[1].id]);
  app.addAssemblyConstraint('distance', 'x', 250);
  const a = app.doc.worldPosition(meshes[0].id).x;
  const b = app.doc.worldPosition(meshes[1].id).x;
  return { gap: +(b-a).toFixed(2), constraints: app.doc.constraints.map(c=>({type:c.type,axis:c.axis,value:c.value})) };
});
await snap('09-assembly', ops.assembly);

// 10. 撤销 / 重做
ops.undoRedo = await page.evaluate(() => {
  const app = window.__cad;
  const before = app.doc.all().length;
  app.undo();
  const afterUndo = app.doc.all().length;
  app.redo();
  const afterRedo = app.doc.all().length;
  return { before, afterUndo, afterRedo, undoLabel: app.getSnapshot().undoLabel };
});
await snap('10-undo-redo', ops.undoRedo);

// 11. 刷新持久化
await page.waitForTimeout(1200);
const beforeReload = await page.evaluate(() => ({ count: window.__cad.doc.all().length, models: window.__cad.doc.all().filter(o=>o.type==='model').length, constraints: window.__cad.doc.constraints.length }));
await page.reload({ waitUntil: 'networkidle' });
await page.waitForFunction(() => !!window.__cad);
await page.waitForFunction(() => {
  const a=window.__cad;
  const models=a.doc.all().filter(o=>o.type==='model');
  return models.length === 0 || models.every(m=>{const n=a.objectRenderer.nodeFor(m.id);return n&&n.children.length>0;});
}, null, {timeout:60000});
await page.waitForTimeout(1500);
const afterReload = await page.evaluate(() => ({ count: window.__cad.doc.all().length, models: window.__cad.doc.all().filter(o=>o.type==='model').length, constraints: window.__cad.doc.constraints.length }));
await snap('11-reload', { beforeReload, afterReload });

result.ops = ops;
result.errors = errors;
console.log(JSON.stringify(result, null, 2));
await browser.close();
