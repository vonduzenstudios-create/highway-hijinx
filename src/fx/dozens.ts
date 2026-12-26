import { DynamicDrawUsage, Euler, InstancedMesh, Matrix4, Quaternion, Vector3, type Scene } from 'three';
import { LOOSE } from '../throwing/dozens';
import { FIELDS_OF_PELLET, MOST_PELLETS, PELLETS, type PelletFrame } from '../throwing/pellets';
import { send } from './upload';

const M = new Matrix4(), Q = new Quaternion(), S = new Vector3(), P = new Vector3(), E = new Euler(0, 0, 0, 'YZX');

/** Draws the golf balls, eggs and cans of `Pellets`, one batch for each kind. */
export class Dozens {
  private meshes: InstancedMesh[];
  private drawn: PelletFrame | null = null;

  constructor(scene: Scene) {
    this.meshes = PELLETS.map((kind) => {
      const { shape, skin } = LOOSE[kind](), m = new InstancedMesh(shape, skin, MOST_PELLETS);
      m.instanceMatrix.setUsage(DynamicDrawUsage); m.frustumCulled = false; m.castShadow = m.receiveShadow = true; m.count = 0;
      scene.add(m);
      return m;
    });
  }

  draw(f: PelletFrame): void {
    if (f === this.drawn) return;
    this.drawn = f;
    const counts = PELLETS.map(() => 0);
    for (let i = 0; i < f.n; i++) {
      const o = i * FIELDS_OF_PELLET, flat = f.a[o] > 8, k = (f.a[o] & 7) - 1;
      // Its own long axis is the upright one: first it rolls about that, then lies down, then turns.
      E.set(0, f.a[o + 4], f.a[o + 5], 'YZX');
      Q.setFromEuler(E).multiply(ROLL.setFromAxisAngle(UP, f.a[o + 6]));
      M.compose(P.set(f.a[o + 1], f.a[o + 2], f.a[o + 3]), Q, flat ? S.set(1.12, 0.92, 0.34) : S.set(1, 1, 1));
      this.meshes[k].setMatrixAt(counts[k]++, M);
    }
    this.meshes.forEach((m, k) => { m.count = counts[k]; m.visible = counts[k] > 0; send(m.instanceMatrix, 0, counts[k]); });
  }

  /** Too small to make out in a mirror. */
  hide(on: boolean): void { for (const m of this.meshes) m.visible = !on && m.count > 0; }
}
const ROLL = new Quaternion(), UP = new Vector3(0, 1, 0);
