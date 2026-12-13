// Shared grid vocabulary: wall bits and cell addressing.
//
// Each cell stores which of its four sides are walled as a bitmask. Both
// generation and pathfinding speak this language, so it lives on its own
// to keep the module graph acyclic.

export const WALL_NORTH = 1;
export const WALL_EAST = 2;
export const WALL_SOUTH = 4;
export const WALL_WEST = 8;

export const DIRECTIONS = [
  { dx: 0, dy: -1, wall: WALL_NORTH, opposite: WALL_SOUTH, name: 'north' },
  { dx: 1, dy: 0, wall: WALL_EAST, opposite: WALL_WEST, name: 'east' },
  { dx: 0, dy: 1, wall: WALL_SOUTH, opposite: WALL_NORTH, name: 'south' },
  { dx: -1, dy: 0, wall: WALL_WEST, opposite: WALL_EAST, name: 'west' },
];

export function cellIndex(cols, x, y) {
  return y * cols + x;
}

export function inBounds(cols, rows, x, y) {
  return x >= 0 && y >= 0 && x < cols && y < rows;
}
