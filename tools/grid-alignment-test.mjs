import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type()==='error' && !m.text().includes('404')) errors.push(m.text()); });
await page.goto('http://127.0.0.1:5173/?demo=1', { waitUntil: 'networkidle' });
await page.waitForFunction(() => !!window.__cad);
await page.waitForTimeout(700);
const res = await page.evaluate(() => {
  const app=window.__cad; app.loadDemoScene();
  const sm=app.sceneManager;
  const coords=(grid)=>{
    const pos=grid.geometry.getAttribute('position');
    const xs=new Set(), zs=new Set();
    for(let i=0;i<pos.count;i++){ xs.add(+pos.getX(i).toFixed(4)); zs.add(+pos.getZ(i).toFixed(4)); }
    return {xs:[...xs].sort((a,b)=>a-b), zs:[...zs].sort((a,b)=>a-b)};
  };
  const minor=coords(sm.grid), major=coords(sm.gridMajor);
  const missingX=major.xs.filter(x=>!minor.xs.some(y=>Math.abs(y-x)<1e-3));
  const missingZ=major.zs.filter(z=>!minor.zs.some(y=>Math.abs(y-z)<1e-3));
  const gaps=(arr)=>arr.slice(1).map((v,i)=>+(v-arr[i]).toFixed(4));
  const mg=gaps(minor.xs);
  return {
    minorCells:sm.minorCells, majorCells:sm.majorCells, renderStep:sm.renderStep, majorStep:sm.majorStep, extent:sm.coverageExtent,
    majorStepDivisible: Math.abs(sm.majorStep/sm.renderStep - Math.round(sm.majorStep/sm.renderStep))<1e-9,
    coverageConsistent: Math.abs(sm.coverageExtent - sm.minorCells*sm.renderStep)<1e-6,
    majorCellsConsistent: Math.abs(sm.minorCells/sm.majorCells - Math.round(sm.majorStep/sm.renderStep))<1e-9,
    missingMajorLines: {x:missingX.length, z:missingZ.length},
    minorGapUniform: mg.length ? Math.max(...mg)-Math.min(...mg) : null,
    minorGapSample: mg.slice(0,5),
  };
});
// 放大网格截图
await page.evaluate(() => {
  const app=window.__cad; const sm=app.sceneManager;
  sm.setView('top');
  const t=sm.controls.target.clone(); sm.camera.position.set(t.x+80,t.y+900,t.z+120); sm.controls.update();
});
await page.waitForTimeout(400);
await page.screenshot({ path:'tools/shot-grid-aligned.png' });
res.errors=errors;
console.log(JSON.stringify(res,null,2));
await browser.close();
