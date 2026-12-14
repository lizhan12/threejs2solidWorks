import { chromium } from 'playwright-core';

const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => {
  if (m.type() === 'error' && !m.text().includes('404')) errors.push(m.text());
});

await page.goto('http://127.0.0.1:5173/?demo=1', { waitUntil: 'networkidle' });
await page.waitForFunction(() => !!window.__cad);
await page.waitForTimeout(800);

const results = {};
results.sources = await page.evaluate(() =>
  window.__cad.modelLibrary.getSources().map((s) => ({
    id: s.id,
    name: s.name,
    unitScale: s.unitScale,
    sizeHint: s.sizeHint,
    format: s.format,
  })),
);

const row = page.locator('.model-source-row').filter({ hasText: '回流焊炉' });
results.rowCount = await row.count();
results.rowText = await row.textContent();
await row.locator('.small-btn').click();
await page.waitForFunction(() => {
  const app = window.__cad;
  const m = app.doc.all().find((o) => o.model?.sourceId === 'reflow-oven');
  const node = m ? app.objectRenderer.nodeFor(m.id) : null;
  return !!m && !!node && node.children.length > 0;
}, null, { timeout: 30000 });
await page.waitForTimeout(600);

results.added = await page.evaluate(() => {
  const app = window.__cad;
  const m = app.doc.all().find((o) => o.model?.sourceId === 'reflow-oven');
  const node = app.objectRenderer.nodeFor(m.id);
  const box = app.objectRenderer.getWorldBox(m.id);
  let meshes = 0;
  node.traverse((o) => { if (o.isMesh) meshes++; });
  return {
    name: m.name,
    type: m.type,
    sourceId: m.model.sourceId,
    sourceName: m.model.sourceName,
    sourceSize: m.model.sourceSize,
    position: m.transform.position,
    scale: m.transform.scale,
    meshes,
    boxSize: [box.max.x - box.min.x, box.max.y - box.min.y, box.max.z - box.min.z],
    treeRow: [...document.querySelectorAll('.tree-row')].map((e) => e.textContent).find((t) => t.includes('回流焊炉')),
    status: app.getSnapshot().status,
    undoLabel: app.getSnapshot().undoLabel,
  };
});

await page.evaluate(() => {
  const app = window.__cad;
  const m = app.doc.all().find((o) => o.model?.sourceId === 'reflow-oven');
  app.sceneManager.focusOn(app.objectRenderer.getWorldBox(m.id));
});
await page.waitForTimeout(900);
await page.screenshot({ path: 'tools/shot-reflow-oven.png' });
await page.evaluate(() => window.__cad.undo());
await page.waitForTimeout(300);
results.afterUndo = await page.evaluate(() => ({
  count: window.__cad.doc.all().filter((o) => o.model?.sourceId === 'reflow-oven').length,
}));

results.errors = errors;
console.log(JSON.stringify(results, null, 2));
await browser.close();
