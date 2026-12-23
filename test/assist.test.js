import assert from 'node:assert/strict';
import { angle, at, buildTrack, clamp, pointAt } from '../src/track.js';
import { Race, assistBrake } from '../src/sim.js';

const t = buildTrack();
// Pilota impreciso: gas sempre a fondo, mai freno, riflessi lenti, sterzo dosato male (±25%), segue il centro pista.
function clumsy(assist, delay) {
  const r = new Race(t, [{ name: 'Tu', pace: 1 }], { laps: 3, playerIndex: 0 });
  r.grid([...r.cars]); r.running = true;
  const c = r.player, queue = []; let steer = 0, off = 0, n = 0, hits = 0, was = 0;
  while (c.finished === null && r.time < 600) {
    r.step(1 / 120, (car, dt) => {
      const p = pointAt(t, car.s + 8 + car.speed * 0.35, 0), a = angle(Math.atan2(p.x - car.x, p.z - car.z) - car.h);
      const yaw = ((2 * Math.sin(a)) / Math.hypot(p.x - car.x, p.z - car.z)) * car.speed;
      queue.push(clamp((-yaw / Math.max(0.05, car.maxYaw(Math.max(3, car.speed)))) * (1 + 0.25 * Math.sin(r.time * 2.3)), -1, 1));
      const want = queue.length > delay * 120 ? queue.shift() : 0;
      steer += clamp(want - steer, -dt * 4, dt * 4);
      Object.assign(car.input, { steer, throttle: 1, brake: 0, boost: false });
      if (assist) assist(car);
    });
    n++; if (c.offTrack) off++; if (c.impact > 0.1 && was <= 0.1) hits++; was = c.impact;
  }
  return { off: (100 * off) / n, hits, best: Math.min(...c.lapTimes) };
}
const before = (car) => {
  const v = car.speed; if (v <= 20 || car.offTrack) return;
  const g = Math.min(at(t, t.v, car.s + v * 0.08), at(t, t.v, car.s + v * 0.22)) * 0.97;
  if (v > g) { car.input.throttle = v - g > 0.8 ? 0 : 0.4; car.input.brake = clamp((v - g) / 5, 0, 1); }
};
for (const delay of [0.1, 0.15, 0.2]) {
  const [none, old, now] = [null, before, assistBrake].map((f) => clumsy(f, delay));
  const s = (x) => `fuori ${x.off.toFixed(1)}%, urti ${x.hits}, giro ${x.best.toFixed(1)}s`;
  console.log(`riflessi ${delay}s | senza: ${s(none)} | prima: ${s(old)} | ora: ${s(now)}`);
  // Solo freno: con riflessi lenti qualche sbavatura è ammessa, lo sterzo lo cura la guida assistita
  assert(now.off < (delay < 0.2 ? 1 : 6) && now.off < old.off + 0.01, 'la frenata assistita non tiene in pista');
}
// Avversari con l'aiuto attivo: devono restare alla portata di chi lo usa.
for (const level of [0, 1, 2]) {
  const r = new Race(t, Array.from({ length: 9 }, (_, i) => ({ name: `P${i}`, pace: 1 - i * 0.1 })), { laps: 2, level, assist: true });
  r.grid([...r.cars]); r.running = true;
  while (r.finishers < 9 && r.time < 400) r.step(1 / 120, () => {});
  assert.equal(r.finishers, 9);
  console.log(`avversari con aiuto, livello ${level}: giro migliore ${Math.min(...r.cars.flatMap((c) => c.lapTimes)).toFixed(1)}s`);
}
console.log('ok');
