import { Vector3 } from 'three';
import type { GameContext, System } from '../core/context';
import type { Contact } from '../physics/world';
import { Item } from '../throwing/item';
import { deform, paneAt } from './bend';
import { Fires, type FireFrame } from './fire';
import { Panel, Panels, type PanelFrame } from './panels';
import { partCentre, placeHinge, strain, swing, tent, type Part } from './parts';
import { engineSunk, jammed } from './ruin';
import type { PartName } from './shape';
import { Glass, Vehicle, type GlassPane } from './vehicle';

const P = new Vector3(), N = new Vector3(), L = new Vector3(), D = new Vector3();

interface WreckFrame { panels: PanelFrame; fires: FireFrame }
/** Highest fold in the player's own bonnet that still lets them see the road, metres. */
const SEE_OVER = 0.05;
/** Seconds that a torn-off panel may lean on the player's car. */
const WEDGED = 0.25;
/** What it takes to hole the radiator of a car from outside, and to break its engine, joules. A safe at 25 m/s has 60,000 left for the car, a cinder block 5,000. */
const HOLES = 7000, KILLS = 20000;
/** Windscreens cracked by hail, for each car and second at 25 m/s. */
const HAILED = 0.0012;

/**
 * Turns raw contacts into car damage: dents, glass, lost wheels, dead engines. Also the one
 * place that translates physics contacts into game events.
 */
export class DamageSystem implements System {
  readonly panels = new Panels();
  readonly fires = new Fires();
  private glassHealth = new WeakMap<Vehicle, Record<GlassPane, number>>();
  /** Body shape already looked at, so straight cars cost nothing. */
  private seen = new WeakMap<Vehicle, number>();
  private worked = new WeakMap<Vehicle, number>();

  init(ctx: GameContext): void {
    this.fires.init(ctx);
    ctx.events.on('blast', ({ point }) => { for (const v of ctx.vehicles) this.blown(ctx, v, point); });
  }

  /** Something blew up near by: the glass goes, locks give way on the side it hit. */
  private blown(ctx: GameContext, v: Vehicle, at: Vector3): void {
    if (!v.wheels.length || v.position.distanceTo(at) > 9 + v.spec.length / 2) return;
    v.toLocal(at, L);
    const s = v.spec, gap = Math.hypot(Math.max(0, Math.abs(L.x) - s.width / 2), Math.max(0, Math.abs(L.z) - s.length / 2));
    if (gap > 6) return;
    P.copy(at); this.markCrashed(ctx, v, 9, gap < 4.5);
    if (s.length < 9 && !s.crewless) {
      if (Math.abs(L.x) > 0.5 || gap < 2) this.shatter(ctx, v, L.x > 0 ? 'left' : 'right', v.toWorld(Math.sign(L.x) * s.width * 0.4, s.beltY + 0.2, 0, new Vector3()));
      if (gap < 3) { this.shatter(ctx, v, L.x > 0 ? 'right' : 'left', at.clone()); if (s.id !== 'pickup' && s.id !== 'box') this.shatter(ctx, v, 'rear', at.clone()); }
      if (!(v.crackedGlass & 1)) { v.crackedGlass |= 1; v.glassHit.set(0, (s.cowlY + s.height) / 2, (s.cowl + s.roofFront) / 2); }
    }
    L.x = Math.max(-s.width / 2, Math.min(s.width / 2, L.x)); L.z = Math.max(-s.length / 2, Math.min(s.length / 2, L.z)); L.y = s.beltY * 0.8;
    this.shake(ctx, v, 2600 * (1 - gap / 6)); v.soot = Math.max(v.soot, 0.3 * (1 - gap / 6));
  }

  /** Takes away the wreckage and puts out the fires, for a fresh road. */
  clear(ctx: GameContext): void { this.panels.clear(ctx); this.fires.clear(); }

  /** What lies about and burns, for the instant replay. */
  snapshot(): WreckFrame { return { panels: this.panels.snapshot(), fires: this.fires.snapshot() }; }
  restore(ctx: GameContext, a: WreckFrame, b: WreckFrame, k: number): void {
    this.panels.restore(ctx, a.panels, b.panels, k);
    this.fires.restore(a.fires);
  }

  render(ctx: GameContext, dt: number): void { this.fires.render(ctx, dt); }

  postStep(ctx: GameContext, dt: number): void {
    for (const c of ctx.physics.contacts) {
      const a = c.a.owner, b = c.b?.owner ?? null;
      P.set(c.x, c.y, c.z); N.set(c.nx, c.ny, c.nz);
      if (a instanceof Item && b instanceof Vehicle) {
        ctx.events.emit('itemHitVehicle', { item: a, vehicle: b, point: P, normal: N, impulse: c.impulse, speed: c.speed });
        if (c.speed > 2) this.itemStrike(ctx, a, b, c);
      } else if (a instanceof Panel || b instanceof Panel) {
        // Torn metal wedged under the player's car or against it would hold it back for good. It comes free instead.
        const panel = (a instanceof Panel ? a : b) as Panel, car = a instanceof Panel ? b : a;
        if (car instanceof Vehicle && car.pilot === 'player' && (panel.wedged += dt) > WEDGED) panel.body.spares = car.body;
      } else if (a instanceof Vehicle) {
        const other = b instanceof Vehicle ? b : null;
        if (b instanceof Item) continue;
        this.crash(ctx, a, other, c);
        if (other) this.crash(ctx, other, a, c);
      } else if (a instanceof Item && !b) {
        ctx.events.emit('itemHitWorld', { item: a, surface: c.surface, point: P, normal: N, impulse: c.impulse, speed: c.speed });
      }
    }
    for (const v of ctx.vehicles) { this.holdTogether(ctx, v, dt); if (v.weather.hail > 0.5) this.hailed(ctx, v, dt); }
    this.panels.postStep(ctx, dt);
    this.fires.postStep(ctx, dt);
    for (const v of ctx.vehicles) {
      if (v.driven || !v.wheels.length) continue;
      // The player's car takes a good deal more before it gives up, or a getaway would end at the first bump.
      const tough = v.pilot === 'player' ? 1.6 : 1;
      if (this.worked.get(v) !== v.body.deformVersion) {
        this.worked.set(v, v.body.deformVersion);
        // Nor does crumpled metal ever hold the player's wheels fast, or there would be no driving on.
        for (const w of v.wheels) if (w.attached) w.jam = Math.max(w.jam, v.pilot === 'player' ? 0.12 * jammed(v, w) : jammed(v, w));
      }
      for (const w of v.wheels) if (w.attached && v.wheelBend(w) > 0.24 * tough) {
        w.attached = false;
        ctx.events.emit('wheelDetached', { vehicle: v, wheel: w });
      }
      if (v.spec.crewless) continue;
      // A push bumper is there to take knocks.
      const guard = v.police ? 0.5 : 1, crush = this.engineCrush(v) * guard, down = (engineSunk(v) * guard) / (v.spec.truck ? 1.5 : 1);
      // To the player, an engine that dies of a leak long after a bump looks like a car that stops for no reason.
      // Theirs only goes in the blow that wrecks it.
      if (v.pilot !== 'player' && (crush > 0.1 * tough * tough || down > 0.12 * tough) && v.leak === Infinity) v.leak = 5 + ctx.random() * 15;
      v.leak -= dt;
      if (v.engineAlive && (crush > 0.3 * tough || down > 0.22 * tough || v.leak < 0)) {
        v.engineAlive = false;
        ctx.events.emit('engineDied', { vehicle: v });
        if (crush > 0.3 && ctx.random() < 0.3) this.fires.ignite(v, 1.5 + ctx.random() * 5);
      }
    }
  }

  /** Now and then a stone the size of a golf ball finds a windscreen. The faster the car, the harder. */
  private hailed(ctx: GameContext, v: Vehicle, dt: number): void {
    if (v.spec.crewless || (v.crackedGlass | v.brokenGlass) & 1 || ctx.random() > dt * HAILED * (v.speed / 25) * (v.pilot === 'player' ? 6 : 1)) return;
    const s = v.spec, k = 0.25 + 0.5 * ctx.random();
    v.glassHit.set((ctx.random() - 0.5) * s.width * 0.6, s.cowlY + (s.height - s.cowlY) * k, s.cowl + (s.roofFront - s.cowl) * k);
    v.glassHole = 0; v.crackedGlass |= 1;
    ctx.events.emit('glassCracked', { vehicle: v, pane: 'windshield', point: v.toWorld(v.glassHit.x, v.glassHit.y, v.glassHit.z) });
  }

  private itemStrike(ctx: GameContext, item: Item, v: Vehicle, c: Contact): void {
    this.markCrashed(ctx, v, c.speed, c.impulse * Math.min(1, 4 * item.def.sharpness) > 60);
    // It went on through the glass or stays on it: see `Boarding`.
    if (item.aboard) return;
    v.toLocal(P, L);
    this.shake(ctx, v, c.impulse * item.def.sharpness);
    this.strikeEngine(ctx, item, v, c);
    const pane = paneAt(v, L);
    if (pane) {
      if (pane === 'windshield' && c.impulse > 20) { v.glassHit.copy(L); v.glassHole = item.def.size * 0.9; } this.hurtGlass(ctx, v, pane, c.impulse * item.def.sharpness); return; }
    // Panels fold until they have eaten the energy of the blow.
    const depth = Math.min(0.42, 0.0028 * Math.sqrt(0.5 * c.impulse * c.speed) * item.def.sharpness);
    if (depth < 0.012) return;
    // Folding the skin this far pulls the clips behind it apart, however soft the blow.
    this.shake(ctx, v, depth * 5500);
    this.breakLamps(ctx, v, item.def.size + 0.12);
    if (depth > 0.2 && v.pilot !== 'player' && L.z > v.spec.length / 2 - 0.5 && !v.spec.crewless && !v.spec.rearEngine && v.leak === Infinity) v.leak = 8 + ctx.random() * 20;
    D.copy(N).negate().transformDirection(new4(v));
    v.addDent({ x: L.x, y: L.y, z: L.z, radius: item.def.size * 0.9 + 0.16, depth, dx: D.x, dy: D.y, dz: D.z });
  }

  /** Something heavy and hard on the bonnet or the grille goes on until it meets the engine. */
  private strikeEngine(ctx: GameContext, item: Item, v: Vehicle, c: Contact): void {
    const s = v.spec;
    if (s.crewless || s.rearEngine || L.z < s.cowl - 0.1) return;
    const blow = (0.5 * c.impulse * c.speed * Math.min(1, item.def.sharpness / 1.3)) / ((s.mass / 1480) * (v.pilot === 'player' ? 1.6 : 1) * (v.police ? 1.6 : 1));
    if (blow > KILLS) v.leak = Math.min(v.leak, 0.1 + ctx.random() * 0.6); else if (blow > HOLES && v.leak === Infinity && v.pilot !== 'player') v.leak = 4 + ctx.random() * 12;
  }

  private crash(ctx: GameContext, v: Vehicle, other: Vehicle | null, c: Contact): void {
    if (c.surface === 'asphalt' || c.surface === 'grass') { if (c.impulse < 400) return; }
    ctx.events.emit('vehicleHit', {
      vehicle: v, other, surface: c.surface, point: P, normal: N, impulse: c.impulse, speed: c.speed, slide: c.slide,
    });
    this.markCrashed(ctx, v, c.speed, c.impulse > 900);
    if (c.impulse < 1500) return;
    v.toLocal(P, L);
    // Mounts are made to shrug off a walking-pace bump.
    this.shake(ctx, v, c.impulse * Math.max(0, Math.min(1, (c.speed - 2) / 4)));
    if (c.speed > 4) this.breakLamps(ctx, v, 0.35 + Math.min(0.5, c.impulse / 20000));
    // The shock runs through the body: panes near the hit go first.
    for (const pane of Object.keys(Glass) as GlassPane[]) {
      const s = v.spec;
      // Along the sides it is the nearest window that counts.
      const z = pane === 'windshield' ? s.cowl : pane === 'rear' ? s.deck : Math.max(Math.min(0, s.sideGlassEnd + 0.4), Math.min(Math.max(0, s.cowl - 1), L.z));
      const x = pane === 'left' ? s.width / 2 : pane === 'right' ? -s.width / 2 : 0;
      const d = Math.hypot(L.x - x, L.z - z);
      this.hurtGlass(ctx, v, pane, (c.impulse / 42) / (1 + d * d));
    }
  }

  private hurtGlass(ctx: GameContext, v: Vehicle, pane: GlassPane, force: number): void {
    if (!((v.spec.panes ?? 15) & Glass[pane])) return;
    let h = this.glassHealth.get(v);
    // All windows on one side of a coach go together, so it takes more than one blow.
    if (!h) { const side = v.spec.length > 8 ? 420 : 70; this.glassHealth.set(v, (h = { windshield: 260, rear: 90, left: side, right: side })); }
    const before = h[pane], bit = Glass[pane];
    if (before <= 0 || v.brokenGlass & bit) return;
    h[pane] -= force;
    const point = P.clone();
    if (h[pane] <= 0) {
      v.brokenGlass |= bit;
      ctx.events.emit('glassBroke', { vehicle: v, pane, point });
    } else if (pane === 'windshield' && !(v.crackedGlass & bit) && h[pane] < 230) {
      // Laminated glass holds together; side and rear glass just goes.
      v.crackedGlass |= bit;
      ctx.events.emit('glassCracked', { vehicle: v, pane, point });
    }
  }

  /** A blow at L reaches the locks and mounts near it. */
  private shake(ctx: GameContext, v: Vehicle, impulse: number): void {
    if (impulse < 150) return;
    for (const p of v.parts) {
      if (!p.mount || p.state !== 'fixed') continue;
      const d = Math.min(L.distanceTo(p.mount.centre), L.distanceTo(p.mount.latch));
      if (d > 1.1 || impulse * (1 - d / 1.1) < p.mount.shock * p.grit) continue;
      if (p.name.startsWith('mirror')) this.tear(ctx, v, p); else this.loosen(ctx, v, p);
    }
  }

  private loosen(ctx: GameContext, v: Vehicle, p: Part): void {
    p.state = 'loose'; p.rate = p.name === 'hood' ? 1.5 + ctx.random() * 3 : ctx.random() * 2;
    placeHinge(v, p);
    ctx.events.emit('partLoosened', { vehicle: v, part: p.name, point: partCentre(v, p, new Vector3()) });
  }

  private tear(ctx: GameContext, v: Vehicle, p: Part): void {
    const r = ctx.random, m = p.mount!;
    placeHinge(v, p);
    const point = partCentre(v, p, new Vector3());
    // Sprung metal jumps away from the car.
    const kick = new Vector3(Math.sign(m.centre.x) * (Math.abs(m.centre.x) > 0.3 ? 1.5 + r() * 2 : 0), 1 + r() * 2.5, 0).transformDirection(v.matrix).multiplyScalar(1 + r() * 2);
    // The wind carries the player's bonnet over the roof, not onto the windscreen they look through.
    const over = p.name === 'hood' && v.pilot === 'player';
    if (over) kick.copy(v.velocity).multiplyScalar(-0.3).addScaledVector(v.up, 6 + r());
    const panel = this.panels.detach(ctx, v, p, kick);
    if (over) panel.body.spares = v.body;
    if (p.name.startsWith('door') && v.spec.length < 9) this.shatter(ctx, v, m.centre.x > 0 ? 'left' : 'right', point);
    if (p.name === 'trunk' && v.spec.id !== 'pickup' && v.spec.id !== 'sedan' && v.spec.id !== 'box') this.shatter(ctx, v, 'rear', point);
    ctx.events.emit('partDetached', { vehicle: v, part: p.name, point, velocity: new Vector3().fromArray(panel.body.v as unknown as number[], 0) });
  }

  private shatter(ctx: GameContext, v: Vehicle, pane: GlassPane, point: Vector3): void {
    if (v.brokenGlass & Glass[pane]) return;
    v.brokenGlass |= Glass[pane];
    ctx.events.emit('glassBroke', { vehicle: v, pane, point });
  }

  /** Locks, hinges and mounts: what the bent frame has done to them since last time. */
  private holdTogether(ctx: GameContext, v: Vehicle, dt: number): void {
    const bent = !v.driven && this.seen.get(v) !== v.body.deformVersion;
    if (bent) {
      if (!this.seen.has(v)) for (const p of v.parts) p.grit = 0.75 + ctx.random() * 0.55;
      this.seen.set(v, v.body.deformVersion);
    }
    for (const p of v.parts) {
      const m = p.mount;
      if (!m || p.state === 'gone') continue;
      if (bent) {
        if (p.name === 'bumperF' || p.name === 'bumperR') {
          const push = [m.a, m.b].map((q) => Math.abs(v.toLocal(deform(v, q.x, q.y, q.z, D), N).z - q.z));
          if (Math.min(...push) > 0.2 * p.grit || Math.max(...push) > 0.5) { this.tear(ctx, v, p); continue; }
          if (p.state === 'fixed' && Math.max(...push) > 0.16 * p.grit) this.loosen(ctx, v, p);
        } else {
          const e = strain(v, m), a = Math.abs(e);
          if (p.name === 'hood') p.buckle = Math.min(v.pilot === 'player' ? SEE_OVER : 1, Math.max(p.buckle, tent(v, m, -e)));
          p.jammed = p.state === 'fixed' && a > 0.045;
          if (p.name === 'doorFL') v.doorJammed = p.jammed;
          if (a > m.tearAt * p.grit) { this.tear(ctx, v, p); continue; }
          if (p.state === 'fixed' && a > m.lockAt * p.grit) this.loosen(ctx, v, p);
        }
      }
      if (p.state === 'loose') {
        const torn = swing(v, p, dt);
        if (p.name.startsWith('bumper') && v.speed > 2) p.drag += dt;
        // The player has to see the road: the wind takes a sprung bonnet clean off.
        if (p.name === 'hood' && v.pilot === 'player' && v.speed > 7 && (p.drag += dt) > 0.35) { this.tear(ctx, v, p); continue; }
        if (p.name === 'hood' && p.angle > 1.5 && v.glassHole === 0 && !(v.crackedGlass & 1)) {
          // Thrown back over the windscreen.
          P.copy(partCentre(v, p, D)); v.glassHit.set(0.1, (v.spec.cowlY + v.spec.height) / 2, v.spec.cowl - 0.4);
          v.crackedGlass |= 1;
          ctx.events.emit('glassCracked', { vehicle: v, pane: 'windshield', point: P.clone() });
        }
        if (torn || p.drag > 4 * p.grit) this.tear(ctx, v, p);
      } else if (p.name in DOORS && (p.angle > 0 || pulled(v, p.name) > 0)) {
        // Opened by whoever sits there.
        const want = (p.name === 'doorFL' ? v.doorJammed : p.jammed) ? Math.min(p.angle, 0.05) : pulled(v, p.name) * m.limit, step = 2.2 * dt;
        p.angle += Math.max(-step, Math.min(step, want - p.angle));
        placeHinge(v, p);
      }
    }
  }

  /** Smashes the lamps within reach of the point in L. */
  private breakLamps(ctx: GameContext, v: Vehicle, reach: number): void {
    const s = v.spec;
    for (let i = 0; i < 4; i++) {
      if (v.brokenLamps & (1 << i) || !((s.lamps ?? 15) & (1 << i))) continue;
      const front = i < 2, x = (i % 2 ? -1 : 1) * s.width * 0.37, y = (front ? s.noseY - 0.12 : s.tailY - 0.12), z = (front ? 1 : -1) * (s.length / 2 - 0.12);
      if (Math.hypot(L.x - x, (L.y - y) * 0.7, L.z - z) > reach) continue;
      v.brokenLamps |= 1 << i;
      ctx.events.emit('lampBroke', { vehicle: v, front, point: v.toWorld(x, y, z) });
    }
  }

  private markCrashed(ctx: GameContext, v: Vehicle, speed: number, serious: boolean): void {
    if (v.crashed || !serious) return;
    v.crashed = true;
    // A trailer counts with whatever pulls it, and not at all once it is loose.
    if (v.tug) { this.markCrashed(ctx, v.tug, speed, true); return; }
    if (v.spec.crewless) return;
    ctx.events.emit('vehicleCrashed', { vehicle: v, point: P.clone(), speed });
  }

  /** How far the engine bay has shortened, as a fraction. */
  private engineCrush(v: Vehicle): number {
    const l = v.lattice, x = v.body.x, a = 1 + 12 * (l.nz - 1), b = 1 + 12 * (l.nz - 4);
    const d = Math.hypot(x[a * 3] - x[b * 3], x[a * 3 + 1] - x[b * 3 + 1], x[a * 3 + 2] - x[b * 3 + 2]);
    return 1 - d / (l.stations[l.nz - 1] - l.stations[l.nz - 4]);
  }
}

/** Doors people open, by their place in `controls.doors`; the driver's has a control of its own. */
const DOORS: Partial<Record<PartName, number>> = { doorFL: -1, doorFR: 0, doorRL: 1, doorRR: 2 };
const pulled = (v: Vehicle, name: PartName) => { const i = DOORS[name]!; return i < 0 ? v.controls.door : v.controls.doors[i]; };

const new4 = (v: Vehicle) => v.matrix.clone().transpose();
