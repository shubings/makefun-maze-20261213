// The living harbor: level definitions, keeper movement, pickups, wisps,
// fog-of-war bookkeeping and the run's counters.
//
// Coordinates: the keeper and wisps move in *tile* units (the expanded
// 2*cols+1 grid from maze-gen), so collision is a simple circle against
// solid tiles. Objectives live in *cell* units; cell (x, y) centres on
// tile (2x+1.5, 2y+1.5).

import { generateHarbor, tileGrid } from './maze-gen.js';
import { cellIndex } from './grid.js';
import { findPath, neighboursOf } from './pathfind.js';
import { makeRng, pick } from './rng.js';

/** The five harbors of a night's shift; past the fifth, they keep growing. */
export const HARBORS = [
  { name: 'Gullcry Landing', cols: 12, rows: 8, coins: 8, wisps: 1 },
  { name: 'Tarbucket Row', cols: 14, rows: 9, coins: 10, wisps: 2 },
  { name: 'The Drowned Market', cols: 16, rows: 10, coins: 12, wisps: 2 },
  { name: 'Widow’s Stair', cols: 18, rows: 11, coins: 14, wisps: 3 },
  { name: 'Beaconfall', cols: 20, rows: 12, coins: 16, wisps: 4 },
];

export function harborSpec(level) {
  if (level <= HARBORS.length) return HARBORS[level - 1];
  const extra = level - HARBORS.length;
  return {
    name: `Fogreach ${extra}`,
    cols: Math.min(30, 20 + extra * 2),
    rows: Math.min(18, 12 + extra),
    coins: 16 + extra * 2,
    wisps: Math.min(7, 4 + extra),
  };
}

export const cellCentre = (cell) => ({ x: cell.x * 2 + 1.5, y: cell.y * 2 + 1.5 });
export const cellOfTile = (pos) => ({
  x: Math.max(0, Math.floor((pos.x - 0.5) / 2)),
  y: Math.max(0, Math.floor((pos.y - 0.5) / 2)),
});

const KEEPER_SPEED = 5.4; // tiles per second
const KEEPER_RADIUS = 0.31;
const WISP_SPEED = 2.5;
const SIGHT_RADIUS = 4.8; // tiles of lantern light that chart the map

export class World {
  constructor(seed, audio) {
    this.baseSeed = seed >>> 0;
    this.audio = audio;
    this.level = 1;
    this.totalTime = 0;
    this.totalSteps = 0;
    this.totalCoins = 0;
    this.wispTouches = 0;
    this.loadLevel(1);
  }

  loadLevel(level) {
    this.level = level;
    const spec = harborSpec(level);
    this.spec = spec;
    this.rng = makeRng(this.baseSeed ^ Math.imul(level, 0x85ebca6b));
    this.harbor = generateHarbor({
      cols: spec.cols,
      rows: spec.rows,
      rng: this.rng,
      coinCount: spec.coins,
      wispCount: spec.wisps,
    });
    this.tiles = tileGrid(this.harbor);
    const start = cellCentre(this.harbor.start);
    this.keeper = { x: start.x, y: start.y, vx: 0, vy: 0, facing: 1, walkPhase: 0, moving: false };
    this.currentCell = { ...this.harbor.start };
    this.route = []; // remaining click-to-walk waypoints, in tile units
    this.routeCells = [];
    this.explored = new Uint8Array(spec.cols * spec.rows);
    this.exploredCount = 0;
    this.coins = this.harbor.coins.map((cell) => ({ cell, taken: false, phase: this.rng() * 6.28 }));
    this.hasKey = false;
    this.keyTaken = false;
    this.gateOpen = false;
    this.gateHintAt = -10;
    this.time = 0;
    this.steps = 0;
    this.coinsCollected = 0;
    this.penaltySeconds = 0;
    this.invulnerableUntil = 0;
    this.flashAt = -10;
    this.toast = null; // { text, until }
    this.particles = [];
    this.wisps = this.harbor.wispSpawns.map((cell) => this.spawnWisp(cell));
    this.chartAroundKeeper();
  }

  spawnWisp(cell) {
    const centre = cellCentre(cell);
    return {
      x: centre.x,
      y: centre.y,
      cell: { ...cell },
      target: null,
      phase: this.rng() * 6.28,
      drift: 0.85 + this.rng() * 0.4,
    };
  }

  get exploredRatio() {
    return this.exploredCount / this.explored.length;
  }

  get displayTime() {
    return this.time + this.penaltySeconds;
  }

  showToast(text, now, seconds = 2.6) {
    this.toast = { text, until: now + seconds };
  }

  /** Chart every cell the lantern light reaches; the map fills as you go. */
  chartAroundKeeper() {
    const { cols, rows } = this.harbor;
    const centre = cellOfTile(this.keeper);
    const reach = Math.ceil(SIGHT_RADIUS / 2);
    for (let y = Math.max(0, centre.y - reach); y <= Math.min(rows - 1, centre.y + reach); y++) {
      for (let x = Math.max(0, centre.x - reach); x <= Math.min(cols - 1, centre.x + reach); x++) {
        const c = cellCentre({ x, y });
        if (Math.hypot(c.x - this.keeper.x, c.y - this.keeper.y) > SIGHT_RADIUS) continue;
        const i = cellIndex(cols, x, y);
        if (!this.explored[i]) {
          this.explored[i] = 1;
          this.exploredCount++;
        }
      }
    }
  }

  /** Plan a click-to-walk route to a cell; returns false if unreachable. */
  walkTo(cell) {
    const { cols, rows, walls } = this.harbor;
    const from = cellOfTile(this.keeper);
    const path = findPath(cols, rows, walls, from, cell);
    if (!path || path.length < 2) return false;
    this.routeCells = path.slice(1);
    this.route = this.routeCells.map(cellCentre);
    return true;
  }

  cancelRoute() {
    this.route = [];
    this.routeCells = [];
  }

  isSolidTile(tx, ty) {
    const { width, height, solid } = this.tiles;
    if (tx < 0 || ty < 0 || tx >= width || ty >= height) return true;
    return solid[ty * width + tx] === 1;
  }

  /** Move a circle by (dx, dy), sliding along solid tiles. */
  slideCircle(pos, radius, dx, dy) {
    pos.x += dx;
    this.resolveAxis(pos, radius, 'x', dx);
    pos.y += dy;
    this.resolveAxis(pos, radius, 'y', dy);
  }

  resolveAxis(pos, radius, axis, delta) {
    if (delta === 0) return;
    const minTx = Math.floor(pos.x - radius);
    const maxTx = Math.floor(pos.x + radius);
    const minTy = Math.floor(pos.y - radius);
    const maxTy = Math.floor(pos.y + radius);
    for (let ty = minTy; ty <= maxTy; ty++) {
      for (let tx = minTx; tx <= maxTx; tx++) {
        if (!this.isSolidTile(tx, ty)) continue;
        const nearestX = Math.max(tx, Math.min(pos.x, tx + 1));
        const nearestY = Math.max(ty, Math.min(pos.y, ty + 1));
        if (Math.hypot(pos.x - nearestX, pos.y - nearestY) >= radius) continue;
        if (axis === 'x') pos.x = delta > 0 ? tx - radius - 0.001 : tx + 1 + radius + 0.001;
        else pos.y = delta > 0 ? ty - radius - 0.001 : ty + 1 + radius + 0.001;
      }
    }
  }

  burst(x, y, colour, count = 14, speed = 2.2) {
    for (let i = 0; i < count; i++) {
      const angle = this.rng() * Math.PI * 2;
      const v = speed * (0.35 + this.rng() * 0.85);
      this.particles.push({
        x, y,
        vx: Math.cos(angle) * v,
        vy: Math.sin(angle) * v - 0.7,
        life: 0.55 + this.rng() * 0.5,
        age: 0,
        colour,
        size: 0.035 + this.rng() * 0.05,
      });
    }
  }

  /**
   * Advance the world. `intent` is the keyboard direction ({x, y} in
   * [-1, 1]); a non-zero intent overrides any click route.
   * Returns an event string: 'level-clear' | null.
   */
  update(dt, intent, now) {
    this.time += dt;
    const keeper = this.keeper;
    let dx = intent.x;
    let dy = intent.y;

    if (dx !== 0 || dy !== 0) {
      this.cancelRoute();
    } else if (this.route.length > 0) {
      const target = this.route[0];
      const toX = target.x - keeper.x;
      const toY = target.y - keeper.y;
      const dist = Math.hypot(toX, toY);
      if (dist < 0.09) {
        this.route.shift();
        this.routeCells.shift();
      } else {
        dx = toX / dist;
        dy = toY / dist;
      }
    }

    const magnitude = Math.hypot(dx, dy);
    keeper.moving = magnitude > 0.01;
    if (keeper.moving) {
      const step = (KEEPER_SPEED * dt) / Math.max(1, magnitude);
      const beforeX = keeper.x;
      const beforeY = keeper.y;
      this.slideCircle(keeper, KEEPER_RADIUS, dx * step, dy * step);
      const travelled = Math.hypot(keeper.x - beforeX, keeper.y - beforeY);
      keeper.walkPhase += travelled * 3.4;
      if (Math.abs(dx) > 0.1) keeper.facing = dx > 0 ? 1 : -1;
      if (travelled < step * magnitude * 0.25 && this.route.length === 0) {
        if (now - (this.lastBumpAt ?? -1) > 0.35) {
          this.audio.bump();
          this.lastBumpAt = now;
        }
      }
      if (Math.floor(keeper.walkPhase / Math.PI) !== Math.floor((keeper.walkPhase - travelled * 3.4) / Math.PI)) {
        this.audio.footstep();
      }
    }

    const cell = cellOfTile(keeper);
    if (cell.x !== this.currentCell.x || cell.y !== this.currentCell.y) {
      this.currentCell = cell;
      this.steps++;
      this.chartAroundKeeper();
    } else {
      this.chartAroundKeeper();
    }

    this.collectPickups(now);
    this.updateWisps(dt, now);
    this.updateParticles(dt);

    // Reaching the beacon: the gate needs the brass key.
    const exit = this.harbor.exit;
    if (cell.x === exit.x && cell.y === exit.y) {
      if (this.hasKey) {
        if (!this.gateOpen) {
          this.gateOpen = true;
          this.audio.gateOpen();
          const c = cellCentre(exit);
          this.burst(c.x, c.y, '#ffd98a', 26, 3);
        }
        return 'level-clear';
      }
      if (now - this.gateHintAt > 2.2) {
        this.gateHintAt = now;
        this.audio.gateLocked();
        this.showToast('The beacon gate is locked — find the brass key first.', now);
      }
    }
    return null;
  }

  collectPickups(now) {
    const keeper = this.keeper;
    for (const coin of this.coins) {
      if (coin.taken) continue;
      const c = cellCentre(coin.cell);
      if (Math.hypot(c.x - keeper.x, c.y - keeper.y) < 0.62) {
        coin.taken = true;
        this.coinsCollected++;
        this.audio.coin();
        this.burst(c.x, c.y, '#ffcf5e', 10, 1.6);
      }
    }
    if (!this.keyTaken) {
      const c = cellCentre(this.harbor.key);
      if (Math.hypot(c.x - keeper.x, c.y - keeper.y) < 0.66) {
        this.keyTaken = true;
        this.hasKey = true;
        this.audio.key();
        this.burst(c.x, c.y, '#ffe9a8', 20, 2.4);
        this.showToast('Brass key in hand — the beacon gate will open now.', now);
      }
    }
  }

  updateWisps(dt, now) {
    const { cols, rows, walls } = this.harbor;
    for (const wisp of this.wisps) {
      if (!wisp.target) {
        const options = neighboursOf(cols, rows, walls, wisp.cell.x, wisp.cell.y);
        if (options.length === 0) continue;
        // Wisps prefer not to double straight back, but the fog decides.
        const forward = options.filter((c) => !(c.x === wisp.previous?.x && c.y === wisp.previous?.y));
        const next = pick(this.rng, forward.length ? forward : options);
        wisp.previous = wisp.cell;
        wisp.cell = next;
        wisp.target = cellCentre(next);
      }
      const toX = wisp.target.x - wisp.x;
      const toY = wisp.target.y - wisp.y;
      const dist = Math.hypot(toX, toY);
      const step = WISP_SPEED * wisp.drift * dt;
      if (dist <= step) {
        wisp.x = wisp.target.x;
        wisp.y = wisp.target.y;
        wisp.target = null;
      } else {
        wisp.x += (toX / dist) * step;
        wisp.y += (toY / dist) * step;
      }

      const keeper = this.keeper;
      if (now > this.invulnerableUntil && Math.hypot(wisp.x - keeper.x, wisp.y - keeper.y) < 0.58) {
        this.invulnerableUntil = now + 2.5;
        this.flashAt = now;
        this.penaltySeconds += 5;
        this.wispTouches++;
        this.audio.wispTouch();
        this.burst(keeper.x, keeper.y - 0.2, '#9fe8ff', 18, 2.6);
        this.showToast('A fog wisp stole 5 seconds of lamplight!', now);
        // The wisp spends itself and re-forms far away.
        const far = this.harbor.wispSpawns[0] ?? this.harbor.exit;
        Object.assign(wisp, this.spawnWisp(far));
      }
    }
  }

  updateParticles(dt) {
    for (const p of this.particles) {
      p.age += dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 2.4 * dt;
      p.vx *= 0.96;
    }
    this.particles = this.particles.filter((p) => p.age < p.life);
  }

  /** Bank the finished harbor into the run totals. */
  bankLevel() {
    this.totalTime += this.displayTime;
    this.totalSteps += this.steps;
    this.totalCoins += this.coinsCollected;
  }
}
