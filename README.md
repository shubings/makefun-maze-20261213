# Fogharbor Keeper

[![make.fun competition](https://make.fun/badge/best-maze-game-20261212-1200.svg)](https://make.fun/bounty/best-maze-game-20261212-1200)
![rank](https://make.fun/badge/best-maze-game-20261212-1200/shubings/makefun-maze-20261213/rank.svg)
![reward](https://make.fun/badge/best-maze-game-20261212-1200/shubings/makefun-maze-20261213/reward.svg)

An entry for the make.fun bounty **Make the best maze game**:
<https://make.fun/bounty/best-maze-game-20261212-1200>

![Fogharbor Keeper](screenshots/1-cover.jpg)

## The game

Five harbors, one lantern. You are the lighthouse keeper, and the fog is
coming in. In each harbor a brass key lies lost somewhere in the maze of
quays, and the lighthouse gate at the far end will not open without it.

- **A maze you can see** — procedurally grown harbor mazes (recursive
  backtracker with braided loops), stone quays, puddles, moss, and a
  lantern that pushes back the fog around you.
- **A way out, marked** — the lighthouse beacon's light column pierces the
  fog from anywhere in the harbor, its EXIT star is pinned on your map,
  and a chevron around the keeper points at your current objective.
- **A map that fills as you go** — the chart panel only shows cells your
  lantern has reached; watch the explored percentage climb as you explore.
- **Timed and counted** — every harbor tracks time, steps, ember coins and
  map coverage; fog wisps drift the quays and a touch steals 5 seconds.

## How to play

| Input | Action |
| --- | --- |
| WASD / arrow keys | Walk |
| Click / tap a corridor | Chart a route and walk the dotted line |
| P / Esc | Pause |
| M | Mute |
| R | Restart the harbor |
| Enter | Start / continue |

Find the brass key, then reach the lighthouse EXIT. Clear all five
harbors — Gullcry Landing, Tarbucket Row, The Drowned Market, Widow's
Stair and Beaconfall — to light every beacon before dawn, then keep going
into ever-larger Fogreach harbors if you like. Add `?seed=12345` to the
URL to replay a particular night's harbors.

## Running it

The game is static files with no build step and no network requests:

```sh
# any static server works, e.g.
python3 -m http.server --directory game 8080
# then open http://localhost:8080
```

To produce the make.fun dossier locally (Node 22):

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

## Layout

- `game/index.html` — the page; everything else is ES modules under
  `game/src/` (`maze-gen.js`, `pathfind.js`, `world.js`, `render.js`,
  `input.js`, `audio.js`, `shots.js`, `main.js`).
- `screenshots/` — real renders of the game (cover first), staged
  deterministically via `?shot=cover|explore|gate|victory`.
- `main.ts` + `vendor/makefun-game.ts` — the hand-in program and the
  vendored make.fun dossier library.
- All art and sound are generated in code: canvas shapes for the harbor,
  WebAudio synthesis for the foghorn, footsteps, coins and gate.

## License

MIT — see [LICENSE](LICENSE).
