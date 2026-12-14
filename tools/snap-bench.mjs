import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1500, height: 900 } });
page.on('pageerror', e => console.log('ERR', e.message));
await page.goto('http://127.0.0.1:5173/?demo=1', { waitUntil: 'networkidle' });
await page.waitForFunction(() => !!window.__cad);
await page.waitForTimeout(500);
for (const count of [25, 100, 300]) {
  const res = await page.evaluate((count) => {
    const app = window.__cad;
    app.loadDocument({ version:1, unit:'mm', up:'Y', objects:{}, rootIds:[], counter:0 });
    const cols = 10;
    for (let i = 0; i < count; i++) {
      const x = (i % cols) * 140 - 600;
      const z = Math.floor(i / cols) * 120 - 600;
      app.doc.createSolid('box', { width: 100, height: 50, depth: 30 }, [x, 25, z]);
    }
    app.refreshAll();
    const moving = app.doc.all()[31] ?? app.doc.all()[0];
    app.select([moving.id]);
    app.snapEngine.beginDrag([moving.id]);
    const box = app.objectRenderer.getWorldBox(moving.id);
    const center = app.doc.worldPosition(moving.id);
    const quat = app.doc.worldQuaternion(moving.id);
    const opts = { gridStep: 10, pixelThreshold: 12, enabled: true };
    // 预热
    for (let i = 0; i < 5; i++) app.snapEngine.findSnap(center, {x:480,y:400}, opts, { quaternion: quat, mask: [true,false,false] }, box);
    const t0 = performance.now();
    const N = 200;
    for (let i = 0; i < N; i++) {
      app.snapEngine.findSnap(center, {x:480,y:400}, opts, { quaternion: quat, mask: [true,false,false] }, box);
    }
    const dt = performance.now() - t0;
    app.snapEngine.endDrag();
    return { count, msPerCall: +(dt / N).toFixed(3), candidates: app.snapEngine.candidates?.length ?? null };
  }, count);
  console.log(JSON.stringify(res));
}
await browser.close();
