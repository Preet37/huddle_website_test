'use strict';
// Serves both pages and runs the one game they share.
// Start it with: node server.js

const dgram = require('dgram');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { createGame } = require('./game');

const PORT = Number(process.env.PORT) || 4000;
const TICK_MS = 33;
const KEEP_ALIVE_MS = 10000;
const MAX_BODY = 10000;

const FILE_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

// Everyone who has a page open. A role can be open in more than one window.
const streams = { thief: new Set(), hacker: new Set() };

function send(role, message) {
  for (const res of streams[role]) res.write(`data: ${JSON.stringify(message)}\n\n`);
}

const game = createGame({
  now: Date.now,
  toThief: (message) => send('thief', message),
  toHacker: (message) => send('hacker', message),
});
setInterval(game.tick, TICK_MS);
setInterval(() => {
  for (const role of Object.values(streams)) for (const res of role) res.write(': still here\n\n');
  findAddress((changed) => { if (changed) send('thief', players()); });
}, KEEP_ALIVE_MS);

// The address the other laptop can reach this one at. A laptop often has several,
// for virtual machines and VPNs, so ask the system which one it uses for the
// network. Connecting a UDP socket only looks that up, it sends nothing.
let address = 'localhost';
function findAddress(done) {
  const socket = dgram.createSocket('udp4');
  socket.connect(53, '192.0.2.1', (error) => {
    const found = error ? 'localhost' : socket.address().address;
    socket.close();
    const changed = found !== address;
    address = found;
    done(changed);
  });
}
const hackerAddress = () => `http://${address}:${PORT}/hacker`;

const players = () => ({ type: 'players', hacker: streams.hacker.size > 0, hackerAddress: hackerAddress() });

function openStream(res, role) {
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
  res.write('retry: 1000\n\n');
  streams[role].add(res);
  res.on('close', () => {
    streams[role].delete(res);
    if (role === 'thief') game.move(0, 0); // nobody is holding the keys any more
    else send('thief', players());
  });
  send('thief', players());
  if (role === 'thief') res.write(`data: ${JSON.stringify(game.thiefState())}\n\n`);
}

const isStep = (n) => n === -1 || n === 0 || n === 1;

// Returns false when the message makes no sense.
function receive(message) {
  if (!message || typeof message !== 'object') return false;
  switch (message.type) {
    case 'start':
      if (streams.hacker.size > 0) game.start();
      return true;
    case 'move':
      if (!isStep(message.dx) || !isStep(message.dy)) return false;
      game.move(message.dx, message.dy);
      return true;
    case 'code':
      game.tryCode(message.doorId, message.code);
      return true;
    case 'hacker_join':
      send('hacker', game.hackerState());
      return true;
    case 'camera_off':
      game.switchOff(message.cameraId);
      return true;
    default:
      return false;
  }
}

function readMessage(req, res) {
  let body = '';
  req.setEncoding('utf8');
  req.on('data', (chunk) => {
    body += chunk;
    if (body.length > MAX_BODY) req.destroy();
  });
  req.on('end', () => {
    let ok = false;
    try { ok = receive(JSON.parse(body)); } catch (error) {
      if (!(error instanceof SyntaxError)) console.error(error);
    }
    res.writeHead(ok ? 204 : 400).end();
  });
}

function serveFile(res, pathname) {
  const page = pathname.match(/^\/(thief|hacker)\/?$/);
  const file = path.join(__dirname, page ? `${page[1]}/index.html` : path.normalize(pathname));
  const allowed = ['thief', 'hacker'].some((dir) => file.startsWith(path.join(__dirname, dir) + path.sep));
  if (!allowed) return res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Open /thief or /hacker.');
  fs.readFile(file, (error, data) => {
    if (error) return res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found.');
    res.writeHead(200, { 'Content-Type': FILE_TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
}

const server = http.createServer((req, res) => {
  let url;
  let pathname;
  try {
    url = new URL(req.url, 'http://localhost');
    pathname = decodeURIComponent(url.pathname);
  } catch { return res.writeHead(400).end(); }

  if (req.method === 'POST' && pathname === '/send') return readMessage(req, res);
  if (req.method !== 'GET') return res.writeHead(405).end();
  if (pathname === '/events') {
    const role = url.searchParams.get('role');
    if (role !== 'thief' && role !== 'hacker') return res.writeHead(400).end();
    return openStream(res, role);
  }
  serveFile(res, pathname);
});

server.on('error', (error) => {
  if (error.code !== 'EADDRINUSE') throw error;
  console.error(`Port ${PORT} is already in use. Is the game already running?`);
  process.exit(1);
});

server.listen(PORT, () => findAddress(() => {
  console.log(`Thief, on this laptop:       http://localhost:${PORT}/thief`);
  console.log(`Hacker, on the other laptop: ${hackerAddress()}`);
}));
