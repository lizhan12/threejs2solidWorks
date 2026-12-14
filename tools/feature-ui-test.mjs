import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1500, height: 900 } });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type()==='error' && !m.text().includes('404')) errors.push(m.text()); });
await page.goto('http://127.0.0.1:5173/?demo=1', { waitUntil: 'networkidle' });
await page.waitForFunction(() => !!window.__cad);
await page.waitForTimeout(700);
const results = {};

// 布尔并集按钮
await page.evaluate(() => {
  const app = window.__cad;
  app.loadDocument({ version:1, unit:'mm', up:'Y', objects:{}, rootIds:[], counter:0 });
  const a = app.doc.createSolid('box', {width:100,height:50,depth:30}, [0,25,0]);
  const b = app.doc.createSolid('box', {width:100,height:50,depth:30}, [50,25,0]);
  app.refreshAll();
  app.select([a.id,b.id]);
});
await page.waitForTimeout(300);
await page.locator('.tool-btn', { hasText: '并集' }).first().click();
await page.waitForTimeout(500);
results.booleanButton = await page.evaluate(() => ({ count: window.__cad.doc.all().length, types: window.__cad.doc.all().map(o=>o.type), status: window.__cad.getSnapshot().status }));

// 阵列 UI
await page.evaluate(() => {
  const app = window.__cad;
  app.loadDemoScene();
  const box = app.doc.all()[0];
  app.select([box.id]);
});
await page.waitForTimeout(300);
const arrayInputs = page.locator('.array-form input');
await arrayInputs.nth(0).fill('4');
await arrayInputs.nth(1).fill('150');
await page.locator('.array-form .small-btn').click();
await page.waitForTimeout(400);
results.arrayUI = await page.evaluate(() => ({ count: window.__cad.doc.all().length, xs: window.__cad.doc.all().map(o=>o.transform.position[0]).sort((a,b)=>a-b), status: window.__cad.getSnapshot().status }));

// 圆角 UI
await page.evaluate(() => {
  const app = window.__cad;
  app.loadDemoScene();
  const box = app.doc.all()[0];
  app.select([box.id]);
});
await page.waitForTimeout(300);
const filletInput = page.locator('.param-row', { hasText: '圆角半径' }).locator('input');
await filletInput.fill('10');
await filletInput.press('Enter');
await page.waitForTimeout(400);
results.filletUI = await page.evaluate(() => {
  const app = window.__cad;
  const box = app.doc.all().find(o=>o.name==='Box001');
  const node = app.objectRenderer.nodeFor(box.id);
  return { fillet: box.geometry.parameters.fillet, geometry: node.geometry.type, verts: node.geometry.attributes.position.count };
});

// 镜像 UI
await page.evaluate(() => {
  const app = window.__cad;
  app.loadDemoScene();
  const box = app.doc.all()[0];
  app.setWorldPosition(box.id, 0, 100);
  app.select([box.id]);
});
await page.waitForTimeout(300);
const mirrorSelect = page.locator('.mini-select', { hasText: '镜像…' });
await mirrorSelect.selectOption('0');
await page.waitForTimeout(400);
results.mirrorUI = await page.evaluate(() => ({ count: window.__cad.doc.all().length, xs: window.__cad.doc.all().map(o=>o.transform.position[0]).sort((a,b)=>a-b) }));

// 子元素按钮 + 面点击
await page.evaluate(() => {
  const app = window.__cad;
  app.loadDemoScene();
  app.select([app.doc.all()[0].id]);
});
await page.waitForTimeout(300);
await page.locator('.chip-btn', { hasText: '面' }).first().click();
await page.waitForTimeout(200);
const facePt = await page.evaluate(() => {
  const app = window.__cad;
  const box = app.doc.all()[0];
  const cam = app.sceneManager.camera; cam.updateMatrixWorld();
  const rect = app.sceneManager.renderer.domElement.getBoundingClientRect();
  const p = app.doc.worldPosition(box.id).clone().add({x:0,y:0,z:15}).project(cam);
  return { x: rect.left+(p.x*.5+.5)*rect.width, y: rect.top+(-p.y*.5+.5)*rect.height };
});
await page.mouse.click(facePt.x, facePt.y);
await page.waitForTimeout(300);
results.subElementUI = await page.evaluate(() => ({ mode: window.__cad.getSnapshot().elementMode, info: window.__cad.getSnapshot().elementInfo }));

results.errors = errors;
console.log(JSON.stringify(results, null, 2));
await page.screenshot({ path: 'tools/shot-features-ui.png' });
await browser.close();
