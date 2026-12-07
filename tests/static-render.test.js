const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { renderStatic } = require('../server/static-render');
const { h } = require('preact');

test('the opening picture is made into plain HTML on the server', () => {
  const Pic = () => h('svg', { viewBox: '0 0 10 10', 'aria-hidden': 'true' }, [h('rect', { class: 'sp-line', pathLength: '1', key: 1 }), null, false]);
  assert.equal(renderStatic(h('div', { class: 'a"b', hidden: true, onClick: () => {} }, h(Pic), 'x<y')),
    '<div class="a&quot;b" hidden><svg viewBox="0 0 10 10" aria-hidden="true"><rect class="sp-line" pathLength="1"></rect></svg>x&lt;y</div>');
});

test('the opening script picks the next picture in turn and can sit inside the page', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'app', 'boot.js'), 'utf8');
  assert.match(src, /window\.__splashArt = art/);
  assert.match(src, /splash:last/);
  assert.doesNotMatch(src, /<\/script/i);
});
