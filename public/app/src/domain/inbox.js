// The owner's inbox of requests: order and filters. Pure.

// Pinned first, then unread, then the newest.
export function sortInbox(items) {
  return [...items].sort((a, b) => (b.pinned - a.pinned) || ((b.unread > 0) - (a.unread > 0)) || String(b.last_at).localeCompare(String(a.last_at)));
}
// snoozed: what was set aside until tomorrow (shown only under "later").
export function filterInbox(items, filter, q = '', snoozed = {}, now = new Date()) {
  const t = q.trim();
  return items.filter((f) => (filter === 'archived' ? f.archived : !f.archived)
    && (filter === 'later' ? isSnoozed(f, snoozed, now) : filter === 'archived' || !isSnoozed(f, snoozed, now))
    && (filter === 'unread' ? f.unread > 0 : filter === 'open' ? !f.closed : filter === 'bug' || filter === 'idea' ? f.kind === filter : true)
    && (!t || f.who.includes(t) || f.messages.some((m) => m.text.includes(t))));
}

// ── "later": a request set aside until tomorrow (kept on this device) ──
// The day in Israel, as YYYY-MM-DD.
export const dayIL = (now = new Date()) => new Date(now).toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });
// Tomorrow in Israel.
export function snoozeDay(now = new Date()) {
  return dayIL(new Date(new Date(now).getTime() + 24 * 3600 * 1000));
}
// Set aside and not back yet: until tomorrow, unless the person wrote again
// after it was set aside.
export function isSnoozed(f, map = {}, now = new Date()) {
  const s = map && map[f.id];
  if (!s || !s.until) return false;
  if (dayIL(now) >= s.until) return false;
  if (f.last_by !== 'owner' && s.at && String(f.last_at) > s.at) return false;
  return true;
}
// Old entries (already back) are dropped.
export function pruneSnooze(map = {}, now = new Date()) {
  const today = dayIL(now);
  return Object.fromEntries(Object.entries(map || {}).filter(([, s]) => s && s.until > today));
}
