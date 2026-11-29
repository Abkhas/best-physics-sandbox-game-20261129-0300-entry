[![make.fun · best-physics-sandbox-game-20261129-0300](https://make.fun/badge/best-physics-sandbox-game-20261129-0300.svg)](https://make.fun/bounty/best-physics-sandbox-game-20261129-0300?utm_source=github&utm_medium=readme&utm_campaign=best-physics-sandbox-game-20261129-0300)
[![rank](https://make.fun/badge/best-physics-sandbox-game-20261129-0300/Abkhas/best-physics-sandbox-game-20261129-0300-entry/rank.svg)](https://make.fun/bounty/best-physics-sandbox-game-20261129-0300/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-physics-sandbox-game-20261129-0300)
[![reward](https://make.fun/badge/best-physics-sandbox-game-20261129-0300/Abkhas/best-physics-sandbox-game-20261129-0300-entry/reward.svg)](https://make.fun/bounty/best-physics-sandbox-game-20261129-0300?utm_source=github&utm_medium=readme&utm_campaign=best-physics-sandbox-game-20261129-0300)

# CANTILEVER — a physics sandbox game

An entry for the make.fun `best-physics-sandbox-game-20261129-0300`
bounty ($100, top 50 paid). You build a bridge out across a 24-metre
chasm from a single cliff edge — one end supported, the other hanging in
the air — and then you prove it works by driving a cart across it.

The game is about torque, not just spanning a gap. Every beam you add
past the edge pulls the whole structure down on its anchor, so a span
that looks long enough can still tear itself apart. Counterweights,
cables, and bracing are how you buy back the balance.

## What the game is

- **Cantilever building.** Start from one cliff and reach the far side.
  Beams carry real weight and bend under load; joints fail when their
  stress limit is crossed.
- **Stress you can see.** Every joint is coloured by how hard it is
  working — green while comfortable, amber as it strains, red at the
  edge of failure. The colour is the game: you watch the load travel
  through your structure as the cart rolls.
- **A named failure.** When something gives way, the game tells you
  exactly which joint snapped first, so the rebuild is a fix, not a
  guess.
- **5 contracts + sandbox mode.** Five set challenges, each with its
  own budget and load, in increasing difficulty. Sandbox mode drops
  the budget and the brief — build whatever you want and break it
  however you like.
- **Built on matter.js.** Rigid-body physics with per-material
  properties: wood is cheap and light, steel is strong and heavy,
  braces stiffen, cables pull, weights anchor.
- **Golden-hour cover.** The opening scene is lit like late afternoon
  over the chasm — long shadows, warm cliffs — so the first thing you
  see is a place, not a pile of parts.

## How to play

The loop is **build → test → break → rebuild**.

1. **Build.** Pick a part from the toolbar and drag it into place on
   the grid. Parts snap to the grid so joints line up cleanly. Each
   part costs budget; the HUD shows what you have left.
2. **Test.** Send the cart across. Watch the joints change colour as
   the load moves — amber is a warning, red is a joint about to let go.
3. **Break.** If a joint snaps, the game names it. Note where the
   stress concentrated and what the cart was doing at that moment.
4. **Rebuild.** Brace the weak joint, add a cable, shift a
   counterweight, or shorten the overhang — then test again.

### Controls

| Key / action | Does |
| --- | --- |
| `1`–`5` | Select part: wood, steel, brace, cable, weight |
| Drag | Place the selected part (grid-snapped) |
| `T` | Run the test cart |
| `U` | Undo the last placement |
| `R` | Reset the current build |
| `Esc` | Cancel the part you are holding |

Mouse and keyboard both work; the toolbar buttons mirror the number
keys.

## How to run locally

The game is plain HTML + JavaScript in `game/` — no build step.

```sh
# serve the game folder and open it in desktop Chrome
python3 -m http.server 8000 --directory game
# then visit http://localhost:8000/
```

The entrypoint for the make.fun grader is `main.ts` (Node 22,
standard library only). It copies `game/` and `screenshots/` to the
output directory and writes `dossier.json` there. To run it yourself:

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
# writes out/dossier.json
```

## Screenshots

![Cover — golden-hour cantilever over the chasm](screenshots/01-cover.jpg)
![Build — placing beams from the toolbar](screenshots/02-build.jpg)
![Test — the cart crossing under load, joints in amber](screenshots/03-test.jpg)
![Sandbox — free building without a budget](screenshots/04-sandbox.jpg)

## v2 — trial cards, snap report, visible snap

- **Trial card** (top-left, under the contract): a per-contract checklist
  (cart crosses · under budget · no joint snaps), stars earned out of three,
  and parts used against par. It grades itself live as the trial runs.
- **Snap report** (right side): after a failure, one row per failed joint
  with peak load %, snap time in sim-seconds, and one concrete fix
  ("the worn beam gave way — replace it with steel").
- **Visible snap**: a snapped joint now keeps a big red glow, a jagged
  crack starburst and a bold ring + cross at the break point, so the failure
  reads at 768 px without the banner. The banner moved below the stats row
  so it never covers the budget readout.
- **Four different moments**: cover = snap + snap report; build = half-truss
  + trial card; test = all-green + stars earned; sandbox = wrecking ball
  mid-swing + Jenga tower mid-topple.

## Files

- `game/index.html` + `game/src/` — the game itself
  (`parts.js`, `physics.js`, `stress.js`, `render.js`, `ui.js`,
  `sound.js`, `main.js`).
- `game/vendor/` — vendored matter.js, so the game runs offline.
- `main.ts` — the grader entrypoint (stdlib only, copies the game and
  screenshots, writes `dossier.json`).
- `capture.mjs` — takes the four screenshots above in headless Chrome.
- `checks.json` — the local verification run (8/8 checks passing).
- `screenshots/` — the four captures used by the dossier.
