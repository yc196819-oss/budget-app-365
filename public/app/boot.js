// The opening picture, before the app's code arrives (inlined into the page
// by the server, so it needs no request): the page already holds
// the three drawings (hidden); this shows the next one in turn and starts its
// animation at once, so a slow start shows a picture coming to life instead
// of a blinking title. Plain script, no modules, nothing else.
(function () {
  var ARTS = ['house', 'plant', 'wallet'];
  var box = document.querySelector('#root .boot-art');
  if (!box) return;
  var last = null;
  try { last = localStorage.getItem('splash:last'); } catch (_e) { /* storage blocked */ }
  var art = ARTS[(ARTS.indexOf(last) + 1) % ARTS.length];
  try { localStorage.setItem('splash:last', art); } catch (_e) { /* storage blocked */ }
  window.__splashArt = art;
  if (document.timeline) window.__bootT = document.timeline.currentTime;
  var splash = box.querySelector('.splash');
  splash.className = 'splash loading sp-' + art;
  splash.setAttribute('data-art', art);
  var pics = box.querySelectorAll('[data-pic]');
  for (var i = 0; i < pics.length; i++) pics[i].hidden = pics[i].getAttribute('data-pic') !== art;
  var sub = box.querySelector('[data-sub="' + art + '"]');
  if (sub) sub.hidden = false;
  box.classList.add('is-on');
})();
