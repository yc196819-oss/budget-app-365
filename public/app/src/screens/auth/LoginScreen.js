import { html } from '../../lib/html.js';
import { setScreen } from '../../lib/telemetry.js';
import { InstallCard } from '../../components/InstallCard.js';
import { Icon } from '../../components/Icon.js';
import { useEffect, useState } from 'preact/hooks';
import { oauthErrorText } from '../../lib/oauthError.js';
import { sharedFiles, dropShared } from '../../lib/shared.js';
import { sb } from '../../lib/supabase.js';
import { readLocal } from '../../lib/storage.js';
import { PENDING_INVITE } from '../../data/onboarding.js';
import { consentData } from '../../domain/legal.js';
import { rememberGo } from '../../lib/go.js';

import { authErrorText } from '../../domain/authErrors.js';

export function LoginScreen() {
  setScreen('login');
  // Came from a link to a place in the app: go there once signed in.
  useEffect(() => { rememberGo(); }, []);
  // A new person who came from an invite link starts on sign-up.
  const [mode, setMode] = useState(() => (readLocal(PENDING_INVITE, '') ? 'register' : 'login'));
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  // Back from Google with an error in the address: say what happened, once,
  // and take it out of the address.
  // A file shared from the phone before signing in: it waits on the device.
  const [waiting, setWaiting] = useState('');
  useEffect(() => { sharedFiles().then((l) => setWaiting(l.length ? l[0].name : '')); }, []);
  const [error, setError] = useState(() => {
    const text = oauthErrorText(location.search, location.hash);
    if (text) { try { history.replaceState(null, '', location.pathname); } catch (_e) { /* old browser */ } }
    return text;
  });
  const [notice, setNotice] = useState('');
  const [agreed, setAgreed] = useState(false);
  // Signed up but never clicked the link: send the confirmation email again.
  const [unconfirmed, setUnconfirmed] = useState(false);
  const fail = (err, fallback) => { const t = authErrorText(err, fallback); setError(t.text); setUnconfirmed(t.unconfirmed); };
  const resend = async () => {
    setBusy(true);
    const { error: err } = await sb.auth.resend({ type: 'signup', email: email.trim(), options: { emailRedirectTo: location.origin + '/app/' } });
    setBusy(false);
    if (err) { fail(err, 'לא הצלחנו לשלוח שוב. נסו בעוד דקה.'); return; }
    setError(''); setUnconfirmed(false);
    setNotice('שלחנו שוב את מייל האימות לכתובת ' + email.trim() + '. לחצו על הקישור בו, ותחזרו לכאן.');
  };

  const submit = async (e) => {
    e.preventDefault();
    setError(''); setNotice(''); setUnconfirmed(false);
    if (!email.trim() || !password) { setError('נא למלא אימייל וסיסמה'); return; }
    if (mode === 'register' && password.length < 8) { setError('סיסמה של 8 תווים לפחות'); return; }
    if (mode === 'register' && !agreed) { setError('כדי להירשם צריך לאשר את תנאי השימוש ומדיניות הפרטיות'); return; }
    setBusy(true);
    if (mode === 'register') {
      const invite = readLocal(PENDING_INVITE, '');
      const { data, error: err } = await sb.auth.signUp({
        email: email.trim(),
        password,
        // The friend's code goes with the account: the confirmation link often
        // opens in another browser (the mail app's), where it is not saved.
        options: { data: { display_name: name.trim() || email.trim().split('@')[0], invite_code: invite || undefined, ref: readLocal('ref', '') || undefined, ...consentData() }, emailRedirectTo: location.origin + '/app/' }
      });
      setBusy(false);
      if (err) { fail(err, 'ההרשמה נכשלה. נסו שוב.'); return; }
      // With email confirmation on, there is no session until the link is clicked.
      if (!data.session) setNotice('נרשמתם! שלחנו מייל לאימות לכתובת ' + email.trim() + '. לחצו על הקישור בו, ותחזרו לכאן.');
      return;
    }
    const { error: err } = await sb.auth.signInWithPassword({ email: email.trim(), password });
    setBusy(false);
    if (err) fail(err, 'הכניסה נכשלה. נסו שוב.');
  };

  // Google: back to the main address (already allowed in Supabase, as in the
  // previous version), which forwards to /app/ with the sign-in intact.
  const google = async () => {
    setError(''); setNotice(''); setBusy(true);
    const { error: err } = await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + '/', queryParams: { prompt: 'select_account' } } });
    if (err) { setBusy(false); setError('ההתחברות עם Google נכשלה. נסו שוב, או היכנסו עם אימייל.'); }
  };

  const reset = async () => {
    setError(''); setNotice('');
    if (!email.trim()) { setError('כתבו קודם את האימייל, ואז לחצו שוב'); return; }
    const { error: err } = await sb.auth.resetPasswordForEmail(email.trim(), { redirectTo: location.origin + '/app/' });
    if (err) fail(err, 'לא הצלחנו לשלוח מייל. נסו שוב בעוד רגע.');
    else setNotice('אם האימייל רשום, נשלח אליו קישור לאיפוס הסיסמה.');
  };

  return html`
    <main class="login">
      <div class="brand-login"><img class="brand-mark" src="/wallet.svg" alt="" /><b class="display" style="font-size:22px">התקציב שלנו</b></div>
      ${waiting ? html`<div class="share-wait" role="status"><span class="share-ext">${(waiting.split('.').pop() || '').slice(0, 4).toUpperCase()}</span><span><b><bdi>${waiting}</bdi> מחכה לך</b>אחרי הכניסה נמשיך ישר להעלאה. <button type="button" class="pg-link faint" style="padding:0" onClick=${() => { dropShared(); setWaiting(''); }}>לבטל</button></span></div>`
        : html`<h1 class="display" style="font-size:36px;line-height:1.1;margin:0">לדעת בכל רגע כמה נשאר להוציא</h1>`}
      <div class="seg" role="group" aria-label="כניסה או הרשמה">
        <button type="button" aria-pressed=${String(mode === 'login')} onClick=${() => { setMode('login'); setError(''); setNotice(''); }}>כניסה</button>
        <button type="button" aria-pressed=${String(mode === 'register')} onClick=${() => { setMode('register'); setError(''); setNotice(''); }}>הרשמה</button>
      </div>
      <button type="button" class="btn btn-google" onClick=${google} disabled=${busy}>
        <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9 3.5l6.7-6.7C35.6 2.4 30.2 0 24 0 14.6 0 6.6 5.4 2.7 13.3l7.8 6C12.4 13.6 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.5 5.8c4.4-4 7.1-10 7.1-17.5z"/><path fill="#FBBC05" d="M10.5 28.7c-.5-1.4-.8-3-.8-4.7s.3-3.3.8-4.7l-7.8-6C1 16.6 0 20.2 0 24s1 7.4 2.7 10.7l7.8-6z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.5-5.8c-2.1 1.4-4.8 2.3-8.4 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.8 6C6.6 42.6 14.6 48 24 48z"/></svg>
        ${mode === 'register' ? 'הרשמה עם Google' : 'כניסה עם Google'}
      </button>
      <div class="or-line" aria-hidden="true"><span>או עם אימייל</span></div>
      <form class="stack" onSubmit=${submit} noValidate>
        ${mode === 'register' && html`<label class="field"><span>איך לקרוא לכם?</span>
          <input class="input" autocomplete="given-name" value=${name} onInput=${(e) => setName(e.target.value)} /></label>`}
        <label class="field"><span>אימייל</span>
          <input class="input" type="email" autocomplete="email" dir="ltr" value=${email} onInput=${(e) => setEmail(e.target.value)} /></label>
        <label class="field"><span>סיסמה</span>
          <input class="input" type="password" autocomplete=${mode === 'register' ? 'new-password' : 'current-password'} dir="ltr" value=${password} onInput=${(e) => setPassword(e.target.value)} /></label>
        ${mode === 'register' && html`<label class="check terms-check"><input type="checkbox" checked=${agreed} onChange=${(e) => setAgreed(e.target.checked)} />
          <span>קראתי ואישרתי את <a href="/terms" target="_blank" rel="noopener">תנאי השימוש</a> ואת <a href="/privacy" target="_blank" rel="noopener">מדיניות הפרטיות</a></span></label>`}
        ${error && html`<p class="error" role="alert">${error}</p>`}
        ${unconfirmed && html`<button class="btn btn-ghost" type="button" disabled=${busy} onClick=${resend}>לשלוח שוב את מייל האימות</button>`}
        ${notice && html`<p class="notice" role="status">${notice}</p>`}
        <button class="btn" type="submit" disabled=${busy}>${busy ? '…' : mode === 'register' ? 'הרשמה' : 'כניסה'}</button>
        ${mode === 'login' && html`<button class="btn-text" type="button" onClick=${reset}>שכחתי סיסמה</button>`}
      </form>
      <p class="login-safe" role="note"><${Icon} name="shield" size=${18} /><span>בלי חיבור לבנק ובלי סיסמת בנק. החיבור מוצפן, כל משק בית רואה רק את הנתונים שלו, וכניסה ממכשיר חדש מאושרת בקוד. <a href="/security">איך אנחנו שומרים עליכם</a></span></p>
      <a class="soc-badge" href="https://supabase.com/security" target="_blank" rel="noopener" aria-label="הנתונים מאוחסנים בשרתים בתקן SOC 2 Type 2. פתיחת דף האבטחה של ספק השרתים">
        <${Icon} name="shield" size=${30} stroke=${1.8} />
        <span><b dir="ltr">SOC 2 Type 2</b><small>הנתונים שמורים בשרתים בתקן אבטחה בינלאומי</small></span>
      </a>
      <${InstallCard} always=${true} />
      <a class="btn-text" href="/download" style="text-align:center">הורדת האפליקציה לטלפון</a>
      <p class="faint legal-links" style="font-size:13px"><a href="/terms">תנאי שימוש</a> · <a href="/privacy">מדיניות פרטיות</a> · <a href="/accessibility">הצהרת נגישות</a></p>
    </main>`;
}
