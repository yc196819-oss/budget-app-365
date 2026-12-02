// "Take me there", from anywhere (the advisor's instant answers): a tab
// with its view ("money/manage"), or a sheet over any screen ("import",
// "profile/data"). The shell listens and goes.
export const OVERLAYS = ['add', 'import', 'learn', 'profile'];

export function go(target) {
  if (!target) return;
  window.dispatchEvent(new CustomEvent('app:go', { detail: String(target) }));
}

// "profile/data" -> { overlay: 'profile', view: 'data' }; "money/cats" -> { hash: '#/money/cats' }
export function parseGo(target) {
  const [head, view = ''] = String(target || '').split('/');
  if (OVERLAYS.includes(head)) return { overlay: head, view };
  return { hash: '#/' + head + (view ? '/' + view : '') };
}

// A link from an email ("?go=…") opened while signed out: kept a few minutes,
// so after signing in (Google goes away and comes back) the app still goes there.
const AFTER_LOGIN = 'goAfterLogin';
const KEEP_MS = 15 * 60 * 1000;
export function rememberGo(search = location.search, now = Date.now()) {
  const target = new URLSearchParams(search).get('go');
  if (!target) return;
  try { localStorage.setItem(AFTER_LOGIN, JSON.stringify({ target, at: now })); } catch (_e) { /* not kept */ }
}
// Where to go now: the address first, else what was kept before signing in
// (taken once).
export function takeGo(search = location.search, now = Date.now()) {
  const fromUrl = new URLSearchParams(search).get('go');
  let kept = null;
  try { kept = JSON.parse(localStorage.getItem(AFTER_LOGIN)); localStorage.removeItem(AFTER_LOGIN); } catch (_e) { kept = null; }
  if (fromUrl) return fromUrl;
  return kept && kept.target && now - kept.at < KEEP_MS ? String(kept.target) : null;
}
// Only the owner's own pages, opened only for the owner (checked again by the server).
export const OWNER_TARGETS = ['profile/admin'];
