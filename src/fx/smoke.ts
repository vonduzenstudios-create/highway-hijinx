import {
  Color, CustomBlending, DataTexture, DirectionalLight, DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh, LinearFilter, LinearMipmapLinearFilter, OneFactor,
  OneMinusSrcAlphaFactor, PlaneGeometry, RGBAFormat, ShaderMaterial, Vector3, type PerspectiveCamera, type Scene,
} from 'three';
import { BEND, ROAD_BEND } from '../world/bend';
import { BRIDGE, groundHeight, PERIOD } from '../world/road';

const N = 72, COLS = 4, ROWS = 2, FRAMES = COLS * ROWS;
const col = new Color();

/**
 * Eight small clouds, worked out as real volumes. For each pixel the two textures hold how much
 * light gets through from six sides, so puffs are lit by the actual sun: bright on one side,
 * dark on the other, glowing when it shines through them.
 */
function clouds(r: () => number): [DataTexture, DataTexture] {
  const W = N * COLS, H = N * ROWS, one = new Uint8Array(W * H * 4), two = new Uint8Array(W * H * 4);
  const T = 32, table = Float32Array.from({ length: T * T * T }, r), d = new Float32Array(N * N * N), light = Array.from({ length: 6 }, () => new Float32Array(N * N * N));
  const noise = (x: number, y: number, z: number) => {
    const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z); let u = x - i, v = y - j, w = z - k;
    u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); w = w * w * (3 - 2 * w);
    const a = i & 31, b = (i + 1) & 31, c = (j & 31) * T, e = ((j + 1) & 31) * T, f = (k & 31) * T * T, g = ((k + 1) & 31) * T * T;
    const p = table[a + c + f] * (1 - u) + table[b + c + f] * u, q = table[a + e + f] * (1 - u) + table[b + e + f] * u;
    const s = table[a + c + g] * (1 - u) + table[b + c + g] * u, t = table[a + e + g] * (1 - u) + table[b + e + g] * u;
    return (p * (1 - v) + q * v) * (1 - w) + (s * (1 - v) + t * v) * w;
  };
  for (let f = 0; f < FRAMES; f++) {
    const ox = r() * 32, oy = r() * 32, oz = r() * 32;
    for (let z = 0, i = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++, i++) {
      const a = (x + 0.5) / N * 2 - 1, b = (y + 0.5) / N * 2 - 1, c = (z + 0.5) / N * 2 - 1, R = Math.sqrt(a * a + b * b + c * c);
      if (R > 0.98) { d[i] = 0; continue; }
      const px = a * 1.9 + ox, py = b * 1.9 + oy, pz = c * 1.9 + oz;
      const n = noise(px, py, pz) * 0.5 + noise(px * 2.1, py * 2.1, pz * 2.1) * 0.27 + noise(px * 4.4, py * 4.4, pz * 4.4) * 0.15 + (R < 0.9 ? noise(px * 9, py * 9, pz * 9) * 0.08 : 0.04);
      const q = (n - 0.3 - 0.42 * R * R) * 4.2;
      d[i] = q <= 0 ? 0 : Math.min(1, q) * Math.min(1, (0.98 - R) * 5);
    }
    // Light left after crossing the cloud along each axis: just running sums.
    const K = 9 / N, step = [1, N, N * N];
    for (let ax = 0; ax < 3; ax++) for (let s = 0; s < 2; s++) {
      const L = light[ax * 2 + s], st = step[ax], u = step[(ax + 1) % 3], v = step[(ax + 2) % 3];
      for (let p = 0; p < N; p++) for (let q = 0; q < N; q++) {
        let sum = 0;
        for (let t = 0; t < N; t++) { const i = p * u + q * v + (s ? t : N - 1 - t) * st; L[i] = Math.exp(-sum * K * 0.75) * 0.8 + Math.exp(-sum * K * 0.18) * 0.2; sum += d[i]; }
      }
    }
    const X = (f % COLS) * N, Y = Math.floor(f / COLS) * N;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      let through = 1; const g = [0, 0, 0, 0, 0, 0];
      for (let z = N - 1; z >= 0; z--) { // nearest to the eye first
        const i = x + y * N + z * N * N, a = 1 - Math.exp(-d[i] * K);
        if (a > 0) { for (let k = 0; k < 6; k++) g[k] += through * a * light[k][i]; through *= 1 - a; }
      }
      const o = ((Y + y) * W + X + x) * 4, A = 1 - through, m = A > 0.002 ? 255 / A : 0;
      one[o] = g[0] * m; one[o + 1] = g[2] * m; one[o + 2] = g[4] * m; one[o + 3] = A * 255;
      two[o] = g[1] * m; two[o + 1] = g[3] * m; two[o + 2] = g[5] * m; two[o + 3] = 255;
    }
  }
  return [one, two].map((b) => {
    const t = new DataTexture(b, W, H, RGBAFormat);
    t.magFilter = LinearFilter; t.minFilter = LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
    return t;
  }) as [DataTexture, DataTexture];
}

export interface Puff {
  x: number; y: number; z: number; vx?: number; vy?: number; vz?: number;
  /** Radius now, and metres per second of growth. */
  size: number; grow?: number;
  life: number; color: number; alpha: number;
  /** Upward pull, m/s². Negative sinks. */
  rise?: number;
  drag?: number;
}

/** Smoke, dust, steam, powder: one pool of lit, slowly tearing clouds, drawn back to front. */
export class Smoke {
  readonly mesh: InstancedMesh;
  private list: (Required<Puff> & { age: number; seed: number; turn: number; floor: number })[] = [];
  private a: InstancedBufferAttribute; private b: InstancedBufferAttribute; private c: InstancedBufferAttribute;
  private u;
  private sun: DirectionalLight | null = null;

  constructor(readonly cap: number, r: () => number) {
    const g = new PlaneGeometry(2, 2), [one, two] = clouds(r);
    this.a = new InstancedBufferAttribute(new Float32Array(cap * 4), 4); // place, radius
    this.b = new InstancedBufferAttribute(new Float32Array(cap * 4), 4); // colour, strength
    this.c = new InstancedBufferAttribute(new Float32Array(cap * 4), 4); // turn, frame, wear, floor
    for (const x of [this.a, this.b, this.c]) x.setUsage(DynamicDrawUsage);
    g.setAttribute('iA', this.a); g.setAttribute('iB', this.b); g.setAttribute('iC', this.c);
    this.u = { hhRoad: ROAD_BEND, uOne: { value: one }, uTwo: { value: two }, uSun: { value: new Vector3(0.6, 0.55, 0.6) }, uLight: { value: new Color(1.6, 1.4, 1.1) }, uSky: { value: new Color(0.42, 0.52, 0.66) } };
    const m = new ShaderMaterial({
      uniforms: this.u, transparent: true, depthWrite: false, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor, premultipliedAlpha: true,
      vertexShader: `${BEND} attribute vec4 iA, iB, iC; varying vec2 vUv; varying vec4 vC; varying vec3 vL; varying float vWear, vY, vShade, vSoft; uniform vec3 uSun;
        void main() {
          vec4 c = viewMatrix * vec4(iA.xyz + hhBend(iA.z), 1.);
          float s = sin(iC.x), k = cos(iC.x);
          c.xy += mat2(k, s, -s, k) * position.xy * iA.w; c.z += iA.w * .35;
          vec3 l = (viewMatrix * vec4(uSun, 0.)).xyz; vL = vec3(mat2(k, -s, s, k) * l.xy, l.z);
          vUv = (vec2(mod(iC.y, ${COLS}.), floor(iC.y / ${COLS}.)) + uv * .98 + .01) / vec2(${COLS}., ${ROWS}.);
          // Clear the view when it drifts up to the bridge: a puff in your face would hide the whole road.
          vC = iB; vC.a *= smoothstep(iA.w * .5, iA.w * 1.6 + 3., -c.z); vWear = iC.z; vSoft = .15 + .32 * iA.w;
          vec3 up = (vec4(0., 1., 0., 0.) * viewMatrix).xyz, right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
          vec2 o = mat2(k, s, -s, k) * position.xy * iA.w;
          vY = iA.y + right.y * o.x + vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]).y * o.y - iC.w;
          // The bridge keeps the sun off whatever drifts under it.
          float z = iA.z + (${BRIDGE.under.toFixed(1)} - iA.y) * uSun.z / max(.1, uSun.y);
          z -= ${PERIOD.toFixed(1)} * floor(z / ${PERIOD.toFixed(1)} + .5);
          vShade = iA.y < ${BRIDGE.under.toFixed(1)} ? smoothstep(${(BRIDGE.halfWidth - 0.8).toFixed(1)}, ${(BRIDGE.halfWidth + 1).toFixed(1)}, abs(z)) : 1.;
          gl_Position = projectionMatrix * c;
        }`,
      fragmentShader: `uniform sampler2D uOne, uTwo; uniform vec3 uLight, uSky; varying vec2 vUv; varying vec4 vC; varying vec3 vL; varying float vWear, vY, vShade, vSoft;
        void main() {
          vec4 p = texture2D(uOne, vUv), n = texture2D(uTwo, vUv);
          // Thin parts go first, so it frays instead of fading evenly.
          float a = smoothstep(vWear * .75, vWear * .75 + .55, p.a) * vC.a * smoothstep(0., vSoft, vY);
          if (a < .003) discard;
          vec3 w = vL * vL, side = vec3(vL.x > 0. ? p.r : n.r, vL.y > 0. ? p.g : n.g, vL.z > 0. ? p.b : n.b);
          float sun = dot(w, side) / max(.001, w.x + w.y + w.z);
          vec3 c = vC.rgb * (uLight * sun * mix(.12, 1., vShade) * 1.15 + uSky * (.35 + .65 * p.g) + uSky * .25 * n.g);
          gl_FragColor = vec4(c, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          gl_FragColor.rgb *= a;
        }`,
    });
    this.mesh = new InstancedMesh(g, m, cap);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 10; this.mesh.count = 0;
  }

  add(p: Puff, r: () => number): void {
    if (this.list.length >= this.cap) this.list.shift();
    this.list.push({ vx: 0, vy: 0, vz: 0, grow: 0.8, rise: 0.25, drag: 1.4, ...p, age: 0, seed: Math.floor(r() * FRAMES), turn: r() * 6.28, floor: groundHeight(p.x, p.z) });
  }
  clear(): void { this.list.length = 0; this.mesh.count = 0; }

  update(dt: number, time: number, camera: PerspectiveCamera, scene: Scene): void {
    if (!this.sun) scene.traverse((o) => { if (o instanceof DirectionalLight && (!this.sun || o.intensity > this.sun.intensity)) this.sun = o; });
    if (this.sun) {
      this.u.uSun.value.copy(this.sun.position).sub(this.sun.target.position).normalize();
      this.u.uLight.value.copy(this.sun.color).multiplyScalar(this.sun.intensity / Math.PI);
    }
    const e = camera.matrixWorld.elements, L = this.list, order: [number, number][] = [];
    for (let i = L.length - 1; i >= 0; i--) { L[i].age += dt; if (L[i].age >= L[i].life) L.splice(i, 1); }
    for (let i = 0; i < L.length; i++) {
      const p = L[i], f = Math.exp(-p.drag * dt);
      // Light wind up the road, and swirls that push neighbours the same way.
      const gx = Math.sin(p.z * 0.7 + time * 0.9) * Math.cos(p.y * 0.9 + time * 0.6), gz = Math.sin(p.x * 0.8 - time * 0.7) * Math.cos(p.y * 0.8 - time * 0.5);
      p.vx = p.vx * f + (gx * 0.7 + 0.35) * dt; p.vz = p.vz * f + (gz * 0.7 - 0.2) * dt; p.vy = p.vy * f + p.rise * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      p.size += p.grow * dt; p.grow *= Math.exp(-dt * 0.8);
      if (p.y < p.floor + p.size * 0.25) p.y = p.floor + p.size * 0.25;
      p.turn += dt * 0.12 * (p.seed % 2 ? 1 : -1);
      order.push([i, (p.x - e[12]) * e[8] + (p.y - e[13]) * e[9] + (p.z - e[14]) * e[10]]);
    }
    order.sort((a, b) => a[1] - b[1]); // the camera looks down its own -z, so the farthest is the most negative
    order.forEach(([i], q) => {
      const p = L[i], u = p.age / p.life;
      this.a.setXYZW(q, p.x, p.y, p.z, p.size);
      col.set(p.color); this.b.setXYZW(q, col.r, col.g, col.b, p.alpha * Math.min(1, u * 14) * Math.min(1, (1 - u) * 2.2));
      this.c.setXYZW(q, p.turn, p.seed, u * u, p.floor);
    });
    this.mesh.count = L.length;
    if (L.length) this.a.needsUpdate = this.b.needsUpdate = this.c.needsUpdate = true;
  }
}

/** Hot flecks of metal: they streak, bounce, and cool from white to dull red. */
export class Sparks {
  readonly mesh: InstancedMesh;
  private p: Float32Array; private v: Float32Array; private life: Float32Array; private total: Float32Array;
  private a: InstancedBufferAttribute; private c: InstancedBufferAttribute;
  /** Colour of its own, and how much of it. Hot metal has none. */
  private t: InstancedBufferAttribute;
  private head = 0; private live = 0;
  /** The camera's own speed: riding along with a spark, it is a dot, not a streak. */
  private ride = { value: new Vector3() };
  private eye = new Vector3();
  constructor(readonly cap: number) {
    const g = new PlaneGeometry(1, 1);
    this.a = new InstancedBufferAttribute(new Float32Array(cap * 4), 4); this.c = new InstancedBufferAttribute(new Float32Array(cap * 4), 4);
    this.t = new InstancedBufferAttribute(new Float32Array(cap * 4), 4);
    this.a.setUsage(DynamicDrawUsage); this.c.setUsage(DynamicDrawUsage); this.t.setUsage(DynamicDrawUsage);
    g.setAttribute('iA', this.a); g.setAttribute('iC', this.c); g.setAttribute('iT', this.t);
    this.mesh = new InstancedMesh(g, new ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { hhRoad: ROAD_BEND, uRide: this.ride },
      vertexShader: `${BEND} attribute vec4 iA, iC, iT; uniform vec3 uRide; varying vec2 vQ; varying vec4 vT; varying float vHeat, vNear;
        void main() { vT = iT; vQ = position.xy * 2.; vHeat = iC.w;
          vec4 c = viewMatrix * vec4(iA.xyz + hhBend(iA.z), 1.); vec3 d = (viewMatrix * vec4(iC.xyz - uRide, 0.)).xyz;
          float l = length(d.xy); vec2 t = l > .01 ? d.xy / l : vec2(1., 0.);
          float w = clamp(iA.w, -c.z * .0011, max(.0001, -c.z * .0035)); // about a pixel at least, a few at most
          vNear = smoothstep(.2, .9, -c.z);
          c.xy += t * position.x * (w + min(l * .02, -c.z * .16)) + vec2(-t.y, t.x) * position.y * w;
          gl_Position = projectionMatrix * c; }`,
      fragmentShader: `varying vec2 vQ; varying vec4 vT; varying float vHeat, vNear;
        void main() { float a = max(0., 1. - dot(vQ, vQ)); a *= a;
          vec3 hot = mix(vec3(1.6, .16, .02), vec3(9., 4.6, 1.5), vHeat * vHeat) + vec3(5., 5., 4.5) * pow(vHeat, 8.);
          hot = mix(hot, vT.rgb * (1.6 + 2.2 * vHeat) + .4 * vHeat * vHeat * vHeat, vT.a);
          gl_FragColor = vec4(hot, a * smoothstep(0., .18, vHeat) * vNear);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }), cap);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 11; this.mesh.count = 0;
    this.p = new Float32Array(cap * 3); this.v = new Float32Array(cap * 3); this.life = new Float32Array(cap); this.total = new Float32Array(cap).fill(1);
  }
  add(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, color?: number): void {
    const i = this.head, k = i * 3; this.head = (i + 1) % this.cap; this.live = Math.max(this.live, i + 1);
    this.p[k] = x; this.p[k + 1] = y; this.p[k + 2] = z; this.v[k] = vx; this.v[k + 1] = vy; this.v[k + 2] = vz; this.life[i] = this.total[i] = life;
    if (color !== undefined) { col.set(color); this.t.setXYZW(i, col.r, col.g, col.b, 1); this.t.needsUpdate = true; } else if (this.t.array[i * 4 + 3]) { this.t.array[i * 4 + 3] = 0; this.t.needsUpdate = true; }
  }
  clear(): void { this.life.fill(0); this.live = this.head = this.mesh.count = 0; }
  update(dt: number, eye: Vector3): void {
    this.ride.value.copy(eye).sub(this.eye).divideScalar(Math.max(1e-4, dt)); this.eye.copy(eye);
    if (this.ride.value.length() > 70) this.ride.value.set(0, 0, 0); // the picture jumped
    let any = false;
    for (let i = 0; i < this.live; i++) {
      if (this.life[i] <= 0) { this.a.array[i * 4 + 3] = 0; this.c.array[i * 4 + 3] = 0; continue; }
      any = true; this.life[i] -= dt;
      const k = i * 3, { p, v } = this, f = Math.exp(-1.1 * dt);
      v[k + 1] -= 9.81 * dt;
      for (let a = 0; a < 3; a++) { v[k + a] *= f; p[k + a] += v[k + a] * dt; }
      if (p[k + 1] < 0.015) { p[k + 1] = 0.015; v[k + 1] *= -0.4; v[k] = v[k] * 0.7 + (p[k] * 91 % 1) * 0.8; v[k + 2] *= 0.7; }
      this.a.setXYZW(i, p[k], p[k + 1], p[k + 2], this.t.array[i * 4 + 3] ? 0.1 : 0.007); this.c.setXYZW(i, v[k], v[k + 1], v[k + 2], Math.max(0, this.life[i] / this.total[i]));
    }
    this.mesh.count = any ? this.live : 0;
    if (any) this.a.needsUpdate = this.c.needsUpdate = true; else this.live = this.head = 0;
  }
}
