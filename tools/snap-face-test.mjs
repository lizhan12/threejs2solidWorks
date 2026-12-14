import { chromium } from 'playwright-core';

const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 1500, height: 900 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => {
  if (m.type() === 'error' && !m.text().includes('404')) errors.push(m.text());
});
await page.goto('http://127.0.0.1:5173/?demo=1', { waitUntil: 'networkidle' });
await page.waitForFunction(() => !!window.__cad);
await page.waitForTimeout(600);
const results = {};

// ---------- 直接验证吸附算法：两个 100 宽的长方体，A 在 0，B 在 104 ----------
results.unit = await page.evaluate(() => {
  const app = window.__cad;
  app.loadDocument({ version: 1, unit: 'mm', up: 'Y', objects: {}, rootIds: [], counter: 0 });
  const a = app.doc.createSolid('box', { width: 100, height: 50, depth: 30 }, [0, 25, 0]);
  const b = app.doc.createSolid('box', { width: 100, height: 50, depth: 30 }, [104, 25, 0]);
  app.refreshAll();
  app.select([b.id]);
  app.setTool('translate');
  app.snapEngine.beginDrag([b.id]);

  const box = app.objectRenderer.getWorldBox(b.id);
  const center = app.doc.worldPosition(b.id);
  const quat = app.doc.worldQuaternion(b.id);
  const hit = app.snapEngine.findSnap(
    center,
    { x: 0, y: 0 },
    { gridStep: 0, pixelThreshold: 12, enabled: true },
    { quaternion: quat, mask: [true, false, false] },
    box,
  );
  app.snapEngine.endDrag();

  // 自由拖动（无轴约束）也应得到面贴面结果
  app.snapEngine.beginDrag([b.id]);
  const freeHit = app.snapEngine.findSnap(
    center,
    { x: 0, y: 0 },
    { gridStep: 0, pixelThreshold: 12, enabled: true },
    undefined,
    box,
  );
  app.snapEngine.endDrag();

  return {
    aRight: app.objectRenderer.getWorldBox(a.id).max.x,
    bMin: box.min.x,
    hit: hit ? { type: hit.type, pos: hit.position.toArray(), px: hit.screenDistance } : null,
    freeHit: freeHit ? { type: freeHit.type, pos: freeHit.position.toArray() } : null,
  };
});

// ---------- 端到端：拖 B 沿 X 靠近 A，应面贴面停在 x=100（B 左面 = A 右面） ----------
const setup = await page.evaluate(() => {
  const app = window.__cad;
  app.loadDocument({ version: 1, unit: 'mm', up: 'Y', objects: {}, rootIds: [], counter: 0 });
  const a = app.doc.createSolid('box', { width: 100, height: 50, depth: 30 }, [0, 25, 0]);
  const b = app.doc.createSolid('box', { width: 100, height: 50, depth: 30 }, [300, 25, 0]);
  app.refreshAll();
  app.select([b.id]);
  app.setTool('translate');
  app.setGridStep(1);
  const cam = app.sceneManager.camera;
  cam.updateMatrixWorld();
  const rect = app.sceneManager.renderer.domElement.getBoundingClientRect();
  const project = (x, y, z) => {
    const p = app.doc.worldPosition(b.id).clone().set(x, y, z).project(cam);
    return { x: rect.left + (p.x * 0.5 + 0.5) * rect.width, y: rect.top + (-p.y * 0.5 + 0.5) * rect.height };
  };
  const center = app.doc.worldPosition(b.id);
  return {
    aId: a.id,
    bId: b.id,
    start: project(center.x, center.y, center.z),
    end: project(104, center.y, center.z),
    xDir: project(center.x + 100, center.y, center.z),
  };
});
await page.waitForTimeout(400);

const c = setup.start;
const xd = setup.xDir;
const len = Math.hypot(xd.x - c.x, xd.y - c.y);
const ux = (xd.x - c.x) / len;
const uy = (xd.y - c.y) / len;

let handle = null;
for (let t = 12; t <= 140; t += 4) {
  const x = c.x + ux * t;
  const y = c.y + uy * t;
  await page.mouse.move(x, y);
  await page.waitForTimeout(20);
  if ((await page.evaluate(() => window.__cad.transformControls.axis)) === 'X') {
    handle = { x, y };
    break;
  }
}
results.endToEnd = { handleFound: !!handle };
if (handle) {
  await page.mouse.move(handle.x, handle.y);
  await page.mouse.down();
  await page.mouse.move(setup.end.x + ux * (handle.x - c.x), setup.end.y + uy * (handle.y - c.y), { steps: 20 });
  await page.waitForTimeout(200);
  results.endToEnd.during = await page.evaluate(() => ({
    snapType: window.__cad.getSnapshot().snapType,
    b: window.__cad.doc.all().find((o) => o.name === 'Box002')?.transform.position,
  }));
  await page.mouse.up();
  await page.waitForTimeout(300);
}
results.after = await page.evaluate(({ aId, bId }) => {
  const app = window.__cad;
  const a = app.objectRenderer.getWorldBox(aId);
  const b = app.objectRenderer.getWorldBox(bId);
  const obj = app.doc.get(bId);
  return {
    aMaxX: a.max.x,
    bMinX: b.min.x,
    bCenterX: obj.transform.position[0],
    gap: b.min.x - a.max.x,
    snapType: app.getSnapshot().snapType,
    status: app.getSnapshot().status,
  };
}, setup);

results.errors = errors;
console.log(JSON.stringify(results, null, 2));
await page.screenshot({ path: 'tools/shot-face-snap.png' });
await browser.close();
