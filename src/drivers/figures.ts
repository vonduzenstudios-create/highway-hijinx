import {
  BoxGeometry, BufferGeometry, Color, CylinderGeometry, DynamicDrawUsage, Group, InstancedMesh, Matrix4, MeshStandardMaterial, Quaternion, SphereGeometry,
  TorusGeometry, Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { GameContext } from '../core/context';
import { nodeIndex } from '../vehicles/lattice';
import type { Vehicle } from '../vehicles/vehicle';
import { Crowd, MAX_PEOPLE, type Figure } from './people/crowd';
import { Face } from './people/face';
import { FootBody } from './people/onfoot';
import { bone, Pose } from './people/rig';
import { SeatedBody, WHEEL, type SeatedWish } from './people/seated';
import type { Person } from './person';

/** Shirt dyes: mostly washed-out blues, greys and whites, like a real queue of traffic. */
const SHIRT = [0x3b4a63, 0x8c3432, 0xd9d6cf, 0x2a2c31, 0x55705a, 0xb8a064, 0x6d8aa6, 0x9b9a95, 0x5e4a63, 0xc9b8a0, 0x274a4a, 0xb5653f];

const Q = new Quaternion(), P = new Vector3(), S = new Vector3(), M = new Matrix4(), L = new Vector3(), ONE = new Vector3(1, 1, 1), X = new Vector3(1, 0, 0), Z = new Vector3(0, 0, 1);

interface Actor { figure: Figure; seat: SeatedBody; foot: FootBody; face: Face; wish: SeatedWish; look: Vector3; at: Vector3; bent: number }

const plastic = (color: number, roughness: number) => new MeshStandardMaterial({ color, roughness });

function wheelGeometry(): BufferGeometry {
  const r = WHEEL.radius, spoke = (a: number) => new BoxGeometry(r * 0.72, 0.034, 0.014).translate(r * 0.58, 0, 0.006).rotateZ(a);
  const hub = new SphereGeometry(0.068, 20, 12).scale(1, 0.92, 0.42).translate(0, 0, 0.008);
  const column = new CylinderGeometry(0.036, 0.045, 0.2, 14).rotateX(Math.PI / 2).translate(0, 0, 0.11);
  return mergeGeometries([new TorusGeometry(r, 0.0155, 12, 48), spoke(-0.12), spoke(Math.PI + 0.12), spoke(-Math.PI / 2), hub, column])!;
}

/** A cushion with sewn edges and a few folds. */
function bagGeometry(): BufferGeometry {
  const g = new SphereGeometry(1, 40, 28), p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), a = Math.atan2(y, x), rim = Math.hypot(x, y);
    const fold = 1 + 0.035 * Math.sin(a * 11) * rim ** 4 + 0.02 * Math.sin(a * 5 + z * 4) * rim;
    p.setXYZ(i, x * fold, y * fold, Math.sign(z) * Math.abs(z) ** 0.8 + 0.03 * Math.sin(x * 9 + y * 5) * (1 - rim));
  }
  g.computeVertexNormals();
  return g;
}

/** Draws everyone: in the seat with a wheel and airbag in front of them, or out on the road. */
export class DriverFigures {
  readonly group = new Group();
  readonly crowd = new Crowd();
  ready = false;
  private actors = new Map<Person, Actor>();
  private list: Figure[] = [];
  private wheels: InstancedMesh; private bags: InstancedMesh; private phones: InstancedMesh;

  constructor() {
    const mesh = (g: BufferGeometry, m: MeshStandardMaterial) => {
      const o = new InstancedMesh(g, m, MAX_PEOPLE); o.count = 0; o.frustumCulled = false; o.instanceMatrix.setUsage(DynamicDrawUsage); this.group.add(o); return o;
    };
    this.wheels = mesh(wheelGeometry(), plastic(0x0c0c0e, 0.55));
    this.bags = mesh(bagGeometry(), plastic(0xcfccc4, 0.9));
    this.phones = mesh(new BoxGeometry(0.072, 0.15, 0.009), plastic(0x08080a, 0.25));
    this.bags.castShadow = true;
    this.group.add(this.crowd.group);
  }

  async load(): Promise<void> { await this.crowd.load(); this.ready = true; }

  update(ctx: GameContext, people: ReadonlySet<Person> | readonly Person[], dt: number): void {
    if (!this.ready) return;
    const seen = new Set(people);
    for (const p of this.actors.keys()) if (!seen.has(p)) this.actors.delete(p);
    let bags = 0, wheels = 0, phones = 0;
    this.list.length = 0;
    for (const p of people) {
      if (this.list.length >= MAX_PEOPLE) break;
      const v = p.car, b = p.brain, model = this.crowd.models[p.cast], sk = model.skeleton;
      let a = this.actors.get(p);
      if (!a) {
        a = {
          figure: { model: p.cast, pose: new Pose(), matrix: new Matrix4(), tint: new Color(SHIRT[Math.floor(p.quirk * 997) % SHIRT.length]), hurt: 0 },
          seat: new SeatedBody(), foot: new FootBody(p.quirk), face: new Face(1 + Math.floor(p.quirk * 1e6)),
          wish: { look: null, tone: 1, guard: 0, stiff: 0, spare: 'wheel', bag: 0 }, look: new Vector3(), at: new Vector3(), bent: -1,
        };
        this.actors.set(p, a);
      }
      const { figure, face, wish } = a, pose = figure.pose;
      if (a.bent !== v.body.deformVersion) { a.bent = v.body.deformVersion; seatIn(v, a.at); }

      const since = b.airbagAt < 0 ? -1 : ctx.time - b.airbagAt;
      // Full in 40 milliseconds, soft again before the car has stopped, then a limp sack.
      const bag = since < 0 ? 0 : since < 0.04 ? since / 0.04 : 0.24 + 0.76 * Math.exp(-Math.max(0, since - 0.12) * 2.6);
      if (p.state === 'seat') {
        const dazed = b.dazed(ctx), out = !p.conscious;
        wish.tone = out ? 0 : dazed ? 0.45 : 1;
        wish.guard = b.mood === 'brace' && b.steering !== 'swerve' && !dazed ? 1 : 0;
        wish.stiff = b.steering === 'brake' ? 1 : 0;
        wish.spare = b.distracted ? 'lap' : v.crashed && !dazed && b.injury > 0.12 ? 'head' : v.controls.horn ? 'horn' : 'wheel';
        wish.bag = bag > 0.24 ? bag : 0;
        const g = p.gaze ?? b.gaze;
        wish.look = g && !dazed ? v.toLocal(g, a.look) : null;
        face.look = out ? 'out' : dazed ? 'dazed' : b.mood === 'brace' ? 'brace' : b.steering !== 'none' ? 'fear' : v.crashed ? (b.injury > 0.3 ? 'pain' : 'worried')
          : b.mood === 'alert' ? 'alert' : b.mood === 'panic' ? 'fear' : v.controls.horn ? 'angry' : b.waiting > 6 ? (p.quirk > 0.5 ? 'worried' : 'angry') : 'calm';
        face.voice = v.controls.horn && b.waiting > 2 ? 0.8 : 0;
        a.seat.update(v, sk, a.at, wish, dt, pose);
        figure.matrix.copy(v.matrix);
      } else {
        face.look = p.look; face.voice = p.voice;
        a.foot.update(p, sk, this.crowd.motion, dt, pose);
        figure.matrix.copy(a.foot.matrix);
      }
      face.update(dt, pose.face);
      figure.hurt = b.injury;
      this.list.push(figure);

      if ((p.state === 'seat' && wish.spare === 'lap') || (p.out && a.foot.phone)) {
        // Lying in the palm: along the fingers, facing where the palm faces.
        const h = bone.handR, r = pose.rot[h];
        P.copy(sk.rest[bone.middle1R]).sub(sk.rest[h]); Q.setFromUnitVectors(S.set(0, 1, 0), L.copy(P).normalize());
        M.compose(P.multiplyScalar(1.05).add(palmOut(sk.rest, S).multiplyScalar(0.028)), Q, ONE);
        M.premultiply(new Matrix4().compose(pose.pos[h], r, ONE)).premultiply(figure.matrix);
        this.phones.setMatrixAt(phones++, M);
      }
      P.set(a.at.x, a.at.y + WHEEL.y, a.at.z + WHEEL.z);
      Q.setFromAxisAngle(X, WHEEL.tilt);
      M.compose(P, Q, ONE); L.setFromMatrixPosition(M);
      if (bag > 0) {
        const w = 0.3 * Math.sqrt(bag), deep = Math.max(0.035, 0.16 * bag), hang = 1 - bag;
        const B = new Matrix4().compose(S.set(0, -0.09 * hang * (since > 0.1 ? 1 : 0), -0.03 - deep), new Quaternion(), new Vector3(w, w * (1 + 0.15 * hang), deep));
        this.bags.setMatrixAt(bags++, B.premultiply(M).premultiply(v.matrix));
      }
      M.multiply(new Matrix4().makeRotationAxis(Z, -v.controls.steer * 3.2)).premultiply(v.matrix);
      this.wheels.setMatrixAt(wheels++, M);
    }
    this.crowd.draw(this.list, ctx.camera);
    for (const [m, n] of [[this.wheels, wheels], [this.bags, bags], [this.phones, phones]] as const) { m.count = n; m.visible = n > 0; m.instanceMatrix.needsUpdate = true; }
  }
}

/** The way the right palm faces in the rest pose. */
function palmOut(rest: readonly Vector3[], out: Vector3): Vector3 {
  const a = rest[bone.index1R], b = rest[bone.pinky1R], w = rest[bone.handR];
  return out.subVectors(a, w).cross(new Vector3().subVectors(b, w)).normalize();
}

/** Where the seat has ended up in the car's frame once the body has bent. */
function seatIn(v: Vehicle, out: Vector3): void {
  const [x, y, z] = v.spec.seat, { stations, rest } = v.lattice, X4 = v.body.x;
  out.set(x, y, z);
  if (v.driven) return;
  // Floor and sill nodes on the driver's side, either end of the seat.
  let k = 0;
  while (k < stations.length - 2 && z > stations[k + 1]) k++;
  const f = (z - stations[k]) / (stations[k + 1] - stations[k]);
  let dx = 0, dy = 0, dz = 0;
  for (const [i, w] of [[2, 0.5], [3, 0.5]] as const) for (const [q, u] of [[k, 1 - f], [k + 1, f]] as const) {
    const n = nodeIndex(i, 0, q) * 3;
    v.toLocal(P.set(X4[n], X4[n + 1], X4[n + 2]), L);
    dx += (L.x - rest[n]) * w * u; dy += (L.y - rest[n + 1]) * w * u; dz += (L.z - rest[n + 2]) * w * u;
  }
  const m = Math.min(1, 0.35 / Math.max(1e-6, Math.hypot(dx, dy, dz)));
  out.x += dx * m; out.y += Math.max(-0.05, Math.min(0.12, dy * m)); out.z += dz * m;
}
