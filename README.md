# Webgewars

Demo link: [https://webgewars.gdainti.com/](https://webgewars.gdainti.com/)

[Hedgewars](https://hedgewars.org) (GPLv2) in the browser, in three parts:

- **Play** (`index.html`): the original 1.0.0 engine compiled to WebAssembly, the same build the
  demo player uses (`demo/engine`). The page writes the setup the game's own frontend would send
  (`demo/mission.js`) and lets the engine take the keyboard and mouse (`demo/play.js`).
  - **Single player**: a game against one to four bot teams, or several players taking turns at
    one keyboard, on a random map of the chosen theme; normal rules or one of a few styles
    (Highlander, The Specialists, …). The bots are the engine's own. The original runs their
    thinking on a thread; this build has none, so they think inside a game step and the picture
    can stand still for a moment (up to a couple of seconds) when a bot's turn starts.
  - **Missions**: the training missions, challenges and scenarios that come with the game
    (`demo/missions.js`). High scores are not kept: a mission asking for a saved value is told
    there is none. The campaigns are not offered.
- **Demo player** (`demo.html`): see below.
- **JavaScript port** (`port.html`, `src/`): the earlier hand-written port of the engine, covering
  Basic Bazooka Training and Basic Grenade Training. Physics, rendering and mission scripts are
  ported from the original source. Kept for reference; the menu links to it.

## Run

```bash
npm start            # node server/index.mjs, http://localhost:5036/
```

The demo player needs this server (it stores the demos). Training and the JavaScript port also work
from any static file server.

The sections up to "Demo player" describe the JavaScript port.

## Controls (Hedgewars defaults)

| Key | Action |
|-----|--------|
| Mouse move | Pan the camera (click the game once to capture the mouse; Esc releases it) |
| Mouse wheel | Zoom in / out (Shift: smaller steps), middle click resets |
| Right click / Tab | Ammo menu: point at a weapon and left click (or ↑ ↓ + Enter / Space) |
| F1, F2 | Select weapon by slot (Bazooka = F1, Grenade = F2) |
| ↑ ↓ | Aim (hold Shift for precise aim) |
| ← → | Walk / turn (turn only in the grenade mission: `gfArtillery`) |
| Space | Hold to charge, release to fire |
| 1–5 | Grenade timer |
| Shift + 1–5 | Grenade bounciness |

## What is ported

- **Fixed-point maths** (`src/fixed.js`): classic 64-bit `hwFloat` with 32 fractional bits, on BigInt.
- **Simulation** (`src/gears.js`, `src/engine.js`): 1 ms ticks (`DoGameTick`), `doStepFallingGear`,
  bazooka (`doStepShell`, wind every tick), grenade (`doStepBomb`, fuse, bounciness),
  targets (`doStepTarget`/`doStepCase`), `doMakeExplosion`, water skipping/drowning,
  gear collision circles in the land mask (`AddCI`), walking (`MakeHedgehogsStep`), the firing formula.
- **Missions** (`src/missions.js`): line-by-line ports of the Lua scripts, with every phase,
  target position, scripted wind value, the limited-ammo retry, girders placed with
  `TryPlaceOnLand`, and the Mushrooms map loaded from `map.png` + `mask.png`.
- **Rendering** (`src/render.js`): the engine's own transform. At the default zoom (2.0) the world
  is drawn 1:1 in screen pixels, with sprites at their logical sizes. Draw order follows
  `DrawWorldStereo`: sky/horizon parallax, clouds and flakes, layered water and waves, land,
  gears, explosion effects, crosshair, `sprPower` attack bar, captions, mission panel, wind bar
  (bottom right), ammo menu. The camera is `MoveCamera` (dead-zone follow, relative-mouse
  panning that releases the follow) plus `CameraBounds`, with zoom 1.0–3.0 eased at 0.002/ms.

All images and the font are the original Hedgewars files (Nature theme).

## Not included

Sound, jumping, the bottom team health bar, other weapons/missions.

## Layout

```
src/fixed.js, sintable.js  hwFloat maths
src/constants.js           engine constants and flags
src/land.js                land mask/pixels, map loading, TryPlaceOnLand, collision
src/gears.js               gear physics
src/vgears.js              visual gears (clouds, flakes, explosions, smoke, splashes)
src/engine.js              world, hog control, weapons, script API
src/missions.js            the two training missions
src/render.js              renderer and HUD
src/input.js, main.js      input, bootstrap
assets/                    original Hedgewars assets
```

Licensed GPLv2, same as Hedgewars.

## Demo player (`demo.html`)

Plays Hedgewars demo files (`.hwd`) in the browser with pause, speed, seeking **in both directions**,
a per-turn list (hog, wind, weapons, who got hurt, Sudden Death / water rise markers) and game statistics.
Added demos are kept in the browser (IndexedDB) and listed with date, game type, theme and map shape.

It does not use the JS engine in `src/`. A demo only stores inputs, so it must be re-simulated bit-exactly;
the player runs the **original engine compiled to WebAssembly** (`demo/engine/`), built from the
Hedgewars 1.0.0 release sources (protocol 59 — demos named `*.59.hwd`).

- `demo/player.js` — page logic. The engine cannot run backwards: seeking back starts a fresh engine
  instance and fast-forwards it without drawing.
- `demo/analyze-worker.js` — runs the whole demo headless in a worker and collects the events that the
  patched engine raises (turn start, weapon used, damage, kill, wind, Sudden Death, water rise).
- `demo/analysis.js` — turns and statistics from those events. `demo/hwd.js` — demo file parser.
- `demo/data/` — the game's `Data` directory packed into three blobs: `hwdata`, `hwsounds`, `hwmusic` (music is only fetched when enabled).

### Rebuilding the engine (`wasm/`)

Needs podman. Everything happens in `wasm/build/` (a private clone of `../hw`; that checkout is not modified).

```sh
cd wasm
podman build -t webgewars-toolchain -f Containerfile .          # Emscripten + GHC (pas2c) + Rust
git clone --local --no-hardlinks ../../hw build/hw && git -C build/hw checkout 6a0827175   # 1.0.0 release
python3 patch-engine.py build/hw                                 # frame-driven loop, analysis events
./run.sh /wasm/build-pas2c.sh                                    # Pascal -> C
./run.sh /wasm/build-wasm.sh                                     # C -> build/out/hwengine.{js,wasm}
cp build/out/hwengine.* ../demo/engine/
python3 pack-data.py ../demo/data <Hedgewars install>/Data build/shaders-overlay
```

`wasm/test/headless.cjs` and `wasm/test/batch.sh` replay demos in Node to check they stay in sync.

Sound: volume slider and a music toggle (sound is held while paused, seeking or above 2× speed).
Camera: drag to pan, wheel to zoom, double-click to reset zoom. H (or the cam button) switches between following
the action, as the engine decides, and a free camera that stays where you put it.
Screenshots and video: C (or 📷) takes a screenshot; R (or ⏺) starts recording the game picture with its sound and
R again stops. Both are stored on the server with the game (`data/shots/<demo id>/`, `data/videos/<demo id>/`) and
shown to everyone under the Media tab, grouped by game (the open game first, then the newest games); one can be
opened, downloaded, or used to jump to its moment, which opens that game if another one is playing.
Limits: 200 screenshots (4 MB each) and 30 videos (200 MB each) per game. A video is recorded in real time from what
is shown, pauses and jumps included; if storing it fails it is downloaded instead.
“⏺ turn” records the whole current turn: it goes to the turn's start, plays at 1× and stops when the next turn begins.
“🎬 highlights” records a reel into one video: the turns that hurt the most and the one that ended the game, each from
shortly before its first hit to shortly after its last.

The games list opens with the newest game on top, The Specialists only, and short games hidden (under 5 minutes of
play: false starts and games that were started again). Each of these can be changed in the filters above the list.
The list can also be ordered by season (latest or first season on top), with a heading and the score for each season.
Not kept at all: a game of under 5 minutes that nobody won (a false start, a game started again, players leaving) and
a small file the engine cannot replay. The server drops such a demo with its media as soon as it is analyzed, and
remembers it in `data/rejected.json` so the same file is not stored again.

Game data in the browser: the data packs (`demo/data/*.bin`, about 74 MB of graphics, 20 MB of sounds, 85 MB of music)
are downloaded once and kept in the browser's Cache Storage under their content hash, which the server sends as the
ETag. A later visit only asks for the hash; a new download happens when a pack's content changes, not on every
deployment.

Links: the address follows the open game (`#g=<first digits of its id>`), and “🔗 link” copies one that also holds the
moment (`&t=<seconds>`); `#seasons` opens the seasons view.

Deleting: with `ADMIN_TOKEN` set on the server, a browser marked `localStorage.admin = 'true'` shows a ✕ on each game.
The first delete asks for the token and keeps it in local storage; the server checks it on every delete. A deleted
game goes with its analysis and media and is not accepted again.
A screenshot or video can be deleted (the Delete button in its viewer) by the browser that made it: each browser
keeps a secret of its own, a hash of which goes into the file name. The owner, with the admin token, can delete any.
Media made before this has no maker and only the owner can delete it.

Games table (optional): `STATS_SPREADSHEET_URL` in `.env` is the link of a Google spreadsheet readable by link, with
the group's seasons and games (`server/sheet.mjs` describes the layout). The server reads it every 10 minutes and
matches each stored demo to its row: The Specialists, the same theme, the same evening (a game that ends after
midnight belongs to the evening before; a table date one day off is accepted), and the same winner once the demo is
analyzed. When a game was restarted, the row goes to the demo that was played out. A matched game shows its season and
number in the list, can be filtered by season, and gets a "From the games table" card: the season's standings after
that game, the winner, survivors, noted length, comments and screenshot links. Without the setting, or when the sheet
cannot be read or looks different, the player works as before.

Seasons: with a games table, the “🏆 Seasons” button opens the table as a whole: all-time standings (wins, share,
seasons won, best run, last ten), a list of facts worth knowing, favourite maps and surviving specialists per player,
wins by year, weekday and map, and every season with its games and the running score. A game whose demo is stored has
a “watch” button. What the players wrote is behind a 💬 button, there and in a game's statistics.
A player's name opens that player's page (`#player=<name>`): seasons, maps, years and weekdays from the table, and
from the demos their numbers against the others, each specialist's damage, kills and survival, head-to-head damage
and kills, weapons, records and a list of games. “Recap →” on a season (`#season=<n>`) tells that season: the final
table, how the lead moved, game by game with each player's damage and kills, and the season's numbers and records.
“How they play” adds up the table's games whose demo is stored and analyzed (`server/digest.mjs`, the same code as the
page's statistics): per player damage, kills and losses per game, hit rate, share of the game spent in front, first
bloods, own-team damage, time per turn and favourite weapons, for all demos and for the current season, plus records
(biggest turn, bloodiest game, least likely win…) that open the game at that moment.
A game's own statistics start with a Highlights card: first blood, biggest turn, lead changes, hit rates and more.

Hand-drawn maps: the engine's clearing of the land around the drawing wrote past the half-size land
picture that analysis runs with; `wasm/patch-engine.py` fixes the index. Such games replay, slowly
when the map is large (an 8192×4096 map analyses at about five times real time).
The engine and game data are GPLv2 (Hedgewars).

### Seeking and keyframes

A demo stores only inputs, so reaching a point means simulating up to it. To avoid doing that from
the first tick on every jump, the page takes a keyframe every 90 s of game time while the game plays
or seeks (`demo/keyframes.js`): a copy of the engine's memory in 64 KiB pages, sharing unchanged
pages with the previous keyframe (about 7 MB each, 768 MB at most, then they are thinned out), plus
the open files' positions and the textures the engine deleted since. A jump restores the nearest
earlier keyframe, calls the engine's `HW_Restored` (uploads the land again) and simulates the rest:
about half a second. Only the first pass through a part of the game is simulated at full cost.
Keyframes live in the tab's memory and belong to one engine instance; toggling music starts a new one.

`node wasm/test/snapshot.mjs <demo.hwd>` checks that a game resumed from keyframes ends exactly
like the same game run straight through.

All drawing happens in `frame()` in `demo/player.js` through `HW_Frame`, which is the place to hook
screenshots and video capture later (the canvas is only valid for reading right after that call).

## Server, shared library and deployment

`npm start` (`node server/index.mjs`, no npm dependencies) serves the site on port 5036 and keeps the
shared library of demos in `data/demos` (`DATA_DIR`): `<sha256>.hwd`, `.meta.json`, `.analysis.json`.

- A demo's id is the sha256 of its file. Uploading one that is already stored returns the stored
  record: it is not stored or analyzed again, whatever its file name.
- The analysis is still computed in a visitor's browser (the engine in a worker). The first result
  is sent to the server and kept; everyone else downloads it. The server checks its shape, not its
  truth, so anyone who can reach the site could submit a wrong analysis for a demo not yet analyzed.
- Everyone sees every uploaded demo. There is no delete in the page: remove the three files of a
  demo from `data/demos` and restart the container.
- Limits: 4 MB per demo, 5000 demos, 400 uploads per IP per 10 minutes.

`npm test` runs the server tests.

### Deployment

Same way as slicefall and queesti. Pushing to `master` runs `.github/workflows/deploy.yml`: tests,
then the image `ghcr.io/gdainti/webgewars:latest` and `:sha-<commit>`, then the deployment webhook,
which runs `/opt/docker/webgewars/deploy.sh` on the server (pull, restart, wait until healthy).

The image has no build step: `demo/engine/` and `demo/data/` (about 180 MB, the largest file 85 MB)
are committed build products. Rebuild them as described under "Demo player" and commit the result.

**GitHub** (repo → Settings → Environments → `production`, deployment branches: only `master`):

| Name             | Type     | Value                                         |
| ---------------- | -------- | --------------------------------------------- |
| `WEBHOOK_URL`    | secret   | URL of the `webgewars` hook on the server     |
| `WEBHOOK_SECRET` | secret   | the token of that hook in `/opt/webhooks/hooks.json` |
| `APP_URL`        | variable | optional, the public URL                      |

**Server:** `/opt/docker/webgewars` holds `compose.yaml`, `deploy.sh`, `.env` and `data/`. CI does not
sync `compose.yaml` or `deploy.sh`; copy them again when they change.

**Nginx Proxy Manager:** proxy host → scheme `http`, host `webgewars`, port `5036`, with a client
body size of at least 4 MB (the default 1 MB is enough for ordinary demos, which are about 100 KB).

### Events chat (tg-pigeon)

With `TG_PIGEON_URL` and `TG_PIGEON_TOKEN` in the server's `.env` (same values as slicefall), and only
in production, the server posts: the container starting, a demo added (several at once become one
message), a demo playing (once per demo per page visit), and the page closed with how long it was
open. The browser sends facts to `POST /api/events`; `server/events.mjs` writes every message.
Visitors show as a random 6-character id kept in their browser.
A browser with `admin` set to `true` in its local storage (in the console: `localStorage.admin = 'true'`) sends no
events and its uploads produce no message; meant for the owner's own browsers.
