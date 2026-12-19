// Things this device just added (an expense, an item), for a few seconds, so
// the list they land in can show where they went.
const added = new Map();
const KEEP_MS = 4000;
export function markAdded(ids) { const t = Date.now(); ids.forEach((id) => id != null && added.set(String(id), t)); }
export function isJustAdded(id) {
  const t = added.get(String(id));
  if (t == null) return false;
  if (Date.now() - t > KEEP_MS) { added.delete(String(id)); return false; }
  return true;
}
