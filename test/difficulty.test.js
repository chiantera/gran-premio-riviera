import assert from 'node:assert/strict';
import { angle, at, buildTrack, clamp, pointAt, DIFFICULTIES, setDifficulty } from '../src/track.js';
import { Race, assistBrake, assistSteer } from '../src/sim.js';

const t = buildTrack();
const only = process.argv[2];
// Lo stesso pilota, senza aiuti e con le stesse velocità ovunque: quanto perdona ogni difficoltà?
setDifficulty(t, 1); const sameSpeeds = t.v.map((v) => v * 1.08), slips = [];
function unaided() {
  const r = new Race(t, [{ name: 'Tu', pace: 1 }], { laps: 2, playerIndex: 0 }); r.grid([...r.cars]); r.running = true;
  const c = r.player, q = []; let off = 0, n = 0;
  while (c.finished === null && r.time < 400) {
    r.step(1 / 120, (car) => {
      const v = car.speed, p = pointAt(t, car.s + 8 + v * 0.35, 0), dx = p.x - car.x, dz = p.z - car.z;
      const yaw = ((2 * Math.sin(angle(Math.atan2(dx, dz) - car.h))) / Math.hypot(dx, dz)) * v;
      q.push(clamp((-yaw / Math.max(0.05, car.maxYaw(Math.max(3, v)))) * (1 + 0.25 * Math.sin(r.time * 2.3)), -1, 1));
      const e = at(t, sameSpeeds, car.s + v * 0.15) - v;
      Object.assign(car.input, { steer: q.length > 12 ? q.shift() : 0, throttle: e > 0 ? 1 : 0, brake: clamp(-e / 4, 0, 1), boost: false });
    });
    n++; if (c.offTrack) off++;
  }
  return (100 * off) / n;
}

DIFFICULTIES.forEach((d, di) => {
  if (only && +only !== di) return;
  setDifficulty(t, di);
  // Avversari: arrivano tutti, senza uscire, con e senza aiuti del giocatore
  const pace = [];
  for (const assist of [false, true]) for (const level of [0, 1, 2]) {
    const r = new Race(t, Array.from({ length: 10 }, (_, i) => ({ name: `P${i}`, pace: 1 - i * 0.1 })), { laps: 2, level, assist });
    r.grid([...r.cars].reverse()); r.running = true;
    let off = 0, n = 0;
    while (r.finishers < 10 && r.time < 400) { r.step(1 / 120, () => {}); for (const c of r.cars) { n++; if (c.offTrack) off++; } }
    assert.equal(r.finishers, 10, 'non arrivano tutti'); assert(off / n < 0.01, `${d.name}: avversari fuori pista ${off / n}`);
    pace.push(Math.min(...r.cars.flatMap((c) => c.lapTimes)).toFixed(1));
  }
  // Giocatore con gli aiuti: gas a fondo, solo destra/sinistra, in ritardo
  const aided = [0, 0.4].map((delay) => {
    const r = new Race(t, [{ name: 'Tu', pace: 1 }], { laps: 2, playerIndex: 0 }); r.grid([...r.cars]); r.running = true;
    const c = r.player, q = []; let u = 0, off = 0, n = 0;
    while (c.finished === null && r.time < 400) {
      r.step(1 / 120, (car, dt) => {
        const k = at(t, t.k, car.s + 8 + car.speed * 0.35); q.push(Math.abs(k) < 0.002 ? 0 : k > 0 ? -1 : 1);
        const w = q.length > delay * 120 ? q.shift() : 0; u += clamp(w - u, -dt * (w ? 3 : 7), dt * (w ? 3 : 7));
        Object.assign(car.input, { steer: u, throttle: 1, brake: 0, boost: false }); assistSteer(car, dt); assistBrake(car);
      });
      n++; if (c.offTrack) off++;
    }
    return { off: (100 * off) / n, best: Math.min(...c.lapTimes) };
  });
  slips.push(unaided());
  const slow = Math.min(...t.v) * 3.6, top = Math.cbrt(d.power / (900 / 90 ** 3)) * 3.6;
  console.log(`${d.name}: curva più lenta ${slow.toFixed(0)} km/h, punta ${top.toFixed(0)} | avversari ${pace.slice(0, 3)} s, con aiuto ${pace.slice(3)} s | giocatore con aiuti ${aided.map((a) => `${a.best.toFixed(1)}s fuori ${a.off.toFixed(1)}%`).join(', ')} | stesso pilota senza aiuti: fuori ${slips.at(-1).toFixed(1)}%`);
  for (const a of aided) assert(a.off < 1, `${d.name}: gli aiuti non bastano`);
});
if (!only) assert(slips[0] < slips[1] && slips[1] < slips[2], 'le difficoltà non sono in ordine');
