import { clamp } from './track.js';

const KEYS = { KeyW: 'gas', ArrowUp: 'gas', KeyS: 'brake', ArrowDown: 'brake', KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right', Space: 'boost', ShiftLeft: 'boost', KeyB: 'back' };

export class Input {
  constructor(onAction) {
    this.k = {}; this.steer = 0; this.pad = {};
    const act = { KeyC: 'camera', KeyR: 'reset', KeyM: 'mute', Escape: 'pause', KeyP: 'pause' };
    addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (KEYS[e.code]) { this.k[KEYS[e.code]] = true; if (this.capture) e.preventDefault(); }
      else if (act[e.code] && !e.repeat) onAction(act[e.code]);
    });
    addEventListener('keyup', (e) => { if (KEYS[e.code]) this.k[KEYS[e.code]] = false; });
    addEventListener('blur', () => { this.k = {}; onAction('blur'); });
    for (const b of document.querySelectorAll('#touch button')) {
      const set = (v) => (e) => { e.preventDefault(); b.classList.toggle('down', v); if (b.dataset.k === 'pause') { if (v) onAction('pause'); } else this.k[b.dataset.k] = v; };
      b.addEventListener('pointerdown', set(true)); for (const n of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(n, set(false));
    }
    this.onAction = onAction;
  }
  poll() {
    const g = [...(navigator.getGamepads?.() ?? [])].find((p) => p?.connected);
    if (!g) { this.gp = null; return; }
    const b = (i) => g.buttons[i]?.value ?? 0, ax = g.axes[0] ?? 0;
    this.gp = { steer: Math.abs(ax) < 0.1 ? 0 : Math.sign(ax) * ((Math.abs(ax) - 0.1) / 0.9) ** 1.5, gas: b(7), brake: b(6), boost: b(0) > 0.5 || b(5) > 0.5 };
    for (const [i, a] of [[9, 'pause'], [3, 'camera'], [1, 'reset']]) { const d = b(i) > 0.5; if (d && !this.pad[i]) this.onAction(a); this.pad[i] = d; }
  }
  apply(inp, dt, speed) {
    const k = this.k, want = (k.right ? 1 : 0) - (k.left ? 1 : 0);
    // Con la tastiera lo sterzo entra progressivo, più dolce ad alta velocità
    const rate = want === 0 || want * this.steer < 0 ? 7 : 4.6 - Math.min(2.4, speed * 0.03);
    this.steer += clamp(want - this.steer, -rate * dt, rate * dt);
    const g = this.gp;
    inp.steer = g && Math.abs(g.steer) > 0.01 && !want ? g.steer : this.steer;
    inp.throttle = Math.max(k.gas ? 1 : 0, g?.gas ?? 0); inp.brake = Math.max(k.brake ? 1 : 0, g?.brake ?? 0);
    if (inp.brake > 0.1) inp.throttle = 0;
    inp.boost = !!(k.boost || g?.boost); inp.reverse = inp.brake > 0.1 && speed < 0.7;
  }
}
