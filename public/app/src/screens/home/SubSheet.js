import { html } from '../../lib/html.js';
import { useState } from 'preact/hooks';
import { Sheet } from '../../components/Sheet.js';
import { priceOf, cancelText, cancelKey } from '../../domain/subs.js';
import { keepBoth, forgetOk } from '../../data/household.js';
import { showToast } from '../../lib/toast.js';
import { track } from '../../lib/telemetry.js';

// "I want to cancel": the words to send to the business. The app sends
// nothing itself; once they say it is cancelled, a later charge is noticed.
export function SubSheet({ sub, today = new Date(), onClose }) {
  const [busy, setBusy] = useState(false);
  const text = cancelText(sub, today);
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); track('sub_copy'); showToast('ההודעה הועתקה. מדביקים אותה בצ׳אט או במייל של העסק.'); }
    catch (_e) { showToast('ההעתקה לא הצליחה. אפשר לסמן את ההודעה ולהעתיק.'); }
  };
  const done = async () => {
    if (busy) return;
    setBusy(true);
    const key = cancelKey(sub, today);
    try {
      await keepBoth(key);
      track('sub_cancel');
      onClose();
      showToast('נשמר. אם יופיע חיוב חדש בפירוט שתעלו, נגיד לכם.', { undo: () => forgetOk(key).catch(() => showToast('הביטול נכשל. נסו שוב.')) });
    } catch (_e) { setBusy(false); showToast('לא נשמר. נסו שוב.'); }
  };
  return html`<${Sheet} title="לבטל את המנוי" onClose=${onClose}>
    <div class="stack">
      <span class="muted debt-what">${sub.name}, <b class="num">₪${priceOf(sub.amount)}</b>. שולחים לעסק את ההודעה הזאת:</span>
      <div class="loan-plan"><div class="loan-preview"><span class="sub-text">${text}</span></div></div>
      <button type="button" class="btn btn-ghost" onClick=${copy}>להעתיק את ההודעה</button>
      <span class="muted debt-what">לפי החוק בישראל, העסק צריך להפסיק לחייב תוך 3 ימי עסקים. בשירות מחו״ל מבטלים בדרך כלל באתר שלו.</span>
      <button type="button" class="btn" disabled=${busy} onClick=${done}>ביטלתי, לעקוב אחרי החיובים</button>
    </div>
  <//>`;
}
