// The owner's kashrut review: which products wait, what each source says,
// and when a certifier may be confirmed. Shared by the server and the app.
// The rules: no confirmation without a source the owner can check (a link,
// who said it, when, and not a secondary source); sources that disagree go
// to "conflict"; "no source found" needs a note and is never shown to
// families; a confirmation older than a year is checked again.
import { isCert, certFromText } from './prices.js';

export const STATUS = {
  pending: 'מחכה לבדיקה',
  manual: 'יש מקור, מחכה לאישור',
  conflict: 'מקורות סותרים',
  verified: 'אושר',
  missing: 'לא נמצא מקור',
  free: 'לא צריך כשרות'
};
export const KINDS = {
  authority: 'גוף הכשרות (תעודה או מאגר רשמי)',
  package: 'תווית האריזה',
  maker: 'היצרן או היבואן',
  other: 'מקור משני (אתר רשת, השוואת מחירים)'
};
// The lists on the owner's tab, and which statuses each one shows.
export const VIEWS = {
  todo: { name: 'לבדיקה', statuses: ['manual', 'pending'] },
  conflict: { name: 'סותר', statuses: ['conflict'] },
  due: { name: 'לבדוק שוב', statuses: ['verified'], due: true },
  verified: { name: 'אושר', statuses: ['verified'] },
  missing: { name: 'לא נמצא', statuses: ['missing'] }
};
export const RECHECK_DAYS = 365;

const clip = (s, n) => String(s == null ? '' : s).trim().slice(0, n);
const today = (now) => new Date(now.getTime() + 2 * 3600000).toISOString().slice(0, 10);

// A link that can be opened: http(s), no user or password in it.
export function sourceUrl(value) {
  try {
    const u = new URL(String(value || '').trim());
    if ((u.protocol === 'https:' || u.protocol === 'http:') && !u.username && !u.password && u.href.length <= 500) return u.href;
  } catch (_e) { /* not a link */ }
  return '';
}

// A source as the owner typed it, checked. The certifier is one of ours
// (picked, or read from the words as written), or null when the words name
// one we do not know.
export function readSource(input, now = new Date()) {
  const i = input || {};
  const text = clip(i.cert_text, 80);
  const cert = isCert(i.cert) ? i.cert : certFromText(text);
  const url = sourceUrl(i.url);
  const issuer = clip(i.issuer, 120);
  const kind = Object.prototype.hasOwnProperty.call(KINDS, i.kind) ? i.kind : '';
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(i.source_date || '')) ? String(i.source_date) : '';
  if (!text && !cert) return { error: 'מה כתוב במקור? בחרו כשרות או כתבו אותה.' };
  if (!url) return { error: 'צריך קישור למקור (מתחיל ב-https://).' };
  if (issuer.length < 2) return { error: 'מי אמר את זה? כתבו את שם הגוף או האתר.' };
  if (!kind) return { error: 'בחרו איזה סוג מקור זה.' };
  if (!date || Number.isNaN(Date.parse(date))) return { error: 'צריך תאריך של המקור או של הבדיקה.' };
  if (date > today(now)) return { error: 'התאריך עוד לא הגיע.' };
  return { source: { cert_text: text || cert, cert: cert || null, url, issuer, kind, source_date: date, note: clip(i.note, 300) || null } };
}

// Can this source alone confirm the product's certifier?
export function canVerify(s) {
  return !!(s && isCert(s.cert) && sourceUrl(s.url) && s.issuer && s.source_date && s.kind && s.kind !== 'other');
}

// Do the sources disagree about the certifier?
const said = (s) => s.cert || clip(s.cert_text, 80).normalize('NFKC').toLowerCase().replace(/\s+/g, ' ');
export function disagree(sources) {
  return new Set((sources || []).map(said).filter(Boolean)).size > 1;
}

// The status after a source is added. A product already confirmed stays
// confirmed unless the new source disagrees with it.
export function statusAfterSource(status, sources) {
  if (disagree(sources)) return 'conflict';
  if (status === 'verified' || status === 'conflict') return status;
  return 'manual';
}

// May the owner confirm `cert` from this source? An error in Hebrew, or null.
export function verifyProblem({ status, sources, sourceId, note }) {
  const s = (sources || []).find((x) => x.id === sourceId);
  if (!s) return 'בחרו את המקור שעליו האישור נשען.';
  if (!canVerify(s)) return s.kind === 'other' ? 'מקור משני לא מספיק לאישור. הוסיפו את תעודת הכשרות, האריזה או היצרן.' : 'במקור הזה חסר משהו: כשרות מהרשימה, קישור, מי אמר ותאריך.';
  if ((status === 'conflict' || disagree(sources)) && clip(note, 300).length < 3) return 'המקורות סותרים: כתבו בהערה למה בחרתם במקור הזה.';
  return null;
}

// "No source found" needs a word on where it was looked for.
export function missingProblem(note) {
  return clip(note, 300).length < 3 ? 'כתבו בקצרה איפה חיפשתם.' : null;
}

// A confirmation older than a year is due for a new look.
export function isDue(review, now = new Date()) {
  if (!review || review.status !== 'verified' || !review.decided_at) return false;
  return now.getTime() - Date.parse(review.decided_at) > RECHECK_DAYS * 86400000;
}
export const dueBefore = (now = new Date()) => new Date(now.getTime() - RECHECK_DAYS * 86400000).toISOString();

// Which products first: what families put on their lists, then what most
// chains sell (the same product in many chains is a common one).
export const priorityOf = (families, chains) => (Number(families) || 0) * 100 + (Number(chains) || 0);
