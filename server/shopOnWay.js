// "אני בדרך לסופר": one tap tells the others in the household (by push) that
// someone is on the way to shop, so they add what is missing now. Pure parts:
// the message and a short wait between two taps by the same person.

const WAIT_MS = 15 * 60 * 1000;

function onWayMessage(name) {
  const who = String(name || '').trim().slice(0, 40);
  return {
    title: (who || 'מישהו מהבית') + ' בדרך לסופר 🛒',
    body: 'חסר משהו? הוסיפו עכשיו לרשימה, וזה יופיע אצל' + (who ? ' ' + who : 'ו') + ' מיד.',
    url: '/app/#/shop'
  };
}

// The last tap per person, kept in memory (a restart only lets someone tap again).
function onWayGate(now = () => Date.now()) {
  const last = new Map();
  return {
    // Minutes left to wait, or 0 when this tap may go out (and is counted).
    take(userId) {
      const t = now();
      const at = last.get(userId);
      if (at && t - at < WAIT_MS) return Math.ceil((WAIT_MS - (t - at)) / 60000);
      last.set(userId, t);
      if (last.size > 5000) last.delete(last.keys().next().value);
      return 0;
    },
    // Nobody was reached: the tap does not count.
    undo(userId) { last.delete(userId); }
  };
}

module.exports = { onWayMessage, onWayGate, WAIT_MS };
