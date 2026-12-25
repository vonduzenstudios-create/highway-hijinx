import { DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, PlaneGeometry, PointLight, ShaderMaterial, Vector3 } from 'three';
import type { GameContext } from '../core/context';
import { Flames, share } from '../fx/flames';
import { AIR_GLSL, AIR_UNIFORM, inAir } from '../weather/air';
import { BEND, ROAD_BEND } from '../world/bend';
import type { Vehicle } from './vehicle';

const MAX_FIRES = 6, TONGUES = 46, PUFFS = 70, LIGHTS = 2;
const p = new Vector3();

interface Blaze { v: Vehicle; age: number; life: number }
/** The fires of one moment. How big each is, the car itself remembers. */
export type FireFrame = Blaze[];

const NOISE = /* glsl */ `
float h(vec3 p) { p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float n(vec3 x) { vec3 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f);
  return mix(mix(mix(h(i), h(i + vec3(1,0,0)), f.x), mix(h(i + vec3(0,1,0)), h(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(h(i + vec3(0,0,1)), h(i + vec3(1,0,1)), f.x), mix(h(i + vec3(0,1,1)), h(i + vec3(1,1,1)), f.x), f.y), f.z); }
float fbm(vec3 x) { return n(x) * .55 + n(x * 2.1 + 3.) * .28 + n(x * 4.3 + 7.) * .17; }
`;

/** Engine fires: they smoulder, take hold, blacken the car and burn out. */
export class Fires {
  private due = new Map<Vehicle, number>();
  private burning: Blaze[] = [];
  private drawn = 0;
  private flames: Flames | null = null;
  private smoke: Mesh | null = null;
  private sA!: InstancedBufferAttribute; private sB!: InstancedBufferAttribute;
  /** Shared with burning petrol, which borrows those that are free. */
  readonly lights: PointLight[] = [];
  private puffs = Array.from({ length: MAX_FIRES * PUFFS }, () => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, age: 9, life: 1, size: 0, dark: 0 }));
  private head = 0;
  private owed = 0;
  private clock = 0;

  /** Fires burning now. */
  get count(): number { return this.burning.length; }

  init(ctx: GameContext): void {
    const quad = (cap: number, vs: string, fs: string) => {
      const g = new InstancedBufferGeometry(), q = new PlaneGeometry(1, 1);
      g.setIndex(q.index); g.setAttribute('position', q.attributes.position); g.setAttribute('uv', q.attributes.uv);
      const a = new InstancedBufferAttribute(new Float32Array(cap * 4), 4), b = new InstancedBufferAttribute(new Float32Array(cap * 4), 4);
      a.setUsage(DynamicDrawUsage); b.setUsage(DynamicDrawUsage);
      g.setAttribute('iA', a); g.setAttribute('iB', b); g.instanceCount = 0;
      const m = new Mesh(g, new ShaderMaterial({ vertexShader: BEND + vs, fragmentShader: fs, transparent: true, depthWrite: false, uniforms: { hhRoad: ROAD_BEND, hhAir: AIR_UNIFORM } }));
      m.frustumCulled = false;
      ctx.scene.add(m);
      return { m, a, b };
    };
    const s = quad(MAX_FIRES * PUFFS, /* glsl */ `
      attribute vec4 iA, iB; varying vec2 u; varying vec4 k;
      void main() { u = uv; k = iB; vec4 c = viewMatrix * vec4(iA.xyz + hhBend(iA.z), 1.); float a = iB.x * 6.283; c.xy += mat2(cos(a), sin(a), -sin(a), cos(a)) * position.xy * iA.w; gl_Position = projectionMatrix * c; }`, /* glsl */ `
      varying vec2 u; varying vec4 k; ${AIR_GLSL} ${NOISE}
      void main() {
        vec2 q = u * 2. - 1.; float r = length(q), s = k.x * 61.;
        float w = fbm(vec3(q * 1.7 + s, k.w * 1.3 + s)), a = smoothstep(1., .15, r + (w - .5) * 1.25);
        vec3 lit = mix(vec3(.018), vec3(.17, .165, .16), k.z) * (.55 + .9 * w + .25 * q.y) * ${inAir('day')};
        gl_FragColor = vec4(lit, a * k.y);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`);
    this.flames = new Flames(ctx.scene, MAX_FIRES * TONGUES);
    this.smoke = s.m; this.sA = s.a; this.sB = s.b; s.m.renderOrder = 12;
    for (let i = 0; i < LIGHTS; i++) { const l = new PointLight(0xffa050, 0, 14, 2); this.lights.push(l); ctx.scene.add(l); }
  }

  /** Lights a car after a delay in seconds. */
  ignite(v: Vehicle, delay: number): void { if (!this.due.has(v) && !v.fire && this.due.size + this.burning.length < MAX_FIRES) this.due.set(v, delay); }

  clear(): void {
    for (const b of this.burning) b.v.fire = 0;
    this.due.clear(); this.burning.length = 0;
    for (const q of this.puffs) q.age = q.life;
  }

  snapshot(): FireFrame { return this.burning.map((b) => ({ ...b })); }
  restore(a: FireFrame): void { this.burning = a.map((b) => ({ ...b })); }

  postStep(ctx: GameContext, dt: number): void {
    for (const [v, t] of this.due) {
      if (v.body.removed) { this.due.delete(v); continue; }
      if (t > dt) { this.due.set(v, t - dt); continue; }
      this.due.delete(v);
      this.burning.push({ v, age: 0, life: (60 + ctx.random() * 50) * (1 - 0.4 * v.weather.rain - 0.3 * v.weather.snow) });
      v.fire = 0.02;
      ctx.events.emit('fireStarted', { vehicle: v, point: v.deform(0, v.spec.noseY, v.spec.rearEngine ? -v.spec.length / 2 + 0.8 : v.spec.frontAxle, new Vector3()) });
    }
    for (const b of [...this.burning]) {
      b.age += dt;
      b.v.fire = Math.max(0, Math.min(1, b.age / 14) * Math.min(1, (b.life - b.age) / 18));
      b.v.soot = Math.min(1, b.v.soot + b.v.fire * dt * 0.022);
      if (b.v.fire > 0.5 && b.v.brokenGlass !== 15 && ctx.random() < dt * 0.12) {
        const pane = (['windshield', 'left', 'right', 'rear'] as const).find((_, i) => !(b.v.brokenGlass & [1, 4, 8, 2][i]) && (b.v.spec.panes ?? 15) & [1, 4, 8, 2][i]);
        if (pane) { b.v.brokenGlass |= { windshield: 1, rear: 2, left: 4, right: 8 }[pane]; ctx.events.emit('glassBroke', { vehicle: b.v, pane, point: b.v.toWorld(0, b.v.spec.beltY + 0.2, 0.3) }); }
      }
      if (b.v.body.removed || b.age > b.life) { b.v.fire = 0; this.burning.splice(this.burning.indexOf(b), 1); }
    }
  }

  render(ctx: GameContext, dt: number): void {
    if (!this.flames || !this.smoke) return;
    // The replay jumps about in time: let the smoke of that moment build up again unseen.
    if (ctx.time < this.drawn - 1e-3 || ctx.time > this.drawn + dt + 0.2) {
      for (const q of this.puffs) q.age = q.life;
      if (this.burning.length) for (let i = 0; i < 40; i++) this.draw(0.12);
    }
    this.drawn = ctx.time;
    this.draw(dt);
  }

  private draw(dt: number): void {
    if (!this.flames || !this.smoke) return;
    const t = (this.clock = (this.clock + dt) % 1000), part = share(), big = 0.95 + 0.35 * (1 - part);
    this.flames.begin();
    this.owed += dt * 16;
    const spawn = Math.floor(this.owed); this.owed -= spawn;
    this.burning.forEach(({ v }, k) => {
      const s = v.spec, f = v.fire, back = s.rearEngine, z0 = back ? -s.length / 2 + 0.1 : s.cowl - f * 0.5, z1 = back ? -s.length / 2 + 1.5 : s.length / 2 - 0.25;
      for (let i = 0; i < TONGUES; i++) {
        const a = Math.abs(Math.sin(i * 12.9898 + k * 4.1) * 43758.5) % 1, b = Math.abs(Math.sin(i * 78.233 + k) * 12543.1) % 1, cyc = (t * (0.7 + a * 0.6) + b * 7) % 1;
        if (i / TONGUES > (0.25 + f * 0.75) * part) continue;
        // Out of the gaps around the bonnet and through the grille, then everywhere.
        const edge = i % 3 === 0, x = (a - 0.5) * s.width * (edge ? 0.95 : 0.7);
        v.deform(x, s.noseY - 0.05 - (i % 5 === 0 ? 0.35 : 0), i % 5 === 0 ? z1 + 0.2 : z0 + (z1 - z0) * b, p);
        const size = (0.35 + a * 0.6) * (0.35 + f * 0.95);
        const h = size * big * (1.15 + f * 0.9 + Math.sin(cyc * 6.28) * 0.2);
        this.flames!.add(p.x, p.y - 0.05, p.z, h, (a + b) % 1, Math.min(1, f * 5) * (0.6 + 0.3 * Math.sin(cyc * 6.28)), -v.velocity.x * 0.045 * h, -v.velocity.z * 0.045 * h, 0.95, 0.1);
      }
      const l = this.lights[k];
      if (l) { v.deform(0, s.noseY + 0.6, s.frontAxle, l.position); l.intensity = f * (16 + 5 * Math.sin(t * 17) + 4 * Math.sin(t * 29.3)); }
      for (let i = 0; i < spawn; i++) {
        const q = this.puffs[this.head]; this.head = (this.head + 1) % this.puffs.length;
        v.deform((Math.random() - 0.5) * 1.1, s.noseY + 0.25 + f * 0.6, z0 + (z1 - z0) * Math.random(), p);
        Object.assign(q, { x: p.x, y: p.y, z: p.z, vx: v.velocity.x * 0.4 + (Math.random() - 0.5) * 0.5, vy: 1.6 + f * 2.2 + Math.random(), vz: v.velocity.z * 0.4 + (Math.random() - 0.5) * 0.5, age: 0, life: 3.5 + Math.random() * 2.5, size: 0.5 + f * 0.7, dark: Math.min(1, f * 2.5) });
      }
    });
    for (let i = this.burning.length; i < LIGHTS; i++) this.lights[i].intensity = 0;
    let m = 0;
    this.puffs.forEach((q, i) => {
      if (q.age >= q.life) return;
      q.age += dt; const u = q.age / q.life;
      q.vx += (0.9 - q.vx) * dt * 0.5; q.vz += (0.4 - q.vz) * dt * 0.5; q.vy *= 1 - 0.25 * dt;
      q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt;
      this.sA.setXYZW(m, q.x, q.y, q.z, q.size * (1 + u * 4.2));
      this.sB.setXYZW(m++, (i * 0.618) % 1, 0.85 * Math.min(1, u * 14) * (1 - u) ** 1.2, 1 - q.dark * 0.95, q.age);
    });
    this.flames.end();
    (this.smoke.geometry as InstancedBufferGeometry).instanceCount = m;
    this.sA.needsUpdate = this.sB.needsUpdate = true;
  }
}
