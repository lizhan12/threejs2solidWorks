import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type()==='error' && !m.text().includes('404')) errors.push(m.text()); });
await page.goto('http://127.0.0.1:5173/?demo=1', { waitUntil: 'networkidle' });
await page.waitForFunction(() => !!window.__cad);
await page.waitForFunction(() => {
  const app = window.__cad;
  const m = app.doc.all().find(o=>o.type==='model');
  const n = m ? app.objectRenderer.nodeFor(m.id) : null;
  return !!m && !!n && n.children.length > 0;
}, null, { timeout: 30000 });
const before = await page.evaluate(() => {
  const app = window.__cad;
  const m = app.doc.all().find(o=>o.type==='model');
  app.select([m.id]);
  app.deleteSelection();
  return { count: app.doc.all().length, models: app.doc.all().filter(o=>o.type==='model').length, seeded: app.doc.data.modelSeedDone };
});
await page.waitForTimeout(1200);
await page.reload({ waitUntil: 'networkidle' });
await page.waitForFunction(() => !!window.__cad);
await page.waitForTimeout(1200);
const after = await page.evaluate(() => {
  const app = window.__cad;
  return {
    count: app.doc.all().length,
    models: app.doc.all().filter(o=>o.type==='model').length,
    seeded: app.doc.data.modelSeedDone,
    library: !!document.querySelector('.model-library'),
  };
});
console.log(JSON.stringify({ before, after, errors }, null, 2));
await browser.close();
