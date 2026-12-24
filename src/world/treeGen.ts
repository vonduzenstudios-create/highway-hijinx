import { BufferAttribute, BufferGeometry, Euler, Quaternion, Vector3 } from 'three';
import { mulberry } from '../core/context';

/**
 * Grows trees: a trunk that splits into branches, with photographed twigs on the last ones.
 * The method and the starting numbers come from EZ-Tree by Daniel Greenheck (MIT, see CREDITS.md).
 */
export interface TreeKind {
  leaf: 'oak' | 'ash' | 'pine';
  seed: number;
  /** World metres per unit below. */
  scale: number;
  evergreen?: boolean;
  /** Per level: trunk first. */
  length: number[]; radius: number[]; sections: number[]; segments: number[]; children: number[];
  angle: number[]; start: number[]; taper: number[]; gnarl: number[]; twist: number[];
  /** Pull toward the light, negative droops. */
  lift: number;
  twigs: { count: number; size: number; vary: number; angle: number; start: number };
}

const oak: TreeKind = {
  leaf: 'oak', seed: 35729, scale: 0.235, length: [30, 13, 11, 6.4], radius: [1.5, 0.75, 0.69, 1], sections: [7, 5, 3, 1], segments: [9, 5, 3, 3], children: [8, 4, 3],
  angle: [0, 56, 52, 36], start: [0, 0.46, 0.12, 0.1], taper: [0.73, 0.42, 0.69, 0.75], gnarl: [0.02, 0.12, 0.15, 0.09], twist: [-0.23, 0.42, 0, 0], lift: -0.01,
  twigs: { count: 5, size: 5.4, vary: 0.45, angle: 45, start: 0.1 },
};
export const KINDS: TreeKind[] = [
  oak,
  { ...oak, seed: 811, scale: 0.215, length: [26, 16, 11, 6.4], children: [9, 4, 3], angle: [0, 64, 48, 36] },
  {
    leaf: 'ash', seed: 36330, scale: 0.2, length: [40, 17, 9.5, 5], radius: [1.5, 0.6, 0.76, 0.7], sections: [9, 5, 3, 1], segments: [9, 5, 3, 3], children: [10, 4, 3],
    angle: [0, 50, 62, 55], start: [0, 0.4, 0.3, 0], taper: [0.7, 0.7, 0.7, 0.7], gnarl: [0.03, 0.16, 0.18, 0.09], twist: [0.09, -0.07, 0, 0], lift: 0.004,
    twigs: { count: 5, size: 5.6, vary: 0.45, angle: 50, start: 0 },
  },
  {
    leaf: 'pine', seed: 13977, scale: 0.25, evergreen: true, length: [56, 20], radius: [1.1, 0.34], sections: [10, 4], segments: [8, 4], children: [84],
    angle: [0, 104], start: [0, 0.2], taper: [0.7, 0.7], gnarl: [0.03, 0.08], twist: [0, 0], lift: -0.003,
    twigs: { count: 11, size: 4.3, vary: 0.25, angle: 42, start: 0.1 },
  },
];

interface Section { p: Vector3; q: Quaternion; r: number }
interface Branch { p: Vector3; q: Quaternion; length: number; r: number; level: number; sections: number; segments: number }

const UP = new Vector3(0, 1, 0), RIGHT = new Vector3(1, 0, 0), RAD = Math.PI / 180;

class Buffers {
  pos: number[] = []; nor: number[] = []; uv: number[] = []; col: number[] = []; idx: number[] = [];
  vertex(p: Vector3, n: Vector3, u: number, v: number): void { this.pos.push(p.x, p.y, p.z); this.nor.push(n.x, n.y, n.z); this.uv.push(u, v); this.col.push(1); }
  build(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(this.nor), 3));
    g.setAttribute('uv', new BufferAttribute(new Float32Array(this.uv), 2));
    g.setAttribute('aShade', new BufferAttribute(new Float32Array(this.col), 1));
    g.setIndex(this.idx);
    return g;
  }
}

/** `aShade` is how open to the sky a point is, 0 deep in the crown to 1 at its edge. */
export interface TreeModel { wood: BufferGeometry; leaves: BufferGeometry; height: number; radius: number; trunk: number }

export function growTree(k: TreeKind): TreeModel {
  const rnd = mulberry(k.seed), between = (a: number, b: number) => a + (b - a) * rnd();
  const wood = new Buffers(), leaves = new Buffers(), last = k.length.length - 1;
  const queue: Branch[] = [{ p: new Vector3(), q: new Quaternion(), length: k.length[0], r: k.radius[0], level: 0, sections: k.sections[0], segments: k.segments[0] }];

  const twig = (p: Vector3, q: Quaternion) => {
    if (p.y * k.scale < 3.4) return; // people walk under these
    const s = k.twigs.size * (1 + between(-k.twigs.vary, k.twigs.vary));
    for (const turn of [0, Math.PI / 2]) {
      const qq = q.clone().multiply(new Quaternion().setFromAxisAngle(UP, turn)), n = new Vector3(0, 0, 1).applyQuaternion(qq), i = leaves.pos.length / 3;
      for (const [x, y] of [[-0.5, 1], [-0.5, 0], [0.5, 0], [0.5, 1]]) leaves.vertex(new Vector3(x * s, y * s, 0).applyQuaternion(qq).add(p), n, x + 0.5, y);
      leaves.idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
    }
  };
  /** A point part of the way along a branch, and a direction that leaves it sideways. */
  const along = (s: Section[], t: number, angle: number, around: number): Section => {
    const f = Math.min(t, 0.9999) * (s.length - 1), i = Math.floor(f), a = s[i], b = s[i + 1], m = f - i;
    const q = a.q.clone().slerp(b.q, m).multiply(new Quaternion().setFromAxisAngle(UP, around)).multiply(new Quaternion().setFromAxisAngle(RIGHT, angle * RAD));
    return { p: a.p.clone().lerp(b.p, m), q, r: a.r + (b.r - a.r) * m };
  };

  while (queue.length) {
    const b = queue.shift()!, base = wood.pos.length / 3, sec: Section[] = [], p = b.p.clone(), q = b.q.clone(), step = b.length / b.sections;
    let v = 0;
    for (let i = 0; i <= b.sections; i++) {
      const t = i / b.sections, flare = b.level === 0 && i === 0 ? 1.45 : 1;
      const r = i === b.sections && b.level === last ? 0.02 : b.r * (k.evergreen ? 1 - t * 0.97 : 1 - k.taper[b.level] * t);
      for (let j = 0; j <= b.segments; j++) {
        const a = (j / b.segments) * Math.PI * 2, n = new Vector3(Math.cos(a), 0, Math.sin(a)).applyQuaternion(q);
        wood.vertex(n.clone().multiplyScalar(r * flare).add(p), n, (j / b.segments) * Math.max(1, Math.round(b.r * 1.6)), v);
      }
      sec.push({ p: p.clone(), q: q.clone(), r });
      p.add(new Vector3(0, step, 0).applyQuaternion(q)); v += step / 9;
      const g = Math.max(1, 1 / Math.sqrt(Math.max(r, 0.05))) * k.gnarl[b.level], e = new Euler().setFromQuaternion(q);
      e.x += between(-g, g); e.z += between(-g, g);
      q.setFromEuler(e).multiply(new Quaternion().setFromAxisAngle(UP, k.twist[b.level]));
      q.rotateTowards(new Quaternion(), k.lift / Math.max(r, 0.05));
    }
    const N = b.segments + 1;
    for (let i = 0; i < b.sections; i++) for (let j = 0; j < b.segments; j++) { const a = base + i * N + j; wood.idx.push(a, a + N, a + 1, a + 1, a + N, a + N + 1); }

    const turn = rnd();
    if (b.level === last) {
      for (let i = 0; i < k.twigs.count; i++) { const s = along(sec, between(k.twigs.start, 1), k.twigs.angle, Math.PI * 2 * (turn + i / k.twigs.count)); twig(s.p, s.q); }
      const end = sec[sec.length - 1]; twig(end.p, end.q);
      continue;
    }
    const L = b.level + 1, end = sec[sec.length - 1];
    if (!k.evergreen) queue.push({ p: end.p, q: end.q, length: k.length[L], r: end.r, level: L, sections: b.level ? k.sections[L] : 4, segments: b.level ? k.segments[L] : 6 });
    for (let i = 0; i < k.children[b.level]; i++) {
      const t = between(k.start[L], 1), s = along(sec, t, k.angle[L] + between(-9, 9), Math.PI * 2 * (turn + i / k.children[b.level]) + (k.evergreen ? i * 2.4 : 0));
      queue.push({ p: s.p, q: s.q, length: k.length[L] * (k.evergreen ? (1 - t) * 0.92 + 0.08 : between(0.8, 1.15)), r: k.radius[L] * s.r, level: L, sections: k.sections[L], segments: k.segments[L] });
    }
  }

  const wg = wood.build().scale(k.scale, k.scale, k.scale), lg = leaves.build().scale(k.scale, k.scale, k.scale);
  // Light a crown as one round, soft body: normals point out from its middle, and the inside is darker.
  lg.computeBoundingBox();
  const box = lg.boundingBox!, c = box.getCenter(new Vector3()), h = box.getSize(new Vector3()).multiplyScalar(0.5), pos = lg.attributes.position, nor = lg.attributes.normal;
  const shade = lg.attributes.aShade, v = new Vector3(), n = new Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const w = k.evergreen ? Math.max(0.12, 1 - (v.y - box.min.y) / (h.y * 2)) : 1;
    const d = new Vector3((v.x - c.x) / (h.x * w), k.evergreen ? 0.35 : (v.y - c.y + h.y * 0.25) / h.y, (v.z - c.z) / (h.z * w)), out = d.length();
    n.fromBufferAttribute(nor, i);
    if (n.dot(d) < 0) n.negate();
    d.normalize().multiplyScalar(1.5).add(n.multiplyScalar(0.7)).normalize();
    nor.setXYZ(i, d.x, d.y, d.z);
    shade.setX(i, Math.min(1, Math.max(0.3, (out - 0.2) / 0.7)) * (0.72 + 0.28 * Math.min(1, Math.max(0, (v.y - box.min.y) / (h.y * 1.6)))));
  }
  return { wood: wg, leaves: lg, height: box.max.y, radius: Math.max(h.x, h.z) + Math.max(Math.abs(c.x), Math.abs(c.z)), trunk: k.radius[0] * k.scale };
}
