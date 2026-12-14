import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type()==='error' && !m.text().includes('404')) errors.push(m.text()); });
await page.goto('http://127.0.0.1:5173/?demo=1', { waitUntil: 'networkidle' });
await page.waitForFunction(() => !!window.__cad);
await page.waitForTimeout(700);
const results = await page.evaluate(() => {
  const app = window.__cad;
  const run = (op) => {
    app.loadDocument({ version:1, unit:'mm', up:'Y', objects:{}, rootIds:[], counter:0, constraints:[], modelSeedDone:true });
    // 演示场景中相距很远的球体与圆柱
    const sphere = app.doc.createSolid('sphere', { radius:35 }, [-170,35,0]);
    const cylinder = app.doc.createSolid('cylinder', { radius:30, height:80 }, [180,40,0]);
    app.refreshAll(); app.select([sphere.id, cylinder.id]); app.booleanSelection(op);
    const mesh = app.doc.all().find(o=>o.type==='mesh');
    if (!mesh) return { failed:true, status:app.getSnapshot().status };
    const node = app.objectRenderer.nodeFor(mesh.id);
    const geo = node.geometry; const ps=geo.attributes.position.array; const idx=geo.index?geo.index.array:null;
    let vol=0; const tri=idx?idx.length/3:ps.length/9;
    for(let i=0;i<tri;i++){const ia=idx?idx[i*3]*3:i*9,ib=idx?idx[i*3+1]*3:i*9+3,ic=idx?idx[i*3+2]*3:i*9+6;const ax=ps[ia],ay=ps[ia+1],az=ps[ia+2],bx=ps[ib],by=ps[ib+1],bz=ps[ib+2],cx=ps[ic],cy=ps[ic+1],cz=ps[ic+2];vol+=(ax*(by*cz-bz*cy)-ay*(bx*cz-bz*cx)+az*(bx*cy-by*cx))/6;}
    const b=app.objectRenderer.getWorldBox(mesh.id);
    app.select([mesh.id]); app.focusSelection();
    return { failed:false, name:mesh.name, triangles:mesh.geometry.parameters.triangles, volume:Math.abs(vol), bbox:[b.min.toArray(),b.max.toArray()], bboxCenter:b.getCenter(new (app.sceneManager.controls.target.constructor)()).toArray(), transform:mesh.transform.position, status:app.getSnapshot().status };
  };
  return { union: run('union'), subtract: run('subtract') };
});
const centerOk = ['union','subtract'].every(op => {
  const m = results[op];
  return !m.failed && m.transform.every((v,i)=>Math.abs(v-m.bboxCenter[i])<1e-6);
});
const union = results.union;
// 球 179k + 圆柱 226k 的并集应接近 405k；差集球减圆柱应明显小于球体积
const unionOk = !union.failed && union.volume > 380000;
const subtractOk = !results.subtract.failed && results.subtract.volume < union.volume;
if (!centerOk) errors.push('pivot mismatch');
if (!unionOk) errors.push('disjoint union volume unexpected');
if (!subtractOk) errors.push('subtract volume unexpected');
await page.screenshot({ path: 'tools/shot-boolean-display.png' });
console.log(JSON.stringify({ results, centerOk, unionOk, subtractOk, errors }, null, 2));
await browser.close();
