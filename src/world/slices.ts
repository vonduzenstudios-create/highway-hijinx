import { Box3, BufferAttribute, Frustum, Matrix4, type BufferGeometry, type Camera, type Mesh } from 'three';
import { shiftX, shiftY } from './bend';

const VIEW = new Frustum(), M = new Matrix4(), BOX = new Box3();
/** A shadow map that reaches further than this to each side is the coarse one, metres. */
const COARSE = 160;

/**
 * A piece of scenery that runs along the road for a kilometre or more is one draw call, but most of it lies behind
 * the camera or outside a shadow map. This puts its triangles in order along z, and before each picture picks the
 * stretch that can be seen in it.
 */
export class Slices {
  /** Draw nothing further from the camera than this, metres. Shadows are not concerned. */
  reach = Infinity;
  /** Too thin to leave a shadow in the coarse map of what is far away. */
  thin = false;
  private bounds: Box3[] = [];
  /** Where each slice starts in the list of corners; one more at the end. */
  private starts: number[] = [];

  constructor(private readonly geometry: BufferGeometry, every: number) {
    const { index, attributes } = geometry, p = attributes.position, corner = (i: number) => (index ? index.getX(i) : i);
    const triangles = (index ?? p).count / 3, place = new Int32Array(triangles);
    let low = Infinity;
    for (let i = 0; i < p.count; i++) low = Math.min(low, p.getZ(i));
    for (let t = 0; t < triangles; t++) place[t] = Math.floor(((p.getZ(corner(t * 3)) + p.getZ(corner(t * 3 + 1)) + p.getZ(corner(t * 3 + 2))) / 3 - low) / every);
    const order = Array.from({ length: triangles }, (_, t) => t).sort((a, b) => place[a] - place[b] || a - b);
    order.forEach((t, n) => {
      if (!n || place[t] !== place[order[n - 1]]) { this.starts.push(n * 3); this.bounds.push(new Box3()); }
      const box = this.bounds[this.bounds.length - 1];
      for (let k = 0; k < 3; k++) { const v = corner(t * 3 + k); box.min.set(Math.min(box.min.x, p.getX(v)), Math.min(box.min.y, p.getY(v)), Math.min(box.min.z, p.getZ(v))); box.max.set(Math.max(box.max.x, p.getX(v)), Math.max(box.max.y, p.getY(v)), Math.max(box.max.z, p.getZ(v))); }
    });
    this.starts.push(triangles * 3);
    const sorted = <T extends ArrayLike<number>>(from: T, size: number): T => {
      const to = new (from.constructor as new (n: number) => T & { set(a: ArrayLike<number>, o: number): void; subarray(a: number, b: number): ArrayLike<number> })(from.length);
      order.forEach((t, n) => to.set((from as typeof to).subarray(t * size, (t + 1) * size), n * size));
      return to;
    };
    if (index) geometry.setIndex(new BufferAttribute(sorted(index.array, 3), 1));
    else for (const [k, a] of Object.entries(attributes)) geometry.setAttribute(k, new BufferAttribute(sorted(a.array, a.itemSize * 3), a.itemSize, a.normalized));
  }

  /** Several meshes may share the geometry. */
  watch(o: Mesh): void {
    o.frustumCulled = false;
    o.onBeforeRender = (_r, _s, camera) => this.pick(o, camera, false);
    o.onBeforeShadow = (_r, _o, _c, shadowCamera) => this.pick(o, shadowCamera, true);
  }

  /** The road bends only in pictures: shadow maps are drawn from the straight world. */
  private pick(o: Mesh, camera: Camera, shadow: boolean): void {
    VIEW.setFromProjectionMatrix(M.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem);
    const { x, y, z } = o.position, eye = camera.matrixWorld.elements[14], reach = shadow ? Infinity : this.reach;
    let first = -1, last = -1;
    if (shadow && this.thin && camera.projectionMatrix.elements[0] < 1 / COARSE) { this.geometry.setDrawRange(0, 0); return; }
    this.bounds.forEach((b, i) => {
      const from = b.min.z + z, to = b.max.z + z;
      if (from > eye + reach || to < eye - reach) return;
      BOX.min.set(b.min.x + x, b.min.y + y, from); BOX.max.set(b.max.x + x, b.max.y + y, to);
      if (!shadow) {
        // Half a metre more for the bend within the slice.
        const x0 = shiftX(from), x1 = shiftX(to), y0 = shiftY(from), y1 = shiftY(to);
        BOX.min.x += Math.min(x0, x1) - 0.5; BOX.max.x += Math.max(x0, x1) + 0.5; BOX.min.y += Math.min(y0, y1) - 0.5; BOX.max.y += Math.max(y0, y1) + 0.5;
      }
      if (!VIEW.intersectsBox(BOX)) return;
      if (first < 0) first = i;
      last = i;
    });
    if (first < 0) this.geometry.setDrawRange(0, 0); else this.geometry.setDrawRange(this.starts[first], this.starts[last + 1] - this.starts[first]);
  }
}
