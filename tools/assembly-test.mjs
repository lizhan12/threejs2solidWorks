import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1500, height: 900 } });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type()==='error' && !m.text().includes('404')) errors.push(m.text()); });
await page.goto('http://127.0.0.1:5173/?demo=1', { waitUntil: 'networkidle' });
await page.waitForFunction(() => !!window.__cad);
await page.waitForTimeout(700);
const results = await page.evaluate(() => {
  const app = window.__cad;
  const out = {};

  // 距离约束
  app.loadDocument({ version:1, unit:'mm', up:'Y', objects:{}, rootIds:[], counter:0, constraints:[] });
  let a = app.doc.createSolid('box', {width:40,height:40,depth:40}, [0,20,0]);
  let b = app.doc.createSolid('box', {width:40,height:40,depth:40}, [200,20,0]);
  app.refreshAll(); app.select([a.id,b.id]);
  app.addAssemblyConstraint('distance', 'x', 100);
  out.distanceInitial = { a: app.doc.worldPosition(a.id).x, b: app.doc.worldPosition(b.id).x, constraints: app.doc.constraints.length };

  // 移动 A，B 应跟着保持在 A+100
  app.select([a.id]);
  app.setWorldPosition(a.id, 0, 50);
  out.distanceAfterMoveA = { a: app.doc.worldPosition(a.id).x, b: app.doc.worldPosition(b.id).x };

  // 固定 B，再把 A 移回 0：求解器应把 A 拉回 B-100
  app.select([b.id]);
  app.addAssemblyConstraint('fixed');
  app.select([a.id]);
  app.setWorldPosition(a.id, 0, 0);
  out.fixedB = { a: app.doc.worldPosition(a.id).x, b: app.doc.worldPosition(b.id).x, fixed: app.doc.constraints.filter(c=>c.type==='fixed').length };

  // 重合
  app.loadDocument({ version:1, unit:'mm', up:'Y', objects:{}, rootIds:[], counter:0, constraints:[] });
  a = app.doc.createSolid('box', {width:40,height:40,depth:40}, [0,20,0]);
  b = app.doc.createSolid('box', {width:40,height:40,depth:40}, [200,60,80]);
  app.refreshAll(); app.select([a.id,b.id]); app.addAssemblyConstraint('coincident');
  out.coincident = { a: app.doc.worldPosition(a.id).toArray(), b: app.doc.worldPosition(b.id).toArray() };

  // 同轴：X/Z 对齐，Y 保持
  app.loadDocument({ version:1, unit:'mm', up:'Y', objects:{}, rootIds:[], counter:0, constraints:[] });
  a = app.doc.createSolid('cylinder', {radius:20,height:40}, [0,20,0]);
  b = app.doc.createSolid('cylinder', {radius:20,height:40}, [200,60,80]);
  app.refreshAll(); app.select([a.id,b.id]); app.addAssemblyConstraint('concentric');
  out.concentric = { a: app.doc.worldPosition(a.id).toArray(), b: app.doc.worldPosition(b.id).toArray() };

  // 撤销
  app.undo();
  out.undo = { constraints: app.doc.constraints.length, b: app.doc.worldPosition(b.id).toArray() };

  // 持久化：约束 + 位置
  app.redo();
  const json = app.exportJson();
  app.loadDocument(JSON.parse(json));
  const c = app.doc.all().filter(o=>o.type==='cylinder');
  out.persist = { constraints: app.doc.constraints.map(c=>c.type), positions: c.map(o=>app.doc.worldPosition(o.id).toArray()) };

  // 删除约束对象时清理约束
  app.select([c[0].id]);
  app.addAssemblyConstraint('fixed');
  app.select([c[0].id]);
  app.deleteSelection();
  out.cleanup = { constraints: app.doc.constraints.length, objects: app.doc.all().length };

  return out;
});
// UI: 选择两个对象后添加距离约束
const ui = await page.evaluate(() => {
  const app = window.__cad;
  app.loadDocument({ version:1, unit:'mm', up:'Y', objects:{}, rootIds:[], counter:0, constraints:[] });
  const a = app.doc.createSolid('box', {width:40,height:40,depth:40}, [0,20,0]);
  const b = app.doc.createSolid('box', {width:40,height:40,depth:40}, [200,20,0]);
  app.refreshAll(); app.select([a.id,b.id]);
  return { a:a.id, b:b.id };
});
await page.waitForTimeout(300);
const typeSelect = page.locator('.constraint-form select').first();
await typeSelect.selectOption('distance');
await page.waitForTimeout(150);
const axisSelect = page.locator('.constraint-form .constraint-axis select');
await axisSelect.selectOption('x');
const distInput = page.locator('.constraint-form .constraint-axis input');
await distInput.fill('80');
await page.locator('.constraint-form .small-btn.primary').click();
await page.waitForTimeout(400);
const uiResult = await page.evaluate(() => ({
  constraints: window.__cad.doc.constraints.map(c=>({type:c.type,axis:c.axis,value:c.value})),
  b: window.__cad.doc.worldPosition(window.__cad.doc.all()[1].id).toArray(),
  listRows: document.querySelectorAll('.constraint-row').length,
}));
console.log(JSON.stringify({ results, uiResult, errors }, null, 2));
await page.screenshot({ path: 'tools/shot-assembly.png' });
await browser.close();
