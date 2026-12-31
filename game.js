'use strict';
// The rules of the heist. No network code in here: server.js passes in a clock
// and two functions that send a message to the Thief page and the Hacker page.
// All messages are described in DECISIONS.md.

const crypto = require('crypto');

const GAME_MS = 4 * 60 * 1000;
const LIVES = 3;
const CODES_MS = 45000;
const CODE_SYMBOLS = ['★', '▲', '●', '■'];
const CODE_LENGTH = 3;
const CAMERA_OFF_MS = 5000;
const CAMERA_WAIT_MS = 10000;

const SPEED = 120;       // map units per second
const BODY = 8;          // the Thief is a square of twice this size
const CAMERA_SEES = 60;  // same circle the Hacker page draws around a camera
const DOOR_HALF = 10;    // as thick as the walls, so nobody snags on a door while walking past
const DOOR_REACH = 45;
const TOUCH = 20;

const wall = (x, y, w, h) => ({ x, y, w, h });
const MAP = {
  width: 800,
  height: 500,
  walls: [
    // outside
    wall(0, 0, 800, 20), wall(0, 480, 800, 20), wall(0, 20, 20, 460), wall(780, 20, 20, 460),
    // above the corridor, with gaps for the open room, door B and door C
    wall(20, 190, 90, 20), wall(170, 190, 136, 20), wall(334, 190, 312, 20), wall(674, 190, 106, 20),
    // below the corridor, with gaps for door A, the open room and door E
    wall(20, 290, 106, 20), wall(154, 290, 311, 20), wall(515, 290, 131, 20), wall(674, 290, 106, 20),
    // between the upper rooms, with a gap for door D
    wall(260, 20, 20, 170), wall(520, 20, 20, 71), wall(520, 119, 20, 71),
    // between the lower rooms
    wall(260, 310, 20, 170), wall(520, 310, 20, 170),
  ],
};
const DOORS = [
  { id: 'a', label: 'Door A', x: 140, y: 300 },
  { id: 'b', label: 'Door B', x: 320, y: 200 },
  { id: 'c', label: 'Door C', x: 660, y: 200 },
  { id: 'd', label: 'Door D', x: 530, y: 105 },
  { id: 'e', label: 'Door E', x: 660, y: 300 },
];
const CAMERAS = [
  { id: '1', label: 'Camera 1', x: 400, y: 250 },
  { id: '2', label: 'Camera 2', x: 580, y: 250 },
  { id: '3', label: 'Camera 3', x: 420, y: 110 },
  { id: '4', label: 'Camera 4', x: 660, y: 100 },
];
const START = { x: 60, y: 440 };
const LOOT = { x: 740, y: 50 };
const EXIT = { x: 740, y: 440 };

const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

const newCode = () => Array.from({ length: CODE_LENGTH }, () => CODE_SYMBOLS[crypto.randomInt(CODE_SYMBOLS.length)]).join('');

// Every door gets a code that no door had just now, so an old one never works.
function newCodes(old = {}) {
  const codes = {};
  const used = new Set(Object.values(old));
  for (const door of DOORS) {
    let code;
    do code = newCode(); while (used.has(code));
    used.add(code);
    codes[door.id] = code;
  }
  return codes;
}

function createGame({ now, toThief, toHacker }) {
  let phase = 'lobby'; // lobby, playing, over
  let result = null;
  let endsAt = 0;
  let lives = LIVES;
  let thief = { ...START };
  let direction = { dx: 0, dy: 0 };
  let hasLoot = false;
  let open = new Set();
  let codes = {};
  let nextCodeChangeAt = 0;
  let off = null; // { id, until }
  let readyAt = 0;
  let lastTick = 0;

  // What each page is told. The Thief never gets cameras or codes, and the
  // Hacker never gets the Thief's position.

  function thiefState() {
    return {
      type: 'state', phase, now: now(), endsAt, lives, hasLoot, result,
      map: MAP, loot: LOOT, exit: EXIT,
      doors: DOORS.map((d) => ({ ...d, open: open.has(d.id) })),
      thief: { x: thief.x, y: thief.y }, atDoor: doorInReach(),
      cameraOffUntil: off ? off.until : null,
    };
  }

  function hackerState() {
    if (phase !== 'playing') return { type: 'state', now: now(), map: null };
    return {
      type: 'state', now: now(), map: MAP,
      cameras: CAMERAS.map((c) => ({ ...c, offUntil: off && off.id === c.id ? off.until : null })),
      doors: DOORS, codes, nextCodeChangeAt, readyAt,
    };
  }

  function doorInReach() {
    const door = DOORS.find((d) => !open.has(d.id) && distance(d, thief) <= DOOR_REACH);
    return door ? door.id : null;
  }

  function start() {
    if (phase === 'playing') return;
    phase = 'playing';
    result = null;
    endsAt = now() + GAME_MS;
    lives = LIVES;
    thief = { ...START };
    direction = { dx: 0, dy: 0 };
    hasLoot = false;
    open = new Set();
    codes = newCodes();
    nextCodeChangeAt = now() + CODES_MS;
    off = null;
    readyAt = 0;
    lastTick = now();
    toThief(thiefState());
    toHacker(hackerState());
  }

  function finish(won, reason) {
    phase = 'over';
    result = { won, reason, timeLeft: Math.max(0, endsAt - now()) };
    off = null;
    direction = { dx: 0, dy: 0 };
    toThief(thiefState());
    toHacker(hackerState());
  }

  // Thief

  function move(dx, dy) {
    direction = { dx, dy };
  }

  function tryCode(doorId, code) {
    if (phase !== 'playing' || doorInReach() !== doorId) return;
    if (codes[doorId] !== code) return toThief({ type: 'code_wrong', doorId });
    open.add(doorId);
    toThief(thiefState());
  }

  function blocked(x, y) {
    const hits = (r) => x + BODY > r.x && x - BODY < r.x + r.w && y + BODY > r.y && y - BODY < r.y + r.h;
    return MAP.walls.some(hits) || DOORS.some((d) => !open.has(d.id)
      && hits({ x: d.x - DOOR_HALF, y: d.y - DOOR_HALF, w: DOOR_HALF * 2, h: DOOR_HALF * 2 }));
  }

  function walk(seconds) {
    const { dx, dy } = direction;
    if (!dx && !dy) return;
    const far = SPEED * seconds * (dx && dy ? Math.SQRT1_2 : 1);
    const before = { ...thief };
    // In small steps, one axis at a time, so the Thief slides along walls.
    for (let left = far; left > 0; left -= 1) {
      const step = Math.min(1, left);
      if (dx && !blocked(thief.x + dx * step, thief.y)) thief.x += dx * step;
      if (dy && !blocked(thief.x, thief.y + dy * step)) thief.y += dy * step;
    }
    if (thief.x !== before.x || thief.y !== before.y) sendPosition();
  }

  function sendPosition() {
    toThief({ type: 'moved', x: thief.x, y: thief.y, atDoor: doorInReach() });
  }

  // Hacker

  function switchOff(cameraId) {
    const deny = (reason) => toHacker({ type: 'camera_off_denied', cameraId, reason });
    if (phase !== 'playing') return deny('not_playing');
    if (!CAMERAS.some((c) => c.id === cameraId)) return deny('unknown_camera');
    if (off) return deny('already_off');
    if (now() < readyAt) return deny('cooldown');
    off = { id: cameraId, until: now() + CAMERA_OFF_MS };
    readyAt = off.until + CAMERA_WAIT_MS;
    toHacker({ type: 'camera_off_ok', cameraId, offUntil: off.until, readyAt });
    toThief({ type: 'camera_off', offUntil: off.until });
  }

  // Time

  function tick() {
    const t = now();
    const seconds = Math.min(0.1, (t - lastTick) / 1000);
    lastTick = t;
    if (phase !== 'playing') return;
    if (t >= endsAt) return finish(false, 'time');

    if (t >= nextCodeChangeAt) {
      codes = newCodes(codes);
      nextCodeChangeAt += CODES_MS;
      toHacker({ type: 'codes_changed', codes, nextCodeChangeAt });
    }
    if (off && t >= off.until) {
      toHacker({ type: 'camera_on', cameraId: off.id });
      toThief({ type: 'camera_on' });
      off = null;
    }

    walk(seconds);

    if (CAMERAS.some((c) => !(off && off.id === c.id) && distance(c, thief) < CAMERA_SEES)) {
      lives -= 1;
      if (lives === 0) return finish(false, 'caught');
      thief = { ...START };
      toThief({ type: 'spotted', lives });
      sendPosition();
    }
    if (!hasLoot && distance(LOOT, thief) < TOUCH) {
      hasLoot = true;
      toThief(thiefState());
    }
    if (hasLoot && distance(EXIT, thief) < TOUCH) finish(true, 'escaped');
  }

  return { start, move, tryCode, switchOff, tick, thiefState, hackerState };
}

module.exports = { createGame };
