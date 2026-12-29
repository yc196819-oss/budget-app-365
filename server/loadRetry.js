// Second chances for the nightly price load. The chains' shared site drops
// connections at night; a chain that failed whole was read again later, but a
// chain that lost only its deals file, and a chain's online shop, were not
// (6-7 chains a night kept prices without deals, 2026-12-17/18). Pure, except
// sturdyFetch and rememberingLookup.

// What went wrong, with the reason underneath: Node says only "fetch failed"
// and keeps the reason ("ECONNRESET", "UND_ERR_CONNECT_TIMEOUT") in `cause`.
function why(e) {
  const msg = String((e && e.message) || e || 'failed');
  const code = e && e.cause && (e.cause.code || e.cause.message);
  return code && !msg.includes(String(code)) ? msg + ' (' + String(code).slice(0, 60) + ')' : msg;
}

// A connection dropped at once is asked again after a moment, up to `tries`
// times. A site that took long to fail (down, not busy) is not waited for
// again here: the load has its own later tries. An answer, also a refusal, is
// returned as it is.
function sturdyFetch(fetchFn, { tries = 3, waitMs = 2000, slowMs = 15000, now = Date.now, sleep = (ms) => new Promise((ok) => setTimeout(ok, ms)) } = {}) {
  return async (url, opts) => {
    for (let i = 1; ; i++) {
      const at = now();
      try { return await fetchFn(url, opts); } catch (e) {
        if (i >= tries || now() - at > slowMs || (opts && opts.signal && opts.signal.aborted)) throw e;
        await sleep(waitMs * i);
      }
    }
  };
}

// The server's own name lookup fails off and on at night ("EAI_AGAIN",
// 2026-12-22: Rami Levy's four tries over two hours), and all the shared
// site's chains sit behind one name. The last address that worked is used
// when a lookup fails, for up to a day. (The site's certificate is still
// checked against its name.)
//   lookup: dns.lookup, or like it; the result is a `lookup` for connecting.
function rememberingLookup(lookup, { keepMs = 86400000, now = Date.now } = {}) {
  const last = new Map();
  return (host, options, cb) => {
    if (typeof options === 'function') { cb = options; options = {}; }
    const key = host + '|' + JSON.stringify([!!(options && options.all), (options && options.family) || 0]);
    lookup(host, options, (err, ...found) => {
      if (!err) { last.set(key, { at: now(), found }); return cb(null, ...found); }
      const old = last.get(key);
      if (old && now() - old.at < keepMs && /EAI_AGAIN|ETIMEOUT|ESERVFAIL/.test(String(err.code))) return cb(null, ...old.found);
      return cb(err);
    });
  };
}

// Never worth another try: a site that refuses us, a file too big to read,
// and a failure of ours to save.
const FINAL = /HTTP 40[13]|too big|^save:/i;

// An online shop that publishes prices and no deals file of its own (King
// Store's, every night): nothing failed, so nothing to try again or report.
const noOwnDeals = (c) => !!(c && c.online && /^no file/.test(c.dealsError || ''));

// Chains (and online shops) whose prices were read and whose deals were not.
function dealsRetry(done) {
  return (done || []).filter((c) => c && !c.branch && !c.error && c.dealsError && c.storeId && !FINAL.test(c.dealsError) && !noOwnDeals(c));
}

// Online shops that were not read. One that has no file of its own (a
// delivery point: "no file for branch" while its chain was read fine) is left.
// (chainFailed: noteChainFailed.)
function onlineRetry(done) {
  return (done || []).filter((c) => c && c.online && c.error && !FINAL.test(c.error) && (!/^(no file|small)/.test(c.error) || c.chainFailed));
}

// An online shop's record, remembering that its chain failed in the same
// night (by the time it is tried again, the chain may be fine).
const noteChainFailed = (entry, chainEntry) => (entry && entry.error && chainEntry && chainEntry.error ? { ...entry, chainFailed: true } : entry);

// The retry note at the end of an error, taken off (the reason stays).
const bare = (error) => String(error || '').replace(/ \(גם [^)]*\)/g, '');

// Reads again what the chains lost beside their prices: online shops, then
// deals. The record comes back updated; an entry that failed again keeps its
// (new) reason, and one with nothing to read from stays as it was.
//   loadOnline(entry): the shop's new record, or null when it has no branch;
//   loadDeals(entry): { deals, dealsError?, storeId }, or null when the chain
//   has no saved prices to compare with;
//   reading(key): called before each read; onEach(record): after each one.
async function retryParts(done, { loadOnline, loadDeals, reading = async () => {}, onEach = async () => {} }) {
  let list = (done || []).slice();
  const put = async (entry) => { list = list.map((c) => (c && c.key === entry.key ? entry : c)); await onEach(list); };
  for (const c of onlineRetry(list)) {
    await reading(c.key);
    const entry = await loadOnline(c);
    if (entry) await put({ ...entry, retried: true, ...(entry.error && c.chainFailed ? { chainFailed: true } : {}) });
  }
  for (const c of dealsRetry(list)) {
    await reading(c.key);
    const got = await loadDeals(c);
    const { dealsError, ...rest } = c;
    if (got) await put({ ...rest, ...got });
  }
  return list;
}

module.exports = { rememberingLookup, retryParts, why, sturdyFetch, dealsRetry, onlineRetry, noteChainFailed, noOwnDeals, bare };
