import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1500, height: 900 } });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type()==='error' && !m.text().includes('404')) errors.push(m.text()); });
await page.goto('http://127.0.0.1:5173/?demo=1', { waitUntil: 'networkidle' });
await page.waitForFunction(() => !!window.__cad);
await page.waitForTimeout(700);
const setup = await page.evaluate(() => {
  const app = window.__cad;
  app.loadDocument({ version:1, unit:'mm', up:'Y', objects:{}, rootIds:[], counter:0 });
  const box = app.doc.createSolid('box', {width:100,height:50,depth:30}, [0,25,0]);
  box.transform.rotation = [0, Math.PI/4, 0];
  app.refreshAll(); app.select([box.id]);
  const node = app.objectRenderer.nodeFor(box.id); node.updateWorldMatrix(true,true);
  const cam = app.sceneManager.camera; cam.updateMatrixWorld();
  const rect = app.sceneManager.renderer.domElement.getBoundingClientRect();
  const V = new (app.sceneManager.controls.target.constructor)(0,0,0);
  const proj = (local) => { const w = V.clone().set(local[0],local[1],local[2]).applyMatrix4(node.matrixWorld); const p = w.project(cam); return { x: rect.left+(p.x*.5+.5)*rect.width, y: rect.top+(-p.y*.5+.5)*rect.height }; };
  return { id: box.id, face: proj([0,0,15]), edge: proj([0,25,15]), vertex: proj([50,25,15]) };
});
async function clickAt(mode, pt) {
  await page.evaluate(({id, mode}) => { const app = window.__cad; app.select([id]); app.setElementMode(mode); }, { id: setup.id, mode });
  await page.mouse.click(pt.x, pt.y);
  await page.waitForTimeout(250);
  return page.evaluate(() => window.__cad.getSnapshot().elementInfo);
}
const face = await clickAt('face', setup.face);
const edge = await clickAt('edge', setup.edge);
const vertex = await clickAt('vertex', setup.vertex);
console.log(JSON.stringify({ face, edge, vertex, errors }, null, 2));
await page.screenshot({ path: 'tools/shot-subelement-rotated.png' });
await browser.close();
