import { Matrix4, Quaternion, Vector3 } from 'three';
import type { GameContext } from '../core/context';
import { paneAt } from '../vehicles/bend';
import type { VehicleSpec } from '../vehicles/spec';
import { Glass, type GlassPane, type Vehicle } from '../vehicles/vehicle';
import type { ItemDef } from './catalog';
import type { Item } from './item';

/** Newtons with which a windscreen holds back something as wide as a bowling ball. Wider things have more glass to tear. */
const TEARS = 9000;
/** Side and rear windows burst into dice and hold back next to nothing. */
const BURSTS = 900;
/** Below this speed a thing bounces off the glass, m/s. */
const KNOCK = 5;
/** What gets through glass goes on no faster than this, unless it is very heavy, m/s. */
const CALM = 11;
/** What gives way in a cabin, newtons: padding, a person's lap, sheet metal. */
const PADDING = 11000, LAP = 6000, METAL = 60000;
/** Something lying in a car flies on when the car loses this much speed at once, m/s. */
const JOLT = 5.5;
/** Cars slower than this no longer hold a light thing against the glass, m/s. */
const WIND = 8;

type How = 'enter' | 'inside' | 'held' | 'cling' | 'leave';
/** Something soft or hard in the cabin: its middle and half its size. `seat` is set for a person. */
interface Box { x: number; y: number; z: number; hx: number; hy: number; hz: number; most: number; seat?: number }
/** The inside of a car as things that fly about in it meet it, in the car's frame. */
interface Room { boxes: Box[]; floor: number; roof: number; side: number; belt: number; back: number; front: number }

/** A thing in or on a car. */
export interface Guest {
  item: Item; car: Vehicle; how: How; pane: GlassPane;
  /** Seconds in this state, seconds nearly still, and metres torn so far. */
  age: number; still: number; torn: number;
  /** What holds it back on its way through the glass, newtons, and for how many metres. */
  drag: number; deep: number;
  /** Where it sits once the car carries it, in the car's frame. */
  at: Vector3; turn: Quaternion;
  /** Where something that clings first touched, and how long it stays. */
  from: { at: Vector3; turn: Quaternion } | null; stays: number;
  /** Everybody in the car. */
  people: Box[];
  /** The hardest knock of this step, and how many of its corners touched something in the last substep. */
  knock: { impulse: number; speed: number; seat: number }; touching: number; quiet: number;
  /** The window it is leaving by. */
  out: GlassPane | null;
  /** It sits in the glass, not in the cabin. */
  stuck: boolean;
  /** Has landed on somebody. */
  met: boolean;
}
/** How a car with guests moves: its pose at the start of the step, its middle then, how it turns, and its speed over the last tenth of a second. */
interface Motion { matrix: Matrix4; middle: Float64Array; spin: Vector3; past: number[]; fresh: boolean }

const rooms = new Map<string, Room>();
function roomOf(s: VehicleSpec): Room {
  let r = rooms.get(s.id);
  if (r) return r;
  const [sx, sy, sz] = s.seat, floor = s.floorY ?? 0.24, bench = s.id === 'sedan' || s.id === 'suv', dash = Math.min(s.beltY - 0.02, sy + 0.47), edge = sz + 0.62;
  const box = (x: number, y: number, z: number, hx: number, hy: number, hz: number, most = PADDING): Box => ({ x, y, z, hx, hy, hz, most });
  const boxes = [
    box(0, (dash + floor + 0.25) / 2, (edge + s.cowl + 0.2) / 2, s.width / 2, (dash - floor - 0.25) / 2, Math.max(0.1, (s.cowl + 0.2 - edge) / 2), PADDING * 2),
    ...[sx, -sx].flatMap((x) => [box(x, sy - 0.05, sz + 0.03, 0.25, 0.08, 0.28), box(x, sy + 0.35, sz - 0.34, 0.23, 0.37, 0.08)]),
  ];
  // The rear bench, and in a sedan the shelf below the rear window.
  if (bench) boxes.push(box(0, (floor + sy + 0.03) / 2, sz - 0.83, 0.64, (sy + 0.03 - floor) / 2, 0.28), box(0, sy + 0.27, sz - 1.2, 0.62, 0.36, 0.09, PADDING * 1.6));
  if (s.id === 'sedan') boxes.push(box(0, s.beltY - 0.05, (sz - 1.28 + s.deck) / 2, s.width / 2, 0.05, (sz - 1.28 - s.deck) / 2));
  r = { boxes, floor, roof: s.height - 0.08, side: s.width / 2 - 0.1, belt: s.beltY, back: bench ? -s.length / 2 + 0.3 : Math.max(s.deck + 0.12, sz - 2.6), front: s.cowl - 0.08 };
  rooms.set(s.id, r);
  return r;
}

const P = new Vector3(), V = new Vector3(), N = new Vector3(), L = new Vector3(), R = new Vector3(), A = new Vector3(), B = new Vector3(), J = new Vector3(), Q = new Quaternion(), M = new Matrix4(), C = new Float64Array(6), D = new Float64Array(6);
const FULL = new Vector3(1, 1, 1);

/** Which way a window looks, in the car's frame, and a point `on` it. */
function outward(s: VehicleSpec, pane: GlassPane, out: Vector3, on: Vector3): void {
  if (pane === 'windshield') { out.set(0, s.cowl - s.roofFront, s.height - s.cowlY); on.set(0, s.cowlY, s.cowl); }
  else if (pane === 'rear') { out.set(0, s.roofRear - s.deck, -(s.height - s.deckY)); on.set(0, s.deckY, s.deck); }
  else { out.set(pane === 'left' ? 1 : -1, 0.3, 0); on.set(out.x * (s.width / 2 - 0.08), s.beltY, 0); }
  out.normalize();
}

/** Goes through a window or gets stuck in it, instead of bursting on it, bouncing off or crushing the car. */
export const boards = (d: ItemDef): boolean => d.mass > 1.2 && d.mass <= 90 && d.sharpness > 0.25 && d.size < 0.4 && d.mass * d.size < 14
  && !(d.air || d.petrol || d.hull || d.spikes || d.round || d.rollers || d.level || d.tether || d.trick === 'jet') && (!d.spill || d.spill.kind === 'water' || d.spill.kind === 'foam');

/** Full of something, and thin enough to burst on a windscreen. */
const splashes = (d: ItemDef): boolean => !!d.breakAt && !d.petrol && (d.spill?.kind === 'paint' || d.spill?.kind === 'juice' || d.spill?.kind === 'powder');
/** Mass times speed from which such a thing breaks the glass, kg m/s. */
const SOAKS = 90;

/**
 * What goes through the glass of a car. A thing tears its way in and either stays stuck in the windscreen or flies about
 * in the cabin until it lies still. From then on the car simply carries it, which costs nothing, and only a hard crash
 * gets it loose again. It never goes through a person: whoever sits in its way, the glass in front of them holds.
 * Light, flat things cling to a windscreen for as long as the wind presses them on. Runs without a screen, as part of `Tricks`.
 */
export class Boarding {
  readonly guests: Guest[] = [];
  /** The places in a car where somebody sits. The game hands it over; without it there is only the driver. */
  seated: (v: Vehicle) => readonly { index: number; seat: readonly [number, number, number] }[] = (v) => [{ index: 0, seat: v.spec.seat }];
  private cars = new Map<Vehicle, Motion>();

  init(ctx: GameContext): void {
    ctx.events.on('itemHitVehicle', (e) => this.strike(ctx, e.item, e.vehicle, e.point, e.speed));
  }

  /** A thing meets a car. If it meets glass, hard enough, it does not bounce but goes on. */
  private strike(ctx: GameContext, item: Item, car: Vehicle, point: Vector3, speed: number): void {
    const d = item.def, s = car.spec;
    if (item.aboard || item.spent || speed < KNOCK || s.crewless || car.driven || this.guests.filter((g) => g.car === car).length > 3) return;
    car.toLocal(point, L);
    if (d.clings) { if (L.z > s.roofFront - 0.5 && L.y > s.beltY - 0.3 && car.speed > WIND + 3) this.cling(ctx, item, car); return; }
    const whole = boards(d), pane = whole || splashes(d) ? paneAt(car, L) : null;
    if (!pane || !((s.panes ?? 15) & Glass[pane])) return;
    // How it came, before it bounced off.
    V.copy(item.velocity).sub(car.velocity);
    const fast = V.length();
    R.copy(V).applyMatrix4(M.copy(car.matrix).setPosition(0, 0, 0).transpose());
    outward(s, pane, N, P);
    if (R.dot(N) > -KNOCK) return;
    // It bursts on the glass, takes the glass with it, and those behind it get what was inside: see `daub()`.
    if (!whole) { if (d.mass * fast > SOAKS) this.shatter(ctx, car, pane, point, L, d.size * 1.1); return; }
    const people = this.people(car), way = A.copy(R).divideScalar(fast), long = Math.max(...d.spheres.map(([x, y, z, r]) => Math.hypot(x, y, z) + r));
    L.addScaledVector(N, d.size * 0.6);
    let deep = 2 * d.size + 0.08, drag = pane === 'windshield' ? TEARS * (d.size / 0.11) : BURSTS;
    const energy = 0.5 * d.mass * fast * fast;
    for (const b of people) {
      const x = b.x - L.x, y = b.y - L.y, z = b.z - L.z, t = x * way.x + y * way.y + z * way.z;
      if (t < 0 || Math.hypot(x - way.x * t, (y - way.y * t) * 0.6, z - way.z * t) > 0.25 + d.size) continue;
      const room = Math.max(0.05 + d.size * 0.5, Math.min(d.size * 1.5, t - 0.25 - long * 0.7));
      if (energy / room > drag) { drag = energy / room; deep = Infinity; }
    }
    // Most of what gets through has lost its speed to the glass and stays in front. An anvil does not care.
    if (deep < Infinity && d.mass < 40) drag = Math.max(drag, (energy - 0.5 * d.mass * CALM * CALM) / deep);
    // It goes on as fast as it came. What the bounce has given to the car is taken back, and comes again as it tears in.
    const { body } = item, v = item.velocity, e = M.makeRotationFromQuaternion(item.object.quaternion).elements, r = ctx.random;
    body.centre(C);
    car.body.applyImpulseAt(point.x, point.y, point.z, (C[3] - v.x) * d.mass, (C[4] - v.y) * d.mass, (C[5] - v.z) * d.mass, 1.4);
    car.toWorld(L.x, L.y, L.z, B);
    body.setPose([e[0], e[1], e[2], e[4], e[5], e[6], e[8], e[9], e[10]], B.x, B.y, B.z, v.x, v.y, v.z, (r() - 0.5) * 6, (r() - 0.5) * 6, (r() - 0.5) * 6);
    item.sync();
    this.shatter(ctx, car, pane, point, L, d.size * (deep === Infinity ? 0.75 : 0.95));
    const g = this.add(item, car, 'enter', pane, people);
    g.drag = drag; g.deep = deep;
    this.loose(ctx, g, 'enter');
  }

  private add(item: Item, car: Vehicle, how: How, pane: GlassPane, people: Box[]): Guest {
    const g: Guest = {
      item, car, how, pane, people, age: 0, still: 0, torn: 0, drag: 0, deep: 0, at: new Vector3(), turn: new Quaternion(), from: null, stays: 0,
      knock: { impulse: 0, speed: 0, seat: -1 }, touching: 1, quiet: 0, out: null, stuck: false, met: false,
    };
    item.aboard = car; item.airborne = false; item.body.spares = car.body;
    this.guests.push(g);
    if (!this.cars.has(car)) this.mark(car, 0);
    return g;
  }

  /** Chest and head of everybody inside. */
  private people(car: Vehicle): Box[] {
    return this.seated(car).map(({ index, seat: [x, y, z] }) => ({ x, y: y + 0.44, z: z - 0.02, hx: 0.2, hy: 0.4, hz: 0.16, most: LAP, seat: index }));
  }

  private shatter(ctx: GameContext, car: Vehicle, pane: GlassPane, point: Vector3, at: Vector3, hole: number): void {
    if (pane === 'windshield') { car.glassHit.copy(at); car.glassHole = hole; }
    if (car.brokenGlass & Glass[pane]) return;
    car.brokenGlass |= Glass[pane];
    ctx.events.emit('glassBroke', { vehicle: car, pane, point });
  }

  /** Lets it move by itself, against what is in the car. */
  private loose(ctx: GameContext, g: Guest, how: How): void {
    const { body } = g.item;
    if (body.removed) { body.removed = false; ctx.physics.add(body); }
    body.mode = 'soft'; body.wake();
    g.how = how; g.age = g.still = 0; g.out = null; g.stuck = false;
    if (!g.item.def.air) body.applyForces = (h) => this.force(g, h);
  }

  /** The car carries it from now on, just as it lies. */
  private hold(ctx: GameContext, g: Guest): void {
    const { item } = g;
    this.place(g, item.position, item.object.quaternion);
    g.stuck = g.how === 'enter'; g.how = 'held'; g.age = 0;
    ctx.physics.remove(item.body);
  }

  /** Writes a pose down as one in the undamaged car. */
  private place(g: Guest, p: Vector3, q: Quaternion): void {
    const { car } = g;
    car.toLocal(p, g.at);
    // Where the frame is bent, that place has moved.
    car.deform(g.at.x, g.at.y, g.at.z, A); car.toLocal(A, B); g.at.multiplyScalar(2).sub(B);
    g.turn.copy(Q.setFromRotationMatrix(car.matrix).invert()).multiply(q);
  }

  /** Something flat and light that the wind lays across the windscreen. */
  private cling(ctx: GameContext, item: Item, car: Vehicle): void {
    const s = car.spec, g = this.add(item, car, 'cling', 'windshield', []);
    this.place(g, item.position, item.object.quaternion);
    g.from = { at: g.at.clone(), turn: g.turn.clone() };
    outward(s, 'windshield', N, P);
    g.at.set(Math.max(-0.15, Math.min(0.15, g.from.at.x)), s.cowlY + (s.height - s.cowlY) * 0.45, s.cowl + (s.roofFront - s.cowl) * 0.45).addScaledVector(N, 0.07);
    // Its long side lies across the glass, its face either way, never quite straight.
    A.set(0, 1, 0).applyQuaternion(g.turn); const side = A.x < 0 ? -1 : 1, tilt = (ctx.random() - 0.5) * 0.5;
    A.set(side * Math.cos(tilt), 0, 0).addScaledVector(B.set(0, s.height - s.cowlY, s.roofFront - s.cowl).normalize(), Math.sin(tilt));
    g.turn.setFromRotationMatrix(M.makeBasis(V.crossVectors(A, N), A, N));
    g.stays = 4 + 4 * ctx.random();
    ctx.physics.remove(item.body);
    this.tell(ctx, g, 'clings');
  }

  private tell(ctx: GameContext, g: Guest, how: 'stuck' | 'inside' | 'lap' | 'clings' | 'through', seat?: number): void {
    ctx.events.emit('itemBoarded', { item: g.item, vehicle: g.car, how, pane: g.out ?? g.pane, point: g.item.position, seat });
  }

  /** Every substep, while it moves about by itself. */
  private force(g: Guest, h: number): void {
    const was = this.cars.get(g.car);
    if (g.how === 'leave' || !was?.fresh) return;
    const { item: { body, def }, car } = g, { x, v, n, radius } = body, e = was.matrix.elements, w = was.spin;
    // The car's place is known once a step. In between, its middle tells how far it has got.
    car.body.centre(C);
    const mx = C[0], my = C[1], mz = C[2], ox = e[12] + mx - was.middle[0], oy = e[13] + my - was.middle[1], oz = e[14] + mz - was.middle[2];
    J.set(0, 0, 0);
    if (g.how === 'enter') {
      body.centre(D);
      const rx = D[0] - mx, ry = D[1] - my, rz = D[2] - mz;
      const ux = D[3] - C[3] - w.y * rz + w.z * ry, uy = D[4] - C[4] - w.z * rx + w.x * rz, uz = D[5] - C[5] - w.x * ry + w.y * rx, u = Math.hypot(ux, uy, uz) || 1e-6;
      const dv = Math.min(u, (g.drag * h) / def.mass), k = dv / u, calm = 1 - 8 * h;
      for (let i = 0; i < n * 3; i += 3) {
        v[i] = D[3] + (v[i] - D[3]) * calm - ux * k; v[i + 1] = D[4] + (v[i + 1] - D[4]) * calm - uy * k; v[i + 2] = D[5] + (v[i + 2] - D[5]) * calm - uz * k;
      }
      g.torn += u * h;
      car.body.applyImpulseAt(D[0], D[1], D[2], ux * k * def.mass, uy * k * def.mass, uz * k * def.mass, 1.2);
      if (u - dv < 0.4) g.still = 1; else if (g.torn > g.deep) { g.how = 'inside'; g.age = 0; }
      return;
    }
    const room = roomOf(car.spec), s = car.spec, m = def.mass / n, share = Math.max(1, (0.45 * n) / g.touching), f = Math.min(1, def.friction + 0.35);
    let count = 0, sum = 0, px = 0, py = 0, pz = 0, seat = -1, quick = 0;
    for (let i = 0; i < n; i++) {
      const k = i * 3, r = radius[i], gx = x[k] - ox, gy = x[k + 1] - oy, gz = x[k + 2] - oz;
      const lx = gx * e[0] + gy * e[1] + gz * e[2], ly = gx * e[4] + gy * e[5] + gz * e[6], lz = gx * e[8] + gy * e[9] + gz * e[10];
      const bx = x[k] - mx, by = x[k + 1] - my, bz = x[k + 2] - mz, cx = C[3] + w.y * bz - w.z * by, cy = C[4] + w.z * bx - w.x * bz, cz = C[5] + w.x * by - w.y * bx;
      const meet = (nx: number, ny: number, nz: number, pen: number, most: number, who = -1, pane: GlassPane | null = null) => {
        const ax = nx * e[0] + ny * e[4] + nz * e[8], ay = nx * e[1] + ny * e[5] + nz * e[9], az = nx * e[2] + ny * e[6] + nz * e[10];
        let ux = v[k] - cx, uy = v[k + 1] - cy, uz = v[k + 2] - cz;
        const vn = ux * ax + uy * ay + uz * az;
        // Glass gives way to anything that comes fast enough, broken glass to anything.
        if (pane && (s.panes ?? 15) & Glass[pane] && vn < (car.brokenGlass & Glass[pane] ? -2.5 : -KNOCK * 1.2)) { g.out = pane; return; }
        const need = Math.min(1.2, Math.max(0, pen - 0.004) * 25) - vn;
        if (need <= 0) return;
        const dv = Math.min(need * share, (most * h) / m / 2);
        ux -= vn * ax; uy -= vn * ay; uz -= vn * az;
        const t = Math.hypot(ux, uy, uz), rub = t > 1e-6 ? Math.min(0.5, (f * dv) / t) : 0;
        const ix = ax * dv - ux * rub, iy = ay * dv - uy * rub, iz = az * dv - uz * rub;
        v[k] += ix; v[k + 1] += iy; v[k + 2] += iz;
        J.x -= ix * m; J.y -= iy * m; J.z -= iz * m; count++; sum += dv * m; px += x[k] * dv * m; py += x[k + 1] * dv * m; pz += x[k + 2] * dv * m;
        if (-vn > quick) quick = -vn;
        if (who >= 0) seat = who;
      };
      for (let l = 0; l < 2; l++) for (const b of l ? g.people : room.boxes) {
        const dx = lx - b.x, dy = ly - b.y, dz = lz - b.z, qx = Math.abs(dx) - b.hx, qy = Math.abs(dy) - b.hy, qz = Math.abs(dz) - b.hz;
        if (qx > r || qy > r || qz > r) continue;
        const ax = Math.max(0, qx), ay = Math.max(0, qy), az = Math.max(0, qz), far = Math.hypot(ax, ay, az);
        if (far > r) continue;
        if (far > 1e-6) meet((ax / far) * Math.sign(dx), (ay / far) * Math.sign(dy), (az / far) * Math.sign(dz), r - far, b.most, b.seat);
        else if (qy >= qx && qy >= qz) meet(0, Math.sign(dy) || 1, 0, r - qy, b.most, b.seat); else if (qx > qz) meet(Math.sign(dx) || 1, 0, 0, r - qx, b.most, b.seat); else meet(0, 0, Math.sign(dz) || 1, r - qz, b.most, b.seat);
      }
      if (ly < room.floor + r) meet(0, 1, 0, room.floor + r - ly, METAL);
      if (ly > room.roof - r && lz < s.roofFront) meet(0, -1, 0, ly + r - room.roof, METAL);
      if (lz < room.back + r) meet(0, 0, 1, room.back + r - lz, METAL);
      const lean = Math.max(0, ly - room.belt) * 0.35, beside = Math.abs(lx) + r - room.side + lean, glass = ly > room.belt + 0.04 && ly < room.roof - 0.06 && lz > s.sideGlassEnd && lz < s.cowl - 0.35;
      if (beside > 0) meet(-Math.sign(lx), 0, 0, beside, METAL, -1, glass ? (lx > 0 ? 'left' : 'right') : null);
      if (ly < s.cowlY) { if (lz > room.front - r) meet(0, 0, -1, lz + r - room.front, METAL); } else {
        outward(s, 'windshield', N, P);
        const past = (ly - P.y) * N.y + (lz - P.z) * N.z + r;
        if (past > 0) meet(0, -N.y, -N.z, past, METAL, -1, 'windshield');
      }
      if (ly > s.deckY) {
        outward(s, 'rear', N, P);
        const past = (ly - P.y) * N.y + (lz - P.z) * N.z + r;
        if (past > 0) meet(0, -N.y, -N.z, past, METAL, -1, 'rear');
      }
    }
    if (g.out) { g.how = 'leave'; return; }
    g.touching = Math.max(1, count);
    if (!count) return;
    car.body.applyImpulseAt(px / sum, py / sum, pz / sum, J.x, J.y, J.z, 1);
    g.knock.impulse += sum;
    if (quick > g.knock.speed) g.knock.speed = quick;
    if (seat >= 0) g.knock.seat = seat;
  }

  /** Remembers how a car moves, for the next step. */
  private mark(car: Vehicle, dt: number): void {
    let m = this.cars.get(car);
    if (!m) this.cars.set(car, (m = { matrix: car.matrix.clone(), middle: new Float64Array(6), spin: new Vector3(), past: [], fresh: false }));
    const a = m.matrix.elements, b = car.matrix.elements;
    if (dt && m.fresh) {
      // Half of what is skew in the change of its axes over a step is how fast it turns.
      const t = (i: number, j: number) => b[i] * a[j] + b[i + 4] * a[j + 4] + b[i + 8] * a[j + 8];
      m.spin.set(t(2, 1) - t(1, 2), t(0, 2) - t(2, 0), t(1, 0) - t(0, 1)).multiplyScalar(0.5 / dt);
    }
    m.matrix.copy(car.matrix); car.body.centre(m.middle); m.fresh = true;
    const n = dt ? Math.max(1, Math.round(0.1 / dt)) : 1;
    m.past.push(car.velocity.x, car.velocity.y, car.velocity.z);
    while (m.past.length > (n + 1) * 3) m.past.splice(0, 3);
  }

  postStep(ctx: GameContext, dt: number): void {
    if (!this.guests.length) { if (this.cars.size) this.cars.clear(); return; }
    for (const car of new Set(this.guests.map((g) => g.car))) this.mark(car, dt);
    for (const car of this.cars.keys()) if (!this.guests.some((g) => g.car === car)) { car.veil = 0; this.cars.delete(car); }
    for (const g of [...this.guests]) {
      g.age += dt; g.quiet -= dt;
      if (!ctx.items.includes(g.item)) this.forget(g);
      else if (!ctx.vehicles.includes(g.car)) { this.forget(g); const i = ctx.items.indexOf(g.item); ctx.items.splice(i, 1); ctx.physics.remove(g.item.body); ctx.scene.remove(g.item.object); }
      else this.move(ctx, g, dt);
    }
    for (const car of this.cars.keys()) car.veil = 0;
    for (const g of this.guests) if ((g.stuck || g.how === 'enter' || g.how === 'cling') && g.pane === 'windshield') {
      // In front of the driver's eyes it hides as much as a splash of its size would.
      const s = g.car.spec, near = Math.max(0, 1 - Math.max(0, Math.abs(g.at.x - s.seat[0] * 0.7) - g.item.def.size) / 0.45);
      g.car.veil += g.how === 'cling' ? 0.9 : near * (g.item.def.size + 0.08) ** 2 * 9;
    }
  }

  private move(ctx: GameContext, g: Guest, dt: number): void {
    const { item, car } = g, was = this.cars.get(car)!, p = was.past, v = car.velocity, jolt = Math.hypot(p[0] - v.x, p[1] - v.y, p[2] - v.z);
    switch (g.how) {
      case 'enter':
        this.place(g, item.position, item.object.quaternion);
        if (g.still) { this.hold(ctx, g); this.tell(ctx, g, 'stuck'); }
        break;
      case 'inside': {
        const { impulse, speed, seat } = g.knock;
        if (impulse / item.def.mass > 1.5 && speed > 2 && g.quiet <= 0) {
          g.quiet = 0.12;
          ctx.events.emit('itemHitVehicle', { item, vehicle: car, point: item.position, normal: A.set(0, 1, 0), impulse, speed });
          if (seat >= 0 && !g.met) { g.met = true; this.tell(ctx, g, 'lap', seat); }
        }
        g.knock.impulse = g.knock.speed = 0; g.knock.seat = -1;
        A.subVectors(item.velocity, v);
        g.still = A.length() < 0.5 ? g.still + dt : 0;
        if (g.still > 0.3 || g.age > 5) { this.hold(ctx, g); this.tell(ctx, g, 'inside'); }
        break;
      }
      case 'leave':
        if (g.out) {
          car.toLocal(item.position, L);
          this.shatter(ctx, car, g.out, item.position, L, item.def.size);
          this.tell(ctx, g, 'through'); g.pane = g.out; g.out = null; g.age = 0;
        }
        // Clear of the car, it is an ordinary thing again.
        if (g.age > 0.45) this.forget(g);
        break;
      case 'held':
        if (jolt > JOLT && g.age > 0.5) { this.fling(ctx, g, p); break; }
        if (car.body.mode !== 'asleep' || g.age < 0.1) this.carry(g, g.at, g.turn);
        break;
      case 'cling': {
        const k = Math.min(1, g.age / 0.16), f = g.from!;
        if ((car.speed < WIND && g.age > 0.8) || g.age > g.stays || jolt > JOLT) { this.release(ctx, g); break; }
        // The wind makes it flutter.
        const flutter = 0.025 * Math.sin(g.age * 41) * Math.min(1, car.speed / 25);
        this.carry(g, B.lerpVectors(f.at, g.at, k), Q.slerpQuaternions(f.turn, g.turn, k).multiply(new Quaternion(flutter, flutter * 0.6, 0, 1).normalize()).clone());
        break;
      }
    }
  }

  /** Puts it where it belongs in the car as that now is, bent or not. */
  private carry(g: Guest, at: Vector3, turn: Quaternion): void {
    const { item, car } = g, v = car.velocity;
    car.deform(at.x, at.y, at.z, P);
    const e = M.compose(P, new Quaternion().setFromRotationMatrix(car.matrix).multiply(turn), FULL).elements;
    item.body.setPose([e[0], e[1], e[2], e[4], e[5], e[6], e[8], e[9], e[10]], P.x, P.y, P.z, v.x, v.y, v.z, 0, 0, 0);
    item.sync();
  }

  /** The car stops dead, the thing in it does not. */
  private fling(ctx: GameContext, g: Guest, past: number[]): void {
    const { item, car } = g, { body } = item, way = A.set(past[0] - car.velocity.x, past[1] - car.velocity.y, past[2] - car.velocity.z).multiplyScalar(0.75);
    this.carry(g, g.at, g.turn);
    outward(car.spec, g.pane, N, P);
    // What sticks in the glass comes out by it when it is thrown that way.
    const out = car.toLocal(item.position, L).sub(P).dot(N) > -0.35 && N.transformDirection(car.matrix).dot(way) > 1;
    this.loose(ctx, g, out ? 'leave' : 'inside');
    for (let i = 0; i < body.v.length; i += 3) { body.v[i] += way.x; body.v[i + 1] += way.y; body.v[i + 2] += way.z; }
    item.sync();
  }

  /** The wind takes it off the glass and over the roof. */
  private release(ctx: GameContext, g: Guest): void {
    const { body } = g.item, r = ctx.random, up = 2 + 0.15 * g.car.speed;
    this.loose(ctx, g, 'leave');
    outward(g.car.spec, 'windshield', N, P); N.transformDirection(g.car.matrix);
    for (let i = 0; i < body.v.length; i += 3) { body.v[i] += N.x * 1.5 + (r() - 0.5) * 2; body.v[i + 1] += up + (r() - 0.5) * 2; body.v[i + 2] += N.z * 1.5 + (r() - 0.5) * 2; }
    g.item.sync();
  }

  private forget(g: Guest): void {
    const { item } = g;
    this.guests.splice(this.guests.indexOf(g), 1);
    item.aboard = null; item.body.spares = null;
    if (!item.def.air) item.body.applyForces = undefined;
  }

  clear(): void { for (const g of [...this.guests]) this.forget(g); for (const car of this.cars.keys()) car.veil = 0; this.cars.clear(); }
}
