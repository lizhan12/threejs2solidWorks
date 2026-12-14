import { chromium } from 'playwright-core';

const executablePath = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const browser = await chromium.launch({
  executablePath,
  headless: true,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 1500, height: 900 }, deviceScaleFactor: 1 });
const errors = [];
page.on('console', (msg) => {
  if (msg.type() === 'error') errors.push(msg.text());
});
page.on('pageerror', (err) => errors.push(`PAGEERROR ${err.message}`));

await page.goto('http://127.0.0.1:5173/?demo=1', { waitUntil: 'networkidle' });
await page.waitForFunction(() => !!window.__cad);
await page.waitForTimeout(1200);
await page.screenshot({ path: 'tools/shot-initial.png' });

const info = await page.evaluate(() => {
  const app = window.__cad;
  return {
    objects: app.doc.all().map((o) => ({
      id: o.id,
      name: o.name,
      type: o.type,
      pos: o.transform.position,
      geo: o.geometry?.parameters,
    })),
    hasCanvas: !!document.querySelector('canvas'),
    canvasSize: (() => {
      const c = document.querySelector('canvas');
      return c ? [c.clientWidth, c.clientHeight] : null;
    })(),
  };
});
console.log(JSON.stringify(info, null, 2));
console.log('CONSOLE ERRORS:', errors);
await browser.close();
