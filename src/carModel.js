import * as THREE from 'three';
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
const wheelMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 });

export function makeCar({ main, accent }, helmet) {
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
    [new THREE.SphereGeometry(0.145, 18, 14).scale(1, 1.05, 1.15).translate(0, 0.87, 0.02), helmet], [new THREE.SphereGeometry(0.148, 18, 6, 0, Math.PI, 1.25, 0.5).scale(1, 1.05, 1.16).translate(0, 0.875, 0.02), '#15161a'],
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
      [box(0.2, 0.09, 0.07, s * 0.55, 0.76, 0.62), A], [rod([s * 0.3, 0.62, 0.55], [s * 0.5, 0.74, 0.6], 0.012), CARBON],
    ]),
  ];
  const root = new THREE.Group(), chassis = new THREE.Group(); root.add(chassis);
  const body = new THREE.Mesh(mergeAll(parts), new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.55, specularIntensity: 0.5, clearcoat: 0.55, clearcoatRoughness: 0.1, envMapIntensity: 0.7 }));
  body.castShadow = true; chassis.add(body);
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
      rain.material.emissiveIntensity = car.input.brake > 0.1 ? 5 : car.energy < 0.99 && !car.boosting && car.input.throttle < 0.1 ? 1.5 : 0.3;
    },
  };
}
