// The family's weekly summary email: Sunday evening, after the couple's
// check-in is made. Only for whoever turned it on in the profile.
// Pure: the server passes the check-in summary, this builds the email.
const { mailShell, escHtml } = require('./ops');

const nis = (n) => '₪' + Math.round(Math.abs(Number(n) || 0)).toLocaleString('en-US');
const heDate = (iso) => Number(String(iso).slice(8, 10)) + '.' + Number(String(iso).slice(5, 7));
const addDays = (iso, n) => new Date(Date.parse(iso + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10);

// One sentence on the week against a usual week.
function weekHeadline(s) {
  const spent = Number(s.spentWeek) || 0, avg = Number(s.avgWeek) || 0;
  if (!spent) return 'השבוע לא נכנסו הוצאות לאפליקציה.';
  if (!avg) return 'השבוע יצאו ' + nis(spent) + '.';
  const diff = spent - avg;
  if (Math.abs(diff) < avg * 0.1) return 'שבוע רגיל: יצאו ' + nis(spent) + ', כמו בשבוע רגיל אצלכם.';
  return diff > 0
    ? 'השבוע יצאו ' + nis(spent) + ', ' + nis(diff) + ' יותר משבוע רגיל אצלכם.'
    : 'השבוע יצאו ' + nis(spent) + ', ' + nis(-diff) + ' פחות משבוע רגיל אצלכם.';
}

// summary: the weekly_checkins summary (week, spentWeek, avgWeek, topCategory, tasksDone, goals).
// decisions: [{ text }] from the check-in.
function familyWeeklyMail(summary, decisions, { link, unsubLink, origin }) {
  const s = summary || {};
  const range = heDate(s.week) + ' עד ' + heDate(addDays(s.week, 6));
  const P = 'margin:0 0 12px;font-size:16px;line-height:1.65;color:#2B2118';
  const lines = [];
  if (s.topCategory && s.topCategory.amount > 0) lines.push('הכי הרבה יצא על ' + s.topCategory.name + ': ' + nis(s.topCategory.amount) + '.');
  if ((s.tasksDone || []).length) lines.push('סגרתם ' + (s.tasksDone.length === 1 ? 'משימה אחת' : s.tasksDone.length + ' משימות') + ' מהיועץ. כל הכבוד.');
  const goals = (s.goals || []).filter((g) => g.pct > 0).slice(0, 3);
  const ds = (decisions || []).map((d) => d.text).filter(Boolean).slice(0, 3);
  const inner = '<p style="margin:0 0 6px;font-size:14px;color:#8A7B6E">השבוע שלכם, ' + escHtml(range) + '</p>'
    + '<p style="margin:0 0 16px;font-size:22px;line-height:1.35;font-weight:bold;color:#2B2118">' + escHtml(weekHeadline(s)) + '</p>'
    + lines.map((l) => '<p style="' + P + '">' + escHtml(l) + '</p>').join('')
    + (goals.length ? '<p style="' + P + '">היעדים: ' + goals.map((g) => escHtml(g.name) + ' ' + g.pct + '%').join(', ') + '.</p>' : '')
    + (ds.length ? '<p style="margin:16px 0 6px;font-size:15px;font-weight:bold;color:#2B2118">החלטות קטנות לשבוע הקרוב</p><ul style="margin:0 0 14px;padding:0 18px 0 0;font-size:15px;line-height:1.7;color:#2B2118">' + ds.map((d) => '<li>' + escHtml(d) + '</li>').join('') + '</ul>' : '')
    + '<table role="presentation" cellpadding="0" cellspacing="0" style="margin:6px 0 4px"><tr><td style="background:#92490A;border-radius:12px"><a href="' + escHtml(link) + '" style="display:inline-block;padding:14px 26px;font-size:16px;font-weight:bold;color:#FFFFFF;text-decoration:none">לפתוח את האפליקציה</a></td></tr></table>';
  const footer = 'קיבלתם את המייל כי ביקשתם סיכום שבועי. <a href="' + escHtml(unsubLink) + '" style="color:#8A7B6E">להפסיק את הסיכום השבועי</a>';
  const text = ['השבוע שלכם, ' + range, weekHeadline(s), ...lines,
    ...(goals.length ? ['היעדים: ' + goals.map((g) => g.name + ' ' + g.pct + '%').join(', ') + '.'] : []),
    ...(ds.length ? ['', 'החלטות קטנות לשבוע הקרוב:', ...ds.map((d) => '- ' + d)] : []),
    '', link, '', 'להפסיק את הסיכום השבועי: ' + unsubLink].join('\n');
  return { subject: 'השבוע שלכם: ' + (s.spentWeek ? nis(s.spentWeek) + ' יצאו' : 'סיכום') + ' (' + range + ')', text, html: mailShell({ origin, inner, footer }) };
}

module.exports = { familyWeeklyMail, weekHeadline };
