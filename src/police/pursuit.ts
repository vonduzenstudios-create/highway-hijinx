import type { GameContext } from '../core/context';
import type { Vehicle } from '../vehicles/vehicle';
import { Vehicle as Car } from '../vehicles/vehicle';
import { POLICE } from '../vehicles/spec';
import { INNER_EDGE, LANE_WIDTH, LANES } from '../world/road';
import { Officer, type Face } from './officer';

/** Who can put cars on the road and take them off. */
export interface Garage { add(ctx: GameContext, v: Vehicle): boolean; remove(ctx: GameContext, v: Vehicle): void }

/** When each further car joins, in seconds of chase, and how many are sent in all. */
const JOIN = [0, 16, 36], FLEET = 5;
/** Metres past which they have lost sight of the car, and for how many seconds until they give up. */
const CLEAR = 135, PATIENCE = 6;
/** The same once they cannot follow his livestream any more, and how much of having lost him is undone when a viewer tells on him. */
const BLIND = 95, STUMPED = 3.5, TOLD = 0.6;
/** Seconds in which nobody gives up yet: a car stuck behind traffic is replaced by another. */
const GRACE = 25;
/** Standing within this many metres of a policeman for this long is an arrest. */
const REACH = 15, ARREST = 4.5;
/** Below this speed, m/s, a car that is hemmed in is as good as stopped, only it takes them longer: this much of the pace. */
const CRAWL = 8, HEMMED = 0.35;
/** Seconds with nobody near a car that has stopped before a patrol car turns up anyway. */
const FOUND = 9;
/** The fastest they drive at first, how much of that goes every second, and what is left at the end, m/s. */
const TOP = 58, TIRE = 0.25, SLOWEST = 36;
/** Whoever has fallen behind puts the foot down: metres of gap at which that begins, and m/s for each metre more, up to a limit that is gone after so many seconds. */
const BEHIND = 45, HURRY = 0.1, RUSH = 8, SPENT = 90;
/** Metres in front of him from which the GPS warns of a patrol car. */
const IN_FRONT = 30;

/**
 * The police chase during the getaway drive. Sends the cars, shares out who does what, and decides how it ends.
 * It only looks at the player's car: how that drives is somebody else's job. Runs without a screen.
 */
export class Pursuit {
  state: 'idle' | 'chase' | 'escaped' | 'caught' = 'idle';
  /** 0..1, how close the player is to being arrested. */
  hold = 0;
  /** 0..1, how nearly they have lost the player. */
  lost = 0;
  /** They watch his livestream while they chase him. */
  watching = true;
  readonly officers: Officer[] = [];
  private quarry: Vehicle | null = null;
  private way: 1 | -1 = 1;
  private clock = 0;
  private sent = 0;
  private nextCar = 0;
  private nextMove = 0;
  private still = 0;
  private unhook: (() => void)[] = [];

  /** `faces` are the drivers of all cars, so officers can look the part. */
  constructor(private garage: Garage, private faces?: ReadonlyMap<Vehicle, Face>) {}

  /** Cars still able to chase. */
  get units(): number { return this.officers.reduce((n, o) => n + +!o.out, 0); }

  /** Metres to the nearest patrol car that has got well in front of him, or null. */
  get ahead(): number | null {
    let m = Infinity;
    for (const o of this.officers) if (!o.out && !o.stranded && o.gap < -IN_FRONT) m = Math.min(m, -o.gap);
    return this.state === 'chase' && m < Infinity ? m : null;
  }

  start(ctx: GameContext, quarry: Vehicle): void {
    this.clear(ctx);
    this.quarry = quarry; this.state = 'chase';
    this.way = quarry.dir;
    const mine = (v: Vehicle) => this.officers.find((o) => o.car === v);
    this.unhook = [
      ctx.events.on('itemHitVehicle', (e) => {
        const o = mine(e.vehicle);
        if (!o || e.speed < 2.5) return;
        const at = e.vehicle.toLocal(e.point), s = e.vehicle.spec;
        o.struck(ctx, (e.impulse / s.mass) * 3, at.y > s.beltY - 0.05 && at.z > s.roofFront && at.z < s.cowl + 0.25);
      }),
      ctx.events.on('glassBroke', (e) => { if (e.pane === 'windshield') mine(e.vehicle)?.windscreen(ctx); }),
    ];
    if (this.send(ctx)) this.nextCar = 1;
  }

  /** Somebody who watches his stream has told them where he is. */
  tip(): void { this.lost = Math.max(0, this.lost - TOLD); }

  /** Everybody goes home. Takes the patrol cars off the road. */
  clear(ctx: GameContext): void {
    for (const f of this.unhook) f();
    this.unhook = [];
    for (const o of this.officers) if (ctx.vehicles.includes(o.car)) this.garage.remove(ctx, o.car);
    this.officers.length = 0;
    this.state = 'idle'; this.quarry = null;
    this.hold = this.lost = this.clock = this.sent = this.nextCar = this.nextMove = this.still = 0;
  }

  /** One more car, coming up from behind. */
  private send(ctx: GameContext): boolean {
    const q = this.quarry!, side = Math.sign(q.position.x) || 1;
    let best = 0, room = -1, back = 0;
    // The emptiest lane, some way back, out of the way of whoever is there.
    for (const far of [70, 82, 95, 110]) for (let lane = 0; lane < LANES; lane++) {
      const x = side * (INNER_EDGE + (lane + 0.5) * LANE_WIDTH), z = q.position.z - this.way * far;
      let free = 60;
      // Slow cars ahead matter from further away than those behind.
      for (const v of ctx.vehicles) if (Math.abs(v.position.x - x) < 2.6) { const d = (v.position.z - z) * this.way; free = Math.min(free, d > 0 && d < 100 ? d * 0.6 : Math.abs(d)); }
      if (free > room + 4) { room = free; best = x; back = far; }
    }
    if (room < 9) return false;
    const v = new Car(POLICE, POLICE.colors[0]);
    v.police = { lights: true, siren: 1 };
    v.pilot = 'police'; v.dir = this.way; v.plate = Math.floor(ctx.random() * 32); v.dirt = ctx.random() * 0.25;
    const z = q.position.z - this.way * back, lead = ctx.vehicles.filter((o) => Math.abs(o.position.x - best) < 2.6 && (o.position.z - z) * this.way > 0 && (o.position.z - z) * this.way < 70);
    // In a hurry, but not into whoever drives there.
    v.place(best, z, this.way > 0 ? 0 : Math.PI, Math.min(TOP, Math.max(30 * Math.sqrt(q.footing), q.speed + 8), ...lead.map((o) => o.speed + 5)));
    if (!this.garage.add(ctx, v)) return false;
    this.officers.push(new Officer(v, q, this.way, ctx));
    this.sent++;
    ctx.events.emit('pursuit', { state: 'chase', units: this.units });
    return true;
  }

  preStep(ctx: GameContext, dt: number): void {
    const q = this.quarry;
    if (!q || this.state === 'idle') return;
    this.clock += dt;
    const chasing = this.state === 'chase', stopped = q.speed < 3;
    // Gone for good: out of sight behind, or removed with the traffic.
    for (const o of [...this.officers]) {
      const behind = (q.position.z - o.car.position.z) * this.way;
      if (ctx.vehicles.includes(o.car) && behind < 330 && behind > -260) continue;
      this.officers.splice(this.officers.indexOf(o), 1);
      if (ctx.vehicles.includes(o.car)) this.garage.remove(ctx, o.car);
    }
    const able = this.officers.filter((o) => !o.out && !o.stranded).sort((a, b) => Math.abs(a.gap) - Math.abs(b.gap));
    able.forEach((o, i) => { o.rank = i; });
    if (chasing) this.dispatch(ctx, dt, able, stopped);
    if (this.state === 'chase') this.direct(ctx, q, able, stopped);
    const top = Math.max(SLOWEST, TOP - TIRE * this.clock) * (0.4 + 0.6 * Math.min(1, q.footing / 0.9)), rush = RUSH * Math.max(0, 1 - this.clock / SPENT);
    for (const o of this.officers) {
      o.face ??= this.faces?.get(o.car) ?? null;
      if (this.state === 'escaped') { o.car.police!.siren = 0; o.move = 'close'; }
      o.think(ctx, this.officers, dt, this.state === 'escaped' ? 24 : top + Math.min(rush, Math.max(0, (Math.min(o.gap, 999) - BEHIND) * HURRY)));
      const near = Math.abs(o.gap) < 28;
      if (this.state === 'chase') o.car.police!.siren = o.out ? 0 : near ? 2 : 1;
      else o.car.police!.siren = 0;
    }
  }

  /** Reinforcements, giving up and arrests. */
  private dispatch(ctx: GameContext, dt: number, able: Officer[], stopped: boolean): void {
    // Thick snow hides him sooner.
    const SIGHT = Math.min(this.watching ? CLEAR : BLIND, this.quarry!.weather.sight * 1.1);
    const seen = able.some((o) => o.gap < SIGHT), near = able.some((o) => Math.abs(o.gap) < REACH && o.car.speed < CRAWL + 2);
    const slow = this.quarry!.speed < CRAWL;
    const wanted = JOIN.reduce((n, t) => n + +(this.clock >= t), 0);
    if (this.clock > this.nextCar && able.filter((o) => o.gap < SIGHT).length < wanted && this.sent < FLEET && (seen || this.clock < GRACE)) {
      this.nextCar = this.clock + (this.send(ctx) ? 9 : 0.5);
    }
    this.still = stopped ? this.still + dt : 0;
    // A car that has given up is found sooner or later.
    if (this.still > FOUND && !seen && this.clock > this.nextCar) this.nextCar = this.clock + (this.send(ctx) ? 9 : 0.5);
    this.hold = Math.min(1, Math.max(0, this.hold + (near && slow ? (dt / ARREST) * (stopped ? 1 : HEMMED) : -dt / 1.2)));
    if (this.still > FOUND + 8) this.hold = 1; // everyone who could come is stuck: the net closes all the same
    this.lost = seen || stopped || this.clock < GRACE ? Math.max(0, this.lost - dt / 2) : Math.min(1, this.lost + dt / (this.watching ? PATIENCE : STUMPED));
    if (this.hold >= 1) this.end(ctx, 'caught');
    else if (this.lost >= 1) this.end(ctx, 'escaped');
  }

  private end(ctx: GameContext, how: 'escaped' | 'caught'): void {
    this.state = how;
    if (how === 'caught') this.officers.forEach((o) => { if (!o.out) o.move = 'stop'; });
    ctx.events.emit('pursuit', { state: how, units: this.units });
  }

  /** Who does what. They start by following, and get rougher the longer it takes. */
  private direct(ctx: GameContext, q: Vehicle, able: Officer[], stopped: boolean): void {
    for (const o of able) {
      if (stopped && this.still > 0.7 && o.gap < 45) o.move = 'stop';
      else if (o.move === 'stop' && q.speed > 4) o.move = 'close';
    }
    if (stopped || this.clock < this.nextMove || this.clock < 14) return;
    this.nextMove = this.clock + 0.5;
    if (able.some((o) => o.move !== 'close')) return;
    const o = able.find((c) => !c.busy && c.gap > -3 && c.gap < 16);
    if (!o) return;
    // One stays behind; a second one tries to get in front.
    const r = ctx.random(), move = able.length > 1 && r < 0.4 ? 'block' : r < 0.4 + 0.012 * this.clock ? 'pit' : 'ram';
    if (o.attempt(ctx, move, move === 'block' ? 11 : move === 'pit' ? 6 : 3)) this.nextMove = this.clock + 3.5 + 4.5 * ctx.random();
  }
}
