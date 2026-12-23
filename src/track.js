import { CatmullRomCurve3, Vector3 } from 'three';

// Convenzioni: heading h => avanti = (sin h, cos h) su (x, z).
// "lat" è lo scostamento laterale dal centro pista, positivo a destra.
// La curvatura è positiva quando la pista gira a sinistra.
export const HALF_WIDTH = 7;
export const KERB = 1.3;
export const RUNOFF = 11;

const POINTS = [
  [-400, 3, 300], [-200, 3, 300], [0, 3, 300], [200, 3, 300], [380, 3, 290], [470, 4, 230],
  [480, 7, 130], [410, 9, 60], [300, 10, 40], [210, 12, -10], [200, 15, -100], [270, 19, -170],
  [380, 23, -210], [430, 27, -300], [360, 30, -380], [220, 31, -390], [80, 28, -340], [-40, 24, -260],
  [-90, 20, -150], [-60, 16, -30], [-65, 12, 65], [-130, 10, 130], [-225, 10, 110], [-270, 12, 10],
  [-250, 15, -110], [-300, 18, -220], [-420, 19, -250], [-530, 16, -180], [-560, 11, -40],
  [-550, 6, 120], [-505, 3, 245],
];

export const mod = (a, n) => ((a % n) + n) % n;
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/**
 * I numeri della guida, uguali per tutte le auto in pista.
 *   grip + aero·v²         aderenza laterale (m/s²): meccanica + carico aerodinamico
 *   brake + brakeAero·v²   forza frenante
 *   power                  motore (la punta cresce con la radice cubica)
 *   settle                 quanto in fretta il retrotreno si riallinea
 *   overdrive              quanto lo sterzo può chiedere oltre il limite delle gomme
 *   trail                  aderenza laterale persa frenando in curva
 *   offGrip, offDrag       aderenza e rallentamento fuori pista
 *   assist                 quota di aderenza e di frenata usata dalla frenata assistita
 *   assistPace             passo degli avversari quando la frenata assistita è attiva
 */
export const DIFFICULTIES = [
  { name: 'Principiante', grip: 26, aero: 0.003, brake: 25, brakeAero: 0.0034, power: 740, settle: 3.2, overdrive: 1.02, trail: 0.12, offGrip: 0.75, offDrag: 0.5, assist: [0.76, 0.52], assistPace: 0.8 },
  { name: 'Media', grip: 21, aero: 0.0028, brake: 21, brakeAero: 0.0032, power: 900, settle: 2.4, overdrive: 1.07, trail: 0.3, offGrip: 0.5, offDrag: 1, assist: [0.82, 0.58], assistPace: 0.86 },
  { name: 'Pro', grip: 17, aero: 0.0029, brake: 18, brakeAero: 0.0032, power: 1010, settle: 1.7, overdrive: 1.14, trail: 0.42, offGrip: 0.38, offDrag: 1.3, assist: [0.88, 0.64], assistPace: 0.93 },
];
export const latGrip = (d, v) => d.grip + d.aero * v * v;
export const brakeForce = (d, v) => d.brake + d.brakeAero * v * v;
export const TOP_SPEED = 90;

export function buildTrack() {
  const curve = new CatmullRomCurve3(POINTS.map((p) => new Vector3(...p)), true, 'centripetal');
  curve.arcLengthDivisions = 4000;
  const length = curve.getLength();
  const n = Math.round(length / 3);
  const ds = length / n;
  const mk = () => new Float64Array(n);
  const t = { n, ds, length, x: mk(), y: mk(), z: mk(), tx: mk(), tz: mk(), rx: mk(), rz: mk(), h: mk(), k: mk(), slope: mk() };
  const pts = curve.getSpacedPoints(n);
  // Il traguardo sta a metà del rettilineo principale.
  let start = 0, best = Infinity;
  for (let i = 0; i < n; i++) { const d = Math.hypot(pts[i].x - 40, pts[i].z - 300); if (d < best) { best = d; start = i; } }
  for (let i = 0; i < n; i++) { const p = pts[(i + start) % n]; t.x[i] = p.x; t.y[i] = p.y; t.z[i] = p.z; }
  for (let i = 0; i < n; i++) {
    const a = mod(i - 1, n), b = (i + 1) % n;
    const dx = t.x[b] - t.x[a], dz = t.z[b] - t.z[a], l = Math.hypot(dx, dz);
    t.tx[i] = dx / l; t.tz[i] = dz / l; t.rx[i] = -t.tz[i]; t.rz[i] = t.tx[i];
    t.h[i] = Math.atan2(dx, dz); t.slope[i] = (t.y[b] - t.y[a]) / l;
  }
  const raw = mk();
  for (let i = 0; i < n; i++) raw[i] = angle(t.h[(i + 1) % n] - t.h[mod(i - 1, n)]) / (2 * ds);
  for (let i = 0; i < n; i++) { let s = 0; for (let j = -3; j <= 3; j++) s += raw[mod(i + j, n)]; t.k[i] = s / 7; }

  // Barriere: più vicine all'interno delle curve strette, per non ripiegarsi.
  const lim = (sign) => {
    const r = mk(), o = mk();
    for (let i = 0; i < n; i++) { const c = sign * t.k[i]; r[i] = Math.min(HALF_WIDTH + RUNOFF, c > 0 ? 0.62 / c : 99); }
    for (let i = 0; i < n; i++) { let m = 99; for (let j = -8; j <= 8; j++) m = Math.min(m, r[mod(i + j, n)]); o[i] = m; }
    for (let i = 0; i < n; i++) { let s = 0; for (let j = -8; j <= 8; j++) s += o[mod(i + j, n)]; r[i] = s / 17; }
    return r;
  };
  t.wallL = lim(1); t.wallR = lim(-1);
  t.line = racingLine(t);
  setDifficulty(t, 1);
  return t;
}

/** Cambia i numeri della guida e ricalcola le velocità lungo la pista. */
export function setDifficulty(t, index) {
  const d = (t.d = DIFFICULTIES[index]);
  t.v = speedProfile(t, t.line, 0.9, 0.72);
  // Frenata assistita: più margine in curva, staccate anticipate, valida anche fuori traiettoria
  const onLine = speedProfile(t, t.line, ...d.assist), onCentre = speedProfile(t, new Float64Array(t.n), ...d.assist);
  t.vAssist = onLine.map((v, i) => Math.min(v, onCentre[i]));
}

export function angle(a) { return Math.atan2(Math.sin(a), Math.cos(a)); }

/** Traiettoria a curvatura minima: rilassamento prima grossolano, poi fine. */
function racingLine(t) {
  const lim = HALF_WIDTH - 1.7, { n } = t;
  let off = new Float64Array(n);
  for (const [step, iters] of [[8, 4000], [4, 1500], [2, 600], [1, 200]]) {
    const m = Math.floor(n / step), id = Array.from({ length: m }, (_, i) => Math.floor((i * n) / m));
    const o = id.map((i) => off[i]);
    const px = (j) => { j = mod(j, m); return t.x[id[j]] + t.rx[id[j]] * o[j]; };
    const pz = (j) => { j = mod(j, m); return t.z[id[j]] + t.rz[id[j]] * o[j]; };
    for (let q = 0; q < iters; q++) for (let j = 0; j < m; j++) {
      const gx = (-px(j - 2) + 4 * px(j - 1) + 4 * px(j + 1) - px(j + 2)) / 6;
      const gz = (-pz(j - 2) + 4 * pz(j - 1) + 4 * pz(j + 1) - pz(j + 2)) / 6;
      const i = id[j];
      o[j] = clamp((gx - t.x[i]) * t.rx[i] + (gz - t.z[i]) * t.rz[i], -lim, lim);
    }
    const next = new Float64Array(n);
    for (let i = 0; i < n; i++) { const f = (i * m) / n, a = Math.floor(f), w = f - a; next[i] = o[a % m] * (1 - w) + o[(a + 1) % m] * w; }
    off = next;
  }
  return off;
}

/** Velocità massima in ogni punto, data la quota di aderenza e di frenata da usare. */
function speedProfile(t, line, grip, braking) {
  const { n, ds } = t, v = new Float64Array(n), g = 4;
  const p = (i) => { i = mod(i, n); return [t.x[i] + t.rx[i] * line[i], t.z[i] + t.rz[i] * line[i]]; };
  for (let i = 0; i < n; i++) {
    const [ax, az] = p(i - g), [bx, bz] = p(i), [cx, cz] = p(i + g);
    const l1 = Math.hypot(bx - ax, bz - az), l2 = Math.hypot(cx - bx, cz - bz);
    const k = Math.abs(angle(Math.atan2(cx - bx, cz - bz) - Math.atan2(bx - ax, bz - az))) / ((l1 + l2) / 2);
    const den = k - grip * t.d.aero;
    v[i] = den > 0 ? Math.min(TOP_SPEED + 5, Math.sqrt((grip * t.d.grip) / den)) : TOP_SPEED + 5;
  }
  for (let q = 0; q < 2; q++) for (let i = n - 1; i >= 0; i--) {
    const nx = v[(i + 1) % n];
    v[i] = Math.min(v[i], Math.sqrt(nx * nx + 2 * braking * brakeForce(t.d, nx) * ds));
  }
  return v;
}

/** Interpola un array campionato lungo la pista alla distanza s. */
export function at(t, arr, s) {
  const f = mod(s, t.length) / t.ds, i = Math.floor(f), w = f - i;
  return arr[i % t.n] * (1 - w) + arr[(i + 1) % t.n] * w;
}

export function pointAt(t, s, lat) {
  return { x: at(t, t.x, s) + at(t, t.rx, s) * lat, y: at(t, t.y, s), z: at(t, t.z, s) + at(t, t.rz, s) * lat };
}
