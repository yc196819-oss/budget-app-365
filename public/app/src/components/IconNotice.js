import { html } from '../lib/html.js';
import { useEffect, useState } from 'preact/hooks';
import { subscribe, iconChanged, iconSeen } from '../lib/install.js';
import { ShareGlyph } from './InstallCard.js';

// The app has a new icon, on an iPhone where it is installed: iOS keeps the
// icon from the day it was added, so the steps to replace it. Never shown on
// any other device, nor before the icon really changed; once closed, it does
// not come back for the same icon.
export function IconNotice() {
  const [, setTick] = useState(0);
  const [steps, setSteps] = useState(false);
  useEffect(() => subscribe(() => setTick((t) => t + 1)), []);
  if (!iconChanged()) return null;
  return html`<div class="card install-card" role="region" aria-label="אייקון חדש לאפליקציה">
    <div class="install-head">
      <img src="/wallet.svg" alt="" class="install-icon" />
      <span class="stack" style="gap:2px;min-width:0"><b>לאפליקציה יש אייקון חדש</b>
        <span class="muted" style="font-size:13px;line-height:1.5">באייפון הוא מתחלף רק כשמוסיפים אותה מחדש למסך הבית. לא חובה, הכול עובד גם בלי זה.</span></span>
    </div>
    ${steps && html`<ol class="install-steps">
      <li>פותחים בספארי את <b dir="ltr" style="overflow-wrap:anywhere">${location.host}</b>, לוחצים על שיתוף <${ShareGlyph} /> ובוחרים <b>"הוספה למסך הבית"</b></li>
      <li>פותחים מהאייקון החדש, מתחברים ומפעילים שוב התראות</li>
      <li>מסירים את האייקון הישן ממסך הבית</li>
    </ol>`}
    <div class="install-actions">
      ${steps
        ? html`<button type="button" class="btn" onClick=${iconSeen}>הבנתי</button>`
        : html`<button type="button" class="btn" onClick=${() => setSteps(true)}>איך מחליפים</button>
          <button type="button" class="btn-text" onClick=${iconSeen}>לא צריך</button>`}
    </div>
  </div>`;
}
