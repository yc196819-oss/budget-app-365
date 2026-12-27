// When the app may load a new version of itself. Leaving the app for a moment
// (a phone call, a look at a message) must not reload it on the way back:
// a reload starts the app from scratch and drops whatever was being typed.
// So a new version is looked for only after a real break, and a reload
// happens only when nothing is open for editing; otherwise the app offers it.

// Away at least this long: look for a new version on the way back.
export const AWAY_MS = 30 * 60 * 1000;
// A new version that takes over within this time of coming back from such a
// break loads at once (the person has not started anything yet).
export const RETURN_GRACE_MS = 15 * 1000;

export function shouldCheckForUpdate(hiddenAt, now) {
  return typeof hiddenAt === 'number' && now - hiddenAt >= AWAY_MS;
}

// A new version took over: load it now, or just offer it ("לרענן")?
export function reloadOnTakeover({ now, returnedAt, sheetOpen, typing }) {
  if (sheetOpen || typing) return false;
  return typeof returnedAt === 'number' && now - returnedAt <= RETURN_GRACE_MS;
}
