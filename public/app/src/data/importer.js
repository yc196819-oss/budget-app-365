import { api } from '../lib/api.js';
import { applyRules } from '../domain/rules.js';
import { readXlsx } from '../lib/xlsx.js';
import { readXls } from '../lib/xls.js';
import { pdfText } from '../lib/pdf.js';
import { fileKind, decodeText, isBinaryXls, htmlTables, base64 } from '../lib/files.js';
import { aiEnabled } from '../lib/settings.js';
import { splitText, inParts } from '../domain/pdftext.js';
import { looksLikeJunk } from '../domain/repair.js';
import { reportError } from '../lib/telemetry.js';
import { issuerOf } from '../domain/sources.js';
import { parseCsv, rowsToTransactions, fromAi, importPrompt, categorizePrompt, categorizeText, waitingMerchants, applyAiCategories, prepare, categorizeFromHistory, categorizeByWords, fixedFromHistory } from '../domain/statement.js';

// Reads a statement file into import items, ready for review.
// Tables (Excel, CSV) are read here, on the device; only the names of
// merchants this household has never categorized go to the AI. PDFs and
// photos have no table to read, so their text or image goes to the AI.

const MAX_IMAGE_BYTES = 1400000; // the server accepts a 2MB request
// A statement's text goes in parts the AI reads whole and answers in full
// (a long part could cut the answer off), three at a time.
const PART = 6000;
const MERCHANTS_PER_CALL = 80;

// A reading failure we can explain. code: a short fixed word for the owner's
// numbers (which step fails most), never the file or its content.
export class ImportError extends Error {
  constructor(message, code = 'other') { super(message); this.code = code; }
}

async function aiImport(body) {
  if (!aiEnabled()) throw new ImportError('היועץ (AI) כבוי בפרופיל, ולכן אפשר לקרוא כרגע רק קובצי אקסל ו-CSV. הפעילו אותו כדי לקרוא PDF או צילום.', 'ai_off');
  const res = await api('/api/ai/import', { method: 'POST', body });
  return Array.isArray(res.transactions) ? res.transactions : [];
}

async function readTable(file, kind) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  // A file's own bytes tell its format better than its name: banks send
  // .xls files that are really .xlsx, HTML or text.
  const zip = bytes[0] === 0x50 && bytes[1] === 0x4b;
  if (kind === 'xlsx' || (kind === 'xls' && zip)) {
    let sheets;
    try {
      sheets = await readXlsx(bytes.buffer);
    } catch (_err) {
      throw new ImportError('לא הצלחנו לפתוח את קובץ האקסל. נסו להוריד אותו שוב, או להעלות PDF.', 'excel');
    }
    const rows = sheets.flatMap((s) => s.rows);
    if (!rows.some((r) => r.some((c) => String(c ?? '').trim()))) reportError(new Error('xlsx read as empty: ' + (sheets.parts || []).join(',')), 'import:xlsx-parts');
    return rows;
  }
  if (isBinaryXls(bytes)) {
    try {
      return readXls(bytes.buffer).flatMap((s) => s.rows);
    } catch (err) {
      if (err && err.code === 'password') throw new ImportError('קובץ האקסל נעול בסיסמה. פתחו אותו, הסירו את הסיסמה ושמרו, או העלו את ה-PDF של הפירוט.', 'password');
      reportError(err, 'xls');
      throw new ImportError('לא הצלחנו לפתוח את קובץ האקסל הישן. נסו להוריד אותו שוב, או להעלות PDF.', 'xls');
    }
  }
  const text = decodeText(bytes);
  return /^\s*</.test(text) ? htmlTables(text) : parseCsv(text);
}

// Every part of the text, read by the AI; a part that fails fails the file
// (half a statement saved as if whole would be worse than an error).
async function aiTextImport(text, categories, today) {
  const parts = splitText(text, PART, 16);
  const lists = await inParts(parts, 3, (part) => aiImport({ prompt: importPrompt(categories, today), text: part }));
  return fromAi(lists.flat(), categories);
}

// steps: 'read' -> 'find' -> 'sort' -> 'dupes'
export async function readStatement(file, { categories, history, rules = [], today = new Date(), onStep = () => {} }) {
  const kind = fileKind(file);
  if (!kind) throw new ImportError('סוג הקובץ לא נתמך. אפשר אקסל, CSV, PDF או צילום של הפירוט.', 'type');
  onStep('read');
  let items = [];
  let via = 'table';
  // A table with a card statement's headings (and no balance column) is a
  // card's statement even when its lines do not carry the card's digits.
  let cardTable = false;
  // The company named in the file's opening lines (which file is it?).
  let issuer = null;
  if (kind === 'xlsx' || kind === 'xls' || kind === 'csv' || kind === 'text') {
    const rows = await readTable(file, kind);
    onStep('find');
    items = rowsToTransactions(rows);
    const head = rows.slice(0, 15).map((r) => r.join(' ')).join(' ');
    cardTable = /בית ה?עסק|סכום חיוב|פירוט עסקאות/.test(head) && !/יתרה/.test(head);
    // Only the lines above the first dated one: a merchant is not the issuer.
    const top = [];
    for (const r of rows.slice(0, 15)) { const line = r.join(' '); if (/\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}/.test(line)) break; top.push(line); }
    issuer = issuerOf(top.join(' '));
    if (!items.length) {
      // Not a table we recognize: let the AI read the text.
      const text = rows.map((r) => r.join(' | ')).join('\n');
      if (!text.trim()) throw new ImportError('הקובץ ריק או לא קריא.', 'empty');
      via = 'ai';
      items = await aiTextImport(text, categories, today);
    }
  } else if (kind === 'pdf') {
    const text = await pdfText(await file.arrayBuffer());
    if (!text.trim()) throw new ImportError('לא מצאנו טקסט ב-PDF הזה (אולי זו סריקה). נסו צילום מסך או קובץ אקסל.', 'pdf_scan');
    onStep('find');
    const at = text.search(/\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}/);
    issuer = issuerOf(text.slice(0, at > 0 ? at : 400));
    via = 'ai';
    items = await aiTextImport(text, categories, today);
  } else {
    if (file.size > MAX_IMAGE_BYTES) throw new ImportError('התמונה גדולה מדי. צלמו מסך של הפירוט או הקטינו את התמונה.', 'image_big');
    onStep('find');
    via = 'ai';
    const mimeType = file.type === 'image/jpg' ? 'image/jpeg' : file.type || 'image/png';
    const fileData = base64(new Uint8Array(await file.arrayBuffer()));
    items = fromAi(await aiImport({ prompt: importPrompt(categories, today), text: '', fileData, mimeType }), categories);
  }
  if (!items.length) throw new ImportError('לא מצאנו תנועות בקובץ. בדקו שזה הפירוט עצמו ולא סיכום.', 'no_rows');

  onStep('sort');
  // The household's own rules first, then their past choices, then the AI for the rest.
  items = applyRules(items, rules);
  items = items.map((t) => (t.auto === 'rule' ? t : categorizeFromHistory([t], history)[0]));
  // What the words say plainly (an investment platform): no AI needed.
  items = categorizeByWords(items, categories);
  // A business marked as a fixed payment stays one.
  items = fixedFromHistory(items, history);
  const sent = waitingMerchants(items);
  if (sent.length && aiEnabled()) {
    const groups = [];
    for (let i = 0; i < sent.length; i += MERCHANTS_PER_CALL) groups.push(sent.slice(i, i + MERCHANTS_PER_CALL));
    await inParts(groups, 2, async (group) => {
      try {
        const answers = await aiImport({ prompt: categorizePrompt(categories), text: categorizeText(group) });
        items = applyAiCategories(items, group, answers, categories);
      } catch (err) {
        // No AI right now: those lines wait for the user.
        reportError(err, 'import:categorize');
      }
    });
  }
  // A file that was not a statement (a letter, a form): nothing is saved.
  if (looksLikeJunk(items)) {
    throw new ImportError('הקובץ הזה לא נראה כמו פירוט של כרטיס או בנק: כמעט כל השורות בו יצאו ₪1. כדאי לבדוק שזה הקובץ הנכון, או להעלות את הפירוט כאקסל או כצילום מסך.', 'junk');
  }
  onStep('dupes');
  // A card's own statement (most lines carry its last 4 digits) has no bank
  // card-charge lines to leave out.
  const fromCard = cardTable || items.filter((t) => t.card4).length > items.length / 2;
  return { items: prepare(items, history, { fromCard }), via, fromCard, issuer };
}

// Suggestions for lines already saved without a category: one line per
// merchant group goes to the AI, in groups of 80. Returns { [groupKey]: cat }.
export async function suggestCategories(groups, categories) {
  const out = {};
  const parts = [];
  for (let i = 0; i < groups.length; i += MERCHANTS_PER_CALL) parts.push(groups.slice(i, i + MERCHANTS_PER_CALL));
  await inParts(parts, 2, async (part) => {
    const sent = part.map((g) => ({ description: g.description, amount: g.amount, type: g.type, key: g.key }));
    const answers = await aiImport({ prompt: categorizePrompt(categories), text: categorizeText(sent) });
    const filled = applyAiCategories(sent, sent, answers, categories);
    for (const f of filled) if (f.category_id) out[f.key] = { category_id: f.category_id, subcategory_id: f.subcategory_id || null };
  });
  return out;
}
