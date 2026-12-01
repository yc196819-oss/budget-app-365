// The owner dashboard's small calculations: the greeting, how long ago,
// where in the app people spend their actions, and the best day. Pure.

const DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
const MONTHS = ['בינואר', 'בפברואר', 'במרץ', 'באפריל', 'במאי', 'ביוני', 'ביולי', 'באוגוסט', 'בספטמבר', 'באוקטובר', 'בנובמבר', 'בדצמבר'];

export function greeting(now = new Date()) {
  const h = now.getHours();
  const hello = h < 5 ? 'לילה טוב' : h < 12 ? 'בוקר טוב' : h < 17 ? 'צהריים טובים' : h < 21 ? 'ערב טוב' : 'לילה טוב';
  return { hello, date: 'יום ' + DAYS[now.getDay()] + ', ' + now.getDate() + ' ' + MONTHS[now.getMonth()] };
}

export function ago(iso, now = new Date()) {
  const min = Math.max(0, Math.round((now.getTime() - Date.parse(iso)) / 60000));
  if (min < 1) return 'עכשיו';
  if (min < 60) return 'לפני ' + min + ' דק׳';
  const h = Math.round(min / 60);
  if (h < 24) return h === 1 ? 'לפני שעה' : h === 2 ? 'לפני שעתיים' : 'לפני ' + h + ' שעות';
  return 'אתמול';
}

// Where people spend their actions (30 days), by part of the app.
const AREAS = [
  { key: 'money', label: 'כסף ותנועות', test: (n) => n === 'tx_add' || n.startsWith('import_') || n === 'export' || n === 'restore' },
  { key: 'advisor', label: 'יועץ', test: (n) => n.startsWith('advisor_') || n.startsWith('learn_') },
  { key: 'shop', label: 'קניות', test: (n) => n.startsWith('shop_') || n.startsWith('price_') },
  { key: 'goals', label: 'יעדים וביחד', test: (n) => n.startsWith('decision_') || n === 'trip_plan' },
  { key: 'learn', label: 'למידה וחדשות', test: (n) => n === 'lesson_done' || n === 'news_open' },
  { key: 'start', label: 'הרשמה והתחלה', test: (n) => n.startsWith('onboard_') || n.startsWith('guide_') || n === 'first_value' }
];
export function areas(use = []) {
  const m = new Map();
  for (const u of use) {
    const name = String(u.name || '');
    if (name === 'app_open') continue;
    const a = AREAS.find((x) => x.test(name));
    const key = a ? a.key : 'other';
    m.set(key, (m.get(key) || 0) + (Number(u.count) || 0));
  }
  const total = [...m.values()].reduce((s, n) => s + n, 0);
  if (!total) return [];
  return [...m.entries()].filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]).map(([key, n]) => ({
    key, label: key === 'other' ? 'אחר' : AREAS.find((x) => x.key === key).label, n, pct: Math.round((n / total) * 100)
  }));
}

// Today the busiest day of the month (or, failing that, of two weeks).
export function record(daily = []) {
  if (daily.length < 7) return null;
  const today = daily[daily.length - 1].active;
  if (!(today > 0)) return null;
  const beats = (days) => days.length > 1 && today > Math.max(...days.slice(0, -1).map((d) => d.active));
  if (daily.length >= 28 && beats(daily.slice(-30))) return { today, span: 'month' };
  if (beats(daily.slice(-14))) return { today, span: 'twoWeeks' };
  return null;
}

// ── the main screen's tiles ("בנטו") ──

// Requests that wait for the owner: open, not archived, and the person
// wrote last. The newest first.
export function waiting(items = []) {
  return (items || []).filter((f) => !f.archived && !f.closed && f.last_by !== 'owner')
    .sort((a, b) => String(b.last_at).localeCompare(String(a.last_at)));
}

// The last price load, in a few words: how many chains loaded out of how
// many, and whether it is still running, fine, partly fine or failed.
export function night(state, now = new Date()) {
  if (!state) return null;
  if (state.running) return { status: 'running', ok: (state.chainsDone || []).filter((c) => c.count > 0 && !c.error).length, total: state.parts || state.mainChains || 0, failed: [] };
  const run = state.lastRun;
  if (!run) return { status: 'none', ok: 0, total: state.mainChains || 0, failed: [] };
  const chains = Array.isArray(run.chains) ? run.chains : [];
  const good = chains.filter((c) => c && c.count > 0 && !c.error);
  const failed = chains.filter((c) => c && !(c.count > 0 && !c.error)).map((c) => c.name || c.key);
  const total = chains.length || state.mainChains || 0;
  const hours = run.ended_at ? Math.round((now.getTime() - Date.parse(run.ended_at)) / 3600000) : null;
  const status = run.error && !good.length ? 'failed' : failed.length || run.error ? 'partial' : 'ok';
  return { status, ok: good.length, total, failed, added: Number(run.added) || 0, hours };
}

// The numbers for "today" or "this week", from the stats the dashboard has.
export function span(s, range = 'day') {
  if (!s) return null;
  const daily = s.daily || [];
  const days = range === 'week' ? daily.slice(-7) : daily.slice(-1);
  const byDay = (s.funnel && s.funnel.byDay) || {};
  const signups = days.reduce((n, d) => n + (Number(byDay[d.day]) || 0), 0);
  const cost = days.reduce((n, d) => n + (Number(d.cost) || 0), 0);
  const prev = range === 'week' ? null : daily[daily.length - 2];
  const active = range === 'week' ? s.active.week : s.active.day;
  return {
    active, signups, cost: '$' + cost.toFixed(2),
    diff: prev ? active - prev.active : null,
    series: daily.slice(-14).map((d) => d.active)
  };
}

// The order of the tiles: what the owner saved, then any new tile at the end;
// tiles that no longer exist are dropped.
export function tileOrder(saved, keys) {
  const list = Array.isArray(saved) ? saved.filter((k, i) => keys.includes(k) && saved.indexOf(k) === i) : [];
  return [...list, ...keys.filter((k) => !list.includes(k))];
}
export function swap(order, a, b) {
  const next = [...order];
  const i = next.indexOf(a);
  const j = next.indexOf(b);
  if (i < 0 || j < 0) return next;
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

// Minutes as people say them: "45 דק׳", "2:05 שע׳".
export function duration(min = 0) {
  const m = Math.max(0, Math.round(Number(min) || 0));
  return m < 60 ? m + ' דק׳' : Math.floor(m / 60) + ':' + String(m % 60).padStart(2, '0') + ' שע׳';
}

// Time in the app for "today" or "this week": in total and per person who was
// in, and whether any of it is an estimate (days before minutes were saved).
export function timeIn(usage, range = 'day') {
  const days = (usage && usage.byDay) || [];
  if (!days.length) return null;
  const pick = range === 'week' ? days.slice(-7) : days.slice(-1);
  const minutes = pick.reduce((n, d) => n + (Number(d.minutes) || 0), 0);
  const people = pick.reduce((n, d) => n + (Number(d.people) || 0), 0);
  return { minutes, perPerson: people ? Math.round(minutes / people) : 0, estimate: pick.some((d) => d.estimate) };
}
