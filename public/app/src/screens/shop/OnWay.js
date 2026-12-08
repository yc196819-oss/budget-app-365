import { html } from '../../lib/html.js';
import { useState } from 'preact/hooks';
import { Icon } from '../../components/Icon.js';
import { onMyWay } from '../../data/shopping.js';
import { listText } from '../../domain/shopping.js';
import { track } from '../../lib/telemetry.js';

// "יוצאים לקנות? להודיע בבית": one tap sends a notification to the others in
// the household, so they add what is missing before the shopping starts.
// When nobody could get one (no one else in the home, or notifications are
// off on their phones), the same message goes out by WhatsApp instead.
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
    return html`<div class="shop-onway done" role="status">
      <${Icon} name="check" size=${16} /><span>הודענו ל${state.names.join(' ול')}. מה שיוסיפו יופיע כאן מיד.</span>
    </div>`;
  }
  if (state.step === 'none') {
    return html`<div class="shop-onway none" role="status">
      <span>${many ? 'אצל אף אחד בבית ההתראות לא פתוחות.' : 'אין עוד מישהו בבית באפליקציה.'} אפשר לשלוח בוואטסאפ:</span>
      <a class="btn btn-ghost shop-onway-wa" href=${waHref} target="_blank" rel="noopener" onClick=${() => track('shop_on_way_wa')}><${Icon} name="chat" size=${16} />לשלוח בוואטסאפ</a>
    </div>`;
  }
  return html`<div class="shop-onway-wrap">
    <button type="button" class="shop-onway" onClick=${send} disabled=${state.step === 'sending'}>
      <${Icon} name="cart" size=${16} /><span>${state.step === 'sending' ? 'מודיעים…' : 'יוצאים לקנות? להודיע בבית'}</span>
    </button>
    ${state.step === 'error' && html`<small class="shop-onway-err" role="alert">${state.text}</small>`}
  </div>`;
}
