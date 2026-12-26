import {
  BoxGeometry, BufferAttribute, type BufferGeometry, Color, CylinderGeometry, DynamicDrawUsage, ExtrudeGeometry, Group, InstancedMesh, Matrix4, MeshStandardMaterial, Quaternion, Shape,
  TorusGeometry, Vector3, type PerspectiveCamera,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { GameContext } from '../core/context';
import { canSimplify } from '../graphics/simple';
import { quality } from '../graphics/quality';
import { lowered } from '../vehicles/ruin';
import { shapeFor } from '../vehicles/shape';
import type { Torch } from '../fx/burning';
import { send } from '../fx/upload';
import type { Vehicle } from '../vehicles/vehicle';
import { bagAt, bagFront, Bags, bigBagAt, headBall, type BagShape } from './people/airbag';
import { Crowd, MAX_PEOPLE, type Figure } from './people/crowd';
import { Face, Flesh } from './people/face';
import { fit, Flight, Opticians, pair, type Pair } from './people/glasses';
import { FootBody } from './people/onfoot';
import { bone, BONES, FACE, Pose } from './people/rig';
import { GLOVEBOX, handTurn, SeatedBody, WHEEL, type SeatedWish } from './people/seated';
import type { Person } from './person';
import type { Place } from './places';
import { Rider } from './rider';

/** Shirt dyes: mostly washed-out blues, greys and whites, like a real queue of traffic. */
const SHIRT = [0x3b4a63, 0x8c3432, 0xd9d6cf, 0x2a2c31, 0x55705a, 0xb8a064, 0x6d8aa6, 0x9b9a95, 0x5e4a63, 0xc9b8a0, 0x274a4a, 0xb5653f];

const Q = new Quaternion(), P = new Vector3(), S = new Vector3(), M = new Matrix4(), B = new Matrix4(), L = new Vector3(), ONE = new Vector3(1, 1, 1), X = new Vector3(1, 0, 0), UP = new Vector3(0, 1, 0), Z = new Vector3(0, 0, 1);
const TURN = new Quaternion(), E = new Vector3(), C = new Vector3(), HEAD_BALL = new Matrix4(), INV = new Matrix4(), BAG: BagShape = { depth: 0, radius: 0, pressure: 0, slack: 0, sag: 0 };

/** What is drawn for one person: the figure and the things round them. Everything a recording keeps. */
interface Shown {
  car: Vehicle; figure: Figure;
  /** Which seat is theirs, see Place. The driver's is 0. */
  place: number;
  /** The car's frame, where the seat has ended up in it, and the front wheels' angle. */
  frame: Matrix4; seat: Vector3; steer: number;
  /** Game time the airbag fired, or -1. Its shape follows from that alone. */
  fired: number;
  phone: boolean;
  /** Flames on their clothes, and smoke once those are out, 0..1. */
  fire: number; fume: number;
  glasses: Pair;
}
/**
 * Everyone at one moment. Numbers are packed: a recording holds hundreds of these. A face in an
 * airbag moves too fast for one moment a frame, so `fine` holds the steps since the last one.
 */
export interface PeopleFrame { t: number; cars: Vehicle[]; places: Uint8Array; models: Uint8Array; tints: Float32Array; rot: Int16Array; num: Float32Array; fine: Fine[] | null }
/** The fine steps of one person. */
interface Fine { car: Vehicle; place: number; rows: Row[] }
/** One person at one instant. */
interface Row { t: number; rot: Int16Array; num: Float32Array }
/** Where things are in `num`: two matrices, then the body, then what is round it. */
const BODY = 32, FLESH = 10, NUM = BODY + 3 + FACE.length + FLESH + 3 + 6 + 7 + 5;
/** Seconds after firing that are recorded finely, and the length of a step. */
const FINE = 0.9, STEP = 0.0026;

interface Actor {
  shown: Shown; seat: SeatedBody; foot: FootBody; face: Face; flesh: Flesh; flight: Flight; wish: SeatedWish; look: Vector3; bent: number;
  /** Seconds since they were last posed. */
  owed: number;
  /** The bag has met the face. */
  met: boolean;
  rows: Row[];
}

/** Metres from which passengers are left out on low graphics. */
const DIM = 80;
/** How far off a car seems, given the lens. `m` is its matrix. */
const lensed = (m: ArrayLike<number>, c: PerspectiveCamera) => Math.hypot(m[12] - c.position.x, m[13] - c.position.y, m[14] - c.position.z) * (Math.tan((c.fov * Math.PI) / 360) / 0.64);

const plastic = (color: number, roughness: number) => new MeshStandardMaterial({ color, roughness });

/** The steering wheel: padded rim with thumb rests, three spokes with switches, and the cover over the airbag. */
function wheelGeometry(): BufferGeometry {
  const r = WHEEL.radius, parts: BufferGeometry[] = [];
  const put = (g: BufferGeometry, grey: number) => {
    const n = g.index ? g.toNonIndexed() : g, c = new Float32Array(n.attributes.position.count * 3).fill(grey);
    n.setAttribute('color', new BufferAttribute(c, 3)); n.deleteAttribute('uv'); parts.push(n);
  };
  /** A plate with round corners and a soft edge, facing the driver. */
  const pad = (w: number, h: number, round: number, deep: number, soft: number) => {
    const s = new Shape(), x = w / 2 - soft, y = h / 2 - soft, q = Math.min(round, x, y);
    s.moveTo(-x + q, -y).lineTo(x - q, -y).quadraticCurveTo(x, -y, x, -y + q).lineTo(x, y - q).quadraticCurveTo(x, y, x - q, y).lineTo(-x + q, y).quadraticCurveTo(-x, y, -x, y - q).lineTo(-x, -y + q).quadraticCurveTo(-x, -y, -x + q, -y);
    return new ExtrudeGeometry(s, { depth: deep, bevelSize: soft, bevelThickness: soft, bevelSegments: 2, curveSegments: 5 }).translate(0, 0, -deep);
  };
  const rim = new TorusGeometry(r, 0.0165, 10, 48), at = rim.attributes.position;
  // Thicker where the thumbs lie, at ten to two.
  for (let i = 0; i < at.count; i++) {
    const x = at.getX(i), y = at.getY(i), a = Math.atan2(y, Math.abs(x)), k = 1 + 0.22 * Math.exp(-(((a - 0.45) / 0.16) ** 2)), l = Math.hypot(x, y);
    at.setXYZ(i, (x / l) * (r + (l - r) * k), (y / l) * (r + (l - r) * k), at.getZ(i) * k);
  }
  rim.computeVertexNormals(); put(rim, 0.03);
  for (const k of [1, -1]) {
    put(pad(0.115, 0.038, 0.012, 0.01, 0.004).translate(k * 0.115, -0.004, 0.014), 0.025);
    put(pad(0.05, 0.026, 0.008, 0.004, 0.002).translate(k * 0.099, -0.004, 0.002), 0.008);
    for (const [x, y] of [[-0.012, 0.005], [0.012, 0.005], [0, -0.007]]) put(new BoxGeometry(0.012, 0.0035, 0.002).translate(k * 0.099 + x, y - 0.004, -0.0045), 0.42);
  }
  put(pad(0.036, 0.1, 0.012, 0.01, 0.004).translate(0, -0.12, 0.014), 0.3);
  put(pad(0.158, 0.124, 0.045, 0.022, 0.012).translate(0, -0.008, 0.012), 0.035);
  put(new CylinderGeometry(0.0205, 0.0205, 0.003, 24).rotateX(Math.PI / 2).translate(0, 0, -0.0215), 0.55);
  put(new CylinderGeometry(0.0165, 0.0165, 0.003, 24).rotateX(Math.PI / 2).translate(0, 0, -0.0225), 0.012);
  put(new CylinderGeometry(0.036, 0.045, 0.2, 14).rotateX(Math.PI / 2).translate(0, 0, 0.11), 0.02);
  return mergeGeometries(parts)!;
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
  /** In which car the seat beside the driver is left empty, because the camera is there. */
  vacant: Vehicle | null = null;
  private wheels: InstancedMesh; private phones: InstancedMesh; private bags: Bags; private glasses: Opticians;

  constructor() {
    const mesh = (g: BufferGeometry, m: MeshStandardMaterial) => {
      const o = new InstancedMesh(g, m, MAX_PEOPLE); o.count = 0; o.frustumCulled = false; o.instanceMatrix.setUsage(DynamicDrawUsage); this.group.add(o); return o;
    };
    this.wheels = mesh(wheelGeometry(), canSimplify(new MeshStandardMaterial({ vertexColors: true, roughness: 0.52 })));
    this.phones = mesh(new BoxGeometry(0.072, 0.15, 0.009), plastic(0x08080a, 0.25));
    this.bags = new Bags(this.group, 64); this.glasses = new Opticians(this.group, MAX_PEOPLE);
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
      // Calm passengers far off sit still: nobody can tell, and it adds up.
      const { shown } = a, calm = p.state === 'seat' && !p.car.crashed && p.brain.mood === 'calm' && shown.figure.indoors === 1;
      a.owed += dt;
      // Calm drivers far off move their hands ten times a second instead of at every frame, each in their turn.
      const still = calm && lensed(p.car.matrix.elements, ctx.camera) > (quality.level === 'low' ? DIM : 130) && (p.place.index > 0 || (a.owed < 0.1 && dt > 0));
      if (still) shown.figure.matrix.copy(p.car.matrix); else { this.pose(ctx, p, a, a.owed); a.owed = 0; }
      this.list.push(shown);
    }
    this.draw(this.list, ctx.camera, ctx.time);
  }

  private hire(p: Person): Actor {
    const figure = blank(p.cast); figure.tint.set(p.car.police ? 0xffffff : SHIRT[Math.floor(p.quirk * 997) % SHIRT.length]);
    const glasses = pair();
    if (p.glasses) { glasses.state = 1; glasses.style = p.glasses; glasses.color = p.tint; fit(glasses, this.crowd.models[p.cast].glasses); }
    return {
      shown: { car: p.car, place: p.place.index, figure, frame: p.car.matrix, seat: new Vector3(), steer: 0, fired: -1, phone: false, fire: 0, fume: 0, glasses },
      seat: new SeatedBody(p.quirk), foot: new FootBody(p.quirk), face: new Face(1 + Math.floor(p.quirk * 1e6)), flesh: new Flesh(), flight: new Flight(),
      wish: { look: null, tone: 1, guard: p.flinch.arms, stiff: 0, duck: 0, squash: 0, spare: 'wheel', bag: null, fired: 0, ...(p.place.index ? { mount: GLOVEBOX, ride: { hands: 'lap', side: p.place.side, front: p.place.front, grip: gripIn(p.car, p.place), stamp: 0, doze: false } } : {}) }, look: new Vector3(), bent: -1, owed: 0, met: false, rows: [],
    };
  }

  /** Works out what one person looks like right now. */
  private pose(ctx: GameContext, p: Person, a: Actor, dt: number): void {
    const { shown, face, wish } = a, { figure } = shown, pose = figure.pose, v = p.car, b = p.brain, sk = this.crowd.models[p.cast].skeleton;
    if (a.bent !== v.body.deformVersion) { a.bent = v.body.deformVersion; seatIn(v, p.place, shown.seat); wish.squash = v.driven || v.pilot === 'player' ? 0 : lowered(v, p.place.seat); }
    shown.fired = b.airbagAt;
    shown.steer = v.helm;
    if (p.state === 'seat') {
      const rider = b instanceof Rider ? b : null, ride = wish.ride, horn = !rider && v.controls.horn, doze = rider?.asleep ?? false;
      const dazed = b.dazed(ctx), out = !p.conscious, dread = dazed ? 0 : b.dread(ctx), { flinch } = p, scream = ctx.time < p.screamUntil;
      wish.tone = out ? 0 : dazed ? 0.45 : doze ? 0.4 : 1;
      // What they do about it is a matter of their own (flinch.ts); wish.guard is its arms.
      wish.stiff = Math.max(b.steering !== 'none' ? 0.6 + 0.4 * p.quirk : 0, flinch.stiff);
      wish.duck = Math.max(flinch.duck, 0.25 * dread * (1 - b.traits.nerve));
      wish.spare = b.distracted ? 'lap' : v.crashed && !dazed && b.injury > 0.12 ? 'head' : horn && b.steering === 'none' ? 'horn' : 'wheel';
      if (rider && ride) { ride.hands = dazed || flinch.reflex === 'freeze' ? 'lap' : rider.hands; ride.stamp = dazed ? 0 : rider.stamp; ride.doze = doze; if (rider.holding) wish.stiff = Math.max(wish.stiff, 0.6); }
      const g = p.gaze ?? b.gaze ?? p.aside;
      wish.look = g && !dazed ? v.toLocal(g, a.look) : null;
      face.look = out ? 'out' : dazed ? 'dazed' : flinch.wince && !(scream && flinch.reflex === null) ? 'brace' : scream || b.steering !== 'none' ? 'fear' : v.crashed ? (b.injury > 0.3 ? 'pain' : 'worried')
        : b.mood === 'alert' ? 'alert' : b.mood === 'panic' ? 'fear' : horn ? 'angry' : doze ? 'out' : b.waiting > 6 ? (p.quirk > 0.5 ? 'worried' : 'angry') : 'calm';
      face.voice = out ? 0 : scream ? 1 : horn && b.waiting > 2 ? 0.8 : (rider ? rider.talks : p.talking) && !dazed ? 0.32 : 0;
      figure.matrix.copy(v.matrix);
      const since = b.airbagAt < 0 ? -1 : ctx.time - b.airbagAt, calm = face.look;
      const n = since >= 0 && since < FINE && dt > 0 ? Math.ceil(dt / STEP) : 1, h = dt / n;
      for (let i = 1; i <= n; i++) {
        const t = ctx.time - dt + i * h, s = t - b.airbagAt;
        wish.fired = b.airbagAt < 0 ? 0 : s; wish.bag = b.airbagAt < 0 || s <= 0 ? null : (rider ? bigBagAt : bagAt)(s, BAG);
        // Eyes shut before anyone knows why.
        face.look = wish.bag && s < 0.34 && s > 0.018 ? 'struck' : calm;
        a.seat.update(v, sk, shown.seat, wish, h, pose);
        face.update(h, pose.face);
        // The skull is flung about inside a car that is itself stopping.
        a.flesh.step(h, L.copy(v.accel).clampLength(0, 400).applyQuaternion(Q.setFromRotationMatrix(v.matrix).invert()).add(a.seat.jolt), pose.rot[bone.head], a.seat.press, pose.flesh);
        this.wear(ctx, p, a, h);
        if (n > 1 && (i % 2 === 0 || i === n) && a.rows.length < 90) { const row = { t, rot: new Int16Array(BONES * 4), num: new Float32Array(NUM) }; pack(shown, row.rot, 0, row.num, 0); a.rows.push(row); }
      }
    } else {
      face.look = p.look; face.voice = p.voice;
      a.foot.update(p, sk, this.crowd.motion, dt, pose);
      figure.matrix.copy(a.foot.matrix);
      face.update(dt, pose.face);
      a.flesh.step(dt, L.set(0, 0, 0), pose.rot[bone.head], 0, pose.flesh);
      this.wear(ctx, p, a, dt);
    }
    figure.indoors = p.inCar ? 1 : p.ejectedAt >= 0 ? Math.max(0, 1 - (ctx.time - p.ejectedAt) / 0.06) : p.state === 'exit' ? 1 - Math.min(1, p.time / p.exitTime) : 0;
    shown.fire = p.fire; shown.fume = p.fume; pose.flesh[7] = p.char; pose.flesh[8] = p.daub.wet ? p.daub.much : -p.daub.much; pose.flesh[9] = p.daub.color;
    shown.phone = p.state === 'seat' ? wish.spare === 'lap' || wish.ride?.hands === 'film' : a.foot.phone;
  }

  /** Glasses sit on the nose until a blow takes them off, then fly by themselves. Also tells when the bag lands. */
  private wear(ctx: GameContext, p: Person, a: Actor, dt: number): void {
    const { shown, flight } = a, g = shown.glasses, { pose } = shown.figure, v = p.car, model = this.crowd.models[p.cast], seated = p.state === 'seat';
    const head = pose.pos[bone.head], turn = pose.rot[bone.head];
    const lost = seated && !a.met && a.seat.press > 0.15;
    if (lost) {
      a.met = true;
      if (!p.place.index) ctx.events.emit('airbagHitFace', { vehicle: v, position: P.copy(head).applyMatrix4(v.matrix).clone(), glasses: g.state === 1 });
    }
    if (!g.state) return;
    const spin = (p.quirk * 31) % 1 - 0.5, middle = -Math.sign(shown.seat.x) || 1;
    if (g.state === 1) {
      g.at.copy(model.glasses.bridge).sub(model.skeleton.rest[bone.head]).applyQuaternion(turn).add(head);
      g.turn.copy(turn);
      if (lost) {
        // The bag rides up the face and takes them along: up, back over the brow and toward the middle of the car.
        g.state = 2;
        flight.v.set(middle * (1.5 + spin), 2.3 + spin * 0.6, -0.4);
        flight.spin.set(-20 + spin * 10, middle * 13, middle * -(11 + spin * 12));
      } else if (seated && v.accel.length() > 170 && p.quirk * 13 % 1 < 0.6 && (a.met || v.accel.dot(v.forward) > -90 || (v as { airbags?: boolean }).airbags === false)) {
        g.state = 2; flight.v.copy(v.accel).applyQuaternion(Q.setFromRotationMatrix(v.matrix).invert()).multiplyScalar(-0.012).clampLength(0, 3).add(S.set(0, 0.8, 0));
        flight.spin.set(7, spin * 12, spin * 14);
      } else if (p.state === 'fallen') {
        g.at.applyMatrix4(shown.figure.matrix); g.turn.premultiply(Q.setFromRotationMatrix(shown.figure.matrix));
        g.state = 3; flight.v.set(spin * 2, 1.6, spin).addScaledVector(v.velocity, 0.2); flight.spin.set(6, spin * 10, 5);
      }
      return;
    }
    if (dt <= 0) return;
    if (g.state === 3) { flight.step(g, dt, S.set(0, 0, 0), UP, null, null); return; }
    Q.setFromRotationMatrix(v.matrix).invert();
    flight.step(g, dt, E.copy(v.accel).clampLength(0, 260).applyQuaternion(Q), C.set(0, 1, 0).applyQuaternion(Q), v, seated ? S.set(0, 0.03, 0.01).applyQuaternion(turn).add(head) : null, p.place.seat[2]);
    const s = ctx.time - shown.fired;
    if (shown.fired < 0 || s > 0.5) return;
    // The bag throws them back out.
    const from = p.place.index ? GLOVEBOX : WHEEL, cs = Math.cos(from.tilt), sn = Math.sin(from.tilt), y = g.at.y - shown.seat.y - from.y, z = g.at.z - shown.seat.z - from.z;
    const deep = z * cs - y * sn + bagFront(BAG, g.at.x - shown.seat.x, y * cs + z * sn) + 0.02;
    if (deep > 0.02 && z < 0) { E.set(0, sn, -cs); g.at.addScaledVector(E, deep * 0.5); flight.v.addScaledVector(E, Math.max(0, 1.4 * BAG.pressure - flight.v.dot(E))); }
  }

  private draw(list: readonly Shown[], camera: PerspectiveCamera, time: number): void {
    let phones = 0, wheels = 0;
    this.bags.begin(); this.glasses.begin();
    const most = quality.level === 'low' ? DIM : Infinity;
    list = list.filter((s) => !s.place || s.figure.indoors < 0.99 || ((s.car !== this.vacant || s.place !== 1) && lensed(s.frame.elements, camera) < most));
    list.forEach(({ car, place, figure, frame, seat, steer, fired, phone, glasses }) => {
      const { pose } = figure, from = place ? GLOVEBOX : WHEEL;
      figure.headless = car === this.pointOfView && !place;
      if (phone) {
        // Lying in the palm: along the fingers, facing where the palm faces.
        const h = bone.handR, { rest } = this.crowd.models[figure.model].skeleton;
        P.copy(rest[bone.middle1R]).sub(rest[h]); Q.setFromUnitVectors(S.set(0, 1, 0), L.copy(P).normalize());
        M.compose(P.multiplyScalar(1.05).add(palmOut(rest, S).multiplyScalar(0.028)), Q, ONE);
        M.premultiply(B.compose(pose.pos[h], pose.rot[h], ONE)).premultiply(figure.matrix);
        this.phones.setMatrixAt(phones++, M);
      }
      const e = frame.elements, near = Math.hypot(e[12] - camera.position.x, e[14] - camera.position.z), bag = fired >= 0 && time > fired;
      if (glasses.state && near < 45 && !(figure.headless && glasses.state === 1)) this.glasses.add(glasses, glasses.state === 1 ? figure.matrix : glasses.state === 2 ? frame : null);
      if ((near > 60 || place) && !bag) return;
      // The wheel, or the lid in the dashboard, in the car's frame, then in the world.
      M.compose(P.set(seat.x, seat.y + from.y, seat.z + from.z), Q.setFromAxisAngle(X, from.tilt), ONE);
      if (bag) {
        const inside = figure.indoors > 0.99, b = (place ? bigBagAt : bagAt)(time - fired, BAG), h = pose.rot[bone.head];
        // The player has to see the road again: he sweeps the empty bag out of the way.
        if (car.pilot === 'player') { const left = Math.max(0, Math.min(1, 1 - (time - fired - 1) / 0.5)); b.radius *= left; b.depth *= left; b.sag += 0.25 * (1 - left); }
        INV.copy(M).invert();
        M.premultiply(frame);
        if (inside) {
          // Seen from inside the head, the cloth stops a little way in front of the eyes.
          E.addVectors(pose.pos[bone.eyeL], pose.pos[bone.eyeR]).multiplyScalar(0.5).add(P.set(0, 0, figure.headless ? 0.07 : 0).applyQuaternion(h));
          headBall(E, h, INV, HEAD_BALL);
          C.set(0, 0.06, 0).applyQuaternion(pose.rot[bone.chest]).add(pose.pos[bone.chest]).applyMatrix4(INV);
        }
        this.bags.add(M, b, inside ? HEAD_BALL : null, inside ? C : null, near < 7);
      } else M.premultiply(frame);
      if (!place) this.wheels.setMatrixAt(wheels++, M.multiply(B.makeRotationAxis(Z, -handTurn(steer))));
    });
    this.crowd.draw(list.map((s) => s.figure), camera);
    this.bags.end(); this.glasses.end();
    for (const [m, n] of [[this.wheels, wheels], [this.phones, phones]] as const) { m.count = n; m.visible = n > 0; send(m.instanceMatrix, 0, n); }
  }

  /** Copies what is on screen now, for showing it again later. */
  capture(time: number): PeopleFrame {
    const n = this.list.length, f: PeopleFrame = {
      t: time, cars: [], places: new Uint8Array(n), models: new Uint8Array(n), tints: new Float32Array(n * 3), rot: new Int16Array(n * BONES * 4), num: new Float32Array(n * NUM), fine: null,
    };
    this.list.forEach((s, i) => { f.cars.push(s.car); f.places[i] = s.place; f.models[i] = s.figure.model; s.figure.tint.toArray(f.tints, i * 3); pack(s, f.rot, i * BONES * 4, f.num, i * NUM); });
    for (const a of this.actors.values()) if (a.rows.length) { (f.fine ??= []).push({ car: a.shown.car, place: a.shown.place, rows: a.rows }); a.rows = []; }
    return f;
  }

  /** Draws people part way between two captured moments. `time` is the game time of the picture. */
  playback(a: PeopleFrame, b: PeopleFrame, t: number, time: number, camera: PerspectiveCamera): void {
    if (!this.ready) return;
    this.replayed.length = 0;
    a.cars.forEach((car, i) => {
      const s = (this.pool[i] ??= { car, place: 0, figure: blank(0), frame: new Matrix4(), seat: new Vector3(), steer: 0, fired: -1, phone: false, fire: 0, fume: 0, glasses: pair() });
      const place = a.places[i], same = (c: Vehicle, k: number) => c === car && b.places[k] === place, j = b.cars[i] === car && b.places[i] === place ? i : b.cars.findIndex(same), { figure } = s;
      s.car = car; s.place = place; figure.model = a.models[i]; figure.tint.fromArray(a.tints, i * 3);
      const from: Row = { t: a.t, rot: a.rot.subarray(i * BONES * 4), num: a.num.subarray(i * NUM) };
      let to: Row = j < 0 ? from : { t: b.t, rot: b.rot.subarray(j * BONES * 4), num: b.num.subarray(j * NUM) };
      if (j >= 0 && aboard(from) !== aboard(to)) to = across(from, to);
      unpack(s, from.num, to.num, j < 0 ? 0 : t);
      let p = from, q = to, k = j < 0 ? 0 : t;
      const fine = a === b ? undefined : b.fine?.find((q) => q.car === car && q.place === place)?.rows;
      if (fine) {
        for (const r of fine) { if (r.t > time) { q = r; break; } p = r; }
        k = q.t > p.t ? Math.max(0, Math.min(1, (time - p.t) / (q.t - p.t))) : 0;
      }
      unpackBody(s, p, q, k);
      figure.pose.solve(this.crowd.models[figure.model].skeleton);
      this.replayed.push(s);
    });
    this.draw(this.replayed, camera, time);
  }
  private pool: Shown[] = [];

  /** Where a driver's eyes are and which way the head faces, camera style (looking down -z). */
  eyes(car: Vehicle, replay: boolean, position: Vector3, rotation: Quaternion): boolean {
    const s = (replay ? this.replayed : this.list).find((x) => x.car === car && !x.place);
    if (!s) return false;
    const { pose, matrix } = s.figure, h = pose.rot[bone.head];
    position.addVectors(pose.pos[bone.eyeL], pose.pos[bone.eyeR]).multiplyScalar(0.5).add(P.set(0, 0, 0.02).applyQuaternion(h)).applyMatrix4(matrix);
    rotation.setFromRotationMatrix(matrix).multiply(h).multiply(Q.set(0, 1, 0, 0));
    return true;
  }

  /** Everyone on fire or still smoking, with the places flames stand at. */
  torches(replay: boolean): Torch[] {
    const out: Torch[] = [];
    for (const s of replay ? this.replayed : this.list) {
      if (s.fire <= 0.01 && s.fume <= 0.01) continue;
      const { pose, matrix } = s.figure, joints = new Float32Array(BURNS.length * 3);
      // Halfway between two joints is on the cloth, not in the elbow.
      BURNS.forEach(([a, b], i) => P.addVectors(pose.pos[a], pose.pos[b]).multiplyScalar(0.5).applyMatrix4(matrix).toArray(joints, i * 3));
      out.push({ key: who(s.car, s.place), joints, count: BURNS.length, fire: s.fire, fume: s.fume });
    }
    return out;
  }

  /** The chest of someone who is not in their seat. */
  body(car: Vehicle, replay: boolean, position: Vector3, place = 0): boolean {
    const s = (replay ? this.replayed : this.list).find((x) => x.car === car && x.place === place);
    if (!s || s.figure.indoors > 0.99) return false;
    position.copy(s.figure.pose.pos[bone.chest]).applyMatrix4(s.figure.matrix);
    return true;
  }
}

function pack(s: Shown, rot: Int16Array, ro: number, num: Float32Array, no: number): void {
  const { pose, matrix, indoors } = s.figure, g = s.glasses;
  for (const q of pose.rot) { rot[ro++] = q.x * 32767; rot[ro++] = q.y * 32767; rot[ro++] = q.z * 32767; rot[ro++] = q.w * 32767; }
  num.set(matrix.elements, no); num.set(s.frame.elements, no + 16); no += BODY;
  pose.hips.toArray(num, no); num.set(pose.face, no + 3); no += 3 + FACE.length;
  for (let i = 0; i < FLESH; i++) num[no++] = pose.flesh[i];
  s.seat.toArray(num, no); no += 3;
  num[no++] = s.steer; num[no++] = s.fired; num[no++] = s.phone ? 1 : 0; num[no++] = indoors; num[no++] = s.fire; num[no++] = s.fume;
  g.at.toArray(num, no); g.turn.toArray(num, no + 3); no += 7;
  num[no++] = g.state; num[no++] = g.style; num[no++] = g.color; num[no++] = g.wide; num[no] = g.long;
}
/** Measured in the car's frame, as people in the seat are, and not in one of their own. */
const aboard = ({ num: n }: Row): boolean => n[12] === n[28] && n[14] === n[30] && n[0] === n[16];
/** Someone who has just been thrown out, measured in the frame they had a moment before, so that there is a way between the two. */
function across(from: Row, to: Row): Row {
  const rot = to.rot.slice(0, BONES * 4), num = to.num.slice(0, NUM), worn = NUM - 12;
  M.fromArray(from.num).invert().multiply(B.fromArray(to.num)); Q.setFromRotationMatrix(M);
  const point = (o: number) => P.fromArray(num, o).applyMatrix4(M).toArray(num, o), turn = (r: Int16Array | Float32Array, o: number, one: number) => {
    TURN.set(r[o], r[o + 1], r[o + 2], r[o + 3]).normalize().premultiply(Q);
    r[o] = TURN.x * one; r[o + 1] = TURN.y * one; r[o + 2] = TURN.z * one; r[o + 3] = TURN.w * one;
  };
  for (let i = 0; i < BONES; i++) turn(rot, i * 4, 32767);
  point(BODY);
  if (num[worn + 7] === 1) { point(worn); turn(num, worn + 3, 1); }
  num.set(from.num.subarray(0, 16));
  return { t: to.t, rot, num };
}
/** Where the car and the person's frame are. */
function unpack(s: Shown, a: Float32Array, b: Float32Array, k: number): void {
  for (let i = 0; i < 16; i++) { s.figure.matrix.elements[i] = a[i] + (b[i] - a[i]) * k; s.frame.elements[i] = a[i + 16] + (b[i + 16] - a[i + 16]) * k; }
}
/** Everything measured inside those frames. */
function unpackBody(s: Shown, { rot: r, num: a }: Row, { rot: e, num: b }: Row, k: number): void {
  const { pose } = s.figure, g = s.glasses;
  for (let i = 0; i < BONES; i++) {
    const o = i * 4, q = pose.rot[i].set(r[o], r[o + 1], r[o + 2], r[o + 3]).normalize();
    if (k > 0) q.slerp(Q.set(e[o], e[o + 1], e[o + 2], e[o + 3]).normalize(), k);
  }
  let n = BODY;
  const x = () => { const v = a[n] + (b[n] - a[n]) * k; n++; return v; };
  pose.hips.set(x(), x(), x());
  for (let i = 0; i < FACE.length; i++) pose.face[i] = x();
  for (let i = 0; i < FLESH; i++) pose.flesh[i] = x();
  // There is nothing between two colours, nor between clean and covered.
  pose.flesh[8] = b[n - 2]; pose.flesh[9] = b[n - 1];
  s.seat.set(x(), x(), x());
  s.steer = x(); s.fired = Math.max(a[n], b[n]); n++; s.phone = a[n++] > 0.5; s.figure.indoors = x(); s.fire = x(); s.fume = x();
  // Worn and loose glasses are measured in different frames, so there is no way between them.
  const same = a[n + 7] === b[n + 7];
  g.at.fromArray(a, n); g.turn.fromArray(a, n + 3).normalize();
  if (same && k > 0) { g.at.lerp(P.fromArray(b, n), k); g.turn.slerp(Q.fromArray(b, n + 3).normalize(), k); }
  n += 7;
  g.state = a[n] as Pair['state']; g.style = a[n + 1]; g.color = a[n + 2]; g.wide = a[n + 3]; g.long = a[n + 4];
}

/** Pairs of joints: a flame stands between them. The trunk comes first. */
const BURNS = ([['hips', 'spine'], ['spine', 'chest'], ['chest', 'neck'], ['chest', 'armR'], ['chest', 'armL'], ['armL', 'foreL'], ['armR', 'foreR'], ['foreL', 'handL'], ['foreR', 'handR'],
  ['thighL', 'thighL'], ['thighR', 'thighR'], ['thighL', 'shinL'], ['thighR', 'shinR'], ['shinL', 'footL'], ['shinR', 'footR'], ['shinL', 'shinL'], ['shinR', 'shinR'], ['foreL', 'foreL'], ['foreR', 'foreR'], ['neck', 'head']] as const)
  .map(([a, b]) => [bone[a], bone[b]] as const);

/** Something that stands for one person in a car, the same one live and in a replay. */
const known = new WeakMap<Vehicle, object[]>();
function who(car: Vehicle, place: number): object {
  let k = known.get(car);
  if (!k) known.set(car, (k = []));
  return (k[place] ??= {});
}

const blank = (model: number): Figure => ({ model, pose: new Pose(), matrix: new Matrix4(), tint: new Color(), indoors: 0, headless: false });

/** The way the right palm faces in the rest pose. */
function palmOut(rest: readonly Vector3[], out: Vector3): Vector3 {
  const a = rest[bone.index1R], b = rest[bone.pinky1R], w = rest[bone.handR];
  return out.subVectors(a, w).cross(new Vector3().subVectors(b, w)).normalize();
}

/** Where the seat has ended up in the car's frame once the body has bent. */
function seatIn(v: Vehicle, p: Place, out: Vector3): void {
  const [x, y, z] = p.seat;
  out.set(x, y, z);
  if (v.driven) return;
  // The floor carries the seat. People still need room, so it only goes so far.
  v.toLocal(v.deform(x, 0.3, z, P), L).sub(P.set(x, 0.3, z)).clampLength(0, 0.35);
  out.x += L.x; out.y += Math.max(-0.05, Math.min(0.12, L.y)); out.z += L.z;
}

/** Where a hand holds the handle over the door. */
function gripIn(v: Vehicle, p: Place): Vector3 {
  const s = v.spec, y = s.height - 0.17, z = p.seat[2] - 0.05;
  return new Vector3(p.side * (shapeFor(s).halfAt(y, z) - 0.1), y - 0.06, z);
}
