import { html } from '../../lib/html.js';
import { useState } from 'preact/hooks';
import { Icon } from '../../components/Icon.js';
import { onMyWay } from '../../data/shopping.js';
import { listText } from '../../domain/shopping.js';
import { track } from '../../lib/telemetry.js';

// "יוצאים לקנות? להודיע בבית": one tap sends a notification to the others in
// the household, so they add what is missing before the shopping starts, and
// what they add then reaches the one on the way. When nobody could get one
// (no one else in the home, or notifications are off on their phones), the
// same message goes out by WhatsApp instead.
export function OnWay({ hid, many, items }) {
  const [state, setState] = useState({ step: 'idle' });
  const waText = 'יוצא/ת לסופר 🛒 חסר משהו? תוסיפו לרשימה באפליקציה או תכתבו לי עכשיו.' +
    (items.length ? '\n\nמה שכבר ברשימה:\n' + listText(items) : '');
  const waHref = 'https://wa.me/?text=' + encodeURIComponent(waText);
  const send = async () => {
    track('shop_on_way');
    if (!many) { setState({ step: 'none' }); return; }
    setState({ step: 'sending' });
    try {
      const r = await onMyWay(hid);
      setState(r && r.reached && r.reached.length ? { step: 'sent', names: r.reached } : { step: 'none' });
    } catch (e) {
      setState({ step: 'error', text: (e && e.message) || 'לא הצלחנו להודיע. נסו שוב.' });
    }
  };
  if (state.step === 'sent') {
    return html`<div class="onway onway-sent" role="status">
      <span class="onway-ic" aria-hidden="true"><${Icon} name="check" size=${18} /></span>
      <span class="onway-txt"><b>הודענו ל${state.names.join(' ול')}</b><small>מה שיוסיפו יופיע כאן מיד, ותקבלו על זה התראה.</small></span>
      <button type="button" class="onway-again" onClick=${send}>להודיע שוב</button>
    </div>`;
  }
  if (state.step === 'none') {
    return html`<div class="onway onway-none" role="status">
      <span class="onway-ic" aria-hidden="true"><${Icon} name="chat" size=${18} /></span>
      <span class="onway-txt"><b>${many ? 'אצל אף אחד בבית ההתראות לא פתוחות' : 'אין עוד מישהו בבית באפליקציה'}</b><small>אפשר לשלוח את אותה הודעה בוואטסאפ, עם מה שכבר ברשימה.</small></span>
      <a class="onway-wa" href=${waHref} target="_blank" rel="noopener" onClick=${() => track('shop_on_way_wa')}>לשלוח בוואטסאפ</a>
    </div>`;
  }
  return html`<div class="onway-wrap">
    <button type="button" class="onway onway-go" onClick=${send} disabled=${state.step === 'sending'}>
      <span class="onway-ic" aria-hidden="true"><${Icon} name="cart" size=${18} /></span>
      <span class="onway-txt"><b>${state.step === 'sending' ? 'מודיעים…' : 'יוצאים לקנות? להודיע בבית'}</b><small>כולם בבית יקבלו התראה ויוסיפו מה שחסר</small></span>
      <span class="onway-go-arrow" aria-hidden="true">‹</span>
    </button>
    ${state.step === 'error' && html`<small class="onway-err" role="alert">${state.text}</small>`}
  </div>`;
}
