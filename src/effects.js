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
      fragmentShader: 'varying float a; varying vec3 c; void main(){ float d=length(gl_PointCoord-.5)*2.; float k=smoothstep(1.,0.,d); gl_FragColor=vec4(c,k*a);\n#include <colorspace_fragment>\n }' });
    const pts = new THREE.Points(g, this.mat); pts.frustumCulled = false; scene.add(pts);

    const q = (this.q = 900); this.k = 0; this.last = new Map();
    const sg = (this.sg = new THREE.BufferGeometry()), idx = [];
    this.sp = new Float32Array(q * 12);
    for (let i = 0; i < q; i++) { const a = i * 4; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    sg.setAttribute('position', new THREE.BufferAttribute(this.sp, 3)); sg.setIndex(idx);
    const skid = new THREE.Mesh(sg, new THREE.MeshBasicMaterial({ color: '#17181c', transparent: true, opacity: 0.38, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
    skid.frustumCulled = false; scene.add(skid);
  }
  puff(x, y, z, vx, vz, dust) {
    const i = (this.i = (this.i + 1) % this.n), p = this.p[i];
    p.life = p.max = 0.7 + Math.random() * 0.6; p.v.set(vx + (Math.random() - 0.5) * 2, 0.8 + Math.random(), vz + (Math.random() - 0.5) * 2); p.dust = dust;
    this.pos.set([x, y, z], i * 3); this.col.set(dust ? [0.66, 0.53, 0.34] : [0.82, 0.82, 0.84], i * 3);
  }
  clear() { this.sp.fill(0); this.sg.attributes.position.needsUpdate = true; this.last.clear(); for (const p of this.p) p.life = 0; }
  update(cars, focus, dt, height) {
    this.mat.uniforms.px.value = height;
    for (const c of cars) {
      if (Math.hypot(c.x - focus.x, c.z - focus.z) > 130) continue;
      const v = Math.abs(c.speed), fx = Math.sin(c.h), fz = Math.cos(c.h), launch = c.input.throttle > 0.8 && v < 14 && v > 0.5;
      const mark = !c.offTrack && v > 5 && (c.slip > 0.22 || (c.input.brake > 0.95 && v > 35)) || (launch && !c.offTrack);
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
    for (const a of ['position', 'data', 'tone']) this.g.attributes[a].needsUpdate = true;
  }
}
