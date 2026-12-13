// Fogharbor Keeper — entry point and game state machine.
//
// States: title -> playing -> clear -> playing ... -> victory, with pause
// overlaid on playing. The loop is a plain requestAnimationFrame with a
// clamped delta; rendering lives in render.js, rules in world.js.

import { HarborAudio } from './audio.js';
import { Input } from './input.js';
import { Renderer } from './render.js';
import { World, cellOfTile } from './world.js';
import { applyShot } from './shots.js';
import { seedFromQuery } from './rng.js';

const FINAL_HARBOR = 5;

class Game {
  constructor() {
    this.canvas = document.getElementById('game');
    this.statusLine = document.getElementById('status');
    this.audio = new HarborAudio();
    this.renderer = new Renderer(this.canvas);
    const seed = seedFromQuery(window.location.search, 20261213);
    this.world = new World(seed, this.audio);
    this.state = 'title';
    this.frozenAt = null;
    this.lastFoghornAt = -30;

    const shot = new URLSearchParams(window.location.search).get('shot');
    if (shot) {
      this.resize();
      this.frozenAt = applyShot(this, shot);
    }

    this.input = new Input(this.canvas, {
      onPointer: (px, py) => this.handlePointer(px, py),
      onKeyAction: (action) => this.handleKeyAction(action),
    });

    window.addEventListener('resize', () => this.resize());
    this.resize();
    this.renderer.updateCamera(this.world, true);
    this.announce('Fogharbor Keeper. Press Enter or click Light the lantern to start.');
    requestAnimationFrame((t) => this.frame(t));
  }

  resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.renderer.resize(window.innerWidth, window.innerHeight, dpr);
  }

  announce(text) {
    this.statusLine.textContent = text;
  }

  startNight() {
    this.audio.wake();
    this.world = new World(this.world.baseSeed, this.audio);
    this.state = 'playing';
    this.renderer.updateCamera(this.world, true);
    this.audio.foghorn();
    this.announce(`Harbor 1: ${this.world.spec.name}. Find the brass key, then reach the lighthouse exit.`);
  }

  nextHarbor() {
    this.audio.wake();
    this.world.loadLevel(this.world.level + 1);
    this.state = 'playing';
    this.renderer.updateCamera(this.world, true);
    this.audio.foghorn();
    this.announce(`Harbor ${this.world.level}: ${this.world.spec.name}. Find the brass key.`);
  }

  handleButton(id) {
    this.audio.wake();
    switch (id) {
      case 'start':
      case 'again':
        this.startNight();
        break;
      case 'next':
        this.nextHarbor();
        break;
      case 'endless':
        this.nextHarbor();
        break;
      case 'resume':
        this.state = 'playing';
        break;
      case 'restart':
        this.startNight();
        break;
      case 'sound':
        this.audio.toggleMute();
        break;
    }
  }

  handlePointer(px, py) {
    this.audio.wake();
    const button = this.renderer.layout.buttons.find(
      (b) => px >= b.x && px <= b.x + b.w && py >= b.y && py <= b.y + b.h,
    );
    if (button) {
      this.handleButton(button.id);
      return;
    }
    if (this.state !== 'playing') return;
    const { view } = this.renderer.layout;
    if (px > view.w) return;
    const target = this.renderer.toWorld(px, py);
    const cell = cellOfTile(target);
    const { cols, rows } = this.world.harbor;
    cell.x = Math.max(0, Math.min(cols - 1, cell.x));
    cell.y = Math.max(0, Math.min(rows - 1, cell.y));
    if (this.world.walkTo(cell)) {
      this.announce('Route charted. The keeper walks the dotted line.');
    }
  }

  handleKeyAction(action) {
    this.audio.wake();
    if (action === 'mute') {
      this.audio.toggleMute();
      return;
    }
    if (action === 'pause') {
      if (this.state === 'playing') this.state = 'paused';
      else if (this.state === 'paused') this.state = 'playing';
      return;
    }
    if (action === 'restart' && (this.state === 'playing' || this.state === 'paused')) {
      const level = this.world.level;
      this.world.loadLevel(level);
      this.state = 'playing';
      this.renderer.updateCamera(this.world, true);
      this.announce(`${this.world.spec.name} restarted.`);
      return;
    }
    if (action === 'confirm') {
      if (this.state === 'title' || this.state === 'victory') this.startNight();
      else if (this.state === 'clear') this.nextHarbor();
      else if (this.state === 'paused') this.state = 'playing';
    }
  }

  frame(timestampMs) {
    requestAnimationFrame((t) => this.frame(t));
    const now = this.frozenAt ?? timestampMs / 1000;
    const dt = this.frozenAt !== null
      ? 0
      : Math.min(0.05, Math.max(0, (timestampMs - (this.lastTimestamp ?? timestampMs)) / 1000));
    this.lastTimestamp = timestampMs;

    if (this.state === 'playing' && dt > 0) {
      const event = this.world.update(dt, this.input.direction(), now);
      if (event === 'level-clear') {
        this.world.bankLevel();
        if (this.world.level >= FINAL_HARBOR) {
          this.state = 'victory';
          this.audio.victory();
          this.announce('All five beacons lit. You win!');
        } else {
          this.state = 'clear';
          this.audio.levelClear();
          this.announce(`${this.world.spec.name} clear!`);
        }
      }
      if (now - this.lastFoghornAt > 45) {
        this.lastFoghornAt = now;
        this.audio.foghorn();
      }
    }
    this.renderer.updateCamera(this.world, this.frozenAt !== null);
    this.renderer.draw(this, now);
  }
}

new Game();
