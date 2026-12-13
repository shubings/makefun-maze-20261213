// Deterministic screenshot staging (?shot=cover|explore|gate|victory).
//
// The storefront screenshots must show the real game — a visible maze, a
// marked exit, a map filling in, the timer and counters — so each preset
// walks the keeper part-way along the true solution route, charts the
// cells the lantern would have seen, and sets honest-looking counters.
// The clock freezes so every render of a preset is identical.

import { cellCentre } from './world.js';
import { findPath } from './pathfind.js';
import { cellIndex } from './grid.js';

/** Chart a disc of cells around a cell, as the lantern would. */
function chartDisc(world, centre, radiusCells) {
  const { cols, rows } = world.harbor;
  const reach = Math.ceil(radiusCells);
  for (let y = Math.max(0, centre.y - reach); y <= Math.min(rows - 1, centre.y + reach); y++) {
    for (let x = Math.max(0, centre.x - reach); x <= Math.min(cols - 1, centre.x + reach); x++) {
      if (Math.hypot(x - centre.x, y - centre.y) > radiusCells + 0.4) continue;
      const i = cellIndex(cols, x, y);
      if (!world.explored[i]) {
        world.explored[i] = 1;
        world.exploredCount++;
      }
    }
  }
}

/** Walk the keeper along the solution route, charting as he goes. */
function walkRoute(game, fraction, { viaKey = true, chartObjectives = true, stopFromEnd = null } = {}) {
  const world = game.world;
  const { cols, rows, walls, start, key, exit } = world.harbor;
  const legs = viaKey
    ? [...findPath(cols, rows, walls, start, key), ...findPath(cols, rows, walls, key, exit).slice(1)]
    : findPath(cols, rows, walls, start, exit);
  const stop = stopFromEnd !== null ? Math.max(1, legs.length - 1 - stopFromEnd) : Math.max(1, Math.min(legs.length - 1, Math.floor(legs.length * fraction)));
  for (let i = 0; i <= stop; i++) chartDisc(world, legs[i], 1.5);
  const cell = legs[stop];
  const centre = cellCentre(cell);
  world.keeper.x = centre.x;
  world.keeper.y = centre.y;
  world.keeper.facing = 1;
  world.currentCell = { ...cell };
  world.steps = stop + Math.floor(stop * 0.35); // a few wrong turns, honestly
  // Coins the route passed are in the pouch.
  const onRoute = new Set(legs.slice(0, stop + 1).map((c) => cellIndex(cols, c.x, c.y)));
  for (const coin of world.coins) {
    if (onRoute.has(cellIndex(cols, coin.cell.x, coin.cell.y))) {
      coin.taken = true;
      world.coinsCollected++;
    }
  }
  const keyIndex = legs.findIndex((c) => c.x === key.x && c.y === key.y);
  if (viaKey && keyIndex !== -1 && stop >= keyIndex) {
    world.keyTaken = true;
    world.hasKey = true;
  }
  if (chartObjectives) {
    chartDisc(world, key, 1);
    chartDisc(world, exit, 1);
  }
  game.renderer.updateCamera(world, true);
  return legs;
}

/**
 * Apply a screenshot preset. Returns the frozen clock time to render at,
 * or null when no preset was requested.
 */
export function applyShot(game, shotName) {
  const world = game.world;
  switch (shotName) {
    case 'cover': {
      // Mid-expedition: key in hand, map half charted, route dotted home.
      game.state = 'playing';
      walkRoute(game, 0.55);
      world.time = 74;
      world.walkTo(world.harbor.exit);
      world.route = world.route.slice(0, 7);
      world.routeCells = world.routeCells.slice(0, 7);
      world.showToast('Brass key in hand — follow the beacon home.', 10, 99);
      return 10;
    }
    case 'explore': {
      // Early fog: a small charted island on the map, objective ahead.
      game.state = 'playing';
      walkRoute(game, 0.3, { viaKey: false, chartObjectives: false });
      world.hasKey = false;
      world.keyTaken = false;
      world.time = 38;
      return 6;
    }
    case 'gate': {
      // At the lighthouse door, key in hand, map nearly complete.
      game.state = 'playing';
      walkRoute(game, 1, { stopFromEnd: 2 });
      world.time = 131;
      world.showToast('The beacon gate will open — step into the light.', 10, 99);
      return 12.4;
    }
    case 'victory': {
      game.state = 'victory';
      world.loadLevel(5);
      walkRoute(game, 0.9);
      world.gateOpen = true;
      world.time = 148;
      world.totalTime = 464; // + this harbor's 148s = 10:12 on the card
      world.totalSteps = 486;
      world.totalCoins = 37; // + 4 collected here = 41
      world.wispTouches = 2;
      return 14;
    }
    case 'title': {
      game.state = 'title';
      walkRoute(game, 0.45);
      world.time = 52;
      return 8;
    }
    default:
      return null;
  }
}
