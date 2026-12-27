// A chain's own code for what it weighs or sells loose ("7290000000120"):
// 120 is kiwi at Rami Levy and something else at another chain (2026-12-18:
// Rami Levy's kiwi was filed as "עגבניות לבישול", a name from another chain,
// so a search for kiwi never found it). Such a code is kept under a code of
// that chain alone: "98", four digits for the chain, the code's last eight.
// 14 digits, so it still fits where a barcode does. A chain and its online
// shop number their products alike, so they share it.
const OWN_CODE = /^7290000000\d{3}$/;

// Four digits for a chain, the same every night (a hash of its key).
function chainNo(key) {
  let h = 2166136261;
  for (const ch of String(key || '').replace(/-online$/, '')) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619) >>> 0; }
  return String(h % 10000).padStart(4, '0');
}

const isOwnCode = (code) => OWN_CODE.test(String(code || ''));
const chainCode = (code, chainKey) => (isOwnCode(code) && chainKey ? '98' + chainNo(chainKey) + String(code).slice(-8) : code);

module.exports = { chainCode, chainNo, isOwnCode };
