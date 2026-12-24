import {
  BoxGeometry, BufferGeometry, Color, CylinderGeometry, DynamicDrawUsage, Group, InstancedMesh, Matrix4, MeshStandardMaterial, Quaternion, SphereGeometry,
  TorusGeometry, Vector3, type PerspectiveCamera,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { GameContext } from '../core/context';
import { nodeIndex } from '../vehicles/lattice';
import type { Vehicle } from '../vehicles/vehicle';
import { Crowd, MAX_PEOPLE, type Figure } from './people/crowd';
import { Face } from './people/face';
import { FootBody } from './people/onfoot';
import { bone, BONES, FACE, Pose } from './people/rig';
import { handTurn, SeatedBody, WHEEL, type SeatedWish } from './people/seated';
import type { Person } from './person';

/** Shirt dyes: mostly washed-out blues, greys and whites, like a real queue of traffic. */
const SHIRT = [0x3b4a63, 0x8c3432, 0xd9d6cf, 0x2a2c31, 0x55705a, 0xb8a064, 0x6d8aa6, 0x9b9a95, 0x5e4a63, 0xc9b8a0, 0x274a4a, 0xb5653f];

const Q = new Quaternion(), P = new Vector3(), S = new Vector3(), M = new Matrix4(), B = new Matrix4(), L = new Vector3(), ONE = new Vector3(1, 1, 1), X = new Vector3(1, 0, 0), Z = new Vector3(0, 0, 1);

/** What is drawn for one person: the figure and the things round them. Everything a recording keeps. */
interface Shown {
  car: Vehicle; figure: Figure;
  /** The car's frame, where the seat has ended up in it, and the front wheels' angle. */
  frame: Matrix4; seat: Vector3; steer: number;
  /** How full the airbag is and whether it has sagged. */
  bag: number; sag: number;
  phone: boolean;
}
/** Everyone at one moment. Numbers are packed: a recording holds hundreds of these. */
export interface PeopleFrame { cars: Vehicle[]; models: Uint8Array; tints: Float32Array; rot: Int16Array; num: Float32Array }
const NUM = 16 + 3 + FACE.length + 16 + 3 + 5;

interface Actor { shown: Shown; seat: SeatedBody; foot: FootBody; face: Face; wish: SeatedWish; look: Vector3; bent: number }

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
  private list: Shown[] = [];
  private replayed: Shown[] = [];
  /** Whose head to leave out, because the camera is inside it. */
  pointOfView: Vehicle | null = null;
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
    this.list.length = 0;
    for (const p of people) {
      if (this.list.length >= MAX_PEOPLE) break;
      let a = this.actors.get(p);
      if (!a) this.actors.set(p, (a = this.hire(p)));
      this.pose(ctx, p, a, dt);
      this.list.push(a.shown);
    }
    this.draw(this.list, ctx.camera);
  }

  private hire(p: Person): Actor {
    const figure = blank(p.cast); figure.tint.set(SHIRT[Math.floor(p.quirk * 997) % SHIRT.length]);
    return {
      shown: { car: p.car, figure, frame: p.car.matrix, seat: new Vector3(), steer: 0, bag: 0, sag: 0, phone: false },
      seat: new SeatedBody(), foot: new FootBody(p.quirk), face: new Face(1 + Math.floor(p.quirk * 1e6)),
      wish: { look: null, tone: 1, guard: 0, stiff: 0, duck: 0, spare: 'wheel', bag: 0 }, look: new Vector3(), bent: -1,
    };
  }

  /** Works out what one person looks like right now. */
  private pose(ctx: GameContext, p: Person, a: Actor, dt: number): void {
    const { shown, face, wish } = a, { figure } = shown, pose = figure.pose, v = p.car, b = p.brain, sk = this.crowd.models[p.cast].skeleton;
    if (a.bent !== v.body.deformVersion) { a.bent = v.body.deformVersion; seatIn(v, shown.seat); }
    const since = b.airbagAt < 0 ? -1 : ctx.time - b.airbagAt;
    // Full in 40 milliseconds, soft again before the car has stopped, then a limp sack.
    shown.bag = since < 0 ? 0 : since < 0.04 ? since / 0.04 : 0.24 + 0.76 * Math.exp(-Math.max(0, since - 0.12) * 2.6);
    shown.sag = since > 0.1 ? 1 - shown.bag : 0;
    shown.steer = v.controls.steer;
    if (p.state === 'seat') {
      const dazed = b.dazed(ctx), out = !p.conscious, dread = b.dread(ctx), scream = ctx.time < p.screamUntil;
      wish.tone = out ? 0 : dazed ? 0.45 : 1;
      // Arms come up only in the last instant, and only if they are not fighting the wheel.
      wish.guard = !dazed && (dread > 0.8 || b.mood === 'brace') && b.steering !== 'swerve' ? 1 : 0;
      wish.stiff = b.steering !== 'none' ? 1 : 0;
      wish.duck = dazed ? 0 : dread;
      wish.spare = b.distracted ? 'lap' : v.crashed && !dazed && b.injury > 0.12 ? 'head' : v.controls.horn && b.steering === 'none' ? 'horn' : 'wheel';
      wish.bag = shown.bag > 0.24 ? shown.bag : 0;
      const g = p.gaze ?? b.gaze;
      wish.look = g && !dazed ? v.toLocal(g, a.look) : null;
      face.look = out ? 'out' : dazed ? 'dazed' : dread > 0.85 || (b.mood === 'brace' && !scream) ? 'brace' : scream || b.steering !== 'none' ? 'fear' : v.crashed ? (b.injury > 0.3 ? 'pain' : 'worried')
        : b.mood === 'alert' ? 'alert' : b.mood === 'panic' ? 'fear' : v.controls.horn ? 'angry' : b.waiting > 6 ? (p.quirk > 0.5 ? 'worried' : 'angry') : 'calm';
      face.voice = out ? 0 : scream ? 1 : v.controls.horn && b.waiting > 2 ? 0.8 : 0;
      a.seat.update(v, sk, shown.seat, wish, dt, pose);
      figure.matrix.copy(v.matrix);
    } else {
      face.look = p.look; face.voice = p.voice;
      a.foot.update(p, sk, this.crowd.motion, dt, pose);
      figure.matrix.copy(a.foot.matrix);
    }
    face.update(dt, pose.face);
    figure.indoors = p.state === 'seat' ? 1 : p.state === 'exit' ? 1 - Math.min(1, p.time / p.exitTime) : 0;
    shown.phone = p.state === 'seat' ? wish.spare === 'lap' : a.foot.phone;
  }

  private draw(list: readonly Shown[], camera: PerspectiveCamera): void {
    let bags = 0, phones = 0;
    list.forEach(({ car, figure, frame, seat, steer, bag, sag, phone }, i) => {
      const { pose } = figure;
      figure.headless = car === this.pointOfView;
      if (phone) {
        // Lying in the palm: along the fingers, facing where the palm faces.
        const h = bone.handR, { rest } = this.crowd.models[figure.model].skeleton;
        P.copy(rest[bone.middle1R]).sub(rest[h]); Q.setFromUnitVectors(S.set(0, 1, 0), L.copy(P).normalize());
        M.compose(P.multiplyScalar(1.05).add(palmOut(rest, S).multiplyScalar(0.028)), Q, ONE);
        M.premultiply(B.compose(pose.pos[h], pose.rot[h], ONE)).premultiply(figure.matrix);
        this.phones.setMatrixAt(phones++, M);
      }
      M.compose(P.set(seat.x, seat.y + WHEEL.y, seat.z + WHEEL.z), Q.setFromAxisAngle(X, WHEEL.tilt), ONE).premultiply(frame);
      if (bag > 0) {
        const w = 0.3 * Math.sqrt(bag), deep = Math.max(0.035, 0.16 * bag);
        B.makeScale(w, w * (1.15 - 0.15 * bag), deep).setPosition(0, -0.09 * sag, -0.03 - deep);
        this.bags.setMatrixAt(bags++, B.premultiply(M));
      }
      this.wheels.setMatrixAt(i, M.multiply(B.makeRotationAxis(Z, -handTurn(steer))));
    });
    this.crowd.draw(list.map((s) => s.figure), camera);
    for (const [m, n] of [[this.wheels, list.length], [this.bags, bags], [this.phones, phones]] as const) { m.count = n; m.visible = n > 0; m.instanceMatrix.needsUpdate = true; }
  }

  /** Copies what is on screen now, for showing it again later. */
  capture(): PeopleFrame {
    const n = this.list.length, f: PeopleFrame = { cars: [], models: new Uint8Array(n), tints: new Float32Array(n * 3), rot: new Int16Array(n * BONES * 4), num: new Float32Array(n * NUM) };
    this.list.forEach((s, i) => {
      const { pose, matrix, tint, model, indoors } = s.figure;
      f.cars.push(s.car); f.models[i] = model; tint.toArray(f.tints, i * 3);
      pose.rot.forEach((q, b) => { const o = (i * BONES + b) * 4; f.rot[o] = q.x * 32767; f.rot[o + 1] = q.y * 32767; f.rot[o + 2] = q.z * 32767; f.rot[o + 3] = q.w * 32767; });
      f.num.set([...matrix.elements, ...pose.hips.toArray(), ...pose.face, ...s.frame.elements, ...s.seat.toArray(), s.steer, s.bag, s.sag, s.phone ? 1 : 0, indoors], i * NUM);
    });
    return f;
  }

  /** Draws people part way between two captured moments. */
  playback(a: PeopleFrame, b: PeopleFrame, t: number, camera: PerspectiveCamera): void {
    if (!this.ready) return;
    this.replayed.length = 0;
    a.cars.forEach((car, i) => {
      const s = (this.pool[i] ??= { car, figure: blank(0), frame: new Matrix4(), seat: new Vector3(), steer: 0, bag: 0, sag: 0, phone: false });
      const j = b.cars[i] === car ? i : b.cars.indexOf(car), k = j < 0 ? 0 : t, J = Math.max(0, j), { figure } = s, { pose } = figure;
      const x = (n: number) => a.num[i * NUM + n] * (1 - k) + (j < 0 ? 0 : b.num[J * NUM + n] * k);
      s.car = car; figure.model = a.models[i]; figure.tint.fromArray(a.tints, i * 3);
      for (let q = 0; q < BONES; q++) {
        const o = (i * BONES + q) * 4, r = pose.rot[q].set(a.rot[o], a.rot[o + 1], a.rot[o + 2], a.rot[o + 3]).normalize();
        if (k > 0) { const e = (J * BONES + q) * 4; r.slerp(Q.set(b.rot[e], b.rot[e + 1], b.rot[e + 2], b.rot[e + 3]).normalize(), k); }
      }
      let n = 0;
      for (let q = 0; q < 16; q++) figure.matrix.elements[q] = x(n++);
      pose.hips.set(x(n++), x(n++), x(n++));
      for (let q = 0; q < FACE.length; q++) pose.face[q] = x(n++);
      for (let q = 0; q < 16; q++) s.frame.elements[q] = x(n++);
      s.seat.set(x(n++), x(n++), x(n++));
      s.steer = x(n++); s.bag = x(n++); s.sag = x(n++); s.phone = x(n++) > 0.5; figure.indoors = x(n++);
      pose.solve(this.crowd.models[figure.model].skeleton);
      this.replayed.push(s);
    });
    this.draw(this.replayed, camera);
  }
  private pool: Shown[] = [];

  /** Where a driver's eyes are and which way the head faces, camera style (looking down -z). */
  eyes(car: Vehicle, replay: boolean, position: Vector3, rotation: Quaternion): boolean {
    const s = (replay ? this.replayed : this.list).find((x) => x.car === car);
    if (!s) return false;
    const { pose, matrix } = s.figure, h = pose.rot[bone.head];
    position.addVectors(pose.pos[bone.eyeL], pose.pos[bone.eyeR]).multiplyScalar(0.5).add(P.set(0, 0, 0.02).applyQuaternion(h)).applyMatrix4(matrix);
    rotation.setFromRotationMatrix(matrix).multiply(h).multiply(Q.set(0, 1, 0, 0));
    return true;
  }
}

const blank = (model: number): Figure => ({ model, pose: new Pose(), matrix: new Matrix4(), tint: new Color(), indoors: 0, headless: false });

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
