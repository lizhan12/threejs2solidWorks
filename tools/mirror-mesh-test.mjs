import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1500, height: 900 } });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type()==='error' && !m.text().includes('404')) errors.push(m.text()); });
await page.goto('http://127.0.0.1:5173/?demo=1', { waitUntil: 'networkidle' });
await page.waitForFunction(() => !!window.__cad);
await page.waitForTimeout(700);
const res = await page.evaluate(() => {
  const app = window.__cad;
  app.loadDocument({ version:1, unit:'mm', up:'Y', objects:{}, rootIds:[], counter:0 });
  const a = app.doc.createSolid('box', {width:100,height:50,depth:30}, [0,25,0]);
  const b = app.doc.createSolid('box', {width:40,height:50,depth:30}, [30,25,0]);
  app.refreshAll(); app.select([a.id,b.id]); app.booleanSelection('subtract');
  const src = app.doc.all()[0];
  const srcMesh = src.geometry.mesh;
  const srcXs = [...srcMesh.positions.filter((_,i)=>i%3===0)].sort((p,q)=>p-q);
  const srcSumX = srcXs.reduce((s,x)=>s+x,0);
  app.select([src.id]);
  app.mirrorSelection(0);
  const copy = app.doc.all().find(o=>o.type==='mesh' && o.id!==src.id);
  const copyMesh = copy.geometry.mesh;
  const copyXs = [...copyMesh.positions.filter((_,i)=>i%3===0)].sort((p,q)=>p-q);
  const negSrcXs = srcXs.map(x=>-x).sort((p,q)=>p-q);
  let maxDiff = 0;
  for (let i=0;i<copyXs.length;i++) maxDiff = Math.max(maxDiff, Math.abs(copyXs[i]-negSrcXs[i]));
  const bboxSrc = app.objectRenderer.getWorldBox(src.id);
  const bboxCopy = app.objectRenderer.getWorldBox(copy.id);
  const vol = (obj) => {
    const node = app.objectRenderer.nodeFor(obj.id);
    const geo = node.geometry;
    const pos = geo.attributes.position.array; const idx = geo.index ? geo.index.array : null;
    let v=0; const tri = idx ? idx.length/3 : pos.length/9;
    for (let i=0;i<tri;i++) {
      const ia=idx?idx[i*3]*3:i*9, ib=idx?idx[i*3+1]*3:i*9+3, ic=idx?idx[i*3+2]*3:i*9+6;
      const ax=pos[ia],ay=pos[ia+1],az=pos[ia+2], bx=pos[ib],by=pos[ib+1],bz=pos[ib+2], cx=pos[ic],cy=pos[ic+1],cz=pos[ic+2];
      v += (ax*(by*cz-bz*cy) - ay*(bx*cz-bz*cx) + az*(bx*cy-by*cx))/6;
    }
    return Math.abs(v);
  };
  return {
    srcVolume: vol(src), copyVolume: vol(copy),
    srcBBox: [bboxSrc.min.toArray(), bboxSrc.max.toArray()],
    copyBBox: [bboxCopy.min.toArray(), bboxCopy.max.toArray()],
    srcSumX, copySumX: copyXs.reduce((s,x)=>s+x,0),
    maxPositionDiff: maxDiff,
    copyTransform: copy.transform,
    copyRendered: !!app.objectRenderer.nodeFor(copy.id),
  };
});
console.log(JSON.stringify({ res, errors }, null, 2));
await page.screenshot({ path: 'tools/shot-mirror-mesh.png' });
await browser.close();
