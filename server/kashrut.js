// The owner's kashrut review, on the server: the queue, a product's sources
// and history, and the three decisions (add a source, confirm, no source
// found). The rules themselves are in public/app/src/domain/kashrutReview.js
// (passed in as `rules`), so the app and the server check the same things.
// A confirmed certifier becomes the owner's vote in kosher_votes, which
// product search already reads first; nothing else is shown to families.

const PAGE = 30;
const PRODUCT = 'name,names,maker,qty,unit,kosher_cert';
const okCode = (c) => /^[0-9]{4,20}$/.test(String(c || ''));

function makeKashrut({ db, rules, prices, ownerVote, now = () => new Date() }) {
  const at = () => now().toISOString();

  async function counts() {
    const { data, error } = await db.rpc('kashrut_counts', { p_due_before: rules.dueBefore(now()) });
    if (error) throw error;
    const c = { pending: 0, manual: 0, conflict: 0, verified: 0, missing: 0, free: 0, due: 0 };
    for (const r of data || []) c[r.status] = r.n;
    return c;
  }

  async function log(row) {
    const { error } = await db.from('kashrut_decisions').insert({ at: at(), ...row });
    if (error) throw error;
  }

  // The queue: one page of one list. Products that need no kashrut (not
  // food, fresh produce) are set aside on the way, so they do not wait.
  async function list({ view = 'todo', q = '', offset = 0 } = {}) {
    const v = rules.VIEWS[view] || rules.VIEWS.todo;
    const text = String(q || '').trim().slice(0, 40);
    const items = [];
    let from = Math.max(0, Number(offset) || 0);
    let more = false;
    for (let round = 0; round < 3 && items.length < PAGE; round++) {
      let query = db.from('kashrut_reviews').select('barcode,status,cert,chains,families,priority,decided_at,note,price_products!inner(' + PRODUCT + ')').in('status', v.statuses);
      if (v.due) query = query.lt('decided_at', rules.dueBefore(now()));
      if (/^[0-9]{3,20}$/.test(text)) query = query.like('barcode', text + '%');
      else if (text) query = query.ilike('price_products.names', '%' + text.replace(/[%_,()]/g, ' ') + '%');
      query = v.statuses.includes('verified') || view === 'missing'
        ? query.order('decided_at', { ascending: !!v.due }).order('barcode')
        : query.order('status').order('priority', { ascending: false }).order('barcode');
      const { data, error } = await query.range(from, from + PAGE - 1);
      if (error) throw error;
      const rows = (data || []).map(({ price_products: product, ...r }) => ({ ...r, product }));
      from += rows.length;
      more = rows.length === PAGE;
      const free = view === 'todo' ? rows.filter((r) => r.product && prices.kashrutFree(r.product)) : [];
      if (free.length) {
        const codes = free.map((r) => r.barcode);
        const { error: e2 } = await db.from('kashrut_reviews').update({ status: 'free', updated_at: at() }).in('barcode', codes);
        if (e2) throw e2;
        from -= free.length; // they left this list, so the next page starts earlier
      }
      items.push(...rows.filter((r) => !free.includes(r)));
      if (!more) break;
    }
    return { counts: await counts(), items: items.slice(0, PAGE), next: more ? from : null };
  }

  async function review(barcode) {
    const { data, error } = await db.from('kashrut_reviews').select('barcode,status,cert,chains,families,priority,decided_at,note').eq('barcode', barcode).maybeSingle();
    if (error) throw error;
    if (data) return data;
    // A product that came in after tonight's queue was filled.
    const { data: p } = await db.from('price_products').select('barcode').eq('barcode', barcode).maybeSingle();
    if (!p) return null;
    const row = { barcode, status: 'pending', chains: 0, families: 0, priority: 0 };
    const { error: e2 } = await db.from('kashrut_reviews').insert(row);
    if (e2) throw e2;
    return { ...row, cert: null, decided_at: null, note: null };
  }

  async function sourcesOf(barcode) {
    const { data, error } = await db.from('kashrut_sources').select('id,cert_text,cert,url,issuer,kind,source_date,note,created_at').eq('barcode', barcode).order('created_at');
    if (error) throw error;
    return data || [];
  }

  async function detail(barcode) {
    if (!okCode(barcode)) return null;
    const r = await review(barcode);
    if (!r) return null;
    const [{ data: product }, sources, { data: decisions }] = await Promise.all([
      db.from('price_products').select('barcode,' + PRODUCT).eq('barcode', barcode).maybeSingle(),
      sourcesOf(barcode),
      db.from('kashrut_decisions').select('action,status,cert,source_id,note,at').eq('barcode', barcode).order('at', { ascending: false }).limit(50)
    ]);
    return { review: r, product, sources, decisions: decisions || [] };
  }

  const setReview = async (barcode, row) => {
    const { error } = await db.from('kashrut_reviews').update({ ...row, updated_at: at() }).eq('barcode', barcode);
    if (error) throw error;
  };
  const dropOwnerVote = async (barcode) => {
    const { error } = await db.from('kosher_votes').delete().eq('barcode', barcode).eq('household_id', ownerVote).eq('by_owner', true);
    if (error) throw error;
  };

  async function addSource(barcode, input) {
    if (!okCode(barcode)) return { error: 'ברקוד לא תקין.' };
    const r = await review(barcode);
    if (!r) return { error: 'המוצר לא נמצא בקטלוג.' };
    const read = rules.readSource(input, now());
    if (read.error) return read;
    const { data: saved, error } = await db.from('kashrut_sources').insert({ barcode, ...read.source, created_at: at() }).select('id').single();
    if (error) throw error;
    const sources = await sourcesOf(barcode);
    const status = rules.statusAfterSource(r.status, sources);
    // A confirmed certifier that a new source disagrees with is no longer shown.
    if (r.status === 'verified' && status === 'conflict') await dropOwnerVote(barcode);
    await setReview(barcode, { status, ...(status === 'conflict' ? { cert: null } : {}) });
    await log({ barcode, action: 'source', status, cert: read.source.cert, source_id: saved.id, note: null });
    return { ok: true, status };
  }

  async function verify(barcode, { source_id: sourceId, note } = {}) {
    if (!okCode(barcode)) return { error: 'ברקוד לא תקין.' };
    const r = await review(barcode);
    if (!r) return { error: 'המוצר לא נמצא בקטלוג.' };
    const sources = await sourcesOf(barcode);
    const problem = rules.verifyProblem({ status: r.status, sources, sourceId, note });
    if (problem) return { error: problem };
    const s = sources.find((x) => x.id === sourceId);
    const { error } = await db.from('kosher_votes').upsert({ barcode, household_id: ownerVote, level: prices.certLevel(s.cert), cert: s.cert, by_owner: true }, { onConflict: 'barcode,household_id' });
    if (error) throw error;
    const clean = String(note || '').trim().slice(0, 300) || null;
    await setReview(barcode, { status: 'verified', cert: s.cert, decided_at: at(), note: clean });
    await log({ barcode, action: 'verify', status: 'verified', cert: s.cert, source_id: s.id, note: clean });
    return { ok: true, status: 'verified', cert: s.cert };
  }

  async function missing(barcode, { note } = {}) {
    if (!okCode(barcode)) return { error: 'ברקוד לא תקין.' };
    const r = await review(barcode);
    if (!r) return { error: 'המוצר לא נמצא בקטלוג.' };
    const problem = rules.missingProblem(note);
    if (problem) return { error: problem };
    const clean = String(note).trim().slice(0, 300);
    await dropOwnerVote(barcode);
    await setReview(barcode, { status: 'missing', cert: null, decided_at: at(), note: clean });
    await log({ barcode, action: 'missing', status: 'missing', cert: null, source_id: null, note: clean });
    return { ok: true, status: 'missing' };
  }

  // Every food product still waiting (not confirmed, not "not found"), most
  // important first, without the barcodes in `skip` (lists already handed
  // out): for a file to fill in once, outside the app.
  // One step of "everything still waiting": up to `max` rows read in queue
  // order after the cursor `after` ("priority|barcode"). Reading by cursor
  // stays fast at the end of the list (an offset got slower each page).
  async function remaining({ skip = [], after = null, max = 10000 } = {}) {
    const left = new Set((skip || []).map(String));
    const out = [];
    let cur = readCursor(after);
    let scanned = 0;
    let done = false;
    while (scanned < max) {
      let req = db.from('kashrut_reviews').select('barcode,chains,families,priority,price_products!inner(' + PRODUCT + ')').in('status', ['pending', 'manual', 'conflict']);
      if (cur) req = req.or('priority.lt.' + cur.priority + ',and(priority.eq.' + cur.priority + ',barcode.gt.' + cur.barcode + ')');
      const { data, error } = await req.order('priority', { ascending: false }).order('barcode').limit(1000);
      if (error) throw error;
      const rows = data || [];
      scanned += rows.length;
      for (const r of rows) {
        const p = r.price_products || {};
        if (left.has(r.barcode) || prices.kashrutFree(p)) continue;
        out.push({ barcode: r.barcode, name: p.name, maker: p.maker || '', qty: p.qty, unit: p.unit, chains: r.chains, families: r.families });
      }
      if (rows.length) { const last = rows[rows.length - 1]; cur = { priority: Number(last.priority) || 0, barcode: last.barcode }; }
      if (rows.length < 1000) { done = true; break; }
    }
    return { products: out, after: cur ? cur.priority + '|' + cur.barcode : null, scanned, done };
  }

  // After the nightly load: new products join the queue.
  async function fill() {
    const { data, error } = await db.rpc('kashrut_queue_fill');
    if (error) throw error;
    return data || 0;
  }

  return { list, detail, addSource, verify, missing, fill, counts, remaining };
}

// "priority|barcode" from the last step; anything else starts from the top.
function readCursor(text) {
  const m = /^(-?\d{1,9})\|(\d{4,20})$/.exec(String(text || ''));
  return m ? { priority: Number(m[1]), barcode: m[2] } : null;
}

module.exports = { makeKashrut, PAGE, readCursor };
