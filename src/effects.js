import * as THREE from 'three';

/** Fumo, polvere e segni di gomma, con memoria fissa. */
export class Effects {
  constructor(scene) {
    const n = (this.n = 260);
    this.p = Array.from({ length: n }, () => ({ life: 0, v: new THREE.Vector3() })); this.i = 0;
    const g = (this.g = new THREE.BufferGeometry());
    this.pos = new Float32Array(n * 3); this.data = new Float32Array(n * 2); this.col = new Float32Array(n * 3);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3)); g.setAttribute('data', new THREE.BufferAttribute(this.data, 2)); g.setAttribute('tone', new THREE.BufferAttribute(this.col, 3));
    this.mat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { px: { value: 800 } },
      vertexShader: 'attribute vec2 data; attribute vec3 tone; varying float a; varying vec3 c; uniform float px; void main(){ a=data.y; c=tone; vec4 m=modelViewMatrix*vec4(position,1.); gl_PointSize=min(data.x*px/max(-m.z,.5),420.); gl_Position=projectionMatrix*m; }',
      fragmentShader: 'varying float a; varying vec3 c; void main(){ vec2 q=gl_PointCoord-.5; float an=atan(q.y,q.x), d=length(q)*2.*(1.+.13*sin(an*3.+c.r*9.+a*20.)+.08*sin(an*7.-a*14.)); float k=smoothstep(1.,.1,d)*(.85+.3*(.5-gl_PointCoord.y)); gl_FragColor=vec4(c,k*a);\n#include <colorspace_fragment>\n }' });
    const pts = new THREE.Points(g, this.mat); pts.frustumCulled = false; scene.add(pts);

    const q = (this.q = 900); this.k = 0; this.last = new Map();
    const sg = (this.sg = new THREE.BufferGeometry()), idx = [];
    this.sp = new Float32Array(q * 12);
    for (let i = 0; i < q; i++) { const a = i * 4; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    sg.setAttribute('position', new THREE.BufferAttribute(this.sp, 3)); sg.setIndex(idx);
    const skid = new THREE.Mesh(sg, new THREE.MeshBasicMaterial({ color: '#17181c', transparent: true, opacity: 0.38, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
    skid.frustumCulled = false; scene.add(skid); this.initSparks(scene);
  }
  /** Scintille: segmenti luminosi che rimbalzano sull'asfalto. */
  initSparks(scene) {
    const n = (this.sn = 140); this.sk = Array.from({ length: n }, () => ({ life: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, g: 0 })); this.si = 0;
    const g = (this.kg = new THREE.BufferGeometry()); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 6), 3)); g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 6), 3));
    const o = { vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false };
    for (const l of [new THREE.LineSegments(g, new THREE.LineBasicMaterial(o)), new THREE.Points(g, new THREE.PointsMaterial({ ...o, size: 0.04 }))]) { l.frustumCulled = false; scene.add(l); }
  }
  spark(c, fx, fz) {
    const s = this.sk[(this.si = (this.si + 1) % this.sn)], k = 0.35 + Math.random() * 0.45, w = (Math.random() - 0.5) * 0.9;
    Object.assign(s, { life: 0.35 + Math.random() * 0.4, x: c.x - fx * 1.9 + fz * w, y: c.y + 0.06, z: c.z - fz * 1.9 - fx * w, g: c.y + 0.03, vx: c.vx * k + (Math.random() - 0.5) * 5, vy: 1 + Math.random() * 3.4, vz: c.vz * k + (Math.random() - 0.5) * 5 });
  }
  updateSparks(dt) {
    const P = this.kg.attributes.position, C = this.kg.attributes.color;
    this.sk.forEach((s, i) => {
      if (s.life <= 0) { C.setXYZ(i * 2, 0, 0, 0); C.setXYZ(i * 2 + 1, 0, 0, 0); return; }
      s.life -= dt; s.vy -= 11 * dt; s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt; if (s.y < s.g) { s.y = s.g; s.vy *= -0.45; }
      const k = Math.min(1, s.life * 4); P.setXYZ(i * 2, s.x, s.y, s.z); P.setXYZ(i * 2 + 1, s.x - s.vx * 0.014, s.y - s.vy * 0.014, s.z - s.vz * 0.014); C.setXYZ(i * 2, k, 0.62 * k, 0.12 * k); C.setXYZ(i * 2 + 1, 0, 0, 0);
    });
    P.needsUpdate = C.needsUpdate = true;
  }
  puff(x, y, z, vx, vz, dust) {
    const i = (this.i = (this.i + 1) % this.n), p = this.p[i];
    p.life = p.max = 0.7 + Math.random() * 0.6; p.v.set(vx + (Math.random() - 0.5) * 2, 0.8 + Math.random(), vz + (Math.random() - 0.5) * 2); p.dust = dust;
    this.pos.set([x, y, z], i * 3); this.col.set(dust ? [0.66, 0.53, 0.34] : [0.82, 0.82, 0.84], i * 3);
  }
  clear() { this.sp.fill(0); this.sg.attributes.position.needsUpdate = true; this.last.clear(); for (const p of this.p) p.life = 0; for (const s of this.sk) s.life = 0; }
  update(cars, focus, dt, height) {
    this.mat.uniforms.px.value = height;
    for (const c of cars) {
      if (Math.hypot(c.x - focus.x, c.z - focus.z) > 130) continue;
      const v = Math.abs(c.speed), fx = Math.sin(c.h), fz = Math.cos(c.h), launch = c.input.throttle > 0.8 && v < 14 && v > 0.5;
      const mark = !c.offTrack && v > 5 && (c.slip > 0.22 || (c.input.brake > 0.95 && v > 35)) || (launch && !c.offTrack);
      // Il fondo tocca a tavoletta, sui cordoli e nei contatti
      const hit = c.offTrack ? 0 : c.impact > 0.15 ? 90 : c.onKerb && v > 40 ? 26 : v > 78 ? 9 : 0;
      for (let k = hit * dt; k > 0; k--) if (Math.random() < k) this.spark(c, fx, fz);
      for (const s of [-1, 1]) {
        const x = c.x - fx * 1.7 - fz * 0.8 * s, z = c.z - fz * 1.7 + fx * 0.8 * s, key = c.driver.id * 2 + (s > 0 ? 1 : 0), L = this.last.get(key);
        if (mark) {
          if (L && Math.hypot(x - L[0], z - L[2]) > 0.6) {
            const w = 0.19, k = (this.k = (this.k + 1) % this.q), y = c.y + 0.022;
            if (Math.hypot(x - L[0], z - L[2]) < 6) this.sp.set([L[0] - fz * w, L[1], L[2] + fx * w, L[0] + fz * w, L[1], L[2] - fx * w, x - fz * w, y, z + fx * w, x + fz * w, y, z - fx * w], k * 12);
            this.sg.attributes.position.needsUpdate = true; this.last.set(key, [x, y, z]);
          } else if (!L) this.last.set(key, [x, c.y + 0.022, z]);
        } else if (L) this.last.delete(key);
        const rate = c.offTrack ? Math.min(1, v / 20) * 45 : c.slip > 0.3 ? c.slip * 55 : launch ? 25 : 0;
        if (Math.random() < rate * dt) this.puff(x, c.y + 0.3, z, c.vx * 0.25, c.vz * 0.25, c.offTrack);
      }
    }
    this.p.forEach((p, i) => {
      if (p.life <= 0) { this.data[i * 2 + 1] = 0; return; }
      p.life -= dt; const k = 1 - p.life / p.max;
      this.pos[i * 3] += p.v.x * dt; this.pos[i * 3 + 1] += p.v.y * dt; this.pos[i * 3 + 2] += p.v.z * dt;
      this.data[i * 2] = 0.8 + k * 3.4; this.data[i * 2 + 1] = Math.max(0, (1 - k) * 0.34);
    });
    this.updateSparks(dt);
    for (const a of ['position', 'data', 'tone']) this.g.attributes[a].needsUpdate = true;
  }
}
