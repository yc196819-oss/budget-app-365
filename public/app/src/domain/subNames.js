// The names of services paid by subscription, as they are written on a card
// statement. Used by the fixed-costs check and by the subscription cards
// (subs.js). Pure.
//
// The first word of each row is the service's id. It is kept in what the
// household answered, so it must not change.
const BRANDS = {
  // Watching and listening
  netflix: /netflix|נטפליקס/i, disney: /disney|דיסני/i, spotify: /spotify|ספוטיפיי/i, youtube: /youtube/i, prime: /amazon prime|prime ?video/i, appletv: /apple ?tv/i, deezer: /deezer/i, hbo: /\bhbo\b/i, paramount: /paramount/i, crunchyroll: /crunchyroll/i, tidal: /\btidal\b/i, audible: /audible/i, storytel: /storytel/i, twitch: /twitch/i, patreon: /patreon/i, substack: /substack/i,
  // Storage, work, AI
  icloud: /icloud/i, googleone: /google ?\*? ?one\b/i, dropbox: /dropbox/i, adobe: /adobe/i, canva: /canva/i, office: /(?:microsoft|office) ?\*? ?365/i, chatgpt: /chatgpt|openai/i, claude: /claude\.?ai|anthropic/i, cursor: /\bcursor\b/i, midjourney: /midjourney/i, perplexity: /perplexity/i, notion: /\bnotion\b/i, github: /github/i, grammarly: /grammarly/i, evernote: /evernote/i, linkedin: /linkedin/i, zoom: /zoom\.(?:us|com)/i, wix: /\bwix\b/i, squarespace: /squarespace/i,
  // Protection
  norton: /norton/i, mcafee: /mcafee/i, kaspersky: /kaspersky/i, eset: /\beset\b/i, bitdefender: /bitdefender/i, expressvpn: /expressvpn/i, nordvpn: /nord ?vpn/i, surfshark: /surfshark/i,
  // Learning, sport, news, delivery
  duolingo: /duolingo/i, strava: /strava/i, headspace: /headspace/i, nyt: /nytimes|new york times/i, wolt: /wolt ?(?:plus|\+)|וולט ?(?:פלוס|\+)/i, ynet: /ידיעות אחרונות/, haaretz: /^הארץ(?![א-ת])|עיתון הארץ|haaretz/i, globes: /עיתון גלובס|מנוי גלובס/, makor: /מקור ראשון/, holmes: /הולמס ?פלייס|holmes ?place/i, goactive: /גו ?אקטיב|go ?active/i
};
// A store that also sells one-time things: a subscription only once it is
// charged again a month later.
const STORES = { apple: /apple\.com|itunes/i, google: /google ?\*|google play/i, playstation: /playstation|\bpsn\b/i, xbox: /\bxbox\b/i, nintendo: /nintendo/i };
const SAYS = /מנוי/;

const find = (list, d) => (Object.entries(list).find(([, re]) => re.test(d)) || [])[0] || null;
// { id, store } of the service behind a line ("NETFLIX.COM" and "Netflix
// AMSTERDAM" are one); id null when the line only says "מנוי"; null when it
// is no known subscription.
export function serviceOf(description) {
  const d = String(description || '');
  const id = find(BRANDS, d);
  if (id) return { id, store: false };
  const store = find(STORES, d);
  if (store) return { id: store, store: true };
  return SAYS.test(d) ? { id: null, store: false } : null;
}
