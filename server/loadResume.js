// The nightly price load, picked up where it stopped.
//
// A load takes a few hours (25+ chains, then branch points). When the server
// restarts in the middle (a deploy, or the host moving it), the load used to
// die with it: on 2026-11-28 a deploy at 01:32 left 30k of ~200k prices and
// no branch points. Now the load keeps its record (price_load_runs) up to date
// as it goes: which chains are done, and a "still running" note with the time
// it was last alive. When the server starts again and finds a record that is
// not finished and has not been alive for a few minutes, it goes on from the
// next chain.
//
// While running, the record's `error` holds the note, so a record that never
// finished says so by itself:
//   "לא הסתיימה · 2026-11-28T01:40:00.000Z"
//   "לא הסתיימה (המשך 1) · 2026-11-28T02:10:00.000Z"
// When the load ends, `error` is its real error (or null), as before.

const MARK = 'לא הסתיימה';
const HEARTBEAT_MS = 60 * 1000;
// Not alive for this long: the server that ran it is gone. (During a deploy
// the old server keeps running for a minute or two next to the new one.)
const STALE_MS = 4 * 60 * 1000;
// A load that started this long ago is not picked up any more (the morning
// retry and the next night take over).
const MAX_AGE_MS = 10 * 3600 * 1000;
// A chain whose file brings the server down would bring it down again: after
// this many restarts the load is closed instead of picked up.
const MAX_RESUMES = 3;
const GAVE_UP = 'נעצרה באמצע: השרת הופעל מחדש';

// The note also names the chain being read right now, if any:
//   "לא הסתיימה · 2026-12-16T01:45:00.000Z · stop-market"
function runningMark(resumes, now = Date.now(), current = null) {
  const n = Number(resumes) || 0;
  const cur = current && /^[\w-]{1,40}$/.test(current) ? ' · ' + current : '';
  return MARK + (n ? ' (המשך ' + n + ')' : '') + ' · ' + new Date(now).toISOString() + cur;
}

// The note back: { resumes, at, current } (at in ms), or null when it is not one.
function readMark(error) {
  const m = /^לא הסתיימה(?: \(המשך (\d+)\))? · (\S+?)(?: · ([\w-]{1,40}))?$/.exec(String(error || ''));
  if (!m) return null;
  const at = Date.parse(m[2]);
  if (!Number.isFinite(at)) return null;
  return { resumes: Number(m[1] || 0), at, current: m[3] || null };
}

// The chain the server was reading when it stopped is not read again first
// thing: a file that brings the server down (Stop Market's 1 GB deals file,
// December 2026) did so four times in a row, and the 20 chains after it were
// never read. It is put down as failed, so the retry at the end tries it once
// more; if the server stops in that retry too, it is not tried again.
//   done: the record's chains; current: the chain in the note; name: its name.
const CRASHED = 'השרת נפל בזמן הקריאה';
function skipCrashed(done, current, name = current) {
  const list = (done || []).filter(Boolean);
  if (!current) return list;
  const at = list.findIndex((c) => c.key === current);
  if (at < 0) return [...list, { key: current, name, count: 0, error: CRASHED, ...(/-online$/.test(current) ? { online: true } : {}) }];
  if (!list[at].error) return list;
  return list.map((c, i) => (i === at ? { ...c, error: CRASHED, retried: true, retriedLate: true } : c));
}

// What to do with the latest record when the server starts:
//   { act: 'none' }    finished, or not a load that keeps a note
//   { act: 'wait' }    still alive (another server is running it right now)
//   { act: 'close', error }   too old or restarted too many times: close it
//   { act: 'resume', resumes } go on from where it stopped
function resumePlan(run, now = Date.now()) {
  if (!run || run.ended_at) return { act: 'none' };
  const mark = readMark(run.error);
  if (!mark) return { act: 'none' };
  const started = Date.parse(run.started_at);
  if (!Number.isFinite(started) || now - started > MAX_AGE_MS) return { act: 'close', error: GAVE_UP + ' (מאוחר מדי להמשיך)' };
  if (mark.resumes >= MAX_RESUMES) return { act: 'close', error: GAVE_UP + ' ' + (mark.resumes + 1) + ' פעמים' };
  if (now - mark.at < STALE_MS) return { act: 'wait' };
  return { act: 'resume', resumes: mark.resumes + 1 };
}

// The chains of the main pass still to read, in order, after what is done.
// A chain that is done but whose online shop is not (the server stopped
// between the two) gets only its online shop.
//   keys: every chain's key in order; done: the record's chains;
//   onlineMap: { chainKey: [storeIds] } for chains with an online shop;
//   onlineKey: chain key -> its online key.
function pendingSteps(keys, done, onlineMap = {}, onlineKey = (k) => k + '-online') {
  const have = new Set((done || []).filter(Boolean).map((c) => c.key));
  const out = [];
  for (const key of keys) {
    const chain = !have.has(key);
    const online = Boolean(onlineMap[key]) && !have.has(onlineKey(key));
    if (chain || online) out.push({ key, chain, online });
  }
  return out;
}

// Prices saved so far (what `added` counts): chains that loaded without error.
function addedOf(done) {
  return (done || []).filter((c) => c && !c.error && !c.online).reduce((s, c) => s + (Number(c.count) || 0), 0);
}

module.exports = { CRASHED, skipCrashed, MARK, HEARTBEAT_MS, STALE_MS, MAX_AGE_MS, MAX_RESUMES, GAVE_UP, runningMark, readMark, resumePlan, pendingSteps, addedOf };
