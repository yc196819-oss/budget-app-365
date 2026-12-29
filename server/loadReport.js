// What the owner's failures list hears about the price load. Each failed step
// used to be written down on the spot, though most were read fine an hour
// later: 42 of the 48 failures of the week of 2026-12-15. Now a failure is
// written once, after the day's last try, one line per chain; when much of
// the chains' shared site was down, one line for the site. Pure.

const { bare, noOwnDeals } = require('./loadRetry');

// The day's last try is the second midday job (11:30 UTC). A try from this
// hour on writes down what is still missing.
const LAST_TRY_HOUR = 11;
const isLastTry = (now = new Date()) => now.getUTCHours() >= LAST_TRY_HOUR;

// From this many chains on, it is the shared site and not the chains.
const SITE_DOWN = 4;
// A refused login and a file not published are the chain's own: the site
// answered. They keep their own line, so a login to fix is not hidden.
const OWN = /login refused|^no file for branch/i;

// A failure that goes on for days (Yellow's login refused, every day from
// 2026-12-21) is one thing to fix, not a new one each day: it is said on its
// first day and then once a week. withDays counts the days, from the record
// of the day before.
const sameAs = (c) => (c.error ? 'error' : 'deals');
function withDays(chains, before) {
  const was = new Map((before || []).filter((c) => c && (c.error || c.dealsError)).map((c) => [c.key + '|' + sameAs(c), c.failDays || 1]));
  return (chains || []).map((c) => (c && !c.failDays && (c.error || c.dealsError) ? { ...c, failDays: (was.get(c.key + '|' + sameAs(c)) || 0) + 1 } : c));
}
const quiet = (c) => (c.failDays || 1) % 7 !== 1;

// What is still missing in the record: [{ chain, what, error }]. Not counted:
// an online shop that has no file (or deals file) of its own, what was
// already written down, and what goes on from the days before (withDays).
function missing(chains) {
  const out = [];
  for (const c of chains || []) {
    if (!c || c.reported || quiet(c)) continue;
    const chain = c.branch ? c.chain : String(c.key).replace(/-online$/, '');
    if (c.error) {
      if (c.online && !c.chainFailed && /^(no file|small)/.test(c.error)) continue;
      out.push({ chain, what: c.branch ? 'branch ' + c.store_id : c.online ? 'online shop' : 'prices', error: bare(c.error) });
    } else if (c.dealsError && !noOwnDeals(c)) out.push({ chain, what: c.online ? 'online shop deals' : 'deals', error: bare(c.dealsError) });
  }
  return out;
}

// The lines to write down.
//   shared: the keys of the chains on the shared site.
function reportLines(chains, shared = []) {
  const byChain = new Map();
  for (const m of missing(chains)) byChain.set(m.chain, [...(byChain.get(m.chain) || []), m]);
  const site = [...byChain.keys()].filter((k) => shared.includes(k) && !byChain.get(k).some((m) => OWN.test(m.error)));
  const lines = [];
  if (site.length >= SITE_DOWN) {
    const reasons = [...new Set(site.flatMap((k) => byChain.get(k).map((m) => m.error)))];
    lines.push('prices: the shared site failed all day for ' + site.length + ' chains (' + reasons.slice(0, 2).join('; ') + '): ' + site.join(', '));
    site.forEach((k) => byChain.delete(k));
  }
  for (const [k, list] of byChain) lines.push('prices: ' + k + ' not read all day: ' + list.map((m) => m.what + ' (' + m.error + ')').join(', '));
  return lines;
}
// The record, with what was written down marked (so it is written once).
const markReported = (chains) => (chains || []).map((c) => (c && !c.reported && (c.error || c.dealsError) ? { ...c, reported: true } : c));

// Branch lists: a chain's list changes rarely and the last one is kept, so
// one that was not read tonight is no failure; one a week old is, said once
// a week (`weekly`) and not every day (some chains stop publishing it).
//   rows: [{ chain, seen_at }]; keys: the chains that should have a list.
const DAY = 86400000;
function staleLists(rows, keys, { days = 7, weekly = false, now = Date.now() } = {}) {
  const last = new Map();
  for (const r of rows || []) last.set(r.chain, Math.max(last.get(r.chain) || 0, Date.parse(r.seen_at) || 0));
  return (keys || []).filter((k) => {
    const age = Math.floor((now - (last.get(k) || 0)) / DAY);
    return now - (last.get(k) || 0) > days * DAY && (!weekly || !last.has(k) || age % 7 === 0);
  });
}

module.exports = { withDays, isLastTry, missing, reportLines, markReported, staleLists, SITE_DOWN };
