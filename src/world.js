import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { HALF_WIDTH, KERB, at, clamp, mod, pointAt, smooth } from './track.js';

const SEA = -2.2;
export const SUN = new THREE.Vector3(-0.62, 0.42, 0.66).normalize();
const HORIZON = '#f3d3a6';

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

export function buildWorld(scene, renderer, track) {
  const rand = rng(7), T = track, n = T.n;

  // ---------- Luce e cielo ----------
  scene.fog = new THREE.Fog(HORIZON, 350, 2300);
  const sky = new THREE.Mesh(new THREE.SphereGeometry(3500, 32, 20), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { sun: { value: SUN }, hor: { value: new THREE.Color(HORIZON) }, mid: { value: new THREE.Color('#8fc3cf') }, top: { value: new THREE.Color('#2f7fb0') } },
    vertexShader: 'varying vec3 d; void main(){ d=normalize(position); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `varying vec3 d; uniform vec3 sun,hor,mid,top;
      float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
      float ns(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
      float fb(vec2 p){float a=.5,s=0.;for(int i=0;i<5;i++){s+=a*ns(p);p=p*2.03+7.;a*=.5;}return s;}
      void main(){ vec3 r=normalize(d); float y=max(r.y,0.);
        vec3 c=mix(hor,mid,smoothstep(0.,.22,y)); c=mix(c,top,smoothstep(.15,.8,y));
        float s=max(dot(r,sun),0.); c+=vec3(1.,.72,.38)*(pow(s,12.)*.28+pow(s,900.)*3.);
        if(r.y>.02){ vec2 p=r.xz/(r.y+.12)*1.1; float cl=smoothstep(.52,.78,fb(p*vec2(.8,1.7)))*smoothstep(.03,.2,r.y); c=mix(c,vec3(1.,.93,.84)*(1.+s*.25),cl*.75); }
        gl_FragColor=vec4(c,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  sky.frustumCulled = false; scene.add(sky);
  const envScene = new THREE.Scene(); envScene.add(sky.clone());
  const pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromScene(envScene, 0.01, 1, 5000).texture;
  scene.environmentIntensity = 0.75;
  const sun = new THREE.DirectionalLight('#ffe0b0', 3.4);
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
    c.copy(grassA).lerp(grassB, fbm(x / 70, z / 70)).lerp(scrub, smooth(0.45, 0.7, fbm(x / 120 + 40, z / 120)) * 0.8);
    c.lerp(rock, smooth(0.93, 0.8, N.getY(i))).lerp(sand, smooth(1.2, -0.8, y));
    c.toArray(col, i * 3);
  }
  tg.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const grain = canvasTex(256, 256, (g, w, h) => {
    const im = g.createImageData(w, h);
    for (let i = 0; i < w * h; i++) { const v = 205 + rand() * 50; im.data.set([v, v, v, 255], i * 4); }
    g.putImageData(im, 0, 0);
  });
  const terrainTex = grain.clone(); terrainTex.repeat.set(500, 500); terrainTex.needsUpdate = true;
  const terrain = new THREE.Mesh(tg, new THREE.MeshStandardMaterial({ vertexColors: true, map: terrainTex, roughness: 1, envMapIntensity: 0.5 }));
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
  waves.repeat.set(130, 130);
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(7000, 7000).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: '#0d7f96', roughness: 0.24, metalness: 0.1, normalMap: waves, normalScale: new THREE.Vector2(0.5, 0.5) }));
  sea.position.y = SEA; scene.add(sea);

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
    g.fillStyle = '#5b5d62'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 26000; i++) { const v = 62 + rand() * 62; g.fillStyle = `rgba(${v},${v},${v + 4},.45)`; g.fillRect(rand() * w, rand() * h, 1.6, 1.6); }
    for (let i = 0; i < 12; i++) { g.fillStyle = `rgba(35,36,42,${rand() * 0.1})`; g.fillRect(0, rand() * h, w, 10 + rand() * 40); }
    g.fillStyle = '#f2efe6'; g.fillRect(0, 7, w, 7); g.fillRect(0, h - 14, w, 7);
  });
  addMesh(ribbon(() => [-HALF_WIDTH, 0], () => [HALF_WIDTH, 0], { uLen: 14 }), new THREE.MeshStandardMaterial({ map: asphalt, roughness: 0.86, envMapIntensity: 0.6, side: THREE.DoubleSide }));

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
  const vergeTex = grain.clone(); vergeTex.repeat.set(3, 4); vergeTex.needsUpdate = true;
  const vergeMat = new THREE.MeshStandardMaterial({ vertexColors: true, map: vergeTex, roughness: 1, envMapIntensity: 0.5, side: THREE.DoubleSide });
  for (const side of [1, -1]) {
    const wall = side > 0 ? T.wallR : T.wallL, color = vergeCol(side);
    addMesh(ribbon(() => [side * (HALF_WIDTH - 0.1), -0.03], (i) => [side * (wall[i] + 0.4), -0.05], { color }), vergeMat);
    addMesh(ribbon((i) => [side * (wall[i] + 0.4), -0.05], (i) => [side * (wall[i] + (wall[i] > 17 ? 17 : 6)), -3.2], { color: () => [gB.r, gB.g, gB.b] }), vergeMat);
  }

  // Cordoli
  const kerbTex = canvasTex(64, 8, (g) => { g.fillStyle = '#d2372c'; g.fillRect(0, 0, 32, 8); g.fillStyle = '#f7f1e4'; g.fillRect(32, 0, 32, 8); });
  const kerbMat = new THREE.MeshStandardMaterial({ map: kerbTex, roughness: 0.6, side: THREE.DoubleSide });
  for (const side of [1, -1]) {
    const on = Array.from({ length: n }, (_, i) => [-7, 0, 7].some((j) => Math.abs(T.k[mod(i + j, n)]) > 0.0055));
    for (let i = 0; i < n; i++) if (on[i] && !on[mod(i - 1, n)]) {
      let len = 0; while (on[mod(i + len, n)] && len < n) len++;
      addMesh(ribbon(() => [side * HALF_WIDTH, 0.015], () => [side * (HALF_WIDTH + KERB), 0.07], { uLen: 3, from: i, count: len }), kerbMat);
    }
  }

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
  const people = [], roofs = [], conc = new THREE.MeshStandardMaterial({ color: '#cfc3ae', roughness: 0.9 });
  const canopy = new THREE.MeshStandardMaterial({ color: '#f7f1e4', roughness: 0.7, side: THREE.DoubleSide });
  const stand = (s, side, len) => {
    const i = Math.floor(mod(s, T.length) / T.ds), off = (side > 0 ? T.wallR[i] : T.wallL[i]) + 5, p = pointAt(T, s, side * off);
    const g = new THREE.Group(); g.position.set(p.x, p.y, p.z); g.rotation.y = T.h[i] + (side > 0 ? -Math.PI / 2 : Math.PI / 2); scene.add(g); g.updateMatrixWorld();
    for (let r = 0; r < 9; r++) {
      box(len, 5 + r * 0.8, 1.05, 0, -1.5 + r * 0.4, r * 1.05, conc, g).receiveShadow = true;
      for (let x = -len / 2 + 0.6; x < len / 2; x += 0.78) if (rand() < 0.8) people.push(new THREE.Vector3(x + rand() * 0.2, 1.42 + r * 0.8, r * 1.05).applyMatrix4(g.matrixWorld));
    }
    const roof = box(len + 1, 0.22, 11, 0, 13.4, 4.6, canopy, g); roof.rotation.x = 0.1; roofs.push(roof);
    for (let x = -len / 2; x <= len / 2; x += len / 4) box(0.3, 14.5, 0.3, x, 6, 9.6, navy, g);
  };
  stand(-150, -1, 80); stand(-55, -1, 80); stand(45, -1, 80); stand(140, -1, 80);
  // Una tribuna all'esterno delle staccate più dure
  const corners = [];
  for (let i = 0; i < n; i++) { let isMin = T.v[i] < 58; for (let j = -40; j <= 40 && isMin; j++) if (T.v[mod(i + j, n)] < T.v[i]) isMin = false; if (isMin && !corners.some((q) => Math.abs(q - i) < 40)) corners.push(i); }
  for (const i of corners) if (Math.min(i, n - i) * T.ds > 260 && rand() < 0.75) {
    const side = Math.sign(T.k[i]) || 1, p = pointAt(T, i * T.ds, side * 30);
    if (nearest(p.x, p.z)[0] > 24) stand(i * T.ds, side, 30);
  }
  const m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), s3 = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  // Istanze divise in settori: la scena disegna (e ombreggia) solo quelli inquadrati
  const inst = (geo, mat, list, shadow = true) => {
    const cells = new Map();
    for (const o of list) { const k = `${Math.floor(o.p.x / 160)},${Math.floor(o.p.z / 160)}`; if (!cells.has(k)) cells.set(k, []); cells.get(k).push(o); }
    for (const cell of cells.values()) {
      const im = new THREE.InstancedMesh(geo, mat, cell.length);
      cell.forEach((o, i) => { im.setMatrixAt(i, m4.compose(o.p, q4.setFromAxisAngle(up, o.r ?? 0), o.s ?? s3.set(1, 1, 1))); if (o.c) im.setColorAt(i, c.set(o.c)); });
      im.castShadow = shadow; im.receiveShadow = true; im.computeBoundingSphere(); scene.add(im);
    }
  };
  const shirts = ['#f7f1e4', '#d2372c', '#f4c13d', '#1c8ba3', '#17305c', '#e8683a', '#2f7d4f', '#efb7a0'];
  const person = (mergeAll([[new THREE.BoxGeometry(0.44, 0.62, 0.3), '#ffffff'], [new THREE.SphereGeometry(0.14, 6, 5).translate(0, 0.46, 0), '#d9a47e']]));
  inst(person, new THREE.MeshLambertMaterial({ vertexColors: true }), people.map((p) => ({ p, c: shirts[Math.floor(rand() * shirts.length)] })), false);

  // ---------- Vegetazione ----------
  const spots = (count, test) => { const o = []; for (let k = 0; k < count * 30 && o.length < count; k++) { const x = (rand() - 0.5) * 2200, z = -1250 + rand() * 1650; const [d] = nearest(x, z); if (d < 34) continue; const y = ground(x, z); if (y < 0.6 || !test(x, y, z, d)) continue; o.push({ p: new THREE.Vector3(x, y - 0.3, z), d }); } return o; };
  const freeOfStands = (x, z) => !(z < 285 && z > 245 && Math.abs(x - 30) < 240);
  const pine = (mergeAll([
    [new THREE.CylinderGeometry(0.22, 0.42, 8, 6).translate(0, 4, 0), '#7c5338'],
    [squash(new THREE.IcosahedronGeometry(3.6, 1), 0.36).translate(0, 8.6, 0), '#46703a'], [squash(new THREE.IcosahedronGeometry(2.4, 0), 0.42).translate(1.7, 9.5, 0.8), '#578442'], [squash(new THREE.IcosahedronGeometry(2.2, 0), 0.4).translate(-1.8, 9.2, -0.9), '#4d7a3e'],
  ]));
  const cyp = (mergeAll([[new THREE.CylinderGeometry(0.2, 0.25, 1.4, 5).translate(0, 0.7, 0), '#6b4a34'], [squash(new THREE.IcosahedronGeometry(1.25, 1), 3.9).translate(0, 5.4, 0), '#2f5a3b']]));
  const vary = (o, a, b) => { const k = a + rand() * (b - a); return { ...o, r: rand() * 6.28, s: new THREE.Vector3(k, k * (0.9 + rand() * 0.25), k) }; };
  const leaf = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: true, envMapIntensity: 0.5 });
  inst(pine, leaf, spots(720, (x, y, z, d) => freeOfStands(x, z) && (d < 130 || rand() < 0.45) && fbm(x / 90 + 5, z / 90) > 0.42).map((o) => vary(o, 0.75, 1.5)));
  inst(cyp, leaf, spots(330, (x, y, z) => freeOfStands(x, z) && fbm(x / 70 + 60, z / 70) > 0.5).map((o) => vary(o, 0.8, 1.5)));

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

  return {
    lights,
    setLights(k) { lights.forEach((l, i) => { l.material.emissiveIntensity = i < k ? 1.6 : 0; }); },
    update(time, focus) {
      waves.offset.set(time * 0.006, time * 0.011);
      sky.position.copy(focus);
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
