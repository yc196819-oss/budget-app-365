// Service worker: makes the app open instantly. The app's own files (the
// shell, its modules, styles, vendor libraries, icons) are kept on the device
// and served from there at once, while a fresh copy is fetched in the
// background (stale-while-revalidate), so a sleeping server never delays the
// start. Financial data is NOT cached here: the API and Supabase are never
// intercepted. When a new version of the app arrives, open pages are told so
// they can offer a refresh.
// The server replaces this with a version made from the app's files.
const CACHE = 'budget-app-dev';
// Every file of the app (path -> short hash of its content), filled in by the
// server. Within one version a file never changes, so it is served from the
// device without asking the server again. A new version copies over every
// file whose content did not change, so after a deploy a phone downloads only
// the few files that did (not all ~290 of them).
const FILES = {};
const FILES_KEY = '/__files.json';
const PRECACHE = ['/app/', '/manifest.json', '/wallet.svg', '/wallet-192.png', '/wallet-512.png', '/badge-96.png'];
// A file shared to the app from the phone ("שיתוף"): kept here, on the
// device only, until the person picks the account or card it is for (after
// signing in, if needed). Never sent anywhere before that.
const SHARED = 'shared-files';
const STATIC = /^\/(app\/(src|styles|vendor|fonts)\/|(icon|wallet|shortcut|badge)[\w-]*\.(svg|png)$|manifest\.json$)/;

async function shortHash(buf) {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', buf));
  return Array.from(d.slice(0, 6), (x) => x.toString(16).padStart(2, '0')).join('');
}

// Unchanged files move from the previous version's store to this one.
async function carryOver(cache) {
  for (const name of await caches.keys()) {
    if (name === CACHE || !name.startsWith('budget-app-')) continue;
    const old = await caches.open(name);
    const listRes = await old.match(FILES_KEY);
    if (!listRes) continue;
    const oldFiles = await listRes.json().catch(() => ({}));
    for (const [p, h] of Object.entries(FILES)) {
      if (oldFiles[p] !== h || await cache.match(p)) continue;
      const res = await old.match(p);
      if (res) await cache.put(p, res);
    }
  }
}

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.put(FILES_KEY, new Response(JSON.stringify(FILES), { headers: { 'content-type': 'application/json' } }));
    await carryOver(cache).catch(() => {});
    await cache.addAll(PRECACHE).catch(() => {});
  })());
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== SHARED).map((k) => caches.delete(k)))));
  self.clients.claim();
});

async function tellPages(msg) {
  for (const c of await self.clients.matchAll({ type: 'window' })) c.postMessage(msg);
}

// Serve from the device if we have it; refresh the stored copy either way.
async function staleWhileRevalidate(request, cacheKey, { notifyOnChange = false } = {}) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(cacheKey);
  const fresh = fetch(request).then(async (res) => {
    if (res && res.ok && res.type === 'basic') {
      if (notifyOnChange && cached) {
        const [a, b] = await Promise.all([cached.clone().text(), res.clone().text()]);
        if (a !== b) tellPages({ type: 'app-updated' });
      }
      await cache.put(cacheKey, res.clone());
    }
    return res;
  }).catch(() => null);
  if (cached) { fresh.catch(() => {}); return cached; }
  return (await fresh) || new Response('', { status: 504 });
}

// A file of the app: from the device if this version has it, otherwise from
// the server once, kept only when it is really this version's file.
async function versioned(request, key) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(key);
  if (cached) return cached;
  const res = await fetch(request).catch(() => null);
  if (!res) return (await caches.match(key)) || new Response('', { status: 504 });
  if (res.ok && res.type === 'basic') {
    const copy = res.clone();
    copy.clone().arrayBuffer().then(shortHash).then((h) => (h === FILES[key] ? cache.put(key, copy) : null)).catch(() => {});
  }
  return res;
}

async function receiveShare(req) {
  try {
    const form = await req.formData();
    const files = form.getAll('file').filter((f) => f && typeof f === 'object' && f.size > 0).slice(0, 5);
    const cache = await caches.open(SHARED);
    for (const k of await cache.keys()) await cache.delete(k);
    let i = 0;
    // Shared words, not a file (a recipe page's link or text): kept as a text.
    if (!files.length) {
      const words = [form.get('title'), form.get('text'), form.get('url')].map((x) => String(x || '').trim()).filter(Boolean).filter((x, n, all) => all.indexOf(x) === n).join('\n').slice(0, 20000);
      if (words) await cache.put('/shared/0', new Response(words, { headers: { 'content-type': 'text/plain; charset=utf-8', 'x-name': encodeURIComponent('shared.txt'), 'x-at': String(Date.now()) } }));
    }
    for (const f of files) {
      await cache.put('/shared/' + (i++), new Response(f, { headers: { 'content-type': f.type || 'application/octet-stream', 'x-name': encodeURIComponent(f.name || 'file'), 'x-at': String(Date.now()) } }));
    }
  } catch (_e) { /* nothing kept: the app opens as usual */ }
  return Response.redirect('/app/?action=shared', 303);
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method === 'POST' && new URL(req.url).pathname === '/app/share-target') { e.respondWith(receiveShare(req)); return; }
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // Supabase, fonts: straight to the network
  if (req.mode === 'navigate') {
    // Every page of the new app is the same shell (hash routes).
    if (url.pathname === '/app' || url.pathname.startsWith('/app/')) {
      // Arriving from a sign-in or invite link carries parameters: go to the
      // network. A home-screen shortcut (?action=…) opens the app's shell.
      if (url.search && !/^\?action=[a-z]+$/.test(url.search)) return;
      e.respondWith(staleWhileRevalidate(req, '/app/', { notifyOnChange: true }));
      return;
    }
    e.respondWith(fetch(req).catch(() => caches.match('/app/')));
    return;
  }
  if (Object.prototype.hasOwnProperty.call(FILES, url.pathname) && !url.search) { e.respondWith(versioned(req, url.pathname)); return; }
  // An icon's address carries a version made from its picture (?v=…): kept
  // under the whole address, so a new icon never gets the old one's picture.
  if (STATIC.test(url.pathname)) e.respondWith(staleWhileRevalidate(req, url.pathname + url.search));
});

self.addEventListener('push', (e) => {
  let data = { title: 'ניהול תקציב', body: '', url: '/' };
  try { if (e.data) data = { ...data, ...e.data.json() }; } catch (_) {}
  e.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      // icon: the app's logo beside the text. badge: the small icon in the
      // status bar, which Android paints from its alpha channel only (a
      // full-color icon there shows as a white square).
      icon: '/wallet-192.png',
      badge: '/badge-96.png',
      lang: 'he',
      dir: 'rtl',
      data: { url: openUrl(data.url) }
    })
  );
});

// A notification's link, inside the app: old links (the previous app's
// "?tab=") and anything off this site open the new app's home.
function openUrl(url) {
  try {
    const u = new URL(url || '/app/', self.location.origin);
    if (u.origin !== self.location.origin || !u.pathname.startsWith('/app')) return '/app/#/home';
    return u.pathname + u.search + u.hash;
  } catch (_e) { return '/app/#/home'; }
}

// A tap opens the app on the notification's screen: an open window goes
// there (and comes to the front); otherwise a new one opens there.
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = openUrl(e.notification.data && e.notification.data.url);
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (list) => {
      const win = list.find((c) => new URL(c.url).pathname.startsWith('/app')) || list[0];
      if (!win) return self.clients.openWindow(url);
      await win.focus().catch(() => {});
      // The page moves itself (works where navigate() does not, like iOS).
      win.postMessage({ type: 'open', url });
      return win;
    })
  );
});
