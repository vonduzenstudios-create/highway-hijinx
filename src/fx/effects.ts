import {
  BoxGeometry, CanvasTexture, Color, DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh, Matrix4, MeshPhysicalMaterial,
  MeshStandardMaterial, NormalBlending, PlaneGeometry, Quaternion, ShaderMaterial, Vector3, type Material,
} from 'three';
import type { GameContext, System } from '../core/context';
import { groundHeight } from '../world/road';

const v3 = new Vector3(), M = new Matrix4(), Q = new Quaternion(), S = new Vector3(), col = new Color();

/** Small tumbling solids: glass cubes, chips, pulp. */
class Chunks {
  readonly mesh: InstancedMesh;
  private p: Float32Array; private v: Float32Array; private life: Float32Array; private size: Float32Array; private spin: Float32Array;
  private head = 0;
  constructor(readonly cap: number, mat: Material, private aspect: Vector3, private bounce: number) {
    this.mesh = new InstancedMesh(new BoxGeometry(1, 1, 1), mat, cap);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false; this.mesh.castShadow = true;
    this.p = new Float32Array(cap * 3); this.v = new Float32Array(cap * 3); this.spin = new Float32Array(cap * 2);
    this.life = new Float32Array(cap); this.size = new Float32Array(cap);
    M.makeScale(0, 0, 0);
    for (let i = 0; i < cap; i++) { this.mesh.setMatrixAt(i, M); this.mesh.setColorAt(i, col.set(0xffffff)); }
  }
  add(x: Vector3, vx: number, vy: number, vz: number, size: number, life: number, color: number, r: () => number): void {
    const i = this.head; this.head = (i + 1) % this.cap;
    this.p.set([x.x, x.y, x.z], i * 3); this.v.set([vx, vy, vz], i * 3);
    this.size[i] = size; this.life[i] = life; this.spin[i * 2] = r() * 6; this.spin[i * 2 + 1] = 5 + r() * 25;
    this.mesh.setColorAt(i, col.set(color)); this.mesh.instanceColor!.needsUpdate = true;
  }
  clear(): void {
    this.life.fill(0); M.makeScale(0, 0, 0);
    for (let i = 0; i < this.cap; i++) this.mesh.setMatrixAt(i, M);
    this.mesh.instanceMatrix.needsUpdate = true;
  }
  update(dt: number): void {
    for (let i = 0; i < this.cap; i++) {
      if (this.life[i] <= 0) continue;
      const k = i * 3, p = this.p, v = this.v;
      this.life[i] -= dt;
      const moving = Math.abs(v[k]) + Math.abs(v[k + 1]) + Math.abs(v[k + 2]) > 0.05;
      if (!moving && this.life[i] > 0.4) continue;
      v[k + 1] -= 9.81 * dt;
      for (let a = 0; a < 3; a++) p[k + a] += v[k + a] * dt;
      const g = groundHeight(p[k], p[k + 2]) + this.size[i] * this.aspect.y * 0.5;
      if (p[k + 1] < g) {
        p[k + 1] = g; v[k + 1] = v[k + 1] < -0.6 ? -v[k + 1] * this.bounce : 0;
        const f = Math.exp(-dt * 60 * 0.09); v[k] *= f; v[k + 2] *= f; this.spin[i * 2 + 1] *= 0.8;
        if (Math.hypot(v[k], v[k + 2]) < 0.15 && v[k + 1] === 0) v.fill(0, k, k + 3);
      }
      this.spin[i * 2] += this.spin[i * 2 + 1] * dt;
      const s = this.life[i] <= 0 ? 0 : this.size[i] * Math.min(1, this.life[i] * 2.5);
      Q.setFromAxisAngle(v3.set(Math.sin(i), Math.cos(i * 2.3), Math.sin(i * 1.7)).normalize(), this.spin[i * 2]);
      M.compose(v3.fromArray(p, k), Q, S.copy(this.aspect).multiplyScalar(s));
      this.mesh.setMatrixAt(i, M);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

/** Camera-facing soft sprites: tyre smoke, dust, sparks. */
class Sprites {
  readonly mesh: InstancedMesh;
  private p: Float32Array; private v: Float32Array;
  private a: InstancedBufferAttribute; private b: InstancedBufferAttribute; private c: InstancedBufferAttribute;
  private life: Float32Array; private total: Float32Array; private grow: Float32Array; private rad: Float32Array; private alpha: Float32Array;
  private head = 0;
  constructor(readonly cap: number, private kind: 'smoke' | 'spark', map: CanvasTexture, private gravity: number, private drag: number) {
    const g = new PlaneGeometry(1, 1);
    this.a = new InstancedBufferAttribute(new Float32Array(cap * 4), 4); // position, size
    this.b = new InstancedBufferAttribute(new Float32Array(cap * 4), 4); // colour, alpha
    this.c = new InstancedBufferAttribute(new Float32Array(cap * 4), 4); // velocity, seed
    for (const x of [this.a, this.b, this.c]) x.setUsage(DynamicDrawUsage);
    g.setAttribute('iA', this.a); g.setAttribute('iB', this.b); g.setAttribute('iC', this.c);
    const spark = kind === 'spark';
    const m = new ShaderMaterial({
      uniforms: { map: { value: map } }, transparent: true, depthWrite: false, blending: NormalBlending,
      vertexShader: `attribute vec4 iA, iB, iC; varying vec2 vUv; varying vec4 vC;
        void main() { vUv = uv; vC = iB;
          vec4 c = viewMatrix * vec4(iA.xyz, 1.);
          ${spark ? `vec3 d = (viewMatrix * vec4(iC.xyz, 0.)).xyz; float l = length(d.xy); vec2 t = l > .01 ? d.xy / l : vec2(1., 0.);
          c.xy += t * position.x * (iA.w + l * .018) + vec2(-t.y, t.x) * position.y * iA.w;`
          : 'float s = sin(iC.w), k = cos(iC.w); c.xy += mat2(k, s, -s, k) * position.xy * iA.w;'}
          gl_Position = projectionMatrix * c; }`,
      fragmentShader: `uniform sampler2D map; varying vec2 vUv; varying vec4 vC;
        void main() { ${spark ? 'vec2 q = vUv * 2. - 1.; float a = max(0., 1. - dot(q, q)); gl_FragColor = vec4(vC.rgb * (1. + 5. * a), a * vC.a);'
          : 'gl_FragColor = vec4(vC.rgb, texture2D(map, vUv).a * vC.a);'}
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new InstancedMesh(g, m, cap);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = spark ? 11 : 10;
    this.p = new Float32Array(cap * 3); this.v = new Float32Array(cap * 3);
    this.life = new Float32Array(cap); this.total = new Float32Array(cap).fill(1); this.grow = new Float32Array(cap);
    this.rad = new Float32Array(cap); this.alpha = new Float32Array(cap);
  }
  add(x: Vector3, vx: number, vy: number, vz: number, size: number, grow: number, life: number, color: number, alpha: number, r: () => number): void {
    const i = this.head; this.head = (i + 1) % this.cap;
    this.p.set([x.x, x.y, x.z], i * 3); this.v.set([vx, vy, vz], i * 3);
    this.life[i] = this.total[i] = life; this.grow[i] = grow; this.rad[i] = size; this.alpha[i] = alpha;
    col.set(color); this.b.setXYZW(i, col.r, col.g, col.b, 0); this.c.setW(i, r() * 6.28);
  }
  clear(): void { this.life.fill(0); }
  update(dt: number): void {
    const f = Math.exp(-this.drag * dt);
    for (let i = 0; i < this.cap; i++) {
      if (this.life[i] <= 0) { this.a.array[i * 4 + 3] = 0; continue; }
      this.life[i] -= dt;
      const k = i * 3, p = this.p, v = this.v, u = Math.max(0, this.life[i] / this.total[i]);
      v[k + 1] -= this.gravity * dt;
      for (let a = 0; a < 3; a++) { v[k + a] *= f; p[k + a] += v[k + a] * dt; }
      if (this.kind === 'spark' && p[k + 1] < 0.02) { p[k + 1] = 0.02; v[k + 1] *= -0.45; }
      this.rad[i] += this.grow[i] * dt;
      this.a.setXYZW(i, p[k], p[k + 1], p[k + 2], this.rad[i]);
      this.b.setW(i, this.alpha[i] * (this.kind === 'smoke' ? Math.min(1, (1 - u) * 8) * u : Math.min(1, u * 2)));
      this.c.array[i * 4] = v[k]; this.c.array[i * 4 + 1] = v[k + 1]; this.c.array[i * 4 + 2] = v[k + 2];
    }
    this.a.needsUpdate = this.b.needsUpdate = this.c.needsUpdate = true;
  }
}

function puff(r: () => number): CanvasTexture {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d')!;
  for (let i = 0; i < 46; i++) {
    const a = r() * 6.28, d = r() * 34, x = 64 + Math.cos(a) * d, y = 64 + Math.sin(a) * d, s = 10 + r() * 22;
    const f = g.createRadialGradient(x, y, 0, x, y, s);
    f.addColorStop(0, `rgba(255,255,255,${0.1 + r() * 0.1})`); f.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = f; g.fillRect(0, 0, 128, 128);
  }
  return new CanvasTexture(c);
}

/** Watches events and skidding tyres and throws up smoke, sparks, glass and bits. */
export class Effects implements System {
  private glass!: Chunks; private bits!: Chunks; private wet!: Chunks; private smoke!: Sprites; private sparks!: Sprites;
  private owed = 0;

  init(ctx: GameContext): void {
    const r = ctx.random, map = puff(r);
    this.glass = new Chunks(1600, new MeshPhysicalMaterial({ color: 0xcfe6e0, roughness: 0.05, transparent: true, opacity: 0.75, clearcoat: 1 }), new Vector3(1, 0.6, 1), 0.3);
    this.glass.mesh.castShadow = false;
    this.bits = new Chunks(500, new MeshStandardMaterial({ roughness: 0.8, metalness: 0.1 }), new Vector3(1, 0.4, 0.7), 0.28);
    this.wet = new Chunks(400, new MeshPhysicalMaterial({ roughness: 0.18, clearcoat: 1 }), new Vector3(1, 0.7, 0.85), 0.05);
    this.smoke = new Sprites(700, 'smoke', map, -0.25, 1.4);
    this.sparks = new Sprites(700, 'spark', map, 9.8, 0.6);
    ctx.scene.add(this.glass.mesh, this.bits.mesh, this.wet.mesh, this.smoke.mesh, this.sparks.mesh);
    const rnd = (s: number) => (r() - 0.5) * 2 * s;

    ctx.events.on('glassBroke', ({ vehicle: v, pane, point }) => {
      const s = v.spec, w = s.width * 0.4, side = pane === 'left' ? 1 : pane === 'right' ? -1 : 0;
      const [z0, z1] = pane === 'windshield' ? [s.roofFront, s.cowl] : pane === 'rear' ? [s.deck, s.roofRear] : [s.sideGlassEnd, s.cowl - 0.3];
      for (let i = 0; i < 130; i++) {
        const u = r(), x = side ? side * w : rnd(w * 0.85), z = z0 + (z1 - z0) * u;
        const y = side ? s.beltY + r() * (s.height - s.beltY - 0.1) : s.beltY + (s.height - s.beltY) * (pane === 'windshield' ? 1 - u : u);
        const p = v.toWorld(x, y, z);
        const push = 1.5 / (0.3 + p.distanceTo(point));
        this.glass.add(p, v.velocity.x + rnd(1.6) + side * v.matrix.elements[0] * 2 + (p.x - point.x) * push, v.velocity.y + 0.6 + r() * 2.2,
          v.velocity.z + rnd(1.6) + (p.z - point.z) * push, 0.012 + r() * 0.02, 14 + r() * 12, 0xffffff, r);
      }
    });
    ctx.events.on('itemBroke', ({ item, velocity, point }) => {
      const c = item.def.pieces;
      if (!c) return;
      const pool = c.wet ? this.wet : this.bits;
      for (let i = 0; i < c.count; i++) pool.add(point, velocity.x * 0.35 + rnd(3), Math.abs(velocity.y) * 0.2 + r() * 3.2, velocity.z * 0.35 + rnd(3), c.size * (0.4 + r()), 25, c.color, r);
      for (let i = 0; i < 7; i++) this.smoke.add(point, rnd(1.4), 0.6 + r(), rnd(1.4), 0.2, 1.3, 0.7 + r() * 0.5, c.color, c.wet ? 0.35 : 0.5, r);
    });
    ctx.events.on('vehicleHit', ({ vehicle: v, other, surface, impulse, speed, slide, point }) => {
      const metal = !!other || surface === 'steel' || surface === 'concrete' || surface === 'asphalt';
      const n = metal ? Math.min(14, slide > 3 ? 1 + impulse / 900 : 0) : 0;
      for (let i = 0; i < n; i++) this.sparks.add(point, v.velocity.x * 0.7 + rnd(3), 0.8 + r() * 3, v.velocity.z * 0.7 + rnd(3), 0.012 + r() * 0.012, 0, 0.3 + r() * 0.6, 0xffa040, 1, r);
      if (speed > 4 && impulse > 1500) {
        const k = Math.min(10, impulse / 1800);
        for (let i = 0; i < k; i++) {
          this.bits.add(point, v.velocity.x * 0.8 + rnd(4), 1 + r() * 4, v.velocity.z * 0.8 + rnd(4), 0.03 + r() * 0.1, 40, r() < 0.5 ? 0x111112 : v.color.getHex(), r);
          this.smoke.add(point, v.velocity.x * 0.4 + rnd(2), 0.5 + r(), v.velocity.z * 0.4 + rnd(2), 0.4, 1.6, 0.9 + r() * 0.8, 0x9a948b, 0.3, r);
        }
      }
      if (surface === 'grass' && slide > 2) this.smoke.add(point, v.velocity.x * 0.3, 1 + r(), v.velocity.z * 0.3, 0.5, 1.8, 1.4, 0x6d5a40, 0.45, r);
    });
    ctx.events.on('itemHitVehicle', ({ impulse, speed, point, vehicle: v }) => {
      if (speed < 6 || impulse < 60) return;
      for (let i = 0; i < 9; i++) this.sparks.add(point, v.velocity.x * 0.6 + rnd(4), 1 + r() * 3, v.velocity.z * 0.6 + rnd(4), 0.012, 0, 0.25 + r() * 0.3, 0xffb060, 1, r);
    });
  }

  /** Sweeps up everything left over from the last round. */
  clear(): void { for (const s of [this.glass, this.bits, this.wet, this.smoke, this.sparks]) s.clear(); }

  render(ctx: GameContext, dt: number): void {
    if (!dt) return;
    const r = ctx.random;
    this.owed += dt * 45;
    if (this.owed >= 1) {
      this.owed %= 1;
      for (const v of ctx.vehicles) {
        for (const w of v.wheels) if (w.attached && w.slip > 4) {
          v3.copy(w.pos).setY(0.12);
          this.smoke.add(v3, v.velocity.x * 0.25 + (r() - 0.5), 0.4 + r() * 0.5, v.velocity.z * 0.25 + (r() - 0.5), 0.35, 1.5, 0.9 + r() * 0.9, 0xc9c9c9, Math.min(0.34, w.slip * 0.018), r);
        }
        if (!v.engineAlive && r() < 0.25) {
          v.toWorld((r() - 0.5) * 0.8, v.spec.noseY, v.spec.frontAxle, v3);
          this.smoke.add(v3, (r() - 0.5) * 0.4, 0.9 + r() * 0.8, (r() - 0.5) * 0.4, 0.3, 0.9, 2.2 + r() * 1.6, r() < 0.5 ? 0xdadada : 0x6e6e6e, 0.3, r);
        }
      }
    }
    for (const s of [this.glass, this.bits, this.wet, this.smoke, this.sparks]) s.update(dt);
  }
}
