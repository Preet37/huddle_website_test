'use strict';
// Thief page. The server owns all rules: this page sends which way the Thief
// walks and which codes are typed, and draws what comes back.
// It is never told where the cameras are or what the door codes are.
(function () {
  const SVG = 'http://www.w3.org/2000/svg';
  const SYMBOLS = [['★', 'Star'], ['▲', 'Triangle'], ['●', 'Circle'], ['■', 'Square']]; // keys 1 to 4
  const CODE_LENGTH = 3;
  const $ = (id) => document.getElementById(id);

  let state = null;
  let hacker = false;
  let hackerAddress = '';
  let clockOffset = 0;    // server time minus this laptop's time
  let shown = null;       // where the Thief is drawn, gliding towards state.thief
  let figure = null;
  let typed = '';
  let typedFor = null;    // the door the typed symbols belong to

  const now = () => Date.now() + clockOffset;
  const seconds = (ms) => Math.max(0, Math.ceil(ms / 1000));
  const clock = (ms) => `${Math.floor(seconds(ms) / 60)}:${String(seconds(ms) % 60).padStart(2, '0')}`;
  const playing = () => !!state && state.phase === 'playing';

  // ---- talking to the server ----

  async function send(message) {
    const res = await fetch('/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(message),
    });
    if (!res.ok) throw new Error(`The server refused ${message.type}`);
  }

  const on = {
    players(m) {
      hacker = m.hacker;
      hackerAddress = m.hackerAddress;
      drawCover();
      drawSide();
    },
    state(m) {
      const fresh = !state || state.phase !== m.phase;
      state = m;
      clockOffset = m.now - Date.now();
      if (fresh) {
        shown = null;
        clearTyped();
        say('');
        walked = null; // the server starts every game with the Thief standing still
        walk();
      }
      drawMap();
      drawCover();
      drawSide();
    },
    moved(m) {
      if (!state) return;
      const doorBefore = state.atDoor;
      state.thief = { x: m.x, y: m.y };
      state.atDoor = m.atDoor;
      if (doorBefore !== m.atDoor) { drawMap(); drawSide(); }
    },
    spotted(m) {
      if (!state) return;
      state.lives = m.lives;
      shown = null;
      say('A camera saw you. You are back at the start.');
      $('mapwrap').classList.remove('spotted');
      void $('mapwrap').offsetWidth;
      $('mapwrap').classList.add('spotted');
      drawSide();
    },
    code_wrong() {
      clearTyped();
      $('door').classList.add('wrong');
      $('door-help').textContent = 'Wrong code. Ask the Hacker again: codes change every 45 seconds.';
    },
    camera_off(m) { if (state) { state.cameraOffUntil = m.offUntil; tick(); } },
    camera_on() { if (state) { state.cameraOffUntil = null; tick(); } },
  };

  function connect() {
    const stream = new EventSource('/events?role=thief');
    const online = (yes) => {
      $('conn').textContent = yes ? 'connected' : 'offline, retrying';
      $('conn').className = `conn ${yes ? 'online' : 'offline'}`;
    };
    stream.onopen = () => { online(true); walked = null; walk(); };
    stream.onerror = () => online(false); // the browser reconnects by itself
    stream.onmessage = (e) => {
      const message = JSON.parse(e.data);
      if (on[message.type]) on[message.type](message);
    };
  }

  // ---- keys ----

  const KEYS = {
    ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down',
    ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
  };
  const held = new Set();
  let walked = null;      // the direction the server knows about
  let sending = false;

  // One at a time, so a "stop" can never overtake the "go" before it.
  async function walk() {
    if (sending) return;
    const dx = held.has('right') - held.has('left');
    const dy = held.has('down') - held.has('up');
    const wanted = `${dx},${dy}`;
    if (wanted === walked) return;
    sending = true;
    try {
      await send({ type: 'move', dx, dy });
      walked = wanted;
    } catch {
      await new Promise((r) => setTimeout(r, 300));
    }
    sending = false;
    walk();
  }

  function letGo() {
    held.clear();
    walk();
  }

  addEventListener('keydown', (e) => {
    if (!playing() || e.metaKey || e.ctrlKey || e.altKey) return;
    if (KEYS[e.code]) {
      e.preventDefault();
      held.add(KEYS[e.code]);
      walk();
    } else if (/^(Digit|Numpad)[1-4]$/.test(e.code)) {
      if (!e.repeat) type(SYMBOLS[e.code.slice(-1) - 1][0]);
    } else if (e.key === 'Backspace') {
      typed = typed.slice(0, -1);
      drawTyped();
    }
  });
  addEventListener('keyup', (e) => { if (KEYS[e.code]) { held.delete(KEYS[e.code]); walk(); } });
  addEventListener('blur', letGo);
  document.addEventListener('visibilitychange', () => { if (document.hidden) letGo(); });

  function type(symbol) {
    if (!playing() || !state.atDoor) return;
    $('door').classList.remove('wrong');
    typed += symbol;
    drawTyped();
    if (typed.length < CODE_LENGTH) return;
    const code = typed;
    typed = '';
    send({ type: 'code', doorId: state.atDoor, code }).catch(() => {
      clearTyped();
      say('The code did not reach the server. Type it again.');
    });
  }

  function clearTyped() {
    typed = '';
    $('door').classList.remove('wrong');
    drawTyped();
  }

  $('symbols').append(...SYMBOLS.map(([symbol, name], i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('aria-label', name);
    const key = document.createElement('small');
    key.textContent = i + 1;
    b.append(symbol, key);
    b.onclick = () => type(symbol);
    return b;
  }));

  // ---- drawing ----

  function el(name, attributes, text) {
    const e = document.createElementNS(SVG, name);
    for (const k in attributes) e.setAttribute(k, attributes[k]);
    if (text != null) e.textContent = text;
    return e;
  }

  function group(name, ...children) {
    const g = el('g', { class: name });
    g.append(...children);
    return g;
  }

  function drawMap() {
    const { map, doors, loot, exit } = state;
    const svg = $('map');
    svg.setAttribute('viewBox', `0 0 ${map.width} ${map.height}`);
    svg.replaceChildren(
      el('rect', { class: 'floor', x: 0, y: 0, width: map.width, height: map.height }),
      ...map.walls.map((w) => el('rect', { class: 'wall', x: w.x, y: w.y, width: w.w, height: w.h })),
      ...doors.map((d) => group(`door${d.open ? ' open' : ''}${d.id === state.atDoor ? ' here' : ''}`,
        el('rect', { x: d.x - 14, y: d.y - 14, width: 28, height: 28, rx: 4 }),
        el('text', { class: 'letter', x: d.x, y: d.y + 1 }, d.label.replace('Door ', '')))),
      group(`exit${state.hasLoot ? ' now' : ''}`,
        el('rect', { x: exit.x - 16, y: exit.y - 16, width: 32, height: 32, rx: 3 }),
        el('text', { x: exit.x, y: exit.y - 23 }, 'Exit')),
    );
    if (!state.hasLoot) {
      svg.append(group('loot',
        el('path', { d: `M${loot.x - 13} ${loot.y - 3}l6 -8h14l6 8l-13 15z` }),
        el('text', { x: loot.x, y: loot.y + 28 }, 'Loot')));
    }
    figure = group('thief',
      el('circle', { r: 10 }),
      el('rect', { x: -10, y: -5, width: 20, height: 6 }),
      el('circle', { class: 'eye', cx: -4, cy: -2, r: 1.7 }),
      el('circle', { class: 'eye', cx: 4, cy: -2, r: 1.7 }));
    if (state.hasLoot) figure.append(el('circle', { class: 'bag', cx: 8, cy: 8, r: 5 }));
    svg.append(figure);
    placeFigure();
  }

  function placeFigure() {
    if (!state || !figure) return;
    const { x, y } = state.thief;
    if (!shown) shown = { x, y };
    shown.x += (x - shown.x) * 0.45;
    shown.y += (y - shown.y) * 0.45;
    figure.setAttribute('transform', `translate(${shown.x.toFixed(2)} ${shown.y.toFixed(2)})`);
  }

  function drawCover() {
    if (!state) return;
    $('cover').classList.toggle('hidden', playing());
    if (playing()) return;
    const r = state.result;
    let title = 'You are the Thief';
    let text = 'Get the loot and reach the exit in 4 minutes. There are cameras you can’t see and doors you have no codes for. The Hacker has both, but can’t see where you are, so keep talking.';
    if (r && r.won) { title = 'You got away'; text = `You are out with the loot and ${clock(r.timeLeft)} to spare.`; }
    else if (r && r.reason === 'time') { title = 'Out of time'; text = 'The 4 minutes are over and you are still inside.'; }
    else if (r) { title = 'Caught'; text = 'The cameras saw you three times.'; }
    $('cover-title').textContent = title;
    $('cover-text').textContent = text;
    $('cover-hacker').textContent = hacker ? 'The Hacker is here.' : `Waiting for the Hacker. On the other laptop, open ${hackerAddress}`;
    $('start').textContent = r ? 'Play again' : 'Start the heist';
    $('start').disabled = !hacker;
  }

  function drawTyped() {
    [...$('typed').children].forEach((box, i) => { box.textContent = typed[i] || ''; });
  }

  function drawSide() {
    if (!state) return;
    const { lives, hasLoot, atDoor } = state;
    $('lives').textContent = lives === 1 ? 'Last life' : `${lives} lives`;
    $('lives').classList.toggle('low', lives === 1);

    if (atDoor !== typedFor) { typedFor = atDoor; clearTyped(); }
    const door = playing() && state.doors.find((d) => d.id === atDoor);
    $('door').classList.toggle('here', !!door);
    for (const b of $('symbols').children) b.disabled = !door;
    if (!$('door').classList.contains('wrong')) {
      $('door-title').textContent = door ? `${door.label} is locked` : 'No locked door here';
      $('door-help').textContent = door ? 'Ask the Hacker for the 3 symbols.' : 'Walk up to a door to enter its code.';
    }
    $('job').textContent = hasLoot ? 'You have the loot. Get to the exit.' : 'Get to the loot.';
    if (playing() && !hacker) say('The Hacker lost the connection. The clock keeps running.');
    else if ($('message').textContent.startsWith('The Hacker lost')) say('');
  }

  function say(text) { $('message').textContent = text; }

  function tick() {
    if (!state) return;
    const left = playing() ? state.endsAt - now() : state.result ? state.result.timeLeft : 4 * 60 * 1000;
    $('time').textContent = clock(left);
    $('time').classList.toggle('low', playing() && left <= 30000);
    const off = playing() && state.cameraOffUntil;
    $('cameras').textContent = off ? `One camera is off for ${seconds(off - now())} s` : 'All cameras are on.';
    $('cameras').classList.toggle('off', !!off);
  }

  $('start').onclick = () => {
    $('start').blur();
    send({ type: 'start' }).catch(() => { $('cover-hacker').textContent = 'The server did not answer. Try again.'; });
  };
  setInterval(tick, 100);
  (function frame() { placeFigure(); requestAnimationFrame(frame); })();
  connect();
})();
