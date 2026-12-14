import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1500, height: 900 } });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type()==='error' && !m.text().includes('404')) errors.push(m.text()); });
await page.goto('http://127.0.0.1:5173/?demo=1', { waitUntil: 'networkidle' });
await page.waitForFunction(() => !!window.__cad);
await page.waitForTimeout(600);
const results = {};

// 镜像单个对象
results.mirrorSingle = await page.evaluate(() => {
  const app = window.__cad;
  app.loadDocument({ version:1, unit:'mm', up:'Y', objects:{}, rootIds:[], counter:0 });
  const a = app.doc.createSolid('box', {width:100,height:50,depth:30}, [100,25,0]);
  app.refreshAll(); app.select([a.id]);
  app.mirrorSelection(0);
  const all = app.doc.all();
  const positions = all.map(o => ({ name:o.name, pos:o.transform.position, type:o.type }));
  const sel = app.getSnapshot().selection;
  return { count: all.length, positions, selected: sel.length, undo: app.getSnapshot().undoLabel };
});
await page.keyboard.press('Control+z');
await page.waitForTimeout(200);
results.mirrorSingle.undoCount = await page.evaluate(() => window.__cad.doc.all().length);

// 镜像组合（嵌套子对象逐个世界矩阵镜像）
results.mirrorGroup = await page.evaluate(() => {
  const app = window.__cad;
  app.loadDocument({ version:1, unit:'mm', up:'Y', objects:{}, rootIds:[], counter:0 });
  const a = app.doc.createSolid('box', {width:40,height:40,depth:40}, [10,20,0]);
  const b = app.doc.createSolid('box', {width:40,height:40,depth:40}, [30,20,0]);
  app.refreshAll();
  app.select([a.id,b.id]); app.groupSelection();
  const gid = app.getSnapshot().selection[0];
  app.mirrorSelection(0);
  const groups = app.doc.all().filter(o=>o.type==='group');
  const out = [];
  for (const g of groups) {
    for (const c of g.children) {
      const p = app.doc.worldPosition(c);
      out.push({ group: g.name, child: app.doc.get(c).name, x: p.x });
    }
  }
  return { groups: groups.length, children: out, groupCount: groups.length };
});

// 旋转对象镜像：Z 旋转 30° -> -30°
results.mirrorRotated = await page.evaluate(() => {
  const app = window.__cad;
  app.loadDocument({ version:1, unit:'mm', up:'Y', objects:{}, rootIds:[], counter:0 });
  const a = app.doc.createSolid('box', {width:100,height:50,depth:30}, [100,25,0]);
  a.transform.rotation = [0,0,Math.PI/6];
  app.refreshAll(); app.select([a.id]);
  app.mirrorSelection(0);
  const copies = app.doc.all().filter(o=>o.id!==a.id);
  return copies.map(o => ({ x: app.doc.worldPosition(o.id).x, rz: o.transform.rotation[2]*180/Math.PI }));
});

// 阵列
results.array = await page.evaluate(() => {
  const app = window.__cad;
  app.loadDocument({ version:1, unit:'mm', up:'Y', objects:{}, rootIds:[], counter:0 });
  const a = app.doc.createSolid('box', {width:100,height:50,depth:30}, [0,25,0]);
  app.refreshAll(); app.select([a.id]);
  app.arraySelection(0, 4, 150);
  const all = app.doc.all();
  return { count: all.length, xs: all.map(o=>o.transform.position[0]).sort((x,y)=>x-y), selected: app.getSnapshot().selection.length, undo: app.getSnapshot().undoLabel };
});
await page.keyboard.press('Control+z');
await page.waitForTimeout(200);
results.array.undoCount = await page.evaluate(() => window.__cad.doc.all().length);

// 阵列组
results.arrayGroup = await page.evaluate(() => {
  const app = window.__cad;
  app.loadDocument({ version:1, unit:'mm', up:'Y', objects:{}, rootIds:[], counter:0 });
  const a = app.doc.createSolid('box', {width:40,height:40,depth:40}, [0,20,0]);
  const b = app.doc.createSolid('box', {width:40,height:40,depth:40}, [80,20,0]);
  app.refreshAll(); app.select([a.id,b.id]); app.groupSelection();
  app.arraySelection(2, 3, 200);
  return { groups: app.doc.all().filter(o=>o.type==='group').length, objects: app.doc.all().length, selection: app.getSnapshot().selection.length, groupXZ: app.doc.all().filter(o=>o.type==='group').map(g => [g.transform.position[0], g.transform.position[2]]) };
});

results.errors = errors;
console.log(JSON.stringify(results, null, 2));
await page.screenshot({ path: 'tools/shot-mirror-array.png' });
await browser.close();
