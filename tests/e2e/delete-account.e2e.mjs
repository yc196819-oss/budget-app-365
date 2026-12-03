// "Delete the account" card: readable in light and dark (WCAG 2 AA, colour contrast included).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { startServer, launchBrowser, makeFakeDb, mockSupabase, signIn } from './helpers.mjs';

const AXE = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
let server, browser;
before(async () => { server = await startServer(); browser = await launchBrowser(); });
after(async () => { await browser.close(); server.stop(); });

for (const scheme of ['light', 'dark']) {
  test(`the delete-account card passes WCAG 2 AA (${scheme})`, async () => {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, colorScheme: scheme, reducedMotion: 'reduce', bypassCSP: true });
    await page.route('**/api/telemetry', (r) => r.fulfill({ status: 204, body: '' }));
    await mockSupabase(page, makeFakeDb());
    await signIn(page, server.base);
    await page.goto(server.base + '/app/#/home'); await page.reload(); await page.waitForSelector('.hero');
    await page.click('button[aria-label="פרופיל והגדרות"]');
    await page.click('text=מחיקת החשבון');
    const card = page.locator('.delete-account');
    const go = card.getByRole('button', { name: 'למחוק לצמיתות' });
    assert.equal(await go.isDisabled(), true);
    await card.locator('input').fill('מחיקה');
    assert.equal(await go.isDisabled(), false);
    await page.addScriptTag({ content: AXE });
    await page.waitForTimeout(500);
    const v = await page.evaluate(async () => (await window.axe.run(document.querySelector('.delete-account'),
      { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] }, resultTypes: ['violations'] })).violations.map((x) => x.id + ': ' + x.nodes.map((n) => n.target.join(' ')).join(', ')));
    assert.deepEqual(v, []);
    // axe skips buttons whose background it can't be sure of, so the delete
    // button's text against what is behind it is measured here too.
    const ratio = await go.evaluate((b) => {
      const rgba = (s) => (s.match(/[\d.]+/g) || []).map(Number);
      const lum = ([r, g, b]) => [r, g, b].map((c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; })
        .reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i], 0);
      let el = b, bg;
      while (el) { const c = rgba(getComputedStyle(el).backgroundColor); if (c.length >= 3 && (c[3] === undefined || c[3] === 1)) { bg = c; break; } el = el.parentElement; }
      const [a, z] = [lum(rgba(getComputedStyle(b).color)), lum(bg || [255, 255, 255])].sort((x, y) => y - x);
      return (a + 0.05) / (z + 0.05);
    });
    assert.ok(ratio >= 4.5, `delete button contrast ${ratio.toFixed(2)} is under 4.5`);
    await page.close();
  });
}
