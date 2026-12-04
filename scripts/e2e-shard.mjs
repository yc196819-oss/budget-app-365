// Runs one part of the browser tests, so CI can run the parts side by side.
//   node scripts/e2e-shard.mjs 2 3   -> the 2nd of 3 parts
// Files are split by their number of tests (heaviest first, each to the
// lightest part so far), so the parts take about the same time. Every file
// lands in exactly one part. With --list it only prints the files.
import { readdirSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

export function split(files, parts) {
  const bins = Array.from({ length: parts }, () => ({ weight: 0, files: [] }));
  const sorted = [...files].sort((a, b) => b.weight - a.weight || a.name.localeCompare(b.name));
  for (const f of sorted) {
    const bin = bins.reduce((min, b) => (b.weight < min.weight ? b : min), bins[0]);
    bin.weight += f.weight; bin.files.push(f.name);
  }
  return bins.map((b) => b.files.sort());
}

export function weigh(dir) {
  return readdirSync(dir).filter((n) => n.endsWith('.e2e.mjs')).map((name) => {
    const src = readFileSync(new URL(name, dir), 'utf8');
    // a test inside a loop runs several times; count the loop's lines as extra weight
    const tests = (src.match(/^\s*test\(/gm) || []).length;
    const loops = (src.match(/^for \(.*\) \{$/gm) || []).length;
    return { name, weight: Math.max(1, tests + loops * 2) };
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [n, m] = process.argv.slice(2, 4).map(Number);
  if (!(n >= 1 && m >= 1 && n <= m)) { console.error('usage: node scripts/e2e-shard.mjs <part> <parts> [--list]'); process.exit(2); }
  const dir = new URL('../tests/e2e/', import.meta.url);
  const mine = split(weigh(dir), m)[n - 1].map((f) => 'tests/e2e/' + f);
  console.log(`part ${n} of ${m}: ${mine.length} files`);
  if (process.argv.includes('--list')) { console.log(mine.join('\n')); process.exit(0); }
  const r = spawnSync(process.execPath, ['--test', '--test-concurrency=1', ...mine], { stdio: 'inherit' });
  process.exit(r.status ?? 1);
}
