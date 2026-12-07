import { test } from 'node:test';
import assert from 'node:assert/strict';
import { noteText, replyStart, NOTE_MAX } from '../public/app/src/domain/txNote.js';

test('a note on a transaction: trimmed, no runs of empty lines, at most 500', () => {
  assert.equal(noteText('  מה זה?  '), 'מה זה?');
  assert.equal(noteText('שורה\r\n\r\n\r\n\r\nעוד'), 'שורה\n\nעוד');
  assert.equal(noteText('   \n  '), '');
  assert.equal(noteText(null), '');
  assert.equal(noteText('א'.repeat(900)).length, NOTE_MAX);
});

test('answering keeps the question above the reply', () => {
  assert.equal(replyStart('מה זה?'), 'מה זה?\n');
  assert.equal(replyStart(''), '');
});
