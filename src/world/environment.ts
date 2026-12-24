import {
  BackSide, BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, CylinderGeometry, ExtrudeGeometry, Group, Mesh, MeshStandardMaterial,
  PlaneGeometry, ShaderMaterial, Shape, SRGBColorSpace, Vector2, type Material, type Object3D,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { GameContext, System } from '../core/context';
import { HAZE } from '../graphics/sky';
import { loadMaterials, type Materials } from './materials';
import { addStatics, BRIDGE, INNER_EDGE, RAIL_X } from './road';
import { terrainHeight, Woods } from './woods';

const FAR = -1500, NEAR = 1000;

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
    addStatics(ctx.physics);
    this.group.userData.scenery = true; // appears in car reflections
    ctx.scene.add(this.group);
    const [m] = await Promise.all([loadMaterials(), this.woods.init(ctx)]);
    this.group.add(this.woods.group);
    this.put(new PlaneGeometry(RAIL_X * 2 + 1.6, NEAR - FAR, 1, 50).rotateX(-Math.PI / 2).translate(0, 0, (NEAR + FAR) / 2), m.road, false);
    this.barriers(m);
    this.bridge(m);
    this.terrain(m);
    this.lamps(m);
    this.sign(m);
    this.hills();
  }

  /** Named pieces, for `?measure`. */
  get parts(): Record<string, Object3D[]> {
    return { 'road, ground, bridge': this.group.children.filter((o) => o !== this.woods.group), ...this.woods.parts };
  }

  render(ctx: GameContext): void { this.woods.update(ctx.camera.position, ctx.time); }

  private put(g: BufferGeometry, m: Material, cast = true): Mesh {
    const o = new Mesh(g, m); o.castShadow = cast; o.receiveShadow = true;
    o.renderOrder = 1; // after the cars, so what they cover is never shaded
    this.group.add(o); return o;
  }

  private barriers(m: Materials): void {
    const right = [[0.3, 0], [0.3, 0.075], [0.175, 0.255], [0.105, 0.82], [0.085, 0.93], [0.06, 0.95]];
    this.put(along([...right, ...right.map(([x, y]) => [-x, y]).reverse()], FAR, NEAR, 70), m.barrier);
    // Rolled steel rail: two ridges facing the road, on posts with spacer blocks.
    const z0 = -800, z1 = 500, parts: BufferGeometry[] = [];
    const wave = [[0, 0.44], [0.012, 0.455], [0.075, 0.49], [0.082, 0.53], [0.02, 0.57], [0.004, 0.6], [0.02, 0.63], [0.082, 0.67], [0.075, 0.71], [0.012, 0.745], [0, 0.76]];
    for (const s of [-1, 1]) {
      const face = wave.map(([d, y]) => [s * (RAIL_X + 0.02 - d), y]), back = wave.map(([d, y]) => [s * (RAIL_X + 0.028 - d), y]).reverse();
      parts.push(along(s > 0 ? [...back, ...face] : [...face, ...back], z0, z1, 60));
      for (let z = z0; z < z1; z += 3.81) {
        parts.push(bare(new BoxGeometry(0.16, 0.34, 0.12).translate(s * (RAIL_X + 0.115), 0.6, z)));
        // I-section post
        parts.push(bare(new BoxGeometry(0.012, 0.9, 0.1).translate(s * (RAIL_X + 0.2), 0.38, z)), bare(new BoxGeometry(0.012, 0.9, 0.1).translate(s * (RAIL_X + 0.35), 0.38, z)), bare(new BoxGeometry(0.15, 0.9, 0.01).translate(s * (RAIL_X + 0.275), 0.38, z)));
        if (z > -160 && z < 120) for (const y of [0.55, 0.65]) parts.push(bare(new CylinderGeometry(0.016, 0.016, 0.02, 6).rotateZ(Math.PI / 2).translate(s * (RAIL_X + 0.008), y, z)));
      }
    }
    this.put(mergeGeometries(parts)!, m.steel);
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
    this.put(mergeGeometries(rail)!, m.steel);
  }

  private terrain(m: Materials): void {
    for (const s of [-1, 1]) {
      const xs = [0, 0.7, 1.6, 3, 5, 7.5, 10, 13, 16, 19, 22, 26, 30, 34, 38, 42, 50, 60, 74, 90, 115, 140, 180, 220, 290, 360, 480, 600].map((d) => RAIL_X + 0.35 + d);
      const zs: number[] = [];
      for (let z = FAR; z < -120; z += 20) zs.push(z);
      for (let z = -120; z < 120; z += z > -40 && z < 40 ? 1.5 : 5) zs.push(z);
      for (let z = 120; z <= NEAR; z += 20) zs.push(z);
      const pos: number[] = [], idx: number[] = [];
      for (const z of zs) for (const x of xs) pos.push(s * x, x === xs[0] ? -0.02 : terrainHeight(s * x, z), z);
      for (let j = 0; j + 1 < zs.length; j++) for (let i = 0; i + 1 < xs.length; i++) {
        const a = j * xs.length + i, b = a + 1, c = a + xs.length, d = c + 1;
        if (s > 0) idx.push(a, c, b, b, c, d); else idx.push(a, b, c, b, d, c);
      }
      const g = new BufferGeometry();
      g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3)); g.setIndex(idx); g.computeVertexNormals();
      this.put(g, m.turf, false);
    }
  }

  /** Twin-arm lamps standing on the median barrier, above anything a car can reach. */
  private lamps(m: Materials): void {
    const parts: BufferGeometry[] = [];
    for (let z = -1010; z < 420; z += 58) {
      if (Math.abs(z) < 12) continue;
      parts.push(bare(new CylinderGeometry(0.055, 0.1, 10.2, 12).translate(0, 5.95, z)), bare(new BoxGeometry(0.2, 0.025, 0.3).translate(0, 0.96, z)));
      for (const s of [-1, 1]) {
        parts.push(bare(new CylinderGeometry(0.035, 0.05, 2.3, 8).rotateZ(-s * 1.36).translate(s * 1.12, 11.2, z)));
        parts.push(bare(new BoxGeometry(0.72, 0.09, 0.26).rotateZ(s * 0.1).translate(s * 2.5, 11.46, z)));
      }
    }
    this.put(mergeGeometries(parts)!, m.steel);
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
      side: BackSide, toneMapped: false,
      vertexShader: 'attribute float aRing; varying float vR; varying vec3 vD; void main() { vR = aRing; vec4 w = modelMatrix * vec4(position, 1.); vD = w.xyz - cameraPosition; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: `varying float vR; varying vec3 vD; ${HAZE} void main() { vec3 d = normalize(vD); gl_FragColor = vec4(mix(vec3(.05, .075, .05), hhHaze(normalize(vec3(d.x, 0., d.z))), vR > .5 ? .90 : .80), 1.); }`,
    }));
    m.frustumCulled = false; m.renderOrder = 9; this.group.add(m);
  }
}
