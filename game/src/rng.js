// Deterministic randomness for Fogharbor Keeper.
//
// Every harbor is grown from a seed, so a run can be replayed, shared, or
// photographed exactly. Nothing in the game calls Math.random() for world
// generation; decorative sparkle uses the same seeded stream.

/** mulberry32: a tiny, fast, seedable PRNG with a 32-bit state. */
export function makeRng(seed) {
  let state = (seed >>> 0) || 0x9e3779b9;
  return function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Integer in [0, n). */
export function randInt(rng, n) {
  return Math.floor(rng() * n);
}

/** Pick one element of a non-empty array. */
export function pick(rng, list) {
  return list[randInt(rng, list.length)];
}

/** Fisher–Yates shuffle in place, driven by the seeded rng. */
export function shuffle(rng, list) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = randInt(rng, i + 1);
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

/**
 * Stable 2D hash in [0, 1). Used for per-tile decoration (moss, cracks,
 * puddles) so the stonework looks hand-placed yet never flickers between
 * frames or reloads.
 */
export function hash2(x, y, salt = 0) {
  let h = Math.imul(x + 0x9e37, 0x85ebca6b) ^ Math.imul(y + 0x27d4, 0xc2b2ae35) ^ Math.imul(salt + 1, 0x165667b1);
  h = Math.imul(h ^ (h >>> 13), 0x27d4eb2f);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

/** Parse a seed from a query string, falling back to the day's harbor. */
export function seedFromQuery(search, fallback) {
  const raw = new URLSearchParams(search).get('seed');
  const value = raw === null ? NaN : Number.parseInt(raw, 10);
  return Number.isFinite(value) ? value >>> 0 : fallback;
}
