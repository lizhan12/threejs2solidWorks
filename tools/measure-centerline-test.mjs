import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type()==='error' && !m.text().includes('404')) errors.push(m.text()); });
await page.goto('http://127.0.0.1:5173/?demo=1', { waitUntil: 'networkidle' });
await page.waitForFunction(() => !!window.__cad);
await page.waitForTimeout(700);
const results = {};
const setup = await page.evaluate(() => {
  const app = window.__cad;
  app.loadDocument({ version:1, unit:'mm', up:'Y', objects:{}, rootIds:[], counter:0, constraints:[], modelSeedDone:true });
  const a = app.doc.createSolid('box', {width:40,height:40,depth:40}, [0,20,0]);
  const b = app.doc.createSolid('box', {width:40,height:40,depth:40}, [100,20,50]);
  app.refreshAll(); app.setTool('measure'); app.setMeasureMode('centerline'); app.setMeasureAxis('z');
  const cam=app.sceneManager.camera; cam.updateMatrixWorld();
  const rect=app.sceneManager.renderer.domElement.getBoundingClientRect();
  const proj=(id)=>{const p=app.doc.worldPosition(id).project(cam);return{x:rect.left+(p.x*.5+.5)*rect.width,y:rect.top+(-p.y*.5+.5)*rect.height};};
  return { a: proj(a.id), b: proj(b.id), aId:a.id, bId:b.id };
});
await page.mouse.click(setup.a.x, setup.a.y);
await page.waitForTimeout(300);
results.first = await page.evaluate(() => ({ targets: window.__cad.getSnapshot().measureTargets, mode: window.__cad.getSnapshot().measureMode, axis: window.__cad.getSnapshot().measureAxis }));
await page.mouse.click(setup.b.x, setup.b.y);
await page.waitForTimeout(400);
results.centerline = await page.evaluate(() => {
  const s=window.__cad.getSnapshot();
  return { targets:s.measureTargets, result:s.measureResult, overlayVisible: window.__cad.measureOverlay.root.visible, overlayChildren: window.__cad.measureOverlay.root.children.length, label: document.querySelector('.measure-label')?.textContent, status:s.status };
});
await page.screenshot({ path:'tools/shot-measure-centerline.png' });
// 点 + 中心线：清除后先取 A 表面点，再切中心线取 B 的 X 中心线
await page.evaluate(() => { window.__cad.clearMeasure(); window.__cad.setMeasureMode('surface'); window.__cad.emit && window.__cad.emit(); });
await page.waitForTimeout(200);
const facePt = await page.evaluate(({aId}) => {
  const app=window.__cad; const cam=app.sceneManager.camera; cam.updateMatrixWorld();
  const rect=app.sceneManager.renderer.domElement.getBoundingClientRect();
  const p=app.doc.worldPosition(aId).clone().add({x:20,y:0,z:0}).project(cam);
  return {x:rect.left+(p.x*.5+.5)*rect.width,y:rect.top+(-p.y*.5+.5)*rect.height};
}, setup);
await page.mouse.click(facePt.x, facePt.y);
await page.waitForTimeout(250);
await page.evaluate(() => { window.__cad.setMeasureMode('centerline'); window.__cad.setMeasureAxis('x'); });
await page.waitForTimeout(200);
await page.mouse.click(setup.b.x, setup.b.y);
await page.waitForTimeout(400);
results.pointLine = await page.evaluate(() => ({ targets:window.__cad.getSnapshot().measureTargets, result:window.__cad.getSnapshot().measureResult, status:window.__cad.getSnapshot().status }));
// UI 模式/轴向
results.ui = await page.evaluate(() => ({ modeButtons: [...document.querySelectorAll('.prop-section .small-btn')].map(e=>e.textContent?.trim()).filter(t=>t==='表面点'||t==='中心线'), axisButtons: [...document.querySelectorAll('.segmented button')].map(e=>e.textContent?.trim()) }));
results.errors = errors;
console.log(JSON.stringify(results, null, 2));
await browser.close();
