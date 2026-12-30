// Local regression check. Run with Node, Playwright and Chrome.
const { chromium } = require('playwright');
const { pathToFileURL } = require('node:url');
const path = require('node:path');
const assert = require('node:assert/strict');
const { pages } = require('./pages.json');

(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage({ reducedMotion: 'no-preference' });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/*', r => r.request().url().startsWith('file:') ? r.continue() : r.abort());
    const selector = '.author-copy__eyebrow, .contact-intro__title, .about-row--intro h1';
    const word = page.locator(selector);
    const light = word.locator('canvas');
    const expectLight = async value => {
      await page.waitForFunction(([expected, selector]) => {
        const canvas = document.querySelector(selector)?.querySelector('canvas');
        return canvas && getComputedStyle(canvas).opacity === expected;
      }, [value, selector], { timeout: 3000 });
    };

    const targets = pages.filter(p => p.components?.includes('word-rays'));
    assert.ok(targets.length);
    for (const entry of targets) {
      await page.goto(pathToFileURL(path.resolve(__dirname, '..', entry.path)).href);
      await page.evaluate(() => document.fonts.ready);
      await page.waitForFunction(sel => {
        const el = document.querySelector(sel)?.closest('.reveal');
        return el && getComputedStyle(el).opacity === '1' && el.classList.contains('is-visible');
      }, selector);
      const result = await word.evaluate(el => {
        const node = (el.querySelector('b') || el).firstChild;
        const end = el.matches('p') ? node.length : node.data.search(/\s/);
        const r = document.createRange();
        r.setStart(node, 0);
        r.setEnd(node, end);
        const bounds = r.getBoundingClientRect().toJSON();
        const centres = [];
        for (let i = 0; i < end; i++) {
          r.setStart(node, i);
          r.setEnd(node, i + 1);
          const box = r.getBoundingClientRect();
          centres.push(box.left + box.width / 2);
        }
        return { bounds, centres, text: node.data.slice(0, end) };
      });
      const { bounds, centres, text } = result;
      const y = bounds.top + bounds.height / 2;
      const before = await word.boundingBox();
      assert.equal(await light.count(), 0);
      for (const x of [bounds.left + 1, ...centres, bounds.right - 1]) {
        await page.mouse.move(x, y);
        await expectLight('1');
        assert.equal(await light.getAttribute('aria-hidden'), 'true');
      }
      assert.deepEqual(await word.boundingBox(), before);
      if (entry.path.endsWith('index.html')) {
        const box = await light.boundingBox();
        const menu = await page.locator('.site-header').boundingBox();
        // The inline h1 font box extends beyond its line. Use the line container.
        const heading = await page.locator('.author-copy__headline').boundingBox();
        const { width, overflow } = await page.evaluate(() => {
          const root = document.documentElement;
          return { width: root.clientWidth, overflow: root.scrollWidth - root.clientWidth };
        });
        assert.ok(Math.abs(box.x) < 0.5 && Math.abs(box.width - width) < 0.5);
        assert.equal(overflow, 0);
        assert.ok(box.y >= menu.y + menu.height - 0.5);
        assert.ok(box.y + box.height <= heading.y + 0.5);
      }
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await expectLight('0');
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      await page.mouse.move(bounds.left + 5, y);
      await page.waitForTimeout(350);
      await expectLight('1');
      await page.mouse.move(bounds.right + 2, y);
      await expectLight('0');
      if (entry.path.endsWith('contacts.html')) {
        await page.mouse.move(bounds.left + 8, y);
        await expectLight('1');
        const lead = await page.locator('.contact-intro__lead').boundingBox();
        const box = await light.boundingBox();
        assert.ok(box.y + box.height <= lead.y + 0.5);
        await page.mouse.move(lead.x + 10, lead.y + 10);
        await expectLight('0');
      }
      console.log('OK', entry.path, text);
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
