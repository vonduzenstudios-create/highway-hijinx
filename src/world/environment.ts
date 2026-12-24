import {
  BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, CylinderGeometry, Group, IcosahedronGeometry, InstancedMesh, Matrix4, Mesh,
  MeshStandardMaterial, PlaneGeometry, Quaternion, Shape, ExtrudeGeometry, SRGBColorSpace, Vector2, Vector3, Color, type Material,
} from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import type { GameContext, System } from '../core/context';
import { asphalt, concrete, grass, type SurfaceMaps } from '../graphics/textures';
import { addStatics, BRIDGE, groundHeight, INNER_EDGE, LANE_WIDTH, LANES, OUTER_EDGE, RAIL_X } from './road';

const FAR = -1500, NEAR = 1000;

/** Texture coordinates from world position, so every surface has the same grain size. */
function worldUV(g: BufferGeometry, metres: number): BufferGeometry {
  g.computeVertexNormals();
  const p = g.attributes.position, n = g.attributes.normal, uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    const [a, b] = ay >= ax && ay >= az ? [p.getX(i), p.getZ(i)] : ax > az ? [p.getZ(i), p.getY(i)] : [p.getX(i), p.getY(i)];
    uv[i * 2] = a / metres; uv[i * 2 + 1] = b / metres;
  }
  g.setAttribute('uv', new BufferAttribute(uv, 2));
  return g;
}

const mat = (m: SurfaceMaps, normal: number, extra = {}) => new MeshStandardMaterial({ ...m, normalScale: new Vector2(normal, normal), ...extra });

/** Everything that stands still: road, bridge, verge, trees, signs. */
export class Environment implements System {
  readonly group = new Group();

  init(ctx: GameContext): void {
    addStatics(ctx.physics);
    ctx.scene.add(this.group);
    const road = mat(asphalt(), 0.7), conc = mat(concrete(), 0.6), turf = mat(grass(), 1);
    const steel = new MeshStandardMaterial({ color: 0x9da3a8, roughness: 0.42, metalness: 0.85 });
    this.road(road);
    this.markings();
    this.barriers(conc, steel);
    this.bridge(conc, road, steel);
    this.terrain(turf);
    this.trees(ctx);
    this.sign(steel);
  }

  private put(g: BufferGeometry, m: Material, cast = true): Mesh {
    const o = new Mesh(g, m); o.castShadow = cast; o.receiveShadow = true; this.group.add(o); return o;
  }

  private road(m: Material): void {
    const g = new PlaneGeometry(RAIL_X * 2 + 1.6, NEAR - FAR, 1, 40).rotateX(-Math.PI / 2).translate(0, 0, (NEAR + FAR) / 2);
    this.put(worldUV(g, 7), m, false);
  }

  private markings(): void {
    const quads: BufferGeometry[] = [];
    const line = (x: number, w: number, z0: number, z1: number) => quads.push(new PlaneGeometry(w, z1 - z0).rotateX(-Math.PI / 2).translate(x, 0.006, (z0 + z1) / 2));
    const yellow: BufferGeometry[] = [];
    for (const s of [-1, 1]) {
      line(s * OUTER_EDGE, 0.14, FAR, NEAR);
      yellow.push(new PlaneGeometry(0.14, NEAR - FAR).rotateX(-Math.PI / 2).translate(s * (INNER_EDGE - 0.02), 0.006, (NEAR + FAR) / 2));
      for (let l = 1; l < LANES; l++) for (let z = -700; z < 500; z += 12) line(s * (INNER_EDGE + l * LANE_WIDTH), 0.13, z, z + 3.6);
    }
    const o = { roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 };
    this.put(mergeGeometries(quads)!, new MeshStandardMaterial({ color: 0xd4d3cc, ...o }), false);
    this.put(mergeGeometries(yellow)!, new MeshStandardMaterial({ color: 0xc99a2a, ...o }), false);
    // Darker, polished wheel tracks and oil down the middle of each lane.
    const c = document.createElement('canvas'); c.width = 256; c.height = 4;
    const g = c.getContext('2d')!, img = g.createImageData(256, 4);
    for (let i = 0; i < 1024; i++) {
      const u = (i % 256) / 255 - 0.5, a = 0.42 * Math.exp(-(((Math.abs(u) - 0.21) / 0.07) ** 2)) + 0.3 * Math.exp(-((u / 0.05) ** 2));
      img.data.set([14, 13, 12, a * 255], i * 4);
    }
    g.putImageData(img, 0, 0);
    const wear: BufferGeometry[] = [];
    for (const s of [-1, 1]) for (let l = 0; l < LANES; l++)
      wear.push(new PlaneGeometry(LANE_WIDTH, NEAR - FAR).rotateX(-Math.PI / 2).translate(s * (INNER_EDGE + (l + 0.5) * LANE_WIDTH), 0.004, (NEAR + FAR) / 2));
    this.put(mergeGeometries(wear)!, new MeshStandardMaterial({
      map: new CanvasTexture(c), transparent: true, opacity: 0.6, roughness: 0.6, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
    }), false);
  }

  private barriers(conc: Material, steel: Material): void {
    const s = new Shape([[-0.3, 0], [0.3, 0], [0.3, 0.08], [0.14, 0.33], [0.085, 0.95], [-0.085, 0.95], [-0.14, 0.33], [-0.3, 0.08]].map(([x, y]) => new Vector2(x, y)));
    this.put(worldUV(new ExtrudeGeometry(s, { depth: NEAR - FAR, bevelEnabled: false, steps: 60 }).translate(0, 0, FAR), 3), conc);
    const rail: BufferGeometry[] = [], z0 = -800, z1 = 500;
    for (const side of [-1, 1]) {
      for (const [y, h] of [[0.68, 0.09], [0.5, 0.09]]) rail.push(new CylinderGeometry(h, h, z1 - z0, 8, 1).scale(0.45, 1, 1).rotateX(Math.PI / 2).translate(side * RAIL_X, y, (z0 + z1) / 2));
      rail.push(new BoxGeometry(0.02, 0.2, z1 - z0).translate(side * (RAIL_X + 0.03), 0.59, (z0 + z1) / 2));
      for (let z = z0; z < z1; z += 3.8) rail.push(new BoxGeometry(0.09, 0.85, 0.13).translate(side * (RAIL_X + 0.1), 0.4, z));
    }
    this.put(mergeGeometries(rail.map((g) => g.toNonIndexed()))!, steel);
  }

  private bridge(conc: Material, road: Material, steel: Material): void {
    const { under, deck, halfWidth: w, parapet, reach } = BRIDGE, parts: BufferGeometry[] = [];
    const box = (x: number, y: number, z: number, a: number, b: number, c: number) => parts.push(new BoxGeometry(a, b, c, Math.ceil(a / 4), 1, 1).translate(x, y, z).toNonIndexed());
    box(0, deck - 0.17, 0, reach * 2, 0.34, w * 2 + 0.3);
    for (const z of [-4.2, -2.1, 0, 2.1, 4.2]) box(0, (under + deck - 0.34) / 2, z, reach * 2, deck - 0.34 - under, 0.6);
    for (const z of [-1, 1]) {
      box(0, deck + parapet * 0.36, z * w, reach * 2, parapet * 0.72, 0.22);
      box(0, deck + 0.08, z * (w - 1), reach * 2, 0.16, 2);
    }
    for (const x of [0, -1, 1]) {
      const px = x * (RAIL_X + 2.6);
      box(px, under - 0.45, 0, 1.3, 0.9, w * 2 - 0.6);
      const rad = x ? 0.42 : 0.36;
      for (const z of [-3, 0, 3]) parts.push(new CylinderGeometry(rad, rad, under - 0.9, 24).translate(px, (under - 0.9) / 2, z).toNonIndexed());
    }
    this.put(worldUV(mergeGeometries(parts)!, 3), conc);
    this.put(worldUV(new PlaneGeometry(400, (w - 2) * 2).rotateX(-Math.PI / 2).translate(0, deck + 0.012, 0), 7), road, false);
    const rail: BufferGeometry[] = [];
    for (const z of [-1, 1]) {
      rail.push(new CylinderGeometry(0.035, 0.035, reach * 2, 12).rotateZ(Math.PI / 2).translate(0, deck + parapet, z * w));
      for (let x = -reach; x <= reach; x += 2) rail.push(new CylinderGeometry(0.022, 0.022, parapet * 0.3, 8).translate(x, deck + parapet * 0.86, z * w));
    }
    this.put(mergeGeometries(rail)!, steel);
  }

  private terrain(m: Material): void {
    for (const s of [-1, 1]) {
      const xs = [0, 0.7, 1.6, 3, 5, 7.5, 10, 13, 17, 22, 30, 42, 60, 90, 140, 220, 360, 600].map((d) => RAIL_X + 0.35 + d);
      const zs: number[] = [];
      for (let z = FAR; z < -40; z += 30) zs.push(z);
      for (let z = -40; z <= 40; z += 2) zs.push(z);
      for (let z = 60; z <= NEAR; z += 30) zs.push(z);
      const pos: number[] = [], idx: number[] = [];
      for (const z of zs) for (const x of xs) {
        const far = Math.max(0, x - 110);
        pos.push(s * x, x === xs[0] ? -0.02 : groundHeight(s * x, z) + far * 0.1 * (1 + 0.5 * Math.sin(z * 0.006 + s)), z);
      }
      for (let j = 0; j + 1 < zs.length; j++) for (let i = 0; i + 1 < xs.length; i++) {
        const a = j * xs.length + i, b = a + 1, c = a + xs.length, d = c + 1;
        if (s > 0) idx.push(a, c, b, b, c, d); else idx.push(a, b, c, b, d, c);
      }
      const g = new BufferGeometry();
      g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3)); g.setIndex(idx);
      this.put(worldUV(g, 9), m, false);
    }
  }

  private trees(ctx: GameContext): void {
    const r = ctx.random, bark = new MeshStandardMaterial({ color: 0x4a3b2c, roughness: 1 });
    const leaf = new MeshStandardMaterial({ roughness: 0.9, vertexColors: true });
    for (let kind = 0; kind < 3; kind++) {
      const blobs: BufferGeometry[] = [];
      for (let i = 0; i < 13; i++) {
        const rad = 0.7 + r() * 0.95, a = r() * 6.28, d = r() * 1.7, y = 3 + r() * 3.6;
        const ico = new IcosahedronGeometry(rad, 2); ico.deleteAttribute('normal'); ico.deleteAttribute('uv');
        const g = mergeVertices(ico), p = g.attributes.position, c = new Float32Array(p.count * 3);
        for (let k = 0; k < p.count; k++) {
          const x = p.getX(k), q = p.getY(k), z = p.getZ(k);
          const n = Math.sin(x * 9 + i) * Math.sin(q * 11 + kind) * Math.sin(z * 10), j = 1 + 0.17 * n + 0.1 * Math.sin(x * 31 + q * 27) * Math.sin(z * 29 + q * 5);
          p.setXYZ(k, x * j, q * j * 0.82, z * j);
          const l = 0.35 + 0.65 * Math.max(0, Math.min(1, (q / rad + 1) / 2 + (y - 4.5) * 0.09)) + n * 0.2;
          c.set([0.075 * l, 0.125 * l, 0.035 * l], k * 3);
        }
        g.setAttribute('color', new BufferAttribute(c, 3));
        blobs.push(g.translate(Math.cos(a) * d, y, Math.sin(a) * d));
      }
      const crown = mergeGeometries(blobs)!; crown.computeVertexNormals();
      const trunk = new CylinderGeometry(0.12, 0.24, 4.4, 9).translate(0, 2.1, 0);
      const count = 85, a = new InstancedMesh(crown, leaf, count), b = new InstancedMesh(trunk, bark, count);
      const M = new Matrix4(), q = new Quaternion(), tint = new Color();
      for (let i = 0; i < count; i++) {
        let x = 0, z = 0;
        do { x = (r() < 0.5 ? -1 : 1) * (RAIL_X + 9 + Math.pow(r(), 1.6) * 75); z = -470 + r() * 700; } while (Math.abs(z) < 20 && Math.abs(x) < 70);
        const s = 0.8 + r() * 0.95;
        M.compose(new Vector3(x, groundHeight(x, z) - 0.2, z), q.setFromAxisAngle(new Vector3(0, 1, 0), r() * 6.28), new Vector3(s, s * (0.85 + r() * 0.4), s));
        a.setMatrixAt(i, M); b.setMatrixAt(i, M); a.setColorAt(i, tint.setRGB(0.8 + r() * 0.6, 0.85 + r() * 0.35, 0.7 + r() * 0.5));
      }
      a.castShadow = b.castShadow = a.receiveShadow = true; a.frustumCulled = b.frustumCulled = false;
      this.group.add(a, b);
    }
  }

  private sign(steel: Material): void {
    const z = -95, c = document.createElement('canvas'); c.width = 1024; c.height = 384;
    const g = c.getContext('2d')!;
    g.fillStyle = '#0b5a3a'; g.fillRect(0, 0, 1024, 384);
    g.strokeStyle = '#eef3ee'; g.lineWidth = 9; g.strokeRect(14, 14, 996, 356);
    g.fillStyle = '#eef3ee'; g.font = '600 104px Arial, sans-serif'; g.fillText('Overpass Rd', 60, 150);
    g.font = '600 84px Arial, sans-serif'; g.fillText('EXIT 27', 60, 300); g.fillText('1/4 MILE', 560, 300);
    const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; t.anisotropy = 16;
    const x0 = INNER_EDGE - 1.4, x1 = RAIL_X + 1.2, parts: BufferGeometry[] = [];
    for (const y of [6.6, 7.7]) parts.push(new CylinderGeometry(0.07, 0.07, x1, 10).rotateZ(Math.PI / 2).translate(x1 / 2, y, z));
    for (let x = x0; x < x1; x += 1.1) parts.push(new CylinderGeometry(0.03, 0.03, 1.55, 6).rotateZ(0.78).translate(x + 0.5, 7.15, z));
    parts.push(new CylinderGeometry(0.17, 0.2, 7.9, 16).translate(x1, 3.95, z));
    this.put(mergeGeometries(parts)!, steel);
    // Faces drivers heading toward -z, who see it from the bridge side.
    const face = this.put(new PlaneGeometry(6.4, 2.4), new MeshStandardMaterial({ map: t, roughness: 0.4 }));
    face.position.set(7.4, 7.1, z + 0.2);
    this.put(new BoxGeometry(6.4, 2.4, 0.05), steel).position.set(7.4, 7.1, z + 0.16);
  }
}
