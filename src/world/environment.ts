import {
  BackSide, BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, CylinderGeometry, ExtrudeGeometry, Group, Mesh, MeshStandardMaterial,
  PlaneGeometry, ShaderMaterial, Shape, SRGBColorSpace, Vector2, type Material, type Object3D,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { GameContext, System } from '../core/context';
import type { StaticBox } from '../physics/world';
import { quality } from '../graphics/quality';
import { HAZE } from '../graphics/sky';
import { AIR_UNIFORM, inAir } from '../weather/air';
import { BRIDGE_POST, POST } from '../weather/lampGlsl';
import { loadMaterials, type Materials } from './materials';
import { heading } from './bend';
import { addStatics, BRIDGE, INNER_EDGE, moveBridge, PERIOD, RAIL_X } from './road';
import { Slices } from './slices';
import { terrainHeight, Woods } from './woods';

const FAR = -1500, NEAR = 1000;
/** Distance between lamp posts, and between the posts of the guard rail. */
const LAMPS = POST.every, POSTS = 3.81;

/** Drops texture coordinates: the scenery shaders work from world position. */
const bare = (g: BufferGeometry): BufferGeometry => { const n = g.index ? g.toNonIndexed() : g; n.deleteAttribute('uv'); return n; };
const outline = (pts: number[][]) => new Shape(pts.map(([x, y]) => new Vector2(x, y)));
/** Stretches an outline in x and y along z. */
const along = (pts: number[][], z0: number, z1: number, steps = 1) => bare(new ExtrudeGeometry(outline(pts), { depth: z1 - z0, bevelEnabled: false, steps }).translate(0, 0, z0));

/** Everything that stands still: road, bridge, verge, woods, signs. */
export class Environment implements System {
  readonly group = new Group();
  private woods = new Woods();
  /** Tree trunks within about 115 m of the road's middle and 130 m of the bridge, for anything that has to walk or fly between them. */
  readonly trunks = this.woods.trunks;

  async init(ctx: GameContext): Promise<void> {
    this.solid = addStatics(ctx.physics, ctx.weather);
    this.group.userData.scenery = true; // appears in car reflections
    ctx.scene.add(this.group);
    const [m] = await Promise.all([loadMaterials(), this.woods.init(ctx)]);
    this.group.add(this.woods.group);
    this.rolls(this.put(new PlaneGeometry(RAIL_X * 2 + 1.6, NEAR - FAR, 1, 250).rotateX(-Math.PI / 2).translate(0, 0, (NEAR + FAR) / 2), m.road, false), 10, FAR, NEAR);
    this.barriers(m);
    this.terrain(m);
    this.lamps(m);
    const before = this.group.children.length;
    this.bridge(m);
    this.sign(m);
    // The bridges and signs further along are the same ones again.
    this.landmarks = this.group.children.slice(before) as Mesh[];
    for (const o of this.landmarks) { o.frustumCulled = false; this.repeats(o); }
    this.hills();
  }

  /** Named pieces, for `?measure`. */
  get parts(): Record<string, Object3D[]> {
    return { 'road, ground, bridge': this.group.children.filter((o) => o !== this.woods.group), ...this.woods.parts };
  }

  private thin(): void {
    const low = quality.level === 'low';
    this.posts.reach = low ? 260 : Infinity;
    this.posts.thin = this.sliced.get(this.handrail)!.thin = low;
  }

  render(ctx: GameContext): void {
    this.thin();
    if (this.endless) this.roll(ctx.camera.position.z);
    this.woods.update(ctx.camera.position, ctx.time);
  }

  /** Leaves out what nobody misses in a mirror. */
  mirrored(on: boolean): void {
    this.woods.mirrored(on);
    for (const { o, copies } of this.repeating) {
      if (o === this.handrail) { o.visible = !on; copies[1].visible = !on && this.endless; }
      // The view is narrow, so what lies ahead of the car can be skipped whole.
      if (this.landmarks.includes(o)) for (const c of copies) c.frustumCulled = on;
    }
    // Posts further off than this are thinner than a pixel.
    if (on) this.posts.reach = 120; else this.thin();
  }

  /** Scenery without end, for a drive: it moves along with the camera, in steps that do not show. Off, everything is back where the bridge is. */
  get endless(): boolean { return this.woods.endless; }
  set endless(on: boolean) {
    this.woods.endless = on;
    for (const { copies } of this.repeating) copies[1].visible = on;
    for (const o of this.ends) o.visible = !on;
    if (on) return;
    for (const { o } of this.rolling) o.position.z = 0;
    for (const { o, z } of this.repeating) o.position.z = z;
    this.far.position.z = 0; this.far.rotation.y = 0;
    this.carry(0);
  }

  /** Those of the guard rail. */
  private posts!: Slices;
  /** Pipes along the bridge. */
  private handrail!: Mesh;
  private solid: StaticBox[] = [];
  private bridgeAt = 0;
  private landmarks: Mesh[] = [];
  private far!: Mesh;
  /** Pieces that look the same after every `step` metres, and where their middle is. */
  private rolling: { o: Mesh; step: number; middle: number }[] = [];
  /** Pieces that come back after every PERIOD, each drawn twice on a drive: the two places nearest to the camera. */
  private repeating: { o: Mesh; z: number; copies: Mesh[] }[] = [];
  /** Ground beyond one PERIOD, for looking down the road from the bridge. */
  private ends: Mesh[] = [];

  private sliced = new Map<Mesh, Slices>();
  /** For long pieces of many triangles: only the stretch in view is drawn. */
  private slice(o: Mesh, every: number): Slices { const s = new Slices(o.geometry, every); s.watch(o); this.sliced.set(o, s); return s; }

  private rolls(o: Mesh, step: number, from: number, to: number): void { o.frustumCulled = false; this.rolling.push({ o, step, middle: (from + to) / 2 }); }
  private repeats(o: Mesh): void {
    const again = o.clone(); again.visible = false; this.group.add(again); this.sliced.get(o)?.watch(again);
    this.repeating.push({ o, z: o.position.z, copies: [o, again] });
  }

  private roll(z: number): void {
    for (const { o, step, middle } of this.rolling) o.position.z = step * Math.round((z - middle) / step);
    const here = Math.round(z / PERIOD), next = here + (z > here * PERIOD ? 1 : -1);
    for (const r of this.repeating) { r.copies[0].position.z = r.z + here * PERIOD; r.copies[1].position.z = r.z + next * PERIOD; }
    this.far.position.z = z; this.far.rotation.y = -heading();
    this.carry(here * PERIOD);
  }

  private carry(to: number): void { if (to !== this.bridgeAt) { moveBridge(this.solid, to - this.bridgeAt); this.bridgeAt = to; } }

  private put(g: BufferGeometry, m: Material, cast = true): Mesh {
    const o = new Mesh(g, m); o.castShadow = cast; o.receiveShadow = true;
    o.renderOrder = 1; // after the cars, so what they cover is never shaded
    this.group.add(o); return o;
  }

  private barriers(m: Materials): void {
    const right = [[0.3, 0], [0.3, 0.075], [0.175, 0.255], [0.105, 0.82], [0.085, 0.93], [0.06, 0.95]];
    const wall = this.put(along([...right, ...right.map(([x, y]) => [-x, y]).reverse()], FAR, NEAR, 250), m.barrier);
    this.rolls(wall, 10, FAR, NEAR); this.slice(wall, 50);
    // Rolled steel rail: two ridges facing the road, on posts with spacer blocks.
    const z0 = -800, z1 = 500, rail: BufferGeometry[] = [], parts: BufferGeometry[] = [];
    const wave = [[0, 0.44], [0.012, 0.455], [0.075, 0.49], [0.082, 0.53], [0.02, 0.57], [0.004, 0.6], [0.02, 0.63], [0.082, 0.67], [0.075, 0.71], [0.012, 0.745], [0, 0.76]];
    for (const s of [-1, 1]) {
      const face = wave.map(([d, y]) => [s * (RAIL_X + 0.02 - d), y]), back = wave.map(([d, y]) => [s * (RAIL_X + 0.028 - d), y]).reverse();
      rail.push(along(s > 0 ? [...back, ...face] : [...face, ...back], z0, z1, 130));
    }
    for (let z = z0; z < z1; z += POSTS) {
      for (const s of [-1, 1]) {
        parts.push(bare(new BoxGeometry(0.16, 0.34, 0.12).translate(s * (RAIL_X + 0.115), 0.6, z)));
        // I-section post
        parts.push(bare(new BoxGeometry(0.012, 0.9, 0.1).translate(s * (RAIL_X + 0.2), 0.38, z)), bare(new BoxGeometry(0.012, 0.9, 0.1).translate(s * (RAIL_X + 0.35), 0.38, z)), bare(new BoxGeometry(0.15, 0.9, 0.01).translate(s * (RAIL_X + 0.275), 0.38, z)));
        if (z > -160 && z < 120) for (const y of [0.55, 0.65]) rail.push(bare(new CylinderGeometry(0.016, 0.016, 0.02, 6).rotateZ(Math.PI / 2).translate(s * (RAIL_X + 0.008), y, z)));
      }
    }
    const rails = this.put(mergeGeometries(rail)!, m.steel);
    this.rolls(rails, POSTS, z0, z1); this.slice(rails, 40);
    const posts = this.put(mergeGeometries(parts)!, m.steel);
    this.rolls(posts, POSTS, z0, z1);
    this.posts = this.slice(posts, 40);
  }

  private bridge(m: Materials): void {
    const { under, deck, halfWidth: w, parapet, reach } = BRIDGE, parts: BufferGeometry[] = [];
    const box = (x: number, y: number, z: number, a: number, b: number, c: number) => parts.push(bare(new BoxGeometry(a, b, c, Math.ceil(a / 4), 1, 1).translate(x, y, z)));
    box(0, deck - 0.17, 0, reach * 2, 0.34, w * 2 + 0.3);
    // I-shaped girders with stiffeners.
    for (const z of [-4.2, -2.1, 0, 2.1, 4.2]) {
      const h = deck - 0.34 - under;
      box(0, under + h / 2, z, reach * 2, h, 0.26); box(0, under + 0.1, z, reach * 2, 0.2, 0.66); box(0, under + h - 0.06, z, reach * 2, 0.12, 0.72);
    }
    for (let x = -reach + 4; x < reach; x += 6) box(x, under + 0.45, 0, 0.25, 0.7, w * 2 - 1.6);
    for (const s of [-1, 1]) {
      // Parapet with a sloped cap that throws the rain off, and a drip edge under the slab.
      const top = deck + parapet * 0.72, z = s * w;
      const g = along([[-0.11, deck], [0.11, deck], [0.11, top - 0.09], [0.15, top - 0.08], [0.15, top - 0.012], [-0.15, top], [-0.15, top - 0.08], [-0.11, top - 0.09]], -reach, reach, 17);
      parts.push(g.rotateY(Math.PI / 2).translate(0, 0, z));
      box(0, deck + 0.08, s * (w - 1), reach * 2, 0.16, 2);
    }
    for (const x of [0, -1, 1]) {
      const px = x * (RAIL_X + 2.6);
      box(px, under - 0.45, 0, 1.3, 0.9, w * 2 - 0.6);
      const rad = x ? 0.42 : 0.36;
      for (const z of [-3, 0, 3]) parts.push(bare(new CylinderGeometry(rad, rad, under - 0.9, 28).translate(px, (under - 0.9) / 2, z)));
    }
    this.put(mergeGeometries(parts)!, m.bridge);
    this.put(bare(new PlaneGeometry(400, (w - 2) * 2, 40, 1).rotateX(-Math.PI / 2).translate(0, deck + 0.012, 0)), m.deck, false);
    const rail: BufferGeometry[] = [];
    for (const s of [-1, 1]) {
      rail.push(bare(new CylinderGeometry(0.035, 0.035, reach * 2, 16, 34).rotateZ(Math.PI / 2).translate(0, deck + parapet, s * w)));
      for (let x = -reach; x <= reach; x += 2) {
        rail.push(bare(new CylinderGeometry(0.022, 0.022, parapet * 0.28, 10).translate(x, deck + parapet * 0.86, s * w)));
        rail.push(bare(new BoxGeometry(0.13, 0.012, 0.13).translate(x, deck + parapet * 0.72 + 0.003, s * w)), bare(new CylinderGeometry(0.043, 0.043, 0.07, 12).rotateZ(Math.PI / 2).translate(x, deck + parapet, s * w)));
        for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) rail.push(bare(new CylinderGeometry(0.009, 0.009, 0.022, 6).translate(x + a * 0.045, deck + parapet * 0.72 + 0.016, s * w + b * 0.045)));
      }
    }
    // Two lamps for those who walk across, on the far pavement.
    for (const s of [-1, 1]) {
      const { x, y, z } = BRIDGE_POST, px = s * x;
      rail.push(bare(new CylinderGeometry(0.05, 0.085, y - deck, 12).translate(px, (y + deck) / 2, z)), bare(new CylinderGeometry(0.035, 0.045, 1.7, 8).rotateX(-1.42).translate(px, y + 0.02, z - 0.85)));
      rail.push(bare(new BoxGeometry(0.26, 0.09, 0.72).translate(px, y + 0.06, z - 1.6)));
    }
    this.handrail = this.put(mergeGeometries(rail)!, m.steel);
    this.slice(this.handrail, 3); // one side at a time
  }

  private terrain(m: Materials): void {
    const half = PERIOD / 2;
    for (const s of [-1, 1]) {
      const xs = [0, 0.7, 1.6, 3, 5, 7.5, 10, 13, 16, 19, 22, 26, 30, 34, 38, 42, 50, 54, 58, 60, 74, 86, 90, 115, 140, 180, 220, 290, 360, 480, 600].map((d) => RAIL_X + 0.35 + d);
      const piece = (from: number, to: number) => {
        const zs = [from], pos: number[] = [], idx: number[] = [];
        for (let z = from; z < to;) zs.push(z = Math.min(to, z + (z < -120 || z >= 120 ? 18.75 : z >= -40 && z < 40 ? 1.25 : 5)));
        for (const z of zs) for (const x of xs) pos.push(s * x, x === xs[0] ? -0.02 : terrainHeight(s * x, z), z);
        for (let j = 0; j + 1 < zs.length; j++) for (let i = 0; i + 1 < xs.length; i++) {
          const a = j * xs.length + i, b = a + 1, c = a + xs.length, d = c + 1;
          if (s > 0) idx.push(a, c, b, b, c, d); else idx.push(a, b, c, b, d, c);
        }
        const g = new BufferGeometry();
        g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3)); g.setIndex(idx); g.computeVertexNormals();
        const o = this.put(g, m.turf, false);
        this.slice(o, 60);
        return o;
      };
      this.repeats(piece(-half, half));
      this.ends.push(piece(FAR, -half), piece(half, NEAR));
    }
  }

  /** Twin-arm lamps standing on the median barrier, above anything a car can reach. */
  private lamps(m: Materials): void {
    const parts: BufferGeometry[] = [];
    const from = -1010, to = 420;
    for (let z = from; z < to; z += LAMPS) {
      parts.push(bare(new CylinderGeometry(0.055, 0.1, 10.2, 12).translate(0, 5.95, z)), bare(new BoxGeometry(0.2, 0.025, 0.3).translate(0, 0.96, z)));
      for (const s of [-1, 1]) {
        parts.push(bare(new CylinderGeometry(0.035, 0.05, 2.3, 8).rotateZ(-s * 1.36).translate(s * 1.12, 11.2, z)));
        parts.push(bare(new BoxGeometry(0.72, 0.09, 0.26).rotateZ(s * 0.1).translate(s * 2.5, 11.46, z)));
      }
    }
    const lamps = this.put(mergeGeometries(parts)!, m.steel);
    this.rolls(lamps, LAMPS, from, to); this.slice(lamps, LAMPS);
  }

  private sign(m: Materials): void {
    const z = -95, c = document.createElement('canvas'); c.width = 1024; c.height = 384;
    const g = c.getContext('2d')!;
    g.fillStyle = '#0b5a3a'; g.fillRect(0, 0, 1024, 384);
    g.strokeStyle = '#dfe5df'; g.lineWidth = 9; g.beginPath(); g.roundRect(14, 14, 996, 356, 28); g.stroke();
    g.fillStyle = '#dfe5df'; g.font = '600 104px Arial, sans-serif'; g.fillText('Overpass Rd', 60, 150);
    g.font = '600 84px Arial, sans-serif'; g.fillText('EXIT 27', 60, 300); g.fillText('1/4 MILE', 560, 300);
    // Weather: dirt runs down from the top edge.
    for (let i = 0; i < 90; i++) {
      const x = (i * 379) % 1024, h = 60 + ((i * 97) % 300), k = g.createLinearGradient(0, 0, 0, h);
      k.addColorStop(0, 'rgba(30,28,22,.16)'); k.addColorStop(1, 'rgba(30,28,22,0)'); g.fillStyle = k; g.fillRect(x, 0, 6 + (i % 5) * 7, h);
    }
    const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; t.anisotropy = 16;
    const x0 = INNER_EDGE - 1.4, x1 = RAIL_X + 1.2, parts: BufferGeometry[] = [];
    for (const dz of [-0.5, 0]) {
      for (const y of [6.6, 7.7]) parts.push(new CylinderGeometry(0.06, 0.06, x1, 10).rotateZ(Math.PI / 2).translate(x1 / 2, y, z + dz));
      for (let x = x0, i = 0; x < x1; x += 1.1, i++) parts.push(new CylinderGeometry(0.028, 0.028, 1.55, 6).rotateZ(i % 2 ? 0.78 : -0.78).translate(x + 0.5, 7.15, z + dz));
    }
    parts.push(new CylinderGeometry(0.17, 0.2, 7.9, 20).translate(x1, 3.95, z - 0.25), new BoxGeometry(0.6, 0.03, 0.6).translate(x1, 0.12, z - 0.25));
    for (let y = 6.05; y < 8.3; y += 0.45) parts.push(new BoxGeometry(6.4, 0.07, 0.05).translate(7.4, y, z + 0.13));
    this.put(mergeGeometries(parts.map(bare))!, m.steel);
    // Faces drivers heading toward -z, who see it from the bridge side.
    this.put(new PlaneGeometry(6.4, 2.4), new MeshStandardMaterial({ map: t, roughness: 0.45 })).position.set(7.4, 7.1, z + 0.2);
    this.put(new BoxGeometry(6.4, 2.4, 0.03), new MeshStandardMaterial({ color: 0x8f959a, roughness: 0.5, metalness: 0.7 })).position.set(7.4, 7.1, z + 0.175);
  }

  /** Far wooded hills, mostly haze. */
  private hills(): void {
    const n = 360, pos: number[] = [], h: number[] = [], idx: number[] = [];
    for (let ring = 0; ring < 2; ring++) for (let i = 0; i <= n; i++) {
      const a = (i / n) * Math.PI * 2, R = ring ? 2300 : 1750;
      const y = (ring ? 62 : 26) + (ring ? 34 : 15) * (Math.sin(a * 5 + ring * 2) * 0.6 + Math.sin(a * 11 + ring) * 0.35 + Math.sin(a * 23 + 1) * 0.2) + Math.sin(a * 171) * 1.6 + Math.sin(a * 283 + 2) * 1.2;
      for (const top of [0, 1]) { pos.push(Math.sin(a) * R, top ? y : -30, Math.cos(a) * R); h.push(ring); }
      if (i < n) { const b = (ring * (n + 1) + i) * 2; idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); }
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3)); g.setAttribute('aRing', new BufferAttribute(new Float32Array(h), 1)); g.setIndex(idx);
    const m = new Mesh(g, new ShaderMaterial({
      side: BackSide, toneMapped: false, uniforms: { hhAir: AIR_UNIFORM },
      vertexShader: 'attribute float aRing; varying float vR; varying vec3 vD; void main() { vR = aRing; vec4 w = modelMatrix * vec4(position, 1.); vD = w.xyz - cameraPosition; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: `varying float vR; varying vec3 vD; ${HAZE} void main() { vec3 d = normalize(vD); gl_FragColor = vec4(mix(vec3(.05, .075, .05) * ${inAir('day')}, hhHaze(normalize(vec3(d.x, 0., d.z))), max(vR > .5 ? .90 : .80, 1. - ${inAir('day')})), 1.); }`,
    }));
    m.frustumCulled = false; m.renderOrder = 9; this.group.add(m); this.far = m;
  }
}
