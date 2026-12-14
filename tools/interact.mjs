import { chromium } from 'playwright-core';

const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 1500, height: 900 } });
const errors = [];
page.on('pageerror', (e) => errors.push(`PAGEERROR ${e.message}`));
page.on('console', (m) => {
  if (m.type() === 'error' && !m.text().includes('404')) errors.push(m.text());
});

await page.goto('http://127.0.0.1:5173/?demo=1', { waitUntil: 'networkidle' });
await page.waitForFunction(() => !!window.__cad);
await page.waitForTimeout(700);

const result = {};
const appEval = (fn, arg) => page.evaluate(fn, arg);

// 世界坐标 → 页面像素坐标
async function screenOf(world) {
  return appEval(({ world }) => {
    const app = window.__cad;
    const canvas = app.sceneManager.renderer.domElement;
    const rect = canvas.getBoundingClientRect();
    const cam = app.sceneManager.camera;
    cam.updateMatrixWorld();
    const v = app.sceneManager.controls.target.clone();
    // 借用场景中的 Vector3 构造
    const p = app.objectRenderer.getSolidNodes()[0].position.clone();
    p.set(world[0], world[1], world[2]).project(cam);
    return {
      x: rect.left + (p.x * 0.5 + 0.5) * rect.width,
      y: rect.top + (-p.y * 0.5 + 0.5) * rect.height,
      canvas: { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
    };
  }, { world });
}

const box = await appEval(() => {
  const app = window.__cad;
  const o = app.doc.all().find((x) => x.name === 'Box001');
  return { id: o.id, pos: o.transform.position, geo: o.geometry.parameters };
});
result.box = box;

// 1. 点击长方体中心进行选择
const centerScreen = await screenOf([0, 25, 0]);
await page.mouse.click(centerScreen.x, centerScreen.y);
await page.waitForTimeout(400);
result.selectionAfterClick = await appEval(() => window.__cad.getSnapshot().selection);
await page.screenshot({ path: 'tools/shot-selected.png' });

// 2. 切换到尺寸工具
await appEval(() => window.__cad.setTool('resize'));
await page.waitForTimeout(500);
await page.screenshot({ path: 'tools/shot-resize.png' });

// 3. 拖动 +X 面手柄 20mm
const handleStart = await screenOf([50, 25, 0]);
const handleEnd = await screenOf([70, 25, 0]);
await page.mouse.move(handleStart.x, handleStart.y);
await page.mouse.down();
await page.mouse.move(handleEnd.x, handleEnd.y, { steps: 12 });
await page.waitForTimeout(120);
await page.mouse.up();
await page.waitForTimeout(400);
result.afterResize = await appEval(() => {
  const app = window.__cad;
  const o = app.doc.all().find((x) => x.name === 'Box001');
  const b = app.objectRenderer.getWorldBox(o.id);
  return { geo: o.geometry.parameters, pos: o.transform.position, minX: b.min.x, maxX: b.max.x };
});
await page.screenshot({ path: 'tools/shot-resized.png' });

// 4. 撤销（Ctrl+Z）
await page.keyboard.press('Control+z');
await page.waitForTimeout(400);
result.afterUndo = await appEval(() => {
  const app = window.__cad;
  const o = app.doc.all().find((x) => x.name === 'Box001');
  return { geo: o.geometry.parameters, pos: o.transform.position, canUndo: app.getSnapshot().canUndo };
});

// 5. 多选 + 组合
const multi = await appEval(() => {
  const app = window.__cad;
  const ids = app.doc.all().slice(0, 2).map((o) => o.id);
  const before = ids.map((id) => {
    const p = app.doc.worldPosition(id);
    return [p.x, p.y, p.z];
  });
  app.select(ids);
  const worldBefore = app.doc.all().filter((o) => ids.includes(o.id)).map((o) => {
    const p = app.doc.worldPosition(o.id);
    return { id: o.id, p: [p.x, p.y, p.z] };
  });
  return { ids, worldBefore };
});
await page.waitForTimeout(300);
await page.screenshot({ path: 'tools/shot-multi.png' });
await appEval(() => window.__cad.groupSelection());
await page.waitForTimeout(400);
result.afterGroup = await appEval((ids) => {
  const app = window.__cad;
  const groups = app.doc.all().filter((o) => o.type === 'group');
  const childWorld = ids.map((id) => {
    const p = app.doc.worldPosition(id);
    return { id, p: [p.x, p.y, p.z], parent: app.doc.get(id)?.parentId };
  });
  return {
    groups: groups.map((g) => ({ id: g.id, name: g.name, children: g.children.length })),
    childWorld,
    selection: app.getSnapshot().selection,
  };
}, multi.ids);
await page.screenshot({ path: 'tools/shot-grouped.png' });

// 6. 解组
await appEval(() => window.__cad.ungroupSelection());
await page.waitForTimeout(300);
result.afterUngroup = await appEval(() => ({
  groups: window.__cad.doc.all().filter((o) => o.type === 'group').length,
  objects: window.__cad.doc.all().length,
}));

// 7. 吸附引擎：检查顶点吸附
result.snap = await appEval(() => {
  const app = window.__cad;
  const cylinder = app.doc.all().find((o) => o.name === 'Cylinder001');
  const box = app.doc.all().find((o) => o.name === 'Box001');
  app.snapEngine.beginDrag([box.id]);
  const canvas = app.sceneManager.renderer.domElement;
  const rect = canvas.getBoundingClientRect();
  const cam = app.sceneManager.camera;
  const corner = app.objectRenderer.getWorldBox(cylinder.id).min.clone();
  const p = corner.clone().project(cam);
  const pointer = {
    x: (p.x * 0.5 + 0.5) * rect.width,
    y: (-p.y * 0.5 + 0.5) * rect.height,
  };
  const cur = corner.clone();
  cur.set(corner.x + 3, corner.y + 3, corner.z + 3);
  const hit = app.snapEngine.findSnap(cur, pointer, { gridStep: 10, pixelThreshold: 12, enabled: true });
  app.snapEngine.endDrag();
  return hit ? { type: hit.type, position: hit.position.toArray(), distance: hit.screenDistance } : null;
});

// 8. JSON 往返
result.roundTrip = await appEval(() => {
  const app = window.__cad;
  const before = app.doc.all().length;
  const json = app.exportJson();
  app.loadDocument(JSON.parse(json));
  return { before, after: app.doc.all().length, names: app.doc.all().map((o) => o.name) };
});

result.errors = errors;
console.log(JSON.stringify(result, null, 2));
await browser.close();
