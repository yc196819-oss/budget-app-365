const { test } = require('node:test');
const assert = require('node:assert/strict');
const seo = require('../server/seo');

test('robots and sitemap use the site address given, with no double slash', () => {
  assert.match(seo.robotsTxt('https://example.test/'), /^Sitemap: https:\/\/example\.test\/sitemap\.xml$/m);
  const xml = seo.sitemapXml('https://example.test/');
  assert.equal((xml.match(/<url>/g) || []).length, seo.PUBLIC_PAGES.length);
  assert.ok(xml.includes('<loc>https://example.test/app/</loc>'));
  assert.ok(!xml.includes('test//'));
});
