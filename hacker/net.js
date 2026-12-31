// The only file that knows how the page talks to the server.
// Server -> page: a stream of JSON messages at GET /events?role=hacker (server-sent events).
// Page -> server: POST /send with one JSON message as the body.
// If the real server speaks differently (e.g. WebSocket), change this file only.
(function () {
  const handlers = {};
  let statusFn = function () {};

  function on(type, fn) { handlers[type] = fn; }
  function onStatus(fn) { statusFn = fn; }

  function send(msg) {
    return fetch('/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(msg),
    }).catch(function () { statusFn('offline'); });
  }

  function connect() {
    const es = new EventSource('/events?role=hacker');
    es.onopen = function () {
      statusFn('online');
      send({ type: 'hacker_join' }); // on every (re)connect, so we always get a fresh state
    };
    es.onerror = function () { statusFn('offline'); }; // EventSource retries by itself
    es.onmessage = function (e) {
      let msg;
      try { msg = JSON.parse(e.data); } catch (err) { return; }
      const fn = handlers[msg.type];
      if (fn) fn(msg);
    };
  }

  window.Net = { on: on, onStatus: onStatus, send: send, connect: connect };
})();
