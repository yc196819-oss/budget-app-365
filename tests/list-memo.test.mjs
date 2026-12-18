// merchantKey and the payee words are kept per description, because a family
// with thousands of lines asks for the same few hundred names again and again.
// The kept answer must be exactly the fresh one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { merchantKey } from '../public/app/src/domain/money.js';
import { samePayeeStrict } from '../public/app/src/domain/home.js';

const names = ['שופרסל דיל 1234 ת"א', 'שופרסל דיל', 'רמי לוי שיווק השקמה', 'העברה לדני', 'העברה לנועה', 'דייויס', 'דיוויס לטיפולים', '', null, undefined, 'PAYPAL *SPOTIFY 4029357733'];

test('merchantKey gives the same answer the first time and every time after', () => {
  const first = names.map((n) => merchantKey(n));
  for (let i = 0; i < 3; i++) assert.deepEqual(names.map((n) => merchantKey(n)), first);
  assert.equal(merchantKey('שופרסל דיל 1234 ת"א'), merchantKey('שופרסל דיל'));
});

test('payee matching is unchanged when asked again', () => {
  const pairs = [['דייויס', 'דיוויס לטיפולים', true], ['העברה לנועה', 'העברה לדני', false]];
  for (let i = 0; i < 3; i++) for (const [a, b, want] of pairs) assert.equal(samePayeeStrict(a, b), want);
});

test('many different names do not break it (the store empties itself)', () => {
  for (let i = 0; i < 25000; i++) merchantKey('חנות ' + i + ' סניף');
  assert.equal(merchantKey('שופרסל דיל 99'), merchantKey('שופרסל דיל'));
});
