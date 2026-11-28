// "Enjoying it? Tell your friends": the message, the link with the sharer's
// code, and where to send it when the phone has no share sheet. Pure.

export const REF_RE = /^[0-9a-f]{6}$/;

export function shareLink(origin, code) {
  return String(origin || '').replace(/\/$/, '') + '/app/' + (REF_RE.test(String(code || '')) ? '?ref=' + code : '');
}

export function shareText(link) {
  // Plain text (an email from Gmail or Outlook and a chat message can carry
  // nothing else), laid out to read well in both: a greeting, one line on
  // what it is, short lines that each start with a picture, and the link
  // on a line of its own so it stays whole and clickable.
  return [
    'היי! 👋',
    '',
    'רציתי להמליץ לך על "התקציב שלנו": אפליקציה בעברית ובחינם, שעוזרת לנהל את הכסף של הבית.',
    '',
    'מה יש בה:',
    '',
    '📊  מעלים פירוט אשראי ורואים בדיוק לאן הכסף הולך',
    '💰  רואים כמה נשאר להוציא החודש, ומה צפוי בחודשים הקרובים',
    '💬  יועץ חכם שעונה על כל שאלה על הכסף שלכם',
    '👫  אפשר לנהל ביחד עם בן או בת הזוג',
    '✅  פתוח גם למשתמשי נטפרי',
    '',
    'ההרשמה לוקחת דקה, דרך הקישור הזה:',
    '👈 ' + link
  ].join('\n');
}

export const SHARE_TITLE = 'המלצה: "התקציב שלנו", ניהול התקציב של הבית בחינם';

// For a computer (no share sheet, or the computer's own one, which often has
// no email and no WhatsApp): Gmail in the browser (many have no mail
// program, so a mailto link does nothing), the mail program, WhatsApp, and
// copying the text.
export function shareTargets(link) {
  const text = shareText(link);
  return {
    whatsapp: 'https://wa.me/?text=' + encodeURIComponent(text),
    gmail: 'https://mail.google.com/mail/?view=cm&fs=1&su=' + encodeURIComponent(SHARE_TITLE) + '&body=' + encodeURIComponent(text),
    email: 'mailto:?subject=' + encodeURIComponent(SHARE_TITLE) + '&body=' + encodeURIComponent(text),
    text
  };
}

// The phone's share sheet only on a phone or tablet. On a computer the
// browser's share sheet (Windows, Chrome) usually offers neither email nor a
// chat, so the buttons are shown at once instead.
export function wantsShareSheet(nav, coarse) {
  return !!(nav && typeof nav.share === 'function') && !!coarse;
}

// A "?ref=" in the address when someone arrives from a friend's link.
export function refFrom(search) {
  try {
    const r = new URLSearchParams(String(search || '')).get('ref');
    return r && REF_RE.test(r) ? r : null;
  } catch (_e) { return null; }
}
