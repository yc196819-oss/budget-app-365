// Empty accounts nobody uses: no transactions, nobody else in the
// household, and no sign-in for 3 months. Two weeks before, the person is
// told by email (unless they asked for no emails); signing in once keeps the
// account. Then it is deleted the way "delete my account" deletes it. Pure.

const DAY = 86400000;
const INACTIVE = 90 * DAY;
const NOTICE = 14 * DAY;

// users: [{ id, email, lastSeen (ms), txs, partners, quiet (no emails), keep (the owner) }]
// warned: Map id -> warned at (ms). Returns { warn: [user], remove: [user] }.
function cleanupPlan(users, warned, now = Date.now(), { max = 20 } = {}) {
  const warn = [], remove = [];
  for (const u of users) {
    if (u.keep || u.txs > 0 || u.partners > 0 || !Number.isFinite(u.lastSeen)) continue;
    const idle = now - u.lastSeen;
    if (idle < INACTIVE - NOTICE) continue;
    const at = warned.get(u.id);
    // A warning from before the person last came back does not count.
    if (!at || at < u.lastSeen) { warn.push(u); continue; }
    if (idle >= INACTIVE && now - at >= NOTICE) remove.push(u);
  }
  return { warn, remove: remove.slice(0, max) };
}

// The date it will be deleted, for the email (Israel, d.m.yyyy).
function deleteDate(now = Date.now()) {
  const d = new Date(now + NOTICE);
  return new Intl.DateTimeFormat('he-IL', { timeZone: 'Asia/Jerusalem', day: 'numeric', month: 'numeric', year: 'numeric' }).format(d);
}

function warningMail({ name, date, link }) {
  const hi = name ? 'שלום ' + name + ',' : 'שלום,';
  const text = hi + '\n\nלא נכנסתם ל"התקציב שלנו" כבר 3 חודשים, ואין בחשבון שלכם נתונים. כדי לא לשמור מידע בלי צורך, נמחק את החשבון ב-' + date + '.\n\nרוצים להשאיר אותו? מספיק להיכנס פעם אחת: ' + link + '\n\nאם לא, אין צורך לעשות כלום.';
  const html = '<div dir="rtl" style="font-family:Arial,sans-serif;font-size:16px;line-height:1.7;color:#221A13">'
    + '<p>' + esc(hi) + '</p><p>לא נכנסתם ל"התקציב שלנו" כבר 3 חודשים, ואין בחשבון שלכם נתונים. כדי לא לשמור מידע בלי צורך, נמחק את החשבון ב-<b>' + esc(date) + '</b>.</p>'
    + '<p>רוצים להשאיר אותו? מספיק להיכנס פעם אחת:</p>'
    + '<p><a href="' + esc(link) + '" style="display:inline-block;background:#92490A;color:#fff;text-decoration:none;font-weight:bold;padding:12px 22px;border-radius:12px">להיכנס לחשבון</a></p>'
    + '<p style="color:#6B5948">אם לא, אין צורך לעשות כלום.</p></div>';
  return { subject: 'החשבון שלכם יימחק ב-' + date + ', אלא אם תיכנסו', text, html };
}
const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// Households that hold data (transactions, or two people). Counted by the
// household: it is idle only when nobody in it signed in. After 3 months, a
// friendly reminder (not to those who asked for no emails). After 11 months,
// a warning to every member, always, since it is about deleting their data.
// After 12 months, and at least 30 days after the warning, every member's
// account is deleted the way "delete my account" deletes it. Signing in once
// starts the count again. Never the owner's household. Pure.
const NUDGE_AFTER = 90 * DAY;
const DATA_INACTIVE = 365 * DAY;
const DATA_NOTICE = 30 * DAY;

// homes: [{ id, lastSeen (ms, newest sign-in of any member), members: [{ id, email, name, quiet, keep }] }]
// marks: Map user id -> { nudged (ms), warned (ms) }.
// Returns { nudge: [home], warn: [home], remove: [home] }.
function dataPlan(homes, marks, now = Date.now(), { max = 5 } = {}) {
  const nudge = [], warn = [], remove = [];
  const since = (h, key) => Math.max(0, ...h.members.map((m) => (marks.get(m.id) || {})[key] || 0).filter((t) => t >= h.lastSeen));
  for (const h of homes) {
    if (!h.members.length || h.members.some((m) => m.keep) || !Number.isFinite(h.lastSeen)) continue;
    const idle = now - h.lastSeen;
    if (idle < NUDGE_AFTER) continue;
    const warned = since(h, 'warned');
    if (idle >= DATA_INACTIVE - DATA_NOTICE) {
      if (!warned) warn.push(h);
      else if (idle >= DATA_INACTIVE && now - warned >= DATA_NOTICE) remove.push(h);
      continue;
    }
    if (!since(h, 'nudged')) nudge.push(h);
  }
  return { nudge, warn, remove: remove.slice(0, max) };
}

function deleteDateIn(ms, now = Date.now()) {
  return new Intl.DateTimeFormat('he-IL', { timeZone: 'Asia/Jerusalem', day: 'numeric', month: 'numeric', year: 'numeric' }).format(new Date(now + ms));
}

function shell(paras, link, button) {
  return '<div dir="rtl" style="font-family:Arial,sans-serif;font-size:16px;line-height:1.7;color:#221A13">'
    + paras.map((p) => '<p>' + p + '</p>').join('')
    + '<p><a href="' + esc(link) + '" style="display:inline-block;background:#92490A;color:#fff;text-decoration:none;font-weight:bold;padding:12px 22px;border-radius:12px">' + esc(button) + '</a></p></div>';
}

function nudgeMail({ name, link, unsub }) {
  const hi = name ? 'שלום ' + name + ',' : 'שלום,';
  const body = 'לא נכנסתם ל"התקציב שלנו" כבר 3 חודשים. הנתונים שלכם שמורים ומחכים. כמה דקות בחודש מספיקות כדי לראות לאן הכסף הולך.';
  const text = hi + '\n\n' + body + '\n\nלהיכנס: ' + link + (unsub ? '\n\nלא רוצים מיילים כאלה? ' + unsub : '');
  const html = shell([esc(hi), esc(body)], link, 'להיכנס לחשבון')
    .replace(/<\/div>$/, (unsub ? '<p style="color:#6B5948;font-size:14px"><a href="' + esc(unsub) + '" style="color:#6B5948">לא רוצים מיילים כאלה?</a></p>' : '') + '</div>');
  return { subject: 'הנתונים שלכם מחכים ב"התקציב שלנו"', text, html };
}

function dataWarningMail({ name, date, link }) {
  const hi = name ? 'שלום ' + name + ',' : 'שלום,';
  const body = 'אף אחד מהבית שלכם לא נכנס ל"התקציב שלנו" כבר כמעט שנה. כדי לא לשמור מידע כספי בלי צורך, נמחק את החשבון ואת כל הנתונים שבו ב-';
  const keep = 'רוצים להשאיר אותו? מספיק שאחד מכם ייכנס פעם אחת. אפשר גם להיכנס ולהוריד עותק של הנתונים, בפרופיל, ב"המידע שלנו".';
  const text = hi + '\n\n' + body + date + '.\n\n' + keep + '\n\n' + link;
  const html = shell([esc(hi), esc(body) + '<b>' + esc(date) + '</b>.', esc(keep)], link, 'להיכנס לחשבון');
  return { subject: 'החשבון והנתונים שלכם יימחקו ב-' + date + ', אלא אם תיכנסו', text, html };
}

module.exports = { cleanupPlan, deleteDate, warningMail, INACTIVE, NOTICE, dataPlan, deleteDateIn, nudgeMail, dataWarningMail, NUDGE_AFTER, DATA_INACTIVE, DATA_NOTICE };
