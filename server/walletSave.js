// Saving the expense of a payment notification (what it becomes is decided in
// server/walletTx.mjs). The database and the AI come from the server, so this
// can be tested with made-up ones.
//
// deps: { db, ilsRate(currency, date), israelDateOf(time), report(err, where),
//         askAi({ prompt, text }) → text or null when there is no AI or quota,
//         parseList(text) → array or null }

const crypto = require('crypto');

const YEAR = 365 * 86400000;
const MAX_ROWS = 6000;

module.exports = function walletSaver(deps) {
  const { db, ilsRate, israelDateOf, report, askAi, parseList } = deps;
  const busy = new Set();
  let mods = null;
  const load = () => (mods = mods || Promise.all([import('./walletTx.mjs'), import('../public/app/src/domain/statement.js')]));

  async function historyOf(hid, date) {
    const since = new Date(Date.parse(date + 'T12:00:00Z') - YEAR).toISOString().slice(0, 10);
    const out = [];
    for (let from = 0; from < MAX_ROWS; from += 1000) {
      const { data, error } = await db.from('transactions').select('id,type,amount,description,tx_date,created_at,category_id,subcategory_id,nature,source,card_id,import_id')
        .eq('household_id', hid).gte('tx_date', since).order('tx_date', { ascending: false }).order('id').range(from, from + 999);
      if (error) throw error;
      out.push(...data);
      if (data.length < 1000) break;
    }
    return out;
  }

  // A business never seen before: the AI chooses its category, as in a
  // statement upload. When it is not sure, or there is no AI, the expense
  // waits for a category as usual.
  async function category(txId, row, hid, categories) {
    const [, st] = await load();
    const answer = await askAi({ hid, prompt: st.categorizePrompt(categories), text: st.categorizeText([row]) });
    if (!answer) return;
    const [t] = st.applyAiCategories([row], [row], parseList(answer), categories);
    if (!t.category_id) return;
    // Unless the person chose one meanwhile.
    const { error } = await db.from('transactions').update({ category_id: t.category_id, subcategory_id: t.subcategory_id || null })
      .eq('id', txId).eq('household_id', hid).is('category_id', null);
    if (error) throw error;
  }

  // One notification → one expense. asked: the person pressed "add", so only
  // a notification with no amount is refused. Returns { id } of the new
  // expense, or { why } (kept with the notification, and shown).
  return async function save(note, hid, userId, { asked = false } = {}) {
    if (note.transaction_id || busy.has(note.id)) return { why: 'already' };
    busy.add(note.id);
    const parsed = note.parsed || {};
    const setNote = (patch) => db.from('captured_notifications').update(patch).eq('id', note.id).eq('household_id', hid);
    const skip = async (status, why) => {
      const { error } = await setNote({ status, parsed: { ...parsed, why } });
      if (error) report(new Error(error.message), 'capture:note');
      return { why };
    };
    let saved = null;
    try {
      const [w] = await load();
      const why = w.whyNot(note);
      if (asked ? !(parsed.amount > 0) || !parsed.currency : why) return await skip('ignored', why || 'unread');
      if (!asked) {
        const since = new Date(new Date(note.received_at).getTime() - 5 * 60000).toISOString();
        const { data: near, error } = await db.from('captured_notifications').select('id,received_at,title,body').eq('household_id', hid)
          .gte('received_at', since).lte('received_at', note.received_at).limit(50);
        if (error) throw error;
        if (w.isRepeat(note, near)) return await skip('ignored', 'repeat');
      }
      const date = israelDateOf(note.received_at);
      const rate = parsed.currency === 'ILS' ? { rate: 1 } : await Promise.resolve(ilsRate(parsed.currency, date)).catch(() => null);
      if (!rate) return await skip('failed', 'rate');

      const [history, cards, rules, cats] = await Promise.all([
        historyOf(hid, date),
        db.from('credit_cards').select('id,name,last4,bank_account_id,is_active').eq('household_id', hid),
        db.from('category_rules').select('type,match,category_id,subcategory_id').eq('household_id', hid),
        db.from('categories').select('id,name,parent_id,kind').eq('household_id', hid)
      ]);
      for (const r of [cards, rules, cats]) if (r.error) throw r.error;
      const row = w.toExpense({ parsed, date, rate: rate.rate, cards: cards.data, rules: rules.data, history, categories: cats.data });
      if (!asked && w.alreadyIn(row, history)) return await skip('ignored', 'already');

      // The id is chosen here from the notification's own, so the same
      // notification can never become two expenses, whatever happens between
      // the two writes (a second insert is refused by the primary key).
      const id = idOf(note.id);
      const { error } = await db.from('transactions').insert({ ...row, id, household_id: hid, created_by: userId });
      if (error && error.code !== '23505') throw error;
      saved = id;
      const { error: linkErr } = await setNote({ status: 'created', transaction_id: id });
      if (linkErr) report(new Error(linkErr.message), 'capture:link');
      if (!row.category_id && !error) await category(id, row, hid, cats.data).catch((err) => report(err, 'capture:category'));
      return { id };
    } catch (err) {
      if (!saved) await skip('failed', 'error').catch(() => {});
      throw err;
    } finally {
      busy.delete(note.id);
    }
  };
};

// A stable uuid made from the notification's id.
function idOf(noteId) {
  const h = crypto.createHash('sha256').update('wallet:' + noteId).digest('hex');
  return h.slice(0, 8) + '-' + h.slice(8, 12) + '-5' + h.slice(13, 16) + '-a' + h.slice(17, 20) + '-' + h.slice(20, 32);
}
module.exports.idOf = idOf;
