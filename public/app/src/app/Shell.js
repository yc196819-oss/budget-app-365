import { html } from '../lib/html.js';
import { partnerWord, genderOf } from '../domain/people.js';
import { track, setScreen, deviceKind } from '../lib/telemetry.js';
import { Loading } from '../components/Loading.js';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { tabLabel, TABS } from '../domain/routes.js';
import { dateLabel, initials } from '../domain/format.js';
import { readLocal, writeLocal } from '../lib/storage.js';
import { Icon } from '../components/Icon.js';
import { IS_DEMO } from '../lib/supabase.js';
import { BottomNav } from '../components/BottomNav.js';
import { Sidebar } from '../components/Sidebar.js';
import { AdvisorRail } from '../components/AdvisorRail.js';
import { Sheet } from '../components/Sheet.js';
import { SoonCard } from '../components/SoonCard.js';
import { HomeScreen } from '../screens/home/HomeScreen.js';
import { MoneyScreen } from '../screens/money/MoneyScreen.js';
import { PlansScreen } from '../screens/plans/PlansScreen.js';
import { ShopScreen } from '../screens/shop/ShopScreen.js';
import { AssetsScreen } from '../screens/assets/AssetsScreen.js';
import { TogetherScreen } from '../screens/together/TogetherScreen.js';
import { useDecisions } from '../data/useDecisions.js';
import { pendingCount, unreadTotal } from '../domain/decisions.js';
import { seenAt, onIncoming } from '../data/decisions.js';
import { showToast } from '../lib/toast.js';
import { shortcut, isTyping } from '../domain/shortcuts.js';
import { hrefFor } from '../domain/routes.js';
import { ProfileSheet } from '../screens/profile/ProfileSheet.js';
import { AddSheet } from '../screens/add/AddSheet.js';
import { ImportSheet } from '../screens/import/ImportSheet.js';
import { PictureSheet, PictureCheck } from '../screens/picture/Picture.js';
import { useOwner, isOwnerEmail } from '../lib/owner.js';
import { useShopAsUser, setShopAsUser, useShopAccess } from '../lib/viewAs.js';
import { sharedFiles, dropShared } from '../lib/shared.js';
import { sendToAdvisor, sendRecipe } from '../lib/advisorInbox.js';
import { ShareSheet } from '../screens/import/ShareSheet.js';
import { LearnSheet } from '../screens/learn/LearnSheet.js';
import { ToastHost } from '../components/ToastHost.js';
import { useHousehold } from '../data/useHousehold.js';
import { useProperties } from '../data/property.js';
import { useMedia } from '../lib/useMedia.js';
import { AdvisorPanel } from '../screens/advisor/AdvisorPanel.js';
import { claimRef } from '../data/share.js';
import { parseGo, go, takeGo, OWNER_TARGETS } from '../lib/go.js';
import { useFeedbackUnread } from '../data/feedback.js';
import { GO_TARGETS } from '../content/howto.js';

const SCREENS = { home: HomeScreen, money: MoneyScreen, together: TogetherScreen, shop: ShopScreen, plans: PlansScreen, assets: AssetsScreen };

export function applyTheme(theme) {
  if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;
  else delete document.documentElement.dataset.theme;
}

// Screens seen since the app opened.
const SEEN = new Set();
function finishEntrances(main) {
  for (const a of main.getAnimations({ subtree: true })) {
    const t = a.effect && a.effect.getTiming();
    // CSS entrances only: loops keep going, and transitions answer a press.
    if (a.animationName && a.animationName !== 'landed' && t && t.iterations !== Infinity) a.finish();
  }
}
function revisitScreen(main) {
  if (!main || typeof main.getAnimations !== 'function') return;
  finishEntrances(main);
  // Cards that mount a moment later (after the cached data is read) skip their
  // entrance too, caught the moment they are added, before they are drawn.
  if (typeof MutationObserver === 'function') {
    const mo = new MutationObserver(() => finishEntrances(main));
    mo.observe(main, { childList: true, subtree: true });
    setTimeout(() => mo.disconnect(), 400);
  }
  const screen = main.querySelector(':scope > :not(.topbar):not(.demo-bar)');
  const calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (screen && !calm) screen.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: 'cubic-bezier(.22, 1, .36, 1)' });
}

export function Shell({ tab, session }) {
  setScreen(tab);
  // One overlay at a time: 'profile' | 'add' | 'voice' | 'import' | 'learn' | 'advisor' | 'talk' | null.
  const [overlay, setOverlay] = useState(null);
  const owner = useOwner(session.user && session.user.email);
  // The owner trying the shopping tab as a regular family sees it.
  const shopUser = useShopAsUser();
  // The shopping tab: the owner, and whoever is in a household with him.
  const canShop = useShopAccess(session.user && session.user.id, owner);
  // The account or card an upload is for, when it was started from one.
  const [importFor, setImportFor] = useState(null);
  const [importFile, setImportFile] = useState(null);
  const openImport = (src, file = null) => { setImportFor(src && src.id ? src : null); setImportFile(file); setOverlay('import'); };
  // A file shared to the app from the phone (kept on the device, also through
  // signing in): which account or card it is for, then the usual upload.
  const [shared, setShared] = useState(null);
  useEffect(() => {
    if (!session.household) return;
    sharedFiles().then(async (list) => {
      if (!list.length) return;
      // Words shared (a recipe page's link or text): a recipe for the cart (the owner first).
      if (/^text\//.test(list[0].type || '')) {
        const text = await list[0].text().catch(() => '');
        dropShared();
        if (await isOwnerEmail(session.user && session.user.email)) { sendRecipe({ text }); track('share_recipe'); go('shop'); }
        else showToast('אפשר לשתף לכאן פירוטים (אקסל, PDF או תמונה).');
        return;
      }
      setShared(list[0]); setOverlay('shared'); track('share_in');
    });
  }, [session.household && session.household.household_id]);
  // An upload started from "complete the picture" comes back to it (to its ✓).
  const [backTo, setBackTo] = useState(null);
  // Opened as the advisor's own window (desktop): only the conversation.
  const [solo, setSolo] = useState(() => /^#\/advisor/.test(location.hash));
  useEffect(() => {
    const on = () => setSolo(/^#\/advisor/.test(location.hash));
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  // "Take me there" (the advisor's instant answers): a sheet, or a tab and
  // view, opened fresh (the screen is remounted to read its view).
  const [profileView, setProfileView] = useState('main');
  // Answers to my requests I have not opened yet.
  const answers = useFeedbackUnread(session.user.id);
  const [visit, setVisit] = useState(0);
  // First time on a screen is a show; coming back is about speed. On a screen
  // already seen since the app opened, its entrance (cards rising one by one,
  // bars growing) is skipped, and the screen just fades in. Loops ("loading")
  // keep going. See revisitScreen().
  const mainRef = useRef(null);
  const again = useMemo(() => { const seen = SEEN.has(tab); SEEN.add(tab); return seen; }, [tab, visit]);
  useLayoutEffect(() => { if (again) revisitScreen(mainRef.current); }, [tab, visit]);
  useEffect(() => {
    const on = (e) => {
      // The advisor's own window has no screens: the app opens in another tab, there.
      if (/^#\/advisor/.test(location.hash)) { window.open(location.pathname + '?go=' + encodeURIComponent(e.detail) + '#/home', '_blank'); return; }
      const g = parseGo(e.detail);
      if (g.overlay) { setProfileView(g.view || 'main'); setOverlay(g.overlay); return; }
      setOverlay(null);
      location.hash = g.hash;
      setVisit((n) => n + 1);
    };
    window.addEventListener('app:go', on);
    return () => window.removeEventListener('app:go', on);
  }, []);
  const [theme, setTheme] = useState(() => readLocal('theme', ''));
  const data = useHousehold(session.household?.household_id, session.user.id);
  // The owner's apartments (for now on the owner's board only): an apartment's
  // own bank account is then kept out of the household's month.
  useProperties(owner ? session.household?.household_id : null);
  // The desktop rail and the mobile sheet hold the same advisor; only one is mounted.
  const desktop = useMedia('(min-width: 1024px)');
  // On a narrower computer screen the menu shrinks to icons and the advisor
  // waits behind a button, so the screen itself keeps room. Either can be
  // changed by hand, and the choice is remembered.
  const roomForRail = useMedia('(min-width: 1440px)');
  const roomForNav = useMedia('(min-width: 1180px)');
  const [navPref, setNavPref] = useState(() => readLocal('nav:mini', ''));
  // The advisor on a computer: 'side' (always open next to the screen),
  // 'float' (a small window that can be minimized to the button and brought
  // back) or 'button' (opens over the screen). Chosen once, remembered.
  const [modePref, setModePref] = useState(() => readLocal('advisor:mode', '') || (readLocal('rail:on', '') === '1' ? 'side' : readLocal('rail:on', '') === '0' ? 'button' : ''));
  const [floatOpen, setFloatOpen] = useState(false);
  const navMini = navPref ? navPref === '1' : !roomForNav;
  const advisorMode = modePref || (roomForRail ? 'side' : 'float');
  const railOn = desktop && advisorMode === 'side';
  const floating = desktop && advisorMode === 'float';
  const setMini = (on) => { const v = on ? '1' : '0'; writeLocal('nav:mini', v); setNavPref(v); };
  const setMode = (m) => { writeLocal('advisor:mode', m); setModePref(m); setOverlay((o) => (o === 'advisor' ? null : o)); setFloatOpen(m === 'float'); };
  const openAdvisor = () => (floating ? setFloatOpen(true) : setOverlay('advisor'));
  const askAdvisor = () => {
    if (railOn) { document.querySelector('.rail [aria-label="שאלה ליועץ"]')?.focus(); return; }
    openAdvisor();
    setTimeout(() => document.querySelector('.adv-float [aria-label="שאלה ליועץ"], .sheet [aria-label="שאלה ליועץ"]')?.focus(), 350);
  };
  // Shared decisions: the "together" tab shows how many wait for my answer.
  const dec = useDecisions(session.household?.household_id, session.user.id);
  // Answers waiting for me, plus cards with new messages in their conversation.
  const badges = { together: dec.status === 'ready' ? pendingCount(dec.decisions, dec.votes, session.user.id, Object.keys(data.members || {})) + unreadTotal(dec.decisions, dec.messages || [], session.user.id, (id) => seenAt(id, session.user.id)) : 0 };
  // A new message from the partner while the app is open: a banner, unless that conversation is on the screen.
  useEffect(() => onIncoming((m) => {
    if (document.querySelector('.wa') || document.visibilityState !== 'visible') return;
    const who = m.role === 'ai' ? 'היועץ' : (data.members || {})[m.author_id] || partnerWord(genderOf(data.genders, m.author_id));
    if (navigator.vibrate) navigator.vibrate(30);
    showToast('' + who + ': ' + String(m.text).split('\n')[0].slice(0, 80), { undo: () => { location.hash = '#/together/' + m.decision_id; }, label: 'לפתוח', ms: 6000 });
  }), [data.members]);

  const profile = {
    name: session.household?.display_name || session.user.email.split('@')[0],
    email: session.user.email,
    initials: initials(session.household?.display_name, session.user.email)
  };
  // No saved choice means "follow the system".
  const effectiveTheme = theme || (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
  const toggleTheme = () => {
    const next = effectiveTheme === 'light' ? 'dark' : 'light';
    setTheme(next); writeLocal('theme', next); applyTheme(next);
  };
  // Came from a friend's link: counted once, now that this person is signed in.
  useEffect(() => { claimRef(session.user && session.user.user_metadata && session.user.user_metadata.ref); }, []);
  // Home-screen shortcuts (manifest) and links in our emails:
  // /app/?action=add|voice|ask|talk|picture|import opens
  // that action at once; the parameter is taken off the address.
  useEffect(() => {
    // Came from a button in one of our emails: counted (which email), and the
    // mark taken off the address.
    const fromMail = new URLSearchParams(location.search).get('m');
    if (fromMail && /^[a-z]{3,12}$/.test(fromMail)) {
      track('mail_click_' + fromMail);
      const q = new URLSearchParams(location.search); q.delete('m');
      history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : '') + location.hash);
    }
    // Where a link (or a link opened before signing in) asked to go.
    const target = takeGo();
    if (new URLSearchParams(location.search).get('go')) {
      const q = new URLSearchParams(location.search); q.delete('go');
      history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : '') + location.hash);
    }
    if (target && GO_TARGETS[target]) { setTimeout(() => go(target), 0); return; }
    // The owner's dashboard (the nightly email's button): only for the owner.
    if (target && OWNER_TARGETS.includes(target)) { isOwnerEmail(session.user && session.user.email).then((yes) => { if (yes) go(target); }); return; }
    const action = new URLSearchParams(location.search).get('action');
    if (!action) return;
    history.replaceState(null, '', location.pathname + location.hash);
    track('shortcut');
    if (!session.household) return;
    if (action === 'shared') return; // the file itself is read from the device (above)
    if (action === 'shared-lost') { showToast('הקובץ לא נקלט. פתחו את האפליקציה פעם אחת, ושתפו אותו שוב.'); return; }
    if (action === 'add' || action === 'voice' || action === 'talk' || action === 'picture') setOverlay(action);
    else if (action === 'import') openImport(null);
    else if (action === 'ask') {
      if (railOn) setTimeout(() => document.querySelector('.rail [aria-label="שאלה ליועץ"]')?.focus(), 300);
      else openAdvisor();
    }
  }, []);
  // Opening the app: counted once per launch (who comes back).
  useEffect(() => { track('app_open'); track('open_' + deviceKind()); }, []);
  // Desktop shortcuts: N add, U import, / ask the advisor, 1-5 tabs.
  useEffect(() => {
    if (!desktop) return undefined;
    const onKey = (e) => {
      if (overlay || document.querySelector('.sheet')) return;
      const action = shortcut({ code: e.code, ctrlKey: e.ctrlKey, metaKey: e.metaKey, altKey: e.altKey, typing: isTyping(e.target) });
      if (!action) return;
      e.preventDefault();
      if (action === 'add') setOverlay('add');
      else if (action === 'import' && session.household) setOverlay('import');
      else if (action === 'advisor') askAdvisor();
      else if (action.startsWith('tab:')) location.hash = hrefFor(action.slice(4));
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [desktop, overlay, session.household, railOn, floating]);
  if (solo) {
    return html`<main class="advisor-solo" aria-label="היועץ">
      <header class="rail-head">
        <span class="orb"><${Icon} name="spark" size=${19} stroke=${2.2} /></span>
        <span style="display:flex;flex-direction:column"><b style="font-size:17px">היועץ</b><span class="muted" style="font-size:12px">מכיר את המספרים שלכם</span></span>
      </header>
      ${session.household && data.status === 'ready' ? html`<${AdvisorPanel} data=${data} session=${session} screen="home" />` : html`<${Loading} />`}
      <${ToastHost} />
    </main>`;
  }
  // The shopping tab: for now the owner's and his household's (others try it by a link).
  const tabs = canShop ? TABS : TABS.filter((t) => t.key !== 'shop');
  const shown = !canShop && tab === 'shop' ? 'home' : tab;
  const Screen = SCREENS[shown];
  const title = tabLabel(shown);
  const close = () => setOverlay(null);

  // The "+" in the middle: on the shopping tab it adds to the list (the list
  // takes it when it is on screen); everywhere else, an expense.
  const addFromNav = () => {
    if (tab === 'shop') {
      const e = new CustomEvent('shop-add', { cancelable: true });
      window.dispatchEvent(e);
      if (e.defaultPrevented) return;
    }
    setOverlay('add');
  };
  return html`
    <div class=${'shell' + (tab === 'shop' ? ' on-shop' : '') + (desktop && navMini ? ' nav-mini' : '') + (desktop && !railOn ? ' no-rail' : '') + (floating && floatOpen ? ' float-open' : '')}>
      <${Sidebar} tabs=${tabs} mini=${navMini} onMini=${() => setMini(!navMini)} tab=${tab} badges=${{ ...badges, profile: answers }} profile=${profile} onAdd=${() => setOverlay('add')} onImport=${session.household ? () => openImport(null) : null} onLearn=${() => setOverlay('learn')} onProfile=${() => { setProfileView('main'); setOverlay('profile'); }} />
      <main class="shell-main" ref=${mainRef}>
        ${IS_DEMO && html`<div class="demo-bar" role="note">חשבון הדמו · מה שמשנים כאן נשמר בחשבון הדמו<button type="button" onClick=${() => window.close()}>לסגור את הלשונית</button></div>`}
        <header class="topbar">
          <div class="topbar-title"><small>${dateLabel(new Date())}${data.refreshing && data.status === 'ready' ? html` <span class="refreshing" role="status"><span class="spinner" aria-hidden="true"></span> מתעדכן…</span>` : ''}</small><h1>${title}</h1></div>
          <div class="topbar-actions">
            ${tab === 'home' && session.household && data.status === 'ready' && html`<${PictureCheck} data=${data} onOpen=${() => setOverlay('picture')} />`}
            <button type="button" class="icon-btn only-mobile" aria-label=${answers > 0 ? 'פרופיל והגדרות, יש תשובה לפנייה שלך' : 'פרופיל והגדרות'} style="position:relative" onClick=${() => { setProfileView('main'); setOverlay('profile'); }}>${profile.initials}${answers > 0 && html`<span class="fb-dot" aria-hidden="true">${answers}</span>`}</button>
          </div>
        </header>
        ${session.household ? html`<${Screen} key=${shown + ':' + visit} data=${data} dec=${dec} onAdd=${() => setOverlay('add')} onAddIncome=${() => setOverlay('income')} owner=${tab === 'shop' ? canShop && !(owner && shopUser) : owner} asUser=${owner && tab === 'shop' && shopUser} onOwnerView=${() => setShopAsUser(false)} onImport=${openImport} onPicture=${() => setOverlay('picture')} onLearn=${() => setOverlay('learn')} onAsk=${askAdvisor} userId=${session.user.id} />`
          : html`<${SoonCard} stage="חשבון" title="עוד לא מחוברים למשק בית" items=${['פתחו את הגרסה הנוכחית פעם אחת כדי ליצור משק בית או להצטרף להזמנה, ואז חזרו לכאן']} />`}
      </main>
      ${railOn && html`<${AdvisorRail} data=${data} session=${session} screen=${tab} onFloat=${() => setMode('float')} onHide=${() => setMode('button')} />`}
      ${floating && floatOpen && html`<${AdvisorRail} floating=${true} data=${data} session=${session} screen=${tab} onPin=${() => setMode('side')} onMinimize=${() => setFloatOpen(false)} />`}
      <button type="button" class="ask-fab" onClick=${openAdvisor}><span class="orb"><${Icon} name="spark" size=${18} stroke=${2.2} /></span>שאל את היועץ</button>
      <${BottomNav} tabs=${tabs} tab=${tab} badges=${badges} onAdd=${addFromNav} addLabel=${tab === 'shop' ? 'להוסיף לרשימת הקניות' : 'הוספת הוצאה'} />

      ${overlay === 'profile' && html`<${ProfileSheet} answers=${answers} start=${profileView} profile=${profile} hid=${session.household ? session.household.household_id : null} userId=${session.user.id} theme=${effectiveTheme} onTheme=${toggleTheme} onSignOut=${session.signOut} onClose=${close} />`}
      ${(overlay === 'add' || overlay === 'voice' || overlay === 'income') && session.household && html`<${AddSheet} data=${data} onClose=${close} onImport=${() => openImport(null)} startVoice=${overlay === 'voice'} startIncome=${overlay === 'income'} />`}
      ${overlay === 'talk' && html`<${Sheet} title="שיחה קולית עם היועץ" onClose=${close}>
        ${session.household && data.status === 'ready' ? html`<${AdvisorPanel} data=${data} session=${session} screen=${tab} startTalk=${true} />` : html`<${Loading} />`}
      <//>`}
      ${overlay === 'learn' && html`<${LearnSheet} userId=${session.user.id} householdId=${session.household ? session.household.household_id : null} data=${session.household && data.status === 'ready' ? data : null} onClose=${close} />`}
      ${overlay === 'import' && session.household && data.status === 'ready' && html`<${ImportSheet} key=${importFor ? importFor.id : 'any'} data=${data} source=${importFor} file=${importFile} onClose=${() => { setImportFile(null); setOverlay(backTo); setBackTo(null); }} />`}
      ${overlay === 'shared' && shared && session.household && data.status === 'ready' && html`<${ShareSheet} data=${data} file=${shared} onPick=${(src) => { const f = shared; dropShared(); setShared(null); track('share_pick'); openImport(src, f); }} onClose=${() => { dropShared(); setShared(null); setOverlay(null); }} onAdvisor=${() => { const f = shared; dropShared(); setShared(null); setOverlay(null); track('share_advisor'); sendToAdvisor(f); askAdvisor(); }} onRecipe=${owner ? () => { const f = shared; dropShared(); setShared(null); setOverlay(null); track('share_recipe'); sendRecipe({ file: f }); go('shop'); } : null} />`}
      ${overlay === 'picture' && session.household && data.status === 'ready' && html`<${PictureSheet} data=${data} onClose=${close} onUpload=${(src) => { setBackTo('picture'); openImport(src); }} />`}
      ${overlay === 'advisor' && !railOn && html`<${Sheet} title="היועץ" onClose=${close}>
        ${desktop && html`<span class="adv-modes"><button type="button" class="btn-text rail-pin" onClick=${() => setMode('side')}>להציג קבוע בצד המסך</button> · <button type="button" class="btn-text float-pin" onClick=${() => setMode('float')}>כחלון צף</button></span>`}
        ${session.household && data.status === 'ready' ? html`<${AdvisorPanel} data=${data} session=${session} screen=${tab} />` : html`<${Loading} />`}
      <//>`}
      <${ToastHost} />
    </div>`;
}
