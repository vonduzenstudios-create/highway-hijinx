import { Matrix4, Quaternion, Vector3 } from 'three';
import type { GameContext } from '../core/context';
import type { Footage, GameEvents } from '../core/events';
import { plain } from '../core/words';
import type { Item } from '../throwing/item';
import type { Vehicle } from '../vehicles/vehicle';
import { chase, lastSeen } from './chase';
import type { Antic, Bang, Burn, Flight, Incident, Smash, Strike } from './incident';
import { bestAngle, roadside, smooth, type View } from './shots';
import type { Tape } from './tape';

/** One angle on the incident: which seconds, how fast, and where from. */
export interface Angle {
  name: string;
  /** What it shows, and of which car. To his viewers every angle is a camera that he has put there: `placed` says where. */
  shows: Footage; car: Vehicle; item?: Item; placed: string;
  from: number;
  to: number;
  /** Game seconds per real second at game time `t`. */
  pace(t: number): number;
  /** Fills the view at game time `t`. `dt` is real time since the last call, 0 on the first. */
  look(t: number, dt: number, out: View): void;
  /** Keeps its place even when a car is in the way, because it rides with one. */
  rides?: boolean;
  /** Set for the driver's own view. */
  seat?: Strike;
  /** Filmed from the seat beside the driver of this car, so nobody else can be in it. */
  beside?: Vehicle;
}

/** Slows to `slow` around the moment `key` and picks up again after. */
const around = (key: number, base: number, slow: number, before = 0.3, after = 0.35) => (t: number) =>
  base - (base - slow) * smooth((t - (key - before - 0.25)) / 0.25) * (1 - smooth((t - key - after) / 0.45));

const A = new Vector3(), B = new Vector3(), M = new Matrix4();
const UP = new Vector3(0, 1, 0);
const middle = (v: Vehicle, out: Vector3) => v.toWorld(0, v.spec.height * 0.5, 0, out);
const follow = (dt: number, rate: number) => (dt <= 0 ? 1 : Math.min(1, dt * rate));

/** What the drivers module offers for looking out of someone's eyes, once it does. */
export interface Eyes { /** The chest of someone outside their car, live or replayed. */ body?(v: Vehicle, position: Vector3, seat?: number): boolean; eyes?(v: Vehicle, position: Vector3, rotation: Quaternion): boolean; pointOfView?: Vehicle | null; vacant?: Vehicle | null }

/** Riding down with the thing that was thrown. */
function falling(s: Strike, tape: Tape): Angle {
  const item = s.item!, back = new Vector3(), at = new Vector3(), aim = new Vector3(), gap = new Vector3();
  const from = Math.max(tape.first(s.t), s.thrown + 0.08, s.t - 1.5);
  return {
    name: 'Going down', shows: 'fall', car: s.car, item, placed: `taped to the ${plain(item.def)}`, rides: true, from, to: s.t + 0.75, pace: around(s.t, 0.75, 0.2, 0.2, 0.2),
    look(t, dt, out) {
      middle(s.car, A);
      const f = tape.spot(item, t);
      if (f && t < s.t + 0.02) {
        back.subVectors(f.p, A).setY(0).normalize();
        at.copy(item.position).addScaledVector(back, 1.15 + item.def.size * 1.6); at.y += 0.5 + item.def.size * 0.8;
        out.pos.lerp(at, follow(dt, 16));
        gap.subVectors(out.pos, A);
      } else {
        // Let go of it, and float ahead of the car to watch it land.
        gap.lerp(at.copy(back).multiplyScalar(5.2).addScaledVector(UP, 2.3), follow(dt, 2.2));
        out.pos.addVectors(A, gap);
      }
      aim.lerp(A, follow(dt, 10));
      out.look.copy(aim);
      out.fov = 58;
      if (t < s.t - 0.12) out.focus = out.pos.distanceTo(item.position);
    },
  };
}

/** From behind the wheel: the thing comes down, and there is nowhere to go. */
function driver(s: Strike, tape: Tape, people: Eyes, out: Flight | undefined): Angle {
  const head = new Vector3(), face = new Quaternion(), held = new Quaternion(), dir = new Vector3();
  return {
    name: 'The driver', shows: 'seat', car: s.car, placed: 'hidden in the car', rides: true, from: Math.max(tape.first(s.t), s.t - 2.3), to: Math.min(s.t + 1.25, (out?.t ?? Infinity) + 0.35), pace: around(s.t, 0.85, 0.22, 0.5, 0.3), seat: s,
    look(t, dt, out) {
      const v = s.car, [x, y, z] = v.spec.seat;
      if (!people.eyes?.(v, head, face)) {
        // Eyes on the thing once it is on its way, on the road until then.
        // The head ducks with the roof when that caves in.
        v.deform(x, y + 0.73, z + 0.06, head);
        dir.copy(v.forward).addScaledVector(v.up, -0.04);
        const f = s.item && tape.spot(s.item, t);
        if (f && t < s.t + 0.1) {
          A.subVectors(f.p, head).normalize();
          dir.lerp(A, 0.6 * smooth((t - (s.t - 1.5)) / 0.5) * smooth((A.dot(v.forward) - 0.1) / 0.4)).normalize();
        }
        M.lookAt(head, B.addVectors(head, dir), v.up); face.setFromRotationMatrix(M);
      }
      // Heads whip round faster than a watcher can follow.
      if (dt <= 0) held.copy(face); else held.slerp(face, Math.min(1, dt * 11));
      out.pos.copy(head);
      out.look.set(0, 0, -1).applyQuaternion(held).multiplyScalar(6).add(head);
      out.up = (out.up ?? new Vector3()).set(0, 1, 0).applyQuaternion(held);
      // Attention narrows onto the thing in the last second, and is knocked wide open again.
      out.fov = 74 - 20 * smooth((t - s.t + 1.3) / 0.8) * (1 - smooth((t - s.t - 0.02) / 0.12));
    },
  };
}

/** Low at the edge of the road, as it comes past. */
function verge(s: Strike, tape: Tape): Angle {
  const spot = roadside(s.car, tape, s.t), aim = new Vector3();
  return {
    name: 'Roadside', shows: 'verge', car: s.car, placed: 'in the grass', from: Math.max(tape.first(s.t), s.t - 0.9), to: Math.min(tape.end, s.t + 2.9), pace: around(s.t, 0.9, 0.24, 0.12, 0.55),
    look(_t, dt, out) {
      middle(s.car, A);
      aim.lerp(A, follow(dt, 9));
      out.pos.copy(spot); out.look.copy(aim);
      out.fov = Math.max(20, Math.min(52, 620 / Math.max(8, spot.distanceTo(aim))));
    },
  };
}

/** Two cars meeting, from close by or from above. */
function impact(m: Smash, tape: Tape, high: boolean, sun: Vector3): Angle {
  const from = Math.max(tape.first(m.t), m.t - 1.0), reach = high ? 13 : 8.5, y = high ? 7.5 : 1.35;
  const angle = bestAngle(m.at, reach, [m.car, ...(m.other ? [m.other] : [])], [from, m.t, m.t + 0.8].map((t) => tape.cars(t)), sun, m.car.velocity);
  const aim = new Vector3(), base = m.at.clone();
  return {
    name: m.other ? 'Impact' : 'Into the barrier', shows: m.other ? 'smash' : 'wall', car: m.car, placed: high ? 'on a pole' : 'by the road', from, to: Math.min(tape.end, m.t + 2.1), pace: around(m.t, 0.95, 0.22, 0.12, 0.5),
    look(t, dt, out) {
      middle(m.car, A);
      if (m.other) A.lerp(middle(m.other, B), 0.5);
      // Hold the place where they meet, then go with them.
      A.lerp(base, 1 - smooth((t - m.t) / 0.5) * 0.85);
      aim.lerp(A, follow(dt, 6));
      const a = angle + (t - m.t) * 0.09, r = reach - 0.7 * smooth((t - from) / 3);
      out.pos.set(base.x + Math.sin(a) * r, Math.max(0, base.y - 0.8) + y, base.z + Math.cos(a) * r);
      out.look.copy(aim); out.fov = high ? 46 : 48;
    },
  };
}

/** From the passenger's side: the driver's face in profile, and what the airbag does to it. */
function airbag(b: Bang, tape: Tape, people: Eyes): Angle {
  const v = b.car, [x, y, z] = v.spec.seat, head = new Vector3(), face = new Quaternion(), aim = new Vector3(), side = new Vector3();
  return {
    name: 'Airbag', shows: 'bag', car: v, placed: 'on the dashboard', rides: true, beside: v, from: Math.max(tape.first(b.t), b.t - 0.25), to: Math.min(tape.end, b.t + 0.75),
    // Slowest while the face is in the bag, still slow while the glasses tumble away.
    pace: (t) => 0.3 - 0.255 * smooth((t - b.t + 0.1) / 0.09) + 0.035 * smooth((t - b.t - 0.07) / 0.05) + 0.22 * smooth((t - b.t - 0.24) / 0.25),
    look(t, dt, out) {
      if (!people.eyes?.(v, head, face)) v.deform(x, y + 0.72, z + 0.08, head);
      // Between the face and the bag, in the frame of the car. Follows a thrown head only a little.
      v.toLocal(head, A);
      A.x += (x - A.x) * 0.5; A.y += (y + 0.7 - A.y) * 0.5; A.z += (z + 0.1 - A.z) * 0.5;
      aim.lerp(A, follow(dt, 5));
      const push = 0.1 * smooth((t - b.t) / 0.4), s = Math.sign(x) || 1;
      v.deform(aim.x - s * (0.86 - push), aim.y - 0.07, aim.z + 0.04, out.pos); // from a little below, so a bent roof lifts the mirror out of view
      v.toWorld(aim.x, aim.y - 0.02, aim.z + 0.09, out.look);
      out.up = side.copy(v.up);
      out.fov = 32; out.focus = out.pos.distanceTo(head);
    },
  };
}

/** Beside someone who was thrown out of their car, all the way until they lie still. */
function flung(f: Flight, tape: Tape, people: Eyes, sun: Vector3): Angle {
  const landed = f.landed ?? f.t + 1, rest = f.rest ?? f.path[f.path.length - 1].t, body = new Vector3();
  const from = Math.max(tape.first(f.t - 0.5), f.t - 0.5), boxes = (t: number) => tape.boxes(t);
  let to = Math.min(tape.end, Math.max(rest, landed) + 0.9);
  const move = chase(f.path, from, to, landed, boxes, f.car, sun);
  // Nothing more to see once a car has come to a stop in front of them or rolled over them.
  to = Math.min(to, Math.max(landed + 0.6, lastSeen(f.path, move, landed, to, boxes) + 0.15));
  return {
    name: 'Thrown out', shows: 'flight', car: f.car, placed: 'on his drone', rides: true, from, to,
    // Slowest through the glass, slow in the air and as the ground comes up, quicker for the long slide.
    pace: (t) => 0.8 - 0.5 * smooth((t - f.t + 0.35) / 0.2) - 0.12 * smooth((t - f.t + 0.1) / 0.1) * (1 - smooth((t - f.t - 0.2) / 0.2)) + 0.45 * smooth((t - landed - 0.15) / 0.5),
    look(t, dt, out) {
      move(t, out);
      if (people.body?.(f.car, body, f.seat) && dt > 0) { A.subVectors(body, out.look); if (A.lengthSq() < 1) out.look.addScaledVector(A, 0.35); }
      out.fov = 44;
    },
  };
}

/** With someone whose clothes are on fire: catching it, running, and down on the road until it is out. `brief` skips most of the running. */
function ablaze(b: Burn, tape: Tape, people: Eyes, sun: Vector3, brief: boolean): Angle {
  const end = b.out ?? b.path[b.path.length - 1].t, down = b.down ?? end, body = new Vector3(), boxes = (t: number) => tape.boxes(t);
  const from = Math.max(tape.first(b.t - 0.7), brief ? down - 1.9 : b.t - 0.7), to = Math.min(tape.end, end + 0.9);
  const move = chase(b.path, from, to, down, boxes, b.car, sun);
  return {
    name: 'Stop, drop and roll', shows: 'fire', car: b.car, placed: 'on his drone', rides: true, from, to,
    // Slow as it catches and as they throw themselves down.
    pace: (t) => 1.05 - 0.6 * smooth((t - b.t + 0.4) / 0.3) * (1 - smooth((t - b.t - 0.7) / 0.6)) - 0.55 * smooth((t - down + 1.2) / 0.3) * (1 - smooth((t - down - 0.3) / 0.6)),
    look(t, dt, out) {
      move(t, out);
      if (people.body?.(b.car, body, b.seat) && dt > 0) { A.subVectors(body, out.look); if (A.lengthSq() < 1) out.look.addScaledVector(A, 0.35); }
      out.fov = 46;
    },
  };
}

/** People after the money, or trying to get out of their shoes: from close by, low, slowly going round them. */
function folly(a: Antic, tape: Tape, sun: Vector3): Angle {
  const money = a.kind === 'money', from = Math.max(tape.first(a.t), a.t - 0.9), to = Math.min(tape.end, a.to), reach = money ? 6 : 3.6;
  const angle = bestAngle(a.at, reach, [], [from, (from + to) / 2, to].map((t) => tape.cars(t)), sun, new Vector3());
  return {
    name: money ? 'Free money' : 'Sticky shoes', shows: money ? 'money' : 'shoes', car: a.car, placed: money ? 'inside a traffic cone' : 'stuck to the road', from, to, pace: () => 0.85,
    look(t, _dt, out) {
      const k = (t - from) / Math.max(0.1, to - from), q = angle + (k - 0.5) * 0.35, r = reach - 0.8 * smooth(k);
      out.pos.set(a.at.x + Math.sin(q) * r, a.at.y + (money ? 1.5 : 1.05), a.at.z + Math.cos(q) * r);
      out.look.copy(a.at); out.look.y += money ? 0.75 : 0.7; out.fov = 48;
    },
  };
}

/** A camera on the bumper, just above the road, looks at what the car drags along under it. */
function scrape(a: Antic, tape: Tape, sun: Vector3): Angle {
  const { car, item } = a, s = car.spec, aim = new Vector3(), side = car.forward.z * sun.x - car.forward.x * sun.z > 0 ? 1 : -1;
  return {
    name: 'Along for the ride', shows: 'drag', car, item, placed: 'stuck to the bumper', rides: true, from: Math.max(tape.first(a.t), a.t - 0.5), to: Math.min(tape.end, a.to), pace: around(a.t, 0.8, 0.3, 0.05, 0.3),
    look(t, dt, out) {
      const k = smooth((t - a.t) / 3);
      car.toWorld(side * (s.width / 2 + 1.5 - 0.3 * k), 0.62, s.length / 2 + 2.3 - 1.5 * k, out.pos);
      out.pos.y = Math.max(0.35, out.pos.y);
      car.toWorld(0, 0.45, s.length / 2 - 0.1, A);
      if (item && t > a.t && tape.spot(item, t)) A.lerp(item.position, 0.55);
      aim.lerp(A, follow(dt, 10)); out.look.copy(aim); out.fov = 56;
    },
  };
}

/** The angles worth showing, in order. */
export function planReplay(i: Incident, tape: Tape, people: Eyes, sun: Vector3): Angle[] {
  const { strike: s, smashes } = i, out: Angle[] = [];
  const antics = (i.antics ?? []).map((a) => (a.kind === 'drag' ? scrape : folly)(a, tape, sun));
  if (i.quiet) return antics.filter((a) => a.to - a.from > 0.6);
  // No ride down with a thing that had been lying there for a while.
  if (s.item && s.t - s.thrown < 5 && tape.spot(s.item, s.t - 0.1)) out.push(falling(s, tape));
  if (!s.car.spec.crewless) out.push(driver(s, tape, people, i.flights.find((f) => f.car === s.car && !f.seat)));
  out.push(verge(s, tape));
  const story = out.length;
  // One airbag is enough: the car that was hit if its bag fired, and rather someone with glasses to lose.
  const worth = (b: Bang) => (b.car === s.car ? 1.5 : 0) + (b.glasses ? 2 : 0) + (smashes.some((m) => m.car === b.car || m.other === b.car) ? 1 : 0) - (b.t - s.t) * 0.05;
  const bang = i.bangs.filter((b) => b.t < tape.end - 0.4).sort((a, b) => worth(b) - worth(a))[0];
  // It follows the smash that set it off.
  let due = !!bang;
  const after = bang ? smashes.filter((m) => m.t <= bang.t + 0.05).pop() : undefined;
  if (bang && !after) { out.push(airbag(bang, tape, people)); due = false; }
  smashes.forEach((m, k) => {
    out.push(impact(m, tape, k % 2 > 0, sun));
    if (due && m === after) { out.push(airbag(bang!, tape, people)); due = false; }
  });
  // The one the bottle was thrown at comes right after the throw, others at the end.
  const first = i.burns.find((b) => b.car === s.car);
  for (const b of i.burns) if (b === first) out.splice(story, 0, ablaze(b, tape, people, sun, false)); else out.push(ablaze(b, tape, people, sun, i.burns.length > 1));
  // Whoever was thrown out is always shown, and right after the first incident: it is rare, and few people
  // sit through every collision. Any others come among the collisions, in the order things happened.
  i.flights.forEach((f, n) => {
    const a = flung(f, tape, people, sun), k = out.reduce((n, q, j) => (j >= story && q.from <= f.t ? j : n), story - 1);
    out.splice(n && f.car !== s.car ? k + 1 : story, 0, a);
  });
  // What people got up to meanwhile comes right after the first incident, before anybody has skipped the rest.
  out.splice(story, 0, ...antics);
  return out.filter((a) => a.to - a.from > 0.6);
}

/** Runs the angles one after another. */
export class Replay {
  private n = -1;
  private t = 0;
  private fresh = true;
  /** Goes to the next angle at once. */
  skip(): void { if (this.angle) this.t = this.angle.to; }
  /** Which angle this is, from 1. */
  get number(): number { return this.n + 1; }
  readonly view: View = { pos: new Vector3(), look: new Vector3(), fov: 60 };
  /** Real seconds into the current angle. */
  clock = 0;
  private seed = 1 + Math.floor(Math.random() * 1e6);

  constructor(readonly angles: Angle[], private tape: Tape, private people: Eyes, private wipe: () => void) {}

  get angle(): Angle | null { return this.angles[this.n] ?? null; }
  get done(): boolean { return this.n >= this.angles.length; }

  /** Opens the next angle. */
  cut(ctx: GameContext): void {
    this.n++; this.clock = 0; this.fresh = true;
    this.wipe();
    const a = this.angle;
    this.people.pointOfView = a?.seat?.car ?? null;
    this.people.vacant = a?.beside ?? null;
    if (!a) return;
    this.t = a.from;
    this.tape.seek(ctx, a.from);
  }

  /** Moves the recording on. Returns the game seconds shown. */
  step(ctx: GameContext, dt: number): number {
    if (this.n < 0 || (this.angle && this.t >= this.angle.to)) this.cut(ctx);
    const a = this.angle;
    if (!a) return 0;
    const pace = a.pace(this.t), go = Math.min(a.to - this.t, dt * pace), seat = a.seat;
    ctx.timeScale = pace;
    // In the seat we hear our own driver, whose cries are played again below, and whoever sits with them.
    this.tape.play(ctx, this.t + go, false, seat && ((c) => c.kind === 'voice' && (c.data as GameEvents['voice']).vehicle === seat.car && !(c.data as GameEvents['voice']).seat));
    if (seat) this.cry(ctx, seat, this.t, this.t + go);
    this.t += go; this.clock += dt;
    return go;
  }

  /** The driver sees it, babbles louder and louder, and screams as it lands. */
  private cry(ctx: GameContext, s: Strike, was: number, now: number): void {
    // The cry begins when the eyes find it.
    const sees = Math.max(this.angle!.from + 0.15, this.tape.when('driverReacted', s.t - 1.8, s.t - 0.4, (e) => e.vehicle === s.car && e.kind === 'notice') ?? s.t - 1.2), groans = s.t + 0.3;
    const say = (kind: GameEvents['voice']['kind'], seconds: number) => {
      s.car.toWorld(s.car.spec.seat[0], s.car.spec.seat[1] + 0.73, s.car.spec.seat[2], A);
      this.tape.say({ kind, position: A.clone(), pitch: this.tape.pitchOf(s.car) ?? 160, seconds, seed: this.seed, vehicle: s.car });
    };
    if (was <= sees && now > sees) say('panic', s.t - sees);
    if (was <= groans && now > groans) say('groan', 0.9);
  }

  /** Points the view for the frame that was just put back. Call after `step`. */
  aim(dt: number): View {
    const v = this.view;
    v.up = v.focus = undefined;
    this.angle?.look(this.t, this.fresh ? 0 : dt, v);
    this.fresh = false;
    return v;
  }
}
