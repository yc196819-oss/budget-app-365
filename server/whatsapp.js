// Talking to the app from WhatsApp (the official WhatsApp Cloud API of Meta).
// A person links their phone once with a short code from the app; after that
// what they write to the app's WhatsApp number adds an expense, adds to the
// shopping list or answers "how much is left". What to answer is decided in
// server/whatsappBot.mjs; this file is the plumbing. Pure helpers, except
// send(), which calls Meta.
//
// Environment (Render): WHATSAPP_TOKEN, WHATSAPP_PHONE_NUMBER_ID,
// WHATSAPP_APP_SECRET (checks that a webhook call really comes from Meta),
// WHATSAPP_VERIFY_TOKEN (the word Meta sends back once, when the webhook is
// set up), WHATSAPP_PHONE_KEY (phone numbers are kept only as a keyed hash),
// WHATSAPP_DISPLAY_PHONE (the number people write to, digits only, for the
// wa.me link), WHATSAPP_OPEN=1 to offer it to everyone, not only the owner.

const crypto = require('crypto');

const GRAPH_VERSION = process.env.WHATSAPP_GRAPH_VERSION || 'v23.0';
const CODE_MINUTES = 15;
const MAX_TEXT = 600;
const CODE_WORD = 'חיבור';

function config(env = process.env) {
  const c = {
    token: String(env.WHATSAPP_TOKEN || '').trim(),
    phoneId: String(env.WHATSAPP_PHONE_NUMBER_ID || '').trim(),
    appSecret: String(env.WHATSAPP_APP_SECRET || '').trim(),
    verifyToken: String(env.WHATSAPP_VERIFY_TOKEN || '').trim(),
    phoneKey: String(env.WHATSAPP_PHONE_KEY || '').trim(),
    displayPhone: String(env.WHATSAPP_DISPLAY_PHONE || '').replace(/\D/g, ''),
    open: env.WHATSAPP_OPEN === '1'
  };
  c.ready = !!(c.token && c.phoneId && c.appSecret && c.verifyToken && c.phoneKey && c.displayPhone);
  return c;
}

// Meta signs every webhook call with the app secret: "sha256=<hex>" over the
// exact bytes it sent. Anything else is not from Meta.
function signatureOk(rawBody, header, appSecret) {
  if (!rawBody || !appSecret) return false;
  const m = /^sha256=([a-f0-9]{64})$/i.exec(String(header || '').trim());
  if (!m) return false;
  const want = crypto.createHmac('sha256', appSecret).update(rawBody).digest();
  const got = Buffer.from(m[1], 'hex');
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}

// The one-time check when the webhook is set up in Meta's dashboard.
function verifyChallenge(query, verifyToken) {
  const q = query || {};
  if (!verifyToken || q['hub.mode'] !== 'subscribe') return null;
  const a = Buffer.from(String(q['hub.verify_token'] || ''));
  const b = Buffer.from(verifyToken);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  const challenge = String(q['hub.challenge'] || '');
  return /^[A-Za-z0-9_-]{1,100}$/.test(challenge) ? challenge : null;
}

// Invisible direction marks and odd spaces that phones put around text.
function clean(s) {
  return String(s == null ? '' : s)
    .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '')
    .replace(/[\u00a0\u2007\u202f]/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .trim()
    .slice(0, MAX_TEXT);
}

// The messages in one webhook call: [{ id, from, kind, text, at }]. "from" is
// the sender's number, digits only. Delivery receipts ("statuses") are not
// messages and are left out. kind: text, or what else was sent (image,
// audio…), which the bot does not read yet.
function readIncoming(body) {
  const out = [];
  for (const entry of (body && Array.isArray(body.entry) ? body.entry : [])) {
    for (const ch of (Array.isArray(entry && entry.changes) ? entry.changes : [])) {
      const v = ch && ch.value;
      if (!v || !Array.isArray(v.messages)) continue;
      for (const m of v.messages) {
        const from = String((m && m.from) || '').replace(/\D/g, '');
        const id = String((m && m.id) || '');
        if (!from || !id) continue;
        const kind = m.type === 'text' ? 'text' : String(m.type || 'unknown');
        const text = kind === 'text' ? clean(m.text && m.text.body) : '';
        out.push({ id, from, kind, text, at: Number(m.timestamp) > 0 ? new Date(Number(m.timestamp) * 1000).toISOString() : null });
      }
    }
  }
  return out;
}

// Phone numbers are kept only as a keyed hash (and the last 4 digits, to show
// "the number ending in 1234" in the app).
function phoneHash(phone, key) {
  return crypto.createHmac('sha256', String(key || '')).update(String(phone || '').replace(/\D/g, '')).digest('hex');
}
const last4 = (phone) => String(phone || '').replace(/\D/g, '').slice(-4);

// A link code: 6 digits, shown in the app, sent once from WhatsApp.
function newCode() {
  return String(crypto.randomInt(0, 1000000)).padStart(6, '0');
}
function codeHash(code) {
  return crypto.createHash('sha256').update('wa-code:' + String(code || '')).digest('hex');
}
// "חיבור 482913", "482913", "קוד 482 913" → "482913".
function codeFrom(text) {
  const s = clean(text).replace(/(?<=\d)[\s-](?=\d)/g, '');
  const m = /^(?:(?:חיבור|קוד|לחבר)\s*:?\s*)?(\d{6})$/.exec(s);
  return m ? m[1] : null;
}
// The text the app puts in the wa.me link, so the person only presses send.
const codeMessage = (code) => CODE_WORD + ' ' + code;
const codeExpiry = (now = Date.now()) => new Date(now + CODE_MINUTES * 60000).toISOString();

// The link that opens WhatsApp on the app's number with the code typed in.
function waLink(displayPhone, text) {
  return 'https://wa.me/' + String(displayPhone || '').replace(/\D/g, '') + (text ? '?text=' + encodeURIComponent(text) : '');
}

// The body of a plain text reply.
function textBody(to, text) {
  return { messaging_product: 'whatsapp', recipient_type: 'individual', to: String(to).replace(/\D/g, ''), type: 'text', text: { preview_url: false, body: String(text).slice(0, 4000) } };
}

async function send(cfg, to, text, fetchImpl = fetch) {
  const res = await fetchImpl(`https://graph.facebook.com/${GRAPH_VERSION}/${encodeURIComponent(cfg.phoneId)}/messages`, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + cfg.token, 'Content-Type': 'application/json' },
    body: JSON.stringify(textBody(to, text))
  });
  if (!res.ok) {
    const details = await res.text().catch(() => '');
    throw new Error(`WhatsApp send failed (${res.status}): ${details.slice(0, 200)}`);
  }
  return true;
}

// Meta sends a message again when it did not get a quick 200; the same
// message is answered once. Also: at most `max` messages a minute per phone.
function guard({ remember = 500, max = 20 } = {}) {
  const seen = new Set();
  const hits = new Map();
  return {
    firstTime(id) {
      if (seen.has(id)) return false;
      seen.add(id);
      if (seen.size > remember) seen.delete(seen.values().next().value);
      return true;
    },
    allowed(phone, now = Date.now()) {
      const list = (hits.get(phone) || []).filter((t) => now - t < 60000);
      list.push(now);
      hits.set(phone, list);
      if (hits.size > 5000) hits.delete(hits.keys().next().value);
      return list.length <= max;
    }
  };
}

module.exports = { config, signatureOk, verifyChallenge, readIncoming, phoneHash, last4, newCode, codeHash, codeFrom, codeMessage, codeExpiry, waLink, textBody, send, guard, CODE_MINUTES };
