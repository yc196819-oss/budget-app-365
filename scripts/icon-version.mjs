// The version in the icons' address (?v=…) is made from the pictures
// themselves. An installed app takes a new icon only when the icon's address
// changes, so a picture that changes must change it too: each icon's version is
// written into the manifest and the pages that link to it. (The app reads the
// iPhone icon's version from its page, to tell when that icon changed.)
// Run: node scripts/icon-version.mjs (scripts/logo.mjs also does it).
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const PUBLIC = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');
export const ICONS = ['wallet-180.png', 'wallet-192.png', 'wallet-512.png', 'wallet-maskable-192.png', 'wallet-maskable-512.png'];
export const LINKED_FROM = ['manifest.json', 'app/index.html', 'app/pages/download.html'];

export const iconVersion = (file, root = PUBLIC) => createHash('sha256').update(readFileSync(join(root, file))).digest('hex').slice(0, 10);

// Every icon address in the text, with its picture's version.
export const withVersions = (text, root = PUBLIC) => text.replace(/\/(wallet-[\w-]+\.png)\?v=\w+/g, (_all, file) => '/' + file + '?v=' + iconVersion(file, root));

export function writeIconVersions(root = PUBLIC) {
  for (const f of LINKED_FROM) {
    const p = join(root, f);
    writeFileSync(p, withVersions(readFileSync(p, 'utf8'), root));
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) writeIconVersions();
