import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1500, height: 900 } });
page.on('pageerror', e => console.log('ERR', e.message));
await page.goto('http://127.0.0.1:5173/?demo=1', { waitUntil: 'networkidle' });
await page.waitForFunction(() => !!window.__cad);
await page.waitForTimeout(500);
const info = await page.evaluate(() => {
  const app = window.__cad;
  app.loadDemoScene();
  const box = app.doc.all()[0];
  app.select([box.id]);
  app.setTool('translate');
  const cam = app.sceneManager.camera; cam.updateMatrixWorld();
  const rect = app.sceneManager.renderer.domElement.getBoundingClientRect();
  const c = app.doc.worldPosition(box.id);
  const project = v => { const p=v.clone().project(cam); return {x: rect.left+(p.x*.5+.5)*rect.width, y: rect.top+(-p.y*.5+.5)*rect.height}; };
  return { c: project(c), xd: project(c.clone().add({x:100,y:0,z:0})) };
});
const c=info.c, xd=info.xd; const len=Math.hypot(xd.x-c.x,xd.y-c.y), ux=(xd.x-c.x)/len, uy=(xd.y-c.y)/len;
let h=null;
for(let t=12;t<=140;t+=4){const x=c.x+ux*t,y=c.y+uy*t;await page.mouse.move(x,y);await page.waitForTimeout(20);if(await page.evaluate(()=>window.__cad.transformControls.axis)==='X'){h={x,y};break;}}
if(h){
  await page.mouse.move(h.x,h.y); await page.mouse.down();
  await page.mouse.move(h.x+ux*90,h.y+uy*90,{steps:12});
  await page.waitForTimeout(300);
  console.log(await page.evaluate(()=>({snap: window.__cad.getSnapshot().snapType, status: window.__cad.getSnapshot().status, pos: window.__cad.doc.all()[0].transform.position})));
  await page.screenshot({path:'tools/shot-snap-drag.png'});
  await page.mouse.up();
}
await browser.close();
