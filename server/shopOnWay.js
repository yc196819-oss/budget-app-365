// "אני בדרך לסופר": one tap tells the others in the household (by push) that
// someone is on the way to shop, so they add what is missing now; and while
// that person is on the way, what the others add reaches them by push too.
// Pure parts: the two messages and who is on the way in each household.

const TRIP_MS = 90 * 60 * 1000;

function onWayMessage(name) {
  const who = String(name || '').trim().slice(0, 40);
  return {
    title: (who || 'מישהו מהבית') + ' בדרך לסופר 🛒',
    body: 'חסר משהו? הוסיפו עכשיו לרשימה, וזה יופיע אצל' + (who ? ' ' + who : 'ו') + ' מיד.',
    url: '/app/#/shop'
  };
}

// "נוסף לרשימה 🛒" / "דנה: חלב, לחם ועוד 2", to the one on the way.
function addedMessage(by, names) {
  const list = (names || []).map((n) => String(n || '').trim().slice(0, 40)).filter(Boolean);
  if (!list.length) return null;
  const shown = list.slice(0, 4).join(', ') + (list.length > 4 ? ' ועוד ' + (list.length - 4) : '');
  const who = String(by || '').trim().slice(0, 40);
  return { title: 'נוסף לרשימה 🛒', body: (who ? who + ': ' : '') + shown, url: '/app/#/shop' };
}

// Who is on the way in each household, for an hour and a half after the tap
// (kept in memory: a restart only ends it early).
function onWayTrips(now = () => Date.now()) {
  const trips = new Map();
  return {
    start(hid, userId) {
      trips.set(hid, { userId, until: now() + TRIP_MS });
      if (trips.size > 5000) trips.delete(trips.keys().next().value);
    },
    // The one on the way, or null.
    who(hid) {
      const t = trips.get(hid);
      if (!t) return null;
      if (t.until < now()) { trips.delete(hid); return null; }
      return t.userId;
    }
  };
}

module.exports = { onWayMessage, addedMessage, onWayTrips, TRIP_MS };
