import { HALF_WIDTH, KERB, TOP_SPEED, angle, at, brakeForce, clamp, latGrip, mod, pointAt, smooth } from './track.js';

const BOOST = 260, DRAG = 900 / TOP_SPEED ** 3;
const GEAR_TOP = [0, 22, 33, 44, 54, 64, 74, 84, 100];

export class Car {
  constructor(track, driver) {
    this.track = track; this.driver = driver;
    this.input = { throttle: 0, brake: 0, steer: 0, boost: false };
    this.skill = 1; this.isPlayer = false;
  }

  place(progress, lat) {
    const t = this.track, p = pointAt(t, progress, lat);
    Object.assign(this, {
      x: p.x, y: p.y, z: p.z, h: Math.atan2(at(t, t.tx, progress), at(t, t.tz, progress)), vx: 0, vz: 0, yaw: 0, steer: 0, speed: 0, slip: 0,
      idx: Math.floor(mod(progress, t.length) / t.ds), s: mod(progress, t.length), lat, progress,
      energy: 1, boosting: false, draft: false, offTrack: false, onKerb: false, impact: 0, gear: 1, rpm: 0.2,
      offset: lat - at(t, t.line, progress), lane: lat, guide: 0, lapTimes: [], lapStart: 0, finished: null, shift: 0, lap: 0, wrongWay: false,
    });
    return this;
  }

  /** Proiezione locale sulla pista: niente salti fra tratti vicini. */
  locate() {
    const t = this.track;
    let bi = this.idx, bd = Infinity;
    for (let j = -4; j <= 5; j++) {
      const i = mod(this.idx + j, t.n), d = (t.x[i] - this.x) ** 2 + (t.z[i] - this.z) ** 2;
      if (d < bd) { bd = d; bi = i; }
    }
    this.idx = bi;
    const dx = this.x - t.x[bi], dz = this.z - t.z[bi];
    const s = mod(bi * t.ds + clamp(dx * t.tx[bi] + dz * t.tz[bi], -t.ds, t.ds), t.length);
    let d = s - this.s;
    if (d > t.length / 2) d -= t.length; else if (d < -t.length / 2) d += t.length;
    this.progress += d; this.s = s;
    this.lat = dx * t.rx[bi] + dz * t.rz[bi];
    this.y = at(t, t.y, s);
  }

  step(dt) {
    const t = this.track, D = t.d, inp = this.input;
    const fx = Math.sin(this.h), fz = Math.cos(this.h), rx = -fz, rz = fx;
    let vf = this.vx * fx + this.vz * fz, vl = this.vx * rx + this.vz * rz;
    const v = Math.abs(vf);

    const a = Math.abs(this.lat);
    this.onKerb = a > HALF_WIDTH - 0.6 && a < HALF_WIDTH + KERB;
    this.offTrack = a > HALF_WIDTH + KERB + 0.4;
    const surf = this.offTrack ? D.offGrip : 1;
    const grip = latGrip(D, v) * surf * (1 - D.trail * inp.brake);

    // Motore, freni, resistenza
    this.boosting = inp.boost && this.energy > 0.01 && inp.throttle > 0.5 && vf > 10;
    const power = D.power * (this.power ?? 1) + (this.boosting ? BOOST : 0);
    this.energy = clamp(this.energy + dt * (this.boosting ? -1 / 7 : inp.brake > 0.2 && v > 15 ? 0.13 : 0.018), 0, 1);
    let acc = 0;
    if (inp.throttle > 0) acc += inp.throttle * Math.min(14.5, power / Math.max(v, 1)) * (this.offTrack ? 0.55 : 1);
    if (inp.brake > 0) acc += vf > 0.6 ? -inp.brake * brakeForce(D, v) * surf : inp.reverse ? -6 * (vf > -9) : 0;
    acc -= Math.sign(vf) * (DRAG * v * v * (this.draft ? 0.74 : 1) + (v > 0.3 ? 0.5 + (inp.throttle < 0.05 ? 3 : 0) : 0));
    acc -= 5 * at(t, t.slope, this.s);
    if (this.offTrack && v > 1) acc -= Math.sign(vf) * (3 + 0.22 * v) * D.offDrag;
    if (inp.brake > 0 && !inp.reverse && vf > 0 && vf + acc * dt < 0) vf = 0; else vf += acc * dt;
    if (inp.hold) vf = 0;

    // Sterzo: la velocità di imbardata è limitata dall'aderenza, il retrotreno si riallinea
    this.steer += clamp(inp.steer - this.steer, -dt * 7, dt * 7);
    const maxYaw = this.maxYaw(v, grip);
    let yaw = -this.steer * maxYaw * Math.sign(vf || 1);
    if (v > 6) yaw -= (vl / v) * D.settle;
    this.yaw += (yaw - this.yaw) * Math.min(1, dt * 14);
    this.h += this.yaw * dt;
    vl -= clamp(vl, -grip * dt, grip * dt);
    vf -= Math.sign(vf) * Math.min(v, Math.abs(this.steer) * v * 0.035 * dt);
    this.slip = Math.abs(vl) > 1.2 ? Math.min(1, Math.abs(vl) / 7) : 0;

    this.vx = fx * vf + rx * vl; this.vz = fz * vf + rz * vl;
    this.x += this.vx * dt; this.z += this.vz * dt;
    this.locate();
    this.walls();

    this.speed = this.vx * Math.sin(this.h) + this.vz * Math.cos(this.h);
    this.gears(dt);
    this.wrongWay = this.vx * t.tx[this.idx] + this.vz * t.tz[this.idx] < -4;
    this.impact = Math.max(0, this.impact - dt * 2.5);
  }

  maxYaw(v, grip = latGrip(this.track.d, v)) { return Math.min(v / 9, (this.track.d.overdrive * grip) / Math.max(v, 1)); }

  walls() {
    const t = this.track, i = this.idx;
    const max = t.wallR[i] - 1.2, min = -(t.wallL[i] - 1.2);
    const over = this.lat > max ? this.lat - max : this.lat < min ? this.lat - min : 0;
    if (!over) return;
    this.x -= t.rx[i] * over; this.z -= t.rz[i] * over; this.lat -= over;
    const sgn = Math.sign(over), vn = (this.vx * t.rx[i] + this.vz * t.rz[i]) * sgn;
    if (vn <= 0) return;
    this.vx -= t.rx[i] * sgn * vn * 1.3; this.vz -= t.rz[i] * sgn * vn * 1.3;
    const keep = Math.max(0.45, 1 - vn * 0.028);
    this.vx *= keep; this.vz *= keep;
    const dir = this.vx * t.tx[i] + this.vz * t.tz[i] >= 0 ? t.h[i] : t.h[i] + Math.PI;
    if (Math.abs(angle(dir - this.h)) < 1.4) this.h += angle(dir - this.h) * 0.35;
    this.impact = Math.max(this.impact, Math.min(1, vn / 14));
  }

  gears(dt) {
    const v = Math.abs(this.speed);
    this.shift = Math.max(0, this.shift - dt);
    if (this.gear < 8 && v > GEAR_TOP[this.gear] * 0.97) { this.gear++; this.shift = 0.07; }
    else if (this.gear > 1 && v < GEAR_TOP[this.gear - 1] * 0.82) { this.gear--; this.shift = 0.05; }
    const target = clamp(v / GEAR_TOP[this.gear], 0.18, 1);
    this.rpm += (target - this.rpm) * Math.min(1, dt * 18);
  }
}

/** Sterzata necessaria per raggiungere un punto della pista. */
function steerTo(car, s, lat) {
  const p = pointAt(car.track, s, lat), dx = p.x - car.x, dz = p.z - car.z, v = Math.max(car.speed, 0);
  const yaw = ((2 * Math.sin(angle(Math.atan2(dx, dz) - car.h))) / Math.hypot(dx, dz)) * v;
  return clamp(-yaw / Math.max(car.maxYaw(Math.max(v, 3)), 0.05), -1, 1);
}

/**
 * Guida assistita: quando il giocatore gira, l'auto segue la curva della strada, tendendo alla traiettoria ideale.
 * In rettilineo (o girando al contrario della curva) lo sterzo cambia corsia. Senza input, in curva, aiuta solo in parte.
 */
export function assistSteer(car, dt) {
  const t = car.track, v = car.speed, u = car.input.steer, lim = HALF_WIDTH - 1.7;
  if (v < 5 || Math.abs(angle(t.h[car.idx] - car.h)) > 1.2) { car.lane = car.lat; car.guide = 0; return; }
  const look = 7 + v * 0.3, k0 = at(t, t.k, car.s), k1 = at(t, t.k, car.s + look), k = Math.abs(k1) > Math.abs(k0) ? k1 : k0;
  const bend = smooth(0.0012, 0.004, Math.abs(k)), into = u * k < 0; // curvatura positiva = sinistra = sterzo negativo
  // L'aiuto entra subito e, lasciato il tasto, accompagna ancora per un attimo
  car.guide = Math.max(Math.min(1, Math.abs(u) * 4), (car.guide ?? 0) - dt / 0.8);
  const g = car.guide;
  car.lane += (car.lat - car.lane) * (1 - g) * Math.min(1, dt * 6);
  car.lane += u * dt * (into ? 5 - 4.5 * bend : 5 - 2.5 * bend);
  // Girando verso la curva, la corsia scivola sulla traiettoria ideale
  if (into) car.lane += (at(t, t.line, car.s + look) - car.lane) * bend * g * Math.min(1, dt * 1.8);
  car.lane = clamp(car.lane, -lim, lim);
  // Senza input: riallineamento in rettilineo, solo un aiuto parziale in curva
  car.input.steer = steerTo(car, car.s + look, car.lane) * Math.max(g, 0.7 - 0.35 * bend);
}

/** Pilota automatico: insegue la traiettoria, evita e sorpassa. Usa la stessa fisica del giocatore. */
export function drive(car, cars, dt, calm = false) {
  const t = car.track, v = Math.max(car.speed, 0), inp = car.input;
  const lineNow = at(t, t.line, car.s);
  let want = 0, cap = Infinity;
  car.draft = false;
  for (const o of cars) {
    if (o === car) continue;
    let gap = o.s - car.s;
    if (gap > t.length / 2) gap -= t.length; else if (gap < -t.length / 2) gap += t.length;
    const dl = o.lat - car.lat;
    if (gap > 6 && gap < 40 && Math.abs(dl) < 2.2 && v > 40) car.draft = true;
    if (gap > -5.5 && gap <= 6) {
      if (Math.abs(dl) < 3.4) want = o.lat - (Math.sign(dl) || 1) * 3.4 - lineNow;
    } else if (gap > 6 && gap < 14 + Math.max(0, v - o.speed) * 1.6 && Math.abs(dl) < 2.7 && want === 0) {
      const lim = HALF_WIDTH - 1.4, L = o.lat - 3.3, R = o.lat + 3.3;
      const okL = L > -lim, okR = R < lim;
      const pick = okL && okR ? (Math.abs(L - car.lat) < Math.abs(R - car.lat) ? L : R) : okL ? L : R;
      want = pick - lineNow;
      if (gap < 11) cap = Math.min(cap, o.speed + (gap - 8) * 0.7);
    }
  }
  car.offset += clamp(want - car.offset, -dt * 3.2, dt * 3.2);

  const look = 7 + v * 0.3, s2 = car.s + look, lim = HALF_WIDTH - 1.2;
  inp.steer = steerTo(car, s2, clamp(at(t, t.line, s2) + car.offset, -lim, lim));

  let target = Math.min(at(t, t.v, car.s + v * 0.06), at(t, t.v, car.s + v * 0.2)) * car.skill;
  target *= 1 - Math.min(0.06, Math.abs(car.offset) * 0.014);
  if (calm) target = Math.min(target * 0.8, 45);
  target = Math.max(6, Math.min(target, cap));
  const e = target - v;
  inp.throttle = e > 0 ? clamp(e / 2, 0.15, 1) : 0;
  inp.brake = e < -0.8 ? clamp(-e / 5, 0, 1) : 0;
  const free = at(t, t.v, car.s + 160) > 72 && target > 72 && v > 45;
  inp.boost = !calm && free && (car.energy > 0.55 || (car.input.boost && car.energy > 0.08));
}

/** Frenata assistita: toglie gas e frena con decisione prima e durante le curve. */
export function assistBrake(car) {
  const t = car.track, v = car.speed, inp = car.input;
  if (v < 8) return;
  const target = Math.min(at(t, t.vAssist, car.s + v * 0.1), at(t, t.vAssist, car.s + v * 0.3));
  if (v <= target - 0.5) return;
  inp.throttle = v > target ? 0 : Math.min(inp.throttle, 0.4);
  inp.boost = false;
  inp.brake = Math.max(inp.brake, clamp((v - target) / 1.8, 0, 1));
}

/** Contatti fra vetture: scatole nel riferimento della pista. */
export function collide(cars) {
  const LEN = 5.3, WID = 2.0;
  for (let i = 0; i < cars.length; i++) for (let j = i + 1; j < cars.length; j++) {
    const a = cars[i], b = cars[j], dx = b.x - a.x, dz = b.z - a.z;
    if (dx * dx + dz * dz > 32) continue;
    const fx = Math.sin(a.h), fz = Math.cos(a.h), lo = dx * fx + dz * fz, la = -dx * fz + dz * fx;
    const ol = LEN - Math.abs(lo), ow = WID - Math.abs(la);
    if (ol <= 0 || ow <= 0) continue;
    let nx, nz, o;
    if (ow < ol) { const s = Math.sign(la) || 1; nx = -fz * s; nz = fx * s; o = ow; }
    else { const s = Math.sign(lo) || 1; nx = fx * s; nz = fz * s; o = ol; }
    a.x -= nx * o * 0.5; a.z -= nz * o * 0.5; b.x += nx * o * 0.5; b.z += nz * o * 0.5;
    const rv = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz;
    if (rv < 0) {
      const imp = -rv * 0.62;
      a.vx -= nx * imp; a.vz -= nz * imp; b.vx += nx * imp; b.vz += nz * imp;
      const hit = Math.min(1, -rv / 14);
      a.impact = Math.max(a.impact, hit); b.impact = Math.max(b.impact, hit);
    }
  }
}

/** Gara completa: griglia, giri, classifica, arrivi. */
export class Race {
  constructor(track, drivers, { laps = 3, playerIndex = -1, level = 1, assist = false } = {}) {
    this.track = track; this.laps = laps; this.time = 0; this.running = false; this.assist = assist;
    // Con la frenata assistita si gira più piano: gli avversari si adeguano
    const base = [0.86, 0.93, 0.985][level] * (assist ? track.d.assistPace : 1);
    this.cars = drivers.map((d, i) => {
      const c = new Car(track, d);
      c.isPlayer = i === playerIndex;
      c.skill = c.isPlayer ? 0.93 : base + (1 - d.pace) * -0.05;
      c.power = c.isPlayer ? 1 : [0.88, 0.95, 1][level];
      return c;
    });
    this.player = this.cars[playerIndex] ?? null;
    this.finishers = 0;
  }

  grid(order) {
    order.forEach((c, i) => c.place(-(10 + i * 9), i % 2 ? 3.4 : -3.4));
    this.standings = [...order];
  }

  step(dt, playerControl) {
    if (this.running) this.time += dt;
    for (const c of this.cars) {
      if (!this.running) { c.input = { throttle: 0, brake: 1, steer: 0, boost: false, hold: true }; }
      else {
        c.input.hold = false; c.input.reverse = false;
        if (c.isPlayer && c.finished === null) { drive(c, this.cars, dt); playerControl(c, dt); }
        else drive(c, this.cars, dt, c.finished !== null);
      }
      c.step(dt);
    }
    collide(this.cars);
    if (!this.running) return;
    for (const c of this.cars) {
      const lap = Math.floor(c.progress / this.track.length);
      if (lap <= c.lap - 1 || c.finished !== null) continue;
      if (c.progress >= 0 && !c.started) { c.started = true; c.lapStart = 0; }
      if (lap > c.lap) {
        c.lapTimes.push(this.time - c.lapStart); c.lapStart = this.time; c.lap = lap;
        if (lap >= this.laps) { c.finished = this.time; c.place_ = ++this.finishers; }
      }
    }
    this.standings.sort((a, b) => (a.finished !== null || b.finished !== null)
      ? (a.finished ?? Infinity) - (b.finished ?? Infinity) : b.progress - a.progress);
  }
}
