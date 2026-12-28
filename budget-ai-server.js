require('dotenv').config();
const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const nodemailer = require('nodemailer');
const { google } = require('googleapis');
const { createClient } = require('@supabase/supabase-js');
const webpush = require('web-push');
const { claudeRequest, isRetryable, webFetchTool } = require('./server/claude');
const advisorImage = require('./server/advisorImage');
const { loadActive } = require('./server/active');
const { measure } = require('./server/latency');
const { parseImport, shapeOf } = require('./server/importParse');
// The advisor reads the data; it does not change it. Users were told "תיקנתי"
// and then that it must be done by hand.
const AI_HEADS_UP = 300;
const NO_FAKE_FIX ='אתה לא יכול לשנות נתונים באפליקציה: לא תנועות, לא קטגוריות, לא סכומים ולא תאריכים. לעולם אל תכתוב שתיקנת, שינית, עדכנת, העברת או מחקת משהו. כשמבקשים ממך תיקון, כתוב בקצרה את הצעדים המדויקים לפי המדריך (למשל כסף ← תנועות ← לוחצים על התנועה ← ...), ואם יש בנתונים את התנועה, ציין את התאריך, השם והסכום שלה כדי שיהיה קל למצוא. מה שאתה כן יכול: לזכור העדפה או החלטה לשיחות הבאות, ולהציע שינוי לאישור כשכותבים לך את שם בית העסק או את התאריך והסכום (אז מופיע כרטיס עם "כן, לשנות"). אם מבקשים תיקון ולא כתוב איזו תנועה, בקש את שם בית העסק או את התאריך והסכום.';
const STRICT_LIST ='\n\nחשוב: ענה רק במערך JSON תקין, בלי שום מילה לפניו או אחריו. מספרים בלי פסיקים של אלפים. אם בקטע הזה אין עסקאות (למשל דף סיכום או פרטי לקוח), החזר [] בלבד.';
const learn = require('./server/learn');
const chatReport = require('./server/chatReport');
const advisorRules = require('./server/advisorRules');
const decisionsPush = require('./server/decisions');
const fx = require('./server/fx');
const market = require('./server/market');
const account = require('./server/account');
const cleanup = require('./server/cleanup');
const weekly = require('./server/weekly');
const familyWeekly = require('./server/familyWeekly');
const receipts = require('./server/receipts');
const demo = require('./server/demo');
// The chains' price sites: some answer slowly at first (a busy server, or an
// address the network cannot reach before it tries the next). Their own
// connection: up to 30 seconds to connect instead of 10, an IPv4 address
// first, and the next address tried quickly.
const undici = require('undici');
const loadRetry = require('./server/loadRetry');
const priceAgent = new undici.Agent({ connect: { timeout: 30000, autoSelectFamily: true, autoSelectFamilyAttemptTimeout: 500, lookup: loadRetry.rememberingLookup(require('dns').lookup) }, headersTimeout: 120000, bodyTimeout: 300000 });
// A connection these sites drop at once is asked again (server/loadRetry.js).
const priceFetch = loadRetry.sturdyFetch((url, opts = {}) => undici.fetch(url, { ...opts, dispatcher: priceAgent }));
require('dns').setDefaultResultOrder('ipv4first');
const twa = require('./server/twa');
const tripsAi = require('./server/trips');
const legal = require('./server/legal');
const news = require('./server/news');
const limits = require('./server/limits');
const ops = require('./server/ops');
const insights = require('./server/insights');
const capture = require('./server/capture');
const { AsyncLocalStorage } = require('node:async_hooks');

const app = express();
app.disable('x-powered-by');
// Money moved between the household's own accounts (marked so by them) is
// neither an expense nor income: the summaries and the advisor skip it.
const COUNTED = ['expense', 'income'];
app.set('trust proxy', 1);
// The app's files go out compressed (about a third of the size). The API is
// left as is: the advisor's answer streams word by word.
app.use(require('compression')({ filter: (req, res) => !req.path.startsWith('/api/') && require('compression').filter(req, res) }));
const PUBLIC_DIR = path.join(__dirname, 'public');

const ANTHROPIC_KEY = process.env.ANTHROPIC_API_KEY || '';
const ANTHROPIC_MODEL = process.env.ANTHROPIC_MODEL || 'claude-sonnet-5';
// Reading statements and sorting merchants: structured work, many tokens,
// done well by the small model at a fraction of the price.
const ANTHROPIC_FILES_MODEL = process.env.ANTHROPIC_FILES_MODEL || 'claude-haiku-5-5';
const GEMINI_KEY = process.env.GEMINI_API_KEY || '';
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-flash-latest';
const GROK_KEY = process.env.GROK_API_KEY || process.env.XAI_API_KEY || '';
const GROK_MODEL = process.env.GROK_MODEL || 'grok-2-latest';
const GROK_BASE_URL = process.env.GROK_BASE_URL || 'https://api.x.ai/v1';
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || '';
const GOOGLE_CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET || '';
const GOOGLE_OAUTH_REDIRECT_URI = process.env.GOOGLE_OAUTH_REDIRECT_URI || '';
const PORT = process.env.PORT || 8787;
const APP_URL = process.env.APP_URL || 'http://127.0.0.1:5500/budget-final%20(2).html';

const SUPABASE_URL = String(process.env.SUPABASE_URL || '')
  .trim()
  .replace(/\/rest\/v1\/?$/i, '')
  .replace(/\/$/, '');
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const supabaseAdmin = SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY
  ? createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })
  : null;
// Server errors also go to app_errors (source 'server', scrubbed, at most 60
// a minute), so the owner's daily summary can tell about them.
const serverErrors = require('./server/serverErrors');
const serverErrorLog = serverErrors.errorLog();
if (supabaseAdmin && process.env.NODE_ENV === 'production') {
  const logError = console.error.bind(console);
  console.error = (...args) => { logError(...args); try { serverErrorLog.push(args); } catch (_e) { /* never break logging */ } };
  setInterval(() => {
    const rows = serverErrorLog.drain();
    if (rows.length) supabaseAdmin.from('app_errors').insert(rows).then(({ error }) => { if (error) logError('server errors not saved:', error.message); }, () => {});
  }, 60000).unref();
}

// Frontend and API are served from the same Render service (see the
// express.static registration near the bottom), so real browser traffic is
// same-origin and doesn't need CORS at all. This allowlist only matters for
// the handful of cases where it isn't (local dev on a different port/host).
// Requests with no Origin header (curl, server-to-server) are left to the
// route-level auth checks below, not CORS.
function originHost(u) {
  try { return new URL(u).host; } catch (_err) { return null; }
}
const ALLOWED_CORS_HOSTS = new Set([
  '127.0.0.1:8787', 'localhost:8787',
  '127.0.0.1:5500', 'localhost:5500',
  originHost(process.env.RENDER_EXTERNAL_URL || ''),
  originHost(APP_URL)
].filter(Boolean));
app.use(cors((req, callback) => {
  const origin = req.header('Origin');
  let allow = true;
  if (origin) {
    const host = originHost(origin);
    allow = host === req.headers.host || ALLOWED_CORS_HOSTS.has(host);
  }
  callback(null, { origin: allow });
}));
// (The WhatsApp webhook is signed over its exact bytes: they are kept for it.)
app.use(express.json({ limit: '2mb', verify: (req, _res, buf) => { if (req.originalUrl && req.originalUrl.startsWith('/api/whatsapp/webhook')) req.rawBody = buf; } }));

// AI requests: long text is cut before any prompt is built, and past a daily
// cap for the whole service the AI is not called until tomorrow (server/limits.js).
const aiDay = limits.dailyCap();
// Every AI call is counted per person (tokens and model, never what was
// said): the request it came from is kept for the calls it makes.
const aiCtx = new AsyncLocalStorage();
app.use('/api', (req, _res, next) => aiCtx.run({ req }, next));
function recordAi(provider, model, inputTokens, outputTokens) {
  if (!supabaseAdmin) return;
  const store = aiCtx.getStore();
  const req = store && store.req;
  const row = ops.aiCallRow({ userId: req && req.authUserId, route: req ? req.method + ' ' + String(req.originalUrl || req.url).split('?')[0] : 'system', provider, model, inputTokens, outputTokens });
  supabaseAdmin.from('ai_calls').insert(row).then(() => {}, () => {});
}
app.use('/api/ai', (req, res, next) => {
  if (req.method !== 'POST') return next();
  req.body = limits.clipBody(req.body, { statement: req.path === '/import' });
  if (!aiDay.take(israelToday())) {
    console.error('AI daily cap reached:', aiDay.used);
    return res.status(429).json({ error: 'היועץ עמוס היום. נסו שוב מחר בבוקר.' });
  }
  return next();
});

// ═══ security headers ═══
// Applied to every response. The app under /app and its pages get the
// strict Content-Security-Policy.
const NEW_APP_DIR = path.join(PUBLIC_DIR, 'app');
function inlineScriptHash(file, type) {
  try {
    const html = fs.readFileSync(file, 'utf8');
    const m = html.match(new RegExp('<script type="' + type + '">([\\s\\S]*?)</script>'));
    return m ? "'sha256-" + crypto.createHash('sha256').update(m[1]).digest('base64') + "'" : '';
  } catch (_err) {
    return '';
  }
}
// The opening picture's few lines of script go inside the page itself (no
// request to wait for behind the app's modules); the policy allows exactly them.
const BOOT_JS = fs.readFileSync(path.join(NEW_APP_DIR, 'boot.js'), 'utf8');
const BOOT_JS_HASH = "'sha256-" + crypto.createHash('sha256').update(BOOT_JS).digest('base64') + "'";
const NEW_APP_CSP = [
  "default-src 'self'",
  ("script-src 'self' " + inlineScriptHash(path.join(NEW_APP_DIR, 'index.html'), 'importmap') + ' ' + BOOT_JS_HASH).replace(/\s+/g, ' ').trim(),
  "style-src 'self'",
  "font-src 'self'",
  "img-src 'self' data: blob: https://images.openfoodfacts.org",
  "connect-src 'self' https://*.supabase.co wss://*.supabase.co",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'"
].join('; ');
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'DENY');
  // Location: only the app itself, and only when the family asks ("use my
  // location" in the shopping area picker; rounded to ~500 m on the phone).
  res.setHeader('Permissions-Policy', 'geolocation=(self), payment=(), usb=()');
  if (process.env.NODE_ENV === 'production') {
    res.setHeader('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
  }
  if (req.path === '/app' || req.path.startsWith('/app/')) {
    res.setHeader('Content-Security-Policy', NEW_APP_CSP);
  }
  next();
});

// ═══ auth: every route that touches a user's or household's data must
// verify the caller's Supabase session token server-side instead of
// trusting a userId/householdId sent in the request body — otherwise
// anyone who finds this server's URL can act as any user. ═══
const sessions = ops.sessionCache();
async function requireAuth(req, res, next) {
  if (!supabaseAdmin) {
    return res.status(503).json({ error: 'Supabase server credentials are not configured' });
  }
  const authHeader = String(req.headers.authorization || '');
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) {
    return res.status(401).json({ error: 'Missing Authorization bearer token' });
  }
  // A session verified in the last few minutes is not asked about again
  // (the auth server is far away; see ops.sessionCache).
  req.authToken = token;
  const known = sessions.get(token);
  if (known) { req.authUserId = known; return mfaGate(req, res, next); }
  try {
    const { data, error } = await supabaseAdmin.auth.getUser(token);
    if (error || !data?.user?.id) {
      return res.status(401).json({ error: 'Invalid or expired session' });
    }
    req.authUserId = data.user.id;
    req.authEmail = data.user.email || '';
    sessions.set(token, data.user.id, ops.tokenExp(token));
    return mfaGate(req, res, next);
  } catch (_err) {
    return res.status(401).json({ error: 'Authentication failed' });
  }
}

// Two-step login: whoever turned it on is let through only once this
// session passed it (the data rules in the database say the same). The
// two-step routes themselves are how a session passes, so they are open.
const mfaCache = new Map(); // token -> { state, until }
async function mfaStateOf(req) {
  const hit = mfaCache.get(req.authToken);
  if (hit && hit.until > Date.now()) return hit.state;
  const c = ops.tokenClaims(req.authToken);
  const { data, error } = await supabaseAdmin.rpc('mfa_state_for', { p_user: req.authUserId, p_aal: c.aal, p_session: c.sessionId });
  if (error) throw error;
  if (mfaCache.size > 5000) mfaCache.clear();
  mfaCache.set(req.authToken, { state: data, until: Date.now() + 30 * 1000 });
  return data;
}
async function mfaGate(req, res, next) {
  if (req.path.startsWith('/api/2fa/')) return next();
  try {
    const st = await mfaStateOf(req);
    if (st && st.required && !st.ok) return res.status(403).json({ error: 'צריך לאשר את הכניסה בקוד', mfa: true });
  } catch (err) {
    // The database rules still hold; a failed check must not lock everyone out.
    console.error('mfa check failed:', err.message);
  }
  return next();
}

async function isHouseholdMember(userId, householdId) {
  if (!supabaseAdmin || !userId || !householdId) return false;
  const { data, error } = await supabaseAdmin
    .from('memberships')
    .select('user_id')
    .eq('user_id', userId)
    .eq('household_id', householdId)
    .limit(1)
    .maybeSingle();
  if (error) return false;
  return !!data?.user_id;
}

const aiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => req.authUserId || req.ip,
  message: { error: 'יותר מדי בקשות AI, נסה שוב בעוד דקה' }
});
// Pictures to the advisor: up to 20 an hour per person (only requests that carry one count).
const advisorImageLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => req.authUserId || req.ip,
  skip: (req) => !(req.body && req.body.image),
  message: { error: 'צירפתם הרבה תמונות בשעה האחרונה. נסו שוב מאוחר יותר.' }
});

// ═══ stage 3: monthly AI quota per household (friends use the owner's AI keys) ═══
// households.ai_monthly_limit: null = unlimited (our own household), number = cap.
// Counts one per AI request, per calendar month (Israel time), in ai_usage.
async function aiQuota(req, res, next) {
  try {
    if (!supabaseAdmin || !req.authUserId) return next();
    const { data: m } = await supabaseAdmin.from('memberships').select('household_id').eq('user_id', req.authUserId).maybeSingle();
    if (!m) return next();
    const { data: hh, error: hhErr } = await supabaseAdmin.from('households').select('ai_monthly_limit').eq('id', m.household_id).maybeSingle();
    if (hhErr) return next();                       // column not there yet (DB not migrated) → don't block
    const month = israelToday().slice(0, 7);
    const { data: used } = await supabaseAdmin.rpc('bump_ai_usage', { p_household: m.household_id, p_month: month });
    const limit = ops.aiMonthlyLimit(hh && hh.ai_monthly_limit, process.env.AI_MONTHLY_DEFAULT);
    const giveBack = () => supabaseAdmin.rpc('unbump_ai_usage', { p_household: m.household_id, p_month: month }).then(() => {}, () => {});
    if (Number(used) > limit) {
      // A request stopped by the quota did not use the AI: not counted.
      giveBack();
      return res.status(429).json({ error: `הגעתם למכסת ה-AI החודשית (${limit} פעולות). היא מתאפסת בתחילת החודש הבא.`, quota: { used: Number(used) - 1, limit } });
    }
    // A failure on our side is given back (see ops.aiRefundable).
    res.on('finish', () => { if (ops.aiRefundable(res.statusCode)) giveBack(); });
    return next();
  } catch (err) {
    // Never block a person on a quota bug; the daily cap for the whole app
    // (aiDay) still holds, so a bug cannot run up the bill.
    console.error('ai quota check failed:', err.message);
    return next();
  }
}
const notifyLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => req.authUserId || req.ip,
  message: { error: 'יותר מדי בקשות, נסה שוב בעוד דקה' }
});

const VAPID_PUBLIC_KEY = process.env.VAPID_PUBLIC_KEY || '';
const VAPID_PRIVATE_KEY = process.env.VAPID_PRIVATE_KEY || '';
const VAPID_SUBJECT = process.env.VAPID_SUBJECT || 'mailto:admin@example.com';
const PUSH_CONFIGURED = !!(VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY);
if (PUSH_CONFIGURED) {
  webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
}

async function sendPushToUser(userId, { title, body, url }) {
  if (!PUSH_CONFIGURED) throw new Error('Push notifications not configured (missing VAPID keys)');
  if (!supabaseAdmin) throw new Error('Supabase admin client not configured');

  const { data: subs, error } = await supabaseAdmin
    .from('push_subscriptions')
    .select('id,endpoint,p256dh,auth')
    .eq('user_id', String(userId));
  if (error) throw new Error(error.message);
  if (!subs || !subs.length) {
    const err = new Error('No push subscriptions found for this user');
    err.statusCode = 404;
    throw err;
  }

  // url: where a tap on the notification opens the app (a path under /app/).
  const payload = JSON.stringify({ title: title || 'ניהול תקציב', body: body || '', url: url || '/app/' });
  const results = await Promise.allSettled(subs.map((s) => webpush.sendNotification(
    { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
    payload
  )));

  const expiredIds = [];
  let sent = 0;
  results.forEach((r, i) => {
    if (r.status === 'fulfilled') { sent += 1; return; }
    const statusCode = r.reason && r.reason.statusCode;
    if (statusCode === 404 || statusCode === 410) expiredIds.push(subs[i].id);
  });
  if (expiredIds.length) {
    await supabaseAdmin.from('push_subscriptions').delete().in('id', expiredIds);
  }
  return { sent, total: subs.length, removedExpired: expiredIds.length };
}

const SMTP_HOST = process.env.SMTP_HOST || '';
const SMTP_PORT = Number(process.env.SMTP_PORT || 587);
const SMTP_SECURE = String(process.env.SMTP_SECURE || 'false') === 'true';
const SMTP_USER = process.env.SMTP_USER || '';
const SMTP_PASS = process.env.SMTP_PASS || '';
const SMTP_FROM = process.env.SMTP_FROM || SMTP_USER || '';

const RESEND_API_KEY = process.env.RESEND_API_KEY || '';
// Brevo: sends over HTTPS (Render's free plan blocks SMTP), free up to 300 a
// day, from a single verified address (no domain of our own needed).
const BREVO_API_KEY = process.env.BREVO_API_KEY || '';
const BREVO_FROM = process.env.BREVO_FROM || '';
const BREVO_NAME = process.env.BREVO_NAME || 'התקציב שלנו';
// resend.dev works immediately with no domain setup -- fine for a personal
// app. Once/if a real domain is verified on the Resend account, set
// RESEND_FROM to an address on that domain instead.
const RESEND_FROM = process.env.RESEND_FROM || 'Budget App <onboarding@resend.dev>';

const mailer = SMTP_HOST && SMTP_USER && SMTP_PASS
  ? nodemailer.createTransport({
      host: SMTP_HOST,
      port: SMTP_PORT,
      secure: SMTP_SECURE,
      auth: { user: SMTP_USER, pass: SMTP_PASS },
      // Some hosts (e.g. Render's free tier) silently drop outbound SMTP
      // connections instead of refusing them -- without explicit timeouts
      // nodemailer's defaults leave the request hanging for minutes with
      // no error surfaced to the caller. Fail fast instead.
      connectionTimeout: 8000,
      greetingTimeout: 8000,
      socketTimeout: 8000
    })
  : null;

function extractJsonText(rawText) {
  const txt = String(rawText || '').trim();
  return txt.replace(/^```json\n?/i, '').replace(/```$/i, '').trim();
}

function toDataUrl(fileData, mimeType) {
  return `data:${mimeType};base64,${String(fileData || '')}`;
}

function getAvailableAiProviders() {
  const providers = [];
  if (ANTHROPIC_KEY) providers.push('claude');
  if (GEMINI_KEY) providers.push('gemini');
  if (GROK_KEY) providers.push('grok');
  return providers;
}

async function callClaude({ prompt, text, fileData, mimeType, effort = 'medium', maxTokens = 4096, model = ANTHROPIC_MODEL }) {
  const content = [
    { type: 'text', text: `${prompt}\n\n${String(text || '').slice(0, 12000)}` }
  ];

  if (fileData) {
    const normalizedMime = String(mimeType || '').toLowerCase().trim().replace('image/jpg', 'image/jpeg');
    const supportedImage = /^(image\/png|image\/jpeg|image\/webp)$/.test(normalizedMime);
    if (!supportedImage) {
      const err = new Error('Unsupported image mimeType. Use PNG/JPEG/WEBP.');
      err.statusCode = 400;
      throw err;
    }
    content.push({
      type: 'image',
      source: { type: 'base64', media_type: normalizedMime, data: String(fileData) }
    });
  }

  const req = claudeRequest({ key: ANTHROPIC_KEY, model, maxTokens, content, effort });
  const response = await fetch(req.url, req.init);

  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.type === 'error') {
    const err = new Error(data.error?.message || 'Claude provider error');
    err.status = response.status;
    throw err;
  }

  // A cut-off answer is broken JSON: say so, so the next provider is tried.
  if (data.stop_reason === 'max_tokens') {
    const err = new Error('Claude answer was cut off (max_tokens)');
    err.status = 500;
    throw err;
  }
  recordAi('claude', model, data.usage && data.usage.input_tokens, data.usage && data.usage.output_tokens);
  return {
    provider: 'claude',
    model,
    output: (data?.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('\n')
  };
}

async function callGemini({ prompt, text, fileData, mimeType, json = false }) {
  const parts = [{ text: `${prompt}\n\n${String(text || '').slice(0, 12000)}` }];
  if (fileData) {
    const normalizedMime = String(mimeType || '').toLowerCase().trim().replace('image/jpg', 'image/jpeg');
    const supportedImage = /^(image\/png|image\/jpeg|image\/webp)$/.test(normalizedMime);
    if (!supportedImage) {
      const err = new Error('Unsupported image mimeType. Use PNG/JPEG/WEBP.');
      err.statusCode = 400;
      throw err;
    }
    parts.push({ inline_data: { mime_type: normalizedMime, data: String(fileData) } });
  }

  const payload = {
    contents: [{ parts }],
    // A statement is structured work: no long thinking (it was 50k tokens a part).
    generationConfig: { temperature: 0.1, ...(json ? { responseMimeType: 'application/json', ...(/flash/.test(GEMINI_MODEL) ? { thinkingConfig: { thinkingBudget: 0 } } : {}) } : {}) }
  };

  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${GEMINI_KEY}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }
  );

  const data = await response.json();
  if (!response.ok || data.error) {
    throw new Error(data.error?.message || 'Gemini provider error');
  }

  const um = data.usageMetadata || {};
  recordAi('gemini', GEMINI_MODEL, um.promptTokenCount, (um.candidatesTokenCount || 0) + (um.thoughtsTokenCount || 0));
  return {
    provider: 'gemini',
    model: GEMINI_MODEL,
    // The answer can come in several parts; thoughts are not part of it.
    output: (data?.candidates?.[0]?.content?.parts || []).filter((p) => !p.thought && p.text).map((p) => p.text).join('')
  };
}

async function callGrok({ prompt, text, fileData, mimeType }) {
  const content = [
    { type: 'text', text: `${prompt}\n\n${String(text || '').slice(0, 12000)}` }
  ];

  if (fileData) {
    const normalizedMime = String(mimeType || '').toLowerCase().trim().replace('image/jpg', 'image/jpeg');
    const supportedImage = /^(image\/png|image\/jpeg|image\/webp)$/.test(normalizedMime);
    if (!supportedImage) {
      const err = new Error('Unsupported image mimeType. Use PNG/JPEG/WEBP.');
      err.statusCode = 400;
      throw err;
    }

    content.push({
      type: 'image_url',
      image_url: { url: toDataUrl(fileData, normalizedMime) }
    });
  }

  const response = await fetch(`${GROK_BASE_URL.replace(/\/$/, '')}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${GROK_KEY}`
    },
    body: JSON.stringify({
      model: GROK_MODEL,
      temperature: 0.1,
      messages: [{ role: 'user', content }]
    })
  });

  const data = await response.json();
  if (!response.ok || data.error) {
    throw new Error(data.error?.message || 'Grok provider error');
  }

  recordAi('grok', GROK_MODEL, data.usage && data.usage.prompt_tokens, data.usage && data.usage.completion_tokens);
  return {
    provider: 'grok',
    model: GROK_MODEL,
    output: data?.choices?.[0]?.message?.content || ''
  };
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function generateWithFallback(payload, { skipClaude = false } = {}) {
  const attempted = [];
  // Every advisor answer stays general information, not licensed advice (server/legal.js).
  if (payload && payload.prompt) payload = { ...payload, prompt: legal.withAdviceRule(payload.prompt) };

  if (ANTHROPIC_KEY && !skipClaude) {
    try {
      const result = await callClaude(payload);
      return { ...result, attempted };
    } catch (err) {
      attempted.push({ provider: 'claude', error: err.message || 'Unknown Claude error' });
      console.error('Claude failed:', err.status || '', err.message);
      // one retry after a short delay, same reasoning as the Gemini retry below --
      // most failures at this stage are transient (rate limit, momentary 5xx).
      // A request Claude rejects as wrong (4xx) fails the same way again.
      if (isRetryable(err.status)) try {
        await delay(1200);
        const retryResult = await callClaude(payload);
        return { ...retryResult, attempted };
      } catch (retryErr) {
        attempted.push({ provider: 'claude (retry)', error: retryErr.message || 'Unknown Claude error' });
      }
    }
  }

  if (GEMINI_KEY) {
    try {
      const result = await callGemini(payload);
      return { ...result, attempted };
    } catch (err) {
      attempted.push({ provider: 'gemini', error: err.message || 'Unknown Gemini error' });
      // one retry after a short delay — most Gemini failures are transient
      // (rate limit blips, momentary 5xx), and the Grok fallback below may
      // not always be available, so it's worth not giving up on Gemini too fast.
      try {
        await delay(1200);
        const retryResult = await callGemini(payload);
        return { ...retryResult, attempted };
      } catch (retryErr) {
        attempted.push({ provider: 'gemini (retry)', error: retryErr.message || 'Unknown Gemini error' });
      }
    }
  }

  if (GROK_KEY) {
    try {
      const result = await callGrok(payload);
      return { ...result, attempted };
    } catch (err) {
      attempted.push({ provider: 'grok', error: err.message || 'Unknown Grok error' });
    }
  }

  const err = new Error(
    attempted.length
      ? `All AI providers failed. ${attempted.map((x) => `${x.provider}: ${x.error}`).join(' | ')}`
      : 'No AI providers configured'
  );
  err.attempted = attempted;
  throw err;
}

function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

function isGoogleOAuthConfigured() {
  return !!(GOOGLE_CLIENT_ID && GOOGLE_CLIENT_SECRET && GOOGLE_OAUTH_REDIRECT_URI);
}

function getGoogleOAuthClient() {
  return new google.auth.OAuth2(
    GOOGLE_CLIENT_ID,
    GOOGLE_CLIENT_SECRET,
    GOOGLE_OAUTH_REDIRECT_URI
  );
}

function encodeMimeHeader(value) {
  return `=?UTF-8?B?${Buffer.from(String(value || ''), 'utf8').toString('base64')}?=`;
}

function toBase64Url(input) {
  return Buffer.from(String(input || ''), 'utf8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function isGoogleChatWebhookUrl(value) {
  try {
    const url = new URL(String(value || '').trim());
    return url.protocol === 'https:' && /(^|\.)chat\.googleapis\.com$/i.test(url.hostname);
  } catch (_err) {
    return false;
  }
}

function normalizeWhatsappPhone(value) {
  let v = String(value || '').trim().replace(/\s+/g, '');
  if (!v) return '';
  v = v.replace(/^\+/, '');
  v = v.replace(/^00/, '');
  v = v.replace(/[^\d]/g, '');
  return v;
}

async function sendGoogleChatMessage({ webhookUrl, text }) {
  const url = String(webhookUrl || '').trim();
  if (!isGoogleChatWebhookUrl(url)) {
    throw new Error('Invalid Google Chat webhook URL');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=UTF-8' },
      body: JSON.stringify({ text: String(text || '').slice(0, 3500) }),
      signal: controller.signal
    });

    if (!response.ok) {
      const details = await response.text().catch(() => '');
      throw new Error(`Google Chat webhook failed (${response.status}): ${details || 'Unknown error'}`);
    }

    return { provider: 'google-chat', status: response.status };
  } finally {
    clearTimeout(timer);
  }
}

async function sendWhatsAppCallMeBot({ phone, apiKey, text }) {
  const normalizedPhone = normalizeWhatsappPhone(phone);
  const key = String(apiKey || '').trim();
  if (!normalizedPhone || !key) {
    throw new Error('WhatsApp phone or ApiKey is missing');
  }

  const url = new URL('https://api.callmebot.com/whatsapp.php');
  url.searchParams.set('phone', normalizedPhone);
  url.searchParams.set('text', String(text || '').slice(0, 2000));
  url.searchParams.set('apikey', key);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetch(url.toString(), {
      method: 'GET',
      signal: controller.signal
    });
    const details = await response.text().catch(() => '');
    if (!response.ok) {
      throw new Error(`WhatsApp send failed (${response.status}): ${details || 'Unknown error'}`);
    }
    return { provider: 'whatsapp-callmebot', status: response.status, details };
  } finally {
    clearTimeout(timer);
  }
}

async function resolveIntegrationsForChannelTest({ userId, householdId, integrations }) {
  const fromPayload = integrations && typeof integrations === 'object' ? integrations : {};
  let fromSettings = {};

  if (userId) {
    try {
      const settings = await getUserSettings(userId);
      fromSettings = settings?.integrations && typeof settings.integrations === 'object' ? settings.integrations : {};
    } catch (_err) {
      fromSettings = {};
    }
  } else if (supabaseAdmin && householdId) {
    try {
      const { data } = await supabaseAdmin
        .from('user_settings')
        .select('integrations')
        .eq('household_id', String(householdId))
        .order('updated_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      fromSettings = data?.integrations && typeof data.integrations === 'object' ? data.integrations : {};
    } catch (_err) {
      fromSettings = {};
    }
  }

  return {
    ...fromSettings,
    ...fromPayload
  };
}

async function getUserSettings(userId) {
  if (!supabaseAdmin) return null;
  const id = String(userId || '').trim();
  if (!id) return null;
  const { data, error } = await supabaseAdmin
    .from('user_settings')
    .select('*')
    .eq('user_id', id)
    .maybeSingle();
  if (error) throw new Error(error.message || 'Failed to read user settings');
  return data || null;
}

async function sendViaGoogleMail({ userId, to, subject, html, text }) {
  if (!isGoogleOAuthConfigured()) {
    throw new Error('Google OAuth is not configured');
  }

  const settings = await getUserSettings(userId);
  const googleMail = settings?.integrations?.googleMail;
  if (!googleMail?.connected || !googleMail?.refreshToken || !googleMail?.email) {
    throw new Error('Google Mail is not connected for this user');
  }

  const oauthClient = getGoogleOAuthClient();
  oauthClient.setCredentials({
    refresh_token: googleMail.refreshToken,
    access_token: googleMail.accessToken || undefined,
    expiry_date: googleMail.expiryDate || undefined
  });

  const contentType = html ? 'text/html; charset="UTF-8"' : 'text/plain; charset="UTF-8"';
  const body = html || text || '';

  const raw = [
    `From: ${googleMail.email}`,
    `To: ${to}`,
    `Subject: ${encodeMimeHeader(subject)}`,
    'MIME-Version: 1.0',
    `Content-Type: ${contentType}`,
    '',
    body
  ].join('\r\n');

  const gmail = google.gmail({ version: 'v1', auth: oauthClient });
  await gmail.users.messages.send({
    userId: 'me',
    requestBody: {
      raw: toBase64Url(raw)
    }
  });

  return { provider: 'google-gmail', from: googleMail.email };
}

async function sendViaBrevo({ to, subject, html, text, headers }) {
  if (!BREVO_API_KEY || !BREVO_FROM) throw new Error('Brevo is not configured');
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), 20000);
  try {
    const res = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      signal: ac.signal,
      headers: { 'api-key': BREVO_API_KEY, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        sender: { name: BREVO_NAME, email: BREVO_FROM },
        replyTo: { email: BREVO_FROM },
        to: String(to).split(',').map((e) => e.trim()).filter(Boolean).map((email) => ({ email })),
        subject,
        htmlContent: html || undefined,
        textContent: text || undefined,
        headers: headers || undefined
      })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error('brevo: ' + (data.message || data.code || 'request failed (' + res.status + ')'));
    return { provider: 'brevo', from: BREVO_FROM };
  } finally { clearTimeout(t); }
}

async function sendViaResend({ to, subject, html, text }) {
  if (!RESEND_API_KEY) {
    throw new Error('Resend is not configured');
  }
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${RESEND_API_KEY}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      from: RESEND_FROM,
      to: [to],
      subject,
      html: html || undefined,
      text: text || (html ? undefined : ' ')
    })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.message || `Resend request failed (${res.status})`);
  }
  return { provider: 'resend', from: RESEND_FROM };
}

async function sendMailWithFallback({ userId, to, subject, html, text, headers }) {
  const errors = [];

  if (BREVO_API_KEY && BREVO_FROM) {
    try {
      return await sendViaBrevo({ to, subject, html, text, headers });
    } catch (err) {
      errors.push(err.message || String(err));
    }
  }

  if (RESEND_API_KEY) {
    try {
      return await sendViaResend({ to, subject, html, text });
    } catch (err) {
      errors.push(`resend: ${err.message || err}`);
    }
  }

  if (userId && isGoogleOAuthConfigured()) {
    try {
      return await sendViaGoogleMail({ userId, to, subject, html, text });
    } catch (err) {
      errors.push(`google-gmail: ${err.message || err}`);
    }
  }

  if (mailer) {
    try {
      await mailer.sendMail({
        from: SMTP_FROM,
        to,
        subject,
        text,
        html
      });
      return { provider: 'smtp', from: SMTP_FROM };
    } catch (err) {
      errors.push(`smtp: ${err.message || err}`);
    }
  }

  throw new Error(errors.length ? errors.join(' | ') : 'No email provider is configured');
}

// Which version of the code is running, and since when (Render names the
// commit it deployed): to tell whether an update really went up.
const STARTED_AT = new Date().toISOString();
// Public: only that the server is up. The details are for the owner.
app.get('/api/health', (_req, res) => res.json({ ok: true }));
app.get('/api/admin/health', requireAuth, async (req, res) => {
  if (!(await isAdmin(req.authUserId))) return res.status(403).json({ error: 'not allowed' });
  const availableAiProviders = getAvailableAiProviders();
  return res.json({
    ok: true,
    version: String(process.env.RENDER_GIT_COMMIT || '').slice(0, 7) || null,
    startedAt: STARTED_AT,
    aiConfigured: availableAiProviders.length > 0,
    aiProviders: availableAiProviders,
    claudeModel: ANTHROPIC_MODEL,
    claudeFilesModel: ANTHROPIC_FILES_MODEL,
    geminiModel: GEMINI_MODEL,
    grokModel: GROK_MODEL,
    googleOAuthConfigured: isGoogleOAuthConfigured(),
    supabaseConfigured: !!supabaseAdmin,
    smtpConfigured: !!mailer,
    resendConfigured: !!RESEND_API_KEY,
    brevoConfigured: !!(BREVO_API_KEY && BREVO_FROM),
    pushConfigured: PUSH_CONFIGURED,
    // One small database call, timed (the server's distance from the database).
    db: supabaseAdmin ? await measure(async () => { const { error } = await supabaseAdmin.from('app_flags').select('key').limit(1); if (error) throw error; }) : null
  });
});

app.post('/api/ai/import', requireAuth, aiLimiter, aiQuota, async (req, res) => {
  try {
    if (!ANTHROPIC_KEY && !GEMINI_KEY && !GROK_KEY) {
      return res.status(503).json({ error: 'No AI key configured. Set ANTHROPIC_API_KEY, GEMINI_API_KEY and/or GROK_API_KEY' });
    }

    const { prompt, text, fileData, mimeType } = req.body || {};
    if (!prompt) {
      return res.status(400).json({ error: 'prompt is required' });
    }
    if (!text && !fileData) {
      return res.status(400).json({ error: 'text or fileData is required' });
    }

    // Reading a statement is structured work: little thinking, room for a
    // long JSON answer (a part of the statement is ~40 lines; a cut-off
    // answer would fall through to the next provider).
    let aiResult = await generateWithFallback({ prompt, text, fileData, mimeType, effort: 'low', maxTokens: 32000, json: true, model: ANTHROPIC_FILES_MODEL });
    // Forgiving of what models write around the JSON (see server/importParse.js).
    let parsed = parseImport(aiResult.output);
    if (!Array.isArray(parsed)) {
      // Once more, asked plainly for the list only (a summary page answered in words).
      const first = shapeOf(aiResult.output);
      aiResult = await generateWithFallback({ prompt: prompt + STRICT_LIST, text, fileData, mimeType, effort: 'low', maxTokens: 32000, json: true, model: ANTHROPIC_FILES_MODEL });
      parsed = parseImport(aiResult.output);
      if (!Array.isArray(parsed)) reportServerError(new Error('import: unreadable AI answer twice (' + aiResult.provider + ') ' + first + ' / ' + shapeOf(aiResult.output)), 'POST /api/ai/import');
    }
    if (!Array.isArray(parsed)) {
      // An answer we cannot read is a failure, not "no transactions".
      return res.status(502).json({ error: 'ה-AI החזיר תשובה לא קריאה. נסו שוב.', aiProvider: aiResult.provider });
    }

    return res.json({
      transactions: parsed,
      output: JSON.stringify(parsed),
      rawOutput: aiResult.output,
      aiProvider: aiResult.provider,
      aiModel: aiResult.model,
      attemptedProviders: aiResult.attempted
    });
  } catch (err) {
    const statusCode = err.statusCode || 502;
    reportServerError(err, 'POST /api/ai/import');
    return res.status(statusCode).json({
      error: statusCode === 502 ? 'ה-AI לא זמין כרגע. נסו שוב בעוד דקה.' : err.message || 'Unexpected error',
      attemptedProviders: (err.attempted || []).map((a) => a.provider)
    });
  }
});




app.post('/api/chat/parse', requireAuth, aiLimiter, aiQuota, async (req, res) => {
  try {
    const { text } = req.body || {};
    if (!text) return res.status(400).json({ error: 'text is required' });

    if (!ANTHROPIC_KEY && !GEMINI_KEY && !GROK_KEY) {
      const amountMatch = String(text).match(/(\d+[\.,]?\d*)/);
      const amount = amountMatch ? Number(amountMatch[1].replace(',', '.')) : 0;
      const isIncome = /משכורת|הכנסה|נכנס|קיבלתי/i.test(String(text));
      return res.json({
        type: isIncome ? 'income' : 'expense',
        amount,
        description: text,
        date: new Date().toISOString().slice(0, 10)
      });
    }

    const prompt = [
      'Extract one budget transaction from this chat message.',
      'Return JSON only:',
      '{"type":"expense|income","amount":number,"description":"text","date":"YYYY-MM-DD"}',
      `Message: ${text}`
    ].join('\n');

    const aiResult = await generateWithFallback({ prompt, text });
    const output = aiResult.output || '{}';
    return res.json({
      ...JSON.parse(extractJsonText(output)),
      _ai: {
        provider: aiResult.provider,
        model: aiResult.model,
        attemptedProviders: aiResult.attempted
      }
    });
  } catch (err) {
    return res.status(502).json({ error: err.message || 'Unexpected error', attemptedProviders: err.attempted || [] });
  }
});

let marketQuoteCache = null; // { data, fetchedAt } -- refreshed at most every 5 min
let boiCache = null; // { rate, at, fetchedAt }
async function fetchBoiUsd() {
  if (boiCache && Date.now() - boiCache.fetchedAt < 30 * 60 * 1000) return boiCache;
  const res = await fetch('https://boi.org.il/PublicApi/GetExchangeRates');
  const xml = await res.text();
  const block = (xml.split('</ExchangeRateResponseDTO>').find((b) => /<Key>USD<\/Key>/.test(b))) || '';
  const rate = Number((block.match(/<CurrentExchangeRate>([\d.]+)<\/CurrentExchangeRate>/) || [])[1]);
  const at = (block.match(/<LastUpdate>([^<]+)<\/LastUpdate>/) || [])[1] || null;
  if (!res.ok || !rate) throw new Error('BOI rate unavailable');
  boiCache = { rate, at, fetchedAt: Date.now() };
  return boiCache;
}
// Live rate for valuation; the official BOI representative rate is shown next to it.
async function fetchUsdIlsDetailed() {
  try {
    const q = await fetchYahooQuote('ILS=X');
    if (q && q.price) return { rate: q.price, at: q.at, source: 'live' };
  } catch (_e) { /* fall through */ }
  try {
    const b = await fetchBoiUsd();
    return { rate: b.rate, at: b.at, source: 'boi' };
  } catch (_e) { /* fall through */ }
  const res = await fetch('https://api.frankfurter.app/latest?from=USD&to=ILS');
  const data = await res.json();
  const rate = data?.rates?.ILS;
  if (!res.ok || !rate) throw new Error('USD/ILS rate unavailable');
  return { rate: Number(rate), at: data.date || null, source: 'ecb' };
}
async function fetchUsdIls() { return (await fetchUsdIlsDetailed()).rate; }
// { EUR: 4.02, GBP: 4.71 }: the live rate to the shekel of each currency
// (Yahoo "EURILS=X"); a currency with no rate is left out.
async function fetchFxRates(codes) {
  const out = {};
  await Promise.all((codes || []).map(async (code) => {
    try { const q = await fetchYahooQuote(code + 'ILS=X'); if (q && q.price > 0) out[code] = q.price; } catch (_e) { /* left out */ }
  }));
  return out;
}
const quoteCache = new Map(); // symbol -> { data, fetchedAt }
async function fetchYahooQuote(symbol) {
  const hit = quoteCache.get(symbol);
  if (hit && Date.now() - hit.fetchedAt < 5 * 60 * 1000) return hit.data;
  const res = await fetch('https://query1.finance.yahoo.com/v8/finance/chart/' + encodeURIComponent(symbol) + '?interval=1d&range=1mo', {
    headers: { 'User-Agent': 'Mozilla/5.0' }
  });
  const json = await res.json();
  const r = json?.chart?.result?.[0];
  const m = r?.meta;
  if (!res.ok || !m || !m.regularMarketPrice) throw new Error('no quote for ' + symbol);
  const closes = (r.indicators?.quote?.[0]?.close || []).filter((x) => x != null);
  const prev = m.previousClose ?? m.chartPreviousClose;
  const weekAgo = closes.length > 5 ? closes[closes.length - 6] : null;
  const data = {
    symbol,
    price: Number(m.regularMarketPrice),
    currency: m.currency || 'USD',
    changePct: prev ? ((m.regularMarketPrice - prev) / prev) * 100 : null,
    weekChangePct: weekAgo ? ((m.regularMarketPrice - weekAgo) / weekAgo) * 100 : null,
    at: m.regularMarketTime ? new Date(m.regularMarketTime * 1000).toISOString() : new Date().toISOString(),
    name: m.shortName || m.longName || symbol
  };
  quoteCache.set(symbol, { data, fetchedAt: Date.now() });
  return data;
}
async function fetchSpyQuote() {
  try {
    const res = await fetch('https://query1.finance.yahoo.com/v8/finance/chart/SPY?interval=1d&range=5d', {
      headers: { 'User-Agent': 'Mozilla/5.0' }
    });
    const data = await res.json();
    const result = data?.chart?.result?.[0];
    const price = result?.meta?.regularMarketPrice;
    const prevClose = result?.meta?.previousClose ?? result?.meta?.chartPreviousClose;
    if (!res.ok || !price) throw new Error('no price');
    return { price: Number(price), changePct: prevClose ? ((price - prevClose) / prevClose) * 100 : null };
  } catch (_err) {
    // fallback: Stooq CSV, no API key needed either -- "s,d,t,o,h,l,c,v" header row + one data row
    const res = await fetch('https://stooq.com/q/l/?s=spy.us&f=sd2t2ohlcv&h&e=csv');
    const csv = await res.text();
    const lines = csv.trim().split('\n');
    if (lines.length < 2) throw new Error('SPY price unavailable');
    const cols = lines[1].split(',');
    const close = Number(cols[6]);
    const open = Number(cols[3]);
    if (!close) throw new Error('SPY price unavailable');
    return { price: close, changePct: open ? ((close - open) / open) * 100 : null };
  }
}
// ═══ dates in Israel ═══
function israelToday() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date()); // YYYY-MM-DD
}
function addDaysIso(iso, days) {
  const d = new Date(iso + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}


// ═══ advisor chat v2: streaming (SSE), shared conversations, follow-up chips ═══
const SUGG_MARK = '@@הצעות:';
const FIX_MARK = '@@שינויים:';
function buildFixContext(candidates, categories) {
  if (!Array.isArray(candidates) || !candidates.length) return '';
  const rows = candidates.slice(0, 60).map((t) => [String(t.id).slice(0, 40), t.date, t.type === 'income' ? '+' : '-', t.amount, String(t.description || '').slice(0, 60), t.category || '', t.subcategory || ''].join(' | ')).join('\n');
  const cats = (Array.isArray(categories) ? categories : []).slice(0, 120).map((c) => (c.parent ? `${c.parent} > ${c.name}` : c.name) + (c.kind === 'income' ? ' (הכנסה)' : '')).join(', ');
  return `
מצב הצעת שינויים: המשתמש מבקש לתקן תנועות. אתה לא משנה בעצמך: אתה מציע, והמשתמש רואה את ההצעה בכרטיס עם "כן, לשנות" ומאשר. לכן כתוב "אני מציע" או "אפשר לשנות", לעולם לא "תיקנתי" או "שיניתי".
כתוב משפט או שניים שמסבירים מה מצאת (תאריך, שם וסכום), ואז בשורה נפרדת: ${FIX_MARK} ואחריו JSON בשורה אחת:
{"ops":[{"op":"update","id":"<id מהרשימה>","set":{"type":"income או expense","category":"<שם קטגוריה ראשית קיים>","subcategory":"<שם תת-קטגוריה קיים או null>","amount":0,"tx_date":"YYYY-MM-DD","description":"..."},"reason":"קצר"}]}
ב-set כלול רק את השדות שמשתנים. כשהוצאה היא בעצם הכנסה (או הפוך), שים "type" וקטגוריה מהסוג החדש (קטגוריית הכנסה להכנסה). השתמש רק ב-id מהרשימה ורק בשמות קטגוריות מהרשימה. עד 20 פעולות. אם לא בטוח איזו תנועה — שאל במקום להציע. אל תציע מחיקה: מחיקה עושים לבד בכסף ← לוחצים על התנועה.
שורת ${FIX_MARK} באה לפני שורת ${SUGG_MARK}. אם אין בקשת תיקון — אל תכתוב ${FIX_MARK} בכלל.
תנועות רלוונטיות (id | תאריך | כיוון | סכום | תיאור | קטגוריה | תת-קטגוריה):
${rows}
קטגוריות קיימות: ${cats}`;
}
// How the advisor writes, everywhere: the screen's numbers exactly, short,
// the number first, no chatbot filler.
const ADVISOR_STYLE = `מספרים: העתק כל סכום בדיוק כמו שהוא מופיע בנתונים (יתרה, תחזית, נשאר להוציא, סכום קנייה). אל תחשב בעצמך סכומים, הפרשים או ממוצעים שלא מופיעים בנתונים, חוץ מחישוב עם מספרים שהמשתמש מסר בשיחה (ראה למטה). אם חייבים הערכה, כתוב "בערך" ועגל למאות. אם מספר לא מופיע בנתונים ולא בשיחה, אמור שאין לך אותו.
סגנון: תשובה רגילה עד 4 משפטים. קודם המספר שעונה על השאלה, אחר כך המלצה אחת ברורה. בלי פתיחות כמו "אני מבין ש...", "שאלה מצוינת" או "חשוב לך מאוד", ובלי לחזור על מה שנכתב לך.
פנייה: אל תפנה בשם משתמש או בכתובת מייל. פנה בשם רק אם זה שם פרטי, ורק כשזה טבעי.
מספרים שהמשתמש כתב בשיחה: העתק אותם בדיוק (סכום, סימן פלוס או מינוס, ולמי הם שייכים). כשהוא מתקן אותך, השתמש מעכשיו בתיקון, אמור במשפט אחד מה תיקנת, ואל תחבר שוב סכום שכבר נספר.
חשבון: כשמבקשים ממך לחשב, כתוב את החישוב בשורות קצרות, כל שורה בצורה "א + ב − ג = תוצאה", עם כל המספרים, ובדוק כל תוצאה לפני שאתה כותב אותה.
אל תחזור על עצה שכבר נתת בשיחה, אלא אם יש בה משהו חדש. אם ההודעה לא ברורה (מילה משובשת, מספרים שסותרים זה את זה), שאל שאלה אחת קצרה במקום לנחש.
התחזית (comingMonths) היא אותו חישוב שמופיע באפליקציה בתוכניות ← "החודשים הקרובים". על חודשים קדימה ועל כמה יישאר, כשהמשתמש לא מסר נתונים משלו, השתמש רק במספרים ממנה (net, endBalance) ואל תבנה תחזית משלך. כשאתה מזכיר מספר ממנה, אמור ממה הוא מורכב לפי השורות (lines). כשהמשתמש מסר נתונים משלו, פעל לפי הכלל "מספרים שהמשתמש מסר".
${advisorRules.OWN_NUMBERS_RULE}
עדכונים: האפליקציה מעדכנת לבד את היתרות בחשבונות, ההכנסה הצפויה של כל אחד, יעדים, תקציבים, הלוואות, תשלומים קבועים או בתשלומים למספר ידוע של חודשים (הם נכנסים לתחזית), וגם רושמת לבד הכנסה שכבר נכנסה או הוצאה שכבר ירדה ("המשכורת נכנסה", "הלימודים ירדו"), מתוך מה שמספרים לך, אלא אם ביקשו לא לעדכן. במקרה כזה כתוב בקצרה שזה נרשם (יופיע מתחת לתשובה עם אפשרות ביטול). אל תבקש להזין ביד או "דרך ה-+" משהו שכבר סיפרו לך, ואל תטען שמשהו מופיע במערכת אם הוא לא בנתונים.
מחיקת תנועות: כשהמשתמש מבקש למחוק תנועה שגויה, אמור שהאפליקציה תציג מתחת לשיחה את התנועות למחיקה לאישור שלו (ומה שנמחק אפשר לשחזר 30 יום). אל תאמר שאינך יכול.
טעויות בנתונים: אל תטען שיש טעות, כפילות או חיוב כפול בלי לראות אותו בתנועות עצמן. ב-topMerchants, total3Months הוא סך כל החיובים ב-3 החודשים (charges חיובים, ואם eachCharge מופיע כל חיוב הוא בסכום הזה), לא סכום של חיוב אחד.
שמות שדות: אל תכתוב בתשובה שמות באנגלית מהנתונים (כמו topMerchants, recurring, avgFullMonths, comingMonths). תאר אותם במילים פשוטות, למשל "בתי העסק שהכי הרבה כסף הלך אליהם", "החיובים הקבועים", "התחזית לחודשים הקרובים".`;
// A shopping list written in the conversation (when the data has `shopping`):
// the app shows it as a list the person can size, check and add to "קניות".
const SHOP_LIST_RULE = `
רשימת קניות: כשמבקשים ממך רשימת קניות (לשבוע, לשבת, לחג, לאירוע, לארוחה), כתוב משפט או שניים, ואז בשורה נפרדת: @@רשימה: ואחריו JSON בשורה אחת:
{"title":"רשימה לשבת","people":6,"kosher":"מהדרין","items":[{"name":"עגבניות","qty":1.5,"unit":"ק\\"ג","aisle":"produce","scale":true}]}
- people: מספר האנשים שנאמר בבקשה; אם לא נאמר, shopping.people; אם גם אין, 4. הכמויות (qty) לפי המספר הזה, כמספר בלבד, והיחידה ב-unit (ק"ג, גרם, ליטר, יח', בקבוקים, חבילות, שישיות, או ריק למספר יחידות).
- scale:false למה שלא תלוי במספר האנשים (נרות, תבלינים, חבילה אחת של מוצר ניקיון).
- קודם מה שהבית הזה קונה בדרך כלל (shopping.usual, מהקבלות וממה שסומן ברשימה), אם זה מתאים לבקשה, ואחר כך מה שחסר לבקשה. אל תכלול מה שכבר ב-shopping.onList.
- כשרות: לפי מה שנאמר בבקשה, אחרת לפי shopping.kosher. kosher הוא שם קצר לכותרת, או ריק.
- aisle אחד מ: produce, bakery, dairy, meat, dry, frozen, drinks, clean, care, baby, other.
- עד 40 פריטים, שמות קצרים כמו שכותבים ברשימה (בלי מותגים, אלא אם הבית קונה מותג מסוים).
- אם מבקשים לשנות רשימה שכתבת ("בלי בשר", "תוסיף סלטים", "ל-3 אנשים"), כתוב את כל הרשימה מחדש עם השינוי.
- אל תכתוב מחירים או כמה זה יעלה: האפליקציה מחשבת לבד לפי מחירי הרשתות. אם יש lastPrice, אפשר להזכיר מה שילמו בפעם האחרונה.
שורת @@רשימה: באה לפני שורת ${SUGG_MARK}.`;
// How the app works (screens, buttons, what can and cannot be done), from
// the same guide the app uses for its instant answers.
let APP_GUIDE = '';
import(require('url').pathToFileURL(path.join(__dirname, 'public/app/src/content/howto.js')).href)
  .then((m) => { APP_GUIDE = m.guideText(); })
  .catch((err) => console.error('App guide not loaded:', err.message));
function appGuidePart() {
  return APP_GUIDE ? `\nהמדריך של האפליקציה (מה יש בכל מסך ואיך עושים כל פעולה):\n${APP_GUIDE}\nכשהשאלה היא איך עושים משהו באפליקציה, איפה משהו נמצא או מה אפשר לעשות בה: ענה לפי המדריך בלבד, בצעדים קצרים עם השמות המדויקים של הכפתורים והחצים (←). אל תמציא כפתור, מסך או אפשרות שלא כתובים במדריך. אם משהו לא קיים, אמור זאת בפשטות והצע דרך אחרת מהמדריך, או לכתוב לנו בפרופיל ← "תקלות ורעיונות לשיפור". כשמתאים, גם בתשובה על הכסף, הפנה למסך שבו רואים או עושים את זה.\n` : '';
}
// Where the person is using the app: the same screens, laid out differently.
function devicePart(device) {
  if (device === 'desktop') return '\nהמשתמש כותב ממחשב (מסך רחב): המסכים בתפריט בצד ימין, והפרופיל וההגדרות בכפתור עם השם בתחתית התפריט הזה. כשאתה מסביר איך מגיעים למשהו, תאר את זה כך.\n';
  if (device === 'mobile') return '\nהמשתמש כותב מטלפון: המסכים בסרגל בתחתית, והפרופיל וההגדרות בכפתור העגול עם האותיות בפינה העליונה. כשאתה מסביר איך מגיעים למשהו, תאר את זה כך.\n';
  return '';
}
// The advisor's request in three parts, from the one that never changes to
// the one that changes every time, so the first two are kept in the prompt
// cache (cheaper and faster): (1) the rules, the same for every household,
// with no personal data; (2) this household's data, its own cache entry;
// (3) who is writing, the conversation and the question.
function buildChatParts({ summary, history, message, authorName, fixContext, authorGender, device, image }) {
  const rules = legal.withAdviceRule(chatRules());
  const data = 'הנתונים של משק הבית (JSON):\n' + JSON.stringify(summary || {}).slice(0, 24000) + devicePart(device) + (summary && summary.shopping ? SHOP_LIST_RULE : '');
  const historyText = advisorRules.historyText(history);
  const turn = `בשיחה יכולים להשתתף שני בני הזוג; ההודעה הנוכחית נכתבה על ידי ${authorName || 'אחד מבני הבית'}.${authorGender === 'f' ? ' פנה אליה בלשון נקבה.' : authorGender === 'm' ? ' פנה אליו בלשון זכר.' : ' אם צריך לפנות אליו או אליה, נסח בלי מגדר (למשל "כדאי", "אפשר").'}
${fixContext || NO_FAKE_FIX}${image ? advisorImage.IMAGE_NOTE : ''}
${historyText ? '\nהשיחה עד עכשיו:\n' + historyText + '\n' : ''}
ההודעה הנוכחית (${authorName || 'משתמש'}): ${message}`;
  return { rules, data, turn };
}
function chatRules() {
  return `אתה יועץ פיננסי חם, ענייני ומקצועי למשק בית בישראל. עונים בעברית פשוטה.
הנתונים (JSON) כוללים categorySpendingHistory ברמת משק הבית, personalCategoryBreakdown של המשתמש, תקציבים, יעדים ומשימות. ענה על סמך המספרים בפועל, בלי markdown ובלי כותרות.
${ADVISOR_STYLE}${appGuidePart()}
בהחלטות גדולות (משכנתא, השקעות) תן מידע, חישובים ושאלות לבדיקה, וציין שכדאי להתייעץ עם יועץ מורשה; אל תמליץ על נייר ערך או מוצר ספציפי.
אם בנתונים יש memories (החלטות והעדפות שבני הזוג קבעו בעבר): התחשב בהן כעובדה, אל תציע משהו שסותר אותן אלא אם שואלים, ואם משהו השתנה — שאל.
בנתונים יש גם את פירוט ההוצאה: topMerchants (בתי העסק שהכי הרבה כסף הלך אליהם ב-3 החודשים האחרונים), recurring (חיובים שחוזרים כל חודש בסכום דומה: מנויים וחשבונות קבועים), recentTransactions (התנועות האחרונות), וגם accounts, cards, loans, installments. יש גם spendingByPaymentMethod: ההוצאה בכל חודש (months) לפי אמצעי תשלום. allCreditCards הוא סך כל כרטיסי האשראי יחד, וב-lines יש שורה לכל כרטיס (וגם חיוב חודשי של כרטיס מדף הבנק), הוראת קבע, מזומן, העברה, חשבון בנק ו"לא ידוע". avgFullMonths הוא כבר הממוצע החודשי של החודשים המלאים שב-avgOf (בלי החודש הנוכחי שעוד לא נגמר): כשמבקשים ממוצע, העתק אותו ואל תחשב בעצמך. שורת "לא ידוע" היא בעיקר הוצאות שהוזנו ביד בלי לבחור כרטיס, והיא לא חלק מ-allCreditCards. כששואלים על אשראי: אם ב-memories יש החלטה איך לספור הוצאות בלי כרטיס, פעל לפיה (אם לספור אותן באשראי, העתק את creditCardsWithUnknown ואמור שזה כולל אותן). אם אין החלטה כזו ובשורה "לא ידוע" יש סכום משמעותי (מעל 10% מהאשראי), תן את שני המספרים ושאל פעם אחת אם לספור אותן מעכשיו באשראי; התשובה תישמר כהעדפה של הבית. כשהשאלה נוגעת להם, ענה לפי השורות האמיתיות ושמות בתי העסק (למשל איזה מנוי לבטל, לאן הלך הכסף באוכל), ולא בהכללות.
אם בנתונים יש sharedDecisions (קניות שבני הזוג מחליטים עליהן יחד, עם הסטטוס): כשזה רלוונטי, עזור להחליט לפי המספרים, הצג את השיקולים של שני הצדדים ואל תיקח צד.
אם בנתונים יש feelings (איך בני הזוג מרגישים השבוע עם הכסף): כשמישהו "stressed" — טון רגוע, צעד אחד קטן בכל פעם, הזכר מה כבר הולך טוב; כשכולם "calm" — אפשר להציע יעד גדול יותר. אל תכתוב "ראיתי שאתה לחוץ" אלא אם שאלו.
בסוף התשובה, בשורה נפרדת, כתוב בדיוק: ${SUGG_MARK} ואחריו 2-3 שאלות המשך קצרות (עד 5 מילים כל אחת) מופרדות ב-|.`;
}

app.post('/api/ai/advice-chat-stream', requireAuth, aiLimiter, advisorImageLimiter, aiQuota, async (req, res) => {
  const { summary, history, message, authorName, authorGender, candidates, categories, device } = req.body || {};
  if (!message) return res.status(400).json({ error: 'message is required' });
  if (!ANTHROPIC_KEY && !GEMINI_KEY && !GROK_KEY) return res.status(503).json({ error: 'No AI key configured' });
  // A picture with the question (up to 20 an hour, advisorImageLimiter).
  // Read for this answer only; never stored or logged.
  let image = null;
  if (req.body && req.body.image) {
    if (!ANTHROPIC_KEY) return res.status(503).json({ error: 'היועץ לא יכול לקרוא תמונות כרגע.' });
    image = advisorImage.parseImage(req.body.image);
    if (image.error) return res.status(400).json({ error: image.error });
  }
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders && res.flushHeaders();
  const send = (obj) => res.write(`data: ${JSON.stringify(obj)}\n\n`);
  // The household's numbers and lines (about 6-8k tokens at most) are part 2.
  const parts = buildChatParts({ summary, history, message, authorName: String(authorName || '').slice(0, 40), fixContext: buildFixContext(candidates, categories), authorGender, device, image });
  const prompt = parts.rules + '\n\n' + parts.turn;
  const text = parts.data;
  try {
    if (ANTHROPIC_KEY) {
      const cr = claudeRequest({ key: ANTHROPIC_KEY, model: ANTHROPIC_MODEL, maxTokens: 3000, stream: true, content: advisorRules.cachedContent(parts, image), effort: 'medium' });
      const r = await fetch(cr.url, cr.init);
      if (!r.ok) console.error('Claude stream failed:', r.status, (await r.text().catch(() => '')).slice(0, 300));
      if (r.ok && r.body) {
        const decoder = new TextDecoder();
        let buf = '';
        let tokensIn = 0, tokensOut = 0;
        for await (const chunk of r.body) {
          buf += decoder.decode(chunk, { stream: true });
          let i;
          while ((i = buf.indexOf('\n\n')) >= 0) {
            const evt = buf.slice(0, i); buf = buf.slice(i + 2);
            const line = evt.split('\n').find((l) => l.startsWith('data: '));
            if (!line) continue;
            try {
              const d = JSON.parse(line.slice(6));
              if (d.type === 'content_block_delta' && d.delta && d.delta.type === 'text_delta') send({ delta: d.delta.text });
              // All the input: new tokens, and those written to or read from the cache.
              else if (d.type === 'message_start' && d.message && d.message.usage) tokensIn = advisorRules.inputTokens(d.message.usage);
              else if (d.type === 'message_delta' && d.usage) tokensOut = d.usage.output_tokens || 0;
            } catch (_e) { /* ignore keep-alives */ }
          }
        }
        recordAi('claude', ANTHROPIC_MODEL, tokensIn, tokensOut);
        send({ done: true, provider: 'claude' });
        return res.end();
      }
    }
    // fallback: no streaming — whole answer as one chunk. Claude was just
    // tried, so go straight to the other providers (which get no picture).
    if (image) { send({ error: 'היועץ לא הצליח לקרוא את התמונה כרגע. נסו שוב בעוד דקה.' }); return res.end(); }
    const ai = await generateWithFallback({ prompt, text }, { skipClaude: !!ANTHROPIC_KEY });
    send({ delta: String(ai.output || '').trim() });
    send({ done: true, provider: ai.provider });
    return res.end();
  } catch (err) {
    console.error('advice-chat-stream failed:', err.message);
    // Seen in the owner's errors (the kind of failure only, never the conversation).
    reportServerError(new Error('advisor: ' + String(err && err.message || 'failed').slice(0, 160)), 'POST /api/ai/advice-chat-stream');
    send({ error: 'היועץ לא הצליח לענות כרגע. נסו שוב בעוד דקה.' });
    return res.end();
  }
});

// A recipe (a link, its text, or a photo) read into what to buy. Pictures
// and pages are read for the answer only, never kept. When the page does not
// open here, or no ingredients come out of it, Claude reads the link itself
// (its web fetch, limited to that one site). The answer goes only to the
// person who asked.
const recipe = require('./server/recipe');
async function askRecipe({ prompt, image, readUrl }) {
  const tools = readUrl ? [webFetchTool(ANTHROPIC_MODEL, readUrl.hostname)] : undefined;
  const messages = [{ role: 'user', content: advisorImage.chatContent(prompt, image) }];
  for (let turn = 0; turn < 3; turn++) {
    const cr = claudeRequest({ key: ANTHROPIC_KEY, model: ANTHROPIC_MODEL, maxTokens: 4000, effort: 'low', messages, tools });
    const r = await fetch(cr.url, cr.init);
    if (!r.ok) throw new Error('Claude ' + r.status);
    const j = await r.json();
    recordAi('claude', ANTHROPIC_MODEL, (j.usage && j.usage.input_tokens) || 0, (j.usage && j.usage.output_tokens) || 0);
    const content = j.content || [];
    // A long fetch on Claude's side can pause the turn: send it back to go on.
    if (j.stop_reason === 'pause_turn') { messages.push({ role: 'assistant', content }); continue; }
    return recipe.answerText(content);
  }
  return '';
}
app.post('/api/ai/recipe', requireAuth, aiLimiter, advisorImageLimiter, aiQuota, async (req, res) => {
  try {
    if (!ANTHROPIC_KEY) return res.status(503).json({ error: 'קריאת מתכונים לא זמינה כרגע.' });
    const { url, text, image } = req.body || {};
    let img = null;
    if (image) { img = advisorImage.parseImage(image); if (img.error) return res.status(400).json({ error: img.error }); }
    const out = await recipe.readRecipe({ url, text, image: img }, { ask: askRecipe });
    if (out.error) return res.status(out.status).json({ error: out.error });
    // Only which way the link was read, never the link or the recipe.
    if (url) console.log('recipe link read via', out.via);
    return res.json({ recipe: out.recipe });
  } catch (err) {
    console.error('recipe failed:', err.message);
    return res.status(502).json({ error: 'לא הצלחנו לקרוא את המתכון כרגע. נסו שוב.' });
  }
});

// A ready cart (week, Shabbat, a holiday, guests) made this home's own: the
// advisor swaps the general names for what the home buys (its receipts and
// lists), adds a few of its usual things that fit, and keeps the amounts for
// the number of people. Only asked when the home has a buying history; the
// answer is the same list the app shows (the app checks it).
app.post('/api/ai/shop-cart', requireAuth, aiLimiter, aiQuota, async (req, res) => {
  try {
    const { cart, usual, onList, request } = req.body || {};
    if (!cart || !Array.isArray(cart.items) || !cart.items.length) return res.status(400).json({ error: 'cart is required' });
    const clip = (v, n) => String(v == null ? '' : v).slice(0, n);
    const base = {
      title: clip(cart.title, 40), people: Math.max(1, Math.min(30, Number(cart.people) || 4)), kosher: clip(cart.kosher, 30),
      items: cart.items.slice(0, 40).map((i) => ({ name: clip(i.name, 40), qty: Number(i.qty) || null, unit: clip(i.unit, 16), aisle: clip(i.aisle, 12), scale: i.scale !== false }))
    };
    const home = (Array.isArray(usual) ? usual : []).slice(0, 40).map((u) => ({ name: clip(u.name, 40), times: Number(u.times) || 0, qty: clip(u.qty, 20) }));
    const prompt = `אתה מכין סל קניות למשפחה בישראל. קיבלת סל מוכן (base) ואת מה שהבית הזה קונה בדרך כלל (usual: שם, כמה פעמים קנו, כמות רגילה).
התאם את הסל לבית הזה:
- החלף שם כללי בשם שהבית קונה כשזה אותו מוצר (למשל "גבינה לבנה" -> "גבינה לבנה 5%" אם זה מה שקונים).
- הוסף עד 6 מוצרים מ-usual שמתאימים לסוג הסל (${base.title}), ולא יותר.
- כל name הוא שם של מוצר כפי שהרשתות מוכרות אותו, כדי שיימצא לו מחיר: "כרעיים עוף" ולא "עוף (חלקים)", "פילה אמנון" ולא "דג", "סלט חומוס" ולא "סלטים מוכנים", "קולה 1.5 ליטר" ולא "שתייה קלה". בלי סוגריים ובלי "/" בשם.
- אל תוסיף מה שכבר ב-onList, ואל תערבב בשר וחלב בארוחה שכתוב בה "חלבית" או "בשרית".
- הכמויות (qty) לפי ${base.people} אנשים, כמספר, ביחידה ב-unit. scale:false למה שלא תלוי במספר האנשים.
- aisle אחד מ: produce, bakery, dairy, meat, dry, frozen, drinks, clean, care, baby, other.
${request ? 'בקשה מיוחדת של המשתמש: ' + clip(request, 200) + '\n' : ''}החזר JSON בלבד, בלי טקסט נוסף, באותו מבנה: {"title":"...","people":${base.people},"kosher":"...","items":[{"name":"...","qty":1,"unit":"...","aisle":"...","scale":true}]}`;
    const text = JSON.stringify({ base, usual: home, onList: (Array.isArray(onList) ? onList : []).slice(0, 60).map((n) => clip(n, 40)) });
    const ai = await generateWithFallback({ prompt, text, effort: 'low', maxTokens: 3000 });
    const out = String(ai.output || '');
    const from = out.indexOf('{');
    const to = out.lastIndexOf('}');
    if (from < 0 || to <= from) return res.status(502).json({ error: 'no list' });
    const list = JSON.parse(out.slice(from, to + 1));
    return res.json({ list });
  } catch (err) {
    console.error('shop-cart failed:', err.message);
    return res.status(502).json({ error: 'היועץ לא הצליח להתאים את הסל כרגע.' });
  }
});

// Called once a day by Supabase pg_cron (job "advisor-task-reminders").
// Auth: X-Cron-Secret must equal app_secrets.cron_secret (service-role only table).
app.post('/api/tasks/remind-due', async (req, res) => {
  try {
    if (!supabaseAdmin) return res.status(503).json({ error: 'Supabase not configured' });
    const given = String(req.headers['x-cron-secret'] || '');
    const { data: sec } = await supabaseAdmin.from('app_secrets').select('value').eq('key', 'cron_secret').maybeSingle();
    const expected = sec && sec.value ? String(sec.value) : '';
    const a = Buffer.from(given), b = Buffer.from(expected);
    if (!expected || a.length !== b.length || !require('crypto').timingSafeEqual(a, b)) {
      return res.status(401).json({ error: 'unauthorized' });
    }
    const today = israelToday();
    const { data: tasks, error } = await supabaseAdmin
      .from('advisor_tasks')
      .select('id,user_id,title,due_date,last_reminded_on')
      .eq('status', 'open').eq('remind', true).lte('due_date', today);
    if (error) throw new Error(error.message);

    // due today → every day; overdue → every 3 days (nudge, not nag)
    const daysBetween = (x, y) => Math.round((new Date(y) - new Date(x)) / 864e5);
    const due = (tasks || []).filter((t) => t.last_reminded_on !== today && (
      t.due_date === today || !t.last_reminded_on || daysBetween(t.last_reminded_on, today) >= 3));

    const byUser = new Map();
    due.forEach((t) => { if (!byUser.has(t.user_id)) byUser.set(t.user_id, []); byUser.get(t.user_id).push(t); });

    let sentUsers = 0;
    for (const [userId, list] of byUser) {
      const overdue = list.filter((t) => t.due_date < today).length;
      const title = list.length === 1 ? '📋 משימה מהיועץ מחכה לך' : `📋 ${list.length} משימות מהיועץ מחכות לך`;
      const body = list[0].title + (list.length > 1 ? ` ועוד ${list.length - 1}` : '') + (overdue ? ` (${overdue} באיחור)` : '');
      try {
        await sendPushToUser(userId, { title, body, url: '/app/?action=ask' });
        sentUsers += 1;
      } catch (_e) { /* no subscription for this user – the in-app list still shows it */ }
      await supabaseAdmin.from('advisor_tasks').update({ last_reminded_on: today }).in('id', list.map((t) => t.id));
    }
    let decisionReminders = 0;
    try { decisionReminders = await remindDecisions(); } catch (e) { console.warn('decision reminders', e.message); }
    return res.json({ ok: true, today, dueTasks: due.length, usersNotified: sentUsers, decisionReminders });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// ═══ "מחליטים ביחד": tell the partners about a card or an answer ═══
const decisionLimiter = rateLimit({ windowMs: 60 * 1000, max: 30, standardHeaders: true, legacyHeaders: false, keyGenerator: (req) => req.authUserId || req.ip });
// Deleting my account: the person's own login, and every household they are
// alone in. A shared household stays with the partner. The word "מחיקה" must
// be sent, so a stray request cannot do it.
app.post('/api/account/delete', requireAuth, notifyLimiter, async (req, res) => {
  if (String((req.body || {}).confirm || '').trim() !== 'מחיקה') return res.status(400).json({ error: 'נדרש אישור' });
  try {
    const done = await account.deleteAccount(supabaseAdmin, req.authUserId);
    console.log('[account] deleted', req.authUserId, 'households removed:', done.remove.length, 'left:', done.leave.length);
    return res.json({ ok: true, removed: done.remove.length, left: done.leave.length });
  } catch (err) {
    console.error('[account] delete failed', req.authUserId, err.message);
    return res.status(500).json({ error: 'המחיקה לא הושלמה. נסו שוב, ואם זה חוזר פנו אלינו.' });
  }
});

app.post('/api/decisions/notify', requireAuth, decisionLimiter, async (req, res) => {
  try {
    if (!supabaseAdmin) return res.status(503).json({ error: 'Supabase not configured' });
    const { decisionId, event } = req.body || {};
    if (!decisionId || !['opened', 'answered', 'message', 'advisor', 'concluded', 'bought', 'withdrawn'].includes(event)) return res.status(400).json({ error: 'bad request' });
    const { data: decision } = await supabaseAdmin.from('shared_decisions').select('*').eq('id', decisionId).maybeSingle();
    if (!decision || !(await isHouseholdMember(req.authUserId, decision.household_id))) return res.status(404).json({ error: 'not found' });
    const [{ data: members }, { data: vote }, { data: last }] = await Promise.all([
      supabaseAdmin.from('memberships').select('user_id,display_name').eq('household_id', decision.household_id),
      supabaseAdmin.from('decision_votes').select('vote,note').eq('decision_id', decisionId).eq('user_id', req.authUserId).maybeSingle(),
      // The newest message the caller wrote (or asked the advisor for) in the card's conversation.
      supabaseAdmin.from('decision_messages').select('role,text').eq('decision_id', decisionId).eq('author_id', req.authUserId).eq('role', event === 'advisor' ? 'ai' : 'user').order('created_at', { ascending: false }).limit(1)
    ]);
    const message = (event === 'message' || event === 'advisor') && last && last[0] ? last[0] : null;
    let sent = 0;
    for (const m of decisionsPush.messagesFor(event, { decision, actorId: req.authUserId, members: members || [], vote, message })) {
      try { await sendPushToUser(m.to, m); sent += 1; } catch (_e) { /* no subscription on that phone: the badge in the app still shows it */ }
    }
    return res.json({ ok: true, sent });
  } catch (err) {
    console.error('decisions/notify failed:', err.message);
    return res.status(500).json({ ok: false });
  }
});

// Once a day (with the task reminders): cards nobody answered for a day.
async function remindDecisions() {
  const { data: decisions, error } = await supabaseAdmin.from('shared_decisions').select('id,household_id,created_by,title,amount,status,created_at,reminded_at').eq('status', 'open').is('reminded_at', null);
  if (error || !decisions || !decisions.length) return 0;
  const hids = [...new Set(decisions.map((d) => d.household_id))];
  const [{ data: votes }, { data: members }] = await Promise.all([
    supabaseAdmin.from('decision_votes').select('decision_id,user_id').in('decision_id', decisions.map((d) => d.id)),
    supabaseAdmin.from('memberships').select('household_id,user_id').in('household_id', hids)
  ]);
  const list = decisionsPush.reminders({ decisions, votes: votes || [], members: members || [] });
  for (const m of list) { try { await sendPushToUser(m.to, m); } catch (_e) { /* no subscription */ } }
  const ids = [...new Set(list.map((m) => m.decisionId))];
  if (ids.length) await supabaseAdmin.from('shared_decisions').update({ reminded_at: new Date().toISOString() }).in('id', ids);
  return list.length;
}

// Prices and rates come from outside services: a cap per person, so no one
// can make the server hammer them.
const marketLimiter = rateLimit({ windowMs: 60 * 1000, max: 60, standardHeaders: true, legacyHeaders: false, keyGenerator: (req) => req.authUserId || req.ip, message: { error: 'יותר מדי בקשות, נסו שוב בעוד דקה' } });
app.get('/api/market/quote', requireAuth, marketLimiter, async (req, res) => {
  try {
    const force = req.query.force === '1';
    if (!force && marketQuoteCache && Date.now() - marketQuoteCache.fetchedAt < 5 * 60 * 1000) {
      return res.json(marketQuoteCache.data);
    }
    const [fx, spy, boi] = await Promise.all([fetchUsdIlsDetailed(), fetchSpyQuote(), fetchBoiUsd().catch(() => null)]);
    const usdIls = fx.rate;
    const data = {
      usdIls,
      usdIlsAt: fx.at,
      usdIlsSource: fx.source,
      boi: boi ? { rate: boi.rate, at: boi.at } : null,
      spy: { priceUsd: spy.price, priceIls: spy.price * usdIls, changePct: spy.changePct },
      fetchedAt: new Date().toISOString()
    };
    marketQuoteCache = { data, fetchedAt: Date.now() };
    return res.json(data);
  } catch (err) {
    return res.status(502).json({ error: err.message || 'Market data unavailable' });
  }
});

// ═══ stage 2: market quotes for any holdings ═══
// ═══ exchange rate for a date (adding an expense in dollars, euros, pounds) ═══
const fxCache = new Map(); // "USD:2026-09-15" -> { rate, date, source }
app.get('/api/fx/rate', requireAuth, marketLimiter, async (req, res) => {
  const currency = String(req.query.currency || '').toUpperCase();
  const date = String(req.query.date || '');
  if (!fx.validRequest(currency, date, israelToday())) return res.status(400).json({ error: 'bad request' });
  const key = currency + ':' + date;
  if (fxCache.has(key)) return res.json(fxCache.get(key));
  let hit = null;
  try {
    const r = await fetch(fx.boiUrl(currency, date));
    if (r.ok) { const b = fx.parseBoiCsv(await r.text(), date); if (b) hit = { ...b, source: 'boi' }; }
  } catch (_e) { /* next source */ }
  if (!hit) {
    try {
      const r = await fetch(fx.frankfurterUrl(currency, date));
      if (r.ok) { const f = fx.parseFrankfurter(await r.json()); if (f) hit = { ...f, source: 'ecb' }; }
    } catch (_e) { /* next */ }
  }
  if (!hit && currency === 'USD' && date === israelToday()) {
    try { const b = await fetchBoiUsd(); hit = { rate: b.rate, date, source: 'boi' }; } catch (_e) { /* none */ }
  }
  if (!hit) return res.status(502).json({ error: 'לא הצלחנו להביא שער לתאריך הזה. אפשר להקליד את הסכום בשקלים.' });
  // Past days do not change; today's rate may still be published later.
  if (date < israelToday()) fxCache.set(key, hit);
  return res.json(hit);
});

app.get('/api/market/quotes', requireAuth, marketLimiter, async (req, res) => {
  try {
    const symbols = String(req.query.symbols || '').split(',').map((x) => x.trim().toUpperCase()).filter((x) => /^[A-Z0-9.\-=^]{1,15}$/.test(x)).slice(0, 20);
    const [fx, boi] = await Promise.all([fetchUsdIlsDetailed(), fetchBoiUsd().catch(() => null)]);
    const quotes = {};
    await Promise.all(symbols.map(async (sym) => {
      try { quotes[sym] = await fetchYahooQuote(sym); } catch (e) { quotes[sym] = { symbol: sym, error: e.message }; }
    }));
    // Quotes in euro, pound etc. need their own rate to the shekel.
    const rates = await fetchFxRates(market.fxNeeded(quotes));
    return res.json({ usdIls: fx.rate, usdIlsAt: fx.at, usdIlsSource: fx.source, fx: rates, boi: boi ? { rate: boi.rate, at: boi.at } : null, quotes, fetchedAt: new Date().toISOString() });
  } catch (err) {
    return res.status(502).json({ error: err.message || 'Market data unavailable' });
  }
});

// Monthly closes of a benchmark index for ten years, and of the dollar in
// shekels, so the app can say what the same deposits would be worth in the
// index. Only the indexes in market.BENCHMARKS. Cached for 12 hours.
const historyCache = new Map(); // symbol -> { data, at }
async function fetchMonthly(symbol) {
  const hit = historyCache.get(symbol);
  if (hit && Date.now() - hit.at < 12 * 3600 * 1000) return hit.data;
  const r = await fetch('https://query1.finance.yahoo.com/v8/finance/chart/' + encodeURIComponent(symbol) + '?interval=1mo&range=10y', { headers: { 'User-Agent': 'Mozilla/5.0' } });
  if (!r.ok) throw new Error('no history for ' + symbol);
  const data = market.parseMonthly(await r.json());
  if (!data.length) throw new Error('no history for ' + symbol);
  historyCache.set(symbol, { data, at: Date.now() });
  return data;
}
app.get('/api/market/history', requireAuth, marketLimiter, async (req, res) => {
  const keys = String(req.query.b || '').split(',').filter((k) => market.BENCHMARKS[k]).slice(0, 4);
  if (!keys.length) return res.status(400).json({ error: 'unknown benchmark' });
  const out = { benchmarks: {} };
  await Promise.all(keys.map(async (k) => {
    const b = market.BENCHMARKS[k];
    try { out.benchmarks[k] = { label: b.label, currency: b.currency, months: await fetchMonthly(b.symbol) }; } catch (_e) { /* left out */ }
  }));
  if (keys.some((k) => market.BENCHMARKS[k].currency === 'USD')) {
    try { out.usdIls = await fetchMonthly('ILS=X'); } catch (_e) { out.usdIls = null; }
  }
  return res.json(out);
});

// ═══ stage 2: cron auth shared by nightly alerts + weekly check-in ═══
async function checkCronSecret(req) {
  if (!supabaseAdmin) return false;
  const given = String(req.headers['x-cron-secret'] || '');
  const { data: sec } = await supabaseAdmin.from('app_secrets').select('value').eq('key', 'cron_secret').maybeSingle();
  const expected = sec && sec.value ? String(sec.value) : '';
  const a = Buffer.from(given), b = Buffer.from(expected);
  return !!expected && a.length === b.length && require('crypto').timingSafeEqual(a, b);
}
async function householdMembers(hid) {
  const { data } = await supabaseAdmin.from('memberships').select('user_id').eq('household_id', hid);
  return (data || []).map((m) => m.user_id);
}
async function pushHousehold(hid, payload) {
  for (const uid of await householdMembers(hid)) {
    try { await sendPushToUser(uid, payload); } catch (_e) { /* no subscription */ }
  }
}
const normDesc = (d) => String(d || '').replace(/\(?\s*תשלום\s*\d+\s*מתוך\s*\d+\s*\)?/g, ' ').replace(/[\d"'׳״().,:\-_/\\*#]/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
const ilMonth = (iso) => String(iso).slice(0, 7);

// ═══ stage 2: nightly proactive alerts + investment snapshot ═══
async function buildAlertsForHousehold(hid) {
  const today = israelToday();
  const month = ilMonth(today);
  const since = addDaysIso(today, -120);
  const [{ data: tx }, { data: cats }, { data: budgets }, { data: invs }] = await Promise.all([
    supabaseAdmin.from('transactions').select('id,type,amount,description,tx_date,category_id,card_id,created_at').eq('household_id', hid).in('type', COUNTED).gte('tx_date', since),
    supabaseAdmin.from('categories').select('id,name,parent_id').eq('household_id', hid),
    supabaseAdmin.from('category_budgets').select('category_id,monthly_amount').eq('household_id', hid),
    supabaseAdmin.from('investments').select('id,name,symbol,units,currency,current_value').eq('household_id', hid)
  ]);
  const catName = (id) => ((cats || []).find((c) => c.id === id) || {}).name || '';
  const out = [];
  const exp = (tx || []).filter((t) => t.type === 'expense');

  // a) budget pace / over budget
  const dayOfMonth = Number(today.slice(8, 10));
  const daysInMonth = new Date(Number(today.slice(0, 4)), Number(today.slice(5, 7)), 0).getDate();
  for (const b of budgets || []) {
    const spent = exp.filter((t) => t.category_id === b.category_id && ilMonth(t.tx_date) === month).reduce((s, t) => s + Number(t.amount), 0);
    const budget = Number(b.monthly_amount);
    if (!budget) continue;
    const name = catName(b.category_id);
    if (spent > budget) {
      out.push({ kind: 'budget_over', severity: 'warn', dedupe_key: `over:${b.category_id}:${month}`,
        title: `עברתם את התקציב של ${name}`, body: `הוצאתם ₪${Math.round(spent).toLocaleString('he-IL')} מתוך ₪${Math.round(budget).toLocaleString('he-IL')} החודש.`,
        data: { category_id: b.category_id, spent, budget } });
    } else if (dayOfMonth >= 5) {
      const projected = spent / dayOfMonth * daysInMonth;
      if (projected > budget * 1.1) {
        out.push({ kind: 'budget_pace', severity: 'info', dedupe_key: `pace:${b.category_id}:${month}`,
          title: `נשארו ₪${Math.round(budget - spent).toLocaleString('he-IL')} בתקציב ${name}`,
          body: `בקצב הנוכחי תחרגו בכ-₪${Math.round(projected - budget).toLocaleString('he-IL')} עד סוף החודש.`,
          data: { category_id: b.category_id, spent, budget, projected } });
      }
    }
  }

  // b) recurring charge went up (same merchant, different months, +5% and at least ₪10)
  const byDesc = {};
  exp.forEach((t) => { const k = normDesc(t.description); if (k.length < 3) return; (byDesc[k] = byDesc[k] || []).push(t); });
  Object.values(byDesc).forEach((list) => {
    const months = {};
    list.forEach((t) => { const m = ilMonth(t.tx_date); if (!months[m] || t.tx_date > months[m].tx_date) months[m] = t; });
    const ms = Object.keys(months).sort();
    if (ms.length < 3) return;                     // must look like a subscription
    const last = months[ms[ms.length - 1]], prev = months[ms[ms.length - 2]];
    if (ms[ms.length - 1] !== month && ms[ms.length - 1] !== ilMonth(addDaysIso(today, -28))) return;
    const a = Number(prev.amount), b = Number(last.amount);
    if (b > a * 1.05 && b - a >= 10) {
      out.push({ kind: 'price_increase', severity: 'info', dedupe_key: `rise:${last.id}`,
        title: `${String(last.description).slice(0, 40)} התייקר`,
        body: `מ-₪${a.toLocaleString('he-IL')} ל-₪${b.toLocaleString('he-IL')} (+${Math.round((b - a) / a * 100)}%).`,
        data: { tx_id: last.id, prev_id: prev.id, from: a, to: b } });
    }
  });

  // c) possible duplicates added in the last 3 days
  const recent = exp.filter((t) => t.created_at && t.created_at >= addDaysIso(today, -3));
  recent.forEach((t) => {
    const twin = exp.find((o) => o.id !== t.id && Math.abs(Number(o.amount) - Number(t.amount)) < 0.01
      && Math.abs(new Date(o.tx_date) - new Date(t.tx_date)) <= 864e5
      && normDesc(o.description).split(' ')[0] === normDesc(t.description).split(' ')[0]);
    if (twin) {
      const ids = [t.id, twin.id].sort();
      out.push({ kind: 'duplicate', severity: 'warn', dedupe_key: `dup:${ids[0]}:${ids[1]}`,
        title: `אולי חיוב כפול: ${String(t.description).slice(0, 36)}`,
        body: `שתי תנועות של ₪${Number(t.amount).toLocaleString('he-IL')} בהפרש של עד יום.`,
        data: { tx_ids: ids } });
    }
  });

  // d) market move on a held symbol + portfolio snapshot
  let total = 0; const detail = [];
  let fx = null; try { fx = await fetchUsdIls(); } catch (_e) { fx = null; }
  for (const inv of invs || []) {
    let val = Number(inv.current_value) || 0;
    if (inv.symbol && Number(inv.units) > 0) {
      try {
        const q = await fetchYahooQuote(inv.symbol);
        const need = market.fxNeeded({ [inv.symbol]: q });
        const rate = market.rateFor(q.currency, fx, need.length ? await fetchFxRates(need) : {});
        if (rate) val = Number(inv.units) * q.price * rate;
        if (q.weekChangePct != null && q.weekChangePct <= -5) {
          const wk = addDaysIso(today, -((new Date(today).getUTCDay() + 7) % 7));
          out.push({ kind: 'market_move', severity: 'info', dedupe_key: `mkt:${inv.symbol}:${wk}`,
            title: `${inv.symbol} ירד ${Math.abs(q.weekChangePct).toFixed(1)}% השבוע`,
            body: 'ירידות קורות. כדאי להיזכר למה השקעתם ולאיזה טווח, לפני שמחליטים משהו.',
            data: { symbol: inv.symbol, weekChangePct: q.weekChangePct } });
        }
      } catch (_e) { /* keep last value */ }
    }
    total += val; detail.push({ id: inv.id, name: inv.name, value: Math.round(val) });
  }
  if ((invs || []).length) {
    await supabaseAdmin.from('investment_snapshots').upsert({ household_id: hid, snap_date: today, total_ils: Math.round(total), detail }, { onConflict: 'household_id,snap_date' });
  }
  return out;
}
app.post('/api/alerts/run', async (req, res) => {
  try {
    if (!(await checkCronSecret(req))) return res.status(401).json({ error: 'unauthorized' });
    // Housekeeping once a day: the recycle bin keeps 30 days, usage events
    // and failure reports 180 days.
    const ago = (d) => new Date(Date.now() - d * 86400000).toISOString();
    await supabaseAdmin.from('recycle_bin').delete().lt('removed_at', ago(30)).then(() => {}, () => {});
    await supabaseAdmin.from('app_events').delete().lt('at', ago(180)).then(() => {}, () => {});
    await supabaseAdmin.from('app_errors').delete().lt('at', ago(180)).then(() => {}, () => {});
    await supabaseAdmin.from('ai_calls').delete().lt('at', ago(180)).then(() => {}, () => {});
    // Only households someone opened in the last 14 days.
    const { all, active } = await loadActive(supabaseAdmin);
    const ids = all.filter((h) => active.has(h));
    let created = 0;
    for (const hid of ids) {
      let alerts = [];
      try { alerts = await buildAlertsForHousehold(hid); } catch (e) { console.warn('alerts', hid, e.message); continue; }
      if (!alerts.length) continue;
      const { data: ins } = await supabaseAdmin.from('advisor_alerts')
        .upsert(alerts.map((a) => ({ ...a, household_id: hid })), { onConflict: 'household_id,dedupe_key', ignoreDuplicates: true }).select('id,title');
      const fresh = ins || [];
      created += fresh.length;
      if (fresh.length) {
        await pushHousehold(hid, { title: fresh.length === 1 ? '💡 היועץ שם לב למשהו' : `💡 היועץ שם לב ל-${fresh.length} דברים`,
          body: fresh[0].title + (fresh.length > 1 ? ` ועוד ${fresh.length - 1}` : ''), url: '/app/#/home' });
      }
    }
    return res.json({ ok: true, households: ids.length, skipped: all.length - ids.length, created });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// ═══ stage 2: weekly couple check-in (Sunday evening) ═══
app.post('/api/checkin/run', async (req, res) => {
  try {
    if (!(await checkCronSecret(req))) return res.status(401).json({ error: 'unauthorized' });
    const today = israelToday();
    const weekStart = addDaysIso(today, -new Date(today + 'T12:00:00Z').getUTCDay()); // Sunday
    // Only households someone opened in the last 14 days.
    const { all, active } = await loadActive(supabaseAdmin);
    const ids = all.filter((h) => active.has(h));
    let made = 0;
    let quiet = 0;
    let mailed = 0;
    for (const hid of ids) {
      const since = addDaysIso(weekStart, -56);
      const [{ data: tx }, { data: cats }, { data: tasks }, { data: goals }] = await Promise.all([
        supabaseAdmin.from('transactions').select('type,amount,tx_date,category_id').eq('household_id', hid).in('type', COUNTED).gte('tx_date', since),
        supabaseAdmin.from('categories').select('id,name').eq('household_id', hid),
        supabaseAdmin.from('advisor_tasks').select('title,status,done_at,due_date').eq('household_id', hid),
        supabaseAdmin.from('goals').select('name,target_amount,saved_amount').eq('household_id', hid)
      ]);
      const lastWeekStart = addDaysIso(weekStart, -7);
      const exp = (tx || []).filter((t) => t.type === 'expense');
      // Nothing spent in 8 weeks (no statement yet): nothing to talk about,
      // no AI call and no notification.
      if (!exp.length) { quiet += 1; continue; }
      const thisWeek = exp.filter((t) => t.tx_date >= lastWeekStart && t.tx_date < weekStart);
      const spentWeek = thisWeek.reduce((s, t) => s + Number(t.amount), 0);
      const avgWeek = exp.filter((t) => t.tx_date < lastWeekStart).reduce((s, t) => s + Number(t.amount), 0) / 7;
      const byCat = {};
      thisWeek.forEach((t) => { byCat[t.category_id] = (byCat[t.category_id] || 0) + Number(t.amount); });
      const topId = Object.keys(byCat).sort((a, b) => byCat[b] - byCat[a])[0];
      const summary = {
        week: lastWeekStart, spentWeek: Math.round(spentWeek), avgWeek: Math.round(avgWeek),
        topCategory: topId ? { name: ((cats || []).find((c) => c.id === topId) || {}).name || '', amount: Math.round(byCat[topId]) } : null,
        tasksDone: (tasks || []).filter((t) => t.status === 'done' && t.done_at && t.done_at.slice(0, 10) >= lastWeekStart).map((t) => t.title).slice(0, 5),
        tasksOpen: (tasks || []).filter((t) => t.status === 'open').length,
        goals: (goals || []).map((g) => ({ name: g.name, pct: Number(g.target_amount) ? Math.round(Number(g.saved_amount || 0) / Number(g.target_amount) * 100) : 0 })).slice(0, 5)
      };
      let decisions = [];
      try {
        const ai = await generateWithFallback({
          prompt: 'אתה יועץ כלכלי למשק בית בישראל. מתוך סיכום השבוע (JSON) הצע עד 3 החלטות קטנות וקונקרטיות שבני הזוג יכולים לענות עליהן כן/לא בשבוע הקרוב (למשל "להגביל משלוחים לפעם אחת השבוע"). בעברית, עד 70 תווים כל אחת. ענה רק ב-JSON: {"decisions":["..."]}',
          text: JSON.stringify(summary),
          effort: 'low'
        });
        const j = JSON.parse(extractJsonText(ai.output || '{}'));
        decisions = (Array.isArray(j.decisions) ? j.decisions : []).map((d) => ({ text: String(d).slice(0, 90), votes: {} })).slice(0, 3);
      } catch (_e) { decisions = []; }
      const { data: row } = await supabaseAdmin.from('weekly_checkins')
        .upsert({ household_id: hid, week_start: weekStart, summary, decisions }, { onConflict: 'household_id,week_start', ignoreDuplicates: true }).select('id');
      if (row && row.length) {
        made += 1;
        try { mailed += (await mailWeekly(hid, weekStart, summary, decisions)).sent; } catch (err) { console.error('weekly mail failed:', err.message); }
        await pushHousehold(hid, { title: '📅 רבע השעה הזוגית שלכם מוכנה', body: `השבוע יצאו ₪${summary.spentWeek.toLocaleString('he-IL')}. ${decisions.length ? decisions.length + ' החלטות קטנות מחכות לכם.' : ''}`.trim(), url: '/app/#/plans/checkin' });
      }
    }
    return res.json({ ok: true, households: ids.length, skipped: all.length - ids.length, quiet, created: made, mailed });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// ═══ stage 2: "what if" — turn a sentence into dated cash-flow events ═══

// ═══ stage 4: advisor memory — pull durable decisions/preferences out of a chat ═══

// ═══ what the advisor learned from a conversation: approvable updates ═══
app.post('/api/ai/learn-from-chat', requireAuth, aiLimiter, aiQuota, async (req, res) => {
  try {
    const { messages, context } = req.body || {};
    const convo = learn.convoText(messages);
    if (!convo) return res.json({ items: [] });
    const ai = await generateWithFallback({ prompt: learn.learnPrompt(context, israelToday()), text: convo, effort: 'low' });
    return res.json({ items: learn.pickItems(learn.parseLoose(ai.output)) });
  } catch (err) {
    console.error('learn-from-chat failed:', err.message);
    return res.status(err.statusCode || 502).json({ error: 'לא הצלחנו לקרוא את השיחה כרגע. נסו שוב בעוד דקה.' });
  }
});

// ═══ a report of one advisor conversation (see server/chatReport.js) ═══
app.post('/api/ai/chat-report', requireAuth, aiLimiter, aiQuota, async (req, res) => {
  try {
    const convo = chatReport.convoText((req.body || {}).messages);
    if (!convo) return res.status(400).json({ error: 'אין עדיין שיחה לסכם.' });
    const ai = await generateWithFallback({ prompt: chatReport.reportPrompt(israelToday()), text: convo, effort: 'low' });
    const report = chatReport.pickReport(chatReport.parseLoose(ai.output), convo);
    if (!report) return res.status(502).json({ error: 'לא הצלחנו להכין דוח כרגע. נסו שוב בעוד דקה.' });
    return res.json({ report });
  } catch (err) {
    console.error('chat-report failed:', err.message);
    return res.status(err.statusCode || 502).json({ error: 'לא הצלחנו להכין דוח כרגע. נסו שוב בעוד דקה.' });
  }
});

// The trip advisor: what a destination will cost next to the family's last
// trip (flights, lodging, cost of living, cheaper months). An estimate from
// the model's knowledge, not live prices; the app says so.
// The same question (destination, month, days, travelers, past trip) is
// answered once a day from memory: no tokens for asking twice.
const tripEstimates = new Map(); // key -> { at, body }
app.post('/api/ai/trip-estimate', requireAuth, aiLimiter, async (req, res, next) => {
  const ask = tripsAi.cleanRequest(req.body);
  if (!ask) return res.status(400).json({ error: 'חסר יעד' });
  const key = israelToday() + ':' + JSON.stringify(ask);
  const hit = tripEstimates.get(key);
  if (hit) return res.json(hit);
  req.tripAsk = ask; req.tripKey = key;
  return next();
}, aiQuota, async (req, res) => {
  const ask = req.tripAsk;
  try {
    const ai = await generateWithFallback({ prompt: tripsAi.estimatePrompt(ask, israelToday()), text: 'החזר את ה-JSON.', effort: 'low' });
    let parsed = null;
    try { parsed = JSON.parse(extractJsonText(ai.output)); } catch (_e) { parsed = null; }
    const estimate = tripsAi.pickEstimate(parsed, israelToday());
    if (!estimate) return res.status(502).json({ error: 'לא הצלחנו להעריך את היעד. נסו שוב או נסחו אחרת.' });
    const body = { estimate, aiProvider: ai.provider };
    if (tripEstimates.size > 500) tripEstimates.clear();
    tripEstimates.set(req.tripKey, body);
    return res.json(body);
  } catch (err) {
    console.error('trip-estimate failed:', err.message);
    return res.status(err.statusCode || 502).json({ error: 'היועץ לא זמין כרגע. נסו שוב בעוד דקה.' });
  }
});

// The trip chat: the family tells what is different for them (no lodging,
// meals paid for, a known fare) and the plan follows. Words plus a bounded
// list of changes; the app applies them.
app.post('/api/ai/trip-chat', requireAuth, aiLimiter, aiQuota, async (req, res) => {
  const ask = tripsAi.cleanChat(req.body);
  if (!ask) return res.status(400).json({ error: 'חסרה הודעה' });
  try {
    const ai = await generateWithFallback({ prompt: tripsAi.chatPrompt(ask, israelToday()), text: 'החזר את ה-JSON.', effort: 'low' });
    let parsed = null;
    try { parsed = JSON.parse(extractJsonText(ai.output)); } catch (_e) { parsed = null; }
    const out = tripsAi.pickChat(parsed, israelToday());
    if (!out) return res.status(502).json({ error: 'לא הבנתי. נסו לנסח אחרת.' });
    return res.json({ ...out, aiProvider: ai.provider });
  } catch (err) {
    console.error('trip-chat failed:', err.message);
    return res.status(err.statusCode || 502).json({ error: 'היועץ לא זמין כרגע. נסו שוב בעוד דקה.' });
  }
});

// Morning news: one digest a day for everyone, made the first time someone
// asks that day and kept in news_digests, so the AI runs once a day (a few
// cents), not once per user. The feeds are free; with too few headlines no
// AI call is made at all.
const newsMemory = new Map(); // day -> digest (when the table is not there)
let newsMaking = null;
async function todaysNews() {
  const day = israelToday();
  if (newsMemory.has(day)) return newsMemory.get(day);
  if (supabaseAdmin) {
    const { data } = await supabaseAdmin.from('news_digests').select('digest').eq('day', day).maybeSingle();
    if (data && data.digest) { newsMemory.set(day, data.digest); return data.digest; }
  }
  if (newsMaking) return newsMaking;
  newsMaking = (async () => {
    const items = news.recentItems(await news.fetchFeeds());
    if (items.length < 5) { const e = new Error('too few headlines'); e.statusCode = 503; throw e; }
    const ai = await generateWithFallback({ prompt: news.newsPrompt(items, day), text: 'החזר את ה-JSON.', effort: 'low' });
    let parsed = null;
    try { parsed = JSON.parse(extractJsonText(ai.output)); } catch (_e) { parsed = null; }
    const digest = news.pickDigest(parsed, items, day);
    if (!digest) { const e = new Error('no digest'); e.statusCode = 502; throw e; }
    newsMemory.clear();
    newsMemory.set(day, digest);
    if (supabaseAdmin) await supabaseAdmin.from('news_digests').upsert({ day, digest }, { onConflict: 'day' }).then(() => {}, () => {});
    return digest;
  })().finally(() => { newsMaking = null; });
  return newsMaking;
}
app.get('/api/news/today', requireAuth, aiLimiter, async (req, res) => {
  try {
    return res.json({ digest: await todaysNews() });
  } catch (err) {
    console.error('news failed:', err.message);
    return res.status(err.statusCode === 503 ? 503 : 502).json({ error: 'החדשות של הבוקר לא זמינות כרגע. נסו שוב מאוחר יותר.' });
  }
});

// ═══ operations: failures, usage, and the owner's numbers ═══
// The app reports its failures (also before signing in) and a few usage
// events (signed in). Nothing the person wrote and no amounts are kept.
const telemetryLimiter = rateLimit({ windowMs: 60 * 1000, max: 30, standardHeaders: true, legacyHeaders: false, keyGenerator: (req) => req.ip });
async function optionalUser(req) {
  const h = String(req.headers.authorization || '');
  const token = h.startsWith('Bearer ') ? h.slice(7).trim() : '';
  if (!token || !supabaseAdmin) return null;
  const known = sessions.get(token);
  if (known) return known;
  try { const { data } = await supabaseAdmin.auth.getUser(token); if (data?.user?.id) { sessions.set(token, data.user.id, ops.tokenExp(token)); return data.user.id; } } catch (_e) { /* anonymous */ }
  return null;
}
app.post('/api/telemetry', telemetryLimiter, async (req, res) => {
  if (!supabaseAdmin) return res.status(204).end();
  try {
    const userId = await optionalUser(req);
    const errors = ops.cleanErrors(req.body && req.body.errors, { userId, agent: req.headers['user-agent'] });
    let householdId = null;
    if (userId && Array.isArray(req.body && req.body.events) && req.body.events.length) {
      const { data: m } = await supabaseAdmin.from('memberships').select('household_id').eq('user_id', userId).limit(1);
      householdId = m && m[0] ? m[0].household_id : null;
    }
    const events = ops.cleanEvents(req.body && req.body.events, { userId, householdId });
    if (errors.length) await supabaseAdmin.from('app_errors').insert(errors);
    if (events.length) await supabaseAdmin.from('app_events').insert(events);
  } catch (err) { console.error('telemetry failed:', err.message); }
  return res.status(204).end();
});
// "Still here": once a minute from each open app, for the owner's live count.
const presence = ops.presenceStore();
// Minutes in the app (usage_minutes), saved every 5 minutes; a failed save
// keeps them for the next try.
const usageMeter = ops.usageMeter();
async function saveUsage() {
  if (!supabaseAdmin) return;
  const rows = usageMeter.drain();
  if (!rows.length) return;
  const { error } = await supabaseAdmin.rpc('usage_add', { p_rows: rows });
  if (error) { usageMeter.putBack(rows); console.error('usage save failed:', error.message); }
}
setInterval(() => { saveUsage().catch(() => {}); }, 5 * 60000).unref();
// A deploy stops the server: the last minutes are saved first (a few seconds at most).
process.once('SIGTERM', () => { Promise.race([saveUsage().catch(() => {}), new Promise((ok) => setTimeout(ok, 4000))]).then(() => process.exit(0)); });
const presenceLimiter = rateLimit({ windowMs: 60 * 1000, max: 10, standardHeaders: true, legacyHeaders: false, keyGenerator: (req) => req.ip });
app.post('/api/presence', presenceLimiter, async (req, res) => {
  const b = req.body || {};
  const key = String(b.v || '').slice(0, 40);
  if (/^[\w-]{8,40}$/.test(key)) {
    const userId = await optionalUser(req).catch(() => null);
    presence.beat({ key, userId, screen: String(b.screen || ''), device: b.device, installed: b.installed });
    usageMeter.count(userId);
  }
  return res.status(204).end();
});

// Failures on the server are kept too.
async function reportServerError(err, path) {
  try {
    if (supabaseAdmin) await supabaseAdmin.from('app_errors').insert({ source: 'server', message: String((err && err.message) || err).slice(0, 500), detail: String((err && err.stack) || '').slice(0, 4000) || null, path: String(path || '').slice(0, 300) || null });
  } catch (_e) { /* nothing more to do */ }
}
process.on('unhandledRejection', (err) => { console.error('unhandledRejection:', err && err.message); reportServerError(err, 'unhandledRejection'); });

// The owner's numbers (ADMIN_EMAILS): active people, who came back, what is
// used, and the week's failures.
// The app's own public mailbox by address; other owners only by a SHA-256
// fingerprint of their email, so no personal address is in the public code.
// ADMIN_EMAILS in the server's settings can name more.
const ADMIN_EMAILS = String(process.env.ADMIN_EMAILS || 'budgetapp2852@gmail.com').toLowerCase().split(',').map((s) => s.trim()).filter(Boolean);
const OWNER_HASHES = ['8ff0b3475c30a05f1ea79f5ef44dfb52fc75db4e5f1b3bb09c06111f902bbd33', '1b7e1165d7b1de7d108a92534c4fabc7795d132f0db4c97c8241efd892b39cda'];
const isOwnerEmail = (email) => ops.isOwnerEmail(email, ADMIN_EMAILS, OWNER_HASHES);
// Requests from users are emailed to the app's own mailbox only, not to the
// owner's personal one (FEEDBACK_TO can name another).
const FEEDBACK_TO = String(process.env.FEEDBACK_TO || ADMIN_EMAILS.find((e) => e.startsWith('budgetapp')) || ADMIN_EMAILS[0] || '').toLowerCase().trim();
// The owner's own accounts, by id (asked of the auth server, kept 10 minutes):
// left out of every count on the dashboard. The demo account too (DEMO_EMAIL):
// the owner uses it to show and try the app, which is not anyone's real use.
let ownerIdsCache = { at: 0, ids: [] };
// Whole lists, never cut at 1,000 (see ops.pageAll). Same { data, error }
// shape as a single query, so callers stay as they were.
const allRows = (build) => ops.pageAll(async (from, to) => {
  const { data, error } = await build().range(from, to);
  if (error) throw error;
  return data || [];
}).then((data) => ({ data, error: null }), (error) => ({ data: null, error }));
const listAllUsers = () => ops.pageAll(async (_from, _to, page) => {
  const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page, perPage: 1000 });
  if (error) throw error;
  return (data && data.users) || [];
}).then((users) => ({ data: { users }, error: null }), (error) => ({ data: null, error }));
async function ownerIds(allUsers) {
  if (allUsers) {
    ownerIdsCache = { at: Date.now(), ids: allUsers.filter((u) => isOwnerEmail(u.email) || isDemoEmail(u.email)).map((u) => u.id), real: allUsers.filter((u) => isOwnerEmail(u.email)).map((u) => u.id) };
  } else if (Date.now() - ownerIdsCache.at > 10 * 60 * 1000 && supabaseAdmin) {
    const { data } = await listAllUsers();
    return ownerIds((data && data.users) || []);
  }
  return ownerIdsCache.ids;
}
// Salt for the per-person labels, so they cannot be matched to ids elsewhere.
const ADMIN_SALT = process.env.ADMIN_SALT || VAPID_PRIVATE_KEY || 'budget';
// Who each person is for the owner: the name they gave in the app (or at
// sign-up), their household and how much data it has. Emails stay here.
async function peopleInfo(all) {
  const [{ data: members }, { data: spans }] = await Promise.all([
    allRows(() => supabaseAdmin.from('memberships').select('user_id,household_id,display_name,created_at').order('created_at', { ascending: true })),
    supabaseAdmin.rpc('ops_tx_span')
  ]);
  const first = new Map();
  for (const m of members || []) if (!first.has(m.user_id)) first.set(m.user_id, m);
  const span = new Map((spans || []).map((x) => [x.household_id, { n: Number(x.n) || 0, months: Number(x.months) || 0 }]));
  const info = new Map();
  for (const u of all) {
    const m = first.get(u.id);
    const meta = u.user_metadata || {};
    const name = String((m && m.display_name) || meta.display_name || meta.full_name || meta.name || '').trim().slice(0, 40);
    const sp = (m && span.get(m.household_id)) || { n: 0, months: 0 };
    info.set(u.id, { name, inHousehold: !!m, txCount: sp.n, months: sp.months, label: ops.alias(u.id, ADMIN_SALT) });
  }
  return info;
}
app.get('/api/admin/stats', requireAuth, async (req, res) => {
  try {
    // Asked of the auth server each time (not the session memory): the
    // official account only, with its email confirmed.
    if (!(await isAdmin(req.authUserId))) return res.status(403).json({ error: 'not allowed' });
    const since = new Date(Date.now() - 60 * 86400000).toISOString();
    const month = new Date(Date.now() - 30 * 86400000).toISOString();
    const [ev, er, calls, people, used] = await Promise.all([
      allRows(() => supabaseAdmin.from('app_events').select('user_id,name,at').gte('at', since).order('at', { ascending: false })),
      supabaseAdmin.from('app_errors').select('message,path,at,source').gte('at', new Date(Date.now() - 7 * 86400000).toISOString()).order('at', { ascending: false }).limit(2000),
      allRows(() => supabaseAdmin.from('ai_calls').select('user_id,provider,model,input_tokens,output_tokens,at').gte('at', month).order('at')),
      // Ids, sign-up dates and names reach the dashboard; an email only on request.
      listAllUsers(),
      // Saved minutes in the app (a missing table only means none yet).
      allRows(() => supabaseAdmin.from('usage_minutes').select('user_id,day,minutes').gte('day', month.slice(0, 10)).order('day')).then((r) => r, () => ({ data: [] }))
    ]);
    const all = (people.data && people.data.users) || [];
    // The owner's own accounts (by id; the emails stay here) are left out of
    // every number: the dashboard is about the others. AI cost stays whole
    // (it is what is paid), with the owner's part given apart.
    const owners = await ownerIds(all);
    const others = (id) => !owners.includes(id);
    const signedUp = all.filter((u) => others(u.id)).map((u) => ({ id: u.id, created_at: u.created_at }));
    const events = (ev.data || []).filter((e) => others(e.user_id));
    const per = ops.perUser({ users: signedUp, events, calls: calls.data || [], salt: ADMIN_SALT, owners });
    // Each person's name and how they are doing (by their label; no ids or emails leave).
    const info = await peopleInfo(all.filter((u) => others(u.id)));
    // Shares and friends who joined, per person (by label) and in total.
    const { data: refs } = await allRows(() => supabaseAdmin.from('referrals').select('ref_code').order('user_id'));
    const sh = ops.shareStats({ users: all, events: ev.data || [], referrals: refs || [], salt: ADMIN_SALT, owners });
    const shareByLabel = new Map(all.filter((u) => others(u.id)).map((u) => [ops.alias(u.id, ADMIN_SALT), sh.byUser.get(u.id)]));
    const byLabel = new Map([...info.values()].map((x) => [x.label, x]));
    const costs = per.users.map((u) => u.cost).filter((c) => c > 0).sort((a, b) => a - b);
    const medianCost = costs.length ? costs[Math.floor(costs.length / 2)] : 0;
    // Minutes in the app (30 days): saved ones, today's not saved yet, and an
    // estimate from actions for the days before saving started.
    const use = ops.usage({ rows: [...((used && used.data) || []), ...usageMeter.pending()], events, days: 30, exclude: owners });
    const minutesByLabel = new Map([...use.byUser].map(([id, m]) => [ops.alias(id, ADMIN_SALT), m]));
    per.users = per.users.map((u) => {
      const x = byLabel.get(u.who) || {};
      const z = shareByLabel.get(u.who) || { shares: 0, friends: 0 };
      return { ...u, minutes: minutesByLabel.get(u.who) || 0, name: x.name || '', shares: z.shares, friends: z.friends, health: ops.healthOf({ ...x, joined: u.joined, lastSeen: u.lastSeen, imports: u.imports, importFails: u.importFails, asked: u.asked, cost: u.cost, medianCost }) };
    });
    let members = supabaseAdmin.from('memberships').select('user_id', { count: 'exact', head: true });
    if (owners.length) members = members.not('user_id', 'in', '(' + owners.join(',') + ')');
    // Before the ops_funnel_exclude migration the function takes only the date.
    const funnelOf = async () => {
      const r = await supabaseAdmin.rpc('ops_funnel', { p_since: month, p_exclude: owners });
      return r.error ? supabaseAdmin.rpc('ops_funnel', { p_since: month }) : r;
    };
    const [{ count: memberCount }, { data: funnel }] = await Promise.all([members, funnelOf()]);
    return res.json({
      ...ops.stats({ events, errors: er.data || [] }), members: memberCount || 0, signedUp: signedUp.length, ...per,
      live: presence.snapshot(Date.now(), owners), funnel: funnel || null, sharing: sh.totals, daily: ops.daily({ events, calls: calls.data || [], days: 30 }),
      cohorts: ops.cohorts({ users: signedUp, info, events }), upload: ops.uploadFunnel(events), usage: { since: use.since, byDay: use.byDay },
      feed: insights.feed({ events, users: signedUp, nameOf: (id) => String((info.get(id) || {}).name || '').split(' ')[0] })
    });
  } catch (err) {
    console.error('admin stats failed:', err.message);
    return res.status(500).json({ error: 'failed' });
  }
});

// A question about the numbers, answered by the AI. Only totals are sent
// (insights.askFacts keeps counts and drops names, labels and emails).
app.post('/api/admin/ask', requireAuth, async (req, res) => {
  try {
    if (!(await isAdmin(req.authUserId))) return res.status(403).json({ error: 'not allowed' });
    const prompt = insights.askPrompt(req.body && req.body.q, insights.askFacts(req.body && req.body.stats));
    if (!prompt) return res.status(400).json({ error: 'כתבו שאלה.' });
    const ai = await generateWithFallback({ prompt, text: '', maxTokens: 700, effort: 'low' });
    const answer = String(ai.output || '').trim().slice(0, 2000);
    if (!answer) return res.status(502).json({ error: 'לא התקבלה תשובה. נסו שוב.' });
    return res.json({ answer });
  } catch (err) {
    console.error('admin ask failed:', err.message);
    return res.status(502).json({ error: 'לא התקבלה תשובה. נסו שוב.' });
  }
});

// The shopping tab's full version (the price comparison, the advisor's list,
// receipts): for now the owner, and whoever shares a household with him (his
// partner). Not the demo account's household.
async function shopAllowed(userId) {
  if (!supabaseAdmin || !userId) return false;
  if (await isAdmin(userId)) return true;
  await ownerIds();
  const owners = ownerIdsCache.real || [];
  if (!owners.length) return false;
  const { data: mine } = await supabaseAdmin.from('memberships').select('household_id').eq('user_id', userId);
  const hids = (mine || []).map((m) => m.household_id);
  if (!hids.length) return false;
  const { data: shared } = await supabaseAdmin.from('memberships').select('user_id').in('household_id', hids).in('user_id', owners).limit(1);
  return !!(shared && shared.length);
}
app.get('/api/shop/access', requireAuth, async (req, res) => {
  try { return res.json({ shop: await shopAllowed(req.authUserId) }); } catch (_e) { return res.json({ shop: false }); }
});

// The owner's accounts only (ADMIN_EMAILS), with the email confirmed; asked
// of the auth server every time, not taken from the session memory.
async function isAdmin(userId) {
  if (!supabaseAdmin || !userId) return false;
  const { data } = await supabaseAdmin.auth.admin.getUserById(userId);
  const u = data && data.user;
  return !!(u && u.email_confirmed_at && isOwnerEmail(u.email));
}

// Who opened the app today (Israel time), what they did, AI use and errors,
// with each one's name and how they are doing. The owner's accounts are left out.
async function todayItems() {
  const since = new Date(Date.now() - 30 * 3600 * 1000).toISOString();
    const [ev, calls, er, people] = await Promise.all([
      allRows(() => supabaseAdmin.from('app_events').select('user_id,name,at').gte('at', since).order('at')),
      allRows(() => supabaseAdmin.from('ai_calls').select('user_id,provider,model,input_tokens,output_tokens,at').gte('at', since).order('at')),
      allRows(() => supabaseAdmin.from('app_errors').select('user_id,at').gte('at', since).order('at')),
      listAllUsers()
    ]);
    const all = (people.data && people.data.users) || [];
    const owners = await ownerIds(all);
    const others = all.filter((u) => !owners.includes(u.id));
    const rows = ops.todayRows({ users: others, events: (ev.data || []).filter((e) => !owners.includes(e.user_id)), calls: calls.data || [], errors: er.data || [] });
    const info = await peopleInfo(others);
    const seen = new Map(others.map((u) => [u.id, u]));
    const items = rows.filter((r) => seen.has(r.id)).map((r) => {
      const x = info.get(r.id) || {};
      return { ...r, id: undefined, who: x.label, name: x.name || '', health: ops.healthOf({ ...x, joined: seen.get(r.id).created_at, lastSeen: new Date().toISOString(), imports: r.imports, importFails: r.importFails, asked: r.asked }) };
    });
    return { day: ops.israelDay(), items };
}
app.get('/api/admin/today', requireAuth, async (req, res) => {
  try {
    if (!(await isAdmin(req.authUserId))) return res.status(403).json({ error: 'not allowed' });
    return res.json(await todayItems());
  } catch (err) {
    console.error('admin today failed:', err.message);
    return res.status(500).json({ error: 'failed' });
  }
});
// Which supermarket price sites answer this server (some block visitors
// from abroad). Owner only; a few public pages, nothing is stored.
const prices = require('./server/prices');
const kosherOpen = require('./server/kosherOpen');
const kashrut = require('./server/kashrut');
app.get('/api/admin/prices/reach', requireAuth, async (req, res) => {
  try {
    if (!(await isAdmin(req.authUserId))) return res.status(403).json({ error: 'not allowed' });
    return res.json({ at: new Date().toISOString(), sites: await prices.probeAll(priceFetch) });
  } catch (err) {
    console.error('price reach failed:', err.message);
    return res.status(500).json({ error: 'failed' });
  }
});
// The outside price service (Apify): what it asks for and costs, then one
// small run. Owner only; the key never leaves the server; nothing is stored.
const APIFY_TOKEN = process.env.APIFY_TOKEN || '';
app.get('/api/admin/prices/service', requireAuth, async (req, res) => {
  try {
    if (!(await isAdmin(req.authUserId))) return res.status(403).json({ error: 'not allowed' });
    if (!APIFY_TOKEN) return res.status(503).json({ error: 'המפתח של Apify לא מוגדר בשרת (APIFY_TOKEN).' });
    return res.json(await prices.apifyAbout(fetch, APIFY_TOKEN));
  } catch (err) {
    console.error('price service info failed:', err.message);
    return res.status(502).json({ error: String(err.message).slice(0, 200) });
  }
});
app.post('/api/admin/prices/sample', requireAuth, async (req, res) => {
  try {
    if (!(await isAdmin(req.authUserId))) return res.status(403).json({ error: 'not allowed' });
    if (!APIFY_TOKEN) return res.status(503).json({ error: 'המפתח של Apify לא מוגדר בשרת (APIFY_TOKEN).' });
    const input = req.body && req.body.input && typeof req.body.input === 'object' && !Array.isArray(req.body.input) ? req.body.input : null;
    if (input && JSON.stringify(input).length > 2000) return res.status(400).json({ error: 'bad request' });
    const used = input || prices.SAMPLE_INPUT;
    return res.json({ input: used, ...(await prices.apifyStart(fetch, APIFY_TOKEN, used)) });
  } catch (err) {
    console.error('price service sample failed:', err.message);
    return res.status(502).json({ error: String(err.message).slice(0, 200) });
  }
});
app.get('/api/admin/prices/sample/:runId', requireAuth, async (req, res) => {
  try {
    if (!(await isAdmin(req.authUserId))) return res.status(403).json({ error: 'not allowed' });
    if (!APIFY_TOKEN) return res.status(503).json({ error: 'המפתח של Apify לא מוגדר בשרת (APIFY_TOKEN).' });
    return res.json(await prices.apifyCheck(fetch, APIFY_TOKEN, req.params.runId));
  } catch (err) {
    console.error('price service check failed:', err.message);
    return res.status(502).json({ error: String(err.message).slice(0, 200) });
  }
});

// ═══ prices for families: our catalog first, the service only for what is missing ═══
// A search is matched in our own catalog (price_search in the database, from
// the app). Only items with nothing there are asked of the service, at most
// 15 at a time, each at most once a week, a few runs per household a day and
// a cap for the whole app, because every run costs money.
const priceRuns = new Map(); // runId -> { hid, at, queries }
const priceAsked = new Map(); // query -> time asked
const priceDay = { day: '', all: 0, byHid: new Map() };
// Limits, changeable in the server settings (Render) without a code change.
const PRICE_RUNS_PER_HOUSEHOLD = Number(process.env.PRICE_RUNS_PER_HOUSEHOLD) || 6;
const PRICES_OPEN = process.env.PRICES_OPEN === '1';
const PRICE_RUNS_PER_DAY = Number(process.env.PRICE_RUNS_PER_DAY) || 40;
function takePriceRun(hid) {
  const d = israelToday();
  if (priceDay.day !== d) { priceDay.day = d; priceDay.all = 0; priceDay.byHid = new Map(); }
  const mine = priceDay.byHid.get(hid) || 0;
  if (mine >= PRICE_RUNS_PER_HOUSEHOLD || priceDay.all >= PRICE_RUNS_PER_DAY) return false;
  priceDay.byHid.set(hid, mine + 1);
  priceDay.all++;
  return true;
}
// What families looked for and the catalog lacked, counted.
async function wantPrices(queries) {
  if (!queries.length) return;
  const { data } = await supabaseAdmin.from('price_wanted').select('query,asked').in('query', queries);
  const had = new Map((data || []).map((r) => [r.query, r.asked]));
  const at = new Date().toISOString();
  await supabaseAdmin.from('price_wanted').upsert(queries.map((query) => ({ query, asked: (had.get(query) || 0) + 1, last_at: at })), { onConflict: 'query' });
}
async function saveCatalog(items) {
  const { products, offers } = prices.catalogRows(items);
  for (let i = 0; i < products.length; i += 500) {
    const { error } = await supabaseAdmin.from('price_products').upsert(products.slice(i, i + 500), { onConflict: 'barcode' });
    if (error) throw error;
  }
  for (let i = 0; i < offers.length; i += 500) {
    const { error } = await supabaseAdmin.from('price_offers').upsert(offers.slice(i, i + 500), { onConflict: 'barcode,chain' });
    if (error) throw error;
  }
  // A chain's loose produce is now kept under its own codes
  // (server/chainCode.js): its prices under the shared code, where another
  // chain's name stood for them, are not its prices any more.
  for (const chain of new Set(offers.map((o) => o.chain))) {
    await Promise.resolve(supabaseAdmin.from('price_offers').delete().eq('chain', chain).like('barcode', '7290000000___')).catch(() => {});
  }
  return { products: products.length, offers: offers.length };
}
app.post('/api/prices/fetch', requireAuth, async (req, res) => {
  try {
    if (!supabaseAdmin) return res.status(503).json({ error: 'not configured' });
    if (!APIFY_TOKEN) return res.status(503).json({ error: 'השוואת המחירים עוד לא פעילה.' });
    const hid = String((req.body && req.body.hid) || '');
    if (!(await isHouseholdMember(req.authUserId, hid))) return res.status(403).json({ error: 'not allowed' });
    // While the catalog grows ("בקרוב" for everyone else), only the owner searches.
    if (!PRICES_OPEN && !(await shopAllowed(req.authUserId))) return res.status(403).json({ error: 'השוואת המחירים עוד לא פתוחה. בקרוב!' });
    // Families never wait for the price service: what our catalog does not
    // have yet is written down, and the owner's next load brings it in.
    if (!(await isAdmin(req.authUserId))) {
      const want = prices.fetchInput(req.body.queries, { max: 30 });
      if (want) await wantPrices(want.productQueries).catch((e) => console.error('price wanted failed:', e.message));
      return res.json({ runId: null, asked: 0, queued: want ? want.productQueries.length : 0 });
    }
    const week = Date.now() - 7 * 86400000;
    const fresh = (Array.isArray(req.body.queries) ? req.body.queries : []).filter((q) => !(priceAsked.get(String(q).trim()) > week));
    const input = prices.fetchInput(fresh);
    if (!input) return res.json({ runId: null, asked: 0 });
    if (!takePriceRun(hid)) return res.status(429).json({ error: 'הגעתם למספר החיפושים החדשים להיום. מחר נמשיך, ומה שכבר נמצא זמין.' });
    const run = await prices.apifyStart(fetch, APIFY_TOKEN, input);
    input.productQueries.forEach((q) => priceAsked.set(q, Date.now()));
    priceRuns.set(run.runId, { hid, at: Date.now(), queries: input.productQueries });
    return res.json({ runId: run.runId, asked: input.productQueries.length });
  } catch (err) {
    console.error('price fetch failed:', err.message);
    return res.status(502).json({ error: 'לא הצלחנו לחפש מחירים כרגע. נסו שוב בעוד כמה דקות.' });
  }
});
app.get('/api/prices/fetch/:runId', requireAuth, async (req, res) => {
  try {
    const job = priceRuns.get(String(req.params.runId));
    if (!job || !(await isHouseholdMember(req.authUserId, job.hid))) return res.status(404).json({ error: 'not found' });
    if (job.result) return res.json(job.result);
    const r = await prices.apifyItems(fetch, APIFY_TOKEN, req.params.runId);
    if (!r.done) return res.json({ done: false, status: r.status });
    const saved = r.status === 'SUCCEEDED' ? await saveCatalog(r.items) : { products: 0, offers: 0 };
    job.result = { done: true, status: r.status, ...saved };
    return res.json(job.result);
  } catch (err) {
    console.error('price fetch check failed:', err.message);
    return res.status(502).json({ error: 'לא הצלחנו לבדוק. נסו שוב.' });
  }
});

// The owner: load the catalog on the server, part by part (what most
// families buy, then what families looked for and did not find). It goes on
// when the owner closes the screen; the screen shows where it is.
const seedJob = { running: false, part: 0, parts: 0, added: 0, cost: 0, error: null, startedAt: null, endedAt: null };
// One run of the price service, waited on (up to about 16 minutes).
async function runAndWait(input) {
  if (!input) return { status: 'EMPTY', items: [] };
  const run = await prices.apifyStart(fetch, APIFY_TOKEN, input, { seconds: 900 });
  let r = { done: false };
  for (let t = 0; t < 100 && !r.done; t++) {
    await new Promise((ok) => setTimeout(ok, 10000));
    r = await prices.apifyItems(fetch, APIFY_TOKEN, run.runId).catch(() => ({ done: false }));
  }
  seedJob.cost += Number(r.cost) || 0;
  return r.done ? r : { status: 'TIMED-OUT', items: [] };
}
const pricefiles = require('./server/pricefiles');
const promos = require('./server/promos');
// A branch's deals (the chain's official deals file, from the branch whose
// prices were just read), saved over the branch's deals from before.
// sid '' is the branch of the chain's general prices. Before the deals table
// is in the database, nothing is saved (and nothing else stops).
//   saveAs: the key the deals are kept under (a chain's online shop is read
//   from the chain's site but compared as "<chain>-online").
async function savePromos(chainKey, storeId, priceRows, sid = '', saveAs = null) {
  const chain = pricefiles.CHAINS.find((c) => c.key === chainKey);
  const key = saveAs || chainKey;
  if (!chain || !storeId || !priceRows || !priceRows.length) return 0;
  const regular = new Map();
  for (const r of priceRows) if (!regular.has(r.barcode) || r.price < regular.get(r.barcode)) regular.set(r.barcode, r.price);
  const rows = promos.promoRows(promos.parsePromoFile(await pricefiles.storePromos(priceFetch, chain, storeId), chain.key), regular);
  const at = new Date().toISOString();
  const { error } = await supabaseAdmin.from('price_promos').delete().eq('chain', key).eq('store_id', sid);
  if (error) throw new Error('save: ' + error.message);
  const out = rows.map((r) => ({ ...r, chain: key, store_id: sid, seen_at: at }));
  for (let i = 0; i < out.length; i += 1000) {
    const { error: e } = await supabaseAdmin.from('price_promos').insert(out.slice(i, i + 1000));
    if (e) throw new Error('save: ' + e.message);
  }
  return out.length;
}
// A step of the load that failed. A price site that did not answer goes to
// the hosting log only: it is tried again, and the day's last try writes down
// what is still missing (reportLoad). A failure of ours to save is written
// down at once.
const loadReport = require('./server/loadReport');
const stepFailed = (what, reason) => (/^save:/.test(reason) ? console.error : console.warn)(what + ':', reason);
// What is still missing after the day's tries, into the failures list.
// Returns the record with it marked, so it is written once.
//   startedAt: when the record's load began (the record before it says since
//   when each failure goes on).
async function reportLoad(chains, startedAt) {
  const shared = pricefiles.CERBERUS.map((c) => c.key);
  const { data: before } = await supabaseAdmin.from('price_load_runs').select('chains').lt('started_at', startedAt).order('started_at', { ascending: false }).limit(1).maybeSingle();
  chains = loadReport.withDays(chains, before && before.chains);
  for (const line of loadReport.reportLines(chains, shared)) console.error(line);
  const { data, error } = await allRows(() => supabaseAdmin.from('price_stores').select('chain,store_id,seen_at').order('chain').order('store_id'));
  // (Not for a chain whose prices failed too: that is the same failure.)
  const down = new Set(chains.filter((c) => c && c.error).map((c) => c.key));
  if (!error && data) for (const k of loadReport.staleLists(data, pricefiles.CHAINS.map((c) => c.key).filter((x) => !down.has(x)), { weekly: true })) console.error('prices: the branch list of ' + k + ' was not read for a week');
  return loadReport.markReported(chains);
}
const online =require('./server/online');
const loadResume = require('./server/loadResume');
// A chain's online shop: its online warehouse's full price file (the first
// that has a real catalog), kept as "<chain>-online" with its own deals.
async function loadOnline(key, storeIds) {
  const chain = pricefiles.CHAINS.find((c) => c.key === key);
  const okey = online.onlineKey(key);
  const name = online.onlineName(chain ? chain.name : key);
  if (!chain) return { key: okey, name, count: 0, error: 'no chain' };
  // The fullest of its online warehouses (a chain with several regional ones:
  // Shuk Ha'ir's first had 2,900 products, another 4,400).
  let last = 'no file';
  let best = null;
  for (const sid of storeIds.slice(0, 8)) {
    try {
      const rows = await pricefiles.storePrices(priceFetch, chain, sid);
      if (rows.length < 200) { last = 'small (' + rows.length + ')'; continue; }
      if (!best || rows.length > best.rows.length) best = { sid, rows };
    } catch (e) { last = loadRetry.why(e).slice(0, 90); }
  }
  if (!best) return { key: okey, name, count: 0, error: last, online: true };
  try {
    await saveCatalog(online.asOnline(best.rows, chain));
  } catch (e) { return { key: okey, name, count: 0, error: 'save: ' + String(e.message || e).slice(0, 60), online: true }; }
  const deals = await dealsOf(key, best.sid, best.rows, okey);
  console.log('prices:', okey, best.rows.length, 'ok');
  return { key: okey, name, count: best.rows.length, error: null, ...deals, online: true };
}
// A chain's deals, for the load's record: how many, or null and why not
// (`dealsError`), with the branch they come from, so that they can be read
// again later without reading the prices again.
async function dealsOf(chainKey, storeId, rows, saveAs = null) {
  const sid = storeId ? String(storeId) : null;
  try { return { deals: await savePromos(chainKey, storeId, rows, '', saveAs), storeId: sid }; } catch (e) {
    const dealsError = loadRetry.why(e).slice(0, 90);
    stepFailed('deals ' + (saveAs || chainKey), dealsError);
    return { deals: null, dealsError, storeId: sid };
  }
}
// What a chain lost while its prices were read: its deals, or its online
// shop. Read again (server/loadRetry.js); the record comes back updated.
const retryParts = (done, onlineMap, hooks = {}) => loadRetry.retryParts(done, {
  ...hooks,
  loadOnline: async (c) => { const key = online.baseKey(c.key); return onlineMap[key] ? loadOnline(key, onlineMap[key]) : null; },
  loadDeals: async (c) => {
    // The regular prices, as just saved.
    const { data } = await allRows(() => supabaseAdmin.from('price_offers').select('barcode,price').eq('chain', c.key).order('barcode'));
    const rows = (data || []).map((x) => ({ barcode: x.barcode, price: Number(x.price) }));
    return rows.length ? dealsOf(online.baseKey(c.key), c.storeId, rows, c.online ? c.key : null) : null;
  }
});
// The free load: each chain's own full price file (the transparency law),
// one chain at a time (one file in memory at a time), saved by barcode.
const RETRY_WAIT_MS = Number(process.env.PRICE_RETRY_WAIT_MS || 180000);
const LATE_RETRY_MS = Number(process.env.PRICE_LATE_RETRY_MS || 90 * 60000);
// The load keeps its record as it goes (server/loadResume.js): which chains
// are done, and a note that it is still running. A server that restarts in the
// middle (a deploy) goes on from the next chain (resumeFreeLoad, at start).
//   resume: { id, startedAt, chains, resumes } of a record to go on with.
async function runFreeLoad(resume = null) {
  const startedAt = resume ? resume.startedAt : new Date().toISOString();
  const resumes = resume ? resume.resumes : 0;
  const chainsDone = resume ? (resume.chains || []).filter(Boolean) : [];
  Object.assign(seedJob, { running: true, part: 0, parts: pricefiles.CHAINS.length, added: loadResume.addedOf(chainsDone), cost: 0, error: null, startedAt, endedAt: null, free: true, chainsDone, resumed: resumes });
  let runId = resume ? resume.id : null;
  if (!runId) {
    // Yesterday's failures that no one wrote down (its last try did not run).
    try {
      const { data: before } = await supabaseAdmin.from('price_load_runs').select('id,started_at,chains').order('started_at', { ascending: false }).limit(1).maybeSingle();
      if (before && Date.now() - Date.parse(before.started_at) < 36 * 3600000 && loadReport.missing(before.chains).length) await supabaseAdmin.from('price_load_runs').update({ chains: await reportLoad(before.chains, before.started_at) }).eq('id', before.id);
    } catch (e) { console.warn('price load report skipped:', e.message); }
    // No table: the load runs as before, and its record is added at the end.
    const made = await Promise.resolve(supabaseAdmin.from('price_load_runs').insert({ started_at: startedAt, ended_at: null, added: 0, error: loadResume.runningMark(0), chains: [] }).select('id').single()).catch(() => ({}));
    runId = made && made.data && made.data.id ? made.data.id : null;
  }
  // The note names the chain being read (seedJob.currentKey): if the server
  // stops while reading it, the next start does not read it first again.
  const note = () => loadResume.runningMark(resumes, Date.now(), seedJob.currentKey);
  const save = () => (runId ? Promise.resolve(supabaseAdmin.from('price_load_runs').update({ added: seedJob.added, error: note(), chains: seedJob.chainsDone }).eq('id', runId)).then(() => {}, () => {}) : Promise.resolve());
  const reading = (k) => { seedJob.currentKey = k; return runId ? Promise.resolve(supabaseAdmin.from('price_load_runs').update({ error: note() }).eq('id', runId)).then(() => {}, () => {}) : Promise.resolve(); };
  // Alive every minute, also through the long waits before a retry.
  const beat = runId ? setInterval(() => { Promise.resolve(supabaseAdmin.from('price_load_runs').update({ error: note() }).eq('id', runId)).then(() => {}, () => {}); }, loadResume.HEARTBEAT_MS) : null;
  if (beat && beat.unref) beat.unref();
  if (resumes) console.log('prices: going on with the load of ' + startedAt + ' (' + chainsDone.length + ' done, restart ' + resumes + ')');
  try {
    const keys = pricefiles.CHAINS.map((c) => c.key);
    // Each chain's online warehouse (from the branch lists): not taken as its
    // shop branch, and read as "<chain> אונליין", a chain of its own.
    const { data: storeNames } = await allRows(() => supabaseAdmin.from('price_stores').select('chain,store_id,name').order('chain').order('store_id'));
    const onlineMap = online.onlineStores(storeNames || []);
    const steps = loadResume.pendingSteps(keys, seedJob.chainsDone, onlineMap, online.onlineKey);
    seedJob.part = keys.length - steps.length;
    // Each chain is saved as soon as it is read, and let go: holding every
    // chain's file until the end ran the server out of memory at night,
    // and then nothing was saved.
    for (const step of steps) {
      const key = step.key;
      seedJob.part++;
      seedJob.current = (pricefiles.CHAINS.find((c) => c.key === key) || {}).name || key;
      // Done before the restart, all but its online shop.
      if (!step.chain) { await reading(online.onlineKey(key)); seedJob.chainsDone.push(await loadOnline(key, onlineMap[key])); await save(); continue; }
      await reading(key);
      let [r] = await pricefiles.allChains(priceFetch, { only: [key], avoid: onlineMap });
      // A chain that failed (a site busy for a moment) is asked once more.
      if (r.error) { await new Promise((ok) => setTimeout(ok, 5000)); [r] = await pricefiles.allChains(priceFetch, { only: [key], avoid: onlineMap }); }
      let error = r.error || null;
      if (r.rows.length) await saveCatalog(r.rows).catch((e) => { error = 'save: ' + String(e.message || e).slice(0, 60); });
      seedJob.added += error ? 0 : r.count;
      // The same branch's deals; a chain whose deals fail keeps its prices.
      const deals = !error && r.rows.length ? await dealsOf(r.key, r.storeId, r.rows) : { deals: null };
      const entry = { key: r.key, name: r.name, count: r.count, error, ...deals };
      seedJob.chainsDone.push(entry);
      console.log('prices:', r.key, r.count, error || 'ok');
      await save();
      // Its online shop, when it has one: a price of its own.
      if (step.online) { await reading(online.onlineKey(key)); seedJob.chainsDone.push(loadRetry.noteChainFailed(await loadOnline(key, onlineMap[key]), entry)); await save(); }
    }
    seedJob.currentKey = null;
    // A site that did not answer at all (a few minutes down at night), or had
    // no files yet, gets more tries at the end. A site that refuses us (403)
    // would only fail again.
    // Twice: a few minutes later, and once more an hour and a half later
    // (after Shabbat, Osher Ad had no files yet at 3:30 in the morning).
    // (A load picked up after a restart skips a round it already did.)
    for (const wait of [RETRY_WAIT_MS, LATE_RETRY_MS]) {
      const again = prices.retryLater(seedJob.chainsDone.filter((c) => !c.retriedLate && (wait === LATE_RETRY_MS || !c.retried)));
      const late = wait === LATE_RETRY_MS;
      // (Deals and online shops alone are not worth the long wait: the
      // morning try reads them.)
      const parts = !late && (loadRetry.dealsRetry(seedJob.chainsDone).length > 0 || loadRetry.onlineRetry(seedJob.chainsDone).length > 0);
      if (!again.length && !parts) break;
      await new Promise((ok) => setTimeout(ok, wait));
      for (const key of again) {
        seedJob.current = (pricefiles.CHAINS.find((c) => c.key === key) || {}).name || key;
        await reading(key);
        const [r] = await pricefiles.allChains(priceFetch, { only: [key], avoid: onlineMap });
        // Failed again: said so, so the morning check knows it was tried.
        if (r.error || !r.rows.length) { const at = seedJob.chainsDone.findIndex((c) => c.key === key); if (at >= 0) seedJob.chainsDone[at] = { ...seedJob.chainsDone[at], retried: true, retriedLate: late, error: loadRetry.bare(r.error || 'no rows') + (late ? ' (גם בניסיון השני והשלישי)' : ' (גם בניסיון הנוסף)') }; await save(); continue; }
        let error = null;
        await saveCatalog(r.rows).catch((e) => { error = 'save: ' + String(e.message || e).slice(0, 60); });
        const deals = error ? { deals: null } : await dealsOf(r.key, r.storeId, r.rows);
        const at = seedJob.chainsDone.findIndex((c) => c.key === key);
        seedJob.chainsDone[at] = { key: r.key, name: r.name, count: r.count, error, ...deals, retried: true, retriedLate: late };
        if (!error) seedJob.added += r.count;
        console.log('prices (again):', r.key, r.count, error || 'ok');
        await save();
      }
      // Then what chains lost beside their prices: deals, online shops.
      seedJob.chainsDone = await retryParts(seedJob.chainsDone, onlineMap, { reading, onEach: async (list) => { seedJob.chainsDone = list; await save(); } });
    }
    await reading(null);
    // Every chain's branches, then the branches families live near (their
    // chain's prices read back from the catalog).
    await saveStores().catch((e) => console.error('stores failed:', e.message));
    await locateStores().catch((e) => console.error('branch points failed:', e.message));
    await refreshAreas().catch((e) => console.error('areas refresh failed:', e.message));
    // Branches that could not be read join the night's record (the morning
    // try reads them again, and the owner's card shows them).
    const branchFails = await loadLocal(null).catch((e) => { console.error('local prices failed:', e.message); return null; });
    if (branchFails && branchFails.length) { seedJob.chainsDone.push(...branchFails); await save(); }
    // Prices of a chain that left (or a product it stopped selling) older
    // than two weeks are not shown as today's price.
    await supabaseAdmin.from('price_offers').delete().lt('seen_at', new Date(Date.now() - 14 * 86400000).toISOString());
    // Deals that are over, and deals of a branch no longer read (a family
    // moved): not shown as today's.
    await supabaseAdmin.from('price_promos').delete().lt('ends_at', new Date().toISOString()).then(() => {}, () => {});
    await supabaseAdmin.from('price_promos').delete().lt('seen_at', new Date(Date.now() - 3 * 86400000).toISOString()).then(() => {}, () => {});
    // How many of the 500 most common products each chain sells, next to
    // the night before: a file that loaded but lost many products shows on
    // the owner's card. A few seconds, read-only; skipped if it fails.
    await checkCoverage().catch((e) => console.error('coverage check failed:', e.message));
    // New products join the owner's kashrut queue (a few seconds).
    { const k = kashrutApi(); if (k) await k.fill().then((n) => console.log('kashrut queue: +' + n), (e) => console.error('kashrut queue failed:', e.message)); }
  } catch (err) {
    seedJob.error = String(err.message || err).slice(0, 200);
    console.error('free price load failed:', seedJob.error);
  }
  if (beat) clearInterval(beat);
  seedJob.running = false;
  seedJob.current = null;
  seedJob.currentKey = null;
  seedJob.endedAt = new Date().toISOString();
  // Kept, so how each chain did can be read the next morning (no table: skipped).
  const record = { started_at: seedJob.startedAt, ended_at: seedJob.endedAt, added: seedJob.added, error: seedJob.error, chains: seedJob.chainsDone };
  if (runId) await Promise.resolve(supabaseAdmin.from('price_load_runs').update(record).eq('id', runId)).then(() => {}, () => {});
  else await Promise.resolve(supabaseAdmin.from('price_load_runs').insert(record)).then(() => {}, () => {});
}
// When the server starts: a load that a restart stopped in the middle goes on
// from the next chain. Checked a few minutes after start (in a deploy the old
// server still runs for a minute or two next to the new one), and again while
// the old one is still alive.
const RESUME_DELAY_MS = Number(process.env.PRICE_RESUME_DELAY_MS || 5 * 60000);
async function resumeFreeLoad(tries = 8) {
  if (!supabaseAdmin || seedJob.running) return { act: 'none' };
  const { data: run, error } = await supabaseAdmin.from('price_load_runs').select('id,started_at,ended_at,error,chains').order('started_at', { ascending: false }).limit(1).maybeSingle();
  if (error || !run) return { act: 'none' };
  const plan = loadResume.resumePlan(run);
  if (plan.act === 'wait' && tries > 1) {
    const t = setTimeout(() => resumeFreeLoad(tries - 1).catch((e) => console.error('price load resume failed:', e.message)), loadResume.STALE_MS);
    if (t.unref) t.unref();
  }
  if (plan.act === 'close') {
    console.error('prices: the load of ' + run.started_at + ' is not picked up: ' + plan.error);
    await Promise.resolve(supabaseAdmin.from('price_load_runs').update({ ended_at: new Date().toISOString(), error: plan.error, added: loadResume.addedOf(run.chains) }).eq('id', run.id)).then(() => {}, () => {});
  }
  if (plan.act === 'resume') {
    // The chain it stopped on is put down as failed instead of read first.
    const mark = loadResume.readMark(run.error);
    const cur = mark && mark.current;
    const chain = cur ? pricefiles.CHAINS.find((c) => c.key === cur || online.onlineKey(c.key) === cur) : null;
    const name = chain ? (chain.key === cur ? chain.name : online.onlineName(chain.name)) : cur;
    if (cur) console.error('prices: the server stopped while reading ' + cur + '; it is not read first again');
    runFreeLoad({ id: run.id, startedAt: run.started_at, chains: loadResume.skipCrashed(Array.isArray(run.chains) ? run.chains : [], cur, name), resumes: plan.resumes });
  }
  return plan;
}
async function checkCoverage() {
  const { data: cover, error } = await supabaseAdmin.rpc('price_coverage', { p_top: 500 });
  if (error) throw new Error(error.message);
  // The night before: the last load that finished (tonight's own record is
  // already in the table, not finished yet).
  const { data: last } = await supabaseAdmin.from('price_load_runs').select('chains').not('ended_at', 'is', null).order('started_at', { ascending: false }).limit(1).maybeSingle();
  seedJob.chainsDone = prices.withCoverage(seedJob.chainsDone, cover, last && Array.isArray(last.chains) ? last.chains : null, 500);
  const dropped = seedJob.chainsDone.filter((c) => c && c.coverDrop);
  if (dropped.length) console.error('prices: fewer common products at ' + dropped.map((c) => c.key + ' ' + c.coverDrop + ' -> ' + c.cover).join(', '));
}
// In the morning (pg_cron job "prices-morning"): the chains last night's load
// could not read get one more try. Osher Ad had no files yet at 5:15 in the
// morning two nights in a row, and had them by 7:15. The night's record says
// how it went (retriedMorning), for the morning check.
async function runMorningRetry() {
  if (seedJob.running) return { skipped: 'running' };
  const { data: run } = await supabaseAdmin.from('price_load_runs').select('id,started_at,chains').order('started_at', { ascending: false }).limit(1).maybeSingle();
  if (!run || Date.now() - Date.parse(run.started_at) > 12 * 3600000) return { skipped: 'no run' };
  let chains = Array.isArray(run.chains) ? run.chains : [];
  const keys = prices.retryLater(chains);
  // Branches near families that the night could not read (by day their
  // sites answer).
  const branches = prices.branchRetry(chains);
  const parts = loadRetry.dealsRetry(chains).length + loadRetry.onlineRetry(chains).length;
  // Branch lists the night could not read (the last ones are from before it).
  const { data: lists } = await allRows(() => supabaseAdmin.from('price_stores').select('chain,store_id,seen_at').order('chain').order('store_id'));
  const oldLists = lists && lists.length ? loadReport.staleLists(lists, pricefiles.CHAINS.map((c) => c.key), { days: 0.75 }) : [];
  const last = loadReport.isLastTry();
  if (!keys.length && !branches.length && !parts && !oldLists.length && !last) return { retried: [] };
  seedJob.running = true;
  const out = [];
  try {
    const { data: storeNames } = await allRows(() => supabaseAdmin.from('price_stores').select('chain,store_id,name').order('chain').order('store_id'));
    const onlineMap = online.onlineStores(storeNames || []);
    for (const key of keys) {
      const [r] = await pricefiles.allChains(priceFetch, { only: [key], avoid: onlineMap });
      const at = chains.findIndex((c) => c.key === key);
      let entry;
      if (r.error || !r.rows.length) {
        entry = { ...chains[at], retriedMorning: true, error: loadRetry.bare(r.error || 'no rows') + ' (גם בבוקר)' };
      } else {
        let error = null;
        await saveCatalog(r.rows).catch((e) => { error = 'save: ' + String(e.message || e).slice(0, 60); });
        const deals = error ? { deals: null } : await dealsOf(r.key, r.storeId, r.rows);
        entry = { key: r.key, name: r.name, count: r.count, error, ...deals, retried: true, retriedMorning: true };
      }
      if (at >= 0) chains[at] = entry;
      out.push({ key, count: entry.count || 0, error: entry.error || null });
      console.log('prices (morning):', key, entry.count || 0, entry.error || 'ok');
    }
    chains = await retryParts(chains, onlineMap);
    if (branches.length) {
      const still = await loadLocal(null, branches).catch((e) => { console.error('morning branches failed:', e.message); return null; });
      chains = prices.afterBranchRetry(chains, branches, still);
      for (const b of branches) {
        const e = chains.find((c) => c && c.key === 'branch:' + b.chain + '/' + b.store_id);
        out.push({ key: e ? e.key : b.chain + '/' + b.store_id, count: 0, error: e ? e.error || null : null });
        console.log('prices (morning branch):', b.chain + '/' + b.store_id, (e && e.error) || 'ok');
      }
    }
    if (oldLists.length) await saveStores(oldLists);
    if (last) chains = await reportLoad(chains, run.started_at);
    await supabaseAdmin.from('price_load_runs').update({ chains }).eq('id', run.id).then(() => {}, () => {});
  } catch (err) {
    console.error('morning price retry failed:', err.message);
  } finally {
    seedJob.running = false;
  }
  return { retried: out };
}
// ── prices by the family's area ──
const area = require('./server/area');
const geo = require('./server/geo');
// A branch as read for finding the one near a family (with its point on the
// map, once found), and as kept for a family.
const STORE_COLS = 'chain,chain_name,store_id,name,address,city,lat,lon,geo_q,geo_at';
const storeRow = (hid, x) => ({ household_id: hid, chain: x.chain, store_id: x.store_id, chain_name: x.chain_name, name: x.name, address: x.address, city: x.city, km: x.km, kind: x.kind, lat: x.lat == null ? null : x.lat, lon: x.lon == null ? null : x.lon });
// Each branch's point on the map, from its street address (OpenStreetMap,
// one a second; up to 1,500 a night, the rest the next night). Only branch
// addresses are sent.
async function locateStores() {
  const { data: stores } = await allRows(() => supabaseAdmin.from('price_stores').select(STORE_COLS).order('chain').order('store_id'));
  const r = await geo.locateStores((stores || []).filter((s) => !online.isOnline(s.name)), {
    fetchFn: priceFetch,
    townOf: (s) => area.storePlace(s),
    save: async (s, p, q) => {
      const { error } = await supabaseAdmin.from('price_stores').update({ lat: p ? p.lat : null, lon: p ? p.lon : null, geo_q: q, geo_at: new Date().toISOString() }).eq('chain', s.chain).eq('store_id', s.store_id);
      if (error) throw new Error(error.message);
    }
  });
  storesCache = { at: 0, rows: null };
  console.log('branch points:', JSON.stringify(r));
  return r;
}
// Every chain's list of branches, kept for finding the branch near a family.
//   only: these chains' lists (the day's tries read again the ones the night
//   could not), or null for all.
async function saveStores(only = null) {
  for (const c of pricefiles.CHAINS.filter((x) => !only || only.includes(x.key))) {
    try {
      const list = await pricefiles.chainStores(priceFetch, c);
      const at = new Date().toISOString();
      // One row per branch number: a chain that lists a number twice made
      // the whole save fail before (and its branches were never kept).
      const rows = area.uniqueStores(list).map((x) => ({ chain: c.key, chain_name: c.name, store_id: x.store_id, name: x.name, address: x.address, city: x.city, seen_at: at }));
      for (let i = 0; i < rows.length; i += 500) {
        const { error } = await supabaseAdmin.from('price_stores').upsert(rows.slice(i, i + 500), { onConflict: 'chain,store_id' });
        if (error) throw new Error('save: ' + error.message);
      }
    } catch (e) { stepFailed('stores of ' + c.key, loadRetry.why(e)); }
  }
}
// Every family's nearest branches again, after the branch lists changed: a
// chain that opened a branch near them (or a chain added to the app) shows
// without them saving their area again.
async function refreshAreas() {
  const { data: areas } = await supabaseAdmin.from('household_area').select('household_id,city_code,hood,max_km,lat,lon').limit(5000);
  if (!areas || !areas.length) return 0;
  const { data: stores } = await allRows(() => supabaseAdmin.from('price_stores').select(STORE_COLS).order('chain').order('store_id'));
  let n = 0;
  for (const a of areas) {
    const near = area.nearestStores(stores || [], { code: a.city_code, hood: a.hood, lat: a.lat, lon: a.lon }, { maxKm: area.reachKm(a.max_km) });
    // No branch near any more (a chain closed one): the old ones go too, so
    // a far branch is never compared as if it were near.
    await supabaseAdmin.from('household_stores').delete().eq('household_id', a.household_id);
    if (!near.length) { n++; continue; }
    await supabaseAdmin.from('household_stores').insert(near.map((x) => storeRow(a.household_id, x)));
    n++;
  }
  return n;
}
// The prices at the branches families live near: kept only where a branch
// differs from its chain's general price (so the catalog stays small).
// `rows`: the chains' general prices just loaded, or none (then read).
// Returns the branches that could not be read (prices.branchEntry), for the
// night's record and the morning try; null when it did not run now.
const localJob = { running: false, again: false };
const BRANCH_RETRY_MS = Number(process.env.PRICE_BRANCH_RETRY_MS || 5000);
async function loadLocal(rows = null, only = null) {
  // One at a time; a request while one runs is done right after it (all
  // families' branches, so none is missed).
  if (localJob.running) { localJob.again = true; return null; }
  localJob.running = true;
  const failed = [];
  try {
    const { data: wanted } = await supabaseAdmin.from('household_stores').select('chain,store_id').limit(2000);
    const pairs = [...new Map((wanted || []).filter((w) => !only || only.some((o) => o.chain === w.chain && String(o.store_id) === String(w.store_id))).map((w) => [w.chain + '|' + w.store_id, w])).values()];
    const general = new Map();
    for (const r of rows || []) {
      const m = general.get(r.chainKey) || new Map();
      if (!m.has(r.barcode) || r.price < m.get(r.barcode)) m.set(r.barcode, r.price);
      general.set(r.chainKey, m);
    }
    for (const w of pairs) {
      const chain = pricefiles.CHAINS.find((c) => c.key === w.chain);
      if (!chain) continue;
      try {
        if (!general.has(w.chain)) {
          const { data } = await allRows(() => supabaseAdmin.from('price_offers').select('barcode,price').eq('chain', w.chain).order('barcode'));
          general.set(w.chain, new Map((data || []).map((x) => [x.barcode, Number(x.price)])));
        }
        const base = general.get(w.chain);
        const at = new Date().toISOString();
        const diff = new Map();
        // A site busy for a moment is asked once more. If it still fails, the
        // branch keeps its last prices (nothing is deleted before a read).
        let branch;
        try { branch = await pricefiles.storePrices(priceFetch, chain, w.store_id); } catch (e) {
          await new Promise((ok) => setTimeout(ok, BRANCH_RETRY_MS));
          branch = await pricefiles.storePrices(priceFetch, chain, w.store_id);
        }
        // The branch's own deals (they differ between branches).
        await savePromos(w.chain, w.store_id, branch, String(w.store_id)).catch((e) => stepFailed('deals ' + w.chain + '/' + w.store_id, loadRetry.why(e)));
        for (const x of branch) {
          const g = base.get(x.barcode);
          if (g != null && Math.abs(g - x.price) >= 0.01 && (!diff.has(x.barcode) || x.price < diff.get(x.barcode))) diff.set(x.barcode, x.price);
        }
        await supabaseAdmin.from('price_store_offers').delete().eq('chain', w.chain).eq('store_id', w.store_id);
        const out = [...diff].map(([barcode, price]) => ({ barcode, chain: w.chain, store_id: w.store_id, price: Math.round(price * 100) / 100, seen_at: at }));
        for (let i = 0; i < out.length; i += 1000) {
          const { error } = await supabaseAdmin.from('price_store_offers').insert(out.slice(i, i + 1000));
          if (error) throw new Error('save: ' + error.message);
        }
      } catch (e) {
        stepFailed('branch ' + w.chain + '/' + w.store_id, loadRetry.why(e));
        failed.push(prices.branchEntry(chain, w.store_id, loadRetry.why(e)));
      }
    }
    return failed;
  } finally {
    localJob.running = false;
    if (localJob.again) { localJob.again = false; loadLocal().catch((e) => console.error('local prices failed:', e.message)); }
  }
}
// Settlements as the family types ("בית ש" → בית שמש, בית שאן…).
app.get('/api/prices/places', requireAuth, (req, res) => res.json({ places: area.suggest(String(req.query.q || '').slice(0, 40)) }));
// The chains' branch list, kept for 10 minutes (it changes once a day): the
// distance picker asks for it as the family moves the slider.
let storesCache = { at: 0, rows: null };
async function cachedStores() {
  if (storesCache.rows && Date.now() - storesCache.at < 10 * 60 * 1000) return storesCache.rows;
  const { data } = await allRows(() => supabaseAdmin.from('price_stores').select(STORE_COLS).order('chain').order('store_id'));
  storesCache = { at: Date.now(), rows: data || [] };
  return storesCache.rows;
}
// How many chains are near a settlement at each distance, 0 to 10 km.
app.get('/api/prices/reach', requireAuth, async (req, res) => {
  try {
    if (!supabaseAdmin) return res.status(503).json({ error: 'not configured' });
    const at = area.place(String(req.query.city_code || ''));
    if (!at) return res.status(400).json({ error: 'לא מצאנו את היישוב.' });
    // From the family's location when they gave it (rounded again here).
    const point = req.query.lat != null ? geo.roundHome(req.query.lat, req.query.lon) : null;
    return res.json({ counts: area.reachCounts(await cachedStores(), { code: at.code, ...(point || {}) }) });
  } catch (err) {
    console.error('price reach failed:', err.message);
    return res.status(500).json({ error: 'לא הצלחנו לספור. נסו שוב.' });
  }
});
// The settlement at the family's location ("use my location"): the location
// comes rounded to about 500 m, and is not kept here.
app.get('/api/prices/place-at', requireAuth, (req, res) => {
  const point = geo.roundHome(req.query.lat, req.query.lon);
  if (!point) return res.status(400).json({ error: 'המיקום מחוץ לישראל. בחרו יישוב מהרשימה.' });
  return res.json({ place: geo.placeAt(point.lat, point.lon, require('./server/data/places.json').places), ...point });
});
// Where the family lives: a settlement, and a neighborhood if it wants. The
// branch nearest to it at every chain is found here; their prices come in
// the background (the family sees the general price until then).
app.post('/api/prices/area', requireAuth, async (req, res) => {
  try {
    if (!supabaseAdmin) return res.status(503).json({ error: 'not configured' });
    const hid = String((req.body && req.body.hid) || '');
    if (!(await isHouseholdMember(req.authUserId, hid))) return res.status(403).json({ error: 'not allowed' });
    if (!PRICES_OPEN && !(await shopAllowed(req.authUserId))) return res.status(403).json({ error: 'השוואת המחירים עוד לא פתוחה. בקרוב!' });
    const at = area.place(String((req.body && req.body.city_code) || ''));
    if (!at) return res.status(400).json({ error: 'לא מצאנו את היישוב. נסו לבחור מהרשימה.' });
    const hood = String((req.body && req.body.hood) || '').replace(/\s+/g, ' ').trim().slice(0, 60) || null;
    // How far the family goes to shop: 0 to 10 km (0: their settlement only).
    const maxKm = area.reachKm(req.body && req.body.max_km);
    // The family's location, if they gave it: rounded to about 500 m (again,
    // after the phone), and only that is kept.
    const point = req.body && req.body.lat != null ? geo.roundHome(req.body.lat, req.body.lon) : null;
    const { data: stores } = await allRows(() => supabaseAdmin.from('price_stores').select(STORE_COLS).order('chain').order('store_id'));
    const near = area.nearestStores(stores || [], { code: at.code, hood, ...(point || {}) }, { maxKm });
    // Each write checked: "saved" is said only when it was.
    const w1 = await supabaseAdmin.from('household_area').upsert({ household_id: hid, city_code: at.code, city: at.name, hood, max_km: maxKm, lat: point ? point.lat : null, lon: point ? point.lon : null, updated_at: new Date().toISOString() }, { onConflict: 'household_id' });
    if (w1.error) throw new Error(w1.error.message);
    const w2 = await supabaseAdmin.from('household_stores').delete().eq('household_id', hid);
    if (w2.error) throw new Error(w2.error.message);
    if (near.length) { const w3 = await supabaseAdmin.from('household_stores').insert(near.map((n) => storeRow(hid, n))); if (w3.error) throw new Error(w3.error.message); }
    loadLocal(null, near).catch((e) => console.error('local prices failed:', e.message));
    return res.json({ area: { city_code: at.code, city: at.name, hood, max_km: maxKm, lat: point ? point.lat : null, lon: point ? point.lon : null }, stores: near });
  } catch (err) {
    console.error('price area failed:', err.message);
    return res.status(500).json({ error: 'לא נשמר. נסו שוב.' });
  }
});
async function runSeed() {
  const wanted = await supabaseAdmin.from('price_wanted').select('query').order('asked', { ascending: false }).limit(60).then((r) => (r.data || []).map((x) => x.query), () => []);
  const list = [...new Set([...prices.SEED, ...wanted])];
  const parts = [];
  for (let i = 0; i < list.length; i += 20) parts.push(list.slice(i, i + 20));
  Object.assign(seedJob, { running: true, part: 0, parts: parts.length, added: 0, cost: 0, error: null, startedAt: new Date().toISOString(), endedAt: null });
  try {
    for (let i = 0; i < parts.length; i++) {
      seedJob.part = i + 1;
      // Step 1: the leading products for each name; step 2: those exact
      // barcodes at the main chains, so one product is compared everywhere.
      const foundItems = [];
      const codes = [];
      for (let j = 0; j < parts[i].length; j += 5) {
        const runs = await Promise.all(parts[i].slice(j, j + 5).map((q) => runAndWait(prices.findInput(q)).catch(() => ({ status: 'FAILED', items: [] }))));
        for (const f of runs) if (f.status === 'SUCCEEDED') { foundItems.push(...f.items); codes.push(...prices.leadBarcodes(f.items, 1)); }
      }
      const r = codes.length ? await runAndWait(prices.compareInput(codes)) : { status: 'EMPTY', items: [] };
      if (r.status === 'SUCCEEDED' || foundItems.length) {
        const saved = await saveCatalog([...foundItems, ...(r.items || [])]);
        seedJob.added += saved.products;
        const got = parts[i].filter((q) => wanted.includes(q));
        if (got.length) await supabaseAdmin.from('price_wanted').delete().in('query', got);
      }
    }
  } catch (err) {
    seedJob.error = String(err.message || err).slice(0, 200);
    console.error('price seed job failed:', seedJob.error);
  }
  seedJob.running = false;
  seedJob.endedAt = new Date().toISOString();
}
async function seedState() {
  const [{ count: products }, { count: offers }, { count: wanted }, multi] = await Promise.all([
    supabaseAdmin.from('price_products').select('barcode', { count: 'exact', head: true }),
    supabaseAdmin.from('price_offers').select('barcode', { count: 'exact', head: true }),
    supabaseAdmin.from('price_wanted').select('query', { count: 'exact', head: true }),
    supabaseAdmin.from('price_offers').select('chain').limit(5000)
  ]);
  const done = (seedJob.chainsDone || []).filter((c) => c.count > 0).length;
  const chains = done || new Set(((multi && multi.data) || []).map((r) => r.chain)).size;
  const names = prices.SEED.length + Math.min(60, wanted || 0);
  // The last load that ended (most nights, the nightly one): for the owner's
  // main screen, how many chains loaded. Read-only; missing is fine.
  const last = await Promise.resolve(supabaseAdmin.from('price_load_runs').select('started_at,ended_at,added,error,chains').not('ended_at', 'is', null).order('started_at', { ascending: false }).limit(1).maybeSingle()).catch(() => null);
  const lastRun = (last && last.data) || null;
  return { ...seedJob, products: products || 0, offers: offers || 0, chains, wanted: wanted || 0, estimate: prices.loadCost(names), mainChains: prices.MAIN_CHAINS.length, lastRun };
}
app.post('/api/admin/prices/load', requireAuth, async (req, res) => {
  try {
    if (!(await isAdmin(req.authUserId))) return res.status(403).json({ error: 'not allowed' });
    if (!supabaseAdmin) return res.status(503).json({ error: 'not configured' });
    // Free by default: the chains' own files. The paid service only when
    // the owner asks for it by name (and its key is set).
    const paid = req.body && req.body.paid === true;
    if (paid && !APIFY_TOKEN) return res.status(503).json({ error: 'המפתח של Apify לא מוגדר בשרת (APIFY_TOKEN).' });
    if (!seedJob.running) (paid ? runSeed() : runFreeLoad());
    return res.json(await seedState());
  } catch (err) {
    console.error('price load failed:', err.message);
    return res.status(502).json({ error: String(err.message).slice(0, 200) });
  }
});
// Product photos from Open Food Facts (an open database, free to use), by
// barcode: asked once a month at most for each product, kept in the
// catalog, with the kashrut certifier its labels name, when they name one.
// Up to 12 new lookups a call; the rest come next time.
// A receipt photo from the shopping tab: read by the AI into the store, the
// date and the lines bought. The photo is not kept; the family checks the
// lines and saves them (to its own list history) from the app.
app.post('/api/receipts/scan', requireAuth, aiLimiter, aiQuota, async (req, res) => {
  try {
    const { hid, fileData, mimeType } = req.body || {};
    if (!(await isHouseholdMember(req.authUserId, String(hid || '')))) return res.status(403).json({ error: 'not allowed' });
    if (!PRICES_OPEN && !(await shopAllowed(req.authUserId))) return res.status(403).json({ error: 'בקרוב!' });
    if (!ANTHROPIC_KEY && !GEMINI_KEY && !GROK_KEY) return res.status(503).json({ error: 'קריאת קבלות לא זמינה כרגע.' });
    if (!fileData || !/^image\/(png|jpe?g|webp)$/i.test(String(mimeType || ''))) return res.status(400).json({ error: 'צריך תמונה (JPG או PNG).' });
    const ai = await generateWithFallback({ prompt: receipts.PROMPT, text: '', fileData, mimeType, effort: 'low', maxTokens: 8000, json: true, model: ANTHROPIC_FILES_MODEL });
    const r = receipts.parseReceipt(ai.output);
    if (r.error === 'not_receipt') return res.status(422).json({ error: 'זו לא נראית כמו קבלה. נסו לצלם את הקבלה עצמה, ישר ובאור טוב.' });
    if (r.error) return res.status(422).json({ error: 'לא הצלחנו לקרוא את הקבלה. נסו לצלם שוב, קרוב יותר ובאור טוב.' });
    return res.json(r);
  } catch (err) {
    reportServerError(err, 'POST /api/receipts/scan');
    return res.status(err.statusCode || 502).json({ error: 'לא הצלחנו לקרוא את הקבלה כרגע. נסו שוב בעוד דקה.' });
  }
});
app.post('/api/prices/images', requireAuth, async (req, res) => {
  try {
    // Photos are extra: without the database, simply none.
    if (!supabaseAdmin) return res.json({ images: {} });
    const codes = [...new Set((Array.isArray(req.body && req.body.barcodes) ? req.body.barcodes : []).map(String).filter((c) => /^[0-9]{8,14}$/.test(c)))].slice(0, 60);
    if (!codes.length) return res.json({ images: {} });
    const { data } = await supabaseAdmin.from('price_products').select('barcode,image_url,image_checked_at').in('barcode', codes);
    const out = {};
    const month = Date.now() - 30 * 86400000;
    const ask = [];
    for (const p of data || []) {
      if (p.image_url) out[p.barcode] = p.image_url;
      else if (!p.image_checked_at || new Date(p.image_checked_at).getTime() < month) ask.push(p.barcode);
    }
    const found = await Promise.all(ask.slice(0, 12).map(async (code) => {
      try {
        const r = await fetch('https://world.openfoodfacts.org/api/v2/product/' + code + '.json?fields=image_front_small_url,labels,labels_tags', { headers: { 'user-agent': 'BudgetApp/1.0 (household budget app, Israel)' }, signal: AbortSignal.timeout(6000) });
        const j = await r.json().catch(() => ({}));
        const url = String((j.product && j.product.image_front_small_url) || '');
        const labels = [String((j.product && j.product.labels) || ''), ...((j.product && Array.isArray(j.product.labels_tags)) ? j.product.labels_tags : [])].join(' ').slice(0, 2000);
        return { code, url: /^https:\/\/images\.openfoodfacts\.org\//.test(url) ? url : '', cert: (priceDomain && priceDomain.certFromText(labels)) || null };
      } catch (_e) { return null; }
    }));
    const at = new Date().toISOString();
    for (const f of found) {
      if (!f) continue;
      if (f.url) out[f.code] = f.url;
      await supabaseAdmin.from('price_products').update({ image_url: f.url || null, image_checked_at: at, ...(f.cert ? { kosher_cert: f.cert } : {}) }).eq('barcode', f.code);
    }
    return res.json({ images: out });
  } catch (err) {
    console.error('price images failed:', err.message);
    return res.json({ images: {} });
  }
});

// ── the shopping tab by a link, for one person without an account ──
// The owner makes a link (only its fingerprint is kept) and can cancel it.
// Whoever holds it gets the shopping page alone: their list stays in their
// own browser, and the server answers only price searches and photos.
// Without the shop_guest_links table, no link works.
const guestShop = require('./server/guestShop');
const shopOnWay = require('./server/shopOnWay');
const guestLimiter = rateLimit({ windowMs: 60 * 1000, max: 40, standardHeaders: true, legacyHeaders: false, keyGenerator: (req) => req.ip });
async function guestLink(token) {
  if (!supabaseAdmin || !guestShop.isToken(token)) return null;
  const { data, error } = await supabaseAdmin.from('shop_guest_links').select('id,label,revoked_at,uses,household_id').eq('token_hash', guestShop.hashToken(token)).maybeSingle();
  if (error || !data || data.revoked_at) return null;
  return data;
}
app.get('/api/guest/shop/:token', guestLimiter, async (req, res) => {
  const link = await guestLink(req.params.token).catch(() => null);
  if (!link) return res.status(404).json({ error: 'הקישור לא פעיל. בקשו קישור חדש ממי ששלח אותו.' });
  // When it was last opened (for the owner), at most once a minute is enough.
  supabaseAdmin.from('shop_guest_links').update({ last_used_at: new Date().toISOString(), uses: (link.uses || 0) + 1 }).eq('id', link.id).then(() => {}, () => {});
  return res.json({ ok: true, label: link.label, home: !!link.household_id });
});
// A home link (the owner's partner): the household's own shopping list, the
// same one the owner sees. Only its open items and the last finished ones.
const GUEST_ITEM_COLS = 'id,name,qty,aisle,done,created_at,cleared_at,barcode';
async function homeLink(req, res) {
  const link = await guestLink(req.params.token).catch(() => null);
  if (!link || !link.household_id) { res.status(404).json({ error: 'הקישור לא פעיל.' }); return null; }
  return link;
}
app.get('/api/guest/shop/:token/items', guestLimiter, async (req, res) => {
  try {
    const link = await homeLink(req, res); if (!link) return;
    const since = new Date(Date.now() - 120 * 86400000).toISOString();
    const { data, error } = await supabaseAdmin.from('shopping_items').select(GUEST_ITEM_COLS).eq('household_id', link.household_id).or('cleared_at.is.null,cleared_at.gte.' + since).order('created_at', { ascending: true }).limit(2000);
    if (error) throw error;
    return res.json({ items: data || [] });
  } catch (err) {
    return res.status(502).json({ error: 'לא הצלחנו לטעון את הרשימה. נסו שוב.' });
  }
});
app.post('/api/guest/shop/:token/items', guestLimiter, async (req, res) => {
  try {
    const link = await homeLink(req, res); if (!link) return;
    const rows = guestShop.cleanItems(req.body && req.body.items).map((x) => ({ ...x, household_id: link.household_id, added_by: null }));
    if (!rows.length) return res.json({ items: [] });
    const { data, error } = await supabaseAdmin.from('shopping_items').insert(rows).select(GUEST_ITEM_COLS);
    if (error) throw error;
    pushToShopper(link.household_id, null, link.label || '', rows.map((r) => r.name)).catch(() => {});
    return res.json({ items: data || [] });
  } catch (err) {
    return res.status(502).json({ error: 'לא נשמר. נסו שוב.' });
  }
});
app.patch('/api/guest/shop/:token/items/:id', guestLimiter, async (req, res) => {
  try {
    const link = await homeLink(req, res); if (!link) return;
    if (!guestShop.isId(req.params.id)) return res.status(400).json({ error: 'bad id' });
    const b = req.body || {};
    const patch = {};
    if (typeof b.done === 'boolean') { patch.done = b.done; patch.done_at = b.done ? new Date().toISOString() : null; }
    if (b.barcode === null || /^[0-9]{8,14}$/.test(String(b.barcode || ''))) patch.barcode = b.barcode || null;
    if (!Object.keys(patch).length) return res.json({ ok: true });
    const { error } = await supabaseAdmin.from('shopping_items').update(patch).eq('id', req.params.id).eq('household_id', link.household_id);
    if (error) throw error;
    return res.json({ ok: true });
  } catch (err) {
    return res.status(502).json({ error: 'לא נשמר. נסו שוב.' });
  }
});
app.delete('/api/guest/shop/:token/items/:id', guestLimiter, async (req, res) => {
  try {
    const link = await homeLink(req, res); if (!link) return;
    if (!guestShop.isId(req.params.id)) return res.status(400).json({ error: 'bad id' });
    const { error } = await supabaseAdmin.from('shopping_items').delete().eq('id', req.params.id).eq('household_id', link.household_id);
    if (error) throw error;
    return res.json({ ok: true });
  } catch (err) {
    return res.status(502).json({ error: 'לא נמחק. נסו שוב.' });
  }
});
app.post('/api/guest/shop/:token/finish', guestLimiter, async (req, res) => {
  try {
    const link = await homeLink(req, res); if (!link) return;
    const { error } = await supabaseAdmin.from('shopping_items').update({ cleared_at: new Date().toISOString() }).eq('household_id', link.household_id).eq('done', true).is('cleared_at', null);
    if (error) throw error;
    return res.json({ ok: true });
  } catch (err) {
    return res.status(502).json({ error: 'לא נשמר. נסו שוב.' });
  }
});
app.post('/api/guest/shop/:token/search', guestLimiter, async (req, res) => {
  try {
    if (!(await guestLink(req.params.token))) return res.status(404).json({ error: 'הקישור לא פעיל.' });
    const queries = guestShop.cleanQueries(req.body && req.body.queries);
    if (!queries.length) return res.json({ rows: [] });
    // The chains' general prices (a guest has no area).
    const { data, error } = await supabaseAdmin.rpc('price_search', { p_queries: queries });
    if (error) throw error;
    return res.json({ rows: data || [] });
  } catch (err) {
    console.error('guest search failed:', err.message);
    return res.status(502).json({ error: 'לא הצלחנו לטעון מחירים. נסו שוב.' });
  }
});
app.post('/api/guest/shop/:token/images', guestLimiter, async (req, res) => {
  try {
    if (!(await guestLink(req.params.token))) return res.status(404).json({ error: 'הקישור לא פעיל.' });
    const codes = [...new Set((Array.isArray(req.body && req.body.barcodes) ? req.body.barcodes : []).map(String).filter((c) => /^[0-9]{8,14}$/.test(c)))].slice(0, 60);
    if (!codes.length) return res.json({ images: {} });
    // Only photos already found (a guest does not send us looking for more).
    const { data } = await supabaseAdmin.from('price_products').select('barcode,image_url').in('barcode', codes).not('image_url', 'is', null);
    return res.json({ images: Object.fromEntries((data || []).map((p) => [p.barcode, p.image_url])) });
  } catch (_err) {
    return res.json({ images: {} });
  }
});
// The owner's links: make one (the secret is shown once), list, cancel.
app.get('/api/admin/guest-links', requireAuth, async (req, res) => {
  try {
    if (!(await isAdmin(req.authUserId))) return res.status(403).json({ error: 'not allowed' });
    const { data, error } = await supabaseAdmin.from('shop_guest_links').select('*').order('created_at', { ascending: false }).limit(50);
    if (error) return res.json({ links: [], missing: true });
    return res.json({ links: (data || []).map(guestShop.forOwner) });
  } catch (err) {
    return res.status(500).json({ error: 'failed' });
  }
});
app.post('/api/admin/guest-links', requireAuth, async (req, res) => {
  try {
    if (!(await isAdmin(req.authUserId))) return res.status(403).json({ error: 'not allowed' });
    const token = guestShop.newToken();
    // A home link: the list of the household open in the owner's app (he must be in it).
    let household_id = null;
    if (req.body && req.body.home) {
      const hid = String(req.body.hid || '');
      if (!guestShop.isId(hid)) return res.status(400).json({ error: 'לא נמצא משק בית.' });
      const { data: m } = await supabaseAdmin.from('memberships').select('household_id').eq('user_id', req.authUserId).eq('household_id', hid).maybeSingle();
      if (!m) return res.status(403).json({ error: 'not allowed' });
      household_id = hid;
    }
    const { data, error } = await supabaseAdmin.from('shop_guest_links').insert({ token_hash: guestShop.hashToken(token), label: guestShop.cleanLabel(req.body && req.body.label), household_id }).select('*').single();
    if (error) return res.status(503).json({ error: 'צריך קודם להריץ את supabase_shop_guests.sql.' });
    return res.json({ link: guestShop.forOwner(data), token });
  } catch (err) {
    return res.status(500).json({ error: 'failed' });
  }
});
app.delete('/api/admin/guest-links/:id', requireAuth, async (req, res) => {
  try {
    if (!(await isAdmin(req.authUserId))) return res.status(403).json({ error: 'not allowed' });
    if (!/^[0-9a-f-]{36}$/.test(String(req.params.id))) return res.status(400).json({ error: 'bad id' });
    const { error } = await supabaseAdmin.from('shop_guest_links').update({ revoked_at: new Date().toISOString() }).eq('id', req.params.id);
    if (error) throw error;
    return res.json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: 'failed' });
  }
});
// "להזמין לרשימה": anyone in a household with the shopping tab makes a home
// link for someone (a partner, a child) to the household's shopping list,
// with no account and nothing else of the household's (no money). They see
// their household's links and can cancel one. At most 10 open at a time.
async function inviteHousehold(req, res, hid) {
  if (!supabaseAdmin) { res.status(503).json({ error: 'השרת לא מוכן. נסו שוב בעוד רגע.' }); return null; }
  if (!guestShop.isId(hid)) { res.status(400).json({ error: 'לא נמצא משק בית.' }); return null; }
  const { data: m } = await supabaseAdmin.from('memberships').select('household_id').eq('user_id', req.authUserId).eq('household_id', hid).maybeSingle();
  if (!m || !(await shopAllowed(req.authUserId))) { res.status(403).json({ error: 'not allowed' }); return null; }
  return hid;
}
app.get('/api/shop/invites', requireAuth, async (req, res) => {
  try {
    const hid = await inviteHousehold(req, res, String(req.query.hid || '')); if (!hid) return;
    const { data, error } = await supabaseAdmin.from('shop_guest_links').select('*').eq('household_id', hid).is('revoked_at', null).order('created_at', { ascending: false }).limit(guestShop.MAX_INVITES);
    if (error) throw error;
    return res.json({ links: (data || []).map(guestShop.forOwner) });
  } catch (_err) {
    return res.status(502).json({ error: 'לא הצלחנו לטעון. נסו שוב.' });
  }
});
app.post('/api/shop/invites', requireAuth, async (req, res) => {
  try {
    const hid = await inviteHousehold(req, res, String((req.body && req.body.hid) || '')); if (!hid) return;
    const { count } = await supabaseAdmin.from('shop_guest_links').select('id', { count: 'exact', head: true }).eq('household_id', hid).is('revoked_at', null);
    if ((count || 0) >= guestShop.MAX_INVITES) return res.status(429).json({ error: 'יש כבר ' + guestShop.MAX_INVITES + ' קישורים פתוחים. בטלו אחד שלא צריך ונסו שוב.' });
    const token = guestShop.newToken();
    const { data, error } = await supabaseAdmin.from('shop_guest_links').insert({ token_hash: guestShop.hashToken(token), label: guestShop.cleanLabel(req.body && req.body.label), household_id: hid }).select('*').single();
    if (error) throw error;
    return res.json({ link: guestShop.forOwner(data), token });
  } catch (_err) {
    return res.status(502).json({ error: 'הקישור לא נוצר. נסו שוב.' });
  }
});
// "אני בדרך לסופר": a push to everyone else in the household. Answers who
// was reached, so the app can offer WhatsApp when nobody has notifications
// on. For an hour and a half after, what the others add (in the app or by a
// guest link) reaches the one on the way by push ("נוסף לרשימה").
const onWay = shopOnWay.onWayTrips();
async function pushToShopper(hid, fromUserId, by, names) {
  const shopper = onWay.who(hid);
  if (!shopper || shopper === fromUserId || !PUSH_CONFIGURED) return;
  const msg = shopOnWay.addedMessage(by, names);
  if (!msg) return;
  try { await sendPushToUser(shopper, msg); } catch (_e) { /* notifications off on that phone */ }
}
app.post('/api/shop/on-my-way', requireAuth, async (req, res) => {
  try {
    const hid = await inviteHousehold(req, res, String((req.body && req.body.hid) || '')); if (!hid) return;
    const { data: mems } = await supabaseAdmin.from('memberships').select('user_id,display_name').eq('household_id', hid);
    const me = (mems || []).find((m) => m.user_id === req.authUserId) || {};
    const msg = shopOnWay.onWayMessage(ops.firstName(me.display_name || ''));
    const reached = [];
    for (const m of (mems || []).filter((x) => x.user_id !== req.authUserId)) {
      if (!PUSH_CONFIGURED) break;
      try {
        const r = await sendPushToUser(m.user_id, msg);
        if (r.sent) reached.push(ops.firstName(m.display_name || '') || 'מישהו מהבית');
      } catch (_e) { /* no notifications on that phone */ }
    }
    onWay.start(hid, req.authUserId);
    return res.json({ reached, others: Math.max(0, (mems || []).length - 1) });
  } catch (_err) {
    return res.status(502).json({ error: 'לא הצלחנו להודיע. נסו שוב.' });
  }
});
// Told by the app after someone in the household added to the list.
app.post('/api/shop/added', requireAuth, async (req, res) => {
  try {
    // Nobody can be on the way without the database: nothing to do.
    if (!supabaseAdmin || !onWay.who(String((req.body && req.body.hid) || ''))) return res.json({ ok: true });
    const hid = await inviteHousehold(req, res, String((req.body && req.body.hid) || '')); if (!hid) return;
    const names = Array.isArray(req.body && req.body.names) ? req.body.names.slice(0, 30) : [];
    const shopper = onWay.who(hid);
    if (shopper && shopper !== req.authUserId) {
      const { data: me } = await supabaseAdmin.from('memberships').select('display_name').eq('household_id', hid).eq('user_id', req.authUserId).maybeSingle();
      await pushToShopper(hid, req.authUserId, ops.firstName((me && me.display_name) || ''), names);
    }
    return res.json({ ok: true });
  } catch (_err) {
    return res.json({ ok: false });
  }
});
app.delete('/api/shop/invites/:id', requireAuth, async (req, res) => {
  try {
    const hid = await inviteHousehold(req, res, String(req.query.hid || '')); if (!hid) return;
    if (!guestShop.isId(req.params.id)) return res.status(400).json({ error: 'bad id' });
    const { error } = await supabaseAdmin.from('shop_guest_links').update({ revoked_at: new Date().toISOString() }).eq('id', req.params.id).eq('household_id', hid);
    if (error) throw error;
    return res.json({ ok: true });
  } catch (_err) {
    return res.status(502).json({ error: 'לא בוטל. נסו שוב.' });
  }
});
// Every morning (pg_cron job "account-cleanup"): empty accounts nobody uses
// (no transactions, nobody else in the household, no sign-in for 3 months)
// are told two weeks before (by email, unless they asked for none), then
// deleted the way "delete my account" deletes them. Never the owner's.
// Without the account_cleanup table nothing is deleted.
app.post('/api/cron/cleanup', async (req, res) => {
  try {
    if (!supabaseAdmin) return res.status(503).json({ error: 'not configured' });
    if (!(await checkCronSecret(req))) return res.status(401).json({ error: 'unauthorized' });
    const { data: marks, error: markErr } = await supabaseAdmin.from('account_cleanup').select('user_id,warned_at,deleted_at,nudged_at');
    if (markErr) return res.status(503).json({ error: 'no account_cleanup table' });
    const users = [];
    for (let page = 1; page < 50; page++) {
      const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page, perPage: 200 });
      if (error) throw error;
      users.push(...(data.users || []));
      if ((data.users || []).length < 200) break;
    }
    const { data: mems } = await allRows(() => supabaseAdmin.from('memberships').select('user_id,household_id,display_name').order('user_id'));
    const { data: quiet } = await allRows(() => supabaseAdmin.from('mail_prefs').select('user_id').eq('news', false).order('user_id'));
    const quietIds = new Set((quiet || []).map((q) => q.user_id));
    const byHome = new Map();
    for (const m of mems || []) byHome.set(m.household_id, [...(byHome.get(m.household_id) || []), m.user_id]);
    const txsOf = new Map();
    const homeTxs = async (hid) => {
      if (!txsOf.has(hid)) { const { count } = await supabaseAdmin.from('transactions').select('id', { count: 'exact', head: true }).eq('household_id', hid); txsOf.set(hid, count || 0); }
      return txsOf.get(hid);
    };
    const rows = [];
    for (const u of users) {
      const homes = (mems || []).filter((m) => m.user_id === u.id).map((m) => m.household_id);
      let txs = 0, partners = 0;
      for (const hid of homes) { txs += await homeTxs(hid); partners += (byHome.get(hid) || []).filter((x) => x !== u.id).length; }
      rows.push({ id: u.id, email: u.email, name: ops.firstName(((mems || []).find((m) => m.user_id === u.id) || {}).display_name || ''), lastSeen: new Date(u.last_sign_in_at || u.created_at).getTime(), txs, partners, quiet: quietIds.has(u.id), keep: isOwnerEmail(u.email) });
    }
    const warned = new Map((marks || []).filter((m) => m.warned_at && !m.deleted_at).map((m) => [m.user_id, new Date(m.warned_at).getTime()]));
    const plan = cleanup.cleanupPlan(rows, warned);
    // Households with data (or two people): counted by the household, see server/cleanup.js.
    const rowOf = new Map(rows.map((r) => [r.id, r]));
    const homes = [];
    for (const [hid, ids] of byHome) {
      const members = ids.map((id) => rowOf.get(id)).filter(Boolean);
      if (!members.length || (members.length < 2 && !(await homeTxs(hid)))) continue;
      homes.push({ id: hid, lastSeen: Math.max(...members.map((m) => m.lastSeen)), members });
    }
    const dataMarks = new Map((marks || []).filter((m) => !m.deleted_at).map((m) => [m.user_id, { nudged: m.nudged_at ? new Date(m.nudged_at).getTime() : 0, warned: m.warned_at ? new Date(m.warned_at).getTime() : 0 }]));
    const data = cleanup.dataPlan(homes, dataMarks);
    const dry = !!(req.body && req.body.dry);
    const out = { warn: plan.warn.length, remove: plan.remove.length, warned: 0, removed: 0, dataNudge: data.nudge.length, dataWarn: data.warn.length, dataRemove: data.remove.length, errors: [], dry };
    if (dry) return res.json(out);
    const stamp = async (members, field) => {
      for (const m of members) await supabaseAdmin.from('account_cleanup').upsert({ user_id: m.id, [field]: new Date().toISOString(), deleted_at: null }, { onConflict: 'user_id' });
    };
    for (const h of data.nudge) {
      try {
        for (const m of h.members) {
          if (m.quiet || !m.email || !mailStatus().ready) continue;
          const unsub = unsubLinkFor(m.id, publicOrigin(req), 'news');
          await sendMailWithFallback({ to: m.email, ...cleanup.nudgeMail({ name: m.name, link: appLinkOf(req), unsub }), headers: unsubHeaders(unsub) });
        }
        await stamp(h.members, 'nudged_at');
      } catch (e) { out.errors.push('nudge: ' + String(e.message || e).slice(0, 60)); }
    }
    for (const h of data.warn) {
      try {
        // About deleting their data: sent even to those who asked for no news.
        if (!mailStatus().ready) throw new Error('mail not ready, not warned');
        for (const m of h.members) if (m.email) await sendMailWithFallback({ to: m.email, ...cleanup.dataWarningMail({ name: m.name, date: cleanup.deleteDateIn(cleanup.DATA_NOTICE), link: appLinkOf(req) }) });
        await stamp(h.members, 'warned_at');
        out.dataWarned = (out.dataWarned || 0) + 1;
      } catch (e) { out.errors.push('data warn: ' + String(e.message || e).slice(0, 60)); }
    }
    for (const h of data.remove) {
      try {
        for (const m of h.members) {
          await account.deleteAccount(supabaseAdmin, m.id);
          await supabaseAdmin.from('account_cleanup').upsert({ user_id: m.id, deleted_at: new Date().toISOString() }, { onConflict: 'user_id' });
        }
        out.dataRemoved = (out.dataRemoved || 0) + 1;
      } catch (e) { out.errors.push('data delete: ' + String(e.message || e).slice(0, 60)); }
    }
    for (const u of plan.warn) {
      try {
        if (!u.quiet && u.email && mailStatus().ready) {
          await sendMailWithFallback({ to: u.email, ...cleanup.warningMail({ name: u.name, date: cleanup.deleteDate(), link: appLinkOf(req) }) });
        }
        await supabaseAdmin.from('account_cleanup').upsert({ user_id: u.id, warned_at: new Date().toISOString(), deleted_at: null }, { onConflict: 'user_id' });
        out.warned++;
      } catch (e) { out.errors.push('warn: ' + String(e.message || e).slice(0, 60)); }
    }
    for (const u of plan.remove) {
      try {
        await account.deleteAccount(supabaseAdmin, u.id);
        await supabaseAdmin.from('account_cleanup').upsert({ user_id: u.id, deleted_at: new Date().toISOString() }, { onConflict: 'user_id' });
        out.removed++;
      } catch (e) { out.errors.push('delete: ' + String(e.message || e).slice(0, 60)); }
    }
    console.log('account cleanup:', JSON.stringify(out));
    return res.json(out);
  } catch (err) {
    console.error('account cleanup failed:', err.message);
    return res.status(500).json({ error: 'failed' });
  }
});
// Every night (pg_cron job "prices-nightly"): today's prices from the chains.
app.post('/api/cron/prices', async (req, res) => {
  try {
    if (!supabaseAdmin) return res.status(503).json({ error: 'not configured' });
    const given = String(req.headers['x-cron-secret'] || '');
    const { data: sec } = await supabaseAdmin.from('app_secrets').select('value').eq('key', 'cron_secret').maybeSingle();
    const expected = sec && sec.value ? String(sec.value) : '';
    const a = Buffer.from(given), b = Buffer.from(expected);
    if (!expected || a.length !== b.length || !require('crypto').timingSafeEqual(a, b)) return res.status(401).json({ error: 'unauthorized' });
    if (!seedJob.running) runFreeLoad();
    return res.json({ started: true });
  } catch (err) {
    return res.status(500).json({ error: 'failed' });
  }
});
// Every morning (pg_cron job "prices-morning"): one more try for the chains
// the night could not read.
app.post('/api/cron/prices-morning', async (req, res) => {
  try {
    if (!supabaseAdmin) return res.status(503).json({ error: 'not configured' });
    const given = String(req.headers['x-cron-secret'] || '');
    const { data: sec } = await supabaseAdmin.from('app_secrets').select('value').eq('key', 'cron_secret').maybeSingle();
    const expected = sec && sec.value ? String(sec.value) : '';
    const a = Buffer.from(given), b = Buffer.from(expected);
    if (!expected || a.length !== b.length || !require('crypto').timingSafeEqual(a, b)) return res.status(401).json({ error: 'unauthorized' });
    runMorningRetry().catch((e) => console.error('morning price retry failed:', e.message));
    return res.json({ started: true });
  } catch (err) {
    return res.status(500).json({ error: 'failed' });
  }
});
// ── the demo household, for the owner ──
// Opened from the owner's screen without a password, and its data rebuilt
// to show what the app does today. Only the account named by DEMO_EMAIL,
// and only if its household is marked as a demo ("הדגמה" in its name).
const DEMO_EMAIL = String(process.env.DEMO_EMAIL || 'demo.family@budgetapp-demo.com').toLowerCase();
function isDemoEmail(email) { return !!email && String(email).toLowerCase() === DEMO_EMAIL; }
async function demoAccount() {
  const { data: list } = await supabaseAdmin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  const user = ((list && list.users) || []).find((u) => String(u.email || '').toLowerCase() === DEMO_EMAIL);
  if (!user) return null;
  const { data: m } = await supabaseAdmin.from('memberships').select('household_id').eq('user_id', user.id).maybeSingle();
  if (!m) return null;
  const { data: hh } = await supabaseAdmin.from('households').select('id,name').eq('id', m.household_id).maybeSingle();
  if (!hh || !/הדגמה|demo/i.test(String(hh.name || ''))) return null;
  return { user, hid: hh.id, name: hh.name };
}
// A session of the demo account for the owner's new tab (nothing is sent by
// email: the link is made and used here).
app.post('/api/admin/demo/session', requireAuth, async (req, res) => {
  try {
    if (!(await isAdmin(req.authUserId))) return res.status(403).json({ error: 'not allowed' });
    if (!supabaseAdmin) return res.status(503).json({ error: 'not configured' });
    const acc = await demoAccount();
    if (!acc) return res.status(404).json({ error: 'לא מצאנו את חשבון הדמו.' });
    const { data: link, error } = await supabaseAdmin.auth.admin.generateLink({ type: 'magiclink', email: acc.user.email });
    if (error || !link || !link.properties) throw new Error((error && error.message) || 'no link');
    // A client of its own: verifying here must not change the admin client's session.
    const once = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: v, error: vErr } = await once.auth.verifyOtp({ token_hash: link.properties.hashed_token, type: 'magiclink' });
    if (vErr || !v || !v.session) throw new Error((vErr && vErr.message) || 'no session');
    const x = v.session;
    return res.json({ session: { access_token: x.access_token, refresh_token: x.refresh_token, token_type: x.token_type, expires_in: x.expires_in, expires_at: x.expires_at, user: x.user }, name: acc.name });
  } catch (err) {
    reportServerError(err, 'POST /api/admin/demo/session');
    return res.status(500).json({ error: 'לא הצלחנו לפתוח את חשבון הדמו. נסו שוב.' });
  }
});
// The demo data again, up to today: a year of money, the shopping list,
// the area and a receipt. Only the demo household's rows are touched.
app.post('/api/admin/demo/refresh', requireAuth, async (req, res) => {
  try {
    if (!(await isAdmin(req.authUserId))) return res.status(403).json({ error: 'not allowed' });
    if (!supabaseAdmin) return res.status(503).json({ error: 'not configured' });
    const acc = await demoAccount();
    if (!acc) return res.status(404).json({ error: 'לא מצאנו את חשבון הדמו.' });
    const hid = acc.hid;
    const today = new Date();
    const [{ data: categories }, { data: accounts }, { data: cards }] = await Promise.all([
      supabaseAdmin.from('categories').select('id,name,parent_id').eq('household_id', hid),
      supabaseAdmin.from('bank_accounts').select('id,name').eq('household_id', hid).order('created_at'),
      supabaseAdmin.from('credit_cards').select('id,name,bank_account_id').eq('household_id', hid).order('created_at')
    ]);
    const david = (accounts || []).find((a) => /דוד/.test(a.name)) || (accounts || [])[0];
    const michal = (accounts || []).find((a) => /מיכל/.test(a.name)) || (accounts || [])[1] || david;
    const cardOf = (a) => (cards || []).find((c) => a && c.bank_account_id === a.id) || (cards || [])[0];
    const txs = demo.buildTransactions({ today, categories: categories || [], accounts: [david, michal], cards: [cardOf(david), cardOf(michal)], userId: acc.user.id }).map((t) => ({ ...t, household_id: hid }));
    const must = (r) => { if (r.error) throw new Error(r.error.message); return r; };
    must(await supabaseAdmin.from('transactions').delete().eq('household_id', hid));
    for (let i = 0; i < txs.length; i += 500) must(await supabaseAdmin.from('transactions').insert(txs.slice(i, i + 500)));
    must(await supabaseAdmin.from('shopping_items').delete().eq('household_id', hid));
    must(await supabaseAdmin.from('shopping_items').insert(demo.buildShopping({ today }).map((r) => ({ ...r, household_id: hid, added_by: acc.user.id }))));
    await supabaseAdmin.from('households').update({ people: 5 }).eq('id', hid);
    await supabaseAdmin.from('price_prefs').upsert({ household_id: hid, kosher: 'mehadrin', certs: ['בד"ץ העדה החרדית', 'בד"ץ בית יוסף'], updated_at: today.toISOString() }, { onConflict: 'household_id' });
    // Their area: Beit Shemesh, and the branch nearest them at every chain.
    const home = area.place('2610');
    if (home) {
      await supabaseAdmin.from('household_area').upsert({ household_id: hid, city_code: home.code, city: home.name, hood: 'רמת בית שמש א', max_km: 10, updated_at: today.toISOString() }, { onConflict: 'household_id' });
      const { data: stores } = await allRows(() => supabaseAdmin.from('price_stores').select(STORE_COLS).order('chain').order('store_id'));
      const near = area.nearestStores(stores || [], { code: home.code, hood: 'רמת בית שמש א' }, { maxKm: 10 });
      await supabaseAdmin.from('household_stores').delete().eq('household_id', hid);
      if (near.length) await supabaseAdmin.from('household_stores').insert(near.map((n) => storeRow(hid, n)));
    }
    await supabaseAdmin.from('shop_receipts').delete().eq('household_id', hid);
    await supabaseAdmin.from('shop_receipts').insert({ household_id: hid, created_by: acc.user.id, ...demo.buildReceipt({ today }) });
    return res.json({ ok: true, transactions: txs.length, name: acc.name });
  } catch (err) {
    reportServerError(err, 'POST /api/admin/demo/refresh');
    return res.status(500).json({ error: 'רענון נתוני הדמו נכשל: ' + String(err.message || err).slice(0, 80) });
  }
});
app.get('/api/admin/prices/load', requireAuth, async (req, res) => {
  try {
    if (!(await isAdmin(req.authUserId))) return res.status(403).json({ error: 'not allowed' });
    if (!supabaseAdmin) return res.status(503).json({ error: 'not configured' });
    return res.json(await seedState());
  } catch (err) {
    return res.status(500).json({ error: 'failed' });
  }
});
const seedRuns = new Map();
app.post('/api/admin/prices/seed', requireAuth, async (req, res) => {
  try {
    if (!(await isAdmin(req.authUserId))) return res.status(403).json({ error: 'not allowed' });
    if (!APIFY_TOKEN) return res.status(503).json({ error: 'המפתח של Apify לא מוגדר בשרת (APIFY_TOKEN).' });
    const part = Math.max(0, Math.min(9, Number(req.body && req.body.part) || 0));
    const list = prices.SEED.slice(part * 20, part * 20 + 20);
    if (!list.length) return res.json({ runId: null, done: true });
    const input = prices.fetchInput(list, { max: 20 });
    const run = await prices.apifyStart(fetch, APIFY_TOKEN, input, { seconds: 600 });
    seedRuns.set(run.runId, {});
    return res.json({ runId: run.runId, part, parts: Math.ceil(prices.SEED.length / 20), queries: list });
  } catch (err) {
    console.error('price seed failed:', err.message);
    return res.status(502).json({ error: String(err.message).slice(0, 200) });
  }
});
app.get('/api/admin/prices/seed/:runId', requireAuth, async (req, res) => {
  try {
    if (!(await isAdmin(req.authUserId))) return res.status(403).json({ error: 'not allowed' });
    const job = seedRuns.get(String(req.params.runId)) || {};
    if (job.result) return res.json(job.result);
    const r = await prices.apifyItems(fetch, APIFY_TOKEN, req.params.runId);
    if (!r.done) return res.json({ done: false, status: r.status, cost: r.cost });
    const saved = r.status === 'SUCCEEDED' ? await saveCatalog(r.items) : { products: 0, offers: 0 };
    job.result = { done: true, status: r.status, cost: r.cost, rows: r.items.length, ...saved };
    seedRuns.set(String(req.params.runId), job);
    return res.json(job.result);
  } catch (err) {
    console.error('price seed check failed:', err.message);
    return res.status(502).json({ error: String(err.message).slice(0, 200) });
  }
});
// The certifiers' list and how to read a label, shared with the app.
let priceDomain = null;
import(require('url').pathToFileURL(path.join(__dirname, 'public/app/src/domain/prices.js')).href)
  .then((m) => { priceDomain = m; })
  .catch((err) => console.error('Price rules not loaded:', err.message));
// Products waiting for the owner's word: what families put on their lists
// first (most families first), then the newest in the catalog.
app.get('/api/admin/kosher', requireAuth, async (req, res) => {
  try {
    if (!(await isAdmin(req.authUserId))) return res.status(403).json({ error: 'not allowed' });
    const [{ count: products }, { data: owned }] = await Promise.all([
      supabaseAdmin.from('price_products').select('barcode', { count: 'exact', head: true }),
      allRows(() => supabaseAdmin.from('kosher_votes').select('barcode').eq('by_owner', true).order('barcode'))
    ]);
    const done = new Set((owned || []).map((x) => x.barcode));
    const q = String(req.query.q || '').trim().slice(0, 40);
    const fam = new Map();
    if (!q) {
      const { data: picked } = await supabaseAdmin.from('shopping_items').select('barcode,household_id').not('barcode', 'is', null).limit(5000);
      for (const r of picked || []) if (!done.has(r.barcode)) { const s = fam.get(r.barcode) || new Set(); s.add(r.household_id); fam.set(r.barcode, s); }
    }
    const top = [...fam.entries()].sort((a, b) => b[1].size - a[1].size).slice(0, 60).map(([c]) => c);
    const { data: bought } = top.length ? await supabaseAdmin.from('price_products').select('barcode,name,maker,qty,unit,kosher_cert').in('barcode', top) : { data: [] };
    let rows = supabaseAdmin.from('price_products').select('barcode,name,maker,qty,unit,kosher_cert').order('seen_at', { ascending: false }).limit(q ? 200 : 400);
    if (q) rows = rows.ilike('names', '%' + q.replace(/[%_,()]/g, ' ') + '%');
    const { data } = await rows;
    const first = (bought || []).map((p) => ({ ...p, fam: fam.get(p.barcode).size })).sort((a, b) => b.fam - a.fam);
    const seen = new Set(first.map((p) => p.barcode));
    const waiting = [...first, ...(data || []).filter((p) => !done.has(p.barcode) && !seen.has(p.barcode))].slice(0, q ? 200 : 60);
    return res.json({ products: products || 0, confirmed: done.size, waiting });
  } catch (err) {
    console.error('kosher list failed:', err.message);
    return res.status(500).json({ error: 'failed' });
  }
});
app.post('/api/admin/kosher', requireAuth, async (req, res) => {
  try {
    if (!(await isAdmin(req.authUserId))) return res.status(403).json({ error: 'not allowed' });
    const cert = String((req.body && req.body.cert) || '');
    const codes = (Array.isArray(req.body && req.body.barcodes) ? req.body.barcodes : []).map(String).filter((c) => /^[0-9]{4,20}$/.test(c)).slice(0, 200);
    if (!priceDomain || !priceDomain.isCert(cert) || !codes.length) return res.status(400).json({ error: 'bad request' });
    const level = priceDomain.certLevel(cert);
    const { error } = await supabaseAdmin.from('kosher_votes').upsert(codes.map((barcode) => ({ barcode, household_id: prices.OWNER_VOTE, level, cert, by_owner: true })), { onConflict: 'barcode,household_id' });
    if (error) throw error;
    return res.json({ ok: true, count: codes.length });
  } catch (err) {
    console.error('kosher confirm failed:', err.message);
    return res.status(500).json({ error: 'לא נשמר.' });
  }
});
// Kashrut from Open Food Facts for the most common products, once each and
// kept for good: started by the owner, a batch at a time, with a report.
const kosherOpenJob = kosherOpen.empty();
// The list to fill by hand or with an AI: the most common food products whose
// kashrut is unknown (also those the open database had nothing for), with
// their maker, for the owner to download.
app.get('/api/admin/kosher/todo', requireAuth, async (req, res) => {
  try {
    if (!(await isAdmin(req.authUserId))) return res.status(403).json({ error: 'not allowed' });
    if (!supabaseAdmin || !priceDomain) return res.status(503).json({ error: 'לא זמין כרגע.' });
    const limit = Math.max(1, Math.min(3000, Number(req.query.limit) || 2000));
    const { data: top, error } = await supabaseAdmin.rpc('price_kashrut_todo', { p_limit: 2000 });
    if (error) throw error;
    const { data: asked } = await supabaseAdmin.from('price_products').select('barcode,name').not('image_checked_at', 'is', null).is('kosher_cert', null).limit(2000);
    const { data: owned } = await allRows(() => supabaseAdmin.from('kosher_votes').select('barcode').eq('by_owner', true).order('barcode'));
    const done = new Set((owned || []).map((x) => x.barcode));
    const seen = new Set();
    const list = [...(top || []), ...(asked || [])].filter((p) => p && !done.has(p.barcode) && !seen.has(p.barcode) && seen.add(p.barcode) && !priceDomain.kashrutFree(p)).slice(0, limit);
    const makers = new Map();
    for (let i = 0; i < list.length; i += 150) {
      const { data } = await supabaseAdmin.from('price_products').select('barcode,maker').in('barcode', list.slice(i, i + 150).map((p) => p.barcode));
      for (const r of data || []) makers.set(r.barcode, r.maker || '');
    }
    return res.json({ products: list.map((p) => ({ barcode: p.barcode, name: p.name, maker: makers.get(p.barcode) || '', chains: p.chains ?? null })) });
  } catch (err) {
    console.error('kosher todo failed:', err.message);
    return res.status(500).json({ error: 'failed' });
  }
});
app.get('/api/admin/kosher/open', requireAuth, async (req, res) => {
  if (!(await isAdmin(req.authUserId))) return res.status(403).json({ error: 'not allowed' });
  return res.json(kosherOpenJob);
});
app.post('/api/admin/kosher/open', requireAuth, async (req, res) => {
  try {
    if (!(await isAdmin(req.authUserId))) return res.status(403).json({ error: 'not allowed' });
    if (!supabaseAdmin || !priceDomain) return res.status(503).json({ error: 'לא זמין כרגע.' });
    const limit = Math.max(1, Math.min(500, Number(req.body && req.body.limit) || 200));
    if (!kosherOpenJob.running) {
      kosherOpen.runBatch({
        db: {
          todo: async (n) => { const { data, error } = await supabaseAdmin.rpc('price_kashrut_todo', { p_limit: n }); if (error) throw error; return data || []; },
          save: async (barcode, row) => { await supabaseAdmin.from('price_products').update(row).eq('barcode', barcode); }
        },
        fetchFn: fetch, certFromText: priceDomain.certFromText, isFree: priceDomain.kashrutFree, limit, state: kosherOpenJob
      }).catch((err) => console.error('kosher open lookup failed:', err.message));
    }
    return res.json(kosherOpenJob);
  } catch (err) {
    console.error('kosher open start failed:', err.message);
    return res.status(500).json({ error: 'failed' });
  }
});
// The "כשרות" tab of the owner's dashboard: a queue of products, the
// sources for each, and the owner's decisions (server/kashrut.js).
let kashrutRules = null;
import(require('url').pathToFileURL(path.join(__dirname, 'public/app/src/domain/kashrutReview.js')).href)
  .then((m) => { kashrutRules = m; })
  .catch((err) => console.error('Kashrut rules not loaded:', err.message));
const kashrutApi = () => (supabaseAdmin && kashrutRules && priceDomain ? kashrut.makeKashrut({ db: supabaseAdmin, rules: kashrutRules, prices: priceDomain, ownerVote: prices.OWNER_VOTE }) : null);
const kashrutRoute = (fn) => async (req, res) => {
  try {
    if (!(await isAdmin(req.authUserId))) return res.status(403).json({ error: 'not allowed' });
    const k = kashrutApi();
    if (!k) return res.status(503).json({ error: 'לא זמין כרגע.' });
    const out = await fn(k, req);
    if (out === null) return res.status(404).json({ error: 'המוצר לא נמצא.' });
    if (out && out.error) return res.status(400).json(out);
    return res.json(out);
  } catch (err) {
    console.error('kashrut failed:', err.message);
    return res.status(500).json({ error: 'לא נשמר. נסו שוב.' });
  }
};
app.get('/api/admin/kashrut', requireAuth, kashrutRoute((k, req) => k.list({ view: String(req.query.view || 'todo'), q: String(req.query.q || ''), offset: Number(req.query.offset) || 0 })));
// Every food product still waiting, for a file to fill in outside the app,
// without the lists already handed out (server/data/kashrut-sent.json).
// It is built here in the background (server/kashrutFile.js): the owner
// starts it, can leave the app, and downloads when it is ready.
const kashrutFileJob = require('./server/kashrutFile').makeFileJob();
let kashrutCsv = null;
import(require('url').pathToFileURL(path.join(__dirname, 'public/app/src/domain/kashrutFile.js')).href)
  .then((m) => { kashrutCsv = m; })
  .catch((err) => console.error('Kashrut file rules not loaded:', err.message));
app.get('/api/admin/kashrut-file', requireAuth, kashrutRoute(() => kashrutFileJob.status()));
app.post('/api/admin/kashrut-file', requireAuth, kashrutRoute(async (k) => {
  if (!kashrutCsv) return { error: 'לא זמין כרגע.' };
  const c = await k.counts();
  const sizeText = (p) => priceDomain.sizeText(priceDomain.sizeOfProduct(p));
  return kashrutFileJob.start({
    kashrut: k,
    skip: require('./server/data/kashrut-sent.json'),
    total: (c.pending || 0) + (c.manual || 0) + (c.conflict || 0),
    toFiles: (list) => require('./server/kashrutFile').filesOf(list, { toCsvParts: kashrutCsv.toCsvParts, toCsvAll: kashrutCsv.toCsvAll, sizeText })
  });
}));
app.get('/api/admin/kashrut-file/:name', requireAuth, kashrutRoute((k, req) => kashrutFileJob.file(String(req.params.name))));
app.get('/api/admin/kashrut/:barcode', requireAuth, kashrutRoute((k, req) => k.detail(String(req.params.barcode))));
app.post('/api/admin/kashrut/:barcode/source', requireAuth, kashrutRoute((k, req) => k.addSource(String(req.params.barcode), req.body || {})));
app.post('/api/admin/kashrut/:barcode/verify', requireAuth, kashrutRoute((k, req) => k.verify(String(req.params.barcode), req.body || {})));
app.post('/api/admin/kashrut/:barcode/missing', requireAuth, kashrutRoute((k, req) => k.missing(String(req.params.barcode), req.body || {})));
// The owner's weekly summary (server/weekly.js): this week against the one before.
async function weeklyRows(since) {
  const [users, events, minutes, imports, questions, feedback, errors] = await Promise.all([
    listAllUsers(),
    allRows(() => supabaseAdmin.from('app_events').select('user_id,household_id,at').gte('at', since).order('at')),
    allRows(() => supabaseAdmin.from('usage_minutes').select('user_id,day,minutes').gte('day', since.slice(0, 10)).order('day')),
    allRows(() => supabaseAdmin.from('imports').select('created_by,created_at').gte('created_at', since).order('created_at')),
    allRows(() => supabaseAdmin.from('advisor_messages').select('author_id,created_at').eq('role', 'user').gte('created_at', since).order('created_at')),
    allRows(() => supabaseAdmin.from('feedback').select('user_id,created_at,last_at,last_by').or('created_at.gte.' + since + ',last_at.gte.' + since).order('created_at')),
    allRows(() => supabaseAdmin.from('app_errors').select('user_id,at').gte('at', since).order('at'))
  ]);
  for (const r of [events, minutes, imports, questions, feedback, errors]) if (r.error) throw r.error;
  const all = (users.data && users.data.users) || [];
  return { owners: await ownerIds(all), rows: { users: all, events: events.data, minutes: minutes.data, imports: imports.data, questions: questions.data, feedback: feedback.data, errors: errors.data } };
}
async function sendWeekly(req, { waiting, heavyAi }) {
  const week = weekly.weekOf();
  const { rows, owners } = await weeklyRows(week.fetchSince);
  const { data: health, error } = await supabaseAdmin.rpc('owner_health');
  if (error) console.error('owner_health failed:', error.message);
  const mail = weekly.weeklyMail({ stats: weekly.weekStats(rows, week, owners), week, health: error ? null : health, waiting, heavyAi, link: appLinkOf(req) + '?go=profile/admin#/home', origin: publicOrigin(req) });
  await sendMailWithFallback({ to: FEEDBACK_TO, ...mail });
}
// The owner's evening summary email (pg_cron job "owner-daily-digest").
let todaySummary = null;
import(require('url').pathToFileURL(path.join(__dirname, 'public/app/src/domain/people-health.js')).href)
  .then((m) => { todaySummary = m.todaySummary; })
  .catch((err) => console.error('People summary not loaded:', err.message));
app.post('/api/admin/daily/run', async (req, res) => {
  try {
    if (!(await checkCronSecret(req))) return res.status(401).json({ error: 'unauthorized' });
    if (!FEEDBACK_TO || !mailStatus().ready || !todaySummary) return res.status(503).json({ error: 'not ready' });
    // Two cron runs a day (20:45 and 21:45 UTC); only the one at 23:45 in Israel sends.
    if (ops.israelClock().hour !== 23 && !(req.body && req.body.now)) return res.json({ ok: true, skipped: 'not 23:00 in Israel' });
    const { day, items } = await todayItems();
    const { count } = await supabaseAdmin.from('feedback').select('id', { count: 'exact', head: true }).eq('closed', false).eq('archived', false).eq('last_by', 'user');
    // Homes past half of the monthly AI limit: a heads-up before anyone is stopped.
    const { data: heavy } = await supabaseAdmin.from('ai_usage').select('household_id,count').eq('month', israelToday().slice(0, 7)).gte('count', AI_HEADS_UP);
    const { data: srvErr } = await supabaseAdmin.from('app_errors').select('message').eq('source', 'server').gte('at', new Date(Date.now() - 24 * 3600 * 1000).toISOString()).limit(2000);
    const mail = ops.ownerDigestMail({ day, summary: todaySummary(items), items, waiting: count || 0, link: appLinkOf(req), heavyAi: (heavy || []).map((h) => Number(h.count) || 0), serverErrors: serverErrors.serverErrorSummary(srvErr || []) });
    await sendMailWithFallback({ to: FEEDBACK_TO, ...mail });
    // Saturday night: the weekly summary too (or on demand with { weekly: true }).
    const saturday = new Date(weekly.israelDate(Date.now()) + 'T12:00:00Z').getUTCDay() === 6;
    let sentWeekly = false;
    if (saturday || (req.body && req.body.weekly)) {
      try { await sendWeekly(req, { waiting: count || 0, heavyAi: (heavy || []).length }); sentWeekly = true; } catch (err) { console.error('weekly summary failed:', err.message); }
    }
    return res.json({ ok: true, people: items.length, weekly: sentWeekly });
  } catch (err) {
    console.error('owner digest failed:', err.message);
    return res.status(500).json({ error: 'failed' });
  }
});
// "Tell your friends": this person's link code and how many joined with it.
app.get('/api/share', requireAuth, async (req, res) => {
  try {
    const code = ops.refCode(req.authUserId, ADMIN_SALT);
    const { count } = await supabaseAdmin.from('referrals').select('user_id', { count: 'exact', head: true }).eq('ref_code', code);
    return res.json({ code, joined: count || 0 });
  } catch (err) { return res.status(500).json({ error: 'failed' }); }
});
// A thank-you to the person whose link it was: once per friend who joins
// (the referral row is unique per new account), never to the owner, and
// not to someone who turned off emails from us.
async function thankSharer(ref, req) {
  if (!mailStatus().ready) return;
  const { data } = await listAllUsers();
  const u = ((data && data.users) || []).find((x) => ops.refCode(x.id, ADMIN_SALT) === ref);
  if (!u || !u.email || isOwnerEmail(u.email)) return;
  const { data: pref } = await supabaseAdmin.from('mail_prefs').select('news').eq('user_id', u.id).maybeSingle();
  if (pref && pref.news === false) return;
  if (await mailedThisWeek(u.id)) return;
  // Marked first, once per friend who joined: never sent twice.
  const campaign = 'thanks-' + req.authUserId;
  const { error } = await supabaseAdmin.from('mail_sent').insert({ user_id: u.id, campaign });
  if (error) return;
  const { count } = await supabaseAdmin.from('referrals').select('user_id', { count: 'exact', head: true }).eq('ref_code', ref);
  const unsub = unsubLinkFor(u.id, publicOrigin(req), 'news');
  try {
    await sendMailWithFallback({ to: u.email, ...ops.thanksMail({ joined: count || 1, link: appLinkOf(req), unsubLink: unsub }), headers: unsubHeaders(unsub) });
  } catch (err) {
    await supabaseAdmin.from('mail_sent').update({ ok: false }).eq('user_id', u.id).eq('campaign', campaign);
    throw err;
  }
}
// Did we already email this person this week (anything they did not ask for)?
async function mailedThisWeek(userId) {
  const since = new Date(Date.now() - 7 * 86400000).toISOString();
  const { data, error } = await supabaseAdmin.from('mail_sent').select('campaign,sent_at,ok').eq('user_id', userId).gte('sent_at', since);
  if (error) return true; // not sure: better no email than a second one
  return ops.mailedThisWeek(data || []);
}
// A new person who came from a friend's link. Counted once, only for an
// account made in the last 14 days, and never for one's own link.
app.post('/api/share/joined', requireAuth, async (req, res) => {
  try {
    const ref = String((req.body && req.body.ref) || '');
    if (!/^[0-9a-f]{6}$/.test(ref)) return res.status(400).json({ error: 'bad request' });
    if (ref === ops.refCode(req.authUserId, ADMIN_SALT)) return res.json({ ok: false });
    const { data } = await supabaseAdmin.auth.admin.getUserById(req.authUserId);
    const made = data && data.user && new Date(data.user.created_at).getTime();
    if (!made || Date.now() - made > 14 * 86400000) return res.json({ ok: false });
    const { error } = await supabaseAdmin.from('referrals').insert({ user_id: req.authUserId, ref_code: ref });
    if (!error) thankSharer(ref, req).catch((err) => console.error('thanks mail failed:', err.message));
    return res.json({ ok: !error });
  } catch (err) { return res.status(500).json({ error: 'failed' }); }
});
// One person's email, only when the owner asks for it (to write to them).
app.get('/api/admin/email', requireAuth, async (req, res) => {
  if (!(await isAdmin(req.authUserId))) return res.status(403).json({ error: 'not allowed' });
  const who = String(req.query.who || '').slice(0, 20);
  if (!/^#[0-9a-f]{6}$/.test(who)) return res.status(400).json({ error: 'bad request' });
  const { data } = await listAllUsers();
  const u = ((data && data.users) || []).find((x) => ops.alias(x.id, ADMIN_SALT) === who);
  if (!u) return res.status(404).json({ error: 'not found' });
  console.log('owner viewed an email:', who);
  return res.json({ email: u.email || '' });
});

// The live count alone, refreshed every few seconds on the dashboard.
app.get('/api/admin/live', requireAuth, async (req, res) => {
  if (!(await isAdmin(req.authUserId))) return res.status(403).json({ error: 'not allowed' });
  return res.json(presence.snapshot(Date.now(), await ownerIds().catch(() => [])));
});

// ═══ one-time emails from the dashboard (the owner reads, then sends) ═══
async function campaignData() {
  const [{ data: people }, { data: members }, { data: spans }, { data: sent }, { data: oldSent }, { data: off }, { data: emptyFails }, { data: uploads }] = await Promise.all([
    listAllUsers(),
    allRows(() => supabaseAdmin.from('memberships').select('user_id,household_id,created_at').order('created_at', { ascending: true })),
    supabaseAdmin.rpc('ops_tx_span'),
    allRows(() => supabaseAdmin.from('mail_sent').select('user_id,campaign,sent_at,ok').order('sent_at')),
    allRows(() => supabaseAdmin.from('reengage_sent').select('user_id').order('user_id')),
    allRows(() => supabaseAdmin.from('mail_prefs').select('user_id').eq('news', false).order('user_id')),
    // Excel statements read as empty (a fault of ours, fixed on 11.11), and uploads that went.
    supabaseAdmin.from('app_errors').select('user_id,at').like('message', 'הקובץ ריק%').like('path', 'import:xls%').not('user_id', 'is', null).limit(500),
    supabaseAdmin.from('app_events').select('user_id,at').eq('name', 'import_done').gte('at', new Date(Date.now() - 60 * 86400000).toISOString()).limit(5000)
  ]);
  // Failed that way, and no upload went after it.
  const lastFail = new Map();
  for (const f of emptyFails || []) if (!lastFail.has(f.user_id) || f.at > lastFail.get(f.user_id)) lastFail.set(f.user_id, f.at);
  const failed = [...lastFail].filter(([id, at]) => !(uploads || []).some((u) => u.user_id === id && u.at > at)).map(([id]) => id);
  // A person's first household, as the app opens it.
  const first = new Map();
  for (const m of members || []) if (!first.has(m.user_id)) first.set(m.user_id, m);
  return {
    users: (people && people.users) || [], members: [...first.values()], spans: spans || [],
    sent: [...(sent || []), ...(oldSent || []).map((r) => ({ user_id: r.user_id, campaign: 'start' }))], owners: (people && people.users || []).filter((u) => isOwnerEmail(u.email)).map((u) => String(u.email).toLowerCase()),
    stopped: (off || []).map((r) => r.user_id),
    failed, uploads: uploads || []
  };
}
const appLinkOf = (req) => (process.env.PUBLIC_URL || (req.protocol + '://' + req.get('host'))).replace(/\/$/, '') + '/app/';
const mailStatus = () => ops.mailReady({ brevo: !!(BREVO_API_KEY && BREVO_FROM), resendKey: RESEND_API_KEY, resendFrom: RESEND_FROM, smtp: !!mailer });
// How an email looks, with its design, for the dashboard's preview (shown in
// a frame there). The wording is not private: it is the same for everyone.
app.get('/mail-preview/:campaign', (req, res) => {
  const mail = ops.CAMPAIGNS.includes(req.params.campaign) ? ops.campaignMail(req.params.campaign, appLinkOf(req), appLinkOf(req).replace(/\/app\/$/, '') + '/unsubscribe?k=news') : null;
  if (!mail) return res.status(404).end();
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; frame-ancestors 'self'; base-uri 'none'; form-action 'none'");
  res.setHeader('Cache-Control', 'no-cache');
  return res.type('html').send(mail.html);
});
app.get('/api/admin/reengage', requireAuth, async (req, res) => {
  if (!(await isAdmin(req.authUserId))) return res.status(403).json({ error: 'not allowed' });
  try {
    const [d, { data: clicks }] = await Promise.all([
      campaignData(),
      allRows(() => supabaseAdmin.from('app_events').select('user_id,name,at').like('name', 'mail_click_%').order('at'))
    ]);
    const link = appLinkOf(req);
    const st = ops.campaignStats(d.sent, d.stopped);
    const out = { sent: d.sent, clicks: clicks || [], uploads: d.uploads, stopped: d.stopped };
    const results = ops.campaignResults(out);
    const campaigns = ops.ON_BOARD.map((id) => ({ id, title: ops.campaignTitle(id), count: ops.campaignList(id, d).length, preview: ops.campaignMail(id, link), image: ops.campaignImage(id), done: { sent: 0, failed: 0, last: null, ...(st.byCampaign[id] || {}), clicked: 0, uploaded: 0, ...(results[id] || {}) } }));
    return res.json({ campaigns, stopped: st.stopped, kpis: ops.mailKpis(out), mail: mailStatus() });
  } catch (err) { return res.status(500).json({ error: 'failed' }); }
});
// The history of our emails, for the owner: who got which, when, whether
// it went, whether they clicked it, and who asked to stop.
app.get('/api/admin/mail/history', requireAuth, async (req, res) => {
  if (!(await isAdmin(req.authUserId))) return res.status(403).json({ error: 'not allowed' });
  try {
    const [{ data: people }, { data: sent }, { data: clicks }, { data: stops }, { data: uploads }] = await Promise.all([
      listAllUsers(),
      allRows(() => supabaseAdmin.from('mail_sent').select('user_id,campaign,sent_at,ok').order('sent_at', { ascending: false })),
      allRows(() => supabaseAdmin.from('app_events').select('user_id,name,at').like('name', 'mail_click_%').order('at')),
      allRows(() => supabaseAdmin.from('mail_prefs').select('user_id,updated_at').eq('news', false).order('user_id')),
      allRows(() => supabaseAdmin.from('app_events').select('user_id,at').eq('name', 'import_done').gte('at', new Date(Date.now() - 120 * 86400000).toISOString()).order('at'))
    ]);
    const ids = [...new Set([...(sent || []), ...(stops || [])].map((r) => r.user_id))];
    const names = await feedbackNames(ids);
    return res.json(ops.mailHistory({ sent: sent || [], clicks: clicks || [], uploads: uploads || [], stops: stops || [], users: (people && people.users) || [], names, alias: (id) => ops.alias(id, ADMIN_SALT) }));
  } catch (err) {
    console.error('mail history failed:', err.message);
    return res.status(500).json({ error: 'failed' });
  }
});
app.post('/api/admin/reengage', requireAuth, async (req, res) => {
  if (!(await isAdmin(req.authUserId))) return res.status(403).json({ error: 'not allowed' });
  const asked = req.body && req.body.campaign;
  if (asked && !ops.ON_BOARD.includes(asked)) return res.status(400).json({ error: 'המייל הזה כבר לא נשלח.' });
  const campaign = asked || 'start';
  const mail = ops.campaignMail(campaign, appLinkOf(req));
  try {
    // A test goes only to the owner's own address, and marks no one.
    if (req.body && req.body.test) {
      const { data } = await supabaseAdmin.auth.admin.getUserById(req.authUserId);
      const to = data && data.user && data.user.email;
      if (!to) return res.status(400).json({ error: 'no email' });
      const own = unsubLinkFor(req.authUserId, publicOrigin(req), 'news');
      try { const r = await sendMailWithFallback({ to, ...ops.campaignMail(campaign, appLinkOf(req), own), subject: '[ניסיון] ' + mail.subject, headers: unsubHeaders(own) }); return res.json({ test: true, to, provider: r && r.provider }); } catch (err) { console.error('test mail failed:', err.message); return res.status(502).json({ error: ops.mailErrorText(err) }); }
    }
    if (!mailStatus().ready) return res.status(503).json({ error: 'השרת עוד לא מוגדר לשלוח מיילים למשתמשים.' });
    const all = ops.campaignList(campaign, await campaignData());
    // A few at a time, so the dashboard can show the real progress.
    const limit = Math.max(1, Math.min(50, Number(req.body && req.body.limit) || 50));
    const list = all.slice(0, limit);
    let sent = 0, failed = 0, lastError = '';
    for (const u of list) {
      // Checked again right before: something else may have gone out since the list was made.
      if (await mailedThisWeek(u.id)) continue;
      // Marked first: a person never gets the same email twice, even if this is pressed again.
      const { error } = await supabaseAdmin.from('mail_sent').insert({ user_id: u.id, campaign });
      // Not marked, so not sent (it could go twice otherwise); said, not skipped quietly.
      if (error) { failed++; lastError = 'המייל לא נשלח: מסד הנתונים לא קיבל את הרישום (' + String(error.message || '').slice(0, 120) + ')'; console.error('mail_sent insert failed:', error.message); continue; }
      const unsub = unsubLinkFor(u.id, publicOrigin(req), 'news');
      try { await sendMailWithFallback({ to: u.email, ...ops.campaignMail(campaign, appLinkOf(req), unsub), headers: unsubHeaders(unsub) }); sent++; } catch (err) {
        failed++; lastError = ops.mailErrorText(err);
        // Still marked (not sent again by itself), but counted as failed on the dashboard.
        await supabaseAdmin.from('mail_sent').update({ ok: false }).eq('user_id', u.id).eq('campaign', campaign);
      }
      await delay(400);
    }
    return res.json({ sent, failed, left: all.length - list.length, error: lastError || undefined });
  } catch (err) {
    console.error('campaign failed:', err.message);
    return res.status(500).json({ error: 'failed' });
  }
});

// ═══ two-step login: status, and the code by email ═══
const MFA_SALT = process.env.MFA_SALT || process.env.ADMIN_SALT || '';
const mfaMailLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 5, standardHeaders: true, legacyHeaders: false, keyGenerator: (req) => req.authUserId || req.ip, message: { error: 'שלחנו כבר כמה קודים. נסו שוב בעוד רבע שעה.' } });
const mfaTryLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false, keyGenerator: (req) => req.authUserId || req.ip, message: { error: 'יותר מדי ניסיונות. נסו שוב בעוד רבע שעה.' } });
async function emailOf(req) {
  if (req.authEmail) return req.authEmail;
  const { data } = await supabaseAdmin.auth.admin.getUserById(req.authUserId);
  return (data && data.user && data.user.email) || '';
}
app.get('/api/2fa/status', requireAuth, async (req, res) => {
  try {
    const st = await mfaStateOf(req);
    return res.json({ ...st, mailReady: mailStatus().ready, email: undefined, emailOn: !!st.email, emailMasked: ops.maskEmail(await emailOf(req)) });
  } catch (err) { return res.status(500).json({ error: 'failed' }); }
});
app.post('/api/2fa/email/send', requireAuth, mfaMailLimiter, async (req, res) => {
  try {
    const purpose = req.body && req.body.purpose === 'enable' ? 'enable' : 'login';
    if (purpose === 'login') {
      const st = await mfaStateOf(req);
      if (!st.email) return res.status(400).json({ error: 'קוד במייל לא מופעל בחשבון הזה.' });
    }
    const to = await emailOf(req);
    if (!to) return res.status(400).json({ error: 'אין כתובת מייל בחשבון.' });
    const code = ops.makeCode();
    const { error } = await supabaseAdmin.from('mfa_email_codes').upsert({ user_id: req.authUserId, code_hash: ops.hashCode(code, req.authUserId, MFA_SALT), purpose, expires_at: new Date(Date.now() + ops.CODE_TTL_MS).toISOString(), attempts: 0, sent_at: new Date().toISOString() });
    if (error) throw error;
    try { await sendMailWithFallback({ to, ...ops.codeMail(code, purpose) }); } catch (err) { return res.status(502).json({ error: ops.mailErrorText(err) }); }
    return res.json({ sent: true, to: ops.maskEmail(to) });
  } catch (err) { console.error('2fa send failed:', err.message); return res.status(500).json({ error: 'לא הצלחנו לשלוח קוד. נסו שוב.' }); }
});
// Checks the code; on success the code is used up and this session passes.
async function useEmailCode(req, purpose) {
  const { data: row } = await supabaseAdmin.from('mfa_email_codes').select('*').eq('user_id', req.authUserId).maybeSingle();
  const result = ops.checkCode(row, req.body && req.body.code, { userId: req.authUserId, salt: MFA_SALT, purpose });
  if (result === 'wrong') await supabaseAdmin.from('mfa_email_codes').update({ attempts: (row.attempts || 0) + 1 }).eq('user_id', req.authUserId);
  if (result !== 'ok') return result;
  await supabaseAdmin.from('mfa_email_codes').delete().eq('user_id', req.authUserId);
  const sid = ops.tokenClaims(req.authToken).sessionId;
  if (sid) await supabaseAdmin.from('mfa_email_sessions').upsert({ session_id: sid, user_id: req.authUserId, verified_at: new Date().toISOString() });
  mfaCache.delete(req.authToken);
  return 'ok';
}
app.post('/api/2fa/email/verify', requireAuth, mfaTryLimiter, async (req, res) => {
  try {
    const r = await useEmailCode(req, 'login');
    return r === 'ok' ? res.json({ ok: true }) : res.status(400).json({ error: ops.CODE_ERRORS[r] });
  } catch (err) { console.error('2fa verify failed:', err.message); return res.status(500).json({ error: 'הבדיקה נכשלה. נסו שוב.' }); }
});
app.post('/api/2fa/email/enable', requireAuth, mfaTryLimiter, async (req, res) => {
  try {
    // Turning it on from a session that has not passed an existing two-step is not allowed.
    const st = await mfaStateOf(req);
    if (st.required && !st.ok) return res.status(403).json({ error: 'צריך לאשר את הכניסה בקוד', mfa: true });
    const r = await useEmailCode(req, 'enable');
    if (r !== 'ok') return res.status(400).json({ error: ops.CODE_ERRORS[r] });
    const { error } = await supabaseAdmin.from('mfa_email').upsert({ user_id: req.authUserId, enabled: true, updated_at: new Date().toISOString() });
    if (error) throw error;
    mfaCache.delete(req.authToken);
    return res.json({ ok: true });
  } catch (err) { console.error('2fa enable failed:', err.message); return res.status(500).json({ error: 'ההפעלה נכשלה. נסו שוב.' }); }
});
app.post('/api/2fa/email/disable', requireAuth, async (req, res) => {
  try {
    const st = await mfaStateOf(req);
    if (st.required && !st.ok) return res.status(403).json({ error: 'צריך לאשר את הכניסה בקוד', mfa: true });
    // For an account with a password it is required, unless an app code protects it instead.
    if (st.mandatory && !st.totp) return res.status(400).json({ error: 'בחשבון עם סיסמה הקוד במייל הוא חובה. אפשר להפעיל קוד מאפליקציה במקומו, ואז לכבות את המייל.' });
    const { error } = await supabaseAdmin.from('mfa_email').upsert({ user_id: req.authUserId, enabled: false, updated_at: new Date().toISOString() });
    if (error) throw error;
    mfaCache.delete(req.authToken);
    return res.json({ ok: true });
  } catch (err) { return res.status(500).json({ error: 'הכיבוי נכשל. נסו שוב.' }); }
});

// ═══ starting over: the owner empties the household's money records ═══
// A code by email (purpose 'reset') plus the typed words. Everything goes to
// the recycle bin as one batch (30 days); the other members get an email.
const START_OVER_WORD = 'להתחיל מחדש';
async function startOverTarget(req) {
  const { data } = await supabaseAdmin.from('memberships').select('household_id,role').eq('user_id', req.authUserId);
  return ops.startOverHousehold(data, req.body && req.body.householdId);
}
const START_OVER_ERRORS = { not_owner: 'רק מי שפתח את הבית יכול להתחיל מחדש.', which: 'יש לך יותר מבית אחד. פתחו את הבית שרוצים לנקות ונסו שוב.' };
app.post('/api/household/start-over/code', requireAuth, mfaMailLimiter, async (req, res) => {
  try {
    if (!supabaseAdmin) return res.status(503).json({ error: 'not configured' });
    const t = await startOverTarget(req);
    if (t.error) return res.status(403).json({ error: START_OVER_ERRORS[t.error] });
    const to = await emailOf(req);
    if (!to) return res.status(400).json({ error: 'אין כתובת מייל בחשבון.' });
    const code = ops.makeCode();
    const { error } = await supabaseAdmin.from('mfa_email_codes').upsert({ user_id: req.authUserId, code_hash: ops.hashCode(code, req.authUserId, MFA_SALT), purpose: 'reset', expires_at: new Date(Date.now() + ops.CODE_TTL_MS).toISOString(), attempts: 0, sent_at: new Date().toISOString() });
    if (error) throw error;
    try { await sendMailWithFallback({ to, ...ops.codeMail(code, 'reset') }); } catch (err) { return res.status(502).json({ error: ops.mailErrorText(err) }); }
    return res.json({ sent: true, to: ops.maskEmail(to) });
  } catch (err) { console.error('start-over code failed:', err.message); return res.status(500).json({ error: 'לא הצלחנו לשלוח קוד. נסו שוב.' }); }
});
app.post('/api/household/start-over', requireAuth, mfaTryLimiter, async (req, res) => {
  try {
    if (!supabaseAdmin) return res.status(503).json({ error: 'not configured' });
    if (String((req.body || {}).confirm || '').trim() !== START_OVER_WORD) return res.status(400).json({ error: 'כדי לאשר, כתבו: ' + START_OVER_WORD });
    const t = await startOverTarget(req);
    if (t.error) return res.status(403).json({ error: START_OVER_ERRORS[t.error] });
    // The code is checked here, not with useEmailCode: it must not count as a passed login.
    const { data: row } = await supabaseAdmin.from('mfa_email_codes').select('*').eq('user_id', req.authUserId).maybeSingle();
    const result = ops.checkCode(row, req.body && req.body.code, { userId: req.authUserId, salt: MFA_SALT, purpose: 'reset' });
    if (result === 'wrong') await supabaseAdmin.from('mfa_email_codes').update({ attempts: (row.attempts || 0) + 1 }).eq('user_id', req.authUserId);
    if (result !== 'ok') return res.status(400).json({ error: ops.CODE_ERRORS[result] });
    await supabaseAdmin.from('mfa_email_codes').delete().eq('user_id', req.authUserId);
    const batch = crypto.randomUUID();
    const { data: removed, error } = await supabaseAdmin.rpc('start_over', { p_household: t.household, p_batch: batch });
    if (error) {
      if (/START_OVER_ONCE_A_DAY/.test(error.message || '')) return res.status(429).json({ error: 'כבר התחלתם מחדש היום. אפשר שוב מחר.' });
      throw error;
    }
    console.log('[start-over]', req.authUserId, 'household', t.household, 'rows', removed);
    // The other members hear about it, with the way back.
    const { data: members } = await supabaseAdmin.from('memberships').select('user_id,display_name').eq('household_id', t.household);
    const me = (members || []).find((m) => m.user_id === req.authUserId);
    const notice = ops.startOverMail(me && me.display_name);
    let told = 0;
    for (const m of (members || []).filter((x) => x.user_id !== req.authUserId)) {
      try {
        const { data: u } = await supabaseAdmin.auth.admin.getUserById(m.user_id);
        const addr = u && u.user && u.user.email;
        if (addr) { await sendMailWithFallback({ to: addr, ...notice }); told += 1; }
      } catch (err) { console.error('start-over notice failed:', err.message); }
    }
    return res.json({ ok: true, removed: removed || 0, batch, told });
  } catch (err) { console.error('start-over failed:', err.message); return res.status(500).json({ error: 'המחיקה לא הושלמה. נסו שוב.' }); }
});

// ═══ requests from users (a problem or an idea) ═══
// Saved, and the owner gets an email at once. The owner answers from the
// dashboard; the person sees the status and the answer in the app.
const feedbackLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 10, standardHeaders: true, legacyHeaders: false, keyGenerator: (req) => req.authUserId || req.ip, message: { error: 'שלחתם הרבה פניות בשעה האחרונה. נסו שוב מאוחר יותר.' } });
app.post('/api/feedback', requireAuth, feedbackLimiter, async (req, res) => {
  try {
    if (!supabaseAdmin) return res.status(503).json({ error: 'not configured' });
    const row = ops.cleanFeedback(req.body, req.authUserId);
    if (!row) return res.status(400).json({ error: 'כתבו לפחות כמה מילים.' });
    const { data, error } = await supabaseAdmin.from('feedback').insert(row).select('id,created_at').single();
    if (error) throw error;
    const who = (await feedbackNames([req.authUserId]))[req.authUserId] || ops.alias(req.authUserId, ADMIN_SALT);
    const label = { bug: 'תקלה', idea: 'הצעה', other: 'פנייה' }[row.kind];
    const esc = (t) => String(t).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
    // The email never holds the person's address: the answer goes through the app.
    sendMailWithFallback({
      to: FEEDBACK_TO, subject: `${label} חדשה מ-${who}`,
      text: `${label} מ-${who} (מסך: ${row.screen || '-'}, ${row.device || '-'})\n\n${row.text}\n\nלענות ולסמן טיפול: לוח הבעלים באפליקציה.`,
      html: `<div dir="rtl" style="font-family:Arial,sans-serif"><b>${label}</b> מ-${who} <small>(מסך: ${esc(row.screen || '-')}, ${esc(row.device || '-')})</small><p style="white-space:pre-wrap">${esc(row.text)}</p><p style="color:#777">לענות ולסמן טיפול: לוח הבעלים באפליקציה.</p></div>`
    }).catch((err) => console.error('feedback mail failed:', err.message));
    return res.json({ ok: true, id: data.id });
  } catch (err) {
    console.error('feedback failed:', err.message);
    return res.status(500).json({ error: 'הפנייה לא נשלחה. נסו שוב.' });
  }
});
// The owner's inbox: every request as a short conversation. The owner sees
// the person's first name from the app (or a label when there is none),
// never their email.
const FEEDBACK_COLS = 'id,user_id,kind,text,screen,device,status,owner_note,created_at,updated_at,pinned,archived,closed,helped,last_at,last_by,owner_seen_at,user_seen_at';
async function feedbackNames(ids) {
  if (!ids.length) return {};
  const { data } = await supabaseAdmin.from('memberships').select('user_id,display_name').in('user_id', ids);
  const out = {};
  for (const m of data || []) if (!out[m.user_id]) out[m.user_id] = ops.firstName(m.display_name);
  return out;
}
app.get('/api/admin/feedback', requireAuth, async (req, res) => {
  if (!(await isAdmin(req.authUserId))) return res.status(403).json({ error: 'not allowed' });
  const { data, error } = await supabaseAdmin.from('feedback').select(FEEDBACK_COLS).order('last_at', { ascending: false }).limit(300);
  if (error) return res.status(500).json({ error: 'failed' });
  const rows = data || [];
  const ids = rows.map((f) => f.id);
  const { data: msgs } = ids.length ? await supabaseAdmin.from('feedback_messages').select('feedback_id,author,text,created_at,image').in('feedback_id', ids).order('created_at', { ascending: true }) : { data: [] };
  const names = await feedbackNames([...new Set(rows.map((f) => f.user_id))]);
  // The owner's unsent answers (a missing table only means none yet).
  const { data: drafts } = ids.length ? await supabaseAdmin.from('feedback_drafts').select('feedback_id,text').in('feedback_id', ids) : { data: [] };
  const draftOf = {};
  for (const d of drafts || []) draftOf[d.feedback_id] = d.text;
  // Set aside until a day ("למחר"); a missing table only means none.
  const { data: snoozes } = ids.length ? await supabaseAdmin.from('feedback_snooze').select('feedback_id,until,snoozed_at').in('feedback_id', ids) : { data: [] };
  const snoozeOf = {};
  for (const z of snoozes || []) snoozeOf[z.feedback_id] = { until: z.until, at: z.snoozed_at };
  const by = {};
  for (const m of msgs || []) (by[m.feedback_id] = by[m.feedback_id] || []).push(m);
  return res.json({ items: rows.map((f) => ops.threadView(f, by[f.id] || [], { name: names[f.user_id] || '', label: ops.alias(f.user_id, ADMIN_SALT), draft: draftOf[f.id] || '', snooze: snoozeOf[f.id] || null })) });
});
// Answer (and close, or ask and keep open), a note only the owner sees,
// status, pin, archive, unread/seen.
app.post('/api/admin/feedback/:id', requireAuth, async (req, res) => {
  if (!(await isAdmin(req.authUserId))) return res.status(403).json({ error: 'not allowed' });
  // The reply box, kept as it is typed (nothing is sent to the person).
  const draft = ops.ownerDraft(req.body);
  if (draft !== undefined) {
    const fid = String(req.params.id);
    const q = draft.trim()
      ? supabaseAdmin.from('feedback_drafts').upsert({ feedback_id: fid, text: draft, updated_at: new Date().toISOString() }, { onConflict: 'feedback_id' })
      : supabaseAdmin.from('feedback_drafts').delete().eq('feedback_id', fid);
    const { error: dErr } = await q;
    if (dErr) return res.status(500).json({ error: 'failed' });
    return res.json({ ok: true });
  }
  // Set aside until a day, or back now (nothing is sent to the person).
  const snooze = ops.ownerSnooze(req.body);
  if (snooze !== undefined) {
    const fid = String(req.params.id);
    const q = snooze
      ? supabaseAdmin.from('feedback_snooze').upsert({ feedback_id: fid, until: snooze, snoozed_at: new Date().toISOString() }, { onConflict: 'feedback_id' })
      : supabaseAdmin.from('feedback_snooze').delete().eq('feedback_id', fid);
    const { error: zErr } = await q;
    if (zErr) return res.status(500).json({ error: 'failed' });
    return res.json({ ok: true });
  }
  const act = ops.ownerAction(req.body);
  if (!act) return res.status(400).json({ error: 'bad request' });
  const id = String(req.params.id);
  const { data, error } = await supabaseAdmin.from('feedback').update(act.row).eq('id', id).select('id,user_id,text').maybeSingle();
  if (error || !data) return res.status(404).json({ error: 'not found' });
  // Closed: its pictures are no longer needed.
  if (act.row && act.row.closed === true) removeFeedbackImages(id);
  const rows = [];
  if (act.note) rows.push({ feedback_id: id, author: 'note', text: act.note });
  if (act.message) rows.push({ feedback_id: id, author: 'owner', text: act.message });
  if (rows.length) {
    const { error: mErr } = await supabaseAdmin.from('feedback_messages').insert(rows);
    if (mErr) return res.status(500).json({ error: 'failed' });
  }
  // Sent: the draft it came from is done.
  if (act.message) supabaseAdmin.from('feedback_drafts').delete().eq('feedback_id', id).then(() => {}, () => {});
  // An answer reaches the person as a notification and, if asked, by email.
  let mailed = false;
  if (act.message) {
    sendPushToUser(data.user_id, { title: 'יש תשובה לפנייה שלך', body: act.message.slice(0, 140), url: '/app/?go=profile%2Ffeedback#/home' }).catch(() => {});
    if (req.body.mail !== false) {
      try {
        const { data: u } = await supabaseAdmin.auth.admin.getUserById(data.user_id);
        const to = u && u.user && u.user.email;
        if (to && mailStatus().ready) { await sendMailWithFallback({ to, ...ops.answerMail({ question: data.text, answer: act.message, link: appLinkOf(req) }) }); mailed = true; }
      } catch (err) { console.error('answer mail failed:', err.message); }
    }
  }
  return res.json({ ok: true, mailed });
});
const CHANGES = require('./server/changes');
// What can be seen about the person now, to tell whether their problem is
// gone: their household's setup and what happened since they wrote. No
// amounts, no text they typed elsewhere.
async function draftFacts(userId, since) {
  const out = [];
  try {
    const { data: m } = await supabaseAdmin.from('memberships').select('household_id').eq('user_id', userId).order('created_at', { ascending: true }).limit(1).maybeSingle();
    if (!m) out.push('אין לו עדיין משק בית (לא סיים הרשמה).');
    else {
      const [{ count: cats }, { count: txs }, { count: noCat }] = await Promise.all([
        supabaseAdmin.from('categories').select('id', { count: 'exact', head: true }).eq('household_id', m.household_id),
        supabaseAdmin.from('transactions').select('id', { count: 'exact', head: true }).eq('household_id', m.household_id),
        supabaseAdmin.from('transactions').select('id', { count: 'exact', head: true }).eq('household_id', m.household_id).is('category_id', null)
      ]);
      out.push('קטגוריות במשק הבית: ' + (cats || 0) + '. תנועות: ' + (txs || 0) + ', מהן בלי קטגוריה: ' + (noCat || 0) + '.');
    }
    const [{ data: ev }, { data: er }] = await Promise.all([
      supabaseAdmin.from('app_events').select('name,at').eq('user_id', userId).gte('at', since).order('at', { ascending: false }).limit(200),
      supabaseAdmin.from('app_errors').select('message,at').eq('user_id', userId).gte('at', since).order('at', { ascending: false }).limit(20)
    ]);
    const opens = (ev || []).filter((e) => e.name === 'app_open');
    out.push(opens.length ? 'נכנס לאפליקציה ' + opens.length + ' פעמים מאז שכתב, לאחרונה ב-' + String(opens[0].at).slice(0, 16).replace('T', ' ') + '.' : 'לא נכנס לאפליקציה מאז שכתב.');
    const fails = (ev || []).filter((e) => e.name === 'import_fail').length;
    if (fails) out.push('העלאת פירוט נכשלה ' + fails + ' פעמים מאז שכתב.');
    out.push((er || []).length ? 'שגיאות מאז שכתב: ' + [...new Set(er.map((e) => String(e.message).slice(0, 80)))].slice(0, 3).join(' | ') : 'אין שגיאות מאז שכתב.');
  } catch (_e) { /* the draft still works without them */ }
  return out;
}
// A draft answer written by the AI from where things stand, for the owner to
// read, change and send (never sent by itself).
app.post('/api/admin/feedback/:id/draft', requireAuth, async (req, res) => {
  try {
    if (!(await isAdmin(req.authUserId))) return res.status(403).json({ error: 'not allowed' });
    const id = String(req.params.id);
    const { data: f } = await supabaseAdmin.from('feedback').select('id,user_id,kind,text,created_at').eq('id', id).maybeSingle();
    if (!f) return res.status(404).json({ error: 'not found' });
    const { data: msgs } = await supabaseAdmin.from('feedback_messages').select('author,text,created_at').eq('feedback_id', id).order('created_at', { ascending: true });
    const name = (await feedbackNames([f.user_id]))[f.user_id] || '';
    const facts = await draftFacts(f.user_id, f.created_at);
    const prompt = ops.draftPrompt({ status: req.body && req.body.status, hint: req.body && req.body.hint, kind: f.kind, name, messages: [{ author: 'user', text: f.text }, ...(msgs || [])], guide: APP_GUIDE, changes: CHANGES.slice(0, 25), facts, askedAt: f.created_at });
    if (!prompt) return res.status(400).json({ error: 'bad request' });
    const ai = await generateWithFallback({ prompt, text: '', maxTokens: 800, effort: 'low' });
    const d = ops.readDraft(ai.output);
    if (!d.text) return res.status(502).json({ error: 'לא הצלחנו לנסח. נסו שוב.' });
    return res.json(d);
  } catch (err) {
    console.error('feedback draft failed:', err.message);
    return res.status(502).json({ error: 'לא הצלחנו לנסח. נסו שוב.' });
  }
});
// The person's side of their own request: a reply (it reopens a closed
// one: "still not working"), "it helped", or "I read the answer".
const replyLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 30, standardHeaders: true, legacyHeaders: false, keyGenerator: (req) => req.authUserId || req.ip, message: { error: 'שלחתם הרבה הודעות בשעה האחרונה. נסו שוב מאוחר יותר.' } });
app.post('/api/feedback/:id', requireAuth, replyLimiter, async (req, res) => {
  try {
    if (!supabaseAdmin) return res.status(503).json({ error: 'not configured' });
    const id = String(req.params.id);
    const { data: f } = await supabaseAdmin.from('feedback').select('id,user_id,kind,status,closed,helped').eq('id', id).maybeSingle();
    if (!f || f.user_id !== req.authUserId) return res.status(404).json({ error: 'not found' });
    const act = ops.userAction(req.body, f);
    if (!act) return res.status(400).json({ error: 'כתבו לפחות כמה מילים.' });
    const { error } = await supabaseAdmin.from('feedback').update(act.row).eq('id', id);
    if (error) throw error;
    if (act.message) {
      const { error: mErr } = await supabaseAdmin.from('feedback_messages').insert({ feedback_id: id, author: 'user', text: act.message });
      if (mErr) throw mErr;
      const who = (await feedbackNames([req.authUserId]))[req.authUserId] || ops.alias(req.authUserId, ADMIN_SALT);
      sendMailWithFallback({
        to: FEEDBACK_TO, subject: (act.reopened ? 'פנייה נפתחה מחדש: ' : 'הודעה חדשה בפנייה של ') + who,
        text: `${who}${act.reopened ? ' כתב/ה שזה עדיין לא עובד' : ''}:\n\n${act.message}\n\nלענות: לוח הבעלים באפליקציה.`,
        html: `<div dir="rtl" style="font-family:Arial,sans-serif"><b>${ops.escHtml(who)}</b>${act.reopened ? ' כתב/ה שזה עדיין לא עובד' : ''}:<p style="white-space:pre-wrap">${ops.escHtml(act.message)}</p><p style="color:#777">לענות: לוח הבעלים באפליקציה.</p></div>`
      }).catch((err) => console.error('feedback reply mail failed:', err.message));
    }
    return res.json({ ok: true, reopened: !!act.reopened });
  } catch (err) {
    console.error('feedback reply failed:', err.message);
    return res.status(500).json({ error: 'לא נשלח. נסו שוב.' });
  }
});


// A picture with a request (what went wrong, or the idea). Kept in a private
// storage bucket; only the person who wrote and the owner can see it, through
// the server. Pictures go when the request is closed.
const imageLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false, keyGenerator: (req) => req.authUserId || req.ip, message: { error: 'צירפתם הרבה תמונות בשעה האחרונה. נסו שוב מאוחר יותר.' } });
app.post('/api/feedback/:id/image', requireAuth, imageLimiter, async (req, res) => {
  try {
    if (!supabaseAdmin) return res.status(503).json({ error: 'not configured' });
    const id = String(req.params.id);
    if (!/^[0-9a-f-]{36}$/.test(id)) return res.status(400).json({ error: 'bad request' });
    const { data: f } = await supabaseAdmin.from('feedback').select('id,user_id').eq('id', id).maybeSingle();
    if (!f || f.user_id !== req.authUserId) return res.status(404).json({ error: 'not found' });
    const img = ops.feedbackImage(req.body && req.body.data);
    if (!img) return res.status(400).json({ error: 'אפשר לצרף תמונה (PNG, JPG או WebP) עד 1.5MB.' });
    const file = id + '/' + require('crypto').randomUUID() + '.' + img.ext;
    const { error: upErr } = await supabaseAdmin.storage.from('feedback').upload(file, img.buf, { contentType: img.type, upsert: false });
    if (upErr) throw upErr;
    const now = new Date().toISOString();
    const { error: mErr } = await supabaseAdmin.from('feedback_messages').insert({ feedback_id: id, author: 'user', text: 'צירפתי תמונה', image: file });
    if (mErr) throw mErr;
    await supabaseAdmin.from('feedback').update({ last_at: now, last_by: 'user' }).eq('id', id);
    return res.json({ ok: true, image: file });
  } catch (err) {
    console.error('feedback image failed:', err.message);
    return res.status(500).json({ error: 'התמונה לא נשלחה. נסו שוב.' });
  }
});
app.get('/api/feedback-image', requireAuth, async (req, res) => {
  try {
    const file = String(req.query.p || '');
    if (!supabaseAdmin || !ops.IMAGE_PATH.test(file)) return res.status(400).end();
    const { data: f } = await supabaseAdmin.from('feedback').select('user_id').eq('id', file.split('/')[0]).maybeSingle();
    if (!f || (f.user_id !== req.authUserId && !(await isAdmin(req.authUserId)))) return res.status(404).end();
    const { data, error } = await supabaseAdmin.storage.from('feedback').download(file);
    if (error || !data) return res.status(404).end();
    res.setHeader('Content-Type', data.type || 'image/jpeg');
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.setHeader('Content-Security-Policy', "default-src 'none'");
    return res.send(Buffer.from(await data.arrayBuffer()));
  } catch (err) { return res.status(500).end(); }
});
async function removeFeedbackImages(id) {
  try {
    const { data } = await supabaseAdmin.storage.from('feedback').list(id, { limit: 100 });
    const files = (data || []).map((o) => id + '/' + o.name);
    if (files.length) await supabaseAdmin.storage.from('feedback').remove(files);
  } catch (err) { console.error('feedback image cleanup failed:', err.message); }
}

// ═══ the monthly summary by email ═══
// Each member who asked for it gets it once a month. The link at the
// bottom turns it off without signing in (and mail apps show "unsubscribe").
const UNSUB_SECRET = process.env.UNSUB_SECRET || VAPID_PRIVATE_KEY || ADMIN_SALT;
const publicOrigin = (req) => (process.env.PUBLIC_URL || (req ? req.protocol + '://' + req.get('host') : 'https://budget-web-u0iy.onrender.com')).replace(/\/$/, '');
const unsubLinkFor = (userId, origin, kind = 'monthly') => origin + '/unsubscribe?u=' + encodeURIComponent(userId) + '&t=' + ops.unsubToken(userId, UNSUB_SECRET, kind) + (kind === 'monthly' ? '' : '&k=' + kind);
const unsubHeaders = (link) => ({ 'List-Unsubscribe': '<' + link + '>', 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' });
async function mailMonthly(hid, data, { only = null, origin = publicOrigin(null), force = false } = {}) {
  if (!mailStatus().ready) return { sent: 0 };
  const ids = only ? [only] : await householdMembers(hid);
  const { data: prefs } = await supabaseAdmin.from('mail_prefs').select('user_id,monthly').in('user_id', ids);
  // Only for whoever said yes in the app.
  const yes = new Set((prefs || []).filter((p) => p.monthly === true).map((p) => p.user_id));
  let sent = 0;
  for (const uid of ids) {
    if (!yes.has(uid) && !force) continue;
    const { data: u } = await supabaseAdmin.auth.admin.getUserById(uid);
    const to = u && u.user && u.user.email;
    if (!to) continue;
    const key = 'monthly-' + data.month;
    // Marked first, so a person never gets the same month twice; a failed send is unmarked.
    if (!force) { const { error } = await supabaseAdmin.from('mail_sent').insert({ user_id: uid, campaign: key }); if (error) continue; }
    const unsub = unsubLinkFor(uid, origin);
    try {
      await sendMailWithFallback({ to, ...ops.monthlyMail(data, { link: origin + '/app/', unsubLink: unsub }),
        headers: { 'List-Unsubscribe': '<' + unsub + '>', 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } });
      sent++;
    } catch (err) {
      if (!force) await supabaseAdmin.from('mail_sent').delete().eq('user_id', uid).eq('campaign', key);
      throw err;
    }
    await delay(400);
  }
  return { sent };
}
// The weekly summary by email: Sunday evening, with the check-in. Only for
// members who turned it on (mail_prefs.weekly); before that column exists the
// select fails and nobody is mailed.
async function mailWeekly(hid, weekStart, summary, decisions, { origin = publicOrigin(null) } = {}) {
  if (!mailStatus().ready) return { sent: 0 };
  const ids = await householdMembers(hid);
  const { data: prefs, error } = await supabaseAdmin.from('mail_prefs').select('user_id,weekly').in('user_id', ids);
  if (error) return { sent: 0 };
  const yes = new Set((prefs || []).filter((p) => p.weekly === true).map((p) => p.user_id));
  let sent = 0;
  for (const uid of ids) {
    if (!yes.has(uid)) continue;
    const { data: u } = await supabaseAdmin.auth.admin.getUserById(uid);
    const to = u && u.user && u.user.email;
    if (!to) continue;
    const key = 'weekly-' + weekStart;
    // Marked first, so a person never gets the same week twice; a failed send is unmarked.
    const { error: dup } = await supabaseAdmin.from('mail_sent').insert({ user_id: uid, campaign: key });
    if (dup) continue;
    const unsub = unsubLinkFor(uid, origin, 'weekly');
    try {
      await sendMailWithFallback({ to, ...familyWeekly.familyWeeklyMail(summary, decisions, { link: origin + '/app/#/plans/checkin', unsubLink: unsub, origin }), headers: unsubHeaders(unsub) });
      sent++;
    } catch (err) {
      await supabaseAdmin.from('mail_sent').delete().eq('user_id', uid).eq('campaign', key);
      throw err;
    }
    await delay(400);
  }
  return { sent };
}
async function latestReport(hid) {
  const { data } = await supabaseAdmin.from('monthly_reports').select('month,data').eq('household_id', hid).order('month', { ascending: false }).limit(1).maybeSingle();
  if (!data) return null;
  const p = new Date(data.month + '-15T12:00:00Z'); p.setUTCMonth(p.getUTCMonth() - 1);
  return { ...data.data, month: data.month, prev: { ...(data.data.prev || {}), month: p.toISOString().slice(0, 7) } };
}
// The owner: see it in their own inbox, with their own household's numbers.
app.post('/api/admin/monthly-mail/test', requireAuth, async (req, res) => {
  if (!(await isAdmin(req.authUserId))) return res.status(403).json({ error: 'not allowed' });
  try {
    const { data: m } = await supabaseAdmin.from('memberships').select('household_id').eq('user_id', req.authUserId).order('created_at', { ascending: true }).limit(1).maybeSingle();
    const report = m && await latestReport(m.household_id);
    if (!report) return res.status(404).json({ error: 'עוד אין דוח חודשי למשק הבית שלך.' });
    const r = await mailMonthly(m.household_id, report, { only: req.authUserId, origin: publicOrigin(req), force: true });
    return res.json({ ok: true, sent: r.sent, month: report.month });
  } catch (err) { return res.status(502).json({ error: ops.mailErrorText(err) }); }
});
// The owner: send the latest month's summary to everyone who has not had it.
app.post('/api/admin/monthly-mail/send', requireAuth, async (req, res) => {
  if (!(await isAdmin(req.authUserId))) return res.status(403).json({ error: 'not allowed' });
  if (!mailStatus().ready) return res.status(503).json({ error: 'השרת עוד לא מוגדר לשלוח מיילים.' });
  try {
    // The latest month, then every household's report for it (never cut short).
    const { data: last } = await supabaseAdmin.from('monthly_reports').select('month').order('month', { ascending: false }).limit(1);
    const month = last && last[0] && last[0].month;
    const { data: rows } = month ? await allRows(() => supabaseAdmin.from('monthly_reports').select('household_id,month').eq('month', month).order('household_id')) : { data: [] };
    let sent = 0;
    for (const r of (rows || []).filter((x) => x.month === month)) {
      const report = await latestReport(r.household_id);
      if (report && report.month === month) sent += (await mailMonthly(r.household_id, report, { origin: publicOrigin(req) })).sent;
    }
    return res.json({ ok: true, month, sent });
  } catch (err) { return res.status(502).json({ error: ops.mailErrorText(err) }); }
});
// Turning it off (or back on) from the email, without signing in. The page
// asks for one tap, so a mail scanner opening the link changes nothing; mail
// apps' own "unsubscribe" button posts here directly (RFC 8058).
function unsubPage(title, body) {
  return '<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>' + title + ' · התקציב שלנו</title>'
    + '<link rel="icon" href="/wallet.svg" type="image/svg+xml"><link rel="stylesheet" href="/app/pages/pages.css"></head><body><main class="page"><section class="hero"><img src="/wallet-512.png" alt=""><h1>' + title + '</h1></section>' + body + '</main></body></html>';
}
const unsubForm = (u, t, on, label, ghost, k = 'monthly') => '<form method="post" action="/unsubscribe"><input type="hidden" name="u" value="' + ops.escHtml(u) + '"><input type="hidden" name="t" value="' + ops.escHtml(t) + '">'
  + (k !== 'monthly' ? '<input type="hidden" name="k" value="' + ops.escHtml(k) + '">' : '')
  + (on ? '<input type="hidden" name="on" value="1">' : '') + '<button class="btn' + (ghost ? ' btn-ghost' : '') + '" type="submit">' + label + '</button></form>';
const UNSUB_TEXT = {
  monthly: { title: 'הסיכום החודשי במייל', ask: 'להפסיק לקבל את הסיכום החודשי במייל?', off: 'הוסרתם מהסיכום החודשי', offText: 'לא נשלח לכם יותר את הסיכום החודשי.', on: 'הסיכום החודשי חזר', onText: 'נשלח לכם סיכום בתחילת כל חודש.' },
  weekly: { title: 'הסיכום השבועי במייל', ask: 'להפסיק לקבל את הסיכום השבועי במייל?', off: 'הוסרתם מהסיכום השבועי', offText: 'לא נשלח לכם יותר את הסיכום השבועי.', on: 'הסיכום השבועי חזר', onText: 'נשלח לכם סיכום קצר בכל יום ראשון בערב.' },
  news: { title: 'מיילים מ"התקציב שלנו"', ask: 'להפסיק לקבל מאיתנו מיילים עם טיפים ותזכורות?', off: 'לא נשלח לכם יותר מיילים כאלה', offText: 'הסרנו אתכם מהמיילים עם הטיפים והתזכורות.', on: 'חזרתם לרשימה', onText: 'נשלח לכם מדי פעם טיפ או תזכורת.' }
};
const unsubKind = (req) => { const k = String((req.body && req.body.k) || req.query.k || 'monthly'); return k === 'news' || k === 'weekly' ? k : 'monthly'; };
app.get('/unsubscribe', (req, res) => {
  res.setHeader('Content-Security-Policy', NEW_APP_CSP);
  const u = String(req.query.u || ''), t = String(req.query.t || ''), k = unsubKind(req), w = UNSUB_TEXT[k];
  if (!ops.unsubOk(u, t, UNSUB_SECRET, k)) return res.status(400).type('html').send(unsubPage('הקישור לא תקין', '<p class="lead">אפשר לכבות את הסיכום החודשי גם בפרופיל באפליקציה.</p><a class="btn" href="/app/">לאפליקציה</a>'));
  return res.type('html').send(unsubPage(w.title, '<p class="lead">' + w.ask + '</p>' + unsubForm(u, t, false, 'כן, להפסיק', false, k) + '<a class="btn btn-ghost" href="/app/">לא, להשאיר</a>'));
});
app.post('/unsubscribe', express.urlencoded({ extended: false, limit: '2kb' }), async (req, res) => {
  res.setHeader('Content-Security-Policy', NEW_APP_CSP);
  const b = req.body || {};
  const u = String(b.u || req.query.u || ''), t = String(b.t || req.query.t || ''), k = unsubKind(req), w = UNSUB_TEXT[k];
  if (!supabaseAdmin || !ops.unsubOk(u, t, UNSUB_SECRET, k)) return res.status(400).type('html').send(unsubPage('הקישור לא תקין', '<a class="btn" href="/app/">לאפליקציה</a>'));
  const on = b.on === '1';
  const { error } = await supabaseAdmin.from('mail_prefs').upsert({ user_id: u, [k]: on, updated_at: new Date().toISOString() });
  if (error) return res.status(500).type('html').send(unsubPage('משהו נכשל', '<p class="lead">נסו שוב בעוד רגע, או כבו בפרופיל באפליקציה.</p>'));
  if (on) return res.type('html').send(unsubPage(w.on, '<p class="lead">' + w.onText + '</p><a class="btn" href="/app/">לאפליקציה</a>'));
  return res.type('html').send(unsubPage(w.off, '<p class="lead">' + w.offText + ' מיילים חשובים על החשבון, כמו קוד כניסה, ימשיכו להגיע.</p>' + unsubForm(u, t, true, 'טעיתי, להחזיר', true, k)));
});

// ═══ stage 4: monthly report (1st of the month, cron) ═══
app.post('/api/reports/run', async (req, res) => {
  try {
    if (!(await checkCronSecret(req))) return res.status(401).json({ error: 'unauthorized' });
    const today = israelToday();
    const d = new Date(today + 'T12:00:00Z'); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - 1);
    const month = d.toISOString().slice(0, 7);
    const p = new Date(d); p.setUTCMonth(p.getUTCMonth() - 1);
    const prevMonth = p.toISOString().slice(0, 7);
    const { data: hhs } = await supabaseAdmin.from('memberships').select('household_id');
    const ids = [...new Set((hhs || []).map((m) => m.household_id))];
    let made = 0, mailed = 0;
    const monthNames = ['ינואר','פברואר','מרץ','אפריל','מאי','יוני','יולי','אוגוסט','ספטמבר','אוקטובר','נובמבר','דצמבר'];
    for (const hid of ids) {
      const [{ data: tx }, { data: cats }, { data: goals }, { data: tasks }, { data: mems }] = await Promise.all([
        supabaseAdmin.from('transactions').select('type,amount,tx_date,category_id').eq('household_id', hid).in('type', COUNTED).gte('tx_date', prevMonth + '-01').lt('tx_date', addDaysIso(today, 1)),
        supabaseAdmin.from('categories').select('id,name').eq('household_id', hid),
        supabaseAdmin.from('goals').select('name,target_amount,saved_amount').eq('household_id', hid),
        supabaseAdmin.from('advisor_tasks').select('title,status,done_at').eq('household_id', hid),
        supabaseAdmin.from('advisor_memories').select('text').eq('household_id', hid).limit(30)
      ]);
      const sum = (m, type) => (tx || []).filter((t) => t.type === type && String(t.tx_date).slice(0, 7) === m).reduce((s, t) => s + Number(t.amount), 0);
      const income = sum(month, 'income'), expense = sum(month, 'expense');
      if (!income && !expense) continue;
      const pIncome = sum(prevMonth, 'income'), pExpense = sum(prevMonth, 'expense');
      const byCat = {}, byCatPrev = {};
      (tx || []).filter((t) => t.type === 'expense').forEach((t) => {
        const m = String(t.tx_date).slice(0, 7);
        if (m === month) byCat[t.category_id] = (byCat[t.category_id] || 0) + Number(t.amount);
        if (m === prevMonth) byCatPrev[t.category_id] = (byCatPrev[t.category_id] || 0) + Number(t.amount);
      });
      const catName = (id) => ((cats || []).find((c) => c.id === id) || {}).name || 'ללא קטגוריה';
      const top = Object.keys(byCat).sort((a, b) => byCat[b] - byCat[a]).slice(0, 5)
        .map((id) => ({ name: catName(id), amount: Math.round(byCat[id]), prev: Math.round(byCatPrev[id] || 0) }));
      const data = {
        month, monthLabel: monthNames[Number(month.slice(5)) - 1] + ' ' + month.slice(0, 4),
        income: Math.round(income), expense: Math.round(expense), balance: Math.round(income - expense),
        prev: { income: Math.round(pIncome), expense: Math.round(pExpense), balance: Math.round(pIncome - pExpense) },
        topCategories: top,
        goals: (goals || []).map((g) => ({ name: g.name, pct: Number(g.target_amount) ? Math.round(Number(g.saved_amount || 0) / Number(g.target_amount) * 100) : 0 })).slice(0, 5),
        tasksDone: (tasks || []).filter((t) => t.status === 'done' && String(t.done_at || '').slice(0, 7) === month).length
      };
      try {
        const ai = await generateWithFallback({
          prompt: `אתה יועץ פיננסי למשק בית בישראל. כתוב דוח חודשי קצר על סמך הנתונים (JSON). בעברית חמה ועניינית.
narrative: 2–3 משפטים — מה היה החודש לעומת הקודם, מה בולט, מה הלך טוב. recommendations: בדיוק 3 פעולות קונקרטיות לחודש הבא, כל אחת עד 60 תווים, שאפשר להפוך למשימה.
התחשב בהחלטות של המשפחה (memories) ואל תסתור אותן: ${JSON.stringify((mems || []).map((m) => m.text))}
ענה רק ב-JSON: {"narrative":"...","recommendations":["...","...","..."]}`,
          text: JSON.stringify(data)
        });
        const j = JSON.parse(extractJsonText(ai.output || '{}'));
        data.narrative = String(j.narrative || '').slice(0, 600);
        data.recommendations = (Array.isArray(j.recommendations) ? j.recommendations : []).map((x) => String(x).slice(0, 90)).slice(0, 3);
      } catch (_e) { data.narrative = ''; data.recommendations = []; }
      const { data: row } = await supabaseAdmin.from('monthly_reports')
        .upsert({ household_id: hid, month, data }, { onConflict: 'household_id,month', ignoreDuplicates: true }).select('id');
      if (row && row.length) {
        made += 1;
        await pushHousehold(hid, { title: `📊 הדוח של ${data.monthLabel} מוכן`, body: `נשארו ₪${data.balance.toLocaleString('he-IL')} · 3 המלצות לחודש הבא`, url: '/app/#/money/report' });
        try { mailed += (await mailMonthly(hid, { ...data, prev: { ...data.prev, month: prevMonth } })).sent; } catch (err) { console.error('monthly mail failed:', err.message); }
      }
    }
    return res.json({ ok: true, month, households: ids.length, created: made, mailed });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

app.get('/api/push/vapid-public-key', (req, res) => {
  if (!PUSH_CONFIGURED) return res.status(503).json({ error: 'Push not configured' });
  return res.json({ publicKey: VAPID_PUBLIC_KEY });
});

app.post('/api/push/test', requireAuth, notifyLimiter, async (req, res) => {
  try {
    const result = await sendPushToUser(req.authUserId, {
      title: 'התראת ניסיון 🔔',
      body: 'זו התראה לדוגמה ממערכת התקציב. אם אתה רואה אותה — ההתראות עובדות!',
      url: '/app/#/home'
    });
    return res.json({ ok: true, ...result });
  } catch (err) {
    const statusCode = err.statusCode || 500;
    return res.status(statusCode).json({ ok: false, error: err.message || 'Push send failed' });
  }
});

app.post('/api/reminders/test', requireAuth, notifyLimiter, async (req, res) => {
  const { channel, email, appLink, integrations } = req.body || {};
  const userId = req.authUserId;
  const msg = `תזכורת ניסיון: אל תשכח לעדכן הוצאות והכנסות היום. ${appLink || ''}`.trim();
  const selected = String(channel || 'email').trim().toLowerCase();
  if (selected === 'email' && email) {
    try {
      const sent = await sendMailWithFallback({
        userId,
        to: email,
        subject: 'תזכורת ניסיון - מערכת התקציב',
        html: `<div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;padding:20px"><h2 style="margin:0 0 10px">תזכורת ניסיון</h2><p>${msg}</p><p><a href="${appLink || APP_URL}">מעבר למערכת</a></p></div>`,
        text: msg
      });
      return res.json({ ok: true, channel: 'email', sent: true, provider: sent.provider, message: msg });
    } catch (err) {
      return res.status(500).json({ ok: false, error: err.message });
    }
  }

  if (selected === 'google_chat') {
    try {
      const mergedIntegrations = await resolveIntegrationsForChannelTest({ userId, integrations });
      const gcWebhook = String(mergedIntegrations.gcWebhook || '').trim();
      if (!gcWebhook) return res.status(400).json({ ok: false, error: 'Google Chat webhook is not configured' });
      const sent = await sendGoogleChatMessage({ webhookUrl: gcWebhook, text: msg });
      return res.json({ ok: true, channel: 'google_chat', sent: true, provider: sent.provider, status: sent.status, message: msg });
    } catch (err) {
      return res.status(500).json({ ok: false, error: err.message || 'Google Chat send failed' });
    }
  }

  if (selected === 'whatsapp') {
    try {
      const mergedIntegrations = await resolveIntegrationsForChannelTest({ userId, integrations });
      const waPhone = String(mergedIntegrations.waPhone || '').trim();
      const waApiKey = String(mergedIntegrations.waApiKey || '').trim();
      if (!waPhone || !waApiKey) {
        return res.status(400).json({ ok: false, error: 'WhatsApp phone/api key is not configured' });
      }
      const sent = await sendWhatsAppCallMeBot({ phone: waPhone, apiKey: waApiKey, text: msg });
      return res.json({ ok: true, channel: 'whatsapp', sent: true, provider: sent.provider, status: sent.status, message: msg });
    } catch (err) {
      return res.status(500).json({ ok: false, error: err.message || 'WhatsApp send failed' });
    }
  }

  return res.json({ ok: true, channel: channel || 'email', sent: false, email: email || null, message: msg });
});

app.post('/api/channels/test', requireAuth, notifyLimiter, async (req, res) => {
  try {
    const {
      channel = 'all',
      integrations,
      message
    } = req.body || {};
    const userId = req.authUserId;

    const selected = String(channel || 'all').trim().toLowerCase();
    const wantsGoogleChat = selected === 'all' || selected === 'google_chat';
    const wantsWhatsapp = selected === 'all' || selected === 'whatsapp';

    if (!wantsGoogleChat && !wantsWhatsapp) {
      return res.status(400).json({ ok: false, error: 'Invalid channel. Use all, google_chat, or whatsapp.' });
    }

    const mergedIntegrations = await resolveIntegrationsForChannelTest({ userId, integrations });
    const results = {};
    const sampleText = String(message || '✅ בדיקת חיבור ממערכת התקציב הצליחה.').trim();

    if (wantsGoogleChat) {
      const gcWebhook = String(mergedIntegrations.gcWebhook || '').trim();
      if (!gcWebhook) {
        results.google_chat = { ok: false, reason: 'Google Chat webhook is not configured' };
      } else {
        try {
          const sent = await sendGoogleChatMessage({ webhookUrl: gcWebhook, text: sampleText });
          results.google_chat = { ok: true, provider: sent.provider, status: sent.status };
        } catch (err) {
          results.google_chat = { ok: false, error: err.message || 'Google Chat send failed' };
        }
      }
    }

    if (wantsWhatsapp) {
      const waPhone = String(mergedIntegrations.waPhone || '').trim();
      const waApiKey = String(mergedIntegrations.waApiKey || '').trim();
      const waWebhook = String(mergedIntegrations.waWebhook || '').trim();
      if (waPhone && waApiKey) {
        try {
          const sent = await sendWhatsAppCallMeBot({ phone: waPhone, apiKey: waApiKey, text: sampleText });
          results.whatsapp = { ok: true, provider: sent.provider, status: sent.status };
        } catch (err) {
          results.whatsapp = { ok: false, error: err.message || 'WhatsApp send failed' };
        }
      } else if (!waWebhook) {
        results.whatsapp = { ok: false, reason: 'WhatsApp phone/api key is not configured' };
      } else {
        results.whatsapp = { ok: false, reason: 'Webhook mode is advanced. Recommended: fill phone + ApiKey for built-in flow.' };
      }
    }

    const successCount = Object.values(results).filter((r) => r && r.ok).length;
    const failedCount = Object.keys(results).length - successCount;
    const statusCode = successCount > 0 ? 200 : 400;

    return res.status(statusCode).json({
      ok: successCount > 0,
      results,
      summary: {
        successCount,
        failedCount
      }
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message || 'Unexpected error' });
  }
});

app.post('/api/import/commit', requireAuth, aiLimiter, async (req, res) => {
  try {
    if (!supabaseAdmin) {
      return res.status(503).json({ error: 'Supabase server credentials are not configured' });
    }

    const { householdId, transactions } = req.body || {};
    const userId = req.authUserId;
    if (!householdId || !Array.isArray(transactions) || !transactions.length) {
      return res.status(400).json({ error: 'householdId and non-empty transactions are required' });
    }
    if (!(await isHouseholdMember(userId, householdId))) {
      return res.status(403).json({ error: 'User is not a member of this household' });
    }

    // category/account/card ids come from the client's AI-import UI --
    // trust that they belong to THIS household rather than inserting
    // whatever id was sent (would otherwise let one household's import
    // silently reference another household's category/account/card rows).
    const [{ data: validCats }, { data: validAccts }, { data: validCards }] = await Promise.all([
      supabaseAdmin.from('categories').select('id').eq('household_id', householdId),
      supabaseAdmin.from('bank_accounts').select('id').eq('household_id', householdId),
      supabaseAdmin.from('credit_cards').select('id').eq('household_id', householdId)
    ]);
    const catIds = new Set((validCats || []).map((c) => c.id));
    const acctIds = new Set((validAccts || []).map((a) => a.id));
    const cardIds = new Set((validCards || []).map((c) => c.id));

    const rows = transactions
      .map((t) => {
        const categoryId = t?.category_id && catIds.has(t.category_id) ? t.category_id : null;
        const subcategoryId = t?.subcategory_id && catIds.has(t.subcategory_id) ? t.subcategory_id : null;
        const accountId = t?.account_id && acctIds.has(t.account_id) ? t.account_id : null;
        const cardId = t?.card_id && cardIds.has(t.card_id) ? t.card_id : null;
        return {
          household_id: householdId,
          created_by: userId,
          type: t?.type === 'income' ? 'income' : 'expense',
          description: String(t?.description || 'ייבוא'),
          amount: Math.abs(Number(t?.amount) || 0),
          tx_date: String(t?.date || new Date().toISOString().slice(0, 10)),
          category_id: categoryId,
          subcategory_id: subcategoryId,
          nature: 'variable',
          spread: 'month',
          source: 'ai-file',
          account_id: accountId,
          card_id: cardId,
          payment_method: cardId ? 'credit' : 'cash'
        };
      })
      .filter((r) => r.amount > 0);

    if (!rows.length) {
      return res.status(400).json({ error: 'No valid transactions to insert' });
    }

    const { data, error } = await supabaseAdmin.from('transactions').insert(rows).select('*');
    if (error) {
      return res.status(500).json({ error: error.message || 'Failed to insert transactions' });
    }

    return res.json({ ok: true, inserted: data?.length || 0, rows: data || [] });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Unexpected error' });
  }
});

// ═══ payment notifications from the household's own phone ═══
// An automation app on the phone (MacroDroid) forwards each Google Wallet
// notification here with a personal key. The key can only add notifications
// to its own household; for now they are only kept, word for word, with what
// was read from them (no transaction is made yet). See server/capture.js.
const captureLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => {
    const k = capture.keyFrom(req.headers.authorization);
    return k ? 'k:' + capture.hashKey(k).slice(0, 16) : 'ip:' + req.ip;
  },
  message: { error: 'too many notifications this hour' }
});
const captureReadLimiter = rateLimit({ windowMs: 60 * 1000, max: 30, standardHeaders: true, legacyHeaders: false, keyGenerator: (req) => req.authUserId || req.ip });

app.post('/api/capture/wallet', captureLimiter, express.urlencoded({ extended: false, limit: '8kb' }), express.text({ type: 'text/*', limit: '8kb' }), async (req, res) => {
  try {
    if (!supabaseAdmin) return res.status(503).json({ error: 'not configured' });
    const key = capture.keyFrom(req.headers.authorization);
    if (!key) return res.status(401).json({ error: 'missing key' });
    const { data: k } = await supabaseAdmin.from('capture_keys').select('id,household_id').eq('key_hash', capture.hashKey(key)).is('revoked_at', null).maybeSingle();
    if (!k) return res.status(401).json({ error: 'unknown key' });
    const note = capture.readBody(req.body);
    if (!note) return res.status(400).json({ error: 'title or text is required' });
    const now = new Date();
    const row = {
      household_id: k.household_id,
      key_id: k.id,
      received_at: now.toISOString(),
      app: note.app || null,
      title: note.title || null,
      body: note.text || null,
      fingerprint: capture.fingerprint(k.household_id, note, now),
      parsed: capture.parseWallet(note),
      status: 'logged'
    };
    const { data, error } = await supabaseAdmin.from('captured_notifications').upsert(row, { onConflict: 'household_id,fingerprint', ignoreDuplicates: true }).select('id');
    if (error) throw error;
    supabaseAdmin.from('capture_keys').update({ last_used_at: now.toISOString() }).eq('id', k.id).then(() => {}, () => {});
    return res.json({ ok: true, duplicate: !(data && data.length) });
  } catch (err) {
    console.error('capture failed:', err.message);
    return res.status(500).json({ error: 'failed' });
  }
});

// The person's own key in this household: is there one, when it was last
// used, and the latest notifications that arrived for the household.
app.get('/api/capture/status', requireAuth, captureReadLimiter, async (req, res) => {
  try {
    const hid = String(req.query.householdId || '');
    if (!(await isHouseholdMember(req.authUserId, hid))) return res.status(403).json({ error: 'not allowed' });
    const [{ data: keys }, { data: recent }] = await Promise.all([
      supabaseAdmin.from('capture_keys').select('created_at,last_used_at').eq('household_id', hid).eq('user_id', req.authUserId).is('revoked_at', null).order('created_at', { ascending: false }).limit(1),
      supabaseAdmin.from('captured_notifications').select('id,received_at,title,body,parsed,status').eq('household_id', hid).order('received_at', { ascending: false }).limit(20)
    ]);
    return res.json({ key: (keys && keys[0]) || null, recent: recent || [] });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'failed' });
  }
});

// A new key: any older key of this person in this household stops working.
// The key is returned once and never stored.
app.post('/api/capture/key', requireAuth, captureReadLimiter, async (req, res) => {
  try {
    const hid = String(req.body?.householdId || '');
    if (!(await isHouseholdMember(req.authUserId, hid))) return res.status(403).json({ error: 'not allowed' });
    const now = new Date().toISOString();
    await supabaseAdmin.from('capture_keys').update({ revoked_at: now }).eq('household_id', hid).eq('user_id', req.authUserId).is('revoked_at', null);
    const key = capture.newKey();
    const { error } = await supabaseAdmin.from('capture_keys').insert({ household_id: hid, user_id: req.authUserId, key_hash: capture.hashKey(key) });
    if (error) throw error;
    return res.json({ key });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'failed' });
  }
});

app.delete('/api/capture/key', requireAuth, captureReadLimiter, async (req, res) => {
  try {
    const hid = String(req.body?.householdId || req.query.householdId || '');
    if (!(await isHouseholdMember(req.authUserId, hid))) return res.status(403).json({ error: 'not allowed' });
    await supabaseAdmin.from('capture_keys').update({ revoked_at: new Date().toISOString() }).eq('household_id', hid).eq('user_id', req.authUserId).is('revoked_at', null);
    return res.json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'failed' });
  }
});

// ── WhatsApp (server/whatsapp.js, server/whatsappBot.mjs) ──
// A person links their phone with a code from the app, then writes to the
// app's WhatsApp number: "קפה 18", "לקנות חלב", "כמה נשאר". Without the
// WHATSAPP_* settings (or the whatsapp_links table) none of it shows.
// Until WHATSAPP_OPEN=1 only the owner's accounts are offered it (Meta's
// test number reaches only a few phones).
const whatsapp = require('./server/whatsapp');
const waGuard = whatsapp.guard();
const waLast = new Map(); // phone hash → { kind, ids, at }: what "בטל" undoes
const WA_UNDO_MS = 30 * 60 * 1000;
let waBotModule = null;
const waBot = () => (waBotModule = waBotModule || import('./server/whatsappBot.mjs'));
const waLimiter = rateLimit({ windowMs: 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false, keyGenerator: (req) => req.authUserId || req.ip });

async function waAvailable(userId) {
  const cfg = whatsapp.config();
  return !!(supabaseAdmin && cfg.ready && (cfg.open || (await isAdmin(userId))));
}

// (Without the settings the answer is "not offered", before any sign-in check.)
const waConfigured = (req, res, next) => (supabaseAdmin && whatsapp.config().ready ? next() : res.json({ available: false }));
app.get('/api/whatsapp/status', waConfigured, requireAuth, waLimiter, async (req, res) => {
  try {
    const hid = String(req.query.householdId || '');
    if (!(await waAvailable(req.authUserId))) return res.json({ available: false });
    if (!(await isHouseholdMember(req.authUserId, hid))) return res.status(403).json({ error: 'not allowed' });
    const { data, error } = await supabaseAdmin.from('whatsapp_links').select('phone_last4,linked_at,last_used_at').eq('household_id', hid).eq('user_id', req.authUserId).not('phone_hash', 'is', null).is('revoked_at', null).order('linked_at', { ascending: false }).limit(1);
    // Before the table exists: not offered.
    if (error) return res.json({ available: false });
    return res.json({ available: true, phone: whatsapp.config().displayPhone, link: (data && data[0]) || null });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'failed' });
  }
});

// A new code (valid 15 minutes): any earlier code of this person here stops working.
app.post('/api/whatsapp/code', requireAuth, waLimiter, async (req, res) => {
  try {
    const hid = String(req.body?.householdId || '');
    if (!(await waAvailable(req.authUserId))) return res.status(404).json({ error: 'not available' });
    if (!(await isHouseholdMember(req.authUserId, hid))) return res.status(403).json({ error: 'not allowed' });
    const now = new Date().toISOString();
    await supabaseAdmin.from('whatsapp_links').update({ revoked_at: now }).eq('household_id', hid).eq('user_id', req.authUserId).is('phone_hash', null).is('revoked_at', null);
    let code = '';
    for (let i = 0; i < 5 && !code; i++) {
      const c = whatsapp.newCode();
      const { data: taken } = await supabaseAdmin.from('whatsapp_links').select('id').eq('code_hash', whatsapp.codeHash(c)).is('revoked_at', null).gt('code_expires_at', now).limit(1);
      if (!(taken && taken.length)) code = c;
    }
    if (!code) throw new Error('no free code');
    const { error } = await supabaseAdmin.from('whatsapp_links').insert({ household_id: hid, user_id: req.authUserId, code_hash: whatsapp.codeHash(code), code_expires_at: whatsapp.codeExpiry() });
    if (error) throw error;
    const cfg = whatsapp.config();
    return res.json({ code, minutes: whatsapp.CODE_MINUTES, link: whatsapp.waLink(cfg.displayPhone, whatsapp.codeMessage(code)) });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'failed' });
  }
});

app.delete('/api/whatsapp/link', requireAuth, waLimiter, async (req, res) => {
  try {
    const hid = String(req.body?.householdId || req.query.householdId || '');
    if (!(await isHouseholdMember(req.authUserId, hid))) return res.status(403).json({ error: 'not allowed' });
    await supabaseAdmin.from('whatsapp_links').update({ revoked_at: new Date().toISOString() }).eq('household_id', hid).eq('user_id', req.authUserId).is('revoked_at', null);
    return res.json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'failed' });
  }
});

// Meta checks the webhook once, when it is set up.
app.get('/api/whatsapp/webhook', (req, res) => {
  const challenge = whatsapp.verifyChallenge(req.query, whatsapp.config().verifyToken);
  if (!challenge) return res.status(403).end();
  res.type('text/plain').send(challenge);
});

// Messages from WhatsApp: answered after the 200, so Meta does not send them again.
app.post('/api/whatsapp/webhook', (req, res) => {
  const cfg = whatsapp.config();
  if (!cfg.ready || !supabaseAdmin) return res.status(404).end();
  if (!whatsapp.signatureOk(req.rawBody, req.headers['x-hub-signature-256'], cfg.appSecret)) return res.status(401).end();
  res.sendStatus(200);
  for (const m of whatsapp.readIncoming(req.body)) {
    waHandle(cfg, m).catch((err) => {
      reportServerError(err, 'whatsapp');
      whatsapp.send(cfg, m.from, 'משהו השתבש אצלנו ולא נשמר. נסו שוב עוד דקה.').catch(() => {});
    });
  }
});

// The household's rows the bot needs: the last 6 months of transactions (for
// categories and the month), categories, budgets, its month start, rented
// apartments' accounts and the open shopping list.
async function waContext(hid, userId) {
  const now = Date.now();
  const today = new Date(israelDateOf(now) + 'T00:00:00');
  const since = new Date(today.getFullYear(), today.getMonth() - 6, 1);
  const sinceIso = since.getFullYear() + '-' + String(since.getMonth() + 1).padStart(2, '0') + '-01';
  const txs = [];
  for (let from = 0; from < 6000; from += 1000) {
    const { data, error } = await supabaseAdmin.from('transactions').select('*').eq('household_id', hid).gte('tx_date', sinceIso).order('tx_date', { ascending: false }).range(from, from + 999);
    if (error) throw error;
    txs.push(...data);
    if (data.length < 1000) break;
  }
  const [cats, budgets, startDay, props, items, me] = await Promise.all([
    supabaseAdmin.from('categories').select('id,name,parent_id,kind').eq('household_id', hid),
    supabaseAdmin.from('category_budgets').select('category_id,monthly_amount').eq('household_id', hid),
    supabaseAdmin.from('households').select('month_start_day').eq('id', hid).maybeSingle(),
    supabaseAdmin.from('properties').select('account_id,home').eq('household_id', hid),
    supabaseAdmin.from('shopping_items').select('id,name,qty,aisle,done,cleared_at,list_id').eq('household_id', hid).is('cleared_at', null).limit(500),
    supabaseAdmin.from('memberships').select('display_name').eq('household_id', hid).eq('user_id', userId).maybeSingle()
  ]);
  return {
    today,
    txs,
    categories: cats.data || [],
    budgets: budgets.data || [],
    startDay: (!startDay.error && startDay.data && startDay.data.month_start_day) || 1,
    aptAccounts: props.error ? [] : (props.data || []).filter((p) => !p.home && p.account_id).map((p) => p.account_id),
    items: items.data || [],
    name: ops.firstName((me.data && me.data.display_name) || '')
  };
}
const israelDateOf = (t) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(t));

async function waHandle(cfg, m) {
  if (!waGuard.firstTime(m.id) || !waGuard.allowed(m.from)) return;
  const bot = await waBot();
  const reply = (text) => whatsapp.send(cfg, m.from, text);
  const ph = whatsapp.phoneHash(m.from, cfg.phoneKey);
  const nowIso = new Date().toISOString();
  const { data: link, error: linkErr } = await supabaseAdmin.from('whatsapp_links').select('id,household_id,user_id').eq('phone_hash', ph).is('revoked_at', null).maybeSingle();
  if (linkErr) throw linkErr;

  if (!link) {
    const code = whatsapp.codeFrom(m.text);
    if (!code) return reply(bot.NOT_LINKED);
    const { data: pend } = await supabaseAdmin.from('whatsapp_links').select('id,household_id,user_id').eq('code_hash', whatsapp.codeHash(code)).is('phone_hash', null).is('revoked_at', null).gt('code_expires_at', nowIso).maybeSingle();
    if (!pend) return reply(bot.BAD_CODE);
    const { error } = await supabaseAdmin.from('whatsapp_links').update({ phone_hash: ph, phone_last4: whatsapp.last4(m.from), linked_at: nowIso, last_used_at: nowIso, code_hash: null, code_expires_at: null }).eq('id', pend.id);
    if (error) throw error;
    const { data: me } = await supabaseAdmin.from('memberships').select('display_name').eq('household_id', pend.household_id).eq('user_id', pend.user_id).maybeSingle();
    return reply(bot.linkedText(ops.firstName((me && me.display_name) || '')));
  }

  supabaseAdmin.from('whatsapp_links').update({ last_used_at: nowIso }).eq('id', link.id).then(() => {}, () => {});
  if (m.kind !== 'text') return reply(bot.NOT_TEXT);
  if (whatsapp.codeFrom(m.text)) return reply(bot.ALREADY_LINKED);
  const hid = link.household_id;
  const ctx = await waContext(hid, link.user_id);
  const d = bot.decide(m.text, ctx);

  if (d.kind === 'unlink') {
    await supabaseAdmin.from('whatsapp_links').update({ revoked_at: nowIso }).eq('id', link.id);
    waLast.delete(ph);
    return reply(d.reply);
  }
  if (d.kind === 'undo') {
    const last = waLast.get(ph);
    waLast.delete(ph);
    if (!last || Date.now() - last.at > WA_UNDO_MS) return reply(bot.undoText([], ctx));
    const table = last.kind === 'money' ? 'transactions' : 'shopping_items';
    const { data: gone, error } = await supabaseAdmin.from(table).delete().eq('household_id', hid).in('id', last.ids).select(last.kind === 'money' ? 'id,description,amount' : 'id,name');
    if (error) throw error;
    return reply(bot.undoText(gone || [], ctx));
  }
  if (d.kind === 'money') {
    const rows = d.rows.map((r) => ({ ...r, household_id: hid, created_by: link.user_id }));
    const { data, error } = await supabaseAdmin.from('transactions').insert(rows).select('id');
    if (error) throw error;
    waLast.set(ph, { kind: 'money', ids: (data || []).map((r) => r.id), at: Date.now() });
    return reply(d.reply);
  }
  if (d.kind === 'shop' && d.items.length) {
    const rows = d.items.map((i) => ({ household_id: hid, name: i.name, qty: i.qty, aisle: i.aisle, added_by: link.user_id }));
    const { data, error } = await supabaseAdmin.from('shopping_items').insert(rows).select('id');
    if (error) throw error;
    waLast.set(ph, { kind: 'shop', ids: (data || []).map((r) => r.id), at: Date.now() });
    pushToShopper(hid, link.user_id, ctx.name, d.items.map((i) => i.name)).catch(() => {});
    return reply(d.reply);
  }
  return reply(d.reply);
}

// Serves the frontend from this same service, so there's only one Render
// service (and one cold-start) instead of two. Registered after every /api/*
// route above so those still take priority.
// The new app (public/app) loads its few libraries from this server instead of
// a CDN, so its CSP can stay 'self'-only. Only these exact files are exposed.
const APP_VENDOR_FILES = {
  'preact.js': 'node_modules/preact/dist/preact.module.js',
  'hooks.js': 'node_modules/preact/hooks/dist/hooks.module.js',
  'htm.js': 'node_modules/htm/dist/htm.module.js',
  'supabase.js': 'node_modules/@supabase/supabase-js/dist/umd/supabase.js',
  // Loaded only when a PDF statement is picked.
  'pdf.js': 'node_modules/pdfjs-dist/build/pdf.min.mjs',
  'pdf.worker.js': 'node_modules/pdfjs-dist/build/pdf.worker.min.mjs'
};
// The fonts, from this site (no request to Google on every visit).
const FONT_FILE = /^(assistant|frank-ruhl-libre)-(hebrew|latin)-\d{3}-normal\.woff2$/;
app.get('/app/fonts/:file', (req, res) => {
  const m = FONT_FILE.exec(req.params.file);
  if (!m) return res.status(404).end();
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  return res.sendFile(path.join(__dirname, 'node_modules/@fontsource', m[1], 'files', req.params.file));
});
app.get('/app/vendor/:file', (req, res) => {
  const rel = APP_VENDOR_FILES[req.params.file];
  if (!rel) return res.status(404).end();
  res.setHeader('Cache-Control', 'public, max-age=86400');
  return res.sendFile(path.join(__dirname, rel));
});

// The new app has no build step: the browser discovers its ~100 modules one
// import at a time, a round trip per level. The shell lists every module up
// front (modulepreload), so they are all fetched in parallel right away.
function listModules(dir, base) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory()
    ? listModules(path.join(dir, e.name), base + e.name + '/')
    : e.name.endsWith('.js') ? [base + e.name] : []));
}
// The opening picture, drawn by the page itself before the app's code
// arrives: the three drawings of the app's own Splash, made into HTML once at
// start. boot.js shows the one whose turn it is. Until this is ready (or if it
// fails) the page keeps its plain title.
let BOOT_HTML = null;
const BOOT_READY = import(require('url').pathToFileURL(path.join(NEW_APP_DIR, 'src/components/Splash.js')).href)
  .then(({ ARTS, PICS, LINES }) => {
    const { renderStatic } = require('./server/static-render');
    const { h } = require('preact');
    const pics = ARTS.map((a) => `<div class="splash-pic" data-pic="${a}" hidden>${renderStatic(h(PICS[a], {}))}</div>`).join('');
    const subs = ARTS.map((a) => `<div class="splash-sub" aria-hidden="true" data-sub="${a}" hidden>${LINES[a]}</div>`).join('');
    BOOT_HTML = '<div class="boot boot-art" role="status"><div class="splash loading" aria-busy="true"><span class="sr-only">טוען…</span>'
      + pics + '<div class="splash-word">התקציב שלנו</div>' + subs + '</div>'
      + '<span class="display boot-word boot-fallback">התקציב שלנו</span></div>';
    APP_SHELL = null;
  })
  .catch((e) => console.warn('opening picture not prerendered:', e.message));
let APP_SHELL = null;
function appShell() {
  if (APP_SHELL && process.env.NODE_ENV === 'production') return APP_SHELL;
  const html = fs.readFileSync(path.join(NEW_APP_DIR, 'index.html'), 'utf8');
  const mods = ['/app/vendor/preact.js', '/app/vendor/hooks.js', '/app/vendor/htm.js', ...listModules(path.join(NEW_APP_DIR, 'src'), '/app/src/')];
  const links = mods.map((m) => `<link rel="modulepreload" href="${m}">`).join('\n');
  let shell = html.replace('<script type="module"', links + '\n<script type="module"');
  if (BOOT_HTML) shell = shell.replace(/<div id="root">[\s\S]*?<\/div><\/div>/, () => '<div id="root">' + BOOT_HTML + '</div>\n<script>' + BOOT_JS + '</script>');
  APP_SHELL = shell;
  return APP_SHELL;
}

// The main address opens the app; the query string is kept, so invite
// links (?invite=) and older push links still work.
app.get('/', (req, res) => {
  const q = req.originalUrl.indexOf('?');
  res.redirect(302, '/app/' + (q >= 0 ? req.originalUrl.slice(q) : ''));
});
// Pages that work without signing in: downloading the app, the privacy
// policy and how to delete an account (Google Play links to the last two),
// the terms of use and the accessibility statement (required by law).
for (const [route, file] of [['/download', 'download.html'], ['/privacy', 'privacy.html'], ['/delete-account', 'delete-account.html'], ['/terms', 'terms.html'], ['/accessibility', 'accessibility.html'], ['/security', 'security.html']]) {
  app.get(route, (req, res) => { res.setHeader('Content-Security-Policy', NEW_APP_CSP); res.sendFile(path.join(NEW_APP_DIR, 'pages', file)); });
}
// Google Play (Trusted Web Activity): proves the Android app and this site
// belong together, so the app opens full screen without a browser bar.
// Set TWA_SHA256 (from Play Console → App signing) once the app exists.
app.get('/.well-known/assetlinks.json', (req, res) => {
  const links = twa.assetLinks(process.env.TWA_PACKAGE, process.env.TWA_SHA256);
  if (!links) return res.status(404).json([]);
  return res.json(links);
});
// For search engines: what to read, and the list of public pages.
const seo = require('./server/seo');
app.get('/robots.txt', (req, res) => { res.setHeader('Cache-Control', 'public, max-age=3600'); res.type('text/plain').send(seo.robotsTxt(publicOrigin(req))); });
app.get('/sitemap.xml', (req, res) => { res.setHeader('Cache-Control', 'public, max-age=3600'); res.type('application/xml').send(seo.sitemapXml(publicOrigin(req))); });
// The previous version of the app is gone; its old address opens the app.
app.get(['/old', '/old/'], (req, res) => res.redirect(301, '/app/'));
// The service worker carries a version made from the app's own files, so
// every deploy that changes the app changes it too. Phones (installed or
// not) then pick up the whole new version at once, never half old, half new.
function appVersion() {
  const h = crypto.createHash('sha256');
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p); else h.update(e.name).update(fs.readFileSync(p));
    }
  };
  walk(NEW_APP_DIR);
  h.update(fs.readFileSync(path.join(PUBLIC_DIR, 'sw.js')));
  return h.digest('hex').slice(0, 12);
}
// Each module and style of the app with a short hash of its content, so the
// worker keeps unchanged files across a deploy and fetches only the new ones.
function appFileHashes() {
  const out = {};
  for (const sub of ['src', 'styles']) {
    const walk = (dir, base) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) walk(p, base + e.name + '/');
        else out[base + e.name] = crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex').slice(0, 12);
      }
    };
    walk(path.join(NEW_APP_DIR, sub), '/app/' + sub + '/');
  }
  return out;
}
let SW_BODY = null;
app.get('/sw.js', (req, res) => {
  if (!SW_BODY || process.env.NODE_ENV !== 'production') {
    SW_BODY = fs.readFileSync(path.join(PUBLIC_DIR, 'sw.js'), 'utf8')
      .replace(/const CACHE = '[^']*';/, "const CACHE = 'budget-app-" + appVersion() + "';")
      .replace('const FILES = {};', 'const FILES = ' + JSON.stringify(appFileHashes()) + ';');
  }
  res.setHeader('Cache-Control', 'no-cache');
  res.type('application/javascript').send(SW_BODY);
});
// A file shared to the app reaches here only when the app's service worker
// is not there yet: nothing is kept, the app says to share it again.
app.post('/app/share-target', (_req, res) => res.redirect(303, '/app/?action=shared-lost'));
// The app's modules and styles: packed once, served from memory
// (server/staticCache.js). Everything else as before.
const appFiles = require('./server/staticCache').makeStaticCache(NEW_APP_DIR, ['src', 'styles']);
app.use('/app', appFiles);
if (process.env.NODE_ENV === 'production') appFiles.warm();
app.use(express.static(PUBLIC_DIR, { index: false }));
// The new app uses hash routes (/app/#/money), so every other GET under /app
// gets its shell.
app.use('/app', (req, res, next) => {
  if (req.method !== 'GET') return next();
  res.setHeader('Cache-Control', 'no-cache');
  // A link to the app shared on WhatsApp or by email shows a preview card;
  // its picture needs the site's full address.
  return res.type('html').send(appShell().replace(/__ORIGIN__/g, publicOrigin(req)));
});
app.get('/app-config.js', (req, res) => {
  res.type('application/javascript');
  res.send(`window.__APP_CONFIG = { API_BASE: '' };`);
});
// Anything else: a page opens the app, anything else is not found.
app.use((req, res) => {
  if (req.method === 'GET' && !req.path.startsWith('/api/')) return res.redirect(302, '/app/');
  return res.status(404).json({ error: 'not found' });
});

// Any route that throws: the person gets a plain error, and the failure is kept.
app.use((err, req, res, _next) => {
  console.error('unhandled route error:', req.path, err && err.message);
  reportServerError(err, req.method + ' ' + req.path);
  if (res.headersSent) return;
  res.status(err.status || 500).json({ error: 'משהו השתבש. נסו שוב.' });
});

app.listen(PORT, () => {
  console.log(`Budget app server listening on http://localhost:${PORT}`);
  // A price load that a restart stopped goes on (see resumeFreeLoad).
  if (supabaseAdmin) {
    const t = setTimeout(() => resumeFreeLoad().catch((e) => console.error('price load resume failed:', e.message)), RESUME_DELAY_MS);
    if (t.unref) t.unref();
  }
});
