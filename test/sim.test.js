import assert from 'node:assert/strict';
import { buildTrack, HALF_WIDTH } from '../src/track.js';
import { Race } from '../src/sim.js';

const t = buildTrack();
const kmax = Math.max(...t.k.map(Math.abs));
console.log(`pista ${t.length.toFixed(0)} m, raggio minimo ${(1 / kmax).toFixed(1)} m, v min ${(Math.min(...t.v) * 3.6).toFixed(0)} km/h`);
assert(1 / kmax > 15, 'curve troppo strette');
for (let i = 0; i < t.n; i++) for (let j = i + 40; j < t.n; j++) {
  if (t.n - j + i < 40) continue;
  const d = Math.hypot(t.x[i] - t.x[j], t.z[i] - t.z[j]);
  assert(d > 45, `tratti troppo vicini: ${i}/${j} ${d.toFixed(0)} m`);
}

for (const level of [0, 1, 2]) {
  const drivers = Array.from({ length: 10 }, (_, i) => ({ name: `P${i}`, pace: 1 - i * 0.06 }));
  const r = new Race(t, drivers, { laps: 3, level });
  r.grid([...r.cars].reverse());
  r.running = true;
  let off = 0, n = 0, hits = 0, top = 0;
  while (r.finishers < 10 && r.time < 600) {
    r.step(1 / 120, () => {});
    for (const c of r.cars) {
      assert(Number.isFinite(c.x + c.z + c.h), 'stato non finito');
      n++; if (Math.abs(c.lat) > HALF_WIDTH + 1.5) off++; if (c.impact > 0.35) hits++; top = Math.max(top, c.speed);
    }
  }
  const best = Math.min(...r.cars.flatMap((c) => c.lapTimes));
  console.log(`livello ${level}: arrivati ${r.finishers}, vincitore ${r.standings[0].finished.toFixed(1)}s, ultimo ${r.standings[9].finished?.toFixed(1)}s, giro migliore ${best.toFixed(2)}s, punta ${(top * 3.6).toFixed(0)} km/h, fuori pista ${(100 * off / n).toFixed(2)}%, urti ${(100 * hits / n).toFixed(2)}%`);
  assert.equal(r.finishers, 10); assert(off / n < 0.02);
}
console.log('ok');
