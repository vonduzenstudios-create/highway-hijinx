import { Vector3 } from 'three';
import type { GameContext } from '../core/context';
import { anchor, type Anchor } from '../physics/joint';
import type { Vehicle } from '../vehicles/vehicle';
import { BRIDGE } from '../world/road';
import type { Item } from './item';

/** What ties a thing to the bridge. */
export interface Tether {
  kind: 'chain' | 'bungee';
  /** Metres from the edge of the bridge to where it is tied on, before anything stretches. */
  length: number;
  /** Where it is tied on, in the frame of the model. */
  eye: [number, number, number];
  /** Newtons for each metre of stretch. A chain does not stretch. */
  stiff?: number;
  /** Newtons at which it tears. */
  most: number;
}

/** One chain or cord. */
export interface Line {
  item: Item; tie: Tether;
  /** Where it leaves the bridge, and its other end. */
  pin: Vector3; end: Vector3;
  /** What it pulls at: the thing itself, or the car that is on the hook. */
  spot: Anchor; car: Vehicle | null;
  /** Place on the car, in its own frame, where the hook sits. */
  at: Vector3;
  /** How hard it pulls right now, newtons, and the hardest jerk of this step, as a change of speed. */
  force: number; jerk: number;
  snapped: boolean;
  /** The driver knows by now. */
  told: boolean;
  /** Seconds since it tore, and until the next jerk is worth telling. */
  loose: number; quiet: number;
  /** What the car did in each substep before. */
  was?: (h: number) => void;
}
/** What there is to draw of a line. */
export interface LineFrame { kind: 'chain' | 'bungee'; pin: Vector3; end: Vector3; length: number; loose: number }

/** What a cord gives back on the way home, of what it took. The rest turns into heat. */
const GIVES_BACK = 0.7;
/** Nodes this near to the hook take its pull, metres. */
const GRIP = 0.95;
/** Pull from which the car it hangs on counts as wrecked, newtons. */
const YANK = 14000;
const E = [0, 0, 0], U = [0, 0, 0], N = [0, 0, 0], C = new Float64Array(6), L = new Vector3();

/** Pulls at an anchor along N with `j` newton seconds. */
function tug({ body, nodes, weights }: Anchor, j: number): void {
  for (let i = 0; i < nodes.length; i++) { const k = nodes[i] * 3, f = j * weights[i] * body.invMass[nodes[i]]; body.v[k] -= N[0] * f; body.v[k + 1] -= N[1] * f; body.v[k + 2] -= N[2] * f; }
}

/**
 * Things tied to the bridge: a wrecking ball that swings through the traffic on its chain, and a bungee cord with a hook that
 * catches a car, stretches, and brings it back. Runs without a screen, as part of `Tricks`; `Ropes` in `src/fx` draws the lines.
 */
export class Tethers {
  readonly lines: Line[] = [];
  private shown: LineFrame[] | null = null;

  init(ctx: GameContext): void {
    ctx.events.on('itemThrown', ({ item }) => { if (item.def.tether) this.tie(item, item.def.tether); });
    ctx.events.on('itemHitVehicle', ({ item, vehicle, point, speed }) => {
      const l = item.def.tether?.kind === 'bungee' && speed > 3 ? this.lines.find((q) => q.item === item) : undefined;
      if (l && !l.car && !l.snapped) this.hook(ctx, l, vehicle, point);
    });
  }

  private tie(item: Item, tie: Tether): void {
    const { body } = item, side = Math.sign(item.position.z) || -1, [x, y, z] = tie.eye;
    const l: Line = {
      item, tie, pin: new Vector3(item.position.x, BRIDGE.under + 0.35, side * (BRIDGE.halfWidth + 0.24)), end: item.toWorld(new Vector3(x, y, z)), spot: anchor(body, Array.from({ length: body.n }, (_, i) => i), x, y, z),
      car: null, at: new Vector3(), force: 0, jerk: 0, snapped: false, told: false, loose: 0, quiet: 0,
    };
    // Solid through and through or not, this is how hard it is to turn.
    const turn = item.def.spheres.reduce((s, q) => s + q[0] * q[0] + q[1] * q[1] + q[2] * q[2], 0) * (item.def.mass / body.n) * (2 / 3);
    body.applyForces = (h) => this.pull(l, h, turn);
    item.full = false; this.lines.push(l);
  }

  /** The hook has caught something. From here on the car carries it, and the cord pulls at the car. */
  private hook(ctx: GameContext, l: Line, car: Vehicle, point: Vector3): void {
    const { body } = car, { rest } = body;
    car.toLocal(point, l.at);
    let nodes: number[] = [];
    for (let reach = GRIP; nodes.length < 8; reach += 0.3) nodes = Array.from({ length: body.n }, (_, i) => i).filter((i) => Math.hypot(rest[i * 3] - l.at.x, rest[i * 3 + 1] - l.at.y, rest[i * 3 + 2] - l.at.z) < reach);
    l.spot = anchor(body, nodes, l.at.x, l.at.y, l.at.z); l.car = car;
    l.item.aboard = car; l.item.airborne = false; l.item.body.applyForces = undefined; ctx.physics.remove(l.item.body);
    l.was = body.applyForces;
    body.applyForces = (h) => { l.was?.(h); this.pull(l, h, 0); };
    ctx.events.emit('itemHooked', { item: l.item, vehicle: car, point });
  }

  /** Every substep. `turn` is how hard the thing itself is to turn, 0 for a car, whose nodes move by themselves. */
  private pull(l: Line, h: number, turn: number): void {
    if (l.snapped) return;
    const { spot: { body, nodes, weights }, tie, pin } = l, { x, v } = body;
    E[0] = E[1] = E[2] = U[0] = U[1] = U[2] = 0;
    for (let i = 0; i < nodes.length; i++) for (let k = nodes[i] * 3, a = 0; a < 3; a++) { E[a] += x[k + a] * weights[i]; U[a] += v[k + a] * weights[i]; }
    N[0] = E[0] - pin.x; N[1] = E[1] - pin.y; N[2] = E[2] - pin.z;
    const far = Math.hypot(N[0], N[1], N[2]) || 1, over = far - tie.length;
    for (let a = 0; a < 3; a++) N[a] /= far;
    const away = U[0] * N[0] + U[1] * N[1] + U[2] * N[2];
    l.force = 0;
    if (tie.stiff) {
      if (over <= 0) return;
      l.force = tie.stiff * over * (away > 0 ? 1 : GIVES_BACK);
      if (l.force > tie.most) { l.snapped = true; return; }
      tug(l.spot, l.force * h);
      return;
    }
    // A chain: the thing may not get any further, and what is too far already comes back gently.
    const want = away + Math.min(1.5, Math.max(0, over) * 60);
    if (over + away * h <= 0 || want <= 0) return;
    body.centre(C);
    const rx = E[0] - C[0], ry = E[1] - C[1], rz = E[2] - C[2], arm = (ry * N[2] - rz * N[1]) ** 2 + (rz * N[0] - rx * N[2]) ** 2 + (rx * N[1] - ry * N[0]) ** 2;
    const j = want / (1 / body.mass + (turn ? arm / turn : 0));
    l.force = j / h; l.jerk += Math.max(0, away) * 0.5;
    tug(l.spot, Math.min(j, tie.most * h));
    if (over > 0.4) l.snapped = true;
  }

  postStep(ctx: GameContext, dt: number): void {
    this.shown = null;
    for (let i = this.lines.length - 1; i >= 0; i--) {
      const l = this.lines[i], { item, car, tie } = l;
      if (!ctx.items.includes(item) || (car && !ctx.vehicles.includes(car))) { this.drop(l); this.lines.splice(i, 1); if (car && ctx.items.includes(item)) { ctx.items.splice(ctx.items.indexOf(item), 1); ctx.scene.remove(item.object); } continue; }
      // It stays for as long as the round does.
      item.age = Math.min(item.age, 30);
      l.quiet -= dt;
      if (l.snapped && !l.loose) { this.drop(l); ctx.events.emit('tetherSnapped', { item, point: l.end, kind: tie.kind }); }
      if (l.snapped) l.loose += dt;
      if (car) this.carry(l, car);
      item.toWorld(L.set(...tie.eye), l.end);
      if (!l.snapped && car && !l.told && l.force > YANK) {
        l.told = true;
        ctx.events.emit('tetherPulled', { item, point: l.end, kind: tie.kind, force: l.force });
        if (!car.crashed && !car.spec.crewless) { car.crashed = true; ctx.events.emit('vehicleCrashed', { vehicle: car, point: l.end, speed: car.speed }); }
      } else if (!car && l.jerk > 0.8 && l.quiet <= 0) { l.quiet = 0.5; ctx.events.emit('tetherPulled', { item, point: l.end, kind: tie.kind, force: l.jerk * item.def.mass * 10 }); }
      l.jerk = 0;
    }
  }

  /** The hook sits where it caught, however the car bends. */
  private carry(l: Line, car: Vehicle): void {
    const { item } = l, v = car.velocity;
    car.deform(l.at.x, l.at.y, l.at.z, L);
    // Its shank points along the cord while that is tight.
    const px = l.pin.x - L.x, py = l.pin.y - L.y, pz = l.pin.z - L.z, d = Math.hypot(px, py, pz) || 1, tight = l.force > 0 && !l.snapped;
    const ux = tight ? px / d : car.up.x, uy = tight ? py / d : car.up.y, uz = tight ? pz / d : car.up.z, flat = Math.hypot(uz, ux) || 1, ax = uz / flat, az = -ux / flat;
    item.body.setPose([ax, 0, az, ux, uy, uz, uy * -az, uz * ax * -1 + ux * az, uy * ax], L.x, L.y, L.z, v.x, v.y, v.z, 0, 0, 0);
    item.sync();
  }

  private drop(l: Line): void {
    if (l.car) { if (l.was) l.car.body.applyForces = l.was; l.was = undefined; } else l.item.body.applyForces = undefined;
  }

  snapshot(): LineFrame[] { return this.lines.map((l) => ({ kind: l.tie.kind, pin: l.pin, end: l.end.clone(), length: l.tie.length, loose: l.loose })); }
  /** Shows a moment between two copies. For drawing only. */
  restore(a: LineFrame[], b: LineFrame[], k: number): void { this.shown = a.map((l, i) => ({ ...l, end: b[i]?.pin === l.pin ? l.end.clone().lerp(b[i].end, k) : l.end })); }
  get frame(): readonly LineFrame[] { return this.shown ?? this.snapshot(); }

  clear(): void { for (const l of this.lines) { this.drop(l); l.item.aboard = null; } this.lines.length = 0; this.shown = null; }
}

