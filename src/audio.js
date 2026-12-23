/** Suoni sintetizzati con WebAudio: nessun file da scaricare. */
export class Sound {
  constructor() { this.muted = false; }
  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    const x = (this.ctx = new AC());
    this.master = x.createGain(); this.master.gain.value = 0;
    const comp = x.createDynamicsCompressor(); this.master.connect(comp).connect(x.destination);
    this.me = this.engine(); this.other = this.engine();
    const buf = x.createBuffer(1, x.sampleRate * 2, x.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const nz = (type, f, q) => { const s = x.createBufferSource(); s.buffer = buf; s.loop = true; const b = x.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; const g = x.createGain(); g.gain.value = 0; s.connect(b).connect(g).connect(this.master); s.start(); return { g, b }; };
    this.wind = nz('bandpass', 700, 0.4); this.tyre = nz('bandpass', 1250, 5); this.dirt = nz('lowpass', 260, 0.8);
  }
  engine() {
    const x = this.ctx, g = x.createGain(), lp = x.createBiquadFilter(), sh = x.createWaveShaper(), mix = x.createGain();
    g.gain.value = 0; lp.type = 'lowpass'; lp.Q.value = 1.2; mix.gain.value = 0.5;
    sh.curve = Float32Array.from({ length: 513 }, (_, i) => Math.tanh((i / 256 - 1) * 2.6));
    const osc = [['sawtooth', 1, 0.5], ['square', 0.5, 0.32], ['sawtooth', 2.01, 0.2], ['triangle', 0.25, 0.35]].map(([type, k, v]) => { const o = x.createOscillator(), a = x.createGain(); o.type = type; a.gain.value = v; o.connect(a).connect(mix); o.start(); return [o, k]; });
    mix.connect(sh).connect(lp).connect(g).connect(this.master);
    return { g, lp, osc };
  }
  set(p, v, t = 0.04) { p.setTargetAtTime(v, this.ctx.currentTime, t); }
  run(e, car, vol, doppler = 1) {
    const f = (70 + car.rpm * 330) * doppler, th = car.shift > 0 ? 0 : car.input.throttle;
    for (const [o, k] of e.osc) this.set(o.frequency, f * k, 0.018);
    this.set(e.lp.frequency, 500 + car.rpm * 1500 + th * 2600); this.set(e.g.gain, vol * (0.35 + 0.65 * th), 0.03);
  }
  update(player, cars, active) {
    if (!this.ctx) return;
    this.set(this.master.gain, active && !this.muted ? 0.55 : 0, 0.08);
    const sp = Math.abs(player.speed) / 90;
    this.run(this.me, player, 0.2);
    let near = null, bd = 90;
    for (const c of cars) if (c !== player) { const d = Math.hypot(c.x - player.x, c.z - player.z); if (d < bd) { bd = d; near = c; } }
    if (near) this.run(this.other, near, 0.13 * (1 - bd / 90) ** 1.5, 1 + (player.speed - near.speed) * 0.0015 * Math.sign(near.progress - player.progress)); else this.set(this.other.g.gain, 0);
    this.set(this.wind.g.gain, sp * sp * 0.22); this.set(this.tyre.g.gain, player.offTrack ? 0 : player.slip * 0.22);
    this.set(this.dirt.g.gain, (player.offTrack ? 0.9 : player.onKerb ? 0.5 : 0) * Math.min(1, sp * 4));
  }
  beep(f, len = 0.16, v = 0.25) {
    if (!this.ctx || this.muted) return;
    const x = this.ctx, o = x.createOscillator(), g = x.createGain(); o.frequency.value = f; o.type = 'triangle';
    g.gain.setValueAtTime(v, x.currentTime); g.gain.exponentialRampToValueAtTime(0.001, x.currentTime + len); o.connect(g).connect(x.destination); o.start(); o.stop(x.currentTime + len);
  }
  thud(v) {
    if (!this.ctx || this.muted) return;
    const x = this.ctx, o = x.createOscillator(), g = x.createGain(); o.frequency.setValueAtTime(130, x.currentTime); o.frequency.exponentialRampToValueAtTime(35, x.currentTime + 0.2);
    g.gain.setValueAtTime(0.7 * v, x.currentTime); g.gain.exponentialRampToValueAtTime(0.001, x.currentTime + 0.28); o.connect(g).connect(x.destination); o.start(); o.stop(x.currentTime + 0.3);
  }
}
