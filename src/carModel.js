import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mergeAll } from './world.js';

const CARBON = '#1b1c21';

/** Corpo continuo da sezioni [z, y centro, semi-larghezza, semi-altezza, esponente]. */
function loft(sections, ring = 20) {
  const pos = [], idx = [];
  for (const [z, y, w, h, e = 2.6] of sections) for (let j = 0; j <= ring; j++) {
    const a = (j / ring) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), p = 2 / e;
    pos.push(Math.sign(c) * Math.abs(c) ** p * w, y + Math.sign(s) * Math.abs(s) ** p * h, z);
  }
  const R = ring + 1;
  for (let i = 0; i < sections.length - 1; i++) for (let j = 0; j < ring; j++) { const a = i * R + j, b = a + 1, c = a + R, d = c + 1; idx.push(a, b, c, b, d, c); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}
const box = (w, h, d, x, y, z, rx = 0) => new THREE.BoxGeometry(w, h, d).rotateX(rx).translate(x, y, z);
function rod(a, b, r = 0.022) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A), g = new THREE.CylinderGeometry(r, r, d.length(), 6);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
  return g.translate((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2);
}

function wheelGeo(w, r = 0.36) {
  const h = w / 2, prof = [[0.2, -h], [r - 0.05, -h], [r - 0.012, -h + 0.03], [r, -h + 0.07], [r, h - 0.07], [r - 0.012, h - 0.03], [r - 0.05, h], [0.2, h]].map(([x, y]) => new THREE.Vector2(x, y));
  const parts = [[new THREE.LatheGeometry(prof, 28), '#202126']];
  for (const s of [-1, 1]) {
    parts.push([new THREE.TorusGeometry(r - 0.075, 0.012, 4, 28).rotateX(Math.PI / 2).translate(0, s * (h + 0.001), 0), '#f4c13d']);
    parts.push([new THREE.CylinderGeometry(0.21, 0.21, 0.02, 20).translate(0, s * (h - 0.05), 0), '#3a3c44']);
    for (let k = 0; k < 5; k++) parts.push([new THREE.BoxGeometry(0.4, 0.02, 0.035).rotateY((k * Math.PI) / 5).translate(0, s * (h - 0.035), 0), '#8b8e98']);
  }
  return mergeAll(parts).rotateZ(Math.PI / 2);
}
const FRONT = wheelGeo(0.32), REAR = wheelGeo(0.42);
const wheelMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, envMapIntensity: 0.8 });

// Di che cosa è fatto ogni pezzo: vernice semplice, vernice con livrea, carbonio, specchio, casco
const PAINT = 0, LIVERY = 1, WEAVE = 2, MIRROR = 3, HELMET = 4;
function assemble(parts, main) {
  const g = mergeAll(parts), kind = new Float32Array(g.attributes.position.count); let o = 0;
  for (const [q, color, k] of parts) { const n = q.index ? q.index.count : q.attributes.position.count; kind.fill(k ?? (color === CARBON ? WEAVE : color === main ? LIVERY : PAINT), o, o + n); o += n; }
  g.setAttribute('kind', new THREE.BufferAttribute(kind, 1)); return g;
}
/** Vernice lucida, livrea e casco si disegnano nel materiale: bordi netti a qualunque distanza. */
function bodyMaterial(accent, look, trim) {
  const m = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.5, specularIntensity: 0.6, clearcoat: 0.75, clearcoatRoughness: 0.08, envMapIntensity: 0.62 });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uA: { value: new THREE.Color(accent) }, uT: { value: new THREE.Color(trim) }, uL: { value: new THREE.Vector4(...look) } });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float kind; varying float vK; varying vec3 vL;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvK = kind; vL = position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying float vK; varying vec3 vL; uniform vec3 uA, uT; uniform vec4 uL;
      float band( float v, float a, float b ){ float w = fwidth( v ) + 1e-4; return smoothstep( a - w, a + w, v ) * smoothstep( b + w, b - w, v ); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      bool carbon = vK > 1.5 && vK < 2.5, glass = vK > 2.5 && vK < 3.5, hat = vK > 3.5;
      if ( vK > .5 && vK < 1.5 ) {
        float ax = abs( vL.x ), tip = band( vL.z + ax * .8, 2.18, 9. ), spine = band( ax, -1., uL.x ) * band( vL.z, .55, 2.3 );
        float slash = vL.z + vL.y * uL.y, pods = step( .27, ax ) * step( vL.z, .6 );
        float s = max( band( slash, uL.z, uL.z + uL.w ), band( slash, uL.z + uL.w + .07, uL.z + uL.w + .12 ) ) * pods;
        diffuseColor.rgb = mix( diffuseColor.rgb, uA, clamp( tip + spine + s, 0., 1. ) );
        diffuseColor.rgb *= mix( .55, 1., smoothstep( .12, .3, vL.y ) );
      } else if ( carbon ) { float f = exp( -length( vViewPosition ) * .5 ); vec2 q = floor( vec2( vL.x + vL.y, vL.z ) * 90. ); diffuseColor.rgb *= 1. + ( mod( q.x + q.y, 2. ) - .5 ) * .5 * f; }
      else if ( hat ) {
        vec3 h = vL - vec3( 0., .87, .02 ); float a = abs( h.x ) + h.z * .12;
        diffuseColor.rgb = mix( diffuseColor.rgb, uT, max( band( a, -1., .024 ), max( band( a, .036, .046 ), band( h.y - h.z * .25, -.012, .018 ) ) ) );
        diffuseColor.rgb = mix( diffuseColor.rgb, vec3( .02 ), band( h.y - h.z * .25, -.2, -.075 ) * .85 );
      }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nif ( carbon ) roughnessFactor = .62; if ( glass ) roughnessFactor = .04;')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nif ( glass ) metalnessFactor = 1.;')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\nif ( carbon ) material.clearcoat = .12; if ( glass ) material.clearcoat = 0.;\n#endif');
  };
  m.customProgramCacheKey = () => 'auto';
  return m;
}

/** Numeri e scritte: un foglio per auto. Ogni riga: centro, asse x e asse y della scritta, misure, ritaglio. */
function decals(name, number, main, accent) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 256; const g = c.getContext('2d');
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#f7f1e4'; g.beginPath(); g.arc(128, 128, 118, 0, 7); g.fill(); g.lineWidth = 9; g.strokeStyle = '#17181c'; g.stroke();
  g.fillStyle = '#17181c'; g.font = `${number > 9 ? 124 : 150}px "Bowlby One"`; g.fillText(number, 126, 136);
  g.fillStyle = main; g.font = '60px "Bowlby One"'; g.fillText(name, 384, 64, 236); g.fillStyle = accent; g.fillText(name, 384, 192, 236);
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  const N = [0, 0, 0.5, 1], IN_MAIN = [0.5, 0.5, 1, 1], IN_ACC = [0.5, 0, 1, 0.5], k = Math.sin(0.6), q = Math.cos(0.6), pos = [], uv = [], idx = [];
  for (const [o, X, Y, w, h, [u0, v0, u1, v1]] of [
    [[0, 0.648, 1.2], [1, 0, 0], [0, 0.16, -0.987], 0.25, 0.27, N],
    [[0.016, 0.8, -1.4], [0, 0, -1], [0, 1, 0], 0.33, 0.33, N], [[-0.016, 0.8, -1.4], [0, 0, 1], [0, 1, 0], 0.33, 0.33, N],
    [[0, 0.99 + 0.018 * q, -2.6 - 0.018 * k], [-1, 0, 0], [0, k, q], 0.8, 0.2, IN_MAIN],
    [[0.549, 0.82, -2.45], [0, 0, -1], [0, 1, 0], 0.52, 0.22, IN_ACC], [[-0.549, 0.82, -2.45], [0, 0, 1], [0, 1, 0], 0.52, 0.22, IN_ACC],
  ]) { const b = pos.length / 3; for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { for (let a = 0; a < 3; a++) pos.push(o[a] + X[a] * (i - 0.5) * w + Y[a] * (j - 0.5) * h); uv.push(i ? u1 : u0, j ? v1 : v0); } idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(idx); geo.computeVertexNormals();
  return new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map, transparent: true, depthWrite: false, roughness: 0.4, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
}

const under = (() => {
  const c = document.createElement('canvas'); c.width = 64; c.height = 128; const g = c.getContext('2d'), im = g.createImageData(64, 128), e = (v, a, b) => THREE.MathUtils.smoothstep(v, a, b);
  for (let y = 0; y < 128; y++) for (let x = 0; x < 64; x++) { const X = Math.abs(x / 63 - 0.5) * 2, Y = Math.abs(y / 127 - 0.5) * 2; im.data[(y * 64 + x) * 4 + 3] = 235 * (1 - e(X, 0.45, 1)) * (1 - e(Y, 0.72, 1)); }
  g.putImageData(im, 0, 0);
  return { g: new THREE.PlaneGeometry(2.7, 6.3).rotateX(-Math.PI / 2), m: new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), color: '#08090c', transparent: true, opacity: 0.72, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }) };
})();
// Fiammata allo scarico durante il boost: chiara al centro, sfuma verso la coda
const flame = (() => { const g = mergeGeometries([new THREE.ConeGeometry(0.075, 1.3, 12, 6, true), new THREE.ConeGeometry(0.04, 0.7, 10, 6, true).translate(0, -0.3, 0)]).rotateX(-Math.PI / 2).translate(0, 0.52, -3.2), z = g.attributes.position, c = []; for (let i = 0; i < z.count; i++) { const k = THREE.MathUtils.clamp((z.getZ(i) + 3.95) / 1.4, 0, 1); c.push(k * k * 0.75, k ** 3 * 0.3, k ** 6 * 0.45 + k * (1 - k) * 0.12); } g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); return g; })();
const flameMat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
const glow = mergeGeometries([[0.86 + 0.122, 1.72, 1], [-0.86 - 0.122, 1.72, -1], [0.8 + 0.172, -1.72, 1], [-0.8 - 0.172, -1.72, -1]].map(([x, z, s]) => new THREE.RingGeometry(0.1, 0.195, 24).rotateY((s * Math.PI) / 2).translate(x, 0.36, z)));

export function makeCar({ name, main, accent, look = [0.05, 0.9, -0.55, 0.3] }, helmet, number = 1) {
  const M = main, A = accent, parts = [
    // muso, abitacolo, cofano motore
    [loft([[-2.35, 0.42, 0.05, 0.08], [-1.7, 0.48, 0.16, 0.2], [-0.95, 0.55, 0.27, 0.3], [-0.3, 0.55, 0.36, 0.3], [0.3, 0.47, 0.36, 0.23, 3.2], [0.95, 0.45, 0.32, 0.21, 3.2], [1.7, 0.37, 0.2, 0.15, 3], [2.35, 0.27, 0.13, 0.085], [2.62, 0.23, 0.09, 0.05], [2.68, 0.22, 0.02, 0.02]]), M],
    [loft([[-1.9, 0.62, 0.02, 0.12], [-1.2, 0.76, 0.07, 0.17], [-0.6, 0.86, 0.14, 0.18], [-0.32, 0.88, 0.15, 0.17], [-0.28, 0.88, 0.13, 0.15]], 16), A],
    [box(0.025, 0.42, 0.95, 0, 0.78, -1.35), A],
    [new THREE.CylinderGeometry(0.12, 0.12, 0.03, 16).rotateX(Math.PI / 2).translate(0, 0.89, -0.27), CARBON],
    // pance
    ...[-1, 1].flatMap((s) => [
      [loft([[-1.75, 0.3, 0.06, 0.1], [-1.1, 0.36, 0.17, 0.17, 3], [-0.4, 0.4, 0.25, 0.21, 3.6], [0.12, 0.44, 0.26, 0.19, 4], [0.3, 0.46, 0.25, 0.16, 4]], 16).translate(s * 0.5, 0, 0), M],
      [box(0.38, 0.2, 0.03, s * 0.5, 0.46, 0.3), CARBON],
      [box(0.05, 0.035, 1.5, s * 0.735, 0.53, -0.5), A],
      [box(0.02, 0.16, 1.3, s * 0.72, 0.17, -0.3), CARBON],
    ]),
    [box(1.5, 0.05, 3.1, 0, 0.1, -0.35), CARBON], [box(0.7, 0.05, 0.9, 0, 0.12, 1.4), CARBON], [box(1.0, 0.2, 0.5, 0, 0.2, -2.0, 0.35), CARBON],
    // abitacolo
    [new THREE.SphereGeometry(0.29, 16, 8, 0, 6.3, 0, 1.5).scale(0.95, 0.12, 1.5).translate(0, 0.72, 0.22), '#0d0e11'],
    [new THREE.SphereGeometry(0.145, 18, 14).scale(1, 1.05, 1.15).translate(0, 0.87, 0.02), helmet, HELMET], [new THREE.SphereGeometry(0.148, 18, 6, 0, Math.PI, 1.25, 0.5).scale(1, 1.05, 1.16).translate(0, 0.875, 0.02), '#15161a'],
    // halo
    [new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[-0.27, 0.82, -0.32], [-0.3, 0.97, 0], [-0.24, 1.0, 0.38], [0, 1.0, 0.6], [0.24, 1.0, 0.38], [0.3, 0.97, 0], [0.27, 0.82, -0.32]].map((p) => new THREE.Vector3(...p))), 30, 0.032, 8), CARBON], [rod([0, 1.0, 0.6], [0, 0.66, 0.82], 0.028), CARBON],
    // ala anteriore
    [box(1.9, 0.025, 0.3, 0, 0.13, 2.68, 0.05), CARBON], [box(1.88, 0.022, 0.2, 0, 0.19, 2.52, 0.3), A], [box(1.86, 0.022, 0.16, 0, 0.26, 2.38, 0.5), M],
    ...[-1, 1].map((s) => [box(0.025, 0.24, 0.55, s * 0.95, 0.21, 2.55), A]), [box(0.03, 0.12, 0.2, -0.09, 0.19, 2.62), M], [box(0.03, 0.12, 0.2, 0.09, 0.19, 2.62), M],
    // ala posteriore
    [box(1.04, 0.03, 0.34, 0, 0.88, -2.42, -0.18), CARBON], [box(1.04, 0.03, 0.2, 0, 0.99, -2.6, -0.6), A], [box(1.0, 0.03, 0.2, 0, 0.46, -2.4, -0.2), CARBON],
    ...[-1, 1].map((s) => [box(0.03, 0.68, 0.6, s * 0.53, 0.75, -2.45), M]), [box(0.05, 0.5, 0.14, 0, 0.66, -2.36), CARBON],
    // sospensioni e specchietti
    ...[-1, 1].flatMap((s) => [
      [rod([s * 0.2, 0.5, 1.45], [s * 0.72, 0.44, 1.72]), CARBON], [rod([s * 0.2, 0.5, 2.0], [s * 0.72, 0.44, 1.72]), CARBON], [rod([s * 0.2, 0.3, 1.5], [s * 0.72, 0.25, 1.72]), CARBON], [rod([s * 0.18, 0.28, 2.0], [s * 0.72, 0.25, 1.72]), CARBON],
      [rod([s * 0.2, 0.5, -1.2], [s * 0.66, 0.46, -1.72]), CARBON], [rod([s * 0.15, 0.48, -2.0], [s * 0.66, 0.46, -1.72]), CARBON], [rod([s * 0.2, 0.24, -1.3], [s * 0.66, 0.26, -1.72]), CARBON], [rod([s * 0.12, 0.3, -1.72], [s * 0.7, 0.36, -1.72], 0.035), CARBON],
      [new THREE.SphereGeometry(1, 14, 10).scale(0.115, 0.055, 0.05).translate(s * 0.55, 0.77, 0.63), A], [new THREE.CylinderGeometry(1, 1, 0.012, 20).rotateX(Math.PI / 2).scale(0.1, 0.045, 1).translate(s * 0.55, 0.77, 0.59), '#8fa0ab', MIRROR], [rod([s * 0.3, 0.62, 0.55], [s * 0.5, 0.74, 0.6], 0.012), CARBON],
    ]),
  ];
  const root = new THREE.Group(), chassis = new THREE.Group(); root.add(chassis);
  const body = new THREE.Mesh(assemble(parts, main), bodyMaterial(accent, look, helmet === '#f7f1e4' ? main : '#f7f1e4'));
  body.castShadow = true; chassis.add(body);
  chassis.add(decals(name.replace(/Scuderia | Racing| Corse/, ''), number, main, accent));
  const contact = new THREE.Mesh(under.g, under.m); contact.position.y = 0.012; contact.renderOrder = 1; root.add(contact);
  const discs = new THREE.Mesh(glow, new THREE.MeshBasicMaterial({ color: '#ff5a1c', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })); root.add(discs); let heat = 0;
  const jet = new THREE.Mesh(flame, flameMat); jet.visible = false; root.add(jet);
  const rain = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.14, 0.03), new THREE.MeshStandardMaterial({ color: '#4a0d08', emissive: '#ff2a12', emissiveIntensity: 0.4 }));
  rain.position.set(0, 0.36, -2.4); chassis.add(rain);
  const wheels = [[0.86, 1.72, FRONT], [-0.86, 1.72, FRONT], [0.8, -1.72, REAR], [-0.8, -1.72, REAR]].map(([x, z, g], i) => {
    const steer = new THREE.Group(); steer.position.set(x, 0.36, z); steer.rotation.order = 'YXZ';
    const m = new THREE.Mesh(g, wheelMat); m.castShadow = true; steer.add(m); root.add(steer); return { steer, m, front: i < 2 };
  });
  let spin = 0, roll = 0, pitch = 0, prev = 0;
  return {
    root, chassis,
    update(car, dt, slope, time) {
      root.position.set(car.x, car.y + 0.01, car.z);
      root.rotation.set(-Math.atan(slope), car.h, 0, 'YXZ');
      spin += (car.speed / 0.36) * dt;
      const acc = dt > 0 ? (car.speed - prev) / dt : 0; prev = car.speed;
      const lateral = car.yaw * car.speed;
      roll += (THREE.MathUtils.clamp(lateral * 0.0011, -0.045, 0.045) - roll) * Math.min(1, dt * 8);
      pitch += (THREE.MathUtils.clamp(-acc * 0.0007, -0.022, 0.03) - pitch) * Math.min(1, dt * 8);
      const shake = car.offTrack ? 0.02 : car.onKerb ? 0.01 : 0.0015, sp = Math.min(1, Math.abs(car.speed) / 25);
      chassis.position.y = Math.sin(time * 71 + car.x) * shake * sp;
      chassis.rotation.set(pitch, 0, -roll + Math.sin(time * 53) * shake * 0.4 * sp);
      for (const w of wheels) { w.m.rotation.x = spin; if (w.front) w.steer.rotation.y = -car.steer * THREE.MathUtils.lerp(0.36, 0.1, sp); }
      heat = THREE.MathUtils.clamp(heat + (car.input.brake * sp * 1.5 - 0.55) * dt, 0, 1); discs.visible = heat > 0.02; discs.material.opacity = heat ** 1.5;
      jet.visible = car.boosting; if (jet.visible) { const k = 0.75 + 0.3 * Math.sin(time * 90 + car.x) + 0.15 * Math.sin(time * 217); jet.scale.set(1, 1, k); jet.position.z = 2.45 * (k - 1); }
      rain.material.emissiveIntensity = car.input.brake > 0.1 ? 5 : car.energy < 0.99 && !car.boosting && car.input.throttle < 0.1 ? 1.5 : 0.3;
    },
  };
}
