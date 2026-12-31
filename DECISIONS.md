# Heist game: decisions

A two-player browser game, played live on two laptops. The Thief moves through the building. The Hacker sees the cameras and door codes and guides the Thief out loud.

## Who owns what

- preet37: the server (`server.js`, `game.js`) and the Thief page (`thief/`)
- harsh: the Hacker page (`hacker/`)

## Setup

- Plain Node, no frameworks, no npm packages.
- One server on port 4000 runs the whole game. The Thief page is at `/thief`, the Hacker page at `/hacker`.
- `game.js` holds all the rules, the map, the doors and the cameras. `server.js` only serves the pages and passes messages on.
- Main color is dark blue (harsh). Both pages use the Hacker page's colors: background `#070d1f`, panels `#0e1833`.

## Rules

- The Thief has 3 lives and 4 minutes.
- The Thief can't see cameras or door codes. The server never sends them to the Thief page, so they can't be found in the browser's dev tools either.
- The Hacker sees the whole map, all cameras and all door codes (harsh).
- The Hacker is not shown where the Thief is, and the server does not send it to the Hacker, unless the team decides otherwise (harsh).
- A door opens with a code of 3 symbols, each one of ★ ▲ ● ■ (harsh), entered while standing at it. Every code changes every 45 seconds (harsh), and the old one stops working. A wrong code costs nothing but time.
- The Hacker can switch off one camera at a time. It stays off for 5 seconds. Once it is back on, the Hacker waits 10 seconds before switching off another (harsh).
- A camera sees everything within 60 of it: exactly the circle the Hacker page draws.
- Win: pick up the loot, then reach the exit. Lose: no lives left, or no time left.
- Seen by a camera: lose one life and go back to the start. Opened doors stay open and the loot is kept.
- The game starts from the Thief page, once both players are in.
- If someone drops out mid-game, the clock keeps running. They are back in the same game as soon as their page reconnects.

## Messages

Both pages work the way harsh's Hacker page does:

- Server to page: the page opens `GET /events?role=hacker` or `GET /events?role=thief` and keeps it open. Every message is one `data:` line holding a JSON object with a `type`. Opening it is how a player joins.
- Page to server: `POST /send` with one JSON object. The answer is 204, or 400 when the server can't make sense of it.

Positions are in map units, on a map 800 wide and 500 high, counted from the top left. They are the center of a door, camera or player. Times are in milliseconds. Moments (`now`, and everything ending in `At` or `Until`) are on the server's clock, so a page counts down against `now` and not its own clock.

A door code is one string of 3 symbols with nothing between them, like `"★▲●"` (harsh). The symbols are ★ U+2605, ▲ U+25B2, ● U+25CF and ■ U+25A0.

### Hacker page to server

After every connect, to get a fresh `state`:

```json
{"type":"hacker_join"}
```

Switch off a camera:

```json
{"type":"camera_off","cameraId":"1"}
```

### Server to Hacker page

`state`: everything. Sent after `hacker_join` and when a game starts. `offUntil` is `null` while a camera is on.

```json
{"type":"state","now":1798687000000,"map":{"width":800,"height":500,"walls":[{"x":0,"y":0,"w":800,"h":20}]},"cameras":[{"id":"1","label":"Camera 1","x":400,"y":250,"offUntil":null}],"doors":[{"id":"a","label":"Door A","x":140,"y":300}],"codes":{"a":"★▲●"},"nextCodeChangeAt":1798687045000,"readyAt":0}
```

While no game is running there is no map, and the page shows that it is waiting:

```json
{"type":"state","now":1798687000000,"map":null}
```

The camera is off. `readyAt` is when the next one can be switched off:

```json
{"type":"camera_off_ok","cameraId":"1","offUntil":1798687005000,"readyAt":1798687015000}
```

The camera is back on:

```json
{"type":"camera_on","cameraId":"1"}
```

The switch-off was refused. `reason` is `already_off`, `cooldown`, `unknown_camera` or `not_playing`:

```json
{"type":"camera_off_denied","cameraId":"2","reason":"cooldown"}
```

New door codes:

```json
{"type":"codes_changed","codes":{"a":"■★★"},"nextCodeChangeAt":1798687090000}
```

### Thief page to server

Start a game, or play again. Does nothing while the Hacker is missing or a game is running:

```json
{"type":"start"}
```

Which way the Thief walks, sent only when it changes. `dx` and `dy` are -1, 0 or 1. The Thief keeps walking until the next one:

```json
{"type":"move","dx":1,"dy":0}
```

Try a code on the door the Thief is standing at:

```json
{"type":"code","doorId":"a","code":"★▲●"}
```

### Server to Thief page

Whether the Hacker is connected, and the address to open on the other laptop:

```json
{"type":"players","hacker":false,"hackerAddress":"http://192.168.1.20:4000/hacker"}
```

`state`: everything. Sent on connecting, when a game starts or ends, when a door opens and when the loot is taken. `phase` is `lobby`, `playing` or `over`. `atDoor` is the closed door within reach, or `null`. `result` is `null` until a game ends.

```json
{"type":"state","phase":"playing","now":1798687000000,"endsAt":1798687240000,"lives":3,"hasLoot":false,"result":null,"map":{"width":800,"height":500,"walls":[{"x":0,"y":0,"w":800,"h":20}]},"loot":{"x":740,"y":50},"exit":{"x":740,"y":440},"doors":[{"id":"a","label":"Door A","x":140,"y":300,"open":false}],"thief":{"x":60,"y":440},"atDoor":null,"cameraOffUntil":null}
```

When a game has ended, `result` says how. `reason` is `escaped`, `caught` or `time`:

```json
{"won":true,"reason":"escaped","timeLeft":41200}
```

The Thief moved. Sent about 30 times a second while walking:

```json
{"type":"moved","x":140,"y":318,"atDoor":"a"}
```

A camera saw the Thief:

```json
{"type":"spotted","lives":2}
```

Wrong code:

```json
{"type":"code_wrong","doorId":"a"}
```

A camera went off, or came back on. It does not say which one, because the Thief can't see cameras:

```json
{"type":"camera_off","offUntil":1798687005000}
```

```json
{"type":"camera_on"}
```
