import { clamp } from './track.js';

const KEYS = { KeyW: 'gas', ArrowUp: 'gas', KeyS: 'brake', ArrowDown: 'brake', KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right', Space: 'boost', ShiftLeft: 'boost', KeyB: 'back' };

export class Input {
  constructor(onAction) {
    this.k = {}; this.t = {}; this.steer = 0; this.pad = {}; this.fingers = new Map();
    const act = { KeyC: 'camera', KeyR: 'reset', KeyM: 'mute', KeyF: 'full', Escape: 'pause', KeyP: 'pause' };
    addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      // In attesa sulla griglia Invio e Spazio devono poter premere il pulsante a fuoco
      if (this.waiting && /^(Enter|Space)$/.test(e.code)) { if (!e.target.closest?.('button')) onAction('go'); return; }
      if (KEYS[e.code]) { this.k[KEYS[e.code]] = true; if (this.capture) e.preventDefault(); }
      else if (act[e.code] && !e.repeat) onAction(act[e.code]);
    });
    addEventListener('keyup', (e) => { if (KEYS[e.code]) this.k[KEYS[e.code]] = false; });
    addEventListener('blur', () => { this.clear(); onAction('blur'); });
    // Ogni dito appartiene a una pulsantiera e vale il pulsante più vicino: si può scivolare
    // da Gas a Boost o da sinistra a destra senza staccare il pollice e senza zone morte.
    for (const pad of document.querySelectorAll('.pad')) {
      pad.addEventListener('pointerdown', (e) => { e.preventDefault(); this.fingers.set(e.pointerId, { pad }); this.touch(e); });
      pad.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
    }
    addEventListener('pointermove', (e) => this.fingers.has(e.pointerId) && this.touch(e));
    for (const n of ['pointerup', 'pointercancel']) addEventListener(n, (e) => { if (this.fingers.delete(e.pointerId)) this.press(); });
    for (const b of document.querySelectorAll('#touch [data-a]')) b.addEventListener('click', () => onAction(b.dataset.a));
    this.onAction = onAction;
  }
  clear() { this.k = {}; this.fingers.clear(); this.press(); }
  touch(e) {
    const f = this.fingers.get(e.pointerId); let near = Infinity;
    for (const b of f.pad.children) { const r = b.getBoundingClientRect(), d = Math.hypot(e.clientX - r.x - r.width / 2, e.clientY - r.y - r.height / 2); if (d < near) { near = d; f.key = b.dataset.k; } }
    this.press();
  }
  press() {
    this.t = {}; for (const f of this.fingers.values()) this.t[f.key] = true;
    if (this.t.boost && !this.t.brake) this.t.gas = true;
    for (const b of document.querySelectorAll('.pad button')) b.classList.toggle('down', !!this.t[b.dataset.k]);
  }
  get wantsGo() { return !!(this.k.gas || this.t.gas || this.k.boost || this.gp?.gas > 0.5 || this.gp?.boost); }
  poll() {
    const g = [...(navigator.getGamepads?.() ?? [])].find((p) => p?.connected);
    if (!g) { this.gp = null; return; }
    const b = (i) => g.buttons[i]?.value ?? 0, ax = g.axes[0] ?? 0;
    this.gp = { steer: Math.abs(ax) < 0.1 ? 0 : Math.sign(ax) * ((Math.abs(ax) - 0.1) / 0.9) ** 1.5, gas: b(7), brake: b(6), boost: b(0) > 0.5 || b(5) > 0.5 };
    for (const [i, a] of [[9, 'pause'], [3, 'camera'], [1, 'reset']]) { const d = b(i) > 0.5; if (d && !this.pad[i]) this.onAction(a); this.pad[i] = d; }
  }
  apply(inp, dt, speed) {
    const on = (n) => !!(this.k[n] || this.t[n]), want = (on('right') ? 1 : 0) - (on('left') ? 1 : 0);
    // Con la tastiera lo sterzo entra progressivo, più dolce ad alta velocità
    const rate = want === 0 || want * this.steer < 0 ? 7 : 4.6 - Math.min(2.4, speed * 0.03);
    this.steer += clamp(want - this.steer, -rate * dt, rate * dt);
    const g = this.gp;
    inp.steer = g && Math.abs(g.steer) > 0.01 && !want ? g.steer : this.steer;
    // Il boost tiene giù anche il gas: non serve un dito in più. Il freno vince su entrambi.
    inp.boost = !!(on('boost') || g?.boost);
    inp.throttle = Math.max(on('gas') || inp.boost ? 1 : 0, g?.gas ?? 0); inp.brake = Math.max(on('brake') ? 1 : 0, g?.brake ?? 0);
    if (inp.brake > 0.1) inp.throttle = 0;
    inp.reverse = inp.brake > 0.1 && speed < 0.7;
  }
}
