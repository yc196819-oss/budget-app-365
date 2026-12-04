// The owner's kashrut review: the rules (no confirmation without a real
// source, disagreeing sources wait, "not found" needs a note and shows
// nothing) and the server steps, against an in-memory database.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import * as rules from '../public/app/src/domain/kashrutReview.js';
import * as prices from '../public/app/src/domain/prices.js';

const require = createRequire(import.meta.url);
const { makeKashrut } = require('../server/kashrut.js');
const NOW = new Date('2026-11-29T10:00:00Z');
const OWNER = '00000000-0000-0000-0000-000000000000';
const good = { cert: 'בד"ץ בית יוסף', url: 'https://example.org/cert/1', issuer: 'בד"ץ בית יוסף', kind: 'authority', source_date: '2026-11-20' };

test('a source needs what was said, a link, who, a kind and a past date', () => {
  assert.ok(rules.readSource(good, NOW).source);
  assert.match(rules.readSource({ ...good, url: 'javascript:alert(1)' }, NOW).error, /קישור/);
  assert.match(rules.readSource({ ...good, url: 'https://u:p@example.org/' }, NOW).error, /קישור/);
  assert.match(rules.readSource({ ...good, issuer: '' }, NOW).error, /מי אמר/);
  assert.match(rules.readSource({ ...good, kind: 'blog' }, NOW).error, /סוג/);
  assert.match(rules.readSource({ ...good, source_date: '2027-01-01' }, NOW).error, /עוד לא הגיע/);
  assert.match(rules.readSource({ ...good, cert: '', cert_text: '' }, NOW).error, /מה כתוב/);
  // The words as written are read for one of our certifiers.
  assert.equal(rules.readSource({ ...good, cert: '', cert_text: 'בהשגחת בד"ץ העדה החרדית' }, NOW).source.cert, 'בד"ץ העדה החרדית');
  assert.equal(rules.readSource({ ...good, cert: '', cert_text: 'כשרות מקומית כלשהי' }, NOW).source.cert, null);
});

test('only a primary source with a known certifier can confirm', () => {
  const s = rules.readSource(good, NOW).source;
  assert.equal(rules.canVerify(s), true);
  assert.equal(rules.canVerify({ ...s, kind: 'other' }), false);
  assert.equal(rules.canVerify({ ...s, cert: null }), false);
  assert.equal(rules.canVerify({ ...s, url: '' }), false);
});

test('sources that disagree make a conflict, and confirming one needs a note', () => {
  const a = { id: 'a', ...rules.readSource(good, NOW).source };
  const b = { id: 'b', ...rules.readSource({ ...good, cert: 'הרב לנדא' }, NOW).source };
  assert.equal(rules.statusAfterSource('pending', [a]), 'manual');
  assert.equal(rules.statusAfterSource('verified', [a, { ...a, id: 'c' }]), 'verified');
  assert.equal(rules.statusAfterSource('manual', [a, b]), 'conflict');
  assert.equal(rules.verifyProblem({ status: 'manual', sources: [a], sourceId: 'a' }), null);
  assert.match(rules.verifyProblem({ status: 'conflict', sources: [a, b], sourceId: 'a', note: '' }), /סותרים/);
  assert.equal(rules.verifyProblem({ status: 'conflict', sources: [a, b], sourceId: 'a', note: 'התעודה חדשה יותר' }), null);
  assert.match(rules.verifyProblem({ status: 'manual', sources: [{ ...a, kind: 'other' }], sourceId: 'a' }), /משני/);
  assert.match(rules.verifyProblem({ status: 'manual', sources: [a], sourceId: 'zzz' }), /בחרו/);
});

test('"no source found" needs a note; a confirmation older than a year is due', () => {
  assert.ok(rules.missingProblem(''));
  assert.equal(rules.missingProblem('חיפשתי באתר היצרן'), null);
  assert.equal(rules.isDue({ status: 'verified', decided_at: '2025-11-01T00:00:00Z' }, NOW), true);
  assert.equal(rules.isDue({ status: 'verified', decided_at: '2026-06-01T00:00:00Z' }, NOW), false);
  assert.equal(rules.isDue({ status: 'missing', decided_at: '2024-01-01T00:00:00Z' }, NOW), false);
  assert.ok(rules.priorityOf(1, 0) > rules.priorityOf(0, 28), 'one family on a list beats every chain');
});

// ── the server steps, on a small in-memory PostgREST ──
function fakeDb(tables) {
  let ids = 0;
  const T = (name) => (tables[name] = tables[name] || []);
  function q(name) {
    const st = { name, filters: [], op: 'select', order: [], range: null, single: false, maybe: false, row: null, returning: false, conflict: null };
    const match = (r) => st.filters.every((f) => f(r));
    const run = () => {
      const rows = T(name);
      if (st.op === 'insert') {
        const list = (Array.isArray(st.row) ? st.row : [st.row]).map((r) => ({ ...(name === 'kashrut_sources' ? { id: 's' + ++ids } : {}), ...r }));
        rows.push(...list);
        return { data: st.single ? list[0] : list, error: null };
      }
      if (st.op === 'upsert') {
        const keys = st.conflict.split(',');
        const at = rows.findIndex((r) => keys.every((k) => r[k] === st.row[k]));
        if (at >= 0) rows[at] = { ...rows[at], ...st.row }; else rows.push({ ...st.row });
        return { data: null, error: null };
      }
      if (st.op === 'update') { rows.filter(match).forEach((r) => Object.assign(r, st.row)); return { data: null, error: null }; }
      if (st.op === 'delete') { tables[name] = rows.filter((r) => !match(r)); return { data: null, error: null }; }
      let out = rows.filter(match).map((r) => (name === 'kashrut_reviews' ? { ...r, price_products: T('price_products').find((p) => p.barcode === r.barcode) } : { ...r }));
      for (const [k, asc] of [...st.order].reverse()) out.sort((a, b) => ((a[k] ?? '') < (b[k] ?? '') ? -1 : (a[k] ?? '') > (b[k] ?? '') ? 1 : 0) * (asc ? 1 : -1));
      if (st.range) out = out.slice(st.range[0], st.range[1] + 1);
      if (st.maybe || st.single) return { data: out[0] || null, error: null };
      return { data: out, error: null };
    };
    const b = {
      select() { if (st.op !== 'select') st.returning = true; return b; },
      insert(row) { st.op = 'insert'; st.row = row; return b; },
      upsert(row, o) { st.op = 'upsert'; st.row = row; st.conflict = o.onConflict; return b; },
      update(row) { st.op = 'update'; st.row = row; return b; },
      delete() { st.op = 'delete'; return b; },
      eq(k, v) { st.filters.push((r) => r[k] === v); return b; },
      in(k, v) { st.filters.push((r) => v.includes(r[k])); return b; },
      lt(k, v) { st.filters.push((r) => r[k] != null && r[k] < v); return b; },
      like(k, v) { st.filters.push((r) => String(r[k]).startsWith(v.replace(/%$/, ''))); return b; },
      ilike(k, v) { const w = v.replace(/%/g, ''); st.filters.push((r) => String((r.price_products || {}).names || '').includes(w)); return b; },
      order(k, o = {}) { st.order.push([k, o.ascending !== false]); return b; },
      range(a, z) { st.range = [a, z]; return b; },
      // Only the cursor shape the server sends: priority.lt.P,and(priority.eq.P,barcode.gt.B)
      or(text) {
        const m = /^priority\.lt\.(-?\d+),and\(priority\.eq\.(-?\d+),barcode\.gt\.(\d+)\)$/.exec(text);
        if (!m) throw new Error('unexpected or(): ' + text);
        const p = Number(m[1]);
        st.filters.push((r) => r.priority < p || (r.priority === p && r.barcode > m[3]));
        return b;
      },
      limit(n) { st.range = [0, n - 1]; return b; },
      maybeSingle() { st.maybe = true; return b; },
      single() { st.single = true; return b; },
      then(ok, bad) { return Promise.resolve(run()).then(ok, bad); }
    };
    return b;
  }
  return {
    tables,
    from: q,
    rpc: async (fn) => {
      if (fn === 'kashrut_counts') {
        const c = {};
        for (const r of T('kashrut_reviews')) c[r.status] = (c[r.status] || 0) + 1;
        return { data: Object.entries(c).map(([status, n]) => ({ status, n })), error: null };
      }
      return { data: 0, error: null };
    }
  };
}

function setup() {
  const db = fakeDb({
    price_products: [
      { barcode: '7290000000011', name: 'חומוס מוכן 400 גרם', names: 'חומוס מוכן 400 גרם', maker: 'יצרן לדוגמה', qty: 400, unit: 'גרם' },
      { barcode: '7290000000028', name: 'נייר טואלט 32 גלילים', names: 'נייר טואלט 32 גלילים', maker: '', qty: null, unit: null },
      { barcode: '7290000000035', name: 'קפה נמס 200 גרם', names: 'קפה נמס 200 גרם', maker: '', qty: 200, unit: 'גרם' }
    ],
    kashrut_reviews: [
      { barcode: '7290000000011', status: 'pending', chains: 20, families: 0, priority: 20 },
      { barcode: '7290000000028', status: 'pending', chains: 25, families: 0, priority: 25 },
      { barcode: '7290000000035', status: 'pending', chains: 3, families: 1, priority: 103 }
    ],
    kashrut_sources: [], kashrut_decisions: [], kosher_votes: []
  });
  return { db, k: makeKashrut({ db, rules, prices, ownerVote: OWNER, now: () => NOW }) };
}

test('the queue: families first, and non-food set aside', async () => {
  const { db, k } = setup();
  const r = await k.list({ view: 'todo' });
  assert.deepEqual(r.items.map((x) => x.barcode), ['7290000000035', '7290000000011']);
  assert.equal(r.items[0].product.name, 'קפה נמס 200 גרם');
  assert.equal(db.tables.kashrut_reviews.find((x) => x.barcode === '7290000000028').status, 'free');
  assert.equal(r.counts.free, 1);
});

test('confirming: no source no confirmation; a good source writes the owner vote; "not found" takes it away', async () => {
  const { db, k } = setup();
  const code = '7290000000011';
  assert.match((await k.verify(code, { source_id: 'nope' })).error, /בחרו/);
  assert.match((await k.addSource(code, { ...good, url: 'not a link' })).error, /קישור/);
  assert.equal(db.tables.kashrut_sources.length, 0);
  assert.deepEqual(await k.addSource(code, { ...good, kind: 'other' }), { ok: true, status: 'manual' });
  const weak = db.tables.kashrut_sources[0].id;
  assert.match((await k.verify(code, { source_id: weak })).error, /משני/);
  assert.equal(db.tables.kosher_votes.length, 0, 'nothing shown from a secondary source');
  await k.addSource(code, good);
  const strong = db.tables.kashrut_sources[1].id;
  assert.deepEqual(await k.verify(code, { source_id: strong }), { ok: true, status: 'verified', cert: good.cert });
  assert.deepEqual(db.tables.kosher_votes, [{ barcode: code, household_id: OWNER, level: 'mehadrin', cert: good.cert, by_owner: true }]);
  const d = await k.detail(code);
  assert.equal(d.review.status, 'verified');
  assert.deepEqual(d.decisions.map((x) => x.action).sort(), ['source', 'source', 'verify']);
  // A new source that disagrees: the confirmation is no longer shown.
  assert.equal((await k.addSource(code, { ...good, cert: 'הרב לנדא' })).status, 'conflict');
  assert.equal(db.tables.kosher_votes.length, 0);
  assert.match((await k.verify(code, { source_id: strong })).error, /סותרים/);
  assert.equal((await k.verify(code, { source_id: strong, note: 'התעודה של הבד"ץ עדכנית' })).status, 'verified');
  assert.equal(db.tables.kosher_votes.length, 1);
  // Not found: needs a note, and leaves nothing for families to see.
  assert.match((await k.missing(code, { note: '' })).error, /איפה חיפשתם/);
  assert.equal((await k.missing(code, { note: 'חיפשתי באתר היצרן ובמאגר' })).status, 'missing');
  assert.equal(db.tables.kosher_votes.length, 0);
  assert.equal(db.tables.kashrut_decisions.length, 6, 'every decision is kept');
});

test('a product that is not in the catalog, or a bad barcode, is refused', async () => {
  const { k } = setup();
  assert.equal(await k.detail('abc'), null);
  assert.equal(await k.detail('7290000009999'), null);
  assert.match((await k.addSource('7290000009999', good)).error, /לא נמצא/);
});

test('everything still waiting, for a file: food only, most important first, without what was handed out', async () => {
  const { k } = setup();
  const all = await k.remaining();
  assert.equal(all.done, true);
  assert.deepEqual(all.products.map((p) => p.barcode), ['7290000000035', '7290000000011'], 'toilet paper left out');
  assert.equal(all.products[0].name, 'קפה נמס 200 גרם');
  assert.deepEqual((await k.remaining({ skip: ['7290000000035'] })).products.map((p) => p.barcode), ['7290000000011']);
  // A confirmed product is not sent again.
  const { db } = setup();
  db.tables.kashrut_reviews[0].status = 'verified';
  const k2 = makeKashrut({ db, rules, prices, ownerVote: OWNER, now: () => NOW });
  assert.deepEqual((await k2.remaining()).products.map((p) => p.barcode), ['7290000000035']);
});

test('everything still waiting comes in steps by cursor, none twice and none skipped', async () => {
  const { readCursor } = require('../server/kashrut.js');
  const price_products = [], kashrut_reviews = [];
  for (let i = 0; i < 2500; i++) {
    const barcode = '729' + String(i).padStart(10, '0');
    price_products.push({ barcode, name: 'מוצר ' + i, names: 'מוצר ' + i, maker: '', qty: 100, unit: 'גרם' });
    kashrut_reviews.push({ barcode, status: 'pending', chains: i % 7, families: 0, priority: i % 7 });
  }
  const db = fakeDb({ price_products, kashrut_reviews });
  const k = makeKashrut({ db, rules, prices, ownerVote: OWNER, now: () => NOW });
  const seen = [];
  let after = null, steps = 0, x;
  do { x = await k.remaining({ after, max: 1000 }); seen.push(...x.products.map((p) => p.barcode)); after = x.after; steps++; } while (!x.done);
  assert.equal(steps, 3);
  assert.equal(seen.length, 2500);
  assert.equal(new Set(seen).size, 2500);
  assert.equal(seen[0], '7290000000006', 'highest priority first');
  // A cursor that is not ours starts from the top.
  assert.equal(readCursor('1|abc'), null);
  assert.equal(readCursor("1|7290000000001),barcode.gt.0"), null);
  assert.deepEqual(readCursor('6|7290000000013'), { priority: 6, barcode: '7290000000013' });
});

test('the file in parts: 10,000 a file or all in one, numbered on, with the columns to fill', async () => {
  const { toCsvParts, toCsvAll, csvRows, readFilled } = await import('../public/app/src/domain/kashrutFile.js');
  const products = Array.from({ length: 12 }, (_, i) => ({ barcode: '72900000001' + String(i).padStart(2, '0'), name: 'מוצר "' + i + '", לדוגמה', maker: 'יצרן', chains: 20 - i }));
  const parts = toCsvParts(products, 5, () => '500 גרם');
  assert.deepEqual(parts.map((p) => [p.name, p.rows]), [['kashrut-part-01.csv', 5], ['kashrut-part-02.csv', 5], ['kashrut-part-03.csv', 2]]);
  const rows = csvRows(parts[1].text);
  assert.deepEqual(rows[0], ['#', 'barcode', 'name', 'maker', 'size', 'chains', 'kashrut', 'source_url', 'confidence', 'notes']);
  assert.deepEqual(rows[1].slice(0, 6), ['6', '7290000000105', 'מוצר "5", לדוגמה', 'יצרן', '500 גרם', '15']);
  // Sent back empty, it reads as all unknown.
  assert.equal(readFilled(parts[2].text).unknown, 2);
  const all = toCsvAll(products, () => '500 גרם');
  assert.equal(all.name, 'kashrut-all.csv');
  assert.equal(all.rows, 12);
  assert.deepEqual(csvRows(all.text)[12].slice(0, 2), ['12', '7290000000111']);
  assert.equal(toCsvAll([]), null);
});

test('the file is built in the background: progress while it runs, then the files to download', async () => {
  const { makeFileJob, filesOf } = require('../server/kashrutFile.js');
  const { toCsvParts, toCsvAll, csvRows } = await import('../public/app/src/domain/kashrutFile.js');
  const list = Array.from({ length: 25 }, (_, i) => ({ barcode: '729' + String(i).padStart(10, '0'), name: 'מוצר ' + i, maker: '', chains: 3 }));
  let release;
  const gate = new Promise((ok) => { release = ok; });
  const steps = [];
  const kashrut = {
    async remaining({ after }) {
      steps.push(after);
      if (!after) return { products: list.slice(0, 10), after: '3|' + list[9].barcode, scanned: 12, done: false };
      await gate;
      return { products: list.slice(10), after: '3|' + list[24].barcode, scanned: 15, done: true };
    }
  };
  const job = makeFileJob({ now: () => NOW });
  assert.equal(job.status().status, 'idle');
  const toFiles = (p) => filesOf(p, { toCsvParts, toCsvAll, sizeText: () => '', size: 10 });
  assert.equal(job.start({ kashrut, total: 27, toFiles }).status, 'running');
  await new Promise((ok) => setImmediate(ok));
  assert.deepEqual([job.status().read, job.status().found, job.status().total], [12, 10, 27]);
  assert.equal(job.start({ kashrut, total: 27, toFiles }).status, 'running', 'a second press does not start a second build');
  assert.equal(job.file('kashrut-all.csv'), null, 'nothing to download yet');
  release();
  await new Promise((ok) => setTimeout(ok, 5));
  const st = job.status();
  assert.equal(st.status, 'ready');
  assert.deepEqual(steps, [null, '3|' + list[9].barcode]);
  assert.deepEqual(st.files.map((f) => [f.name, f.rows]), [['kashrut-all.csv', 25], ['kashrut-part-01.csv', 10], ['kashrut-part-02.csv', 10], ['kashrut-part-03.csv', 5]]);
  assert.equal(csvRows(job.file('kashrut-all.csv').text).length, 26);
  assert.deepEqual(csvRows(job.file('kashrut-part-03.csv').text)[1].slice(0, 2), ['21', list[20].barcode], 'a part keeps its place in the whole list');
  assert.equal(job.file('nope.csv'), null);
});

test('a build that fails says so and can be started again', async () => {
  const { makeFileJob } = require('../server/kashrutFile.js');
  const job = makeFileJob({ now: () => NOW });
  job.start({ kashrut: { remaining: async () => { throw new Error('timeout'); } }, toFiles: () => [] });
  await new Promise((ok) => setTimeout(ok, 5));
  assert.deepEqual([job.status().status, job.status().error], ['failed', 'timeout']);
  job.start({ kashrut: { remaining: async () => ({ products: [], after: null, scanned: 0, done: true }) }, toFiles: () => [] });
  await new Promise((ok) => setTimeout(ok, 5));
  assert.equal(job.status().status, 'ready');
});
