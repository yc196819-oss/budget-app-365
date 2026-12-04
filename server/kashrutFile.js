// The owner's "file for everything still waiting" is built here on the
// server, in the background: the owner presses once, can leave the app, and
// downloads the file when they come back. One build at a time; the result
// stays until the next build (or until the server restarts).
const STEP = 10000;

function makeFileJob({ now = () => new Date() } = {}) {
  let state = { status: 'idle', read: 0, found: 0, total: 0, started_at: null, finished_at: null, error: null };
  let products = [];
  let files = [];

  function status() {
    return { ...state, files: files.map((f) => ({ name: f.name, rows: f.rows })) };
  }

  // kashrut: makeKashrut(); total: rows waiting (for the progress);
  // toFiles(products): [{ name, rows, build() }] with build() giving the CSV.
  function start({ kashrut, skip = [], total = 0, toFiles }) {
    if (state.status === 'running') return status();
    state = { status: 'running', read: 0, found: 0, total: Number(total) || 0, started_at: now().toISOString(), finished_at: null, error: null };
    products = [];
    files = [];
    run({ kashrut, skip, toFiles }).catch((err) => {
      state = { ...state, status: 'failed', error: (err && err.message) || 'failed', finished_at: now().toISOString() };
    });
    return status();
  }

  async function run({ kashrut, skip, toFiles }) {
    let after = null;
    for (let i = 0; i < 200; i++) {
      const step = await kashrut.remaining({ skip, after, max: STEP });
      for (const p of step.products) products.push(p);
      state = { ...state, read: state.read + (step.scanned || 0), found: products.length };
      after = step.after;
      if (step.done || !after) break;
    }
    files = toFiles(products);
    state = { ...state, status: 'ready', finished_at: now().toISOString() };
  }

  function file(name) {
    if (state.status !== 'ready') return null;
    const f = files.find((x) => x.name === name);
    return f ? { name: f.name, rows: f.rows, text: f.build() } : null;
  }

  return { start, status, file };
}

// The files from the list: one with everything, and parts of `size`.
// The text is made only when asked for, so the server keeps only the list.
function filesOf(products, { toCsvParts, toCsvAll, sizeText, size = 10000 }) {
  const out = [];
  if (!products.length) return out;
  out.push({ name: 'kashrut-all.csv', rows: products.length, build: () => toCsvAll(products, sizeText).text });
  const count = Math.ceil(products.length / size);
  if (count > 1) {
    for (let i = 0; i < count; i++) {
      const name = 'kashrut-part-' + String(i + 1).padStart(2, '0') + '.csv';
      out.push({ name, rows: Math.min(size, products.length - i * size), build: () => toCsvParts(products, size, sizeText)[i].text });
    }
  }
  return out;
}

module.exports = { makeFileJob, filesOf, STEP };
