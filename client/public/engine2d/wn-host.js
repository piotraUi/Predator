// Most między silnikiem Waternelo a stroną-gospodarzem (np. Predator), która osadza edytor albo odtwarzacz w ramce.
// Włącza się tylko z parametrem ?host=1 i tylko w ramce. Wiadomości: {wn:1, type:"...", payload:"tekst"}
// przez postMessage, wyłącznie w obrębie tej samej domeny (origin).
(function () {
  'use strict';
  var active = /[?&]host=1(&|$)/.test(location.search) && window.parent !== window;
  var pending = [], ready = false, handlers = {};

  function post(type, payload) {
    try { window.parent.postMessage({ wn: 1, type: String(type), payload: payload == null ? '' : String(payload) }, location.origin); }
    catch (e) { /* strona zamknięta */ }
  }

  function toEngine(type, payload) {
    var M = window.Module;
    if (!M || !M._wn_web_host_push || !M.stringToNewUTF8) return;
    M._wn_web_host_push(M.stringToNewUTF8(type), M.stringToNewUTF8(payload == null ? '' : String(payload)));
  }

  window.addEventListener('message', function (e) {
    if (!active || e.origin !== location.origin || e.source !== window.parent) return;
    var m = e.data;
    if (!m || m.wn !== 1 || typeof m.type !== 'string') return;
    if (handlers[m.type]) { handlers[m.type](m.payload); return; }
    if (ready) toEngine(m.type, m.payload);
    else if (pending.length < 1024) pending.push(m);
  });

  window.WnHost = {
    active: active,
    post: post,
    on: function (type, fn) { handlers[type] = fn; },
    // wołane, gdy silnik jest gotowy: wysyła wiadomości, które przyszły wcześniej
    engineReady: function () {
      ready = true;
      pending.splice(0).forEach(function (m) { toEngine(m.type, m.payload); });
    },
    toEngine: toEngine
  };
})();
