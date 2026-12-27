import { html } from '../../lib/html.js';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Icon } from '../../components/Icon.js';
import { Loading } from '../../components/Loading.js';
import { spokenList, parseItems, aisleOf, grouped, usual, previousList, onList, listText, perWeek, suggestNames, similarOnList, stepQty, onListAs, commonNames } from '../../domain/shopping.js';
import { readLocal, writeLocal } from '../../lib/storage.js';
import { useFlip } from '../../lib/flip.js';
import { categoryRows } from '../../domain/money.js';
import { periodOf, periodShare } from '../../domain/period.js';
import { money } from '../../domain/format.js';
import { useShopping, addItems, setDone, removeItem, finishShopping, getArea, setArea, loadLists, createList, deleteList, restoreList, updateItem, renameList, toldAdded } from '../../data/shopping.js';
import { ShopLists } from './ShopLists.js';
import { listOf, cleanName, listRows } from '../../domain/shopLists.js';
import { canListen, listen } from '../../lib/speech.js';
import { showToast } from '../../lib/toast.js';
import { pasteList } from '../../lib/pasteList.js';
import { track } from '../../lib/telemetry.js';
import { go } from '../../lib/go.js';
import { PricePanel, PriceTeaser } from './PricePanel.js';
import { CartBuilder } from './CartBuilder.js';
import { StoreMode } from './StoreMode.js';
import { FinishSheet, TripsSheet } from './Trips.js';
import { loadTrips } from '../../data/shopTrips.js';
import { takeRecipe } from '../../lib/advisorInbox.js';
import { Receipts } from './Receipts.js';
import { loadReceipts } from '../../data/receipts.js';
import { shopShortcut, isTyping } from '../../domain/shortcuts.js';
import { useMedia } from '../../lib/useMedia.js';
import { Sheet } from '../../components/Sheet.js';
import { InviteSheet } from './InviteSheet.js';
import { OnWay } from './OnWay.js';
import { useListPrices } from '../../data/useListPrices.js';

// The food budget of this month, from the goals tab: the category named
// food (אוכל / מזון) or the one holding the supermarket.
function foodBudget(data, today) {
  const food = data.categories.find((c) => !c.parent_id && /אוכל|מזון/.test(c.name))
    || data.categories.find((c) => !c.parent_id && data.categories.some((s) => s.parent_id === c.id && /סופר/.test(s.name)));
  if (!food) return null;
  const b = data.budgets.find((x) => x.category_id === food.id);
  const budget = b ? Number(b.monthly_amount) || 0 : 0;
  if (!budget) return null;
  // This month as the household counts it (from its own start day).
  const start = data.monthStartDay || 1;
  const row = categoryRows(data.txs, data.categories, data.budgets, [periodOf(today, start)], (t, p) => periodShare(t, p, start)).find((r) => r.id === food.id);
  const spent = row ? row.spent : 0;
  return { name: food.name, budget, spent, left: budget - spent };
}


// A price on the list: agorot shown (₪6.20).
const money2 = (n) => '₪' + (Math.round(n * 100) / 100).toFixed(2);

const AISLE_ICON = { deli: 'jar', produce: 'leaf', bakery: 'bread', dairy: 'milk', meat: 'fish', dry: 'jar', frozen: 'snow', drinks: 'cup', clean: 'drop', care: 'drop', baby: 'baby', other: 'cart' };

// What this tab is for, the first time (and again from "מה זה?"): not just a
// list, help to spend less at the supermarket.
const INTRO_KEY = 'shop:intro-seen';
const BENEFITS = [
  ['cart', 'לא קונים פעמיים', 'רשימה אחת לכל הבית. מה שאחד מוסיף או מסמן, השני רואה מיד.'],
  ['chart', 'לא חורגים מהתקציב', 'ליד הרשימה רואים כמה נשאר לסופר החודש, וכמה אפשר להוציא בכל שבוע.'],
  ['check', 'פחות קניות דחף', 'קונים לפי רשימה, עם מה שקניתם בפעם הקודמת ומה שאתם קונים בדרך כלל.']
];
function Intro({ onClose }) {
  return html`<section class="card shop-intro" aria-labelledby="shop-intro-h">
    <div class="shop-intro-head"><span class="shop-intro-ic"><${Icon} name="spark" size=${20} /></span>
      <div><h2 id="shop-intro-h">קניות חכמות: עוזרים לכם לחסוך בסופר</h2><span class="muted">לא עוד רשימת קניות. כך זה עוזר לכם להוציא פחות:</span></div></div>
    <ul class="shop-benefits">${BENEFITS.map(([ic, t, d]) => html`<li key=${t}><span class="shop-b-ic"><${Icon} name=${ic} size=${18} /></span><span><b>${t}</b><span class="muted">${d}</span></span></li>`)}</ul>
    <button type="button" class="btn shop-intro-ok" onClick=${onClose}>הבנתי, בואו נתחיל</button>
  </section>`;
}

// The full price comparison in a place of its own, not above the list: the
// whole screen on a phone (the list waits behind it, where it was), a panel at
// the side on a computer (the list stays in view beside it). Escape closes it;
// focus goes in, and back to where it was.
function PriceLayer({ onClose, children }) {
  const box = useRef(null);
  const closer = useRef(onClose);
  closer.current = onClose;
  useEffect(() => {
    const prev = document.activeElement;
    if (box.current) box.current.focus({ preventScroll: true });
    const esc = (e) => { if (e.key === 'Escape' && !document.querySelector('.sheet')) closer.current(); };
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('keydown', esc); if (prev && prev.focus) prev.focus({ preventScroll: true }); };
  }, []);
  // (The page behind is not locked: the layer covers it and keeps its own
  // scrolling, and the list keeps its place for when the layer closes.)
  return html`<div class="price-layer" role="dialog" aria-modal="true" aria-label="כמה הרשימה תעלה" tabIndex="-1" ref=${box}>${children}</div>`;
}

// A new home's empty list: what most homes buy, one tap each.
const STARTERS = ['חלב', 'לחם', 'ביצים', 'עגבניות', 'מלפפונים', 'גבינה לבנה', 'אורז', 'נייר טואלט'];

// The list's "⋯" menu: everything that is not adding or buying, in one place
// (share, the advisor, a receipt, past shopping, delete), so the screen itself
// is the list. Closes on a choice, Escape or a tap outside.
function ListMenu({ canShare, mailHref, waHref, onCopy, onAsk, onReceipt, onTrips, onWhat, onRename = null, onDelete }) {
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  const isOpen = useRef(false);
  isOpen.current = open;
  useEffect(() => {
    const out = (e) => { if (isOpen.current && box.current && !box.current.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (isOpen.current && e.key === 'Escape') { setOpen(false); box.current?.querySelector('button')?.focus(); } };
    document.addEventListener('pointerdown', out);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', out); document.removeEventListener('keydown', esc); };
  }, []);
  const pick = (fn) => () => { setOpen(false); fn(); };
  const off = !canShare;
  return html`<span class="shop-menu" ref=${box}>
    <button type="button" class="icon-btn shop-menu-btn" aria-label="עוד פעולות לרשימה" aria-expanded=${open} aria-controls="shop-menu-list" onClick=${() => setOpen(!open)}><span aria-hidden="true">⋯</span></button>
    ${open && html`<span class="shop-menu-list" id="shop-menu-list">
      <small class="shop-menu-h">לשתף את הרשימה</small>
      <a class="btn-text" href=${mailHref} aria-disabled=${String(off)} onClick=${() => setOpen(false)}><${Icon} name="mail" size=${17} />לשלוח במייל</a>
      <a class="btn-text" href=${waHref} target="_blank" rel="noopener" aria-disabled=${String(off)} onClick=${() => setOpen(false)}><${Icon} name="chat" size=${17} />וואטסאפ</a>
      <button type="button" class="btn-text" disabled=${off} onClick=${pick(onCopy)}><${Icon} name="file" size=${17} />להעתיק</button>
      <button type="button" class="btn-text" disabled=${off} onClick=${pick(() => window.print())}><${Icon} name="receipt" size=${17} />להדפיס</button>
      <hr />
      ${onAsk && html`<button type="button" class="btn-text shop-menu-ask" onClick=${pick(onAsk)}><${Icon} name="chat" size=${17} />לשאול את היועץ</button>`}
      ${onReceipt && html`<button type="button" class="btn-text shop-menu-receipt" onClick=${pick(onReceipt)}><${Icon} name="camera" size=${17} />לצלם קבלה מהסופר</button>`}
      ${onTrips && html`<button type="button" class="btn-text shop-menu-trips" onClick=${pick(onTrips)}><${Icon} name="clock" size=${17} />הקניות שלי</button>`}
      ${onRename && html`<button type="button" class="btn-text shop-rename" onClick=${pick(onRename)}><${Icon} name="edit" size=${17} />לשנות את שם הרשימה</button>`}
      <button type="button" class="btn-text shop-what" onClick=${pick(onWhat)}><${Icon} name="bulb" size=${17} />מה הטאב הזה עושה?</button>
      ${onDelete && html`<hr /><button type="button" class="btn-text danger shop-archive" onClick=${pick(onDelete)}><${Icon} name="trash" size=${17} />למחוק את הרשימה</button>`}
    </span>`}
  </span>`;
}

// Two names for the same list: the same letters, whatever the spaces,
// quotes or case.
const sameName = (a, b) => String(a || '').replace(/[\s"'׳״]+/g, '').toLowerCase() === String(b || '').replace(/[\s"'׳״]+/g, '').toLowerCase();

// The list's name, corrected in place of the title. Enter saves, Escape
// leaves; a name another open list has is not taken twice.
function ListName({ name, taken, onSave, onCancel }) {
  const [v, setV] = useState(name);
  const box = useRef(null);
  useEffect(() => { if (box.current) { box.current.focus(); box.current.select(); } }, []);
  const n = cleanName(v);
  const dup = !!n && n !== name && taken(n);
  const save = (e) => { e.preventDefault(); if (n && !dup) onSave(n); };
  return html`<form class="shop-rename-form" onSubmit=${save} onKeyDown=${(e) => { if (e.key === 'Escape') { e.stopPropagation(); onCancel(); } }}>
    <input ref=${box} class="input" value=${v} maxLength="60" aria-label="שם הרשימה" aria-invalid=${String(dup)} aria-describedby=${dup ? 'shop-rename-dup' : null} onInput=${(e) => setV(e.currentTarget.value)} />
    <button type="submit" class="btn" disabled=${!n || dup}>לשמור</button>
    <button type="button" class="btn btn-ghost" onClick=${onCancel}>ביטול</button>
    ${dup && html`<small id="shop-rename-dup" class="shop-rename-dup" role="alert">כבר יש רשימה בשם הזה</small>`}
  </form>`;
}

// A thing on the list, corrected in place: its name and how many. A plain
// number steps with − and +; "1 ק"ג" is typed. Enter saves, Escape leaves.
function ItemEdit({ item, who = '', onSave, onCancel }) {
  const [name, setName] = useState(item.name);
  const [qty, setQty] = useState(item.qty || '');
  const box = useRef(null);
  // In the middle of the screen: above the keyboard and clear of the floating buttons.
  useEffect(() => { if (box.current) { box.current.focus({ preventScroll: true }); box.current.select(); box.current.scrollIntoView({ block: 'center' }); } }, []);
  const step = (by) => { const n = stepQty(qty, by); if (n !== null) setQty(n); };
  const save = (e) => { e.preventDefault(); const n = name.trim().replace(/\s+/g, ' '); if (!n) return; onSave(n, qty.trim() || null); };
  return html`<form class="shop-item shop-edit" onSubmit=${save} onKeyDown=${(e) => { if (e.key === 'Escape') { e.stopPropagation(); onCancel(); } }}>
    <input ref=${box} class="input shop-edit-name" value=${name} maxLength="120" aria-label="שם המוצר" onInput=${(e) => setName(e.currentTarget.value)} />
    <span class="shop-edit-qty" role="group" aria-label="כמה">
      <button type="button" class="icon-btn" aria-label="פחות" disabled=${stepQty(qty, -1) === null || !qty} onClick=${() => step(-1)}>−</button>
      <input class="input num" value=${qty} maxLength="20" placeholder="כמות" aria-label="כמות" onInput=${(e) => setQty(e.currentTarget.value)} />
      <button type="button" class="icon-btn" aria-label="עוד אחד" disabled=${stepQty(qty, 1) === null} onClick=${() => step(1)}>+</button>
    </span>
    <span class="shop-edit-go"><button type="submit" class="btn" disabled=${!name.trim()}>לשמור</button>
      <button type="button" class="btn btn-ghost" onClick=${onCancel}>ביטול</button></span>
    ${who && html`<small class="shop-edit-who muted">נוסף על ידי ${who}</small>`}
  </form>`;
}

// "Shopping": one list for the whole household, live, sorted by department,
// remembered from one shopping to the next. Built for a computer first (type
// several items and press Enter; email, copy or print it; WhatsApp last), and works on a phone.
export function ShopScreen({ data, owner = false, asUser = false, onOwnerView = null, onAsk = null }) {
  const shop = useShopping(data.hid);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [area, setAreaText] = useState(null);
  const [listening, setListening] = useState(false);
  const input = useRef(null);
  // In an open list it waits for "מה הטאב הזה עושה?" in the menu; one list (not the owner) shows it once.
  const [intro, setIntro] = useState(() => !owner && !readLocal(INTRO_KEY, ''));
  const [prices, setPrices] = useState(false);
  const [advisor, setAdvisor] = useState(false);
  // In the store: the list on the whole screen (the owner first).
  const [store, setStore] = useState(false);
  // Shopping trips: "סיימתי לקנות" saves one (the owner first), and the history.
  const [trips, setTrips] = useState([]);
  const [finishing, setFinishing] = useState(false);
  const [history, setHistory] = useState(null); // null: closed; '' the list; an id: that trip
  useEffect(() => { if (owner && data.hid) loadTrips(data.hid).then(setTrips).catch(() => setTrips([])); }, [data.hid, owner]);
  // A recipe shared from the phone: "the advisor fills a cart" opens on it.
  const [sharedRecipe, setSharedRecipe] = useState(null);
  useEffect(() => {
    if (!owner) return undefined;
    const take = () => { const r = takeRecipe(); if (r) { setSharedRecipe(r); setAdvisor(true); } };
    take();
    window.addEventListener('recipe-shared', take);
    return () => window.removeEventListener('recipe-shared', take);
  }, [owner]);
  const [receipts, setReceipts] = useState([]);
  // Several lists (the owner first): undefined while they load (so the owner
  // does not see the one-list screen for a moment and type into it), null
  // without the table (one list, as before). openList: the list on screen,
  // null for "הרשימות שלי".
  const [lists, setLists] = useState(owner ? undefined : null);
  const [openList, setOpenList] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [receiptOpen, setReceiptOpen] = useState(false);
  // The thing being corrected (its id), and whether "בעגלה" is open.
  const [editing, setEditing] = useState(null);
  const [cartOpen, setCartOpen] = useState(true);
  const [inviting, setInviting] = useState(false);
  const [renaming, setRenaming] = useState(false);
  // Just marked bought: it stays in its place, crossed out, for a moment, so
  // the next thing does not slide under the finger (a quick second tap would
  // mark it instead). Ids, each leaving to "בעגלה" after a second and a half.
  const [settling, setSettling] = useState([]);
  // A checked thing slides down into "בעגלה", and the rest close the gap (FLIP).
  const flipRef = useRef(null);
  useFlip(flipRef);
  const settle = (id) => {
    setSettling((s) => [...s.filter((x) => x !== id), id]);
    setTimeout(() => setSettling((s) => s.filter((x) => x !== id)), 1500);
  };
  // Once, until the first correction: where to tap to change a name or an amount.
  const [editTip, setEditTip] = useState(() => !readLocal('shop:edit-tip', ''));
  const seenEdit = () => { if (editTip) { writeLocal('shop:edit-tip', '1'); setEditTip(false); } };
  // One list only: it opens by itself, the first time (back still shows
  // "הרשימות שלי"), in the same moment the lists arrive (no flash of them).
  const autoOpened = useRef(false);
  const gotLists = (ls) => {
    setLists(ls);
    if (!autoOpened.current && Array.isArray(ls) && ls.length) { autoOpened.current = true; if (ls.length === 1) setOpenList(ls[0].id); }
  };
  useEffect(() => {
    if (!owner || !data.hid) return;
    loadLists(data.hid).then(gotLists).catch(() => setLists(null));
  }, [data.hid, owner]);
  // No list open (the first time, or the last one was closed): a list for
  // what is on it, so the screen stays "הרשימות שלי".
  useEffect(() => {
    if (!owner || !data.hid || !Array.isArray(lists) || lists.length) return;
    createList(data.hid, 'הרשימה שלי').then((l) => gotLists(Array.isArray(lists) && lists.length ? lists : [l])).catch(() => setLists(null));
  }, [lists, data.hid, owner]);
  // The "+" of the bottom bar on this tab: the add box, ready to type in
  // (on "הרשימות שלי", the list touched last opens first).
  const wantAdd = useRef(false);
  const listsNow = useRef(null);
  listsNow.current = { lists, openList, items: shop.items };
  useEffect(() => {
    const onAdd = (e) => {
      const { lists: ls, openList: at, items: its } = listsNow.current;
      if (Array.isArray(ls) && !at) {
        const first = listRows(ls, its || [])[0];
        if (!first) return;
        setOpenList(first.id);
      } else if (!input.current) return;
      e.preventDefault();
      wantAdd.current = true;
      focusAdd();
    };
    window.addEventListener('shop-add', onAdd);
    return () => window.removeEventListener('shop-add', onAdd);
  }, []);
  const focusAdd = () => requestAnimationFrame(() => {
    const box = input.current;
    if (!box || !wantAdd.current) return;
    wantAdd.current = false;
    box.scrollIntoView({ block: 'center' });
    box.focus({ preventScroll: true });
  });
  useEffect(() => { if (wantAdd.current) focusAdd(); }, [openList]);
  const closeIntro = () => { writeLocal(INTRO_KEY, '1'); setIntro(false); };
  useEffect(() => { if (owner && data.hid) loadReceipts(data.hid).then(setReceipts).catch(() => setReceipts([])); }, [data.hid, owner]);
  useEffect(() => { if (data.hid) getArea(data.hid).then((a) => setAreaText(a)).catch(() => setAreaText('')); }, [data.hid]);
  // Prices on the list (what is still to buy), once the comparison is set up.
  const toPrice = (shop.items || []).filter((i) => !i.cleared_at && !i.done && (!(owner && Array.isArray(lists)) || listOf(i, lists) === openList));
  const [lp, resetLp] = useListPrices(data.hid, toPrice, owner && (openList !== null || lists === null));
  // A computer's keyboard in an open list: A to the add box, arrows between items.
  const desktop = useMedia('(min-width: 1024px)');
  const inList = shop.status === 'ready' && !(owner && Array.isArray(lists) && lists.length > 0 && !openList);
  const quiet = store || advisor || finishing || prices || history !== null;
  useEffect(() => {
    if (!desktop || !inList || quiet) return undefined;
    const onKey = (e) => {
      if (document.querySelector('.sheet, .store, [aria-modal="true"]')) return;
      const t = e.target;
      const onItem = !!(t && t.closest && t.closest('.shop-item'));
      const act = shopShortcut({ code: e.code, ctrlKey: e.ctrlKey, metaKey: e.metaKey, altKey: e.altKey, typing: isTyping(t), onItem });
      if (!act) return;
      if (act === 'add') { e.preventDefault(); input.current?.focus(); return; }
      const boxes = [...document.querySelectorAll('.shop-item input[type=checkbox]')];
      if (!boxes.length) return;
      const at = boxes.indexOf(t);
      // Arrows mean the list only from an item, or when nothing else has the focus.
      if (at < 0 && t && t !== document.body) return;
      e.preventDefault();
      const next = at < 0 ? (act === 'next' ? 0 : boxes.length - 1) : Math.max(0, Math.min(boxes.length - 1, at + (act === 'next' ? 1 : -1)));
      boxes[next].focus();
      boxes[next].scrollIntoView({ block: 'nearest' });
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [desktop, inList, quiet]);

  if (shop.status === 'loading' || data.status !== 'ready' || (lists === undefined && data.hid)) return html`<${Loading} label="טוען את הרשימה…" />`;
  if (shop.status === 'error') return html`<div class="card empty" role="alert"><b style="color:var(--text)">לא הצלחנו לטעון את הרשימה</b><button type="button" class="btn btn-ghost" onClick=${shop.reload}>לנסות שוב</button></div>`;

  const all = shop.items;
  const withLists = owner && Array.isArray(lists);
  // "הרשימות שלי": the lists, before any one of them.
  if (withLists && !openList) {
    const newList = async (name, kind = null) => { const l = await createList(data.hid, name, kind); setLists((ls) => [...ls, l]); return l; };
    return html`<div class="shop-host"><div class="shop-home">
      <p class="shop-trial" role="note"><b>בהרצה:</b> הטאב חדש ועוד משתפר. ראיתם משהו לא תקין? <button type="button" class="btn-text shop-trial-talk" onClick=${() => go('profile/feedback')}>כתבו לנו</button>.</p>
      <${ShopLists} lists=${lists} items=${all} trips=${trips}
        onOpen=${(id) => { setOpenList(id); track('shop_list_open'); window.scrollTo(0, 0); }}
        onCreate=${async (name) => { try { const l = await newList(name); setOpenList(l.id); track('shop_list_new'); } catch (_e) { showToast('הרשימה לא נוצרה. נסו שוב.'); } }}
        onAdvisor=${() => { setAdvisor(true); track('shop_advisor_open'); }}
        onTrips=${(id) => setHistory(id)}
        onCompare=${(id) => { setOpenList(id); setPrices(true); track('price_open_first'); }} />
      ${advisor && html`<${CartBuilder} hid=${data.hid} items=${all} receipts=${receipts} people=${data.people} shared=${sharedRecipe} onClose=${() => { setAdvisor(false); setSharedRecipe(null); }}
        toList=${async (list) => (await newList(String((list && list.title) || 'רשימה מהיועץ').slice(0, 60), 'advisor')).id}
        onAdded=${(id) => { shop.reload(); setAdvisor(false); if (id) setOpenList(id); track('shop_advisor_add'); }} />`}
      ${history !== null && html`<${TripsSheet} data=${data} trips=${trips} lists=${lists} items=${all} start=${history || null} onClose=${() => setHistory(null)}
        onChanged=${(t) => setTrips((x) => x.map((y) => (y.id === t.id ? { ...y, ...t } : y)))}
        onRemoved=${(ids) => shop.patch((x) => x.filter((y) => !ids.includes(y.id)))} />`}
    </div></div>`;
  }
  const current = withLists ? lists.find((l) => l.id === openList) : null;
  // On screen: this list's items (with the history, for "usual" and "last time").
  const items = withLists ? all.filter((i) => i.cleared_at || listOf(i, lists) === openList) : all;
  const groups = grouped(items);
  const open = items.filter((i) => !i.cleared_at);
  const bought = open.filter((i) => i.done).length;
  const left = open.length - bought;
  const usualList = usual(all);
  // "The previous list" is this list's last shopping (the Shabbat shopping is
  // not offered back on the pharmacy list); what you usually buy is the home's.
  const prev = previousList(withLists ? all.filter((i) => listOf(i, lists) === openList) : all);
  const fb = foodBudget(data, new Date());
  // Who added an item matters only when more than one person shops.
  const many = Object.keys(data.members || {}).length > 1;

  const add = async (list, from = 'typed') => {
    // (Typed twice in one line, "חלב, ביצים, חלב" or "ביצים, ביצה": once.)
    const fresh = list.filter((i, n) => !onList(items, i.name) && !list.slice(0, n).some((y) => onList([y], i.name)));
    if (!fresh.length) { showToast(list.length === 1 ? (onListAs(items, list[0].name) || list[0].name) + ' כבר ברשימה' : 'הכול כבר ברשימה'); return true; }
    setBusy(true);
    let ok = false;
    try {
      const rows = await addItems(data.hid, fresh, withLists ? openList : null);
      shop.patch((all) => [...all, ...rows.filter((r) => !all.some((a) => a.id === r.id))]);
      ok = true;
      if (many && data.hid) toldAdded(data.hid, rows.map((r) => r.name));
      track(from === 'typed' ? 'shop_add' : from === 'starter' ? 'shop_starter' : from === 'store' ? 'shop_store_add' : 'shop_reuse');
      // "חלב" next to "חלב 3%": said, with a way to take it back.
      const like = fresh.length === 1 && rows[0] ? similarOnList(items, fresh[0].name) : null;
      if (like) {
        const row = rows[0];
        showToast('נוסף ' + row.name + '. שימו לב: כבר יש ברשימה ' + like, { undo: async () => {
          shop.patch((all) => all.filter((x) => x.id !== row.id));
          try { await removeItem(row.id); } catch (_e) { shop.reload(); }
        } });
      }
    } catch (_e) { if (!ok) showToast('לא נוסף. נסו שוב.'); }
    setBusy(false);
    return ok;
  };
  const submit = async (e) => {
    e.preventDefault();
    const list = parseItems(text);
    if (!list.length || busy) return;
    // (What could not be added stays in the box, to try again.)
    if (!(await add(list))) return;
    setText('');
    if (input.current) input.current.focus();
  };
  const toggle = async (i) => {
    if (!i.done) settle(i.id); else setSettling((s) => s.filter((x) => x !== i.id));
    shop.patch((all) => all.map((x) => (x.id === i.id ? { ...x, done: !i.done } : x)));
    try { await setDone(i.id, !i.done); } catch (_e) { shop.reload(); showToast('לא נשמר. נסו שוב.'); }
  };
  const remove = async (i) => {
    shop.patch((all) => all.filter((x) => x.id !== i.id));
    try { await removeItem(i.id); } catch (_e) { shop.reload(); showToast('לא נמחק. נסו שוב.'); return; }
    // The X is always there, so a finger can catch it by mistake: a moment to take it back.
    showToast('הורד מהרשימה: ' + i.name, { undo: async () => {
      try {
        const rows = await addItems(data.hid, [{ name: i.name, qty: i.qty, aisle: i.aisle }], withLists ? i.list_id || openList : null);
        if (i.done && rows[0]) { await setDone(rows[0].id, true); rows[0] = { ...rows[0], done: true }; }
        shop.patch((all) => [...all, ...rows.filter((r) => !all.some((a) => a.id === r.id))]);
      } catch (_e) { showToast('לא הוחזר. אפשר להוסיף שוב.'); }
    } });
  };
  const finish = async () => {
    try { await finishShopping(data.hid); track('shop_done'); await shop.reload(); showToast('נשמר. מה שקניתם יופיע ב"מה שאתם קונים בדרך כלל".'); } catch (_e) { showToast('לא נשמר. נסו שוב.'); }
  };
  const voice = () => {
    if (listening) return;
    setListening(true);
    // Said with no commas ("חלב שתי חלות וקילו עגבניות"): shown in the box as
    // separate things ("חלב, שתי חלות, קילו עגבניות"), to fix before adding.
    const before = text.trim().replace(/,\s*$/, '');
    listen({ onText: (t) => { setText((before ? before + ', ' : '') + spokenList(t)); }, onEnd: () => setListening(false), onError: () => { setListening(false); showToast('לא שמענו. אפשר גם לכתוב.'); } });
    track('shop_voice');
  };
  const saveArea = async (e) => {
    e.preventDefault();
    try { await setArea(data.hid, area); showToast(area.trim() ? 'נשמר: קונים ב' + area.trim() : 'האזור נמחק'); } catch (_e) { showToast('לא נשמר. נסו שוב.'); }
  };
  const saveEdit = async (i, name, qty) => {
    setEditing(null);
    if (name === i.name && (qty || null) === (i.qty || null)) return;
    // Renamed to a thing that is already on the list: said, not saved twice.
    const twin = name !== i.name ? onListAs(open.filter((x) => x.id !== i.id), name) : null;
    if (twin) { showToast(twin + ' כבר ברשימה. אפשר לשנות שם אחר או להוריד אחד מהם.'); return; }
    const patch = { name, qty, aisle: name === i.name ? i.aisle : aisleOf(name) };
    shop.patch((all) => all.map((x) => (x.id === i.id ? { ...x, ...patch } : x)));
    try { await updateItem(i.id, patch); track('shop_edit'); } catch (_e) { shop.reload(); showToast('לא נשמר. נסו שוב.'); }
  };
  // While typing: the last thing typed (after the last comma) is looked up in what this home has bought.
  const parts = text.split(/[,،\n]/);
  const typing = parts[parts.length - 1];
  // What this home wrote before first, then what most homes write.
  const mine = suggestNames(all, typing);
  const ideas = [...mine, ...commonNames(all, typing, mine.map((s) => s.name), 5 - mine.length)];
  const takeIdea = async (name) => {
    const rest = parts.slice(0, -1).map((x) => x.trim()).filter(Boolean);
    const was = text;
    setText(rest.length ? rest.join(', ') + ', ' : '');
    if (!(await add([{ name, qty: null, aisle: aisleOf(name) }], 'suggest'))) setText(was);
    if (input.current) input.current.focus();
  };
  // The order things were added in (a thing just bought keeps its place).
  const inPlace = (x, y) => String(x.created_at || '').localeCompare(String(y.created_at || '')) || String(x.id).localeCompare(String(y.id));
  const inCart = open.filter((i) => i.done && !settling.includes(i.id));
  const mailHref = 'mailto:?subject=' + encodeURIComponent('רשימת קניות') + '&body=' + encodeURIComponent(listText(items) + '\n\nמ"התקציב שלנו"');
  const waHref = 'https://wa.me/?text=' + encodeURIComponent('רשימת קניות\n\n' + listText(items));
  // "למחוק את הרשימה": gone with what is still on it, back to "הרשימות שלי",
  // and a moment to take it back (the list and its items return).
  const dropList = async () => {
    const list = current;
    const gone = open;
    setDeleting(false);
    try { await deleteList(list.id, gone.map((i) => i.id)); } catch (_e) { showToast('הרשימה לא נמחקה. נסו שוב.'); return; }
    track('shop_list_delete');
    shop.patch((all) => all.filter((x) => !gone.some((g) => g.id === x.id)));
    setLists((ls) => ls.filter((l) => l.id !== list.id));
    setOpenList(null); setPrices(false);
    showToast('הרשימה "' + list.name + '" נמחקה', { undo: async () => {
      try {
        await restoreList(list.id);
        const rows = gone.length ? await addItems(data.hid, gone.map((i) => ({ name: i.name, qty: i.qty, aisle: i.aisle })), list.id) : [];
        const back = rows.map((r) => { const was = gone.find((g) => g.name === r.name); return was && was.done ? { ...r, done: true } : r; });
        await Promise.all(back.filter((r) => r.done).map((r) => setDone(r.id, true)));
        shop.patch((all) => [...all, ...back.filter((r) => !all.some((a) => a.id === r.id))]);
        setLists((ls) => (ls.some((l) => l.id === list.id) ? ls : [...ls, { ...list, archived_at: null }]));
      } catch (_e) { showToast('לא הוחזרה. אפשר ליצור אותה שוב.'); }
    } });
  };
  // A new name for the open list ("הרשימה שלי" becomes "קנייה שבועית").
  const saveName = async (name) => {
    const list = current;
    setRenaming(false);
    if (!list || name === list.name) return;
    setLists((ls) => ls.map((l) => (l.id === list.id ? { ...l, name } : l)));
    try { await renameList(list.id, name); track('shop_list_rename'); } catch (_e) {
      setLists((ls) => ls.map((l) => (l.id === list.id ? { ...l, name: list.name } : l)));
      showToast('השם לא נשמר. נסו שוב.');
    }
  };
  const copy = async () => { try { await navigator.clipboard.writeText(listText(items)); showToast('הרשימה הועתקה. אפשר להדביק בכל מקום.'); } catch (_e) { showToast('לא הצלחנו להעתיק.'); } };

  // One thing on the list: a tap marks it bought (and back); its amount (or
  // the pencil) opens it to correct; the X takes it off.
  const row = (i) => (editing === i.id
    ? html`<${ItemEdit} key=${i.id} item=${i} who=${many && data.members[i.added_by] ? data.members[i.added_by].split(' ')[0] : ''} onSave=${(n, q) => saveEdit(i, n, q)} onCancel=${() => setEditing(null)} />`
    : html`<div class=${'shop-item' + (i.done ? ' done' : '') + (settling.includes(i.id) ? ' just' : '')} key=${i.id} data-flip=${i.id}>
      <label class="shop-check"><input type="checkbox" checked=${i.done} onChange=${() => toggle(i)} aria-label=${(i.done ? 'בוטל סימון: ' : 'נקנה: ') + i.name} /><span class="shop-name">${i.name}</span></label>
      ${!i.done && lp && lp.byId && lp.byId[i.id] != null && html`<span class="shop-price num" title=${'ב' + lp.best.name}>${money2(lp.byId[i.id])}</span>`}
      <button type="button" class=${'shop-qty' + (i.qty ? '' : ' none')} aria-label=${'לשנות את ' + i.name + (i.qty ? ', כמות ' + i.qty : '')} onClick=${() => { setEditing(i.id); seenEdit(); }}>${i.qty && html`<span class="num">${i.qty}</span>`}<${Icon} name="edit" size=${14} /></button>
      <button type="button" class="icon-btn shop-del" aria-label=${'להוריד את ' + i.name + ' מהרשימה'} onClick=${() => remove(i)}><${Icon} name="x" size=${15} /></button>
    </div>`);
  return html`<div class="shop-host"><div class="shop" ref=${flipRef}>
    ${asUser && html`<div class="card shop-asuser" role="status"><span><b>תצוגת משתמש רגיל</b><small class="muted">כך משפחה רגילה רואה את הקניות, בלי הניסויים של לוח הבעלים.</small></span>
      ${onOwnerView && html`<button type="button" class="btn btn-ghost" onClick=${onOwnerView}>לחזור לתצוגת הבעלים</button>`}</div>`}
    <div class="shop-listhead">
      ${current && html`<button type="button" class="back-btn" aria-label="לכל הרשימות" onClick=${() => { setOpenList(null); setPrices(false); }}>→</button>`}
      <span class="shop-title">${renaming && current
        ? html`<${ListName} name=${current.name} taken=${(n) => lists.some((l) => l.id !== current.id && sameName(l.name, n))} onSave=${saveName} onCancel=${() => setRenaming(false)} />`
        : html`<h2>${current ? current.name : 'רשימת הקניות'}</h2>`}
        <small class="muted num">${open.length ? (bought ? bought + ' מתוך ' + open.length + ' נקנו' : (open.length === 1 ? 'מוצר אחד' : open.length + ' מוצרים')) : 'ריקה'}</small></span>
      ${owner && data.hid && html`<button type="button" class="btn btn-ghost shop-invite" onClick=${() => { setInviting(true); track('shop_invite_open'); }}><${Icon} name="together" size=${17} />להזמין</button>`}
      <${ListMenu} canShare=${left > 0} mailHref=${mailHref} waHref=${waHref} onCopy=${copy} onAsk=${onAsk ? () => { onAsk(); track('shop_ask'); } : null}
        onReceipt=${owner ? () => { setReceiptOpen(true); window.scrollTo(0, 0); } : null}
        onTrips=${owner && trips.length ? () => { setHistory(''); track('shop_trips_open'); } : null}
        onWhat=${() => setIntro(true)}
        onRename=${current ? () => setRenaming(true) : null}
        onDelete=${current ? () => (open.length ? setDeleting(true) : dropList()) : null} />
    </div>
    ${inviting && html`<${InviteSheet} hid=${data.hid} onClose=${() => setInviting(false)} />`}
    ${deleting && current && html`<${Sheet} title=${'למחוק את "' + current.name + '"?'} onClose=${() => setDeleting(false)}>
      <div class="stack shop-dellist">
        <p>${open.length === 1 ? 'ברשימה יש עוד מוצר אחד' : 'ברשימה יש עוד ' + open.length + ' מוצרים'}. הם יימחקו יחד עם הרשימה.</p>
        <p class="muted">מה שכבר קניתם ושמרתם נשאר בהיסטוריה של הקניות.</p>
        <button type="button" class="btn btn-danger" onClick=${dropList}>למחוק את הרשימה</button>
        <button type="button" class="btn btn-ghost" onClick=${() => setDeleting(false)}>ביטול</button>
      </div>
    <//>`}
    ${owner && prices && html`<${PriceLayer} onClose=${() => { setPrices(false); resetLp(); }}>
      <${PricePanel} hid=${data.hid} items=${items} receipts=${receipts} onClose=${() => { setPrices(false); resetLp(); }} onPicked=${(id, barcode) => shop.patch((all) => all.map((x) => (x.id === id ? { ...x, barcode } : x)))} /><//>`}
    <section class="shop-main stack">
      ${!withLists && html`<p class="shop-trial" role="note"><b>בהרצה:</b> הטאב חדש ועוד משתפר, וייתכנו תקלות. ראיתם משהו לא תקין? <button type="button" class="btn-text shop-trial-talk" onClick=${() => go('profile/feedback')}>כתבו לנו</button>.</p>`}
      ${intro && html`<${Intro} onClose=${closeIntro} />`}
      ${owner && receiptOpen && html`<div class="shop-rcpt">
        <button type="button" class="icon-btn shop-rcpt-x" aria-label="לסגור את הקבלות" onClick=${() => setReceiptOpen(false)}><${Icon} name="x" size=${16} /></button>
        <${Receipts} hid=${data.hid} receipts=${receipts}
          onSaved=${(out) => { if (out.saved) setReceipts((r) => [out.saved, ...r]); if (out.history.length) shop.patch((all) => [...all, ...out.history.filter((h) => !all.some((a) => a.id === h.id))]); }}
          onAddToList=${(list) => add(list, 'receipt')} />
      </div>`}
      ${owner && html`<div class="shop-do">
        ${left > 0 && html`<button type="button" class="btn store-go" onClick=${() => { setStore(true); track('shop_store'); }}><${Icon} name="cart" size=${17} />מצב בחנות</button>`}
        ${left > 0 && html`<button type="button" class="btn btn-ghost shop-cost" onClick=${() => { setPrices(true); track('price_open'); }}><${Icon} name="tag" size=${17} />כמה זה יעלה?</button>`}
        <button type="button" class="btn btn-ghost shop-adv-go" onClick=${() => { setAdvisor(true); track('shop_advisor_open'); }}><${Icon} name="spark" size=${17} />למלא עגלה עם היועץ</button>
      </div>`}
      ${owner && left > 0 && lp && lp.best && html`<button type="button" class="shop-cost-line" onClick=${() => { setPrices(true); track('price_open_line'); }}>
        <${Icon} name="tag" size=${16} /><span>הכי משתלם ב<b>${lp.best.name}</b>: <b class="num">${lp.sure ? '' : 'בערך '}${money2(lp.sure ? lp.best.total : lp.best.fair)}</b>${lp.priced < lp.total ? html`<small> · מחיר ל-${lp.priced} מתוך ${lp.total}</small>` : ''}</span><span class="shop-cost-go" aria-hidden="true">‹</span>
      </button>`}
      ${owner && data.hid && html`<${OnWay} hid=${data.hid} many=${many} items=${open.filter((i) => !i.done)} />`}
      <form class="shop-add" onSubmit=${submit}>
        <input ref=${input} class="input" value=${text} onInput=${(e) => setText(e.target.value)} onPaste=${(e) => pasteList(e, setText)} maxLength="2000"
          aria-label="מה להוסיף לרשימה" placeholder=${listening ? 'מקשיב… למשל: חלב, שתי חלות וקילו עגבניות' : 'מה צריך לקנות?'} />
        ${canListen() && html`<button type="button" class=${'icon-btn shop-mic' + (listening ? ' on' : '')} aria-label="להוסיף בקול" onClick=${voice}><${Icon} name="mic" size=${19} /></button>`}
        <button type="submit" class="btn" disabled=${busy || !text.trim()}>להוסיף</button>
      </form>
      ${desktop && open.some((i) => !i.done) && html`<p class="shop-keys">במקלדת: <kbd>A</kbd> מוסיפים מוצר · <kbd>↑</kbd><kbd>↓</kbd> עוברים בין המוצרים · <kbd>רווח</kbd> מסמנים שנקנה</p>`}
      ${ideas.length > 0 && html`<div class="shop-suggest" role="group" aria-label="הצעות להוספה">
        ${ideas.map((s) => s.on
          ? html`<span class="chip shop-sug on" key=${s.name}>${s.name} · כבר ברשימה</span>`
          : html`<button type="button" class="chip shop-sug" key=${s.name} onClick=${() => takeIdea(s.name)}>+ ${s.name}</button>`)}
      </div>`}
      ${!ideas.length && (prev.length > 0 || usualList.length > 0) && html`<div class="shop-ideas" role="group" aria-label="להוסיף מהר">
        ${prev.length > 0 && html`<button type="button" class="chip shop-again" onClick=${() => add(prev.map((i) => ({ name: i.name, qty: i.qty, aisle: i.aisle && i.aisle !== 'other' ? i.aisle : aisleOf(i.name) })), 'reuse')}>↺ כמו בפעם הקודמת (${prev.length})</button>`}
        ${usualList.filter((n) => !onList(items, n)).map((n) => html`<button type="button" class="chip" key=${n} onClick=${() => add([{ name: n, qty: null, aisle: aisleOf(n) }], 'reuse')}>+ ${n}</button>`)}
      </div>`}
      ${owner && store && html`<${StoreMode} items=${items} onToggle=${toggle} onFinish=${() => setFinishing(true)} onClose=${() => setStore(false)} onAdd=${(list) => add(list, 'store')} />`}
      ${owner && finishing && html`<${FinishSheet} data=${data} items=${items} onClose=${() => setFinishing(false)}
        onDone=${(trip, withReceipt) => { setFinishing(false); setTrips((t) => [trip, ...t]); shop.reload(); if (withReceipt) setHistory(trip.id); }} />`}
      ${owner && history !== null && html`<${TripsSheet} data=${data} trips=${trips} lists=${lists} items=${items} start=${history || null} onClose=${() => setHistory(null)}
        onChanged=${(t) => setTrips((all) => all.map((x) => (x.id === t.id ? { ...x, ...t } : x)))}
        onRemoved=${(ids) => shop.patch((all) => all.filter((x) => !ids.includes(x.id)))} />`}
      ${owner && advisor && html`<${CartBuilder} hid=${data.hid} items=${items} receipts=${receipts} people=${data.people} shared=${sharedRecipe} onClose=${() => { setAdvisor(false); setSharedRecipe(null); }} toList=${withLists ? async () => openList : null} onAdded=${() => { shop.reload && shop.reload(); track('shop_advisor_add'); }} />`}
      ${open.length === 0 && html`<div class="card empty shop-empty"><b style="color:var(--text)">הרשימה ריקה</b><span>כותבים למעלה מה צריך${prev.length || usualList.length ? ', או לוחצים על אחד הכפתורים מתחת' : ''}. אפשר כמה ביחד, עם פסיק: חלב, 2 ביצים, לחם.</span>
        ${!prev.length && !usualList.length && html`<div class="shop-starters" role="group" aria-label="להתחיל עם מה שרוב הבתים קונים">
          <small class="muted">או להתחיל עם מה שרוב הבתים קונים:</small>
          <span>${STARTERS.filter((n) => !onList(items, n)).map((n) => html`<button type="button" class="chip" key=${n} disabled=${busy} onClick=${() => add([{ name: n, qty: null, aisle: aisleOf(n) }], 'starter')}>+ ${n}</button>`)}</span></div>`}</div>`}
      ${editTip && open.some((i) => !i.done) && html`<p class="shop-tip" role="note"><${Icon} name="edit" size=${15} /><span>לשנות שם או כמות? נוגעים בעיפרון שליד המוצר.</span><button type="button" class="icon-btn shop-tip-x" aria-label="הבנתי, לסגור" onClick=${seenEdit}><${Icon} name="x" size=${14} /></button></p>`}
      <div class="shop-groups">${groups.map((g) => ({ ...g, items: g.items.filter((i) => !i.done || settling.includes(i.id)).sort(inPlace) })).filter((g) => g.items.length).map((g) => html`<div class="shop-group" key=${g.aisle}>
        <h2 class="shop-aisle" data-flip=${'aisle:' + g.aisle}><${Icon} name=${AISLE_ICON[g.aisle] || 'cart'} size=${15} stroke=${1.8} />${g.label}<span class="shop-aisle-n">${g.items.length}</span></h2>
        <div class="card shop-items">${g.items.map(row)}</div>
      </div>`)}</div>
      ${inCart.length > 0 && html`<div class="shop-cart">
        <button type="button" data-flip="cart" class="shop-cart-h" aria-expanded=${cartOpen} onClick=${() => setCartOpen(!cartOpen)}><${Icon} name="cart" size=${16} />בעגלה <span class="num">(${inCart.length})</span><span class="shop-cart-tw" aria-hidden="true">${cartOpen ? '▴' : '▾'}</span></button>
        ${cartOpen && html`<div class="card shop-items">${inCart.map(row)}</div>`}
      </div>`}
      ${bought > 0 && html`<button type="button" class="btn shop-finish" onClick=${owner ? () => setFinishing(true) : finish}>סיימתי לקנות (${bought} נקנו)</button>`}
      <div class="shop-print" aria-hidden="true">
        <h1>רשימת קניות</h1>
        <p>${new Date().toLocaleDateString('he-IL')}${fb ? ' · נשאר לסופר החודש: ' + money(Math.max(0, fb.left)) : ''}</p>
        ${groups.map((g) => { const l = g.items.filter((i) => !i.done); return l.length ? html`<div class="pg"><b>${g.label}</b>${l.map((i) => html`<div class="pl"><span class="pc"></span>${i.name}${i.qty ? ' (' + i.qty + ')' : ''}</div>`)}</div>` : null; })}
      </div>
    </section>
    <aside class="shop-side stack">
      ${!owner && html`<${PriceTeaser} />`}
      ${fb && html`<div class="card shop-budget">
        <div class="sec-row"><span>נשאר לסופר החודש</span><b class="num">${money(Math.max(0, fb.left))}</b></div>
        <span class="bar"><span style=${'width:' + Math.min(100, Math.round((fb.spent / fb.budget) * 100)) + '%;background:' + (fb.left < 0 ? 'var(--danger)' : 'var(--accent)')}></span></span>
        <small class="muted">${fb.left < 0 ? 'עברתם את התקציב ל' + fb.name + ' ב-' + money(-fb.left) : 'מתוך ' + money(fb.budget) + ' ל' + fb.name + (fb.left > 0 ? ' · עד ' + money(perWeek(fb.left, new Date(), data.monthStartDay || 1)) + ' לשבוע עד סוף החודש' : '')}</small>
      </div>`}
      ${!owner && html`<form class="card stack shop-area" style="gap:8px" onSubmit=${saveArea}>
        <b>איפה אתם קונים?</b>
        <span class="muted" style="font-size:14px;line-height:1.5">עיר או שכונה. בהמשך נשתמש בזה כדי להראות מחירים מהסניפים הקרובים אליכם.</span>
        <span style="display:flex;gap:8px"><input class="input" value=${area || ''} onInput=${(e) => setAreaText(e.target.value)} maxLength="60" aria-label="עיר או שכונה" placeholder="למשל: בית שמש, רמת ג׳" style="flex:1;min-width:0" />
        <button type="submit" class="btn btn-ghost" style="width:auto">לשמור</button></span>
      </form>`}
    </aside>
  </div></div>`;
}
