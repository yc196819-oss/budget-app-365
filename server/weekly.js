// The owner's weekly summary email: Saturday night, about the week that
// started on Sunday (Israel time), each number next to the week before.
// Pure: the server gathers the rows, this counts them and builds the email.

const DB_LIMIT = 500 * 1024 * 1024; // the free plan
const DAY = 86400000;

// 'YYYY-MM-DD' in Israel for a time.
function israelDate(t) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(t));
}
const addDays = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * DAY).toISOString().slice(0, 10);

// This week (Sunday to today) and the 7 days before it, as Israel dates.
function weekOf(now = Date.now()) {
  const today = israelDate(now);
  const dow = new Date(today + 'T12:00:00Z').getUTCDay(); // 0 = Sunday
  const from = addDays(today, -dow);
  return { from, to: addDays(from, 6), prevFrom: addDays(from, -7), prevTo: addDays(from, -1), fetchSince: new Date(Date.parse(addDays(from, -8) + 'T00:00:00Z')).toISOString() };
}

// rows: { users, events, minutes, imports, questions, feedback, errors }, owners: [id].
function weekStats(rows, week, owners = []) {
  const skip = new Set(owners);
  const inWeek = (d, which) => (which === 'this' ? d >= week.from && d <= week.to : d >= week.prevFrom && d <= week.prevTo);
  const count = (list, at, who, which) => (list || []).filter((r) => !skip.has(r[who]) && inWeek(israelDate(r[at]), which)).length;
  const one = (which) => ({
    signups: count(rows.users, 'created_at', 'id', which),
    activeHomes: new Set((rows.events || []).filter((e) => e.household_id && !skip.has(e.user_id) && inWeek(israelDate(e.at), which)).map((e) => e.household_id)).size,
    minutes: (rows.minutes || []).filter((m) => !skip.has(m.user_id) && inWeek(String(m.day), which)).reduce((s, m) => s + (Number(m.minutes) || 0), 0),
    uploads: count(rows.imports, 'created_at', 'created_by', which),
    questions: count(rows.questions, 'created_at', 'author_id', which),
    newRequests: count(rows.feedback, 'created_at', 'user_id', which),
    answered: (rows.feedback || []).filter((f) => f.last_by === 'owner' && f.last_at && inWeek(israelDate(f.last_at), which)).length,
    errors: count(rows.errors, 'at', 'user_id', which)
  });
  return { now: one('this'), prev: one('prev') };
}

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const heDate = (d) => { const [y, m, day] = d.split('-'); return Number(day) + '.' + Number(m) + '.' + y.slice(2); };
const hours = (min) => (min >= 60 ? (Math.round(min / 6) / 10).toString() + ' שעות' : min + ' דק\'');
const mb = (b) => Math.round(b / 1024 / 1024) + 'MB';

// "▲ 3 משבוע שעבר", coloured: up is good unless lowerIsBetter.
function delta(now, prev, lowerIsBetter = false) {
  if (now === prev) return { text: 'כמו בשבוע שעבר', color: '#8A7B6E' };
  const up = now > prev, good = lowerIsBetter ? !up : up;
  const diff = Math.abs(now - prev);
  return { text: (up ? '▲ ' : '▼ ') + diff + ' משבוע שעבר', color: good ? '#1A6A42' : '#B3362A' };
}

function tile(value, label, d) {
  return '<td width="33%" valign="top" style="padding:6px">'
    + '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#FAF6F1;border-radius:14px"><tr><td style="padding:14px 12px;text-align:right">'
    + '<div style="font-size:26px;font-weight:bold;color:#2B2118;line-height:1.1">' + esc(value) + '</div>'
    + '<div style="font-size:13px;color:#5B4B3D;margin-top:4px">' + esc(label) + '</div>'
    + (d ? '<div style="font-size:12px;color:' + d.color + ';margin-top:6px">' + esc(d.text) + '</div>' : '')
    + '</td></tr></table></td>';
}
const section = (title, tiles) => '<p style="margin:22px 0 6px;font-size:16px;font-weight:bold;color:#2B2118">' + esc(title) + '</p>'
  + '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 -6px"><tr>' + tiles.join('') + '</tr></table>';

// stats from weekStats; health: { db_bytes, cron_failed: [{ job, n }] } or null; waiting: open requests now; heavyAi: homes near the AI limit.
function weeklyMail({ stats, week, health, waiting = 0, heavyAi = 0, link, origin }) {
  const n = stats.now, p = stats.prev;
  const used = health ? Math.min(100, Math.round((health.db_bytes / DB_LIMIT) * 100)) : null;
  const failed = (health && health.cron_failed) || [];
  const barColor = used == null ? '#8A7B6E' : used >= 80 ? '#B3362A' : used >= 60 ? '#B5791A' : '#1A6A42';
  const range = heDate(week.from) + ' עד ' + heDate(week.to);

  const healthHtml = '<p style="margin:22px 0 8px;font-size:16px;font-weight:bold;color:#2B2118">בריאות המערכת</p>'
    + (health
      ? '<p style="margin:0 0 6px;font-size:14px;color:#5B4B3D">המסד: <b style="color:#2B2118">' + mb(health.db_bytes) + '</b> מתוך 500MB (' + used + '%)</p>'
        + '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#EFE7DC;border-radius:6px"><tr><td style="height:10px;width:' + Math.max(used, 2) + '%;background:' + barColor + ';border-radius:6px"></td><td></td></tr></table>'
      : '<p style="margin:0;font-size:14px;color:#8A7B6E">את גודל המסד לא הצלחנו לקרוא השבוע.</p>')
    + '<p style="margin:12px 0 0;font-size:14px;color:#5B4B3D">שגיאות באפליקציה: <b style="color:#2B2118">' + n.errors + '</b> <span style="color:' + delta(n.errors, p.errors, true).color + '">(' + esc(delta(n.errors, p.errors, true).text) + ')</span></p>'
    + (failed.length
      ? '<p style="margin:8px 0 0;font-size:14px;color:#B3362A">משימות לילה שנכשלו: ' + failed.map((f) => esc(f.job) + ' (' + f.n + ')').join(', ') + '</p>'
      : '<p style="margin:8px 0 0;font-size:14px;color:#1A6A42">✓ כל משימות הלילה עברו בהצלחה</p>');

  const inner = '<p style="margin:0;font-size:13px;color:#8A7B6E">' + esc(range) + '</p>'
    + '<h1 style="margin:4px 0 2px;font-size:24px;color:#2B2118">השבוע שלנו</h1>'
    + '<p style="margin:0;font-size:15px;line-height:1.6;color:#5B4B3D">' + esc(headline(n, p)) + '</p>'
    + section('משתמשים', [tile(n.signups, 'נרשמו', delta(n.signups, p.signups)), tile(n.activeHomes, 'בתים פעילים', delta(n.activeHomes, p.activeHomes)), tile(n.minutes >= 60 ? Math.round(n.minutes / 6) / 10 : n.minutes, n.minutes >= 60 ? 'שעות באפליקציה' : 'דקות באפליקציה', delta(Math.round(n.minutes / 60), Math.round(p.minutes / 60)))])
    + section('שימוש', [tile(n.uploads, 'פירוטים הועלו', delta(n.uploads, p.uploads)), tile(n.questions, 'שאלות ליועץ', delta(n.questions, p.questions)), tile(heavyAi, 'בתים קרובים למגבלת ה-AI', null)])
    + section('פניות', [tile(n.newRequests, 'פניות חדשות', delta(n.newRequests, p.newRequests)), tile(n.answered, 'עניתי', delta(n.answered, p.answered)), tile(waiting, 'מחכות לתשובה', null)])
    + healthHtml
    + '<table role="presentation" cellpadding="0" cellspacing="0" style="margin:24px 0 0"><tr><td style="background:#92490A;border-radius:12px"><a href="' + esc(link) + '" style="display:inline-block;padding:13px 24px;font-size:15px;font-weight:bold;color:#FFFFFF;text-decoration:none">ללוח הבעלים</a></td></tr></table>';

  const html = '<!doctype html><html lang="he" dir="rtl"><body style="margin:0;padding:0;background:#F3EDE6">'
    + '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F3EDE6"><tr><td align="center" style="padding:24px 12px">'
    + '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" dir="rtl" style="max-width:600px;font-family:Arial,Helvetica,sans-serif;text-align:right">'
    + '<tr><td style="padding:0 4px 14px"><table role="presentation" cellpadding="0" cellspacing="0"><tr>'
    + '<td><img src="' + esc(origin) + '/wallet-192.png" width="40" height="40" alt="" style="display:block;border:0;border-radius:10px"></td>'
    + '<td style="padding-right:10px;font-size:19px;font-weight:bold;color:#2B2118">התקציב שלנו · סיכום שבועי</td></tr></table></td></tr>'
    + '<tr><td style="background:#FFFFFF;border-radius:18px;padding:26px 22px;box-shadow:0 1px 3px rgba(0,0,0,.06)">' + inner + '</td></tr>'
    + '<tr><td style="padding:16px 8px 0;font-size:12px;line-height:1.7;color:#8A7B6E;text-align:center">נשלח רק לבעלים, כל מוצאי שבת. החשבונות שלך לא נספרים.</td></tr>'
    + '</table></td></tr></table></body></html>';

  const line = (label, now, prev) => label + ': ' + now + (prev == null ? '' : ' (שבוע שעבר: ' + prev + ')');
  const text = ['השבוע שלנו, ' + range, headline(n, p), '',
    'משתמשים', line('נרשמו', n.signups, p.signups), line('בתים פעילים', n.activeHomes, p.activeHomes), line('באפליקציה', hours(n.minutes), hours(p.minutes)), '',
    'שימוש', line('פירוטים הועלו', n.uploads, p.uploads), line('שאלות ליועץ', n.questions, p.questions), line('בתים קרובים למגבלת ה-AI', heavyAi), '',
    'פניות', line('פניות חדשות', n.newRequests, p.newRequests), line('עניתי', n.answered, p.answered), line('מחכות לתשובה', waiting), '',
    'בריאות המערכת', health ? 'המסד: ' + mb(health.db_bytes) + ' מתוך 500MB (' + used + '%)' : 'גודל המסד לא נקרא', line('שגיאות באפליקציה', n.errors, p.errors),
    failed.length ? 'משימות לילה שנכשלו: ' + failed.map((f) => f.job + ' (' + f.n + ')').join(', ') : 'כל משימות הלילה עברו בהצלחה', '', link].join('\n');

  return { subject: 'סיכום שבועי: ' + n.activeHomes + ' בתים פעילים, ' + n.signups + ' נרשמו (' + range + ')', text, html };
}

// One sentence about the week.
function headline(n, p) {
  if (!n.activeHomes && !n.signups) return 'שבוע שקט: אף אחד לא נכנס.';
  const bits = [];
  if (n.activeHomes > p.activeHomes) bits.push('יותר בתים פעילים מבשבוע שעבר');
  else if (n.activeHomes < p.activeHomes) bits.push('פחות בתים פעילים מבשבוע שעבר');
  if (n.signups) bits.push(n.signups === 1 ? 'נרשם אחד חדש' : n.signups + ' נרשמו');
  return bits.length ? bits.join(', ') + '.' : 'שבוע דומה לקודם.';
}

module.exports = { weekOf, weekStats, weeklyMail, israelDate, DB_LIMIT };
