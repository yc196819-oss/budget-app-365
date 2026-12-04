// A short note on a transaction, for the other member of the household
// ("what is this?"). The database keeps up to 500 characters.
export const NOTE_MAX = 500;

// What gets saved: trimmed, no runs of empty lines, at most NOTE_MAX.
// '' means no note (the note is removed).
export function noteText(raw) {
  return String(raw == null ? '' : raw)
    .replace(/\r\n?/g, '\n')
    .split('\n').map((l) => l.trim()).join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, NOTE_MAX);
}

// Answering keeps the question: the reply goes on a new line under it.
export function replyStart(note) {
  const t = noteText(note);
  return t ? t + '\n' : '';
}
