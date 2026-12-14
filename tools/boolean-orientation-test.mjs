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
  const app = window.__cad;
  app.loadDocument({ version:1, unit:'mm', up:'Y', objects:{}, rootIds:[], counter:0, constraints:[], modelSeedDone:true });
  // 40mm 立方体，先构造外向索引，再反转成“反面”网格
  const corners = [
    [-20,-20,-20],[20,-20,-20],[20,20,-20],[-20,20,-20],
    [-20,-20,20],[20,-20,20],[20,20,20],[-20,20,20],
  ];
  const positions = corners.flat();
  const outward = [
    4,5,6, 4,6,7,
    1,0,3, 1,3,2,
    0,4,7, 0,7,3,
    5,1,2, 5,2,6,
    7,6,2, 7,2,3,
    0,1,5, 0,5,4,
  ];
  // 反转每个三角形的绕序
  const inverted = [];
  for (let i=0;i<outward.length;i+=3) inverted.push(outward[i], outward[i+2], outward[i+1]);
  const mesh = app.doc.createMesh(
    { type:'mesh', parameters:{triangles:12, vertices:8, meshRevision:1}, mesh:{positions, normals:[], index:inverted} },
    'InvertedBox',
    [0,20,0],
  );
  const box = app.doc.createSolid('box', {width:40,height:40,depth:40}, [20,20,0]);
  app.refreshAll(); app.select([mesh.id, box.id]);
  app.booleanSelection('union');
  const result = app.doc.all().find(o=>o.type==='mesh');
  if (!result) return { failed:true, status:app.getSnapshot().status };
  const node = app.objectRenderer.nodeFor(result.id);
  const geo = node.geometry; const ps = geo.attributes.position.array; const idx = geo.index ? geo.index.array : null;
  let vol=0; const tri = idx ? idx.length/3 : ps.length/9;
  for (let i=0;i<tri;i++) {
    const ia=idx?idx[i*3]*3:i*9, ib=idx?idx[i*3+1]*3:i*9+3, ic=idx?idx[i*3+2]*3:i*9+6;
    const ax=ps[ia],ay=ps[ia+1],az=ps[ia+2],bx=ps[ib],by=ps[ib+1],bz=ps[ib+2],cx=ps[ic],cy=ps[ic+1],cz=ps[ic+2];
    vol += (ax*(by*cz-bz*cy) - ay*(bx*cz-bz*cx) + az*(bx*cy-by*cx))/6;
  }
  const b = app.objectRenderer.getWorldBox(result.id);
  return { name:result.name, volume:Math.abs(vol), bbox:[b.min.toArray(),b.max.toArray()], position:result.transform.position, status:app.getSnapshot().status };
});
console.log(JSON.stringify({ res, errors }, null, 2));
await browser.close();
