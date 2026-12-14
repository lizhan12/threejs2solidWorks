import { chromium } from 'playwright-core';
import path from 'node:path';
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
const errors=[];
page.on('pageerror', e=>errors.push(e.message));
page.on('console', m=>{ if(m.type()==='error' && !m.text().includes('404')) errors.push(m.text()); });
await page.goto('http://127.0.0.1:5173/?demo=1', { waitUntil: 'networkidle' });
await page.waitForFunction(() => !!window.__cad);
await page.waitForFunction(() => {
  const a=window.__cad; const m=a.doc.all().find(o=>o.type==='model');
  const n=m?a.objectRenderer.nodeFor(m.id):null; return !!m&&!!n&&n.children.length>0;
}, null, {timeout:30000});
await page.waitForTimeout(500);

const tri = () => page.evaluate(() => {
  const a=window.__cad; const m=a.doc.all().find(o=>o.type==='model');
  let t=0; a.objectRenderer.nodeFor(m.id).traverse(o=>{ if(o.isMesh){const g=o.geometry;t+=(g.index?g.index.count:g.attributes.position.count)/3;}});
  return { tris:t, ratio:m.model.simplifyRatio ?? 1 };
});
const t0 = await tri();

// 通过属性面板下拉切换 25%
await page.locator('.tree-row', { hasText: 'NXTR' }).first().click();
await page.waitForTimeout(400);
const select = page.locator('.model-properties select');
await select.selectOption('0.25');
await page.waitForTimeout(4000);
const t1 = await tri();
const badge = await page.locator('.tree-row', { hasText: 'NXTR' }).first().locator('.tree-count').textContent().catch(()=>null);

// 顶部导入 STEP
const topInput = page.locator('.topbar input[type=file]');
await topInput.setInputFiles(path.resolve('node_modules/occt-import-js/test/testfiles/cube-10x10mm/Cube 10x10.stp'));
await page.waitForFunction(() => {
  const a=window.__cad;
  return a.doc.all().filter(o=>o.type==='model').length>=2 &&
    a.doc.all().filter(o=>o.type==='model').every(m=>{const n=a.objectRenderer.nodeFor(m.id);return n&&n.children.length>0;});
}, null, {timeout:60000});
await page.waitForTimeout(600);
const stepState = await page.evaluate(() => {
  const a=window.__cad; const models=a.doc.all().filter(o=>o.type==='model');
  const last=models[models.length-1];
  return { name:last.name, size:last.model.sourceSize.map(v=>Math.round(v*10)/10), unit:last.model.sourceId, selected:a.getSnapshot().selection.includes(last.id), status:a.getSnapshot().status };
});
// 顶部导入 GLB
await topInput.setInputFiles(path.resolve('src/objects/nxtr.glb'));
await page.waitForFunction(() => window.__cad.doc.all().filter(o=>o.type==='model').length>=3, null, {timeout:60000});
await page.waitForTimeout(3000);
const glbState = await page.evaluate(() => {
  const a=window.__cad; const models=a.doc.all().filter(o=>o.type==='model');
  const last=models[models.length-1];
  return { name:last.name, width:Math.round(last.model.sourceSize[0]), status:a.getSnapshot().status };
});
await page.screenshot({ path:'tools/shot-ui-model-flow.png' });
console.log(JSON.stringify({ t0, t1, badge, stepState, glbState, errors }, null, 2));
await browser.close();
