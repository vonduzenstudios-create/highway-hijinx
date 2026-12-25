import type { EventBus } from '../core/events';
import type { Vehicle } from '../vehicles/vehicle';
import { groundHeight, RAIL_X } from '../world/road';

/** One line of the bill: what, how many, and what it costs altogether in dollars. */
export interface Line { name: string; count: number; amount: number; /** Shown in place of the count. */ measure?: string }
/** What a round cost other people. The car he drives himself does not count, or scraping along a wall would pay. With what he got for the film of it. */
export interface Bill { lines: Line[]; total: number; views: number; pay: number }

/** What things cost, dollars. A car is worth `CAR` a kilo. Whatever is heavier than a van costs `BIG` for each kilo more. */
const CAR = 15, BIG = 5, VAN = 2600, PATROL = 65000, WINDOW = 400, WHEEL = 600, PANEL = 750, BAG = 1500, GLASSES = 250, THROWN = 4000, BURNT = 900, AIR = 2500, TIRE = 180;
/** Hit this fast, a car is a write-off, m/s. */
const TOTAL = 18;
/** Falling, m/s²: slower than this, something still holds it up, such as the car or the trailer it lies on. */
const FALL = 6;
/** Shorter hops are not worth mentioning, seconds. */
const HOP = 0.4;
/** What a dollar of damage earns him. Sized to shop prices: five well-aimed throws make about $500. */
export const RATE = 0.0016;

/** Dollars for all of it. */
export const worth = ({ look, mass }: Vehicle['spec']): number => (look === 'police' ? PATROL : Math.min(mass, VAN) * CAR + Math.max(0, mass - VAN) * BIG);

/** Off the ground altogether: neither a wheel nor any other part of the car touches anything below it. */
export function flying(v: Vehicle): boolean {
  if (v.driven) return false;
  const floor = (x: number, z: number) => (Math.abs(x) > RAIL_X + 0.4 ? groundHeight(x, z) : 0), { x } = v.body;
  for (const w of v.wheels) if (w.attached && w.pos.y - v.spec.wheelRadius < floor(w.pos.x, w.pos.z) + 0.12) return false;
  for (let i = 0; i < x.length; i += 3) if (x[i + 1] < floor(x[i], x[i + 2]) + 0.1) return false;
  return true;
}

/** Adds up the damage of a round, from the events everyone else sends anyway. Runs without a page. */
export class Ledger {
  /** Every car hit, and the hardest blow to each, m/s. Infinity for one that burnt. */
  private hit = new Map<Vehicle, number>();
  private n = { windows: 0, wheels: 0, panels: 0, bags: 0, glasses: 0, thrown: 0, burnt: 0, tires: 0 };
  private air = 0;
  private hops = new Map<Vehicle, { t: number; vy: number }>();
  private high = 0;
  private threw = new Map<string, number>();

  /** `counts` says whether what happens now is his doing. */
  listen(e: EventBus, counts: () => boolean): void {
    const add = (k: keyof Ledger['n']) => ({ vehicle }: { vehicle: Vehicle }) => { if (counts() && !mine(vehicle)) this.n[k]++; };
    const mine = (v: Vehicle) => v.pilot === 'player';
    const blow = (v: Vehicle, speed: number) => { if (counts() && !mine(v)) this.hit.set(v, Math.max(this.hit.get(v) ?? 0, speed)); };
    e.on('itemThrown', ({ item }) => { if (item && counts()) this.threw.set(item.def.name, (this.threw.get(item.def.name) ?? 0) + 1); });
    e.on('vehicleCrashed', ({ vehicle, speed }) => blow(vehicle, speed));
    e.on('vehicleHit', ({ vehicle, speed, impulse }) => { if (impulse > 900 && this.hit.has(vehicle)) blow(vehicle, speed); });
    e.on('fireStarted', ({ vehicle }) => blow(vehicle, Infinity));
    e.on('petrolLit', ({ vehicle }) => { if (vehicle) blow(vehicle, Infinity); });
    e.on('glassBroke', add('windows'));
    e.on('wheelDetached', add('wheels'));
    e.on('tyreBurst', add('tires'));
    e.on('partDetached', add('panels'));
    e.on('airbagFired', add('bags'));
    e.on('airbagHitFace', ({ glasses }) => { if (glasses && counts()) this.n.glasses++; });
    e.on('driverEjected', add('thrown'));
    e.on('personBurns', ({ stage }) => { if (stage === 'alight' && counts()) this.n.burnt++; });
  }

  /** Times the cars in the air. Once a frame, with the game time that passed. */
  watch(cars: readonly Vehicle[], dt: number): void {
    if (!dt) return;
    for (const v of cars) {
      if (v.pilot === 'player' || !flying(v)) { this.hops.delete(v); continue; }
      const { y } = v.velocity, was = this.hops.get(v);
      if (was && (was.vy - y) / dt < FALL) { this.hops.delete(v); continue; }
      const t = was ? was.t + dt : 0;
      this.hops.set(v, { t, vy: y });
      if (t < HOP) continue;
      if (was!.t < HOP) { this.high++; this.air += t; } else this.air += dt;
    }
  }

  /** The name of what he threw most. */
  get thing(): string { return [...this.threw].reduce((a, b) => (b[1] > a[1] ? b : a), ['', 0] as [string, number])[0]; }

  clear(): void {
    this.threw.clear();
    this.hit.clear(); this.hops.clear(); this.air = this.high = 0;
    this.n = { windows: 0, wheels: 0, panels: 0, bags: 0, glasses: 0, thrown: 0, burnt: 0, tires: 0 };
  }

  bill(): Bill {
    const { n } = this, cars = { count: 0, amount: 0 }, patrol = { count: 0, amount: 0 };
    for (const [v, speed] of this.hit) {
      const to = v.spec.look === 'police' ? patrol : cars;
      to.count++; to.amount += worth(v.spec) * (0.2 + 0.8 * Math.min(1, (speed / TOTAL) ** 2));
    }
    const lines: Line[] = [
      { name: 'Vehicles wrecked', ...cars },
      { name: 'Patrol cars, billed to the taxpayer', ...patrol },
      { name: 'Time spent airborne', count: this.high, amount: this.air * AIR, measure: `${this.air.toFixed(1)} s` },
      { name: 'People thrown out, dry cleaning', count: n.thrown, amount: n.thrown * THROWN },
      { name: 'Outfits lightly toasted', count: n.burnt, amount: n.burnt * BURNT },
      { name: 'Airbags', count: n.bags, amount: n.bags * BAG },
      { name: 'Glasses, prescription', count: n.glasses, amount: n.glasses * GLASSES },
      { name: 'Doors, hoods and bumpers', count: n.panels, amount: n.panels * PANEL },
      { name: 'Wheels, gone for a roll', count: n.wheels, amount: n.wheels * WHEEL },
      { name: 'Tires, popped', count: n.tires, amount: n.tires * TIRE },
      { name: 'Windows', count: n.windows, amount: n.windows * WINDOW },
    ].filter((l) => l.count > 0).map((l) => ({ ...l, amount: Math.round(l.amount / 10) * 10 }));
    const total = lines.reduce((s, l) => s + l.amount, 0);
    return { lines, total, views: Math.round(total * 5.3), pay: Math.round(total * RATE) };
  }
}
