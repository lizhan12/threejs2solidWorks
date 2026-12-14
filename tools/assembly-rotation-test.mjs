import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type()==='error' && !m.text().includes('404')) errors.push(m.text()); });
await page.goto('http://127.0.0.1:5173/?demo=1', { waitUntil: 'networkidle' });
await page.waitForFunction(() => !!window.__cad);
await page.waitForTimeout(800);
const results = await page.evaluate(() => {
  const app = window.__cad;
  const out = {};
  const load = () => {
    app.loadDocument({ version:1, unit:'mm', up:'Y', objects:{}, rootIds:[], counter:0, constraints:[], modelSeedDone:true });
  };
  const mk = (x) => app.doc.createSolid('box', {width:40,height:40,depth:40}, [x,20,0]);
  const deg = (r) => +(r*180/Math.PI).toFixed(2);

  // 平行
  load();
  let a = mk(0), b = mk(200);
  a.transform.rotation = [0,0,Math.PI/6];
  app.refreshAll(); app.select([a.id,b.id]);
  app.addAssemblyConstraint('parallel');
  out.parallel = { a: app.doc.get(a.id).transform.rotation.map(deg), b: app.doc.get(b.id).transform.rotation.map(deg) };

  // 垂直（绕 Y 90°）
  load();
  a = mk(0); b = mk(200);
  app.refreshAll(); app.select([a.id,b.id]);
  app.addAssemblyConstraint('perpendicular','y');
  out.perpendicular = { a: app.doc.get(a.id).transform.rotation.map(deg), b: app.doc.get(b.id).transform.rotation.map(deg) };

  // 角度 30° 绕 Y
  load();
  a = mk(0); b = mk(200);
  app.refreshAll(); app.select([a.id,b.id]);
  app.addAssemblyConstraint('angle','y',30);
  out.angle = { a: app.doc.get(a.id).transform.rotation.map(deg), b: app.doc.get(b.id).transform.rotation.map(deg), constraint: app.doc.constraints[0] };

  // 固定 B，角度 45° 约束应把 A 旋转到 -45°
  load();
  a = mk(0); b = mk(200);
  app.refreshAll();
  app.select([b.id]);
  app.addAssemblyConstraint('fixed');
  app.select([a.id,b.id]);
  app.addAssemblyConstraint('angle','y',45);
  out.fixedB = { a: app.doc.get(a.id).transform.rotation.map(deg), b: app.doc.get(b.id).transform.rotation.map(deg) };

  // 撤销角度约束（包括求解结果）
  app.undo();
  out.undo = { constraints: app.doc.constraints.map(c=>c.type), a: app.doc.get(a.id).transform.rotation.map(deg), b: app.doc.get(b.id).transform.rotation.map(deg) };
  return out;
});
// UI 添加角度约束
await page.evaluate(() => {
  const app = window.__cad;
  app.loadDocument({ version:1, unit:'mm', up:'Y', objects:{}, rootIds:[], counter:0, constraints:[], modelSeedDone:true });
  const a = app.doc.createSolid('box', {width:40,height:40,depth:40}, [0,20,0]);
  const b = app.doc.createSolid('box', {width:40,height:40,depth:40}, [150,20,0]);
  app.refreshAll(); app.select([a.id,b.id]);
});
await page.waitForTimeout(300);
const typeSelect = page.locator('.constraint-form select').first();
await typeSelect.selectOption('angle');
await page.waitForTimeout(150);
const axisSelect = page.locator('.constraint-form .constraint-axis select');
await axisSelect.selectOption('y');
const valInput = page.locator('.constraint-form .constraint-axis input');
await valInput.fill('30');
await page.locator('.constraint-form .small-btn.primary').click();
await page.waitForTimeout(500);
results.ui = await page.evaluate(() => {
  const app = window.__cad;
  return { constraints: app.doc.constraints.map(c=>({type:c.type,axis:c.axis,value:c.value})), rotations: app.doc.all().map(o=>o.transform.rotation.map(r=>+(r*180/Math.PI).toFixed(1))), rows: [...document.querySelectorAll('.constraint-row')].map(e=>e.textContent) };
});
results.errors = errors;
console.log(JSON.stringify(results, null, 2));
await browser.close();
