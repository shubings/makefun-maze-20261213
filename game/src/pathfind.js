// Breadth-first search over the harbor's cells.
//
// One BFS powers three things: generation (placing the beacon and key at
// honest walking distances), click-to-walk (the dotted route the keeper
// follows), and the wisps' drifting. Cells are the nodes; a wall bit means
// no edge.

import { DIRECTIONS } from './grid.js';

const STEPS = DIRECTIONS;

/** Open neighbours of a cell, in compass order. */
export function neighboursOf(cols, rows, walls, x, y) {
  const w = walls[y * cols + x];
  const out = [];
  for (const { dx, dy, wall } of STEPS) {
    if (w & wall) continue;
    const nx = x + dx;
    const ny = y + dy;
    if (nx >= 0 && ny >= 0 && nx < cols && ny < rows) out.push({ x: nx, y: ny });
  }
  return out;
}

/** Walking distance from `from` to every cell (-1 where unreachable). */
export function distanceMap(cols, rows, walls, from) {
  const dist = new Int32Array(cols * rows).fill(-1);
  const queue = [from];
  dist[from.y * cols + from.x] = 0;
  for (let head = 0; head < queue.length; head++) {
    const cell = queue[head];
    const d = dist[cell.y * cols + cell.x];
    for (const next of neighboursOf(cols, rows, walls, cell.x, cell.y)) {
      const i = next.y * cols + next.x;
      if (dist[i] === -1) {
        dist[i] = d + 1;
        queue.push(next);
      }
    }
  }
  return dist;
}

/**
 * Shortest cell path from `from` to `to`, inclusive of both ends, or null
 * when the fog has sealed the way (which generation prevents).
 */
export function findPath(cols, rows, walls, from, to) {
  if (from.x === to.x && from.y === to.y) return [{ ...from }];
  const prev = new Int32Array(cols * rows).fill(-2);
  prev[from.y * cols + from.x] = -1;
  const queue = [from];
  for (let head = 0; head < queue.length; head++) {
    const cell = queue[head];
    if (cell.x === to.x && cell.y === to.y) break;
    for (const next of neighboursOf(cols, rows, walls, cell.x, cell.y)) {
      const i = next.y * cols + next.x;
      if (prev[i] === -2) {
        prev[i] = cell.y * cols + cell.x;
        queue.push(next);
      }
    }
  }
  const target = to.y * cols + to.x;
  if (prev[target] === -2) return null;
  const path = [];
  for (let i = target; i !== -1; i = prev[i]) {
    path.push({ x: i % cols, y: Math.floor(i / cols) });
  }
  return path.reverse();
}
