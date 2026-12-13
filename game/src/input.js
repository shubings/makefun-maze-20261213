// Keyboard and mouse input.
//
// The keeper answers to WASD and the arrow keys; a click (or tap) on a
// corridor charts a route and walks it. Buttons drawn on the canvas are
// reported through the same pointer handler, so the whole game needs no
// DOM controls and works offline in a single page.

const KEY_DIRECTIONS = {
  KeyW: { x: 0, y: -1 },
  ArrowUp: { x: 0, y: -1 },
  KeyS: { x: 0, y: 1 },
  ArrowDown: { x: 0, y: 1 },
  KeyA: { x: -1, y: 0 },
  ArrowLeft: { x: -1, y: 0 },
  KeyD: { x: 1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
};

export class Input {
  /**
   * handlers: { onButton(id), onMazeClick(px, py), onKeyAction(action) }
   * where action is 'confirm' | 'pause' | 'mute' | 'restart'.
   */
  constructor(canvas, handlers) {
    this.handlers = handlers;
    this.held = new Set();

    window.addEventListener('keydown', (event) => {
      if (event.code in KEY_DIRECTIONS) {
        this.held.add(event.code);
        event.preventDefault();
        return;
      }
      if (event.repeat) return;
      if (event.code === 'Enter' || event.code === 'Space') handlers.onKeyAction('confirm');
      else if (event.code === 'KeyP' || event.code === 'Escape') handlers.onKeyAction('pause');
      else if (event.code === 'KeyM') handlers.onKeyAction('mute');
      else if (event.code === 'KeyR') handlers.onKeyAction('restart');
    });
    window.addEventListener('keyup', (event) => {
      this.held.delete(event.code);
    });
    window.addEventListener('blur', () => this.held.clear());

    canvas.addEventListener('pointerdown', (event) => {
      const rect = canvas.getBoundingClientRect();
      const px = event.clientX - rect.left;
      const py = event.clientY - rect.top;
      handlers.onPointer(px, py);
    });
  }

  /** Current keyboard direction, each axis in [-1, 1]. */
  direction() {
    let x = 0;
    let y = 0;
    for (const code of this.held) {
      const dir = KEY_DIRECTIONS[code];
      x += dir.x;
      y += dir.y;
    }
    return { x: Math.sign(x), y: Math.sign(y) };
  }
}
