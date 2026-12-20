// Items written as people write them, searched as the chains name them
// (2026-12-18, Rami Levy receipt).
import { test } from 'node:test';
import assert from 'node:assert/strict';

test('jelly powder is searched as the chains name it, a dessert by its brand when nothing else is found', async () => {
  const { searchTerm, looser } = await import('../public/app/src/domain/prices.js');
  assert.equal(searchTerm("אבקת ג'לי"), "ג'לי בטעם");
  assert.equal(searchTerm('אבקת ג׳לי'), "ג'לי בטעם");
  assert.equal(looser('מעדן גמדים'), 'גמדים');
});
