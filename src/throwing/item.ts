import { Matrix4, Vector3, type Object3D, type Quaternion } from 'three';
import { SoftBody, type BeamDef } from '../physics/softbody';
import type { ItemDef } from './catalog';

/** A loose object in the world: thrown junk or a wheel that came off. */
export class Item {
  readonly body: SoftBody;
  readonly object: Object3D;
  readonly position = new Vector3();
  readonly velocity = new Vector3();
  /** True until it first touches anything. */
  airborne = true;
  age = 0;
  private c = new Float64Array(6);
  private r = new Matrix4();
  private cov: number[];

  constructor(readonly def: ItemDef) {
    const rest = def.spheres.flatMap((s) => [s[0], s[1], s[2]]), n = def.spheres.length;
    const c = [0, 0, 0];
    rest.forEach((v, i) => { c[i % 3] += v / n; });
    if (Math.hypot(...c) > 0.01) throw new Error(`${def.id}: collision spheres must balance around the origin`);
    const beams: BeamDef[] = [];
    for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) beams.push({ a, b, yield: 1e9 });
    this.body = new SoftBody({
      kind: 'item', rest, mass: new Array(n).fill(def.mass / n), radius: def.spheres.map((s) => s[3]), beams,
      rigid: true, friction: def.friction, restitution: def.restitution, owner: this,
    });
    this.cov = [0, 1, 2].map((a) => rest.reduce((s, v, i) => (i % 3 === a ? s + v * v : s), 0) || 1);
    this.object = def.build();
  }

  launch(p: Vector3, q: Quaternion, v: Vector3, spin: Vector3): void {
    const e = this.r.makeRotationFromQuaternion(q).elements;
    this.body.setPose([e[0], e[1], e[2], e[4], e[5], e[6], e[8], e[9], e[10]], p.x, p.y, p.z, v.x, v.y, v.z, spin.x, spin.y, spin.z);
    this.sync();
  }

  /** Reads position and rotation back from the spheres. */
  sync(): void {
    const { x, rest, n } = this.body, c = this.c;
    this.body.centre(c);
    this.position.set(c[0], c[1], c[2]);
    this.velocity.set(c[3], c[4], c[5]);
    const X = new Vector3(), Y = new Vector3(), Z = new Vector3();
    for (let i = 0; i < n; i++) {
      const k = i * 3, dx = x[k] - c[0], dy = x[k + 1] - c[1], dz = x[k + 2] - c[2];
      const a = rest[k] / this.cov[0], b = rest[k + 1] / this.cov[1], g = rest[k + 2] / this.cov[2];
      X.x += dx * a; X.y += dy * a; X.z += dz * a;
      Y.x += dx * b; Y.y += dy * b; Y.z += dz * b;
      Z.x += dx * g; Z.y += dy * g; Z.z += dz * g;
    }
    Y.normalize(); Z.addScaledVector(Y, -Y.dot(Z)).normalize(); X.crossVectors(Y, Z);
    this.r.makeBasis(X, Y, Z);
    this.object.position.copy(this.position);
    this.object.quaternion.setFromRotationMatrix(this.r);
  }
}
