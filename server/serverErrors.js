// Errors the server logs (console.error) are kept in app_errors too, with
// source 'server', so the owner's daily summary can tell about them instead
// of them living only in the hosting log nobody reads. No addresses, no
// tokens, at most 60 a minute and 300 an hour (a storm does not flood the table).

const MAX_PER_FLUSH = 60;
const MAX_PER_HOUR = 300;

// Hides what could identify someone or open something.
function scrub(s) {
  return String(s)
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '<email>')
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '<id>')
    .replace(/\b(eyJ[\w-]+\.[\w-]+\.[\w-]+|[A-Za-z0-9_-]{32,})\b/g, '<token>')
    .replace(/\s+/g, ' ').trim().slice(0, 300);
}

function errorLog({ max = MAX_PER_FLUSH, perHour = MAX_PER_HOUR, now = Date.now } = {}) {
  let rows = [], dropped = 0, hour = -1, inHour = 0;
  return {
    push(args) {
      const message = scrub((args || []).map((a) => (a instanceof Error ? a.message : typeof a === 'object' ? safeJson(a) : String(a))).join(' '));
      if (!message) return;
      const h = Math.floor(now() / 3600000);
      if (h !== hour) { hour = h; inHour = 0; }
      if (rows.length >= max || inHour >= perHour) { dropped++; return; }
      inHour++;
      rows.push({ source: 'server', message, at: new Date().toISOString() });
    },
    drain() {
      const out = rows;
      if (dropped) out.push({ source: 'server', message: dropped + ' more errors were not kept (too many at once)', at: new Date().toISOString() });
      rows = []; dropped = 0;
      return out;
    }
  };
}
function safeJson(o) { try { return JSON.stringify(o); } catch (_e) { return String(o); } }

// For the daily summary: how many, and the most common ones (by their start).
function serverErrorSummary(rows, { top = 3 } = {}) {
  const groups = new Map();
  for (const r of rows || []) {
    const key = String(r.message || '').slice(0, 80);
    groups.set(key, (groups.get(key) || 0) + 1);
  }
  return { n: (rows || []).length, top: [...groups.entries()].sort((a, b) => b[1] - a[1]).slice(0, top).map(([msg, n]) => ({ msg, n })) };
}

module.exports = { scrub, errorLog, serverErrorSummary, MAX_PER_FLUSH, MAX_PER_HOUR };
