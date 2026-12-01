// What search engines read: which pages to look at (robots.txt) and the
// list of public pages (sitemap.xml). The address comes from PUBLIC_URL (or
// the request), so it is right on every host. Pure.

// The pages anyone can open without signing in.
const PUBLIC_PAGES = ['/app/', '/download', '/privacy', '/terms', '/accessibility', '/security'];

function robotsTxt(origin) {
  return [
    'User-agent: *',
    'Allow: /',
    // The API and the unsubscribe links hold nothing for a search engine.
    'Disallow: /api/',
    'Disallow: /unsubscribe',
    '',
    'Sitemap: ' + String(origin).replace(/\/$/, '') + '/sitemap.xml',
    ''
  ].join('\n');
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function sitemapXml(origin) {
  const o = String(origin).replace(/\/$/, '');
  return '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    PUBLIC_PAGES.map((p) => `  <url><loc>${esc(o + p)}</loc></url>`).join('\n') + '\n</urlset>\n';
}

module.exports = { PUBLIC_PAGES, robotsTxt, sitemapXml };
