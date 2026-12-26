import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Mesh, type Scene } from 'three';
import { linen } from '../throwing/props';
import { ACROSS, MOST_SHEETS } from '../throwing/sheets';

/** Points along each side of what is drawn: one more between every two of the cloth, so that folds are round. */
const FINE = ACROSS * 2 - 1;

/** Draws the bedsheets of `Sheets`. */
export class Linen {
  private meshes: Mesh[] = [];
  private coarse = new Float32Array(FINE * ACROSS * 3);

  constructor(scene: Scene) {
    const skin = linen(), index: number[] = [], uv = new Float32Array(FINE * FINE * 2);
    for (let j = 0; j < FINE; j++) for (let i = 0; i < FINE; i++) {
      const n = j * FINE + i; uv[n * 2] = i / (FINE - 1); uv[n * 2 + 1] = j / (FINE - 1);
      if (i < FINE - 1 && j < FINE - 1) index.push(n, n + 1, n + FINE, n + 1, n + FINE + 1, n + FINE);
    }
    for (let k = 0; k < MOST_SHEETS; k++) {
      const g = new BufferGeometry(); g.setIndex(index); g.setAttribute('uv', new BufferAttribute(uv, 2));
      for (const name of ['position', 'normal']) g.setAttribute(name, new BufferAttribute(new Float32Array(FINE * FINE * 3), 3).setUsage(DynamicDrawUsage));
      const m = new Mesh(g, skin); m.castShadow = m.receiveShadow = true; m.frustumCulled = false; m.visible = false;
      this.meshes.push(m); scene.add(m);
    }
  }

  draw(sheets: readonly Float32Array[]): void {
    this.meshes.forEach((m, k) => {
      const p = sheets[k]; m.visible = !!p;
      if (!p) return;
      const at = m.geometry.attributes.position as BufferAttribute;
      this.refine(p, at.array as Float32Array);
      at.needsUpdate = true; m.geometry.computeVertexNormals();
    });
  }

  /** Puts a point between every two, on a curve through their neighbours. */
  private refine(p: Float32Array, out: Float32Array): void {
    const between = (src: Float32Array, from: number, stride: number, i: number, to: Float32Array, o: number) => {
      const a = from + (i >> 1) * stride;
      if (!(i & 1)) { to[o] = src[a]; to[o + 1] = src[a + 1]; to[o + 2] = src[a + 2]; return; }
      const b = a + stride, z = (i >> 1) ? a - stride : a, y = (i >> 1) < ACROSS - 2 ? b + stride : b;
      for (let c = 0; c < 3; c++) to[o + c] = (9 * (src[a + c] + src[b + c]) - src[z + c] - src[y + c]) / 16;
    };
    const C = this.coarse;
    for (let j = 0; j < ACROSS; j++) for (let i = 0; i < FINE; i++) between(p, j * ACROSS * 3, 3, i, C, (j * FINE + i) * 3);
    for (let i = 0; i < FINE; i++) for (let j = 0; j < FINE; j++) between(C, i * 3, FINE * 3, j, out, (j * FINE + i) * 3);
  }
}
