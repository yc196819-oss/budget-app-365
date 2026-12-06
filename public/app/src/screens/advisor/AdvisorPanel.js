import { html } from '../../lib/html.js';
import { partnerWord, genderOf, realName } from '../../domain/people.js';
import { track } from '../../lib/telemetry.js';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Icon } from '../../components/Icon.js';
import { buildSummary, parseReply, starters, newTitle, historyFor, STOP_MARK, updateMark, undoMark } from '../../domain/advisor.js';
import { alignNumbers, truthsOf, asOfLabel, fixSums } from '../../domain/numbers.js';
import { listConversations, openConversation, createConversation, addMessage, setPrivate, loadMemories, streamReply } from '../../data/advisor.js';
import { setAiEnabled, autoLearn } from '../../lib/settings.js';
import { canListen, listen, canSpeak, speak, stopSpeaking } from '../../lib/speech.js';
import { useAiSetting } from './useAiSetting.js';
import { LearnReview } from './LearnReview.js';
import { normalizeItems, learnContext, learnMessages, worthLearning, isValid, describeItem } from '../../domain/learn.js';
import { askLearnings, applyLearnings, undoLearning } from '../../data/learn.js';
import { readLocal, writeLocal } from '../../lib/storage.js';
import { snapshot as decisionsSnapshot } from '../../data/decisions.js';
import { forAdvisor } from '../../domain/decisions.js';
import { matchHowto, profileHint } from '../../content/howto.js';
import { go } from '../../lib/go.js';
import { shrinkImage } from '../../data/feedback.js';
import { takeAdvisorImage } from '../../lib/advisorInbox.js';
import { useOwner } from '../../lib/owner.js';
import { parseList, shopContext, LIST_MARK } from '../../domain/shopList.js';
import { ShopListCard } from './ShopListCard.js';
import { FixCard } from './FixCard.js';
import { ChatReport } from './ChatReport.js';
import { BalanceCard } from './BalanceCard.js';
import { parseBalance, BALANCE_MARK } from '../../domain/balanceCard.js';
import { reportMessages } from '../../domain/chatReport.js';
import { wantsFix, candidatesFor, categoryNames, parseFix, FIX_MARK } from '../../domain/advisorFix.js';
import { loadShopping } from '../../data/shopping.js';
import { loadReceipts } from '../../data/receipts.js';
import { getKosherPref } from '../../data/prices.js';

// A picture goes with the question. It is read for the
// answer and not kept: the conversation keeps only this line and the answer.
export const PIC_MARK = 'צירפתי תמונה';
const picNoteKey = 'advisor:pic-note';

// How many messages of a conversation were already looked at for learning,
// so the "save what I learned?" offer does not repeat for the same messages.
const learnedFrom = (id) => Number(readLocal('learned:' + id, 0)) || 0;
const markLearned = (id, n) => writeLocal('learned:' + id, n);

const when = (iso) => { const d = new Date(iso); return d.getDate() + '.' + (d.getMonth() + 1); };

// The advisor: recent conversations (the household's, shared unless
// private, the same ones the current app shows), and a chat that knows the
// numbers and the screen the person is on. Question in writing or by voice,
// answer can be read aloud, or a hands-free voice conversation (talk): it
// listens, answers aloud and listens again.
export function AdvisorPanel({ data, session, screen, startTalk = false }) {
  const aiOn = useAiSetting();
  const hid = session.household && session.household.household_id;
  const me = session.user.id;
  const [list, setList] = useState(null);
  const [listError, setListError] = useState(false);
  const [conv, setConv] = useState(null);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [suggestions, setSuggestions] = useState([]);
  const [listening, setListening] = useState(null);
  const [speaking, setSpeaking] = useState(null);
  // "What I learned": null, or { status: loading|review|saving|done|error, items, result, error }
  const [learn, setLearn] = useState(null);
  const [offer, setOffer] = useState(false);
  // What the advisor updated by itself after the last reply: [{ ...item, undone }].
  const [updated, setUpdated] = useState([]);
  const [updatedOpen, setUpdatedOpen] = useState(false);
  const [report, setReport] = useState(false);
  const [appliedOpen, setAppliedOpen] = useState(false);
  const [pastHidden, setPastHidden] = useState(false);
  // Saved in the conversation: what the advisor changed (and what was undone),
  // so a later report and the reopened conversation still say it.
  const recordApplied = (convId, lines) => {
    if (!convId || !lines.length) return;
    setConv((cur) => (cur && cur.id === convId ? { ...cur, applied: [...(cur.applied || []), ...lines.map((text) => ({ text, undone: false }))] } : cur));
    addMessage({ conversationId: convId, hid, userId: me, role: 'ai', text: updateMark(lines) }).catch(() => {});
  };
  const recordUndo = (convId, line) => {
    if (!convId) return;
    setConv((cur) => {
      if (!cur || cur.id !== convId) return cur;
      let hit = false;
      return { ...cur, applied: (cur.applied || []).map((x) => (!hit && !x.undone && x.text === line ? ((hit = true), { ...x, undone: true }) : x)) };
    });
    addMessage({ conversationId: convId, hid, userId: me, role: 'ai', text: undoMark(line) }).catch(() => {});
  };
  // Transactions the person asked to delete, waiting for their yes.
  const [toDelete, setToDelete] = useState(null);
  const memories = useRef(null);
  const logRef = useRef(null);
  const abort = useRef(null);
  // The open conversation, for callbacks that outlive a render (the voice loop).
  const convRef = useRef(null);
  convRef.current = conv;
  // Voice conversation: null | 'listening' | 'thinking' | 'speaking'.
  const [talk, setTalk] = useState(null);
  const [heard, setHeard] = useState('');
  const talkOn = useRef(false);
  const talkStop = useRef(null);
  // The picture waiting to go with the next question: { data, name } | null.
  const [image, setImage] = useState(null);
  const [picNote, setPicNote] = useState(false);
  // Shopping lists in the conversation (the owner first): what this home buys
  // (its list's history, receipts included), the people and the kashrut.
  const owner = useOwner(session.user && session.user.email);
  const [shop, setShop] = useState(null);
  const loadShop = () => (owner && hid ? Promise.all([loadShopping(hid).catch(() => []), loadReceipts(hid).catch(() => []), getKosherPref(hid).catch(() => null)])
    .then(([items, receipts, kosher]) => { const c = shopContext({ items, receipts, people: data.people, kosher }); setShop(c); return c; }) : Promise.resolve(null));
  useEffect(() => { loadShop(); }, [owner, hid]);
  const attach = async (file) => {
    if (!file) return;
    setError('');
    try {
      const data = await shrinkImage(file, 1024 * 1024);
      setImage({ data, name: file.name || 'תמונה' });
      if (!readLocal(picNoteKey, '')) setPicNote(true);
      track('advisor_pic');
    } catch (err) { setError(err.message || 'לא הצלחנו לצרף את התמונה.'); }
  };
  // A picture shared from the phone to the advisor: a new conversation with it.
  useEffect(() => {
    const take = () => { const f = takeAdvisorImage(); if (f) { if (!convRef.current) setConv({ id: null, user_id: me, is_private: false, messages: [] }); attach(f); } };
    take();
    window.addEventListener('advisor-image', take);
    return () => window.removeEventListener('advisor-image', take);
  }, []);

  const names = data.members || {};
  const memberName = (id) => (id === me ? (names[id] || 'אני') : (names[id] || partnerWord(genderOf(data.genders, id))));

  const refresh = () => listConversations(hid).then((l) => { setList(l); setListError(false); }).catch(() => setListError(true));
  useEffect(() => { if (hid) refresh(); return () => { if (abort.current) abort.current.abort(); stopSpeaking(); }; }, [hid]);
  // The newest message in view.
  useEffect(() => {
    const log = logRef.current;
    if (!log) return;
    log.scrollTop = log.scrollHeight;
  }, [conv]);

  const open = async (id) => {
    setError(''); setSuggestions([]); setLearn(null); setOffer(false); setUpdated([]); setUpdatedOpen(false); setAppliedOpen(false); setPastHidden(false);
    try { setConv(await openConversation(id)); } catch (_err) { setError('לא הצלחנו לפתוח את השיחה. נסו שוב.'); }
  };

  // A "how do I…" question about the app is answered from the guide at
  // once, without the AI, with a button that goes there. "Ask the advisor
  // instead" sends the same question to the AI (force). Kept on screen
  // only: not saved, and not sent to the AI as part of the conversation.
  const send = async (text, opts = {}) => {
    const pic = image;
    const msg = String(text || '').trim() || (pic ? 'מה רואים בתמונה?' : '');
    if (!msg || busy) return null;
    const hit = !pic && !opts.force && matchHowto(msg);
    if (hit) {
      setError(''); setSuggestions([]); setDraft(''); setOffer(false); setUpdated([]);
      const base = convRef.current || { id: null, user_id: me, is_private: false, messages: [] };
      const text = hit.a + profileHint(hit.a);
      setConv({ ...base, messages: [...base.messages, { role: 'user', text: msg, author_id: me, local: true }, { role: 'ai', text, author_id: me, local: true, howto: hit, question: msg }] });
      track('howto');
      return hit.a;
    }
    if (!aiOn) return null;
    if (pic) { setImage(null); setPicNote(false); }
    setBusy(true); setError(''); setSuggestions([]); setDraft(''); setOffer(false); setUpdated([]); setToDelete(null);
    let c = convRef.current;
    let answered = null;
    // Made now, not just before the answer is asked for: "לעצור" shows as
    // soon as the question is sent, and a tap while the summary is built
    // (which can take a moment) must stop it too.
    const ctl = new AbortController();
    abort.current = ctl;
    try {
      if (!c || !c.id) {
        const row = await createConversation({ hid, userId: me, title: newTitle(msg, screen) });
        c = { ...row, is_private: !!row.is_private, messages: (c && c.messages) || [] };
      }
      const saved = pic ? PIC_MARK + ' · ' + msg : msg;
      const userMsg = { role: 'user', text: saved, author_id: me, thumb: pic ? pic.data : null };
      const aiMsg = { role: 'ai', text: '', author_id: me, pending: true };
      const history = historyFor(c.messages.filter((m) => !m.local), memberName);
      c = { ...c, messages: [...c.messages, userMsg, aiMsg] };
      setConv(c);
      await addMessage({ conversationId: c.id, hid, userId: me, role: 'user', text: saved });
      if (!memories.current) memories.current = await loadMemories(hid).catch(() => []);
      const dec = decisionsSnapshot();
      const sharedDecisions = dec.status === 'ready' ? forAdvisor(dec.decisions, dec.votes, Object.keys(names)) : [];
      const base = buildSummary({ ...data, sharedDecisions, userId: me, userName: realName(names[me]), memories: memories.current, screen });
      // First, so a long summary cut on the server keeps it.
      const shopNow = owner ? (await loadShop()) || shop : null;
      const summary = shopNow ? { shopping: shopNow, ...base } : base;
      let raw = '';
      if (ctl.signal.aborted) { const e = new Error('stopped'); e.name = 'AbortError'; throw e; }
      // A fix asked for: the transactions it is about go with the question,
      // and the advisor may propose changes (shown, made only on "כן").
      const earlier = c.messages.filter((m) => m.role === 'user' && !m.local).map((m) => m.text);
      const candidates = !pic && wantsFix(msg) ? candidatesFor(msg, data.txs, data.categories, earlier) : [];
      const fixAsk = candidates.length ? { candidates, categories: categoryNames(data.categories) } : {};
      await streamReply({ summary, history, message: msg, authorName: realName(names[me]), authorGender: genderOf(data.genders, me), ...fixAsk, ...(pic ? { image: pic.data } : {}) }, (delta) => {
        raw += delta;
        setConv((cur) => cur && { ...cur, messages: cur.messages.map((m) => (m === aiMsg || (m.pending && m.role === 'ai') ? { ...m, text: parseReply(raw).text } : m)) });
      }, ctl.signal);
      // The numbers in the answer are the screen's numbers, exactly.
      const truths = truthsOf(summary);
      // And what the person wrote in this conversation ("1,380" stays 1,380).
      for (const m of [...(c.messages || []), { role: 'user', text: msg }]) if (m.role === 'user') for (const x of String(m.text || '').match(/\d[\d,]*(?:\.\d+)?/g) || []) { const v = Math.round(Number(x.replace(/,/g, ''))); if (v >= 1000) truths.add(v); }
      // (Not the list's amounts: they are the list's, not the screen's numbers.)
      const marks = [raw.indexOf(LIST_MARK), raw.indexOf(FIX_MARK), raw.indexOf(BALANCE_MARK)].filter((i) => i >= 0);
      const cut = marks.length ? Math.min(...marks) : -1;
      raw = cut >= 0 ? fixSums(alignNumbers(raw.slice(0, cut), truths)) + raw.slice(cut) : fixSums(alignNumbers(raw, truths));
      const list = parseList(raw);
      const balance = parseBalance(raw);
      const fix = candidates.length ? parseFix(raw, data.txs, data.categories) : null;
      const reply = parseReply(raw);
      const finalText = reply.text || 'לא התקבלה תשובה. נסו לנסח אחרת.';
      answered = reply.text || null;
      setConv((cur) => cur && { ...cur, messages: cur.messages.map((m) => (m.pending ? { role: 'ai', text: finalText, author_id: me, ...(list ? { list, fresh: true } : {}), ...(fix ? { fix } : {}), ...(balance ? { balance } : {}) } : m)) });
      setSuggestions(reply.suggestions);
      // The full reply is saved, with the follow-ups, as the current app does.
      await addMessage({ conversationId: c.id, hid, userId: me, role: 'ai', text: raw || finalText });
      // When the person mentioned an amount or a decision: update the data
      // from the conversation (shown, with undo), or offer to, if they chose so.
      if (worthLearning(c.messages.slice(0, -1).filter((m) => !m.local), learnedFrom(c.id))) {
        if (autoLearn()) learnQuietly({ ...c, messages: c.messages.map((m) => (m.pending ? { role: 'ai', text: finalText, author_id: me } : m)) });
        else setOffer(true);
      }
      refresh();
    } catch (err) {
      const stopped = err.name === 'AbortError';
      // Stopped by the person: the question stays, marked, and its text is
      // back in the box to edit and send again.
      setConv((cur) => {
        if (!cur) return cur;
        const msgs = cur.messages.filter((m) => !m.pending);
        let last = -1;
        msgs.forEach((m, i) => { if (m.role === 'user') last = i; });
        return { ...cur, messages: stopped && last >= 0 ? msgs.map((m, i) => (i === last ? { ...m, stopped: true } : m)) : msgs };
      });
      if (stopped && !pic) setDraft(msg);
      // Saved, so the question shows as stopped when the conversation opens again.
      if (stopped && c && c.id) addMessage({ conversationId: c.id, hid, userId: me, role: 'ai', text: STOP_MARK }).catch(() => {});
      setError(stopped ? '' : (err.message || 'משהו השתבש. נסו שוב.'));
      // The picture waits in the box again, to try once more without picking it again.
      if (pic) setImage(pic);
    }
    abort.current = null;
    setBusy(false);
    return answered;
  };

  // Stops the answer being written (the question stays, to edit).
  const stop = () => { if (abort.current) { abort.current.abort(); track('advisor_stop'); } };

  // ── voice conversation: listen, answer aloud, listen again ──
  const endTalk = (why = '') => {
    talkOn.current = false;
    if (talkStop.current) { talkStop.current(); talkStop.current = null; }
    stopSpeaking(); setTalk(null); setHeard('');
    if (why) setError(why);
  };
  const talkRound = (misses = 0) => {
    if (!talkOn.current) return;
    setTalk('listening'); setHeard('');
    let said = '';
    talkStop.current = listen({
      onText: (t) => { said = t; setHeard(t); },
      onInterim: (w) => { if (!said) setHeard(w); },
      onError: (e) => endTalk(e === 'not-allowed' ? 'אין הרשאה למיקרופון. אפשר לאשר בהגדרות הטלפון.' : ''),
      onEnd: async () => {
        talkStop.current = null;
        if (!talkOn.current) return;
        if (!said) { if (misses >= 2) endTalk(); else talkRound(misses + 1); return; }
        setTalk('thinking');
        const reply = await send(said);
        if (!talkOn.current) return;
        if (reply && canSpeak()) { setTalk('speaking'); speak(reply, () => talkRound()); } else talkRound();
      }
    });
  };
  const startTalking = () => {
    if (!canListen() || !aiOn) return;
    stopSpeaking(); setError('');
    talkOn.current = true;
    track('advisor_talk');
    talkRound();
  };
  useEffect(() => { if (startTalk && hid) startTalking(); return () => endTalk(); }, []);
  const talkBar = talk && html`<div class=${'talk-bar ' + talk} role="status">
    <span class="talk-orb" aria-hidden="true"><${Icon} name="spark" size=${20} /></span>
    <span class="talk-text"><b>${talk === 'listening' ? 'מקשיב…' : talk === 'thinking' ? 'חושב…' : 'מדבר…'}</b><span>${talk === 'listening' ? (heard || 'דברו כרגיל, ואחרי הפסקה קצרה היועץ יענה') : 'שיחה קולית'}</span></span>
    ${talk === 'speaking' && html`<button type="button" class="btn-text" onClick=${() => { stopSpeaking(); talkRound(); }}>לדלג</button>`}
    <button type="button" class="btn btn-ghost talk-end" onClick=${() => endTalk()}>סיום</button>
  </div>`;

  // Reads the conversation and applies what fits the data, without asking;
  // the note under the conversation says what changed and can undo each.
  const learnQuietly = async (c) => {
    try {
      if (!memories.current) memories.current = await loadMemories(hid).catch(() => []);
      const ctx = { ...data, memories: memories.current };
      const raw = await askLearnings({ messages: learnMessages(c.messages.filter((m) => !m.local), memberName), context: learnContext(ctx) });
      const all = normalizeItems(raw, ctx).filter(isValid);
      markLearned(c.id, c.messages.length);
      // Deleting is never done by itself: the person confirms it below.
      const dels = all.filter((it) => it.kind === 'tx_delete');
      if (dels.length) setToDelete({ items: dels, status: 'ask' });
      const items = all.filter((it) => it.kind !== 'tx_delete');
      if (!items.length) return;
      const { done } = await applyLearnings(items, { hid, userId: me, conversationId: c.id });
      memories.current = null;
      if (done.length) { setUpdated(done.map((it) => ({ ...it, undone: false, convId: c.id }))); recordApplied(c.id, done.map(describeItem)); track('learn_auto'); }
    } catch (_err) { /* the conversation goes on; "what I learned" still works */ }
  };
  const confirmDelete = async () => {
    setToDelete((d) => ({ ...d, status: 'saving' }));
    const { done, failed } = await applyLearnings(toDelete.items, { hid, userId: me, conversationId: conv && conv.id });
    setToDelete({ items: done, status: failed.length ? 'failed' : 'done' });
    if (conv && done.length) recordApplied(conv.id, done.map(describeItem));
  };
  const undoOne = async (i) => {
    const it = updated[i];
    try { await undoLearning(it, { hid }); memories.current = null; setUpdated((u) => u.map((x, j) => (j === i ? { ...x, undone: true } : x))); recordUndo(it.convId || (conv && conv.id), describeItem(it)); track('learn_undo'); } catch (_err) { setError('הביטול לא נשמר. נסו שוב.'); }
  };

  const startLearn = async () => {
    setOffer(false); setError('');
    setLearn({ status: 'loading' });
    try {
      if (!memories.current) memories.current = await loadMemories(hid).catch(() => []);
      const ctx = { ...data, memories: memories.current };
      const raw = await askLearnings({ messages: learnMessages(conv.messages.filter((m) => !m.local), memberName), context: learnContext(ctx) });
      setLearn({ status: 'review', items: normalizeItems(raw, ctx) });
    } catch (err) {
      setLearn({ status: 'error', error: err.message || 'משהו השתבש. נסו שוב.' });
    }
  };
  const applyLearn = async (chosen) => {
    setLearn((l) => ({ ...l, status: 'saving' }));
    const result = await applyLearnings(chosen, { hid, userId: me, conversationId: conv.id });
    if (result && result.done && result.done.length) recordApplied(conv.id, result.done.map(describeItem));
    markLearned(conv.id, conv.messages.length);
    memories.current = null;
    setLearn({ status: 'done', result });
  };
  const closeLearn = () => {
    if (learn && learn.status === 'review') markLearned(conv.id, conv.messages.length);
    setLearn(null);
  };
  const dismissOffer = () => { markLearned(conv.id, conv.messages.length); setOffer(false); };

  const mic = () => {
    if (listening) { listening(); setListening(null); return; }
    const stop = listen({ onText: (t) => setDraft((d) => (d ? d + ' ' : '') + t), onEnd: () => setListening(null), onError: () => { setListening(null); setError('לא הצלחנו לשמוע. בדקו שיש הרשאה למיקרופון.'); } });
    setListening(() => stop);
  };
  const toggleSpeak = (i, text) => {
    if (speaking === i) { stopSpeaking(); setSpeaking(null); return; }
    speak(text, () => setSpeaking(null));
    setSpeaking(i);
  };
  const togglePrivate = async () => {
    try { await setPrivate(conv.id, !conv.is_private); setConv({ ...conv, is_private: !conv.is_private }); refresh(); } catch (_err) { setError('לא נשמר. נסו שוב.'); }
  };

  if (!hid) return html`<div class="card muted">היועץ זמין אחרי שמתחברים למשק בית.</div>`;

  const offCard = !aiOn && html`<div class="card adv-off">
    <b>היועץ כבוי</b><span>שום נתון לא נשלח ל-AI. אפשר עדיין לקרוא שיחות קודמות.</span>
    <button type="button" class="att-btn" style="--tone:var(--accent)" onClick=${() => setAiEnabled(true)}>להפעיל את היועץ</button>
  </div>`;

  // ── a conversation ──
  if (conv) {
    const mine = conv.user_id === me;
    return html`<div class="adv">
      ${talkBar}
      <div class="adv-bar">
        <button type="button" class="btn-text" onClick=${() => { stopSpeaking(); setConv(null); setSuggestions([]); setLearn(null); setOffer(false); setReport(false); refresh(); }}>‹ כל השיחות</button>
        <span style="flex:1"></span>
        ${owner && conv.id && aiOn && !learn && !report && conv.messages.some((m) => m.role === 'ai' && !m.pending && !m.local) && html`<button type="button" class="chip" disabled=${busy} onClick=${() => { stopSpeaking(); setReport(true); }}><${Icon} name="edit" size=${16} />דוח</button>`}
        ${conv.id && aiOn && !learn && !report && conv.messages.some((m) => m.role === 'user') && html`<button type="button" class="chip learn-btn" disabled=${busy} onClick=${startLearn}><${Icon} name="bulb" size=${16} />מה למדתי</button>`}
        ${conv.id && mine && html`<button type="button" class="chip" aria-pressed=${String(conv.is_private)} onClick=${togglePrivate}>${conv.is_private ? html`<${Icon} name="lock" size=${16} />פרטית` : html`<${Icon} name="together" size=${16} />משותפת`}</button>`}
      </div>
      ${!mine && html`<span class="faint" style="font-size:14px">שיחה ש${memberName(conv.user_id)} פתח/ה. אפשר להמשיך אותה.</span>`}
      ${report ? html`<${ChatReport} conv=${conv} messages=${reportMessages(conv.messages, memberName)} changes=${(conv.applied || []).filter((x) => !x.undone).map((x) => x.text)} onClose=${() => setReport(false)} />` : learn ? html`<${LearnReview} state=${learn} onChange=${(items) => setLearn((l) => ({ ...l, items }))} onApply=${applyLearn} onCancel=${closeLearn} onRetry=${startLearn} />` : html`
      <div class="adv-log" ref=${logRef} aria-live="polite">
        ${conv.messages.length === 0 && html`<div class="muted" style="font-size:14px;text-align:center;padding:16px 0">שאלו כל דבר על הכסף שלכם</div>`}
        ${conv.messages.map((m, i) => html`<div class=${'adv-msg ' + (m.role === 'user' ? (m.author_id === me ? 'me' : 'partner') : 'ai')} key=${m.id || i}>
          ${m.role === 'user' && m.author_id !== me && html`<small>${memberName(m.author_id)}</small>`}
          ${m.pending && !m.text
            ? html`<span class="adv-thinking" role="status"><span class="dots" aria-hidden="true"><i></i><i></i><i></i></span>היועץ חושב…</span>`
            : m.role === 'user' && String(m.text || '').startsWith(PIC_MARK)
              ? html`${m.thumb && html`<img class="adv-thumb" src=${m.thumb} alt="התמונה שצורפה" />`}<span class="adv-pic-line"><${Icon} name="image" size=${15} />${PIC_MARK}${m.thumb ? '' : ' (לא נשמרת)'}</span><span>${String(m.text).slice(PIC_MARK.length + 3)}</span>`
              : html`<span class=${m.pending ? 'adv-streaming' : ''}>${m.text}</span>`}
          ${m.stopped && html`<small class="adv-stopped">נעצר לפני שענה. השאלה בתיבה למטה, אפשר לערוך ולשלוח שוב.</small>`}
          ${m.balance && html`<${BalanceCard} balance=${m.balance} />`}
          ${m.fix && hid && html`<${FixCard} fix=${m.fix} hid=${hid} categories=${data.categories} />`}
          ${m.list && hid && html`<${ShopListCard} list=${m.list} hid=${hid} people=${data.people} onList=${(shop && shop.onList) || []} build=${!!m.fresh} />`}
          ${m.howto && html`<div class="adv-howto">
            <small class="faint">תשובה מהירה מהמדריך של האפליקציה</small>
            <div class="adv-howto-actions">
              ${m.howto.go && html`<button type="button" class="btn adv-go" onClick=${() => { track('howto_go'); go(m.howto.go); }}>${m.howto.cta}</button>`}
              ${aiOn && html`<button type="button" class="btn-text" disabled=${busy} onClick=${() => send(m.question, { force: true })}>לא זה? לשאול את היועץ</button>`}
            </div>
          </div>`}
          ${m.role === 'ai' && !m.local && asOfLabel(m.created_at) && html`<small class="adv-asof">${asOfLabel(m.created_at)}</small>`}
          ${m.role === 'ai' && !m.pending && m.text && canSpeak() && html`<button type="button" class="adv-speak" aria-label=${speaking === i ? 'להפסיק להקריא' : 'להקריא'} onClick=${() => toggleSpeak(i, m.text)}>${speaking === i ? '■' : html`<${Icon} name="speaker" size=${18} />`}</button>`}
        </div>`)}
      ${updated.length > 0 && html`<div class="card learn-auto" role="status">
        <div class="learn-auto-head">
          <button type="button" class="learn-auto-toggle" aria-expanded=${String(updatedOpen)} onClick=${() => setUpdatedOpen((o) => !o)}><${Icon} name="edit" size=${16} />${updated.length === 1 ? 'עדכנתי דבר אחד לפי השיחה' : 'עדכנתי ' + updated.length + ' דברים לפי השיחה'}<span class="learn-auto-more">${updatedOpen ? 'להסתיר' : 'לראות'}</span></button>
          <button type="button" class="btn-text" onClick=${() => { setUpdated([]); setUpdatedOpen(false); setPastHidden(true); }}>הבנתי</button>
        </div>
        ${updatedOpen && updated.map((it, i) => html`<div class="learn-auto-row" style="display:flex;align-items:center;gap:8px;font-size:14px">
          <span style=${'flex:1;' + (it.undone ? 'text-decoration:line-through;opacity:.55' : '')}>${describeItem(it)}</span>
          ${it.undone ? html`<span class="faint" style="font-size:14px">בוטל</span>` : html`<button type="button" class="btn-text" style="font-size:14px" onClick=${() => undoOne(i)}>ביטול</button>`}
        </div>`)}
      </div>`}
      ${updated.length === 0 && !pastHidden && (conv.applied || []).some((x) => !x.undone) && html`<div class="card learn-auto learn-past" role="note">
        <div class="learn-auto-head">
          <button type="button" class="learn-auto-toggle" aria-expanded=${String(appliedOpen)} onClick=${() => setAppliedOpen((o) => !o)}><${Icon} name="edit" size=${16} />${(() => { const n = conv.applied.filter((x) => !x.undone).length; return n === 1 ? 'השיחה הזו עדכנה דבר אחד באפליקציה' : 'השיחה הזו עדכנה ' + n + ' דברים באפליקציה'; })()}<span class="learn-auto-more">${appliedOpen ? 'להסתיר' : 'לראות'}</span></button>
          <button type="button" class="btn-text" onClick=${() => { setPastHidden(true); setAppliedOpen(false); }}>הבנתי</button>
        </div>
        ${appliedOpen && conv.applied.filter((x) => !x.undone).map((x) => html`<div class="learn-auto-row" style="font-size:14px">${x.text}</div>`)}
      </div>`}
      ${toDelete && html`<div class="card learn-delete stack" role="status" style="gap:8px;border:1px solid var(--danger)">
        <b style="font-size:15px;display:flex;align-items:center;gap:6px">${toDelete.status === 'done' ? 'נמחק' : toDelete.status === 'failed' ? 'חלק לא נמחק. נסו שוב.' : 'למחוק את התנועות האלה?'}</b>
        ${toDelete.items.flatMap((it) => it.txs).map((t) => html`<div style="display:flex;justify-content:space-between;gap:8px;font-size:14px">
          <span style="flex:1;min-width:0">${t.description}<small class="muted" style="display:block">${String(t.tx_date).slice(0, 10).split('-').reverse().join('.')}</small></span>
          <b class="num">${(t.type === 'income' ? '+' : '−') + '₪' + Math.round(t.amount).toLocaleString('he-IL')}</b>
        </div>`)}
        ${toDelete.status === 'done'
          ? html`<span class="muted" style="font-size:13px">אפשר לשחזר תוך 30 יום: פרופיל ← "המידע שלנו". <button type="button" class="btn-text" onClick=${() => setToDelete(null)}>סגירה</button></span>`
          : html`<span class="muted" style="font-size:13px">נמחק רק אם תאשרו. אפשר לשחזר תוך 30 יום.</span>
            <div style="display:flex;gap:8px">
              <button type="button" class="btn" style="flex:1;background:var(--danger);color:#fff" disabled=${toDelete.status === 'saving'} onClick=${confirmDelete}>${toDelete.status === 'saving' ? 'מוחק…' : 'למחוק'}</button>
              <button type="button" class="btn btn-ghost" style="flex:1" disabled=${toDelete.status === 'saving'} onClick=${() => setToDelete(null)}>לא</button>
            </div>`}
      </div>`}
      ${suggestions.length > 0 && html`<div class="chips">${suggestions.map((s) => html`<button type="button" class="chip" disabled=${busy || !aiOn} onClick=${() => send(s)}>${s}</button>`)}</div>`}
      ${error && html`<div class="adv-err" role="alert">${error}</div>`}
      ${offer && !busy && aiOn && html`<div class="card learn-offer" role="status"><span>סיפרתם משהו שכדאי לשמור. לעדכן את היעדים והנתונים לפי השיחה?</span>
        <div class="learn-actions"><button type="button" class="btn" onClick=${startLearn}>לבדוק מה למדתי</button><button type="button" class="btn-text" onClick=${dismissOffer}>לא עכשיו</button></div></div>`}
      </div>
      ${offCard || html`<${Composer} draft=${draft} setDraft=${setDraft} busy=${busy} pic=${{ image, attach, clear: () => setImage(null), note: picNote, okNote: () => { writeLocal(picNoteKey, '1'); setPicNote(false); } }} onSend=${(v) => send(v ?? draft)} onStop=${stop} onMic=${canListen() ? mic : null} listening=${!!listening} onTalk=${canListen() && canSpeak() && !talk ? startTalking : null} />`}`}
    </div>`;
  }

  // ── recent conversations ──
  return html`<div class="adv">
    ${talkBar}
    ${offCard}
    ${aiOn && html`<div class="stack" style="gap:8px">
      <b style="font-size:14px;color:var(--muted)">אפשר לשאול למשל</b>
      <div class="chips">${starters(screen).map((s) => html`<button type="button" class="chip" disabled=${busy} onClick=${() => { setConv({ id: null, user_id: me, is_private: false, messages: [] }); send(s); }}>${s}</button>`)}</div>
      <${Composer} draft=${draft} setDraft=${setDraft} busy=${busy} pic=${{ image, attach, clear: () => setImage(null), note: picNote, okNote: () => { writeLocal(picNoteKey, '1'); setPicNote(false); } }} onSend=${(v) => { setConv({ id: null, user_id: me, is_private: false, messages: [] }); send(v ?? draft); }} onStop=${stop} onMic=${canListen() ? mic : null} listening=${!!listening} onTalk=${canListen() && canSpeak() && !talk ? startTalking : null} />
    </div>`}
    ${error && html`<div class="adv-err" role="alert">${error}</div>`}
    <div class="stack" style="gap:6px">
      <b style="font-size:14px;color:var(--muted)">שיחות אחרונות</b>
      ${list === null && !listError && html`<div class="list" aria-busy="true">${[0, 1, 2].map((i) => html`<div class="skel-row" key=${i}><span class="skel" style="width:60%"></span><span class="skel" style="width:35%"></span></div>`)}</div>`}
      ${listError && html`<span class="muted" style="font-size:14px">לא הצלחנו לטעון את השיחות. <button type="button" class="btn-text" onClick=${refresh}>לנסות שוב</button></span>`}
      ${list && list.length === 0 && html`<span class="muted" style="font-size:14px">עוד אין שיחות.</span>`}
      ${list && list.length > 0 && html`<div class="list">${list.map((c) => html`<button type="button" class="row" key=${c.id} onClick=${() => open(c.id)}>
        <span class="row-main"><b>${c.title || 'שיחה'}</b><span>${(c.user_id === me ? 'שלך' : 'של ' + memberName(c.user_id)) + (c.is_private ? ' · פרטית' : '') + ' · ' + when(c.updated_at)}</span></span>
      </button>`)}</div>`}
    </div>
  </div>`;
}

// The question box grows with what is typed (up to a few lines, then it
// scrolls), so every word stays visible. Enter sends; Shift+Enter is a new line.
function grow(el) {
  if (!el) return;
  el.style.height = 'auto';
  el.style.height = Math.min(el.scrollHeight + 2, 168) + 'px';
}
function Composer({ draft, setDraft, busy, onSend, onStop, onMic, listening, onTalk, pic }) {
  const box = useRef(null);
  const fileRef = useRef(null);
  const canSend = !!(draft.trim() || (pic && pic.image));
  // A screenshot pasted into the box (Ctrl+V) is attached like a picked one.
  const paste = (e) => {
    if (!pic) return;
    const f = [...((e.clipboardData && e.clipboardData.files) || [])].find((x) => /^image\//.test(x.type));
    if (f) { e.preventDefault(); pic.attach(f); }
  };
  // Back to one line once the question was sent (or the mic filled it in).
  useEffect(() => { grow(box.current); }, [draft]);
  // What is in the box right now (not the last render's draft: a fast
  // Enter right after typing would otherwise send nothing).
  const ok = (v) => !busy && (v.trim() || (pic && pic.image));
  return html`${pic && pic.note && pic.image && html`<div class="adv-pic-note" role="note">
      <${Icon} name="lock" size=${18} />
      <span><b>התמונות לא נשמרות.</b> כדי לשמור על הפרטיות שלכם, התמונה משמשת רק כדי לענות לכם ולא נשמרת אצלנו. בשיחה יישאר רק "${PIC_MARK}" והתשובה.</span>
      <button type="button" class="btn-text" onClick=${pic.okNote}>הבנתי</button>
    </div>`}
    ${pic && pic.image && html`<div class="adv-pic">
      <img src=${pic.image.data} alt="התמונה שתישלח" />
      <span class="adv-pic-t"><b>תמונה מצורפת</b><small>התמונה לא נשמרת</small></span>
      <button type="button" class="icon-btn" aria-label="להסיר את התמונה" onClick=${pic.clear} disabled=${busy}><${Icon} name="x" size=${18} /></button>
    </div>`}
    <form class="adv-compose" onSubmit=${(e) => { e.preventDefault(); const v = box.current ? box.current.value : draft; if (ok(v)) onSend(v); }}>
    <textarea class="input adv-input" rows="1" value=${draft} ref=${box}
      onInput=${(e) => { setDraft(e.target.value); grow(e.target); }}
      onPaste=${paste}
      onKeyDown=${(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); const v = e.target.value; if (ok(v)) onSend(v); } }}
      placeholder=${listening ? 'מקשיב…' : pic && pic.image ? 'מה לשאול על התמונה? (אפשר גם בלי)' : 'שאלו את היועץ'} aria-label="שאלה ליועץ" disabled=${busy}></textarea>
    ${pic && html`<button type="button" class="icon-btn adv-attach" aria-label="לצרף תמונה" onClick=${() => fileRef.current && fileRef.current.click()} disabled=${busy}><${Icon} name="image" size=${20} /></button>
      <input type="file" accept="image/*" ref=${fileRef} hidden onChange=${(e) => { const f = e.target.files && e.target.files[0]; e.target.value = ''; pic.attach(f); }} />`}
    ${onMic && html`<button type="button" class=${'icon-btn adv-mic' + (listening ? ' on' : '')} aria-label=${listening ? 'להפסיק הקלטה' : 'להקליט שאלה'} aria-pressed=${String(listening)} onClick=${onMic} disabled=${busy}><${Icon} name="mic" size=${20} /></button>`}
    ${onTalk && html`<button type="button" class="icon-btn adv-talk-btn" aria-label="שיחה קולית: לדבר עם היועץ בלי להקליד" title="שיחה קולית" onClick=${onTalk} disabled=${busy}><${Icon} name="wave" size=${20} /></button>`}
    ${busy && onStop
      ? html`<button type="button" key="stop" class="btn adv-stop" onClick=${(e) => { e.preventDefault(); onStop(); }}><span class="adv-stop-sq" aria-hidden="true"></span>לעצור</button>`
      : html`<button type="submit" key="send" class="btn" disabled=${busy || !canSend}>${busy ? html`<span class="spinner" aria-label="שולח"></span>` : 'לשאול'}</button>`}
  </form>
  <p class="adv-legal">מידע כללי, לא ייעוץ השקעות, מס או משפט. AI יכול לטעות. <a href="/terms" target="_blank" rel="noopener">תנאי שימוש</a></p>`;
}
