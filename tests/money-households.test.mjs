// The money rounds: made-up households (tests/fixtures/money-households.mjs)
// run through the money screens' logic. One test per round.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HOUSEHOLDS, buildTxs, todayOf } from './fixtures/money-households.mjs';
import { upcoming } from '../public/app/src/domain/home.js';

test('round 1: late in the month, next month\'s rent and salary are "in the next two weeks"', () => {
  const h = HOUSEHOLDS.levi;
  const out = upcoming({ txs: buildTxs(h), cards: [], today: todayOf(h) });
  assert.deepEqual(out.map((u) => [u.label, u.title, u.amount]), [['1.12', 'שכר דירה', -5200], ['1.12', 'משכורת', 14000], ['3.12', 'גן ילדים', -2300]]);
  // A payment that did not come on its day is still shown (late), today.
  const late = buildTxs({ ...h, today: '2026-11-02' }).filter((t) => !(t.description === 'שכר דירה' && t.tx_date === '2026-11-01'));
  const l = upcoming({ txs: late, cards: [], today: new Date(2026, 10, 2) });
  assert.deepEqual(l.find((u) => u.title === 'שכר דירה'), { date: '2026-11-02', label: '2.11', title: 'שכר דירה', detail: 'הוצאה קבועה', amount: -5200 });
  // A payment that stopped more than a month ago is not.
  const stopped = buildTxs(h).filter((t) => !(t.description === 'גן ילדים' && t.tx_date >= '2026-10-01'));
  assert.equal(upcoming({ txs: stopped, cards: [], today: todayOf(h) }).some((u) => u.title === 'גן ילדים'), false);
});
