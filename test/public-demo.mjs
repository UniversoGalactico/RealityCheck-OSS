import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { chromium } from 'playwright';
const browser = await chromium.launch(process.env.REALITYCHECK_CHROMIUM ? { executablePath: process.env.REALITYCHECK_CHROMIUM } : {});
try {
  for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 844 }, { width: 320, height: 568 }]) {
    const context = await browser.newContext({ viewport, offline: true, hasTouch: viewport.width < 500, acceptDownloads: true });
    try {
      const page = await context.newPage();
      const requests = [], errors = [];
      page.on('request', r => { if (/^https?:/i.test(r.url())) requests.push(r.resourceType()); });
      page.on('pageerror', e => errors.push(e.name));
      await page.goto(new URL('../demo/RealityCheck-Demo.html', import.meta.url).href);
      assert.match(await page.locator('#note').innerText(), /observed Amber/);
      await page.locator('#shot').evaluate(e => e.decode());
      const after = page.getByRole('button', { name: 'Corrected build' });
      if (viewport.width < 500) await after.tap(); else { await after.focus(); await page.keyboard.press('Enter'); }
      assert.match(await page.locator('#note').innerText(), /observed Tide/);
      assert.equal(await after.getAttribute('aria-pressed'), 'true');
      await page.locator('#shot').evaluate(e => e.decode());
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await page.getByText('See the three actions', { exact: true }).click();
      const dl=page.waitForEvent('download');await page.getByRole('button', { name: 'Save observation JSON' }).click();
      const info=JSON.parse(await fs.readFile(await (await dl).path(),'utf8'));
      assert.deepEqual([info.before,info.after,info.expected,info.reducedInputs],['Amber','Tide','Tide',3]);
      assert.deepEqual(requests, []); assert.deepEqual(errors, []);
      console.log('offline demo:', viewport.width, 'pixels · real earlier/later evidence · download verified');
    } finally { await context.close(); }
  }
} finally { await browser.close(); }
