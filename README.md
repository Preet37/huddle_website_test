# huddle_website_test

A two-player heist game in the browser, played live on two laptops and built with Huddle. The Thief sneaks through the building. The Hacker sees the cameras and door codes and talks them through it.

## Play

You need [Node](https://nodejs.org) and nothing else.

```sh
git clone https://github.com/Preet37/huddle_website_test.git
cd huddle_website_test
node server.js
```

1. The Thief opens http://localhost:4000/thief on the laptop running the server.
2. The Hacker opens the address shown on the Thief's screen on the other laptop. Both laptops have to be on the same network.
3. The Thief starts the game. Move with the arrow keys or W A S D, and enter door codes by clicking the symbols or pressing 1 to 4.

The rules and the messages between the pages and the server are in [DECISIONS.md](DECISIONS.md).
