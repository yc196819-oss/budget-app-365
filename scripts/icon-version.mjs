// The version in the icons' address (?v=…) is made from the pictures
// themselves. An installed app takes a new icon only when the icon's address
// changes, so a picture that changes must change it too: one version for all
// the icons, written into the manifest and the pages that link to them.
// Run: node scripts/icon-version.mjs (scripts/logo.mjs also does it).
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const PUBLIC = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');
export const ICONS = ['wallet-180.png', 'wallet-192.png', 'wallet-512.png', 'wallet-maskable-192.png', 'wallet-maskable-512.png'];
export const LINKED_FROM = ['manifest.json', 'app/index.html', 'app/pages/download.html'];

export function iconVersion(root = PUBLIC) {
  const h = createHash('sha256');
  for (const f of ICONS) h.update(f).update(readFileSync(join(root, f)));
  return h.digest('hex').slice(0, 10);
}

// Every icon address in the text, with this version.
export const withVersion = (text, v) => text.replace(/(\/wallet-[\w-]+\.png\?v=)\w+/g, '$1' + v);

export function writeIconVersion(root = PUBLIC) {
  const v = iconVersion(root);
  for (const f of LINKED_FROM) {
    const p = join(root, f);
    writeFileSync(p, withVersion(readFileSync(p, 'utf8'), v));
  }
  return v;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) console.log('icon version ' + writeIconVersion());
