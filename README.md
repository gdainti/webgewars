# Webgewars

Demo link: [https://webgewars.gdainti.com/](https://webgewars.gdainti.com/)

[Hedgewars](https://hedgewars.org) (GPLv2) in the browser: the original 1.0.0 engine compiled to
WebAssembly, used to play the game and to replay, analyse and share recorded games.
Engine source: [github.com/hedgewars/hw](https://github.com/hedgewars/hw).

- **Play** (`index.html`): the missions that come with the game.
- **Demo player** (`demo.html`): a shared library of recorded games (`.hwd`) with replay, seeking,
  per-turn lists, statistics, screenshots and video, and seasons and player pages built from the
  group's games table.
- **JavaScript port** (`port.html`, `src/`): an earlier hand-written port of two training missions.
  Kept for reference; see the end of this file.

## Run

```bash
npm start            # node --env-file-if-exists=.env server/index.mjs, http://localhost:5036/
npm test             # server and games-table tests
```

The server has no npm dependencies. Settings are optional and described in `.env.example`
(`DATA_DIR`, `PORT`, `ADDRESS_HEADER`, `STATS_SPREADSHEET_URL`, `ADMIN_TOKEN`, `SERVER_ANALYSIS`, `TG_PIGEON_URL`,
`TG_PIGEON_TOKEN`). The demo player needs the server; the play page and the JavaScript port also
work from any static file server.

## Play (`index.html`)

The page writes the setup the game's own frontend would send (`demo/mission.js`), starts the engine
on it and lets the engine take the keyboard and mouse (`demo/play.js`). The game holds the mouse
while it is played; Esc pauses and frees it, Esc again goes on; quitting is a button on the pause screen.

- A regular game against bots or at one keyboard is not offered for now: it did not play right
  (in The Specialists the next hedgehog could not be chosen). What it needs is kept:
  `gameSetup` in `demo/mission.js` writes such a game's setup, the engine's bots think inside a
  game step in this build (it has no threads), and `wasm/test/bots.mjs` runs bots against bots.
- **Missions** (`demo/missions.js`): the 5 training missions, 15 challenges and 13 scenarios.
- **Campaigns**: A Classic Fairytale and A Space Adventure. The menu lists the missions unlocked so
  far, worked out as the game's frontend does from the values the scripts save, and marks the ones
  done; “start this campaign over” forgets the progress.
- What a mission or campaign keeps between games (high scores, campaign progress, choices made in
  the story) is kept in the browser's local storage (`hw-var:…`), so it stays on that browser.

## Demo player (`demo.html`)

A demo stores the game's setup and every player's inputs, not a picture. Replaying it means
simulating the game again bit-exactly, so the player runs the original engine of the release that
recorded it. The number before `.hwd` in a demo's name says which (the protocol):

| Protocol | Release | Engine | Data |
|---|---|---|---|
| 59 | 1.0.0 | `demo/engine/` | `demo/data/` |
| 55 | 0.9.24 | `demo/engine/v55/` | `demo/data/` + `demo/data/v55/` |
| 53 | 0.9.23 | `demo/engine/v53/` | `demo/data/` + `demo/data/v53/` |
| 51 | 0.9.22 | `demo/engine/v51/` | `demo/data/` + `demo/data/v51/` |

The game's header and the list show the release (`Hedgewars 0.9.24`). A game from an older release
(0.9.21 and before) is stored and listed as “not playable yet”; a demo whose name carries no
protocol is tried on each engine (1.0.0 first) until one plays it without a desync. Each older
release only adds the data files that differ from 1.0.0's (and takes away the ones it did not have:
a theme object that came later moves where the others are placed). `demo/versions.js` holds the table.

### Library

- Demos are uploaded to the server and seen by everyone. A demo's id is the sha256 of its file;
  uploading one that is already stored returns the stored record, whatever its file name.
- The list opens with the newest game on top, The Specialists only and short games hidden; it can be
  ordered by date or by season (with a heading and score per season) and filtered by game type,
  theme, winner and season.
- The search box above the filters takes any text: the games whose date (as shown, or as in the file
  name: `2018-07`), game type, map, theme, release, season (`season 12`) or players (as shown,
  merged, or by team name) have it. Text that some game has as typed is looked for as a whole
  (`O O O O O`, `season 12`); otherwise every word has to be there somewhere (`elder snow`). Esc in
  the box clears it. The search is not kept over a reload; the filters are.
- Not kept at all: a game of under 5 minutes that nobody won (a false start, a restart, players
  leaving) and a small file the engine cannot replay. The server drops such a demo with its media
  once it is analysed and remembers it in `data/rejected.json`, so the same file is refused later.
  A longer game without a winner is kept.
- Another player's recording of the same game (the same seed) is not stored again: the upload
  answers with the stored game.
- Limits: 4 MB per demo, 5000 demos, 400 uploads per IP per 10 minutes.
- A whole folder can be uploaded from a shell, with no message to the events chat:
  `node tools/upload-demos.mjs <server url> <folder>...` (it dates each game from its file name and
  waits when the server asks it to slow down).

### Playing

- The timeline has a line of its own under the picture, with each team's health through the game
  drawn over the seek bar: click it to go there. Two
  fingers zoom, and the panel of games, turns and media folds away.
- Quality: `auto`, `high` or `low`. Left alone the engine draws at the size its picture is shown
  at, which on a large monitor is several times the pixels of 1280×720. Auto keeps the picture
  1280 wide, in the shape of the place it is shown in, and the page scales it; high draws every
  pixel; low is 960 wide without the background, weather and effects. Auto goes to low where the
  browser draws without a graphics card, or early in a game that stays under 28 frames a second.
  F shows the frame rate and what draws the picture; a browser where the game runs slowly says
  so once to the events chat, with its renderer, cores, screen and picture size.
- Pause, speed, and seeking in both directions; the timeline carries marks from the analysis: grey
  for each turn, orange for a turn with a death, a red line where Sudden Death begins and a blue one
  where the water starts rising.
- A click on a turn, a mark or a link while the game data is still downloading is remembered: the
  game opens at that moment once the data has arrived.
- Sound: volume slider and a music toggle (sound is held while paused, seeking or above 2× speed).
- Camera: drag to pan, wheel to zoom, double-click to reset zoom. H (or the cam button) switches
  between following the action and a free camera.
- Game data (`demo/data/*.bin`: about 74 MB of graphics, 20 MB of sounds, 85 MB of music, the music
  only when enabled) is downloaded once and kept in the browser's Cache Storage under its content
  hash, which the server sends as the ETag. A later visit only asks for the hash.

### Playing a turn yourself (1.0.0 games)

**🎮 play turn** (or P) hands the current turn to you: the rest of it is yours to play, to see whether
that jump could be made, or another shot would have done better. The game is saved first, as a
keyframe. The engine then treats the turn's team as local, the way it treats one's own team in a
network game (`HW_TakeOver`), stops reading the demo, and takes the keys as the game's own commands
(`HW_Command`): ←→ walk, ↑↓ aim, Space fires (hold to charge), Enter / Backspace jump, Shift precise aim,
Tab next hog, 1–5 timer, F1–F10 weapon slots. The mouse is the game's, as in the game: the right
button opens the game's weapon menu, a click picks from it, and a click on the map sets the target
of a weapon that needs one (air strike, girder, teleport, ...). The page hands the mouse to the
engine (`HW_Mouse`), which makes it its cursor only while the menu is open or a weapon wants a
target, so the camera stays the viewer's otherwise; dragging still moves it. The bar under the
game also lists the hog's weapons (`HW_AmmoCount`); a click there puts one in hand. Mouse only: a
touch screen has the bar and no targets.

When the turn ends the game stops: **↺ Try again** (Enter) goes back to where you took over and
hands it to you once more, **▶ Return to demo** (Esc) goes back there and the game plays on as it was
played. Nothing of the try stays in the game, nor in the seek keyframes. A recording or screenshot
made during a try is marked 🎮 try, in the Media tab and on its share page, and a recording of a try
stops with the turn. Older releases do not have it.

### Seeking and keyframes

To avoid simulating from the first tick on every jump, the page takes a keyframe every 90 s of game
time while the game plays or seeks (`demo/keyframes.js`): a copy of the engine's memory in 64 KiB
pages, sharing unchanged pages with the previous keyframe (about 7 MB each, 768 MB at most, then
they are thinned out), plus the open files' positions and the textures the engine deleted since. A
jump restores the nearest earlier keyframe, calls the engine's `HW_Restored` (uploads the land
again) and simulates the rest: about half a second. Only the first pass through a part of the game
is simulated at full cost. Keyframes live in the tab's memory and belong to one engine instance;
toggling music starts a new one.

### Analysis and statistics

- The engine runs the whole demo without a picture and raises events (turn start, weapon used,
  damage, death, poison, skip, wind, Sudden Death, water rise).
- This is done on the server (`server/analyzer.mjs`): a process of its own per game
  (`server/analyze-child.mjs`, some 370 MB and about 15 s for an hour-long game), one at a time,
  newest first — after an upload, and for every stored game when the analysis changes. A game the
  server will do is listed as `pending`; the page asks again until it is done.
- If the engine cannot run there (the process is killed, as with too little memory: the container
  needs more than 512 MB), the server gives it up and visitors' browsers do it instead in a worker
  (`demo/analyze-worker.js`) and send the result in. `SERVER_ANALYSIS=off` does the same by choice.
- `demo/analysis.js` builds turns and statistics from those events; `demo/hwd.js` parses the file.
- The analysis is kept on the server and everyone downloads it. Of an analysis sent in by a
  browser the server checks the shape, not the truth.
- Per game: the turn list (hedgehog, wind, weapons, who got hurt), a Highlights card (first blood,
  biggest turn, lead changes, hit rates…), damage and kill tables per team and per hedgehog.
- Kills: a death is credited to whoever last damaged the victim, or else to the hedgehog whose
  turn it is. A drowning is always the kill of the hedgehog on turn (a team's own hog drowning on
  its own turn is an own kill). A hedgehog the rising water of Sudden Death takes is nobody's
  kill. Drownings are
  shown as such: “drowned (70 hp)” in the turn list, a Drowned column, and “Health destroyed” —
  damage dealt plus the health of the enemies drowned, which no damage figure holds.
- Analyses carry a version (`ANALYSIS_VERSION` in `demo/analysis.js`). When the engine starts
  reporting more, older analyses are made again and replaced; until then the older one is shown.

- Weapons: the enemy damage and kills of a turn are put down to the last weapon used in it (a rope
  or other utility only when nothing else was used), so a mine laid earlier or a fall counts for
  the weapon of the turn it happened in.
- A game's statistics also draw each team's health through the game (starting health less damage
  taken; healing is not reported), with deaths, Sudden Death and the rising water marked: hover to
  read it, click to go there. A Kills table lists every death and opens the game shortly before it.

- The game's chat shows as it happened, at the top left; T, as in the game, shows every line so far
  (and T again only the recent ones).

### Screenshots, video and links

- C (or 📷) takes a screenshot; R (or ⏺) records the picture with its sound until R again.
  “⏺ turn” records the whole current turn; “🎬 highlights” records a reel of the turns that hurt
  the most and the one that ended the game. A video is recorded in real time from what is shown.
- Both are stored on the server with the game (`data/shots/<id>/`, `data/videos/<id>/`) and shown
  to everyone under the Media tab, grouped by game; one can be opened, downloaded, or used to jump
  to its moment. Limits: 200 screenshots (4 MB each) and 30 videos (200 MB each) per game.
- An open video or screenshot has a link of its own, `/v-<game>-<stamp>` or `/p-<game>-<stamp>`:
  **Copy link** gives it, and the address bar shows it while it is open. Pasted into a chat, its
  page's preview tags (a picture, the title, the video) give Telegram and the like a preview;
  opened, it shows the video or screenshot and links to the game at that moment. A video's picture
  is the game's screenshot nearest it, else the map's thumbnail.
- The browser that made a screenshot or video can delete it: each browser keeps a secret of its
  own, a hash of which goes into the file name.
- The address follows the open game (`#g=<first digits of its id>`); “🔗 link” copies one that also
  holds the moment (`&t=<seconds>`). `#seasons`, `#season=<n>`, `#player=<name>` and `#rivalry=<a>,<b>` open those views.

### Games table, seasons and players (optional)

`STATS_SPREADSHEET_URL` is the link of a Google spreadsheet readable by link with the group's
seasons and games (`server/sheet.mjs` describes the layout). The server reads it every 10 minutes;
when it is missing, unreadable or looks different, the player works without it.

- **A game's link**: after uploading one demo, and in the open game's line, **🔗 copy link** gives
  `<site>/g-<first 16 digits of its id>`. Its page previews the game in a chat and opens it in the
  player. Put into the table's `demo` column (formerly `screens`), it ties that row to the game,
  whatever the date and map say; sfbot shows the column in its stats.
- **Seasons kept only as totals**: season 1 has no game rows in the table, only its score. Its 16
  games are known from their demos (`KNOWN_GAMES` in `server/sheet.mjs`): the last 16 games of The
  Specialists that gdainti, NotToday and Arond played together before season 2. Their winners add
  up to the table's totals (5, 4, 4) and the other three had none (a draw, a game not finished, a
  demo that does not play). The server adds them to the season as if the table had their rows; the
  sheet itself is not changed. A season with rows of its own is left as the table has it.
- **Matching**: each stored demo is matched to its row by game type (The Specialists), theme,
  evening (a game ending after midnight belongs to the evening before; a date one day off is
  accepted) and winner. When a game was restarted, the row goes to the demo that was played out.
- **A matched game** shows its season and number (“game 10 of 16”) and a card with the standings
  after that game, winner, survivors, noted length and screenshot links. What the players wrote is
  behind a 💬 button.
- **Season length**: the table keeps a row for every game of a season, empty until it is played, so
  an unfinished season shows how many games are left and what the leaders need.
- **📊 Stats** (`#stats&mode=…&seasons=…&years=…&maps=…`, `GET /api/stats`, `server/stats.mjs`): a
  filter on top, and everything below it worked out from the games it picks.
  - **Mode**: one game mode, or all of them. Modes play too differently to add up, so one is the usual
    choice; The Specialists is the default.
  - **Year** and **Map**: any number of them, in every mode. **Season**: any number of them, for The
    Specialists only, since the seasons are the games table's.
  - For The Specialists the table's rows that pass show as standings, facts worth knowing, favourite
    maps, wins by year, weekday and map, and the seasons with their games and running score. A game's
    survivors (the winner's hogs alive at the end) and length come from its demo; the table's notes
    stand in for games without one, and show on hover where they differ.
  - Every mode: awards (hover one for what it means and everyone's number), how they play, records,
    weapons and, for The Specialists, the specialists compared. These use the analyzed demos that
    pass, in the table or not. Players with a tenth of those games (at least 3) are listed.
  - The filter is kept for the next visit. `#seasons` and `#mode=<name>`, the old addresses, still open it.
- **All games added up**: totals of damage, kills, drowned, damage taken, hogs lost, turns and time
  played; shares of a game's damage and kills, hogs left per win, wins with one hog left, average
  place.
- **Season recap** (`#season=<n>`): the final table, how the lead moved, game by game with each
  player's damage and kills, records.
- **Player page** (`#player=<name>`): seasons, maps, years and weekdays from the table; from the
  demos, numbers against the others, each specialist's damage, kills and survival, head-to-head,
  weapons, records and a list of games.
- **Rivalries** (`#rivalry=<a>,<b>`): two players against each other — wins, seasons, maps, and
  from the demos the damage and kills between their hogs, game by game.
- **Specialists compared** and **Weapons — what works**: every specialist and every weapon over
  all players. A season's recap hands out **awards**.
- **How they play** (`server/digest.mjs`, the same code as the page's statistics): per player
  damage, kills and losses per game, hit rate, share of the game spent in front, first bloods,
  time per turn and favourite weapons, plus records that open the game at that moment.

### Owner

- With `ADMIN_TOKEN` set on the server, a browser that has that token in its local storage as
  `admin` (in the console: `localStorage.admin = '<the token>'`) shows a ✕ on each game and can
  delete any media. Each delete asks to confirm; the token is never asked for. `admin = 'true'`
  is no token and counts for nothing. A deleted game goes with its analysis and media and is not
  accepted again.
- Such a browser sends no events to the events chat and its uploads produce no message.

## The engine build (`wasm/`)

Needs podman. Everything happens in `wasm/build/` (a private clone of `../hw`; that checkout is not
modified).

```sh
cd wasm
podman build -t webgewars-toolchain -f Containerfile .          # Emscripten + GHC (pas2c) + Rust
git clone --local --no-hardlinks ../../hw build/hw && git -C build/hw checkout 6a0827175   # 1.0.0 release
python3 patch-engine.py build/hw                                 # the patches below
./run.sh /wasm/build-pas2c.sh                                    # Pascal -> C
./run.sh /wasm/build-wasm.sh                                     # C -> build/out/hwengine.{js,wasm}
cp build/out/hwengine.* ../demo/engine/
python3 pack-data.py ../demo/data <Hedgewars install>/Data build/shaders-overlay
```

What `patch-engine.py` changes in the engine:

- the main loop is driven from outside (`HW_Frame`, `HW_Advance`) instead of looping forever;
- analysis events, and small exports for the page (game time and state, health, camera, pan and
  zoom, volume, team tags, the chat history that T shows, a preview of the land, `HW_Restored` for
  keyframes);
- SDL declarations that disagree with the real signatures, and WebGL differences;
- bots think inline instead of on a thread;
- missions and campaigns save and read their values through the page (`hw_var_set`, `hw_var_get`
  in `wasm/shim/shim.c`, `Module.hwSetVar` / `Module.hwGetVar`) instead of asking the frontend;
- analysis keeps the full-size picture of the land: what the Freezer turns to ice is decided from
  its pixels, and with the half-size picture a game with ice in it stopped with “Desync detected”;
- hand-drawn maps: clearing the land around the drawing wrote past the half-size land picture that
  analysis runs with. Such games replay now, slowly when the map is large (an 8192×4096 map
  analyses at about five times real time).

Checks in `wasm/test/` (Node, no browser): `headless.cjs`, `batch.sh` and `turns.mjs` replay demos;
`snapshot.mjs` checks that a game resumed from keyframes ends exactly like one run straight through;
`missions.mjs` starts every challenge, scenario and campaign mission; `bots.mjs` plays bots against bots.

The engines of older releases (0.9.24, 0.9.23, 0.9.22) are built by `wasm/legacy/build.sh <protocol>`,
which applies the same player patches plus what each release needs to convert and to run in WebGL;
`wasm/legacy/README.md` has the details.

Known limits: a demo replays only on the engine version that recorded it; 0.9.21 and older have no
engine here yet.

## Server and deployment

`server/index.mjs` serves the site on port 5036 and keeps everything under `data/` (`DATA_DIR`):
`demos/<sha256>.hwd`, `.meta.json` and `.analysis.json`, `shots/`, `videos/`, `rejected.json`.
`server/sheet.mjs` reads the games table, `server/digest.mjs` computes the per-player numbers,
`server/events.mjs` and `server/notifier.mjs` write the events chat messages.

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
A browser with the admin token in its local storage (see Owner) sends no
events and its uploads produce no message; meant for the owner's own browsers.

## JavaScript port (`port.html`, `src/`)

The earlier hand-written port of the engine, covering Basic Bazooka Training and Basic Grenade
Training. Physics, rendering and mission scripts are ported from the original source. It does not
use the WebAssembly engine.

### Controls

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

### What is ported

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

### Not included

Sound, jumping, the bottom team health bar, other weapons/missions.

### Layout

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


## Licence

GPLv2, same as Hedgewars. The engine and the game data are Hedgewars' own.
