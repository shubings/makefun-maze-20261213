// Harbor maze generation.
//
// A harbor is a grid of cells joined by carved passages. We grow it with an
// iterative recursive-backtracker (long, winding quays), then "braid" a few
// dead ends into loops so a wrong turn is a detour rather than a full
// backtrack. Placement of the beacon, the brass key, ember coins and fog
// wisps is driven by BFS distance from the keeper's landing, which keeps
// every objective a fair walk away and guarantees the maze is solvable.

import { pick, shuffle } from './rng.js';
import { DIRECTIONS, WALL_EAST, WALL_SOUTH, cellIndex } from './grid.js';
import { distanceMap, neighboursOf } from './pathfind.js';

/** Carve a perfect maze, then braid some dead ends into loops. */
function carvePassages(cols, rows, rng, braidRatio) {
  const walls = new Uint8Array(cols * rows).fill(15);
  const visited = new Uint8Array(cols * rows);
  const stack = [{ x: 0, y: rows - 1 }];
  visited[cellIndex(cols, 0, rows - 1)] = 1;

  while (stack.length > 0) {
    const current = stack[stack.length - 1];
    const options = DIRECTIONS.filter(({ dx, dy }) => {
      const nx = current.x + dx;
      const ny = current.y + dy;
      return nx >= 0 && ny >= 0 && nx < cols && ny < rows && !visited[cellIndex(cols, nx, ny)];
    });
    if (options.length === 0) {
      stack.pop();
      continue;
    }
    const step = pick(rng, options);
    const nx = current.x + step.dx;
    const ny = current.y + step.dy;
    walls[cellIndex(cols, current.x, current.y)] &= ~step.wall;
    walls[cellIndex(cols, nx, ny)] &= ~step.opposite;
    visited[cellIndex(cols, nx, ny)] = 1;
    stack.push({ x: nx, y: ny });
  }

  // Braiding: knock through one wall of a share of the dead ends. Loops
  // make click-to-walk feel clever and give the wisps somewhere to drift.
  const deadEnds = [];
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const open = 4 - popcount(walls[cellIndex(cols, x, y)]);
      if (open === 1) deadEnds.push({ x, y });
    }
  }
  shuffle(rng, deadEnds);
  const toBraid = Math.floor(deadEnds.length * braidRatio);
  for (let i = 0; i < toBraid; i++) {
    const cell = deadEnds[i];
    const closed = DIRECTIONS.filter(({ dx, dy, wall }) => {
      const nx = cell.x + dx;
      const ny = cell.y + dy;
      return nx >= 0 && ny >= 0 && nx < cols && ny < rows && (walls[cellIndex(cols, cell.x, cell.y)] & wall);
    });
    if (closed.length === 0) continue;
    const step = pick(rng, closed);
    walls[cellIndex(cols, cell.x, cell.y)] &= ~step.wall;
    walls[cellIndex(cols, cell.x + step.dx, cell.y + step.dy)] &= ~step.opposite;
  }
  return walls;
}

function popcount(value) {
  let n = 0;
  for (let v = value; v; v >>= 1) n += v & 1;
  return n;
}

/** The cell farthest (by walking distance) from `from`, ties broken by rng. */
function farthestCell(cols, rows, walls, from, rng, exclude = new Set()) {
  const dist = distanceMap(cols, rows, walls, from);
  let best = -1;
  let candidates = [];
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const i = cellIndex(cols, x, y);
      if (exclude.has(i)) continue;
      if (dist[i] > best) {
        best = dist[i];
        candidates = [{ x, y }];
      } else if (dist[i] === best) {
        candidates.push({ x, y });
      }
    }
  }
  return pick(rng, candidates);
}

/**
 * Generate one harbor level.
 * Returns the wall grid plus where everything lives, in cell coordinates.
 */
export function generateHarbor({ cols, rows, rng, coinCount, wispCount }) {
  const walls = carvePassages(cols, rows, rng, 0.35);
  const start = { x: 0, y: rows - 1 };

  // The beacon stands at the far end of the longest walk in the harbor.
  const exit = farthestCell(cols, rows, walls, start, rng);
  const taken = new Set([cellIndex(cols, start.x, start.y), cellIndex(cols, exit.x, exit.y)]);

  // The brass key hides far from both landing and beacon, ideally in a
  // dead end, so fetching it is a real expedition rather than a waypoint.
  const distFromStart = distanceMap(cols, rows, walls, start);
  const distFromExit = distanceMap(cols, rows, walls, exit);
  let key = null;
  let keyScore = -1;
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const i = cellIndex(cols, x, y);
      if (taken.has(i)) continue;
      const deadEndBonus = neighboursOf(cols, rows, walls, x, y).length === 1 ? 6 : 0;
      const score = Math.min(distFromStart[i], distFromExit[i]) + deadEndBonus + rng() * 4;
      if (score > keyScore) {
        keyScore = score;
        key = { x, y };
      }
    }
  }
  taken.add(cellIndex(cols, key.x, key.y));

  // Ember coins reward exploring side quays: prefer cells off the direct
  // route, spread apart, never on top of another objective.
  const coinSpots = [];
  const shuffledCells = shuffle(
    rng,
    Array.from({ length: cols * rows }, (_, i) => ({ x: i % cols, y: Math.floor(i / cols) })),
  );
  for (const cell of shuffledCells) {
    if (coinSpots.length >= coinCount) break;
    const i = cellIndex(cols, cell.x, cell.y);
    if (taken.has(i) || distFromStart[i] < 3) continue;
    if (coinSpots.some((c) => Math.abs(c.x - cell.x) + Math.abs(c.y - cell.y) < 3)) continue;
    coinSpots.push(cell);
    taken.add(i);
  }

  // Fog wisps wake up far from the landing so the first steps stay calm.
  const wispSpawns = [];
  for (const cell of shuffledCells) {
    if (wispSpawns.length >= wispCount) break;
    const i = cellIndex(cols, cell.x, cell.y);
    if (taken.has(i) || distFromStart[i] < Math.floor((cols + rows) / 2)) continue;
    wispSpawns.push(cell);
    taken.add(i);
  }

  return { cols, rows, walls, start, exit, key, coins: coinSpots, wispSpawns };
}

/** A tile grid (2*cols+1 by 2*rows+1) expanded from the cell walls. */
export function tileGrid(harbor) {
  const { cols, rows, walls } = harbor;
  const width = cols * 2 + 1;
  const height = rows * 2 + 1;
  const solid = new Uint8Array(width * height).fill(1);
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      solid[(y * 2 + 1) * width + (x * 2 + 1)] = 0;
      const w = walls[cellIndex(cols, x, y)];
      if (!(w & WALL_EAST)) solid[(y * 2 + 1) * width + (x * 2 + 2)] = 0;
      if (!(w & WALL_SOUTH)) solid[(y * 2 + 2) * width + (x * 2 + 1)] = 0;
    }
  }
  return { width, height, solid };
}

