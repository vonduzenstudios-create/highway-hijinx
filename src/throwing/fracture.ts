import { BufferAttribute, BufferGeometry, Group, Mesh, Vector3, type Material, type Object3D } from 'three';

/**
 * Breaks a model into closed pieces with real cut faces. Space is split between random points, and
 * every triangle is cut along the borders. Solid parts get flat cut faces; shells (mark a mesh with
 * `userData.shell = thickness`) get an edge and an inside, like broken china.
 */

/** x y z, normal, uv */
type V = [number, number, number, number, number, number, number, number];
interface Poly { v: V[]; cut: boolean }

export interface Piece {
  object: Object3D;
  /** Where the piece's middle sits in the whole object. */
  centre: Vector3;
  half: Vector3;
  /** Share of the whole object's material, 0..1. */
  share: number;
  /** Name of the part it was, if it had one. */
  name?: string;
}

const lerpV = (a: V, b: V, t: number) => a.map((x, i) => x + (b[i] - x) * t) as V;

/** Keeps the side where n·p < d. Returns the points where the border crosses. */
function clip(p: V[], nx: number, ny: number, nz: number, d: number, edge: V[]): V[] {
  const s = p.map((v) => v[0] * nx + v[1] * ny + v[2] * nz - d);
  if (s.every((x) => x <= 0)) return p;
  if (s.every((x) => x > 0)) return [];
  const out: V[] = [];
  for (let i = 0; i < p.length; i++) {
    const j = (i + 1) % p.length;
    if (s[i] <= 0) out.push(p[i]);
    if (s[i] <= 0 !== s[j] <= 0) { const q = lerpV(p[i], p[j], s[i] / (s[i] - s[j])); out.push(q); edge.push(q); }
  }
  return out;
}

function trianglesOf(m: Mesh, root: Object3D): Poly[] {
  const g = m.geometry, p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv, ix = g.index, out: Poly[] = [];
  const M = m.matrixWorld.clone().premultiply(root.matrixWorld.clone().invert()), a = new Vector3(), b = new Vector3();
  const vert = (k: number): V => {
    const i = ix ? ix.getX(k) : k;
    a.fromBufferAttribute(p, i).applyMatrix4(M); b.fromBufferAttribute(n, i).transformDirection(M);
    return [a.x, a.y, a.z, b.x, b.y, b.z, uv ? uv.getX(i) : 0, uv ? uv.getY(i) : 0];
  };
  for (let k = 0; k < (ix ? ix.count : p.count); k += 3) out.push({ v: [vert(k), vert(k + 1), vert(k + 2)], cut: false });
  return out;
}

/** Volume under a set of triangles, for closed shapes; area for shells. */
function measure(polys: Poly[], shell: number): number {
  let vol = 0, area = 0;
  for (const { v, cut } of polys) for (let i = 1; i + 1 < v.length; i++) {
    const [a, b, c] = [v[0], v[i], v[i + 1]];
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], wx = c[0] - a[0], wy = c[1] - a[1], wz = c[2] - a[2];
    const x = uy * wz - uz * wy, y = uz * wx - ux * wz, z = ux * wy - uy * wx;
    vol += (a[0] * x + a[1] * y + a[2] * z) / 6;
    if (!cut) area += Math.hypot(x, y, z) / 2;
  }
  return shell ? area * shell : Math.abs(vol);
}

function geometry(polys: V[][], c: Vector3): BufferGeometry {
  const pos: number[] = [], nor: number[] = [], uv: number[] = [];
  for (const v of polys) for (let i = 1; i + 1 < v.length; i++) for (const q of [v[0], v[i], v[i + 1]]) {
    pos.push(q[0] - c.x, q[1] - c.y, q[2] - c.z); nor.push(q[3], q[4], q[5]); uv.push(q[6], q[7]);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  return g;
}

function pieceFrom(parts: { polys: V[][]; mat: Material }[], volume: number): Piece | null {
  const lo = new Vector3(Infinity, Infinity, Infinity), hi = lo.clone().negate();
  for (const p of parts) for (const v of p.polys) for (const q of v) { lo.min(hiTmp.set(q[0], q[1], q[2])); hi.max(hiTmp); }
  if (!(hi.x > lo.x)) return null;
  const centre = lo.clone().add(hi).multiplyScalar(0.5), object = new Group();
  for (const p of parts) {
    const m = new Mesh(geometry(p.polys, centre), p.mat);
    m.castShadow = m.receiveShadow = true; object.add(m);
  }
  return { object, centre, half: hi.sub(lo).multiplyScalar(0.5), share: volume };
}
const hiTmp = new Vector3();

/** All there is to cut. A flame (`userData.flame`) is nothing solid. */
function meshes(root: Object3D): Mesh[] {
  root.updateMatrixWorld(true);
  const out: Mesh[] = [];
  root.traverse((o) => { if ((o as Mesh).isMesh && !o.userData.flame) out.push(o as Mesh); });
  return out;
}

const shared = (list: Piece[]) => {
  const sum = list.reduce((s, p) => s + p.share, 0) || 1;
  for (const p of list) p.share /= sum;
  return list.sort((a, b) => b.share - a.share);
};

/**
 * Every mesh becomes a piece: planks of a pallet, legs of a chair. A group with `userData.whole` stays
 * in one piece. `userData.kg` says what a part weighs, where its size would mislead; the rest then weigh next to nothing.
 */
export function splitParts(root: Object3D): Piece[] {
  root.updateMatrixWorld(true);
  const parts: Object3D[] = [];
  const visit = (o: Object3D) => { if (o.userData.whole || (o as Mesh).isMesh) parts.push(o); else o.children.forEach(visit); };
  visit(root);
  const weighed = parts.some((o) => o.userData.kg);
  return shared(parts.map((o) => {
    const cut = meshes(o).map((m) => ({ mesh: m, polys: trianglesOf(m, root) }));
    const share = weighed ? (o.userData.kg as number | undefined) ?? 0.03 : cut.reduce((s, c) => s + measure(c.polys, 0), 0);
    return { ...pieceFrom(cut.map((c) => ({ polys: c.polys.map((p) => p.v), mat: c.mesh.material as Material })), share)!, name: o.name };
  }));
}

export function fracture(root: Object3D, count: number, inside: Material, random: () => number): Piece[] {
  const parts = meshes(root), lo = new Vector3(Infinity, Infinity, Infinity), hi = lo.clone().negate();
  const tris = parts.map((m) => trianglesOf(m, root));
  for (const t of tris) for (const p of t) for (const q of p.v) { lo.min(hiTmp.set(q[0], q[1], q[2])); hi.max(hiTmp); }
  // Real breaks leave a few big lumps and many small ones, so crowd half the points together.
  const spot = new Vector3(random(), random(), random()), seeds = Array.from({ length: count }, (_, i) => {
    const s = new Vector3(random(), random(), random());
    if (i % 2) s.lerp(spot, 0.6);
    return s.multiply(hi.clone().sub(lo)).add(lo);
  });
  const out: Piece[] = [];
  seeds.forEach((s, i) => {
    const made: { polys: V[][]; mat: Material }[] = [];
    let volume = 0;
    parts.forEach((m, k) => {
      const shell = (m.userData.shell as number | undefined) ?? 0;
      let polys = tris[k];
      for (let j = 0; j < seeds.length && polys.length; j++) {
        if (j === i) continue;
        const o = seeds[j], n = o.clone().sub(s), l = n.length(); n.divideScalar(l);
        const d = (n.dot(s) + n.dot(o)) / 2, next: Poly[] = [], ring: V[] = [], rims: Poly[] = [];
        for (const p of polys) {
          const edge: V[] = [], v = clip(p.v, n.x, n.y, n.z, d, edge);
          if (v.length > 2) next.push({ v, cut: p.cut });
          if (edge.length !== 2) continue;
          if (!shell) ring.push(edge[0], edge[1]);
          else if (!p.cut) {
            // Broken edge from the outside to the inside of the shell. The clip runs outside-left.
            const [a, b] = edge, q = (e: V, t: number): V => [e[0] - e[3] * t, e[1] - e[4] * t, e[2] - e[5] * t, n.x, n.y, n.z, e[6], e[7]];
            rims.push({ v: [q(a, 0), q(b, 0), q(b, shell), q(a, shell)], cut: true });
          }
        }
        if (ring.length > 2) {
          // Parts are convex, so walking round the middle by angle gives the cut face.
          const c = new Vector3(); for (const q of ring) c.add(hiTmp.set(q[0], q[1], q[2])); c.divideScalar(ring.length);
          const u = new Vector3(n.y, n.z, n.x).cross(n).normalize(), w = new Vector3().crossVectors(n, u);
          const face = ring.map((q) => { const e = new Vector3(q[0], q[1], q[2]).sub(c); return { q, a: Math.atan2(e.dot(w), e.dot(u)), x: e.dot(u), y: e.dot(w) }; }).sort((a, b) => a.a - b.a);
          next.push({ v: face.map((f) => [f.q[0], f.q[1], f.q[2], n.x, n.y, n.z, f.x * 4, f.y * 4] as V), cut: true });
        }
        polys = next.concat(rims);
      }
      if (!polys.length) return;
      volume += measure(polys, shell);
      const outer = polys.filter((p) => !p.cut).map((p) => p.v), inner = polys.filter((p) => p.cut).map((p) => p.v);
      if (shell) for (const v of [...outer]) inner.push(v.map((e) => [e[0] - e[3] * shell, e[1] - e[4] * shell, e[2] - e[5] * shell, -e[3], -e[4], -e[5], e[6], e[7]] as V).reverse());
      if (outer.length) made.push({ polys: outer, mat: m.material as Material });
      if (inner.length) made.push({ polys: inner, mat: (m.userData.inside as Material | undefined) ?? inside });
    });
    const p = made.length ? pieceFrom(made, volume) : null;
    if (p) out.push(p);
  });
  return shared(out);
}
