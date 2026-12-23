import assert from 'node:assert/strict';
import { at, buildTrack, clamp, HALF_WIDTH } from '../src/track.js';
import { Race, assistBrake, assistSteer } from '../src/sim.js';

const t = buildTrack();
// Pilota che preme solo destra/sinistra quando vede una curva, in ritardo e senza dosare. Gas sempre a fondo.
function run({ delay = 0, keys, steer = true, brake = true, seconds = 600, laps = 2, start }) {
  const r = new Race(t, [{ name: 'Tu', pace: 1 }], { laps, playerIndex: 0 });
  r.grid([...r.cars]); r.running = true;
  const c = r.player, q = []; if (start != null) c.place(start, 0);
  let u = 0, off = 0, n = 0, hits = 0, was = 0;
  while (c.finished === null && r.time < seconds) {
    r.step(1 / 120, (car, dt) => {
      q.push(keys(car, r.time)); const want = q.length > delay * 120 ? q.shift() : 0;
      u += clamp(want - u, -dt * (want ? 3 : 7), dt * (want ? 3 : 7));
      Object.assign(car.input, { steer: u, throttle: 1, brake: 0, boost: false });
      if (steer) assistSteer(car, dt);
      if (brake) assistBrake(car);
    });
    n++; if (c.offTrack) off++; if (c.impact > 0.1 && was <= 0.1) hits++; was = c.impact;
  }
  return { off: (100 * off) / n, hits, best: Math.min(...c.lapTimes), c };
}
const intoBend = (car) => { const k = at(t, t.k, car.s + 8 + car.speed * 0.35); return Math.abs(k) < 0.002 ? 0 : k > 0 ? -1 : 1; };
for (const delay of [0, 0.4, 0.7]) {
  const s = (x) => `fuori ${x.off.toFixed(1)}%, urti ${x.hits}, giro ${x.best.toFixed(1)}s`;
  const without = run({ delay, keys: intoBend, steer: false }), on = run({ delay, keys: intoBend });
  console.log(`tasti, ritardo ${delay}s | senza guida assistita: ${s(without)} | con: ${s(on)}`);
  assert(on.off < 1 && on.hits === 0, 'la guida assistita esce di pista');
}
// Non è un pilota automatico: senza toccare lo sterzo la curva non si fa
const idle = run({ keys: () => 0, seconds: 25 });
console.log(`senza toccare lo sterzo: fuori ${idle.off.toFixed(0)}%`); assert(idle.off > 5);
// In rettilineo si cambia corsia nei due sensi, senza uscire
for (const d of [-1, 1]) {
  const x = run({ keys: () => d, seconds: 3, start: -350 });
  console.log(`rettilineo, tasto ${d < 0 ? 'sinistra' : 'destra'}: spostamento ${x.c.lat.toFixed(1)} m`);
  assert(x.c.lat * d > 2 && Math.abs(x.c.lat) < HALF_WIDTH);
}
console.log('ok');
