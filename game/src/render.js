// Canvas rendering for Fogharbor Keeper.
//
// Everything is drawn with shapes and gradients — no image assets — in a
// deep-navy / warm-lantern palette. The layout is a camera view of the
// maze on the left and a keeper's chart panel on the right: the panel's
// minimap only shows cells the lantern has charted, so it visibly fills
// in as the run progresses, next to the timer and counters.

import { cellCentre } from './world.js';
import { cellIndex } from './grid.js';
import { hash2 } from './rng.js';

const INK = '#e8e2d0';
const MUTED = '#9aa7c2';
const GOLD = '#ffcf5e';
const PANEL_WIDTH = 312;

export function computeLayout(width, height) {
  const panel = { x: width - PANEL_WIDTH, y: 0, w: PANEL_WIDTH, h: height };
  const view = { x: 0, y: 0, w: width - PANEL_WIDTH, h: height };
  const tile = Math.max(38, Math.min(62, Math.floor(Math.min(view.w / 16.5, view.h / 12.5))));
  return { width, height, panel, view, tile, buttons: [] };
}

export function formatTime(seconds) {
  const total = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  return `${minutes}:${String(rest).padStart(2, '0')}`;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.layout = computeLayout(1280, 720);
    this.camera = { x: 0, y: 0 };
  }

  resize(cssWidth, cssHeight, dpr) {
    this.canvas.width = Math.round(cssWidth * dpr);
    this.canvas.height = Math.round(cssHeight * dpr);
    this.dpr = dpr;
    this.layout = computeLayout(cssWidth, cssHeight);
  }

  /** World tile coords -> screen px, given the current camera. */
  toScreen(wx, wy) {
    const { view, tile } = this.layout;
    return {
      x: view.x + (wx - this.camera.x) * tile,
      y: view.y + (wy - this.camera.y) * tile,
    };
  }

  /** Screen px -> world tile coords (for click-to-walk). */
  toWorld(px, py) {
    const { view, tile } = this.layout;
    return {
      x: this.camera.x + (px - view.x) / tile,
      y: this.camera.y + (py - view.y) / tile,
    };
  }

  updateCamera(world, snap = false) {
    const { view, tile } = this.layout;
    const viewTilesX = view.w / tile;
    const viewTilesY = view.h / tile;
    const targetX = world.keeper.x - viewTilesX / 2;
    const targetY = world.keeper.y - viewTilesY / 2;
    const margin = 1.6; // let edge objectives breathe instead of clipping
    const maxX = Math.max(-margin, world.tiles.width - viewTilesX + margin);
    const maxY = Math.max(-margin, world.tiles.height - viewTilesY + margin);
    const clampedX = world.tiles.width <= viewTilesX ? (world.tiles.width - viewTilesX) / 2 : Math.min(maxX, Math.max(-margin, targetX));
    const clampedY = world.tiles.height <= viewTilesY ? (world.tiles.height - viewTilesY) / 2 : Math.min(maxY, Math.max(-margin, targetY));
    if (snap) {
      this.camera.x = clampedX;
      this.camera.y = clampedY;
    } else {
      this.camera.x += (clampedX - this.camera.x) * 0.12;
      this.camera.y += (clampedY - this.camera.y) * 0.12;
    }
  }

  draw(game, now) {
    const { ctx } = this;
    const { layout } = this;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    layout.buttons = [];
    this.drawBackdrop(now);
    this.drawMaze(game, now);
    this.drawPanel(game, now);
    if (game.state === 'title') this.drawTitle(game, now);
    if (game.state === 'clear') this.drawLevelClear(game, now);
    if (game.state === 'victory') this.drawVictory(game, now);
    if (game.state === 'paused') this.drawPaused(game);
    this.drawToast(game, now);
  }

  drawBackdrop(now) {
    const { ctx, layout } = this;
    const grad = ctx.createLinearGradient(0, 0, 0, layout.height);
    grad.addColorStop(0, '#0d1526');
    grad.addColorStop(0.6, '#0a1020');
    grad.addColorStop(1, '#070b16');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, layout.width, layout.height);
    // Slow fog banks behind everything.
    for (let i = 0; i < 7; i++) {
      const fx = ((hash2(i, 7, 3) * layout.width + now * (4 + i)) % (layout.width + 360)) - 180;
      const fy = hash2(i, 11, 5) * layout.height;
      const r = 130 + hash2(i, 13, 9) * 170;
      const fog = ctx.createRadialGradient(fx, fy, 0, fx, fy, r);
      fog.addColorStop(0, 'rgba(150,175,220,0.07)');
      fog.addColorStop(1, 'rgba(150,175,220,0)');
      ctx.fillStyle = fog;
      ctx.fillRect(fx - r, fy - r, r * 2, r * 2);
    }
  }

  // ---- the maze -------------------------------------------------------

  drawMaze(game, now) {
    const { ctx, layout } = this;
    const world = game.world;
    const { view, tile } = layout;
    ctx.save();
    ctx.beginPath();
    ctx.rect(view.x, view.y, view.w, view.h);
    ctx.clip();

    const minTx = Math.max(0, Math.floor(this.camera.x) - 1);
    const maxTx = Math.min(world.tiles.width - 1, Math.ceil(this.camera.x + view.w / tile) + 1);
    const minTy = Math.max(0, Math.floor(this.camera.y) - 1);
    const maxTy = Math.min(world.tiles.height - 1, Math.ceil(this.camera.y + view.h / tile) + 1);

    // Harbor water around the stonework.
    ctx.fillStyle = '#0e1a2e';
    ctx.fillRect(view.x, view.y, view.w, view.h);
    this.drawWaterSparkle(now, minTx, maxTx, minTy, maxTy);

    for (let ty = minTy; ty <= maxTy; ty++) {
      for (let tx = minTx; tx <= maxTx; tx++) {
        if (!world.isSolidTile(tx, ty)) this.drawFloorTile(tx, ty);
      }
    }
    this.drawRoute(world, now);
    this.drawCoins(world, now);
    for (let ty = minTy; ty <= maxTy; ty++) {
      for (let tx = minTx; tx <= maxTx; tx++) {
        if (world.isSolidTile(tx, ty)) this.drawWallTile(world, tx, ty);
      }
    }
    this.drawKey(world, now);
    this.drawExit(world, now);
    for (const wisp of world.wisps) this.drawWisp(wisp, now);
    this.drawKeeper(world, now);
    this.drawParticles(world);
    this.drawFog(game, now, minTx, maxTx, minTy, maxTy);
    this.drawBeaconGlow(world, now);
    this.drawObjectiveLabels(world, now);
    this.drawObjectiveChevron(game, now);

    // Wisp-touch flash.
    const flashAge = now - world.flashAt;
    if (flashAge >= 0 && flashAge < 0.45) {
      ctx.fillStyle = `rgba(140,220,255,${0.28 * (1 - flashAge / 0.45)})`;
      ctx.fillRect(view.x, view.y, view.w, view.h);
    }
    ctx.restore();

    // View frame.
    ctx.strokeStyle = 'rgba(255,207,94,0.16)';
    ctx.lineWidth = 1;
    ctx.strokeRect(view.x + 0.5, view.y + 0.5, view.w - 1, view.h - 1);
  }

  drawWaterSparkle(now, minTx, maxTx, minTy, maxTy) {
    const { ctx, layout } = this;
    ctx.strokeStyle = 'rgba(120,180,230,0.13)';
    ctx.lineWidth = 1.4;
    for (let ty = minTy; ty <= maxTy; ty++) {
      for (let tx = minTx; tx <= maxTx; tx++) {
        if (hash2(tx, ty, 21) < 0.72) continue;
        const p = this.toScreen(tx + 0.2 + hash2(tx, ty, 22) * 0.5, ty + 0.3 + hash2(tx, ty, 23) * 0.4);
        const w = layout.tile * (0.16 + 0.1 * Math.sin(now * 1.4 + tx * 1.7 + ty));
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x + w, p.y);
        ctx.stroke();
      }
    }
  }

  drawFloorTile(tx, ty) {
    const { ctx, layout } = this;
    const tile = layout.tile;
    const p = this.toScreen(tx, ty);
    const checker = (tx + ty) % 2 === 0;
    ctx.fillStyle = checker ? '#334662' : '#2d405c';
    ctx.fillRect(p.x, p.y, tile + 1, tile + 1);
    // Cobble seams.
    ctx.strokeStyle = 'rgba(10,16,30,0.35)';
    ctx.lineWidth = 1;
    ctx.strokeRect(p.x + 0.5, p.y + 0.5, tile - 1, tile - 1);
    const h = hash2(tx, ty, 31);
    if (h > 0.86) {
      // A puddle catching the lantern light.
      ctx.fillStyle = 'rgba(140,190,240,0.20)';
      ctx.beginPath();
      ctx.ellipse(p.x + tile * 0.5, p.y + tile * 0.58, tile * 0.3, tile * 0.13, 0, 0, Math.PI * 2);
      ctx.fill();
    } else if (h < 0.1) {
      ctx.fillStyle = 'rgba(255,230,170,0.06)';
      ctx.beginPath();
      ctx.ellipse(p.x + tile * (0.3 + h), p.y + tile * 0.4, tile * 0.18, tile * 0.08, 0.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  drawWallTile(world, tx, ty) {
    const { ctx, layout } = this;
    const tile = layout.tile;
    const p = this.toScreen(tx, ty);
    const floorBelow = !world.isSolidTile(tx, ty + 1);
    const floorAbove = !world.isSolidTile(tx, ty - 1);
    // Cast shadow onto the quay below.
    if (floorBelow) {
      ctx.fillStyle = 'rgba(4,8,18,0.45)';
      ctx.fillRect(p.x, p.y + tile - 2, tile + 1, tile * 0.22);
    }
    const shade = 0.9 + hash2(tx, ty, 41) * 0.2;
    const base = `rgb(${Math.round(76 * shade)},${Math.round(92 * shade)},${Math.round(120 * shade)})`;
    ctx.fillStyle = base;
    ctx.fillRect(p.x, p.y, tile + 1, tile + 1);
    // Brick courses.
    ctx.strokeStyle = 'rgba(12,20,36,0.5)';
    ctx.lineWidth = 1;
    const rows = 3;
    for (let r = 1; r < rows; r++) {
      const yy = p.y + (tile / rows) * r;
      ctx.beginPath();
      ctx.moveTo(p.x, yy);
      ctx.lineTo(p.x + tile, yy);
      ctx.stroke();
    }
    const offset = (ty % 2) * tile * 0.5 + hash2(tx, ty, 43) * 6;
    for (let r = 0; r < rows; r++) {
      const xx = p.x + ((offset + r * tile * 0.34) % tile);
      ctx.beginPath();
      ctx.moveTo(xx, p.y + (tile / rows) * r);
      ctx.lineTo(xx, p.y + (tile / rows) * (r + 1));
      ctx.stroke();
    }
    // Lit top edge where the wall meets open quay.
    if (floorAbove) {
      ctx.fillStyle = 'rgba(255,214,140,0.20)';
      ctx.fillRect(p.x, p.y, tile + 1, 3);
    }
    ctx.fillStyle = 'rgba(190,215,255,0.10)';
    ctx.fillRect(p.x, p.y, tile + 1, 2);
    // Moss and barnacle flecks.
    const moss = hash2(tx, ty, 47);
    if (moss > 0.62) {
      ctx.fillStyle = 'rgba(94,160,110,0.35)';
      for (let i = 0; i < 4; i++) {
        const mx = p.x + hash2(tx, ty, 50 + i) * tile;
        const my = p.y + tile * (0.55 + hash2(tx, ty, 60 + i) * 0.4);
        ctx.beginPath();
        ctx.arc(mx, my, 2 + hash2(tx, ty, 70 + i) * 3.4, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  drawRoute(world, now) {
    if (world.route.length === 0) return;
    const { ctx } = this;
    ctx.fillStyle = 'rgba(255,207,94,0.85)';
    const points = [{ x: world.keeper.x, y: world.keeper.y }, ...world.route];
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i];
      const b = points[i + 1];
      const dist = Math.hypot(b.x - a.x, b.y - a.y);
      const dots = Math.max(1, Math.floor(dist / 0.42));
      for (let d = 1; d <= dots; d++) {
        const t = d / (dots + 0.5);
        const p = this.toScreen(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t);
        const pulse = 2.6 + Math.sin(now * 6 - (i + t) * 2) * 0.8;
        ctx.beginPath();
        ctx.arc(p.x, p.y, pulse, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    const end = this.toScreen(world.route[world.route.length - 1].x, world.route[world.route.length - 1].y);
    ctx.strokeStyle = GOLD;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(end.x, end.y, 9 + Math.sin(now * 5) * 1.6, 0, Math.PI * 2);
    ctx.stroke();
  }

  drawCoins(world, now) {
    const { ctx, layout } = this;
    for (const coin of world.coins) {
      if (coin.taken) continue;
      const c = cellCentre(coin.cell);
      if (!this.cellExplored(world, coin.cell)) continue;
      const bob = Math.sin(now * 2.6 + coin.phase) * layout.tile * 0.05;
      const p = this.toScreen(c.x, c.y);
      const r = layout.tile * 0.17;
      const glow = ctx.createRadialGradient(p.x, p.y + bob, 0, p.x, p.y + bob, r * 2.6);
      glow.addColorStop(0, 'rgba(255,190,70,0.5)');
      glow.addColorStop(1, 'rgba(255,190,70,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(p.x - r * 2.6, p.y + bob - r * 2.6, r * 5.2, r * 5.2);
      ctx.fillStyle = '#ffcf5e';
      ctx.strokeStyle = '#b97e1e';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y + bob, r * Math.abs(Math.cos(now * 3 + coin.phase)) * 0.7 + r * 0.3, r, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fff3cf';
      ctx.beginPath();
      ctx.arc(p.x - r * 0.25, p.y + bob - r * 0.3, r * 0.22, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  cellExplored(world, cell) {
    return world.explored[cellIndex(world.harbor.cols, cell.x, cell.y)] === 1;
  }

  drawKey(world, now) {
    if (world.keyTaken || !this.cellExplored(world, world.harbor.key)) return;
    const { ctx, layout } = this;
    const c = cellCentre(world.harbor.key);
    const p = this.toScreen(c.x, c.y);
    const bob = Math.sin(now * 2.2) * layout.tile * 0.07;
    const s = layout.tile / 56;
    const glow = ctx.createRadialGradient(p.x, p.y + bob, 0, p.x, p.y + bob, 44 * s);
    glow.addColorStop(0, 'rgba(255,220,130,0.55)');
    glow.addColorStop(1, 'rgba(255,220,130,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(p.x - 44 * s, p.y + bob - 44 * s, 88 * s, 88 * s);
    ctx.save();
    ctx.translate(p.x, p.y + bob);
    ctx.rotate(-0.5 + Math.sin(now * 1.8) * 0.12);
    ctx.strokeStyle = '#ffd98a';
    ctx.lineWidth = 5 * s;
    ctx.beginPath();
    ctx.arc(-10 * s, 0, 8 * s, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-2 * s, 0);
    ctx.lineTo(18 * s, 0);
    ctx.moveTo(12 * s, 0);
    ctx.lineTo(12 * s, 8 * s);
    ctx.moveTo(18 * s, 0);
    ctx.lineTo(18 * s, 10 * s);
    ctx.stroke();
    ctx.restore();
  }

  drawExit(world, now) {
    const { ctx, layout } = this;
    const tile = layout.tile;
    const c = cellCentre(world.harbor.exit);
    const p = this.toScreen(c.x, c.y);
    const explored = this.cellExplored(world, world.harbor.exit);
    if (!explored) return; // the beacon glow above the fog marks it instead

    // Golden landing pad.
    ctx.fillStyle = 'rgba(255,190,80,0.20)';
    ctx.beginPath();
    ctx.ellipse(p.x, p.y + tile * 0.34, tile * 0.72, tile * 0.3, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,207,94,0.75)';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ctx.ellipse(p.x, p.y + tile * 0.34, tile * 0.72, tile * 0.3, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // The little lighthouse itself.
    const s = tile / 56;
    const baseY = p.y + tile * 0.42;
    ctx.fillStyle = 'rgba(4,8,18,0.5)';
    ctx.beginPath();
    ctx.ellipse(p.x, baseY + 4 * s, 20 * s, 6 * s, 0, 0, Math.PI * 2);
    ctx.fill();
    const towerH = 54 * s;
    for (let i = 0; i < 4; i++) {
      const t0 = i / 4;
      const t1 = (i + 1) / 4;
      const w0 = (17 - t0 * 6) * s;
      const w1 = (17 - t1 * 6) * s;
      ctx.fillStyle = i % 2 === 0 ? '#e8e2d0' : '#c74b43';
      ctx.beginPath();
      ctx.moveTo(p.x - w0, baseY - towerH * t0);
      ctx.lineTo(p.x + w0, baseY - towerH * t0);
      ctx.lineTo(p.x + w1, baseY - towerH * t1);
      ctx.lineTo(p.x - w1, baseY - towerH * t1);
      ctx.closePath();
      ctx.fill();
    }
    // Lamp room and rotating beam.
    const lampY = baseY - towerH - 8 * s;
    const beamAngle = now * 0.9;
    for (const dir of [beamAngle, beamAngle + Math.PI]) {
      const beam = ctx.createLinearGradient(p.x, lampY, p.x + Math.cos(dir) * tile * 4.4, lampY + Math.sin(dir) * tile * 1.1);
      beam.addColorStop(0, 'rgba(255,230,160,0.34)');
      beam.addColorStop(1, 'rgba(255,230,160,0)');
      ctx.fillStyle = beam;
      ctx.beginPath();
      ctx.moveTo(p.x, lampY);
      ctx.lineTo(p.x + Math.cos(dir - 0.13) * tile * 4.4, lampY + Math.sin(dir - 0.13) * tile * 1.1);
      ctx.lineTo(p.x + Math.cos(dir + 0.13) * tile * 4.4, lampY + Math.sin(dir + 0.13) * tile * 1.1);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = '#2b3550';
    ctx.fillRect(p.x - 11 * s, lampY - 8 * s, 22 * s, 16 * s);
    ctx.fillStyle = '#ffe9a8';
    ctx.beginPath();
    ctx.arc(p.x, lampY, 6.5 * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#c74b43';
    ctx.beginPath();
    ctx.moveTo(p.x - 14 * s, lampY - 8 * s);
    ctx.lineTo(p.x, lampY - 20 * s);
    ctx.lineTo(p.x + 14 * s, lampY - 8 * s);
    ctx.closePath();
    ctx.fill();

    // Gate bars while the key is missing.
    if (!world.hasKey) {
      ctx.strokeStyle = 'rgba(30,38,58,0.95)';
      ctx.lineWidth = 4 * s;
      for (let i = -2; i <= 2; i++) {
        ctx.beginPath();
        ctx.moveTo(p.x + i * 11 * s, baseY + 6 * s);
        ctx.lineTo(p.x + i * 11 * s, baseY - 34 * s);
        ctx.stroke();
      }
      ctx.lineWidth = 3 * s;
      ctx.beginPath();
      ctx.moveTo(p.x - 27 * s, baseY - 30 * s);
      ctx.lineTo(p.x + 27 * s, baseY - 30 * s);
      ctx.stroke();
      // Padlock.
      ctx.fillStyle = '#ffd98a';
      roundRect(ctx, p.x - 7 * s, baseY - 24 * s, 14 * s, 12 * s, 3 * s);
      ctx.fill();
      ctx.strokeStyle = '#ffd98a';
      ctx.lineWidth = 3 * s;
      ctx.beginPath();
      ctx.arc(p.x, baseY - 24 * s, 5 * s, Math.PI, 0);
      ctx.stroke();
    }
  }

  labelPill(cx, cy, text, colour) {
    const { ctx } = this;
    ctx.font = '700 11px system-ui, sans-serif';
    const w = ctx.measureText(text).width + 16;
    ctx.fillStyle = 'rgba(8,12,24,0.82)';
    roundRect(ctx, cx - w / 2, cy - 10, w, 20, 10);
    ctx.fill();
    ctx.strokeStyle = colour;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = colour;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, cx, cy + 0.5);
  }

  drawWisp(wisp, now) {
    const { ctx, layout } = this;
    const p = this.toScreen(wisp.x, wisp.y + Math.sin(now * 2.4 + wisp.phase) * 0.08);
    const r = layout.tile * 0.34;
    const glow = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r * 2.4);
    glow.addColorStop(0, 'rgba(140,225,255,0.5)');
    glow.addColorStop(1, 'rgba(140,225,255,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(p.x - r * 2.4, p.y - r * 2.4, r * 4.8, r * 4.8);
    ctx.fillStyle = 'rgba(205,242,255,0.92)';
    ctx.beginPath();
    ctx.arc(p.x, p.y - r * 0.25, r * 0.72, Math.PI, 0);
    const waves = 4;
    for (let i = 0; i <= waves; i++) {
      const x = p.x + r * 0.72 - (i / waves) * r * 1.44;
      const y = p.y + r * 0.75 + Math.sin(now * 7 + wisp.phase + i * 1.6) * r * 0.16;
      ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#12314a';
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(p.x + side * r * 0.26, p.y - r * 0.3, r * 0.11, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.beginPath();
    ctx.ellipse(p.x, p.y + r * 0.02, r * 0.12, r * 0.17, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  drawKeeper(world, now) {
    const { ctx, layout } = this;
    const keeper = world.keeper;
    const p = this.toScreen(keeper.x, keeper.y);
    const s = layout.tile / 56;
    const bob = keeper.moving ? Math.abs(Math.sin(keeper.walkPhase)) * 3.2 * s : Math.sin(now * 2) * 1.1 * s;
    const invulnerable = now < world.invulnerableUntil && Math.floor(now * 10) % 2 === 0;

    ctx.save();
    if (invulnerable) ctx.globalAlpha = 0.45;
    // Lantern halo.
    const halo = ctx.createRadialGradient(p.x, p.y - 14 * s, 0, p.x, p.y - 14 * s, layout.tile * 2.5);
    halo.addColorStop(0, 'rgba(255,196,92,0.30)');
    halo.addColorStop(0.55, 'rgba(255,170,70,0.10)');
    halo.addColorStop(1, 'rgba(255,170,70,0)');
    ctx.fillStyle = halo;
    ctx.fillRect(p.x - layout.tile * 2.5, p.y - 14 * s - layout.tile * 2.5, layout.tile * 5, layout.tile * 5);
    // Shadow.
    ctx.fillStyle = 'rgba(4,8,18,0.55)';
    ctx.beginPath();
    ctx.ellipse(p.x, p.y + 17 * s, 15 * s, 5.5 * s, 0, 0, Math.PI * 2);
    ctx.fill();

    const baseY = p.y + 16 * s - bob;
    // Boots.
    ctx.fillStyle = '#26304a';
    const stride = keeper.moving ? Math.sin(keeper.walkPhase) * 6 * s : 0;
    roundRect(ctx, p.x - 10 * s + stride, baseY - 6 * s, 8 * s, 7 * s, 3 * s);
    ctx.fill();
    roundRect(ctx, p.x + 2 * s - stride, baseY - 6 * s, 8 * s, 7 * s, 3 * s);
    ctx.fill();
    // Yellow oilskin coat.
    const coat = ctx.createLinearGradient(p.x, baseY - 34 * s, p.x, baseY);
    coat.addColorStop(0, '#ffc93e');
    coat.addColorStop(1, '#e89b1c');
    ctx.fillStyle = coat;
    ctx.beginPath();
    ctx.moveTo(p.x - 9 * s, baseY - 33 * s);
    ctx.quadraticCurveTo(p.x, baseY - 38 * s, p.x + 9 * s, baseY - 33 * s);
    ctx.lineTo(p.x + 13 * s, baseY - 4 * s);
    ctx.quadraticCurveTo(p.x, baseY, p.x - 13 * s, baseY - 4 * s);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(146,90,10,0.65)';
    ctx.lineWidth = 1.6 * s;
    ctx.beginPath();
    ctx.moveTo(p.x, baseY - 34 * s);
    ctx.lineTo(p.x, baseY - 5 * s);
    ctx.stroke();
    // Red scarf.
    ctx.fillStyle = '#c74b43';
    roundRect(ctx, p.x - 8 * s, baseY - 37 * s, 16 * s, 6 * s, 3 * s);
    ctx.fill();
    const scarfTail = Math.sin(now * 3.1) * 2.4 * s;
    ctx.beginPath();
    ctx.moveTo(p.x - keeper.facing * 6 * s, baseY - 33 * s);
    ctx.lineTo(p.x - keeper.facing * (13 * s + scarfTail), baseY - 24 * s);
    ctx.lineTo(p.x - keeper.facing * 5 * s, baseY - 25 * s);
    ctx.closePath();
    ctx.fill();
    // Head and sou'wester hat.
    ctx.fillStyle = '#f2c49b';
    ctx.beginPath();
    ctx.arc(p.x, baseY - 44 * s, 8.5 * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#5a4632';
    ctx.beginPath();
    ctx.arc(p.x - 3 * s, baseY - 44 * s, 1.3 * s, 0, Math.PI * 2);
    ctx.arc(p.x + 3.4 * s, baseY - 44 * s, 1.3 * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#8a5a3b';
    ctx.lineWidth = 1.4 * s;
    ctx.beginPath();
    ctx.arc(p.x + 0.2 * s, baseY - 40.5 * s, 3 * s, 0.25, Math.PI - 0.6);
    ctx.stroke();
    ctx.fillStyle = '#f5b921';
    ctx.beginPath();
    ctx.ellipse(p.x, baseY - 50 * s, 13.5 * s, 4.6 * s, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(p.x, baseY - 50 * s, 8 * s, Math.PI, 0);
    ctx.fill();
    ctx.fillStyle = '#c74b43';
    ctx.fillRect(p.x - 8 * s, baseY - 52.5 * s, 16 * s, 3 * s);

    // Swinging lantern in the leading hand.
    const swing = keeper.moving ? Math.sin(keeper.walkPhase) * 0.35 : Math.sin(now * 1.7) * 0.14;
    const handX = p.x + keeper.facing * 13 * s;
    const handY = baseY - 22 * s;
    const lanternX = handX + Math.sin(swing) * 9 * s + keeper.facing * 3 * s;
    const lanternY = handY + Math.cos(swing) * 11 * s;
    ctx.strokeStyle = '#e89b1c';
    ctx.lineWidth = 5 * s;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(p.x + keeper.facing * 8 * s, baseY - 30 * s);
    ctx.lineTo(handX, handY);
    ctx.stroke();
    ctx.strokeStyle = '#3a2c14';
    ctx.lineWidth = 1.8 * s;
    ctx.beginPath();
    ctx.moveTo(handX, handY);
    ctx.lineTo(lanternX, lanternY - 7 * s);
    ctx.stroke();
    const lampGlow = ctx.createRadialGradient(lanternX, lanternY, 0, lanternX, lanternY, 30 * s);
    lampGlow.addColorStop(0, 'rgba(255,226,150,0.95)');
    lampGlow.addColorStop(1, 'rgba(255,190,80,0)');
    ctx.fillStyle = lampGlow;
    ctx.fillRect(lanternX - 30 * s, lanternY - 30 * s, 60 * s, 60 * s);
    ctx.fillStyle = '#2b2113';
    roundRect(ctx, lanternX - 6 * s, lanternY - 8 * s, 12 * s, 15 * s, 3 * s);
    ctx.fill();
    ctx.fillStyle = '#ffe9a8';
    roundRect(ctx, lanternX - 4 * s, lanternY - 5 * s, 8 * s, 9 * s, 2 * s);
    ctx.fill();
    ctx.restore();
  }

  drawParticles(world) {
    const { ctx } = this;
    for (const particle of world.particles) {
      const p = this.toScreen(particle.x, particle.y);
      ctx.globalAlpha = Math.max(0, 1 - particle.age / particle.life);
      ctx.fillStyle = particle.colour;
      ctx.beginPath();
      ctx.arc(p.x, p.y, particle.size * this.layout.tile, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  /** Fog: charted cells stay dimly readable, the rest is drowned in mist. */
  drawFog(game, now, minTx, maxTx, minTy, maxTy) {
    const { ctx, layout } = this;
    const world = game.world;
    const tile = layout.tile;
    for (let ty = minTy; ty <= maxTy; ty++) {
      for (let tx = minTx; tx <= maxTx; tx++) {
        const cellX = Math.floor((tx - 0.5) / 2);
        const cellY = Math.floor((ty - 0.5) / 2);
        const inGrid = cellX >= 0 && cellY >= 0 && cellX < world.harbor.cols && cellY < world.harbor.rows;
        const explored = inGrid && world.explored[cellIndex(world.harbor.cols, cellX, cellY)] === 1;
        const dist = Math.hypot(tx + 0.5 - world.keeper.x, ty + 0.5 - world.keeper.y);
        let alpha;
        if (dist < 3.4) alpha = 0;
        else if (explored) alpha = Math.min(0.30, (dist - 3.4) * 0.08);
        else alpha = Math.min(0.88, 0.48 + (dist - 3.4) * 0.14);
        if (alpha <= 0.01) continue;
        const p = this.toScreen(tx, ty);
        ctx.fillStyle = `rgba(13,20,38,${alpha})`;
        ctx.fillRect(p.x - 1, p.y - 1, tile + 2, tile + 2);
      }
    }
    // Lantern falloff and drifting mist wisps over the view.
    const keeperP = this.toScreen(world.keeper.x, world.keeper.y);
    const falloff = ctx.createRadialGradient(keeperP.x, keeperP.y, tile * 2.2, keeperP.x, keeperP.y, tile * 8.5);
    falloff.addColorStop(0, 'rgba(10,16,32,0)');
    falloff.addColorStop(1, 'rgba(10,16,32,0.30)');
    ctx.fillStyle = falloff;
    ctx.fillRect(layout.view.x, layout.view.y, layout.view.w, layout.view.h);
    for (let i = 0; i < 6; i++) {
      const fx = layout.view.x + ((hash2(i, 91, 3) * layout.view.w + now * (9 + i * 2)) % (layout.view.w + 300)) - 150;
      const fy = layout.view.y + hash2(i, 97, 5) * layout.view.h;
      const r = 90 + hash2(i, 101, 7) * 130;
      const mist = ctx.createRadialGradient(fx, fy, 0, fx, fy, r);
      mist.addColorStop(0, 'rgba(170,195,235,0.10)');
      mist.addColorStop(1, 'rgba(170,195,235,0)');
      ctx.fillStyle = mist;
      ctx.fillRect(fx - r, fy - r, r * 2, r * 2);
    }
  }

  /** The beacon's light column pierces the fog so the way out is marked. */
  drawBeaconGlow(world, now) {
    const { ctx, layout } = this;
    const c = cellCentre(world.harbor.exit);
    const p = this.toScreen(c.x, c.y);
    if (p.x < layout.view.x - 120 || p.x > layout.view.x + layout.view.w + 120) return;
    const pulse = 0.75 + Math.sin(now * 2.2) * 0.25;
    const column = ctx.createLinearGradient(0, p.y - layout.tile * 4.6, 0, p.y);
    column.addColorStop(0, 'rgba(255,220,140,0)');
    column.addColorStop(1, `rgba(255,220,140,${0.20 * pulse})`);
    ctx.fillStyle = column;
    ctx.beginPath();
    ctx.moveTo(p.x - layout.tile * 0.16, p.y);
    ctx.lineTo(p.x - layout.tile * 0.5, p.y - layout.tile * 4.6);
    ctx.lineTo(p.x + layout.tile * 0.5, p.y - layout.tile * 4.6);
    ctx.lineTo(p.x + layout.tile * 0.16, p.y);
    ctx.closePath();
    ctx.fill();
    const glow = ctx.createRadialGradient(p.x, p.y - layout.tile * 0.7, 0, p.x, p.y - layout.tile * 0.7, layout.tile * 1.7);
    glow.addColorStop(0, `rgba(255,230,165,${0.5 * pulse})`);
    glow.addColorStop(1, 'rgba(255,230,165,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(p.x - layout.tile * 1.7, p.y - layout.tile * 2.4, layout.tile * 3.4, layout.tile * 3.4);
    if (!this.cellExplored(world, world.harbor.exit)) {
      this.labelPill(p.x, p.y - layout.tile * 1.55, 'EXIT', GOLD);
    }
  }

  /** Objective labels render above the fog so they always read clearly. */
  drawObjectiveLabels(world, now) {
    const { layout } = this;
    if (!world.keyTaken && this.cellExplored(world, world.harbor.key)) {
      const c = cellCentre(world.harbor.key);
      const p = this.toScreen(c.x, c.y);
      const bob = Math.sin(now * 2.2) * layout.tile * 0.07;
      this.labelPill(p.x, p.y - layout.tile * 0.62 + bob, 'BRASS KEY', '#ffd98a');
    }
    if (this.cellExplored(world, world.harbor.exit)) {
      const c = cellCentre(world.harbor.exit);
      const p = this.toScreen(c.x, c.y);
      this.labelPill(p.x, p.y - layout.tile * 1.72, world.hasKey ? 'EXIT — OPEN' : 'EXIT', GOLD);
    }
  }

  /** A small chevron orbiting the keeper points at the current objective. */
  drawObjectiveChevron(game, now) {
    if (game.state !== 'playing') return;
    const { ctx, layout } = this;
    const world = game.world;
    const target = cellCentre(world.hasKey ? world.harbor.exit : world.harbor.key);
    const angle = Math.atan2(target.y - world.keeper.y, target.x - world.keeper.x);
    const dist = Math.hypot(target.x - world.keeper.x, target.y - world.keeper.y);
    if (dist < 2.2) return;
    const p = this.toScreen(world.keeper.x, world.keeper.y);
    const orbit = layout.tile * 0.95 + Math.sin(now * 3) * 3;
    const cx = p.x + Math.cos(angle) * orbit;
    const cy = p.y - layout.tile * 0.25 + Math.sin(angle) * orbit;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle);
    ctx.fillStyle = world.hasKey ? GOLD : '#ffd98a';
    ctx.beginPath();
    ctx.moveTo(9, 0);
    ctx.lineTo(-6, -6);
    ctx.lineTo(-3, 0);
    ctx.lineTo(-6, 6);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // ---- the chart panel ------------------------------------------------

  drawPanel(game, now) {
    const { ctx, layout } = this;
    const world = game.world;
    const { panel } = layout;
    const grad = ctx.createLinearGradient(panel.x, 0, panel.x + panel.w, 0);
    grad.addColorStop(0, '#141d33');
    grad.addColorStop(1, '#0e1526');
    ctx.fillStyle = grad;
    ctx.fillRect(panel.x, panel.y, panel.w, panel.h);
    ctx.strokeStyle = 'rgba(255,207,94,0.25)';
    ctx.beginPath();
    ctx.moveTo(panel.x + 0.5, 0);
    ctx.lineTo(panel.x + 0.5, panel.h);
    ctx.stroke();

    const x = panel.x + 20;
    const w = panel.w - 40;
    let y = 24;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = GOLD;
    ctx.font = '700 12px system-ui, sans-serif';
    ctx.fillText('F O G H A R B O R   K E E P E R', x, y);
    y += 30;
    ctx.fillStyle = INK;
    ctx.font = '700 24px Georgia, serif';
    ctx.fillText(world.spec.name, x, y);
    y += 20;
    ctx.fillStyle = MUTED;
    ctx.font = '13px system-ui, sans-serif';
    ctx.fillText(`Harbor ${world.level} of 5 · seed ${world.baseSeed}`, x, y);

    // Timer and counters.
    y += 18;
    this.statCard(x, y, w * 0.48, 'TIME', formatTime(world.displayTime), world.penaltySeconds > 0 ? `+${world.penaltySeconds}s wisp tax` : 'lamplight burning');
    this.statCard(x + w * 0.52, y, w * 0.48, 'STEPS', String(world.steps), 'cells walked');
    y += 74;
    this.statCard(x, y, w * 0.48, 'EMBER COINS', `${world.coinsCollected} / ${world.coins.length}`, 'side-quay treasure');
    this.statCard(x + w * 0.52, y, w * 0.48, 'BRASS KEY', world.hasKey ? 'IN HAND' : 'MISSING', world.hasKey ? 'gate will open' : 'find it in the fog');
    y += 74;

    // Objective checklist.
    ctx.fillStyle = 'rgba(255,255,255,0.045)';
    roundRect(ctx, x, y, w, 58, 10);
    ctx.fill();
    this.objectiveLine(x + 14, y + 23, world.hasKey, 'Find the brass key');
    this.objectiveLine(x + 14, y + 45, world.gateOpen, 'Reach the lighthouse EXIT');
    y += 72;

    // Minimap.
    ctx.fillStyle = MUTED;
    ctx.font = '700 11px system-ui, sans-serif';
    ctx.fillText('HARBOR MAP — FILLS AS YOU GO', x, y);
    ctx.textAlign = 'right';
    ctx.fillStyle = GOLD;
    ctx.fillText(`${Math.round(world.exploredRatio * 100)}% charted`, x + w, y);
    ctx.textAlign = 'left';
    y += 10;
    const mapH = this.drawMinimap(game, x, y, w, now);
    y += mapH + 14;

    // Legend.
    ctx.font = '12px system-ui, sans-serif';
    const legend = [
      ['#fff3cf', 'you'],
      ['#ffe9a8', 'key'],
      ['#ffcf5e', 'EXIT beacon'],
      ['#9fe8ff', 'fog wisp (+5s)'],
    ];
    let lx = x;
    for (const [colour, text] of legend) {
      ctx.fillStyle = colour;
      ctx.beginPath();
      ctx.arc(lx + 4, y - 4, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = MUTED;
      ctx.fillText(text, lx + 13, y);
      lx += 13 + ctx.measureText(text).width + 14;
      if (lx > x + w - 70) {
        lx = x;
        y += 18;
      }
    }
    y += 26;

    // Tonight's progress: five beacon pips and the running totals.
    ctx.fillStyle = MUTED;
    ctx.font = '700 11px system-ui, sans-serif';
    ctx.fillText('TONIGHT’S BEACONS', x, y);
    y += 16;
    for (let i = 1; i <= 5; i++) {
      const px = x + (i - 1) * 34;
      const lit = i < world.level || (i === world.level && world.gateOpen);
      const current = i === world.level && !lit;
      ctx.fillStyle = lit ? GOLD : current ? 'rgba(255,207,94,0.35)' : 'rgba(255,255,255,0.10)';
      ctx.beginPath();
      ctx.arc(px + 9, y, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = lit ? '#241703' : MUTED;
      ctx.font = '700 10px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(String(i), px + 9, y + 3.5);
      ctx.textAlign = 'left';
      if (i < 5) {
        ctx.strokeStyle = 'rgba(255,207,94,0.25)';
        ctx.beginPath();
        ctx.moveTo(px + 19, y);
        ctx.lineTo(px + 32, y);
        ctx.stroke();
      }
    }
    ctx.fillStyle = MUTED;
    ctx.font = '11px system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(`total ${formatTime(world.totalTime + world.displayTime)} · ${world.totalCoins + world.coinsCollected} coins`, x + w, y + 4);
    ctx.textAlign = 'left';

    // Buttons + controls, pinned near the bottom.
    const buttonY = panel.h - 96;
    this.button('restart', x, buttonY, w * 0.48, 36, '↻  New night', false);
    this.button('sound', x + w * 0.52, buttonY, w * 0.48, 36, game.audio.muted ? 'Sound: off' : 'Sound: on', false);
    ctx.fillStyle = MUTED;
    ctx.font = '12px system-ui, sans-serif';
    ctx.fillText('WASD / arrows — walk · Click — chart a route', x, panel.h - 38);
    ctx.fillText('P pause · M mute · R restart harbor', x, panel.h - 18);
  }

  statCard(x, y, w, label, value, sub) {
    const { ctx } = this;
    ctx.fillStyle = 'rgba(255,255,255,0.045)';
    roundRect(ctx, x, y, w, 62, 10);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,207,94,0.14)';
    ctx.stroke();
    ctx.fillStyle = MUTED;
    ctx.font = '700 10px system-ui, sans-serif';
    ctx.fillText(label, x + 12, y + 18);
    ctx.fillStyle = INK;
    ctx.font = '700 24px system-ui, sans-serif';
    ctx.fillText(value, x + 12, y + 44);
    ctx.fillStyle = MUTED;
    ctx.font = '11px system-ui, sans-serif';
    ctx.fillText(sub, x + 12, y + 58);
  }

  objectiveLine(x, y, done, text) {
    const { ctx } = this;
    ctx.strokeStyle = done ? '#8fe3a8' : MUTED;
    ctx.lineWidth = 1.6;
    roundRect(ctx, x, y - 11, 14, 14, 4);
    ctx.stroke();
    if (done) {
      ctx.strokeStyle = '#8fe3a8';
      ctx.beginPath();
      ctx.moveTo(x + 3, y - 4);
      ctx.lineTo(x + 6, y - 1);
      ctx.lineTo(x + 11, y - 9);
      ctx.stroke();
    }
    ctx.fillStyle = done ? '#8fe3a8' : INK;
    ctx.font = '14px system-ui, sans-serif';
    ctx.fillText(text, x + 22, y + 1);
  }

  drawMinimap(game, x, y, w, now) {
    const { ctx } = this;
    const world = game.world;
    const { cols, rows, walls } = world.harbor;
    const cell = Math.min(w / cols, 190 / rows);
    const mapW = cell * cols;
    const mapH = cell * rows;
    const ox = x + (w - mapW) / 2;

    ctx.fillStyle = '#0a1120';
    roundRect(ctx, ox - 6, y - 6, mapW + 12, mapH + 12, 10);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,207,94,0.22)';
    ctx.stroke();

    for (let cy = 0; cy < rows; cy++) {
      for (let cx = 0; cx < cols; cx++) {
        const px = ox + cx * cell;
        const py = y + cy * cell;
        const explored = world.explored[cellIndex(cols, cx, cy)] === 1;
        ctx.fillStyle = explored ? '#2c3d5c' : '#101a2e';
        ctx.fillRect(px, py, cell, cell);
        if (!explored) {
          if (hash2(cx, cy, 111) > 0.8) {
            ctx.fillStyle = 'rgba(150,175,220,0.10)';
            ctx.beginPath();
            ctx.arc(px + cell / 2, py + cell / 2, cell * 0.32, 0, Math.PI * 2);
            ctx.fill();
          }
          continue;
        }
        // Walls of charted cells, drawn as pale stone edges.
        const wallBits = walls[cellIndex(cols, cx, cy)];
        ctx.strokeStyle = '#8fa5c9';
        ctx.lineWidth = Math.max(1.6, cell * 0.16);
        ctx.beginPath();
        if (wallBits & 1) { ctx.moveTo(px, py); ctx.lineTo(px + cell, py); }
        if (wallBits & 2) { ctx.moveTo(px + cell, py); ctx.lineTo(px + cell, py + cell); }
        if (wallBits & 4) { ctx.moveTo(px, py + cell); ctx.lineTo(px + cell, py + cell); }
        if (wallBits & 8) { ctx.moveTo(px, py); ctx.lineTo(px, py + cell); }
        ctx.stroke();
      }
    }

    const dot = (cellPos, colour, r) => {
      ctx.fillStyle = colour;
      ctx.beginPath();
      ctx.arc(ox + (cellPos.x + 0.5) * cell, y + (cellPos.y + 0.5) * cell, r, 0, Math.PI * 2);
      ctx.fill();
    };
    for (const coin of world.coins) {
      if (!coin.taken && this.cellExplored(world, coin.cell)) dot(coin.cell, 'rgba(255,207,94,0.8)', Math.max(1.6, cell * 0.11));
    }
    if (!world.keyTaken && this.cellExplored(world, world.harbor.key)) {
      dot(world.harbor.key, '#ffe9a8', Math.max(2.6, cell * 0.2));
    }
    // The beacon is always marked: its light is known even through fog.
    const exit = world.harbor.exit;
    const ex = ox + (exit.x + 0.5) * cell;
    const ey = y + (exit.y + 0.5) * cell;
    const pulse = 1 + Math.sin(now * 3.2) * 0.18;
    ctx.fillStyle = GOLD;
    ctx.save();
    ctx.translate(ex, ey);
    ctx.scale(pulse, pulse);
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const angle = (i / 10) * Math.PI * 2 - Math.PI / 2;
      const r = i % 2 === 0 ? Math.max(5, cell * 0.42) : Math.max(2.2, cell * 0.18);
      const sx = Math.cos(angle) * r;
      const sy = Math.sin(angle) * r;
      if (i === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    ctx.fillStyle = GOLD;
    ctx.font = '700 9px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('EXIT', ex, ey - y < cell * 1.1 ? ey + Math.max(14, cell * 0.85) : ey - Math.max(8, cell * 0.55));
    ctx.textAlign = 'left';

    // Keeper marker with a soft ring.
    const keeperCell = {
      x: (world.keeper.x - 1.5) / 2,
      y: (world.keeper.y - 1.5) / 2,
    };
    const kx = ox + (keeperCell.x + 0.5) * cell;
    const ky = y + (keeperCell.y + 0.5) * cell;
    ctx.strokeStyle = 'rgba(255,207,94,0.8)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(kx, ky, Math.max(5, cell * 0.4) + Math.sin(now * 4) * 1.2, 0, Math.PI * 2);
    ctx.stroke();
    dot({ x: keeperCell.x, y: keeperCell.y }, '#fff3cf', Math.max(2.8, cell * 0.22));
    return mapH + 12;
  }

  button(id, x, y, w, h, text, primary) {
    const { ctx, layout } = this;
    layout.buttons.push({ id, x, y, w, h });
    ctx.fillStyle = primary ? '#e8a41c' : 'rgba(255,255,255,0.07)';
    roundRect(ctx, x, y, w, h, 10);
    ctx.fill();
    if (!primary) {
      ctx.strokeStyle = 'rgba(255,207,94,0.3)';
      ctx.stroke();
    }
    ctx.fillStyle = primary ? '#241703' : INK;
    ctx.font = '700 15px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x + w / 2, y + h / 2 + 1);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
  }

  // ---- overlays -------------------------------------------------------

  overlayCard(width, height) {
    const { ctx, layout } = this;
    ctx.fillStyle = 'rgba(5,9,20,0.62)';
    ctx.fillRect(0, 0, layout.view.w, layout.height);
    const x = (layout.view.w - width) / 2;
    const y = (layout.height - height) / 2;
    const grad = ctx.createLinearGradient(x, y, x, y + height);
    grad.addColorStop(0, 'rgba(24,34,58,0.97)');
    grad.addColorStop(1, 'rgba(13,20,38,0.97)');
    ctx.fillStyle = grad;
    roundRect(ctx, x, y, width, height, 18);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,207,94,0.45)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    return { x, y, w: width, h: height };
  }

  drawTitle(game, now) {
    const { ctx } = this;
    const card = this.overlayCard(560, 470);
    const cx = card.x + card.w / 2;
    let y = card.y + 64;
    ctx.textAlign = 'center';
    ctx.fillStyle = GOLD;
    ctx.font = '700 13px system-ui, sans-serif';
    ctx.fillText('T H E   F O G   I S   C O M I N G   I N', cx, y);
    y += 52;
    ctx.fillStyle = INK;
    ctx.font = '700 46px Georgia, serif';
    ctx.fillText('Fogharbor Keeper', cx, y);
    y += 34;
    ctx.fillStyle = MUTED;
    ctx.font = '16px system-ui, sans-serif';
    ctx.fillText('Five harbors. One lantern. A brass key lost in the fog', cx, y);
    y += 24;
    ctx.fillText('of each — and a lighthouse gate that will not open without it.', cx, y);
    y += 42;
    ctx.textAlign = 'left';
    const lines = [
      ['Walk', 'WASD / arrow keys, or click a corridor to chart a route'],
      ['Map', 'your chart fills in wherever the lantern has been'],
      ['Beware', 'fog wisps drift the quays — a touch costs 5 seconds'],
      ['Score', 'time, steps and ember coins are counted every harbor'],
    ];
    for (const [label, text] of lines) {
      ctx.fillStyle = GOLD;
      ctx.font = '700 14px system-ui, sans-serif';
      ctx.fillText(label, card.x + 56, y);
      ctx.fillStyle = INK;
      ctx.font = '14px system-ui, sans-serif';
      ctx.fillText(text, card.x + 128, y);
      y += 28;
    }
    y += 16;
    this.button('start', cx - 130, y, 260, 50, '▶  Light the lantern', true);
    y += 76;
    ctx.textAlign = 'center';
    ctx.fillStyle = MUTED;
    ctx.font = '12px system-ui, sans-serif';
    ctx.fillText('Press Enter to start · best with sound on', cx, y);
    ctx.textAlign = 'left';
  }

  summaryRows(game, cx, y) {
    const { ctx } = this;
    const world = game.world;
    const rows = [
      ['Time', formatTime(world.displayTime)],
      ['Steps', String(world.steps)],
      ['Ember coins', `${world.coinsCollected} / ${world.coins.length}`],
      ['Map charted', `${Math.round(world.exploredRatio * 100)}%`],
    ];
    ctx.font = '15px system-ui, sans-serif';
    for (const [label, value] of rows) {
      ctx.textAlign = 'left';
      ctx.fillStyle = MUTED;
      ctx.fillText(label, cx - 130, y);
      ctx.textAlign = 'right';
      ctx.fillStyle = INK;
      ctx.font = '700 15px system-ui, sans-serif';
      ctx.fillText(value, cx + 130, y);
      ctx.font = '15px system-ui, sans-serif';
      y += 27;
    }
    ctx.textAlign = 'left';
    return y;
  }

  drawLevelClear(game, now) {
    const { ctx } = this;
    const card = this.overlayCard(460, 400);
    const cx = card.x + card.w / 2;
    let y = card.y + 62;
    ctx.textAlign = 'center';
    ctx.fillStyle = GOLD;
    ctx.font = '700 13px system-ui, sans-serif';
    ctx.fillText('T H E   B E A C O N   I S   L I T', cx, y);
    y += 44;
    ctx.fillStyle = INK;
    ctx.font = '700 34px Georgia, serif';
    ctx.fillText(`${game.world.spec.name} clear!`, cx, y);
    y += 42;
    y = this.summaryRows(game, cx, y);
    y += 18;
    this.button('next', cx - 120, y, 240, 48, 'Next harbor  →', true);
    ctx.textAlign = 'left';
  }

  drawVictory(game, now) {
    const { ctx } = this;
    const world = game.world;
    const card = this.overlayCard(500, 460);
    const cx = card.x + card.w / 2;
    let y = card.y + 62;
    ctx.textAlign = 'center';
    ctx.fillStyle = GOLD;
    ctx.font = '700 13px system-ui, sans-serif';
    ctx.fillText('D A W N   B R E A K S   O V E R   T H E   H A R B O R', cx, y);
    y += 48;
    ctx.fillStyle = INK;
    ctx.font = '700 38px Georgia, serif';
    ctx.fillText('All five beacons lit!', cx, y);
    y += 36;
    ctx.fillStyle = MUTED;
    ctx.font = '15px system-ui, sans-serif';
    ctx.fillText('The fog lifts. Every ship finds its way home tonight.', cx, y);
    y += 44;
    const rows = [
      ['Total time', formatTime(world.totalTime)],
      ['Total steps', String(world.totalSteps)],
      ['Ember coins', String(world.totalCoins)],
      ['Wisp touches', String(world.wispTouches)],
    ];
    ctx.font = '15px system-ui, sans-serif';
    for (const [label, value] of rows) {
      ctx.textAlign = 'left';
      ctx.fillStyle = MUTED;
      ctx.fillText(label, cx - 130, y);
      ctx.textAlign = 'right';
      ctx.fillStyle = INK;
      ctx.font = '700 15px system-ui, sans-serif';
      ctx.fillText(value, cx + 130, y);
      ctx.font = '15px system-ui, sans-serif';
      y += 27;
    }
    y += 16;
    this.button('again', cx - 150, y, 144, 48, 'New night', true);
    this.button('endless', cx + 6, y, 144, 48, 'Keep going', false);
    ctx.textAlign = 'left';
  }

  drawPaused(game) {
    const { ctx } = this;
    const card = this.overlayCard(360, 230);
    const cx = card.x + card.w / 2;
    ctx.textAlign = 'center';
    ctx.fillStyle = INK;
    ctx.font = '700 32px Georgia, serif';
    ctx.fillText('Paused', cx, card.y + 70);
    ctx.fillStyle = MUTED;
    ctx.font = '14px system-ui, sans-serif';
    ctx.fillText('The fog waits for no one — well, just this once.', cx, card.y + 100);
    this.button('resume', cx - 110, card.y + 130, 220, 46, 'Resume', true);
    ctx.textAlign = 'left';
  }

  drawToast(game, now) {
    const toast = game.world.toast;
    if (!toast || now > toast.until) return;
    const { ctx, layout } = this;
    const remaining = toast.until - now;
    ctx.globalAlpha = Math.min(1, remaining / 0.4);
    ctx.font = '600 15px system-ui, sans-serif';
    const w = ctx.measureText(toast.text).width + 36;
    const x = (layout.view.w - w) / 2;
    const y = layout.height - 64;
    ctx.fillStyle = 'rgba(10,16,32,0.92)';
    roundRect(ctx, x, y, w, 40, 20);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,207,94,0.5)';
    ctx.stroke();
    ctx.fillStyle = INK;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(toast.text, layout.view.w / 2, y + 21);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.globalAlpha = 1;
  }
}
