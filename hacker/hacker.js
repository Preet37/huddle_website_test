// Hacker page. Sees the whole map, every camera and every door code.
// The server owns all rules and timers; this page only shows what the server says
// and asks it to switch a camera off.
(function () {
  const OFF_MS = 5000;     // a camera stays off this long (for the progress bar only)
  const WAIT_MS = 10000;   // then the Hacker waits this long (for the progress bar only)
  const CODE_MS = 45000;   // door codes change this often (for the progress bar only)
  const SVG = 'http://www.w3.org/2000/svg';

  const $ = function (id) { return document.getElementById(id); };
  let clockOffset = 0;     // server time minus this laptop's time
  const S = { map: null, cameras: [], doors: [], codes: {}, nextCodeChangeAt: 0, readyAt: 0 };

  function now() { return Date.now() + clockOffset; }
  // A door code is 3 symbols (★ ▲ ● ■). Show them spaced apart so they are easy to read aloud.
  function showCode(code) { return code ? Array.from(code).join(' ') : '· · ·'; }
  function secs(ms) { return Math.max(0, Math.ceil(ms / 1000)); }
  function el(name, attrs, text) {
    const e = document.createElementNS(SVG, name);
    Object.keys(attrs || {}).forEach(function (k) { e.setAttribute(k, attrs[k]); });
    if (text != null) e.textContent = text;
    return e;
  }
  function html(name, cls, text) {
    const e = document.createElement(name);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function cameraBusy() { return S.cameras.some(function (c) { return c.offUntil; }); }
  function ready() { return !cameraBusy() && now() >= S.readyAt; }

  function switchOff(id) {
    if (!ready()) return;
    $('message').textContent = '';
    Net.send({ type: 'camera_off', cameraId: id });
  }

  // ---- drawing ----
  function drawMap() {
    const svg = $('map');
    svg.textContent = '';
    if (!S.map) return;
    svg.setAttribute('viewBox', '0 0 ' + S.map.width + ' ' + S.map.height);
    svg.appendChild(el('rect', { class: 'floor', x: 0, y: 0, width: S.map.width, height: S.map.height }));
    (S.map.walls || []).forEach(function (w) {
      svg.appendChild(el('rect', { class: 'wall', x: w.x, y: w.y, width: w.w, height: w.h }));
    });
    S.doors.forEach(function (d) {
      const g = el('g', { class: 'door', 'data-id': d.id });
      g.appendChild(el('rect', { x: d.x - 28, y: d.y - 14, width: 56, height: 28, rx: 4 }));
      g.appendChild(el('text', { x: d.x, y: d.y - 20 }, d.label || d.id));
      g.appendChild(el('text', { class: 'doorcode', x: d.x, y: d.y + 4 }, showCode(S.codes[d.id])));
      svg.appendChild(g);
    });
    S.cameras.forEach(function (c) {
      const g = el('g', { class: 'cam' + (c.offUntil ? ' off' : ''), 'data-id': c.id });
      g.appendChild(el('circle', { class: 'cone', cx: c.x, cy: c.y, r: 60 }));
      g.appendChild(el('circle', { class: 'dot', cx: c.x, cy: c.y, r: 8 }));
      g.appendChild(el('text', { x: c.x, y: c.y - 14 }, c.label || c.id));
      g.addEventListener('click', function () { switchOff(c.id); });
      svg.appendChild(g);
    });
  }

  function drawLists() {
    const cams = $('cams');
    cams.textContent = '';
    S.cameras.forEach(function (c) {
      const li = html('li', c.offUntil ? 'off' : '');
      li.appendChild(html('span', '', (c.label || c.id) + (c.offUntil ? ' — off' : '')));
      const b = html('button', '', 'Switch off');
      b.disabled = !ready();
      b.addEventListener('click', function () { switchOff(c.id); });
      li.appendChild(b);
      cams.appendChild(li);
    });
    const doors = $('doors');
    doors.textContent = '';
    S.doors.forEach(function (d) {
      const li = html('li');
      li.appendChild(html('span', '', d.label || d.id));
      const code = html('span', 'code', showCode(S.codes[d.id]));
      code.dataset.id = d.id;
      li.appendChild(code);
      doors.appendChild(li);
    });
  }

  function drawAll() {
    $('waiting').classList.toggle('hidden', !!S.map);
    drawMap();
    drawLists();
  }

  // ---- countdowns, 10 times a second ----
  function tick() {
    if (!S.map) return;
    const t = now();
    const status = $('camstatus'), bar = $('cambar');
    const off = S.cameras.filter(function (c) { return c.offUntil; })[0];
    let wasReady = tick.wasReady;
    if (off) {
      const left = off.offUntil - t;
      status.textContent = 'Camera off — ' + secs(left) + 's';
      status.className = 'status busy';
      bar.className = 'busy';
      bar.style.width = Math.max(0, Math.min(100, (left / OFF_MS) * 100)) + '%';
    } else if (t < S.readyAt) {
      const left = S.readyAt - t;
      status.textContent = 'Recharging — ' + secs(left) + 's';
      status.className = 'status wait';
      bar.className = '';
      bar.style.width = Math.max(0, Math.min(100, ((WAIT_MS - left) / WAIT_MS) * 100)) + '%';
    } else {
      status.textContent = 'Ready';
      status.className = 'status';
      bar.className = '';
      bar.style.width = '100%';
    }
    const nowReady = ready();
    if (wasReady !== nowReady) { tick.wasReady = nowReady; drawLists(); }

    const left = S.nextCodeChangeAt - t;
    $('codestatus').textContent = 'Changes in ' + secs(left) + 's';
    $('codebar').style.width = Math.max(0, Math.min(100, (left / CODE_MS) * 100)) + '%';
  }
  setInterval(tick, 100);

  // ---- messages from the server ----
  Net.onStatus(function (s) {
    const c = $('conn');
    c.textContent = s === 'online' ? 'connected' : 'offline — retrying';
    c.className = 'conn ' + s;
  });

  Net.on('state', function (m) {
    clockOffset = (m.now || Date.now()) - Date.now();
    S.map = m.map;
    S.cameras = m.cameras || [];
    S.doors = m.doors || [];
    S.codes = m.codes || {};
    S.nextCodeChangeAt = m.nextCodeChangeAt || 0;
    S.readyAt = m.readyAt || 0;
    tick.wasReady = undefined;
    drawAll();
  });

  Net.on('camera_off_ok', function (m) {
    S.cameras.forEach(function (c) { if (c.id === m.cameraId) c.offUntil = m.offUntil; });
    S.readyAt = m.readyAt;
    drawAll();
  });

  Net.on('camera_on', function (m) {
    S.cameras.forEach(function (c) { if (c.id === m.cameraId) c.offUntil = null; });
    drawAll();
  });

  Net.on('camera_off_denied', function (m) {
    const why = { cooldown: 'Still recharging.', already_off: 'A camera is already off.', unknown_camera: 'That camera does not exist.' };
    $('message').textContent = why[m.reason] || 'Not allowed right now.';
  });

  Net.on('codes_changed', function (m) {
    S.codes = m.codes || {};
    S.nextCodeChangeAt = m.nextCodeChangeAt;
    drawAll();
    document.querySelectorAll('.code').forEach(function (e) {
      e.classList.remove('changed'); void e.offsetWidth; e.classList.add('changed');
    });
  });

  Net.connect();
})();
