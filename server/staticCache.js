// The app's own modules and styles (~250 files), packed once and kept in
// memory. The app has no build step, so a first visit asks for all of them
// at once; the server packed each one again on every request, and on the
// small Render server (a fraction of one CPU) the packing alone doubled the
// time: 250 files in parallel took up to 2.8 s packed, 1.3 s unpacked.
// Now each file is packed once (brotli and gzip), then served from memory
// with its ETag. A file that changes on disk (development) is read again.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');

const TYPES = { '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml' };

// The best packing the browser accepts: br, then gzip, else none.
function pickEncoding(header) {
  const h = String(header || '').toLowerCase();
  const ok = (name) => new RegExp('(^|,)\\s*' + name + '\\s*(;\\s*q=(?!0(\\.0*)?\\s*(,|$))[\\d.]+)?\\s*(,|$)').test(h);
  if (ok('br')) return 'br';
  if (ok('gzip')) return 'gzip';
  return null;
}

// root: the folder; subs: the subfolders served this way (e.g. ['src', 'styles']).
function makeStaticCache(root, subs) {
  const cache = new Map();
  const base = path.resolve(root);
  function entry(file) {
    const type = TYPES[path.extname(file).toLowerCase()];
    if (!type || path.basename(file).startsWith('.')) return null;
    let st;
    try { st = fs.statSync(file); } catch (_e) { return null; }
    if (!st.isFile()) return null;
    const have = cache.get(file);
    if (have && have.mtime === st.mtimeMs && have.size === st.size) return have;
    const raw = fs.readFileSync(file);
    const e = {
      mtime: st.mtimeMs,
      size: st.size,
      type,
      etag: 'W/"' + crypto.createHash('sha1').update(raw).digest('base64url').slice(0, 20) + '"',
      raw,
      // Quality 5: all ~290 files in ~0.1 s of CPU here (11 took 3.4 s, for 10%
      // less), so a new server is ready at once.
      br: zlib.brotliCompressSync(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: raw.length } }),
      gzip: zlib.gzipSync(raw, { level: 9 })
    };
    cache.set(file, e);
    return e;
  }
  // Every file packed ahead, a few at a time, so the first visitor after a
  // deploy does not wait for it.
  function warm(done) {
    const files = [];
    const walk = (dir) => { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) walk(p); else files.push(p); } };
    for (const sub of subs) { try { walk(path.join(base, sub)); } catch (_e) { /* missing folder */ } }
    let i = 0;
    const step = () => { for (let n = 0; n < 10 && i < files.length; n++, i++) entry(files[i]); if (i < files.length) setImmediate(step); else if (done) done(files.length); };
    setImmediate(step);
  }
  function staticCache(req, res, next) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    let rel;
    try { rel = decodeURIComponent(req.path); } catch (_e) { return next(); }
    const parts = rel.split('/').filter(Boolean);
    if (!parts.length || !subs.includes(parts[0]) || parts.some((p) => p === '..' || p.startsWith('.'))) return next();
    const file = path.join(base, ...parts);
    if (!file.startsWith(base + path.sep)) return next();
    const e = entry(file);
    if (!e) return next();
    res.setHeader('Vary', 'Accept-Encoding');
    res.setHeader('ETag', e.etag);
    res.setHeader('Cache-Control', 'public, max-age=0');
    res.setHeader('Content-Type', e.type);
    const inm = req.headers['if-none-match'];
    if (inm && inm.split(',').some((t) => t.trim() === e.etag)) { res.statusCode = 304; return res.end(); }
    const enc = pickEncoding(req.headers['accept-encoding']);
    const body = enc ? e[enc] : e.raw;
    if (enc) res.setHeader('Content-Encoding', enc);
    res.setHeader('Content-Length', body.length);
    res.statusCode = 200;
    return req.method === 'HEAD' ? res.end() : res.end(body);
  }
  staticCache.warm = warm;
  staticCache.size = () => cache.size;
  return staticCache;
}

module.exports = { makeStaticCache, pickEncoding };
