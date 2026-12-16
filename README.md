# Moth Hour

It is midnight in an old library. Enchanted stationery defends the books from
paper-eating pests that crawl down the aisles toward the reading desk. Moth
Hour is a lane-defense strategy game for the browser, served entirely by
Docker: eight nights, an endless mode with a leaderboard, lamplight that
changes how fights go, and art and sound that are all generated in code.

- [Quick start](#quick-start)
- [Raspberry Pi 4](#raspberry-pi-4)
- [How to play](#how-to-play)
- [Controls](#controls)
- [Development](#development)
- [Tests](#tests)
- [Settings](#settings)
- [Architecture](#architecture)
- [Adding a defender](#adding-a-defender)
- [Adding a pest](#adding-a-pest)
- [Performance and the benchmark](#performance-and-the-benchmark)
- [Troubleshooting](#troubleshooting)
- [Project layout](#project-layout)

## Quick start

You need Docker Engine with the Compose plugin (`docker compose`). Node.js is
not needed on the host: everything builds inside containers.

```bash
git clone https://github.com/pietjuu/Moth-Hour.git moth-hour
```

```bash
cd moth-hour
```

```bash
docker compose up --build
```

Open <http://localhost:8080>, or `http://<machine-ip>:8080` from another
device on the same network. The client container waits until the API reports
healthy before it starts, so the page is ready as soon as both containers are
up.

- Add `-d` to run in the background, and stop it later with `docker compose down`.
- The containers restart on their own (also after a reboot) until you stop them.
- Leaderboard scores live in a Docker volume (`scores` in `compose.yaml`) and survive rebuilds.
  `docker compose down -v` deletes them.
- Saved night progress lives in the browser (local storage), per device.

## Raspberry Pi 4

The stack is made for a Raspberry Pi 4 with 4 GB of RAM and a 10 GB card. CI
builds, tests and smoke-tests it on 64-bit ARM as well as x86-64 on every push.

1. Install the **64-bit** Raspberry Pi OS (the default for a Pi 4 in Raspberry
   Pi Imager; Lite is enough to host the game). Check with `uname -m`, which
   must print `aarch64`. The Node.js 26 images the API is built on have no
   32-bit ARM version, so a 32-bit OS cannot build it.
2. Install Docker with its official script:

   ```bash
   curl -fsSL https://get.docker.com | sh
   ```

3. Let your user run Docker, then log out and back in:

   ```bash
   sudo usermod -aG docker "$USER"
   ```

4. Clone and start the game as in [Quick start](#quick-start), then browse to
   `http://<pi-address>:8080` (for example `http://raspberrypi.local:8080`).

What it costs:

| | |
|---|---|
| Disk while building | about 0.8 GB (base images, npm packages and the build cache) |
| Disk after `docker builder prune` | about 0.3 GB (the two finished images) |
| Memory while running | about 7 MiB for nginx and 40 MiB for the API |
| First build | several minutes on a Pi: base images and npm packages are downloaded; rebuilds reuse the cache |

Free the build cache after the first build if the card is tight:

```bash
docker builder prune -f
```

The game itself runs in the player's browser, so a phone, tablet or laptop
does the drawing. To play on the Pi's own desktop, use Chromium with hardware
acceleration on, and open `http://localhost:8080/?bench` once to see how it
copes with 60 pests (see [Performance](#performance-and-the-benchmark)).

## How to play

Pests come out of the shelves at the top of a 6 × 8 floor and crawl down their
aisle toward the reading desk. The desk holds **5 Pages**. A pest that reaches
the desk eats one Page and is gone. Lose every Page and the night is lost;
clear every wave and dawn breaks.

- **Ink** pays for defenders. A night starts with 150 Ink. Inkwells brew more.
- Placing a defender costs Ink and starts a cooldown for that card. Each cell
  holds one defender. Removing a defender refunds half its cost.
- **Lamplight.** The floor is dark. Pests standing in a dark cell take **half
  damage**. A Desk Lamp lights every cell within 2 cells of it. Lamp Moths are
  drawn to the brightest aisle, and the Great Weevil snuffs lamps out.
- The shelf above each aisle warns you when something is about to come out.
- Waves start on their own: a few seconds after the floor is clear, or 30 s
  after the last pest of a wave appeared, whichever comes first.

### Defenders

| Card | Ink | HP | Cooldown | What it does |
|---|---:|---:|---:|---|
| Inkwell | 50 | 100 | 5 s | Brews 25 Ink every 10 s. |
| Band Slinger | 100 | 100 | 5 s | Shoots up its own aisle: 20 damage every 1.5 s. |
| Bookend | 50 | 800 | 20 s | Blocks pests. Never attacks. |
| Desk Lamp | 75 | 100 | 10 s | Lights every cell within 2. |
| Stapler | 125 | 200 | 15 s | 60 damage per second to the cell directly above it. |
| Paper Fan | 75 | 100 | 15 s | Every 8 s pushes pests within 3 cells back one cell. No damage. |

### Pests

| Pest | HP | Seconds per cell | Chews for | Special |
|---|---:|---:|---:|---|
| Bookmite | 100 | 5 | 20/s | Chews through whatever blocks it. |
| Silverfish | 60 | 2.5 | 15/s | Twice as fast as a Bookmite. |
| Dust Golem | 500 | 8 | 30/s | Splits into two Bookmites when beaten. |
| Lamp Moth | 80 | 4 | – | Flies over blockers. Every 4 s drifts one aisle toward the brightest aisle. |
| Ink Leech | 120 | 5 | 20/s | Drinks 10 Ink per second while it chews. |
| The Great Weevil | 3000 | 12 | 60/s | Boss. Every 20 s knocks out the nearest lamp for 10 s. Fans can't push it. |

### Nights

Each night brings one new defender or pest, and the next night opens when you
win the one before. Night 1 shows short hints, one at a time, pointing at the
card or aisle they mean; a hint goes away once you have done what it suggests.

| Night | Title | New |
|---:|---|---|
| 1 | First Shift | Inkwell, Band Slinger, Desk Lamp, Bookend; Bookmites |
| 2 | Quicksilver | Silverfish |
| 3 | Staple Diet | Stapler |
| 4 | Moth Hour | Lamp Moth |
| 5 | Second Wind | Paper Fan |
| 6 | Bleeding Ink | Ink Leech |
| 7 | Dust Jacket | Dust Golem |
| 8 | The Great Weevil | The Great Weevil |

After a loss, the result screen gives a tip for the next try. The night list
shows how many Pages you saved on your best win.

### Endless night and the leaderboard

Win night 4 to unlock **Endless night**: waves keep coming and grow harder,
with a Great Weevil every tenth wave. You score points for every pest beaten
plus a bonus for every wave cleared, and you can post your score to the
leaderboard (top 20) with a name of 1 to 16 characters.

The game does not depend on the API: if it is down, every night and endless
mode still play. The leaderboard screen then says it is offline, and on the
result screen you can try sending your score again.

## Controls

The game is a portrait 720 × 960 canvas that scales to fit any window, and it
works with mouse, touch or keyboard.

| Input | Action |
|---|---|
| `1` – `6`, or click/tap a card | Pick a defender |
| Click/tap a cell | Place the picked defender there |
| `R`, `Delete` or `Backspace`, or the remove card | Pick the remove tool (half refund) |
| Right-click a defender | Remove it |
| Arrow keys, then `Enter` or `Space` | Move a cursor over the floor and act on that cell |
| `Esc` | Cancel the selection (or pause if nothing is selected) |
| `P` | Pause and resume |
| `M`, or the speaker button | Sound on or off |
| Arrow keys, `Enter`, `Esc` in menus | Move between buttons, press one, go back |

Browsers only allow sound after the first click, tap or key press, so the game
stays silent until then.

## Development

Start the development stack with hot reload:

```bash
docker compose -f compose.dev.yaml up --build
```

Open <http://localhost:5173>. The `client` and `api` folders are bind-mounted:
Vite hot-reloads the game, and the API restarts when its files change. The
API port is not published here either; Vite proxies `/api` to it.

Run the tests inside the running dev containers:

```bash
docker compose -f compose.dev.yaml exec client npm test
```

```bash
docker compose -f compose.dev.yaml exec api npm test
```

Development builds expose two handles in the browser console:

- `mothHour` is the Phaser game. `mothHour.scene.getScene('Game').simulation`
  is the running simulation, for example `simulation.advance(600)` skips ten
  seconds.
- `mothHourSound` is the sound engine: `mothHourSound.play('win')` plays a
  sound, and `mothHourSound.state` and `.voices` show what it is doing.

Production builds leave both out.

## Tests

Typechecking and the unit tests run inside Docker, in the `test` stage of each
image, so they need nothing installed on the host:

```bash
docker build --target test ./client
```

```bash
docker build --target test ./api
```

The client tests cover the simulation (damage in light and dark, refunds,
cooldowns, Golem splitting, moth steering, fans, lamp knockouts, blocking and
chewing, Ink theft, waves, win and loss, replaying a night from its seed), the
endless wave generator, the JSON validation, night 1's hints, saved progress,
the leaderboard client, the sound recipes and engine, keyboard handling and
the benchmark crowd. The API tests cover validation, name cleaning, ranking,
the top 20, rate limiting, keeping scores across restarts and the health
check.

The tests also play the nights with scripted bots: a planner must win all
eight nights, a hesitant newcomer must win night 1, and doing nothing must
lose it. To see their report for every night:

```bash
docker compose -f compose.dev.yaml exec client npm run balance
```

To check a running production stack end to end (nginx, the static files and
their headers, the API through the proxy, score validation):

```bash
./scripts/smoke-test.sh
```

It also checks that the API port is not published and that both containers
run as non-root and are healthy. Set `SMOKE_WRITE=1` to also post a score and
check that it survives an API restart, and `SMOKE_OFFLINE=1` to stop the API,
check that the game still loads, and start it again. Pass a URL as the first
argument to test another host.

## Settings

Everything works without configuration. To change a setting, copy
`.env.example` to `.env` and edit it; Docker Compose reads `.env` on its own.

| Variable | Default | Meaning |
|---|---|---|
| `MOTH_HOUR_PORT` | `8080` | Host port of the game (production stack) |
| `MOTH_HOUR_DEV_PORT` | `5173` | Host port of the Vite dev server (development stack) |
| `LOG_LEVEL` | `info` (`debug` in dev) | API log level: fatal, error, warn, info, debug, trace or silent |
| `SCORE_POST_LIMIT` | `10` | Score posts allowed per client address per window |
| `SCORE_POST_WINDOW_MS` | `60000` | Length of that window in milliseconds |
| `VITE_USE_POLLING` | `false` | Dev only: poll for file changes (for bind mounts that miss events) |
| `VITE_ALLOWED_HOSTS` | empty | Dev only: extra host names for the dev server, comma separated |

## Architecture

```
browser ──► client container: nginx (unprivileged), port 8080
              ├─ /          the game, built by Vite (static files)
              └─ /api/*  ─► api container: Fastify on Node.js, port 3000 (internal only)
                               └─ SQLite file in the "scores" volume
```

### Containers

- **client** is built with a pinned Node image (locked install, typecheck,
  Vite build), and only the built files go into the final image, a pinned
  unprivileged nginx. nginx serves them with long caching for hashed assets,
  gzip and a strict Content
  Security Policy, and proxies `/api/` to the API with short timeouts. When
  the API is down, the game is still served and `/api/health` answers
  `{"status":"unavailable"}` at once.
- **api** runs the TypeScript sources directly with Node's built-in type
  stripping and uses the built-in `node:sqlite`, so nothing native has to
  compile on the Pi. Its port is not published; only nginx can reach it.
- Both run as non-root users with read-only root filesystems, all Linux
  capabilities dropped, `no-new-privileges`, health checks and log rotation.
  Base images are pinned by digest and npm installs use the committed
  lockfiles.

### Client

The client is TypeScript in strict mode, built with Vite, drawn with Phaser 3.

- **`src/sim`** is the whole game as pure TypeScript with no Phaser or DOM in
  it. `Simulation.step()` advances one fixed tick of 1/60 s; all randomness
  comes from a seeded RNG (mulberry32), so the same seed and the same inputs
  always give the same night. The simulation reports what happened as events
  (`placed`, `hit`, `pestDied`, `pageEaten`, `won`, …) that the scenes drain
  each frame. This is what the unit tests and the balance bots drive.
- **`src/data`** holds every number: `balance.json` (board, Ink, Pages, dark
  damage, refund ratio), `defenders.json`, `pests.json`, `nights.json` (waves
  as timed spawn groups) and `endless.json` (wave budget, pest mix, boss
  rhythm, scaling). `src/sim/data.ts` validates them at startup and names the
  exact path of any bad value.
- **`src/scenes`** are the screens: Boot, Title, NightSelect, Game, Pause,
  Result and Leaderboard. The Game scene runs the simulation on a fixed
  timestep (catching up at most eight ticks per frame) and draws positions
  interpolated between ticks, so movement is smooth at any refresh rate.
- **`src/ui`** draws the game. `art.ts` defines every sprite and panel as SVG
  markup in code; the Boot scene turns them into textures once, so a frame
  draws images rather than vector shapes. `BoardView` mirrors the simulation,
  and `Effects` adds hit flashes, sparks, banners and the dawn and loss
  sequences.
- **`src/audio`** synthesizes every sound with the Web Audio API: no audio
  files. `sounds.ts` describes each sound as layers of tones and filtered
  noise, `cues.ts` maps simulation events to sounds, and `engine.ts` creates
  the audio context on the first click or key press, suspends it while muted
  or while the tab is hidden, and caps how many sounds play at once.
- **`src/net/api.ts`** talks to the API with short timeouts. Nothing in the
  game waits on it.
- **`src/progress.ts`** keeps progress, best results and the sound setting in
  local storage, and falls back to a fresh start if the stored data is
  damaged.

### API

| Method | Path | Answer |
|---|---|---|
| GET | `/api/health` | `{ "status": "ok", "database": "ok", "uptimeSeconds": … }`, or 503 if the database fails |
| GET | `/api/scores` | `{ "scores": [ … ] }`: the top 20, best first (ties go to the higher wave, then the earlier post) |
| POST | `/api/scores` | Body `{ "name", "score", "wave" }`; answers 201 with the saved entry: `id`, `rank`, `name`, `score`, `wave`, `date` |

The API checks the body with a JSON schema (no extra fields; `score` and
`wave` must be whole numbers, `wave` from 1 to 999) and then the name and the
score: control and invisible characters are removed and spaces trimmed, after
which the name must be 1 to 16 characters, and the score can be at most
25 000 points per wave reached. Queries are prepared statements with
parameters. Posts are rate limited per client address (10 a minute by
default; nginx passes the real address on), and the table keeps the best 1000
scores.

## Adding a defender

Defenders are data. The simulation implements each ability once, and any
defender that lists the ability gets it.

1. Add an entry to `client/src/data/defenders.json`:

   ```json
   {
     "id": "eraser",
     "name": "Rubber Eraser",
     "cost": 60,
     "hp": 300,
     "cooldown": 10,
     "description": "Rubs out the cell above it for 25 damage per second.",
     "tip": "Erasers are cheap and sturdy. Put one right behind a Bookend.",
     "melee": { "damage": 25, "interval": 1 }
   }
   ```

   Abilities to choose from: `produce` (Ink), `shoot` (up its aisle),
   `melee` (the cell above), `gust` (push back) and `light` (radius). A
   defender can have at most one of `produce`, `shoot`, `melee` and `gust`,
   plus `light`. Without any it is a pure blocker, like the Bookend.
2. Offer it: add its id to the `defenders` list of the nights that should have
   it, and to the one in `endless.json`. A list holds at most six defenders
   (the tray has six cards, picked with keys 1–6), so swap one out where a
   list is full. Once the game has more than six defenders, also change the
   data test that expects endless mode to offer every one of them.
3. Introduce it: add `{ "kind": "defender", "id": "eraser" }` to the
   `introduces` list of the first night that offers it. Each night after the
   first introduces exactly one thing, so the new defender usually gets a
   night of its own.
4. Draw it: add an SVG body (100 × 100 view box) under its id in
   `DEFENDER_ART` in `client/src/ui/art.ts`. Until you do, it is drawn as a
   plain generic sprite.
5. Run the tests and the balance check. The data tests fail with the exact
   path of anything that doesn't fit.

A new kind of ability needs code as well: add the field to `DefenderDef` in
`src/sim/types.ts`, parse it in `src/sim/data.ts`, act on it in
`Simulation`, emit an event for it, then give the event a sound in
`src/audio/cues.ts` (the switch there covers every event, so TypeScript points
at it) and a visual in `src/ui/Effects.ts`. Add tests next to the existing ones
in `client/tests/`.

## Adding a pest

1. Add an entry to `client/src/data/pests.json`:

   ```json
   {
     "id": "earwig",
     "name": "Earwig",
     "hp": 150,
     "secondsPerCell": 4,
     "chewDps": 25,
     "points": 20,
     "threat": 2,
     "description": "A tough pincher. Chews through blockers for 25 damage per second.",
     "tip": "Earwigs are tough. Light their aisle so every hit lands in full."
   }
   ```

   `points` is its endless-mode score and `threat` its cost in an endless
   wave's budget. Optional traits: `flying`, `seekLight` (`interval`),
   `inkSteal` (`perSecond`), `splitOnDeath` (`pest`, `count`),
   `lampKnockout` (`interval`, `duration`), `pushImmune` and `boss`.
2. Send it in: add spawn groups to waves in `nights.json`, for example
   `{ "pest": "earwig", "count": 4, "at": 10, "every": 3, "col": "random" }`
   (`col` can be a column 0–5, a list cycled through, or `"random"`), and
   introduce it with `{ "kind": "pest", "id": "earwig" }` on that night.
3. For endless mode, add `{ "pest": "earwig", "fromWave": 5, "weight": 2 }`
   to the `pests` list in `endless.json`.
4. Draw it: add an entry to `PEST_ART` in `client/src/ui/art.ts` with the SVG
   body, its view box size, and its width on the board in cells.
5. Sound needs nothing: hit and defeat sounds are pitched from the pest's
   speed and hit points (`pestPitch` in `src/audio/cues.ts`).
6. Run the tests and `npm run balance` to check that every night can still be
   won.

## Performance and the benchmark

The game is built to hold 60 fps with 60 pests on the floor:

- One simulation tick with 60 pests takes about 0.01 ms.
- All art is drawn into textures once at startup; a frame only places images,
  and lit cells, shelf warnings and card shades are textures too.
- Sounds are throttled per kind and capped at 14 voices, so a crowd doesn't
  flood the audio thread.

Open the game with `?bench` to measure it on your own device:
<http://localhost:8080/?bench> starts a sandbox night that keeps 60 pests on
the floor against a full set of defenders, with a readout in the top-left
corner, for example:

```
60 pests · 59.8 fps · work 1.1 ms (95%: 2.0) · worst gap 25 ms
```

`work` is the time the game spends on a frame (simulation, drawing and
sound). Below 16.7 ms the game fits in a 60 fps frame; the fps figure also
depends on the browser, the display and the graphics driver. In a test
browser the game's work stayed around 1 ms a frame with 60 pests, and about
3.4 ms with the CPU slowed down four times. The same numbers are written to
the `data-bench` attribute of the `#game` element for automated checks.

## Troubleshooting

- **Port 8080 is taken.** Set `MOTH_HOUR_PORT=8090` (or any free port) in `.env`.
- **`exec format error` or `no matching manifest` on a Pi.** The OS is 32-bit.
  Install the 64-bit Raspberry Pi OS.
- **The leaderboard can't be reached.** Check `docker compose ps` (both
  containers should be `healthy`) and `docker compose logs api`.
- **No sound.** Click, tap or press a key once (browsers require it), then
  check the speaker button or press `M`. Some phones also silence web audio
  when the ring switch is off.
- **The SD card is full.** Run `docker builder prune -f` and
  `docker image prune -f` to remove the build cache and old images.
- **Start over.** Clear the site data for the page in your browser to reset
  progress; `docker compose down -v` also empties the leaderboard.
- **Hot reload misses changes.** Set `VITE_USE_POLLING=true` in `.env` for the
  dev stack.

## Project layout

```
client/                  the game (TypeScript, Phaser 3, Vite)
  src/sim/               simulation: pure TypeScript, fixed 60 Hz tick, seeded RNG
  src/data/              balance, defenders, pests, nights and endless mode (JSON)
  src/scenes/            Phaser scenes: title, night select, game, pause, result, leaderboard
  src/ui/                drawing: board, cards, HUD, effects, art in code, layout
  src/audio/             synthesized sound effects (Web Audio API)
  src/net/               API client
  tests/                 Vitest unit tests and balance bots
  nginx/                 nginx config: static files, headers and the /api proxy
  Dockerfile             stages: deps, dev (hot reload), test, build, runtime (nginx)
api/                     leaderboard API (Fastify, node:sqlite)
  src/                   server, routes, validation and storage
  tests/                 Vitest tests
  Dockerfile             stages: base, deps, dev (--watch), test, runtime
scripts/smoke-test.sh    end-to-end check of a running stack
compose.yaml             production stack on port 8080
compose.dev.yaml         development stack with hot reload on port 5173
.env.example             optional settings
.github/workflows/ci.yml builds and tests on amd64 and arm64
```
