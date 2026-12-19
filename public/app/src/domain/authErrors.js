// Supabase's sign-in and sign-up errors in plain Hebrew. Newer versions send
// a code (err.code), older ones only the English message; both are read.
// Pure. { text, unconfirmed } — unconfirmed: offer to send the email again.
const BY_CODE = {
  invalid_credentials: 'האימייל או הסיסמה לא נכונים',
  email_not_confirmed: 'צריך לאשר את האימייל לפני הכניסה. בדקו את תיבת הדואר (גם בספאם).',
  user_already_exists: 'כבר יש חשבון עם האימייל הזה. נסו להיכנס, או לאפס סיסמה.',
  email_exists: 'כבר יש חשבון עם האימייל הזה. נסו להיכנס, או לאפס סיסמה.',
  weak_password: 'הסיסמה חלשה מדי. בחרו סיסמה ארוכה יותר, עם אותיות ומספרים.',
  email_address_invalid: 'כתובת האימייל לא נראית תקינה. בדקו שאין בה רווח או טעות.',
  validation_failed: 'כתובת האימייל לא נראית תקינה. בדקו שאין בה רווח או טעות.',
  over_email_send_rate_limit: 'שלחנו כבר כמה מיילים לכתובת הזאת. חכו כמה דקות ונסו שוב.',
  over_request_rate_limit: 'יותר מדי ניסיונות. חכו דקה ונסו שוב.',
  signup_disabled: 'ההרשמה סגורה כרגע. כתבו לנו ונעזור.'
};
const BY_MESSAGE = [
  [/invalid login credentials/i, 'invalid_credentials'],
  [/email not confirmed/i, 'email_not_confirmed'],
  [/already registered|already exists/i, 'user_already_exists'],
  [/password should|weak password|password is known/i, 'weak_password'],
  [/invalid format|valid email|email address .* is invalid/i, 'email_address_invalid'],
  [/email rate limit/i, 'over_email_send_rate_limit'],
  [/rate limit|for security purposes|too many requests/i, 'over_request_rate_limit'],
  [/signups not allowed/i, 'signup_disabled']
];
const NETWORK = /failed to fetch|network|load failed|fetch failed|timeout/i;

export function authErrorText(err, fallback) {
  if (!err) return null;
  let code = String(err.code || '');
  if (!BY_CODE[code]) { const hit = BY_MESSAGE.find(([re]) => re.test(String(err.message || ''))); code = hit ? hit[1] : ''; }
  if (BY_CODE[code]) return { text: BY_CODE[code], unconfirmed: code === 'email_not_confirmed' };
  if (NETWORK.test(String(err.message || '')) || err.name === 'AuthRetryableFetchError') return { text: 'אין חיבור לאינטרנט כרגע. בדקו את החיבור ונסו שוב.', unconfirmed: false };
  return { text: fallback, unconfirmed: false };
}
