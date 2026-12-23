import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SUN, buildSea, buildSky } from './sky.js';
import { HALF_WIDTH, KERB, at, clamp, mod, pointAt, smooth } from './track.js';

const SEA = -2.2;

export function rng(seed) { let a = seed; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

function canvasTex(w, h, draw, { repeat = true, srgb = true } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
function noise(x, y) {
  const i = Math.floor(x), j = Math.floor(y), u = smooth(0, 1, x - i), v = smooth(0, 1, y - j);
  return (hash(i, j) * (1 - u) + hash(i + 1, j) * u) * (1 - v) + (hash(i, j + 1) * (1 - u) + hash(i + 1, j + 1) * u) * v;
}
const fbm = (x, y) => noise(x, y) * 0.55 + noise(x * 2.1, y * 2.1) * 0.3 + noise(x * 4.3, y * 4.3) * 0.15;

/** Rumore ripetibile senza giunture: r = macchie larghe, g = medie, b = grana fine. */
function noiseTex(rand) {
  const N = 256, lat = (k) => Float32Array.from({ length: k * k }, rand), layer = (k) => { const L = lat(k); return (x, y) => { const X = (x / N) * k, Y = (y / N) * k, i = Math.floor(X), j = Math.floor(Y), u = smooth(0, 1, X - i), v = smooth(0, 1, Y - j), q = (a, b) => L[((b % k) * k + (a % k))]; return (q(i, j) * (1 - u) + q(i + 1, j) * u) * (1 - v) + (q(i, j + 1) * (1 - u) + q(i + 1, j + 1) * u) * v; }; };
  const mk = (ks) => { const ls = ks.map(layer); return (x, y) => ls.reduce((a, l, i) => a + l(x, y) * 0.5 ** i, 0) / (2 - 0.5 ** (ks.length - 1)); };
  const R = mk([4, 8, 16, 32, 64]), G = mk([16, 32, 64, 128]), B = mk([128, 256]), d = new Uint8Array(N * N * 4), con = (v) => 255 * clamp((v - 0.5) * 1.7 + 0.5, 0, 1);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) d.set([con(R(x, y)), con(G(x, y)), con(B(x, y)), 255], (y * N + x) * 4);
  const t = new THREE.DataTexture(d, N, N); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}
/** Aggiunge a un materiale dettaglio legato alla posizione nel mondo (P), con la stessa luce e le stesse ombre. */
function detail(mat, tex, glsl) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uN = { value: tex };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 P;').replace('#include <project_vertex>', `#include <project_vertex>
      #ifdef USE_INSTANCING
        P = ( modelMatrix * instanceMatrix * vec4( transformed, 1. ) ).xyz;
      #else
        P = ( modelMatrix * vec4( transformed, 1. ) ).xyz;
      #endif`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 P; uniform sampler2D uN;').replace('#include <color_fragment>', `#include <color_fragment>\n{ float D = distance( P, cameraPosition ); vec3 k = vec3( 1. );\n${glsl}\ndiffuseColor.rgb *= k; }`);
  };
  mat.customProgramCacheKey = () => glsl;
  return mat;
}
const GRASS = `
  vec3 a = texture2D( uN, P.xz / 7.3 ).rgb, b = texture2D( uN, P.zx / 61. ).rgb, c = texture2D( uN, P.xz / 410. + .3 ).rgb;
  float near = exp( -D / 28. );
  k *= .62 + a.g * .34 + b.r * .42 + ( texture2D( uN, P.xz / 1.1 ).b - .5 ) * .9 * near;
  k *= mix( vec3( .84, 1.02, .74 ), vec3( 1.2, 1.06, .86 ), smoothstep( .3, .72, c.r * .6 + b.g * .4 ) );`;

export function buildWorld(scene, renderer, track) {
  const rand = rng(7), T = track, n = T.n, N3 = noiseTex(rng(21));

  // ---------- Luce e cielo ----------
  buildSky(scene, renderer);
  const sun = new THREE.DirectionalLight('#ffdcae', 3.7);
  sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -75, right: 75, top: 75, bottom: -75, near: 10, far: 420 });
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.06;
  scene.add(sun, sun.target);

  // ---------- Terreno ----------
  const nearest = (x, z) => {
    let bd = Infinity, bi = 0;
    for (let i = 0; i < n; i += 5) { const d = (T.x[i] - x) ** 2 + (T.z[i] - z) ** 2; if (d < bd) { bd = d; bi = i; } }
    return [Math.sqrt(bd), T.y[bi], bi];
  };
  const natural = (x, z) => {
    const inland = smooth(300, -900, z);
    return 4 + inland * 70 + Math.max(0, fbm(x / 260 + 9, z / 260) - 0.35) * 150 * smooth(120, -700, z)
      + smooth(700, 1300, Math.abs(x)) * 60 * smooth(420, 100, z) - smooth(330, 460, z) * 22;
  };
  const ground = (x, z) => {
    const [d, y] = nearest(x, z);
    return THREE.MathUtils.lerp(y - 1.6, natural(x, z), smooth(30, 125, d));
  };
  const size = 3000, seg = 230;
  const tg = new THREE.PlaneGeometry(size, size, seg, seg).rotateX(-Math.PI / 2);
  const P = tg.attributes.position, col = new Float32Array(P.count * 3);
  for (let i = 0; i < P.count; i++) P.setY(i, ground(P.getX(i), P.getZ(i)));
  tg.computeVertexNormals();
  const N = tg.attributes.normal, c = new THREE.Color();
  const grassA = new THREE.Color('#7f9447'), grassB = new THREE.Color('#a9a555'), scrub = new THREE.Color('#4f6f3d'), rock = new THREE.Color('#b19877'), sand = new THREE.Color('#e3c792');
  for (let i = 0; i < P.count; i++) {
    const x = P.getX(i), y = P.getY(i), z = P.getZ(i);
    c.copy(grassA).lerp(grassB, fbm(x / 70, z / 70)).lerp(scrub, smooth(0.4, 0.62, fbm(x / 120 + 40, z / 120)) * 0.75);
    c.lerp(rock, smooth(0.8, 0.62, N.getY(i))).lerp(sand, smooth(1.2, -0.8, y));
    c.toArray(col, i * 3);
  }
  tg.setAttribute('color', new THREE.BufferAttribute(col, 3));
  // Sui pendii le fasce liguri: gradoni con il muretto a secco
  const terrain = new THREE.Mesh(tg, detail(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, envMapIntensity: 0.55 }), N3, `${GRASS}
    float up = normalize( cross( dFdx( P ), dFdy( P ) ) ).y; up = abs( up );
    float hill = smoothstep( .985, .95, up ) * smoothstep( 9., 16., P.y ) * smoothstep( .42, .6, c.g + b.r * .2 );
    float t = fract( P.y / 5.2 + b.r * .5 ), w = smoothstep( 0., .05, t ) * smoothstep( .27, .2, t );
    diffuseColor.rgb = mix( diffuseColor.rgb, vec3( .42, .36, .27 ) * ( .7 + a.g * .6 ), w * hill * .8 );
    k *= 1. - hill * .3 * smoothstep( .27, .3, t ) * smoothstep( .5, .3, t );
    float bush = smoothstep( .56, .68, texture2D( uN, P.xz / 34. ).g ) * smoothstep( 60., 200., D ); k *= 1. - bush * vec3( .5, .38, .5 );`));
  terrain.receiveShadow = true; scene.add(terrain);

  // ---------- Mare ----------
  const waves = canvasTex(256, 256, (g, w, h) => {
    const im = g.createImageData(w, h), k = (Math.PI * 2) / 256;
    const comps = Array.from({ length: 22 }, () => [Math.round((rand() - 0.5) * 18), Math.round((rand() - 0.5) * 26), rand() * 6.28, 0.35 + rand()]);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let dx = 0, dy = 0;
      for (const [a, b, p, q] of comps) { const s = Math.cos((a * x + b * y) * k + p) * q; dx += a * s; dy += b * s; }
      im.data.set([128 + dx * 1.1, 128 + dy * 1.1, 235, 255], (y * w + x) * 4);
    }
    g.putImageData(im, 0, 0);
  }, { srgb: false });
  // La quota del terreno, letta dal mare per fondali e schiuma
  const hts = new THREE.DataTexture(Uint16Array.from({ length: P.count }, (_, i) => THREE.DataUtils.toHalfFloat(P.getY(i))), seg + 1, seg + 1, THREE.RedFormat, THREE.HalfFloatType);
  hts.minFilter = hts.magFilter = THREE.LinearFilter; hts.needsUpdate = true;
  const seaTime = buildSea(scene, waves, hts, size, SEA);

  // ---------- Nastri lungo la pista ----------
  const ribbon = (fa, fb, { va = 0, vb = 1, uLen = 10, color, from = 0, count = n } = {}) => {
    const pos = [], uv = [], cl = [], idx = [];
    for (let q = 0; q <= count; q++) {
      const i = mod(from + q, n);
      for (const [f, v] of [[fa, va], [fb, vb]]) {
        const [lat, dy] = f(i);
        pos.push(T.x[i] + T.rx[i] * lat, T.y[i] + dy, T.z[i] + T.rz[i] * lat); uv.push((q * T.ds) / uLen, v);
        if (color) cl.push(...color(i, lat));
      }
      if (q < count) { const a = q * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    if (color) g.setAttribute('color', new THREE.Float32BufferAttribute(cl, 3));
    g.setIndex(idx); g.computeVertexNormals();
    return g;
  };
  const addMesh = (g, m, shadow = true) => { const o = new THREE.Mesh(g, m); o.receiveShadow = shadow; scene.add(o); return o; };

  const asphalt = canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#5c5b5c'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 26000; i++) { const v = 62 + rand() * 62; g.fillStyle = `rgba(${v},${v},${v + 4},.45)`; g.fillRect(rand() * w, rand() * h, 1.6, 1.6); }
    for (let i = 0; i < 12; i++) { g.fillStyle = `rgba(35,36,42,${rand() * 0.1})`; g.fillRect(0, rand() * h, w, 10 + rand() * 40); }
    g.fillStyle = '#f2efe6'; g.fillRect(0, 7, w, 7); g.fillRect(0, h - 14, w, 7);
  });
  addMesh(ribbon(() => [-HALF_WIDTH, 0], () => [HALF_WIDTH, 0], { uLen: 14 }), detail(new THREE.MeshStandardMaterial({ map: asphalt, roughness: 0.84, envMapIntensity: 0.55, side: THREE.DoubleSide }), N3, `
    float near = exp( -D / 14. ), b = texture2D( uN, P.xz / 9. ).g, c = texture2D( uN, P.zx / 83. ).r;
    k *= .8 + b * .22 + c * .24; k += ( texture2D( uN, P.xz / .62 ).b - .5 ) * 1.1 * near + ( texture2D( uN, P.zx / 2.3 ).b - .5 ) * .35 * exp( -D / 45. );
    float crack = abs( texture2D( uN, P.xz / 37. ).g - .5 ); k *= 1. - .3 * smoothstep( .012, .0, crack ) * smoothstep( .5, .62, c ) * exp( -D / 60. );`));

  const rubberTex = canvasTex(8, 64, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, 'rgba(20,20,24,0)'); gr.addColorStop(0.3, 'rgba(20,20,24,.5)'); gr.addColorStop(0.5, 'rgba(20,20,24,.25)'); gr.addColorStop(0.7, 'rgba(20,20,24,.5)'); gr.addColorStop(1, 'rgba(20,20,24,0)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
  });
  addMesh(ribbon((i) => [T.line[i] - 1.7, 0.012], (i) => [T.line[i] + 1.7, 0.012]), new THREE.MeshStandardMaterial({ map: rubberTex, transparent: true, depthWrite: false, roughness: 0.7, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));

  // Vie di fuga: erba, ghiaia all'esterno delle curve
  const gA = new THREE.Color('#8fa04c'), gB = new THREE.Color('#7d9145'), gravel = new THREE.Color('#dcc296');
  const vergeCol = (side) => (i) => {
    const out = Math.max(0, ...[-9, -4, 0, 4, 9].map((j) => T.k[mod(i + j, n)] * side));
    c.copy(Math.floor(i / 5) % 2 ? gA : gB).lerp(gravel, smooth(0.006, 0.011, out));
    return [c.r, c.g, c.b];
  };
  const vergeMat = detail(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, envMapIntensity: 0.55, side: THREE.DoubleSide }), N3, GRASS);
  for (const side of [1, -1]) {
    const wall = side > 0 ? T.wallR : T.wallL, color = vergeCol(side);
    addMesh(ribbon(() => [side * (HALF_WIDTH - 0.1), -0.03], (i) => [side * (wall[i] + 0.4), -0.05], { color }), vergeMat);
    addMesh(ribbon((i) => [side * (wall[i] + 0.4), -0.05], (i) => [side * (wall[i] + (wall[i] > 17 ? 17 : 6)), -3.2], { color: () => [gB.r, gB.g, gB.b] }), vergeMat);
  }

  // Cordoli
  const kerbTex = canvasTex(64, 8, (g) => { g.fillStyle = '#d2372c'; g.fillRect(0, 0, 32, 8); g.fillStyle = '#f7f1e4'; g.fillRect(32, 0, 32, 8); });
  const kerbMat = new THREE.MeshStandardMaterial({ map: kerbTex, roughness: 0.6, side: THREE.DoubleSide });
  const stretches = (test) => { const on = Array.from({ length: n }, (_, i) => test(i)), o = []; for (let i = 0; i < n; i++) if (on[i] && !on[mod(i - 1, n)]) { let len = 0; while (on[mod(i + len, n)] && len < n) len++; o.push([i, len]); } return o; };
  const kerbs = [], tyres = [];
  for (const side of [1, -1]) {
    const wall = side > 0 ? T.wallR : T.wallL;
    for (const [from, count] of stretches((i) => [-7, 0, 7].some((j) => Math.abs(T.k[mod(i + j, n)]) > 0.0055))) kerbs.push(ribbon(() => [side * HALF_WIDTH, 0.015], () => [side * (HALF_WIDTH + KERB), 0.07], { uLen: 3, from, count }));
    // Protezioni di gomme all'esterno delle curve
    for (const [from, count] of stretches((i) => [-6, 0, 6].some((j) => T.k[mod(i + j, n)] * side > 0.0095))) {
      tyres.push(ribbon((i) => [side * (wall[i] - 0.42), -0.06], (i) => [side * (wall[i] - 0.36), 1.12], { uLen: 5.12, from, count }), ribbon((i) => [side * (wall[i] - 0.36), 1.12], (i) => [side * (wall[i] + 0.02), 1.16], { uLen: 5.12, va: 0.94, vb: 0.99, from, count }));
    }
  }
  addMesh(mergeGeometries(kerbs), kerbMat);
  const tyreTex = canvasTex(1024, 256, (g, w, h) => {
    g.fillStyle = '#0c0c0e'; g.fillRect(0, 0, w, h);
    for (let x = 0; x < 8; x++) for (let y = 0; y < 5; y++) {
      const X = x * 128 + 3, Y = y * 51 + 2, paint = y > 0 && y < 4 ? (x % 4 < 2 ? [210, 55, 44] : [240, 234, 222]) : [44, 45, 50], gr = g.createLinearGradient(X, 0, X + 122, 0);
      const c = (k) => `rgb(${paint.map((v) => Math.round(v * k * (0.9 + rand() * 0.1))).join(',')})`; gr.addColorStop(0, c(0.35)); gr.addColorStop(0.35, c(1)); gr.addColorStop(0.65, c(0.95)); gr.addColorStop(1, c(0.3));
      g.fillStyle = gr; g.beginPath(); g.roundRect(X, Y, 122, 47, 18); g.fill(); g.fillStyle = 'rgba(0,0,0,.28)'; g.fillRect(X, Y + 22, 122, 3);
    }
  });
  addMesh(mergeGeometries(tyres), new THREE.MeshStandardMaterial({ map: tyreTex, roughness: 0.85, side: THREE.DoubleSide })).castShadow = true;

  // Barriere con sponsor (inventati)
  const ads = [['Pesto Turbo', '#2f7d4f', '#fff6df'], ['Focaccia Motori', '#f4c13d', '#17305c'], ['Olio Ponente', '#f7f1e4', '#1c6f8c'], ['Chinotto 1000', '#17305c', '#f4c13d'], ['Gelati Tramonto', '#e8683a', '#fff6df'], ['Radio Lanterna', '#1c8ba3', '#fff6df']];
  const adTex = canvasTex(4096, 128, (g, w, h) => ads.forEach(([s, bg, fg], i) => {
    const W = w / ads.length; g.fillStyle = bg; g.fillRect(i * W, 0, W + 1, h);
    g.fillStyle = fg; g.font = '64px "Bowlby One"'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(s, (i + 0.5) * W, h / 2 + 4, W - 40);
  }));
  const adFlip = adTex.clone(); adFlip.repeat.x = -1; adFlip.needsUpdate = true;
  for (const [side, map] of [[-1, adTex], [1, adFlip]]) {
    const wall = side > 0 ? T.wallR : T.wallL, m = new THREE.MeshStandardMaterial({ map, roughness: 0.6, side: THREE.DoubleSide });
    const uLen = T.length / Math.round(T.length / 72);
    const w = addMesh(ribbon((i) => [side * wall[i], -0.1], (i) => [side * wall[i], 1.15], { uLen }), m); w.castShadow = true;
    addMesh(ribbon((i) => [side * (wall[i] - 0.06), 1.15], (i) => [side * (wall[i] + 0.3), 1.15]), new THREE.MeshStandardMaterial({ color: '#f7f1e4', side: THREE.DoubleSide }));
  }

  // ---------- Traguardo e griglia ----------
  const flat = (w, l, s, lat, mat, dy = 0.02) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, l).rotateX(-Math.PI / 2), mat), p = pointAt(T, s, lat);
    m.position.set(p.x, p.y + dy, p.z); m.rotation.y = Math.atan2(at(T, T.tx, s), at(T, T.tz, s)); m.receiveShadow = true; scene.add(m); return m;
  };
  const chk = canvasTex(128, 32, (g) => { for (let y = 0; y < 4; y++) for (let x = 0; x < 16; x++) { g.fillStyle = (x + y) % 2 ? '#15161a' : '#f7f1e4'; g.fillRect(x * 8, y * 8, 8, 8); } });
  flat(HALF_WIDTH * 2, 3.4, 0, 0, new THREE.MeshStandardMaterial({ map: chk, roughness: 0.8 }));
  const white = new THREE.MeshStandardMaterial({ color: '#f2efe6', roughness: 0.8 });
  for (let i = 0; i < 10; i++) { const s = -(10 + i * 9) + 3.1, lat = i % 2 ? 3.4 : -3.4; flat(2.7, 0.18, s, lat, white); for (const e of [-1.3, 1.3]) flat(0.14, 1.6, s - 0.8, lat + e, white); }

  const g0 = pointAt(T, 0, 0), h0 = Math.atan2(at(T, T.tx, 0), at(T, T.tz, 0));
  const gantry = new THREE.Group(); gantry.position.set(g0.x, g0.y, g0.z); gantry.rotation.y = h0; scene.add(gantry);
  const navy = new THREE.MeshStandardMaterial({ color: '#17305c', roughness: 0.5 });
  const box = (w, h, d, x, y, z, m, parent = gantry) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); b.castShadow = true; parent.add(b); return b; };
  box(0.6, 8, 0.6, -10.5, 4, 0, navy); box(0.6, 8, 0.6, 10.5, 4, 0, navy);
  const title = canvasTex(2048, 200, (g, w, h) => { g.fillStyle = '#f4c13d'; g.fillRect(0, 0, w, h); g.fillStyle = '#17305c'; g.font = '118px "Bowlby One"'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('Gran Premio della Riviera', w / 2, h / 2 + 8, w - 80); });
  const tm = new THREE.MeshStandardMaterial({ map: title, roughness: 0.6 });
  box(21.6, 2.1, 0.8, 0, 8, 0, [navy, navy, navy, navy, tm, tm]);
  box(6.6, 1.3, 0.4, 0, 6.2, -0.4, new THREE.MeshStandardMaterial({ color: '#1a1b20', roughness: 0.6 }));
  const lights = Array.from({ length: 5 }, (_, i) => {
    const m = new THREE.Mesh(new THREE.CircleGeometry(0.42, 24), new THREE.MeshStandardMaterial({ color: '#3b1512', emissive: '#ff2412', emissiveIntensity: 0, roughness: 0.4 }));
    m.position.set((2 - i) * 1.2, 6.2, -0.62); m.rotation.y = Math.PI; gantry.add(m); return m;
  });

  // ---------- Tribune ----------
  const people = [], flags = [], roofs = [], conc = new THREE.MeshStandardMaterial({ color: '#cfc3ae', roughness: 0.9 });
  const canopy = new THREE.MeshStandardMaterial({ color: '#f7f1e4', roughness: 0.7, side: THREE.DoubleSide });
  const stand = (s, side, len) => {
    const i = Math.floor(mod(s, T.length) / T.ds), off = (side > 0 ? T.wallR[i] : T.wallL[i]) + 5, p = pointAt(T, s, side * off);
    const g = new THREE.Group(); g.position.set(p.x, p.y, p.z); g.rotation.y = T.h[i] + (side > 0 ? -Math.PI / 2 : Math.PI / 2); scene.add(g); g.updateMatrixWorld();
    for (let r = 0; r < 9; r++) {
      box(len, 5 + r * 0.8, 1.05, 0, -1.5 + r * 0.4, r * 1.05, conc, g).receiveShadow = true;
      for (let x = -len / 2 + 0.6; x < len / 2; x += 0.78) if (rand() < 0.8) people.push(new THREE.Vector3(x + rand() * 0.2, 1.42 + r * 0.8, r * 1.05).applyMatrix4(g.matrixWorld));
    }
    const roof = box(len + 1, 0.22, 11, 0, 13.4, 4.6, canopy, g); roof.rotation.x = 0.1; roofs.push(roof);
    for (let x = -len / 2; x <= len / 2; x += len / 4) {
      box(0.3, 14.5, 0.3, x, 6, 9.6, navy, g); box(0.09, 3.6, 0.09, x, 15.6, -0.6, navy, g);
      flags.push({ p: new THREE.Vector3(x, 16.7, -0.6).applyMatrix4(g.matrixWorld), r: 0.5, c: ['#d2372c', '#f4c13d', '#1f6fb5', '#1f6b47', '#e8683a'][flags.length % 5] });
    }
  };
  stand(-150, -1, 80); stand(-55, -1, 80); stand(45, -1, 80); stand(140, -1, 80);
  // Una tribuna all'esterno delle staccate più dure
  const corners = [];
  for (let i = 0; i < n; i++) { let isMin = T.v[i] < 58; for (let j = -40; j <= 40 && isMin; j++) if (T.v[mod(i + j, n)] < T.v[i]) isMin = false; if (isMin && !corners.some((q) => Math.abs(q - i) < 40)) corners.push(i); }
  for (const i of corners) if (Math.min(i, n - i) * T.ds > 260 && rand() < 0.75) {
    const side = Math.sign(T.k[i]) || 1, p = pointAt(T, i * T.ds, side * 30);
    if (nearest(p.x, p.z)[0] > 24) stand(i * T.ds, side, 30);
  }
  // Pubblico che esulta, bandiere ed erba al vento: si muovono nella scheda grafica, senza costo per la CPU
  const clockU = { value: 0 };
  const sway = (mat, glsl) => { mat.onBeforeCompile = (sh) => { sh.uniforms.uTime = clockU; sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;').replace('#include <begin_vertex>', `#include <begin_vertex>\n{ vec3 o = instanceMatrix[3].xyz; float h = fract( sin( dot( o.xz, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 );\n${glsl} }`); }; mat.customProgramCacheKey = () => glsl; return mat; };
  const m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), s3 = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  // Istanze divise in settori: la scena disegna (e ombreggia) solo quelli inquadrati
  const inst = (geo, mat, list, shadow = true, cellSize = 230) => {
    const cells = new Map(), made = [];
    for (const o of list) { const k = `${Math.floor(o.p.x / cellSize)},${Math.floor(o.p.z / cellSize)}`; if (!cells.has(k)) cells.set(k, []); cells.get(k).push(o); }
    for (const cell of cells.values()) {
      const im = new THREE.InstancedMesh(geo, mat, cell.length);
      cell.forEach((o, i) => { im.setMatrixAt(i, m4.compose(o.p, q4.setFromAxisAngle(up, o.r ?? 0), o.s ?? s3.set(1, 1, 1))); if (o.c) im.setColorAt(i, c.set(o.c)); });
      im.castShadow = shadow; im.receiveShadow = true; im.computeBoundingSphere(); scene.add(im); made.push(im);
    }
    return made;
  };
  const shirts = ['#f7f1e4', '#d2372c', '#f4c13d', '#1c8ba3', '#17305c', '#e8683a', '#2f7d4f', '#efb7a0'];
  const person = (mergeAll([[new THREE.BoxGeometry(0.44, 0.62, 0.3), '#ffffff'], [new THREE.OctahedronGeometry(0.17).translate(0, 0.46, 0), '#d9a47e']]));
  inst(person, sway(new THREE.MeshLambertMaterial({ vertexColors: true }), 'transformed.y += step( .45, h ) * max( 0., sin( uTime * ( 5. + h * 4. ) + h * 40. ) ) * .2; transformed.x += sin( uTime * 1.7 + h * 30. ) * .04;'), people.map((p) => ({ p, c: shirts[Math.floor(rand() * shirts.length)] })), false);

  inst(new THREE.PlaneGeometry(2.3, 1.3, 8, 1).translate(1.2, 0, 0), sway(new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }), 'float q = position.x; transformed.z += sin( q * 2.6 - uTime * 7. + h * 6. ) * .16 * q; transformed.y += sin( q * 1.7 - uTime * 5. ) * .05 * q;'), flags, false);

  // ---------- Vegetazione ----------
  const spots = (count, test) => { const o = []; for (let k = 0; k < count * 30 && o.length < count; k++) { const x = (rand() - 0.5) * 2200, z = -1250 + rand() * 1650; const [d] = nearest(x, z); if (d < 34) continue; const y = ground(x, z); if (y < 0.6 || !test(x, y, z, d)) continue; o.push({ p: new THREE.Vector3(x, y - 0.3, z), d }); } return o; };
  const freeOfStands = (x, z) => !(z < 285 && z > 245 && Math.abs(x - 30) < 240);
  // Chiome irregolari: scure sotto, chiare dove prendono il sole
  const blob = (R, k, x, y, z, d = 1) => { const g = new THREE.IcosahedronGeometry(R, d), q = g.attributes.position; for (let i = 0; i < q.count; i++) { const f = 0.86 + 0.28 * hash(Math.round(q.getX(i) * 9) + x, Math.round(q.getZ(i) * 9) + q.getY(i)); q.setXYZ(i, q.getX(i) * f, q.getY(i) * f * k, q.getZ(i) * f); } return g.translate(x, y, z); };
  const shaded = (g, lo = 0.5, hi = 1.25) => { const N = g.attributes.normal, C = g.attributes.color; for (let i = 0; i < N.count; i++) { const k = lo + (hi - lo) * smooth(-0.7, 0.9, N.getY(i)); C.setXYZ(i, C.getX(i) * k, C.getY(i) * k, C.getZ(i) * k * 0.95); } return g; };
  const limb = (x, z, y0, y1) => new THREE.CylinderGeometry(0.09, 0.15, 1, 5).applyMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(x, y1 - y0, z).normalize())).multiply(new THREE.Matrix4().makeScale(1, Math.hypot(x, y1 - y0, z), 1))).translate(x / 2, (y0 + y1) / 2, z / 2);
  const pine = shaded(mergeAll([
    [new THREE.CylinderGeometry(0.2, 0.42, 7.6, 7).translate(0, 3.8, 0), '#8a5f45'], [limb(1.9, 0.9, 6, 8.6), '#7c5338'], [limb(-1.8, 1, 5.7, 8.4), '#7c5338'], [limb(0.2, -2, 6.2, 8.6), '#7c5338'],
    [blob(3, 0.36, 0, 9.5, 0), '#4f7c3c'], [blob(2.3, 0.4, 2.3, 8.9, 1.1), '#5c8a43'], [blob(2.2, 0.4, -2.2, 8.7, 1.3), '#4a7539'], [blob(2.4, 0.38, 0.2, 8.9, -2.3), '#557f3d'],
  ]));
  const cyp = shaded(mergeAll([[new THREE.CylinderGeometry(0.2, 0.25, 1.4, 5).translate(0, 0.7, 0), '#6b4a34'], [blob(1.25, 3.7, 0, 5.2, 0), '#3a6843']]), 0.6, 1.15);
  const bush = shaded(mergeAll([[blob(1, 0.72, 0, 0.4, 0), '#ffffff']]), 0.45, 1.2);
  const vary = (o, a, b) => { const k = a + rand() * (b - a); return { ...o, r: rand() * 6.28, s: new THREE.Vector3(k, k * (0.9 + rand() * 0.25), k) }; };
  const leaf = detail(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, envMapIntensity: 0.6 }), N3, 'k *= .55 + texture2D( uN, ( P.xz + P.y ) / 5.5 ).g * .5 + texture2D( uN, vec2( P.x + P.z, P.y ) / 2.1 ).b * .42;');
  inst(pine, leaf, spots(720, (x, y, z, d) => freeOfStands(x, z) && (d < 130 || rand() < 0.45) && fbm(x / 90 + 5, z / 90) > 0.42).map((o) => vary(o, 0.75, 1.5)));
  inst(cyp, leaf, spots(330, (x, y, z) => freeOfStands(x, z) && fbm(x / 70 + 60, z / 70) > 0.5).map((o) => vary(o, 0.8, 1.5)));

  const macchia = ['#5d7f3f', '#6d8a45', '#4d7240', '#87904d', '#a98f3f'];
  inst(bush, leaf, spots(1500, (x, y, z, d) => freeOfStands(x, z) && (d < 160 || rand() < 0.5) && fbm(x / 60 + 20, z / 60 + 7) > 0.46).map((o) => ({ ...vary(o, 0.8, 2.6), c: macchia[Math.floor(rand() * 5)] })), false);

  // Ciuffi e papaveri a bordo pista: vicini danno il senso della velocità, lontani non si disegnano
  const blades = []; for (let i = 0; i < 9; i++) { const a = i * 2.4, r0 = 0.03 + (i % 4) * 0.05, h = 0.16 + (i % 3) * 0.07, x = Math.cos(a) * r0, z = Math.sin(a) * r0, w = 0.05; blades.push(x - w * Math.sin(a), 0, z + w * Math.cos(a), x + w * Math.sin(a), 0, z - w * Math.cos(a), x * 2.1, h, z * 2.1); }
  const tuftGeo = (flower) => {
    const g = new THREE.BufferGeometry(), pos = [...blades], col = []; for (let i = 0; i < 9; i++) col.push(0.62, 0.64, 0.6, 0.62, 0.64, 0.6, 1.2, 1.2, 1);
    if (flower) for (const [x, y, z] of [[0.12, 0.36, 0.05], [-0.1, 0.3, 0.12], [0.02, 0.4, -0.13]]) for (const a of [0, 2.1]) { const c = Math.cos(a) * 0.055, q = Math.sin(a) * 0.055; pos.push(x - c, y, z - q, x + c, y, z + q, x, y + 0.075, z); for (let k = 0; k < 3; k++) col.push(...flower); }
    // Ogni filo ha due facce con la normale in su: prende la stessa luce del prato
    for (let t = 0, m = pos.length; t < m; t += 9) for (const k of [0, 6, 3]) { pos.push(pos[t + k], pos[t + k + 1], pos[t + k + 2]); col.push(col[t + k], col[t + k + 1], col[t + k + 2]); }
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); return g;
  };
  const tufts = [[], [], []];
  for (let i = 0; i < n; i++) for (const side of [1, -1]) for (let k = 0; k < 6; k++) {
    const wall = side > 0 ? T.wallR[i] : T.wallL[i]; if (T.k[i] * side > 0.004) continue;
    const near = rand() < 0.5, lat = near ? wall - 0.15 - rand() * 0.9 : HALF_WIDTH + 1.7 + rand() * (wall - HALF_WIDTH - 2), p = pointAt(T, (i + rand()) * T.ds, side * lat), q = 0.7 + rand() * (near ? 1.1 : 0.4);
    tufts[near && rand() < 0.3 ? (rand() < 0.75 ? 1 : 2) : 0].push({ p: new THREE.Vector3(p.x, p.y - 0.05, p.z), r: rand() * 6.28, s: new THREE.Vector3(q, q, q), c: ['#8fa350', '#7f9a45', '#a8a657'][Math.floor(rand() * 3)] });
  }
  const tuftMat = sway(new THREE.MeshLambertMaterial({ vertexColors: true }), 'transformed.xz += position.y * .35 * vec2( sin( uTime * 2.1 + o.x * .3 ), cos( uTime * 1.7 + o.z * .3 ) );');
  const tuftCells = [null, [4.5, 0.25, 0.1], [2.6, 2.3, 0.9]].flatMap((f, i) => inst(tuftGeo(f), tuftMat, tufts[i], false, 60));

  // ---------- Borgo ----------
  const facade = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);
    for (let y = 0; y < 4; y++) for (let x = 0; x < 3; x++) { const X = 24 + x * 80, Y = 16 + y * 62; g.fillStyle = '#3f7a5c'; g.fillRect(X - 9, Y, 9, 36); g.fillRect(X + 24, Y, 9, 36); g.fillStyle = '#4b4f5c'; g.fillRect(X, Y, 24, 36); g.fillStyle = 'rgba(0,0,0,.12)'; g.fillRect(X - 10, Y + 36, 44, 4); }
  });
  const paints = ['#eeb08f', '#f3d08a', '#e58d6d', '#f2e2bf', '#e9a5a0', '#d9b36a', '#f0c3a6', '#c96f52'];
  const houses = [], tops = [];
  const village = (cx, cz, r, count) => { for (let k = 0; k < count * 12 && houses.length < 400 && count > 0; k++) {
    const a = rand() * 6.28, q = Math.sqrt(rand()) * r, x = cx + Math.cos(a) * q, z = cz + Math.sin(a) * q;
    if (nearest(x, z)[0] < 46 || houses.some((h) => Math.hypot(h.p.x - x, h.p.z - z) < 13)) continue;
    const y = ground(x, z); if (y < 1.5) continue;
    const H = 9 + rand() * 11, w = 9 + rand() * 4, d = 8 + rand() * 4, ro = Math.round(rand() * 8) * 0.12;
    houses.push({ p: new THREE.Vector3(x, y + H / 2 - 2, z), r: ro, s: new THREE.Vector3(w, H + 4, d), c: paints[Math.floor(rand() * paints.length)] });
    tops.push({ p: new THREE.Vector3(x, y + H + 1.2, z), r: ro, s: new THREE.Vector3(w * 1.08, 2.6, d * 1.08) }); count--;
  } };
  village(620, 60, 130, 60); village(60, -110, 70, 14); village(-420, 20, 80, 26); village(-60, -460, 150, 45); village(560, -420, 130, 34); village(-740, 60, 140, 40);
  inst(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ map: facade, roughness: 0.95 }), houses);
  inst(new THREE.ConeGeometry(0.7072, 1, 4).rotateY(Math.PI / 4), new THREE.MeshStandardMaterial({ color: '#bf5f3d', roughness: 0.95, flatShading: true }), tops);

  // ---------- Barche ----------
  const boat = (mergeAll([[squash(new THREE.CylinderGeometry(1.7, 0.9, 1.8, 10).scale(1, 1, 3.2), 1), '#f7f1e4'], [new THREE.CylinderGeometry(0.09, 0.09, 15, 5).translate(0, 8, 0.6), '#8a6a4a'], [sail(0.2, 13.5, -5), '#fffaf0'], [sail(1, 11.5, 5.4), '#e8683a']]));
  inst(boat, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide }), Array.from({ length: 46 }, () => { const k = 0.8 + rand() * 1.1; return { p: new THREE.Vector3(-900 + rand() * 1900, SEA + 0.4, 430 + rand() * rand() * 900), r: 0.6 + rand() * 1.2, s: new THREE.Vector3(k, k, k) }; }), false);

  // ---------- Cartelli di distanza prima delle staccate ----------
  for (const i of corners) {
    let j = i; while (T.v[mod(j - 1, n)] > T.v[mod(j, n)] || Math.abs(T.k[mod(j, n)]) > 0.006) { j--; if (i - j > 120) break; }
    let turn = j; while (Math.abs(T.k[mod(turn, n)]) < 0.006 && turn < i) turn++;
    if (T.v[mod(j, n)] - T.v[i] < 18) continue;
    const side = Math.sign(T.k[i]) || 1;
    for (const d of [150, 100, 50]) {
      const s = turn * T.ds - d, idx = mod(Math.floor(s / T.ds), n);
      if (Math.abs(T.k[idx]) > 0.008) continue;
      const p = pointAt(T, s, side * (HALF_WIDTH + 3.4)), g = new THREE.Group(); g.position.set(p.x, p.y, p.z); g.rotation.y = T.h[idx] + Math.PI; scene.add(g);
      const tex = canvasTex(128, 96, (k) => { k.fillStyle = '#f7f1e4'; k.fillRect(0, 0, 128, 96); k.fillStyle = '#17305c'; k.font = '56px "Bowlby One"'; k.textAlign = 'center'; k.textBaseline = 'middle'; k.fillText(d, 64, 52); }, { repeat: false });
      box(1.7, 1.2, 0.08, 0, 1.5, 0, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8 }), g); box(0.1, 1, 0.1, 0, 0.5, 0, navy, g);
    }
  }

  let light = false;
  return {
    lights,
    /** Per i dispositivi lenti: niente ciuffi d'erba e ombre a metà risoluzione. */
    lighten() { if (light) return; light = true; sun.shadow.mapSize.set(1024, 1024); sun.shadow.map?.dispose(); sun.shadow.map = null; },
    setLights(k) { lights.forEach((l, i) => { l.material.emissiveIntensity = i < k ? 1.6 : 0; }); },
    update(time, focus) {
      seaTime(time); clockU.value = time;
      for (const t of tuftCells) t.visible = !light && t.boundingSphere.center.distanceToSquared(focus) < 13000;
      sun.target.position.copy(focus); sun.position.copy(focus).addScaledVector(SUN, 200);
    },
  };
}

function squash(g, k) { return g.scale(1, k, 1); }
function sail(z, h, w) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([0, 1.8, z, 0.35, 2, z + w, 0, h, z], 3)); g.computeVertexNormals(); return g; }
/** Unisce geometrie in una sola con colori per vertice. */
export function mergeAll(list) {
  return mergeGeometries(list.map(([g0, color]) => {
    const g = g0.index ? g0.toNonIndexed() : g0, c = new THREE.Color(color), k = g.attributes.position.count, a = new Float32Array(k * 3);
    for (let i = 0; i < k; i++) c.toArray(a, i * 3);
    for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    return g;
  }));
}
