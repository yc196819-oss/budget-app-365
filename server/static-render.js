// Turns a small preact tree (htm + h, no state, no effects) into HTML on the
// server. Used for the opening picture, so the page can draw it before the
// app's code has arrived.
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function renderStatic(node) {
  if (node == null || node === false || node === true) return '';
  if (Array.isArray(node)) return node.map(renderStatic).join('');
  if (typeof node !== 'object') return esc(node);
  const { type, props = {} } = node;
  if (typeof type === 'function') return renderStatic(type(props));
  let attrs = '';
  for (const [k, v] of Object.entries(props)) {
    if (k === 'children' || k === 'key' || k === 'ref' || k.startsWith('on') || v == null || v === false) continue;
    const name = k === 'className' ? 'class' : k;
    attrs += v === true ? ' ' + name : ' ' + name + '="' + esc(v) + '"';
  }
  if (VOID.has(type)) return '<' + type + attrs + '>';
  return '<' + type + attrs + '>' + renderStatic(props.children) + '</' + type + '>';
}

module.exports = { renderStatic };
