import { Group, Quaternion, type Material, type Mesh, Vector3, type Object3D } from 'three';
import type { Weather } from '../core/weather';
import { mulberry, type GameContext, type System } from '../core/context';
import { corners, wheelDef, type ItemDef } from './catalog';
import { fracture, splitParts, type Piece } from './fracture';
import { Item } from './item';
import { Rubble, sampleOf } from './rubble';
import { model, wholeModel } from './stock';

const MAX_ITEMS = 70;
/** Pieces lighter than this are drawn and tumble, but are too small to trouble a car. kg */
const SOLID = 1.1;
/** Most solid pieces one break may add. */
const SOLID_COUNT = 9;
/** From this weight on, kg, a thing holds together for so many seconds of a hit: all of its weight goes into the car before it flies apart. */
const HEAVY = 30, HOLDS = 0.1;
/** Such a thing sinks into a car over many steps. The blows of about so many seconds count together against its `breakAt`. */
const ADDS = 0.25;
/** How many ways there are for one thing to break. */
const WAYS = 3;

const at = new Vector3(), vel = new Vector3(), arm = new Vector3();

/** A light broken-off bit for the effects module to throw about. */
export interface Shard { object: Object3D; position: Vector3; velocity: Vector3; quaternion: Quaternion; half: Vector3 }

/** Owns loose objects: spawning, breaking, shedding parts, tidying up. */
export class ItemSystem implements System {
  /** Effects takes the light pieces from here. */
  onShard?: (s: Shard) => void;
  /** Draws the broken pieces. Whoever moves them last calls `sync()`. */
  rubble!: Rubble;
  private hurt = new Map<Item, { impulse: number; point: Vector3; normal: Vector3 }>();
  private broken = new Map<string, Piece[][]>();
  /** What heavy things have taken lately, N s. */
  private strained = new WeakMap<Item, { sum: number; at: number }>();
  /** Heavy things that have been hit too hard and are about to come apart. */
  private giving = new Map<Item, { left: number; blow: number; spot: Vector3 }>();

  init(ctx: GameContext): void {
    this.rubble = new Rubble(ctx.scene);
    const touch = (i: Item, impulse: number, point: Vector3, normal: Vector3) => {
      i.airborne = false;
      const h = this.hurt.get(i);
      if (!h) this.hurt.set(i, { impulse, point: point.clone(), normal: normal.clone() });
      else if (impulse > h.impulse) { h.impulse = impulse; h.point.copy(point); h.normal.copy(normal); }
    };
    ctx.events.on('itemHitVehicle', (e) => touch(e.item, e.impulse, e.point, e.normal));
    ctx.events.on('itemHitWorld', (e) => touch(e.item, e.impulse, e.point, e.normal));
    ctx.events.on('wheelDetached', ({ vehicle: v, wheel: w }) => {
      const it = this.spawn(ctx, wheelDef(v.spec.wheelRadius), w.pos, new Quaternion().setFromRotationMatrix(v.matrix),
        v.velocity.clone().add(new Vector3(0, 1.5, 0)).addScaledVector(new Vector3().setFromMatrixColumn(v.matrix, 0), Math.sign(w.x) * 3),
        new Vector3().setFromMatrixColumn(v.matrix, 0).multiplyScalar(w.spinRate));
      it.airborne = false;
    });
  }

  spawn(ctx: GameContext, def: ItemDef, p: Vector3, q: Quaternion, v: Vector3, spin: Vector3): Item {
    if (ctx.items.length >= MAX_ITEMS) this.remove(ctx, this.leastMissed(ctx));
    const it = new Item(def);
    it.launch(p, q, v, spin);
    ctx.items.push(it);
    ctx.physics.add(it.body);
    ctx.scene.add(it.object);
    return it;
  }

  /** Old rubble goes before anything the player threw whole. */
  private leastMissed(ctx: GameContext): Item {
    return ctx.items.find((i) => i.def.id === 'piece') ?? ctx.items[0];
  }

  remove(ctx: GameContext, it: Item): void {
    const i = ctx.items.indexOf(it);
    if (i >= 0) ctx.items.splice(i, 1);
    ctx.physics.remove(it.body);
    ctx.scene.remove(it.object);
  }

  clear(ctx: GameContext): void { this.hurt.clear(); this.giving.clear(); for (const i of [...ctx.items]) this.remove(ctx, i); }

  /** One of the ways an item breaks. Cutting it up takes up to 0.1 s, so `samples()` does all of that before the game starts. */
  private pieces(random: () => number, def: ItemDef): Piece[] | null {
    if (!def.breaks) return null;
    let ways = this.broken.get(def.id);
    if (!ways) this.broken.set(def.id, (ways = []));
    if (ways.length >= WAYS) return ways[Math.floor(random() * WAYS)];
    const { how, count, inside } = def.breaks, o = wholeModel(def), way = how === 'parts' ? splitParts(o) : fracture(o, count, inside(), random);
    ways.push(way);
    return way;
  }

  /** Cuts up all these things ahead of time, and returns one of each, whole and in pieces, for the picture that gets their shaders ready. */
  samples(defs: readonly ItemDef[]): Object3D {
    const out = new Group(), dice = mulberry(5), seen = new Set<Material>();
    for (const d of defs) {
      out.add(model(d));
      for (let i = 0; i < WAYS; i++) for (const p of this.pieces(dice, d) ?? []) p.object.traverse((o) => {
        const m = o as Mesh, mat = m.material as Material;
        if (m.isMesh && !seen.has(mat)) { seen.add(mat); out.add(sampleOf(m)); }
      });
    }
    return out;
  }

  postStep(ctx: GameContext, dt: number): void {
    for (const [it, h] of this.hurt) this.damage(ctx, it, h.impulse, h.point, h.normal);
    this.hurt.clear();
    for (const [it, g] of this.giving) if ((g.left -= dt) <= 0) { this.giving.delete(it); if (ctx.items.includes(it)) this.burst(ctx, it, g); }
    for (const it of [...ctx.items]) {
      it.age += dt;
      it.sync();
      if (it.airborne && ctx.weather) blow(it, ctx.weather, dt);
      if (it.age > 90 || it.position.y < -10) this.remove(ctx, it);
    }
  }

  render(ctx: GameContext): void { for (const it of ctx.items) it.bend(); }

  private damage(ctx: GameContext, it: Item, impulse: number, point: Vector3, normal: Vector3): void {
    const d = it.def, r = ctx.random, blow = impulse / d.mass;
    if (!ctx.items.includes(it)) return;
    if (blow > 1.2) it.crumple(point, normal, impulse);
    // Inside a car it stays whole, but gas, smoke and rockets still get out.
    if (it.aboard && !d.trick) return;
    // Loose parts go one at a time, the next one only to a hard enough knock.
    if (d.sheds && it.shed < d.sheds.length && blow > 2.4 + it.shed * 0.7) {
      const { part, mass } = d.sheds[it.shed++], o = it.detach(part);
      if (o) this.release(ctx, it, { ...o, share: mass / d.mass }, r, 1.6);
    }
    if (!d.breakAt || it.spent) return;
    let load = impulse;
    if (d.mass >= HEAVY && blow > 0.5) {
      const s = this.strained.get(it) ?? { sum: 0, at: ctx.time };
      load = s.sum = s.sum * Math.exp((s.at - ctx.time) / ADDS) + impulse; s.at = ctx.time;
      this.strained.set(it, s);
    }
    if (load < d.breakAt) return;
    it.spent = true;
    const where = { blow, spot: point.clone().sub(it.position) };
    if (d.mass < HEAVY) this.burst(ctx, it, where); else this.giving.set(it, { ...where, left: HOLDS });
  }

  /** It has done its work and comes apart. */
  private burst(ctx: GameContext, it: Item, { blow, spot }: { blow: number; spot: Vector3 }): void {
    const d = it.def, r = ctx.random;
    ctx.events.emit('itemBroke', { item: it, point: spot.clone().add(it.position), velocity: it.velocity });
    if (!d.breaks) return;
    const off = d.sheds?.slice(0, it.shed).map((s) => s.part) ?? [], pieces = this.pieces(r, d)!.filter((p) => !p.name || !off.includes(p.name));
    pieces.forEach((p, i) => {
      const object = p.object.clone();
      this.rubble.adopt(object);
      this.release(ctx, it, { ...p, object }, r, (0.6 + blow * 0.12) * (1 - p.share), i < SOLID_COUNT);
    });
    this.remove(ctx, it);
  }

  /** Sets a piece free where it sat, moving with the whole plus a push outward. */
  private release(ctx: GameContext, from: Item, p: Piece, r: () => number, burst: number, maySolid = true): void {
    const mass = p.share * from.def.mass, q = from.object.quaternion;
    from.toWorld(p.centre, at);
    arm.copy(at).sub(from.position);
    const l = arm.length() || 1;
    vel.copy(from.velocity).addScaledVector(arm, (burst / l) * (0.4 + r()));
    vel.x += (r() - 0.5) * burst; vel.y += r() * burst * 0.9; vel.z += (r() - 0.5) * burst;
    const half = p.half.clone(), spin = new Vector3(r() - 0.5, r() - 0.5, r() - 0.5).multiplyScalar(burst * 7);
    // Move the mesh so the piece's middle is its origin (cut pieces already are).
    let object = p.object;
    if ((object as Mesh).isMesh || object.name) object = centred(object, p.centre);
    if (!maySolid || mass < SOLID) { this.onShard?.({ object, position: at.clone(), velocity: vel.clone(), quaternion: q.clone(), half }); return; }
    const rad = Math.max(0.018, Math.min(half.x, half.y, half.z) * 0.8), k = (v: number) => Math.max(rad * 1.15, v * 0.88);
    const def: ItemDef = {
      id: 'piece', name: from.def.name, mass, size: Math.max(half.x, half.y, half.z) * 0.8, spheres: corners(k(half.x), k(half.y), k(half.z), rad),
      sharpness: from.def.sharpness, friction: Math.max(0.5, from.def.friction), restitution: 0.06, sound: from.def.sound, build: () => object,
    };
    this.spawn(ctx, def, at.clone(), q.clone(), vel.clone(), spin).airborne = false;
  }
}

/** Wraps a detached part so that `centre` (in the old parent's frame) becomes the origin. */
function centred(o: Object3D, centre: Vector3): Object3D {
  const g = new Group();
  o.position.sub(centre); g.add(o);
  return g;
}

/** What the wind adds to the fall of a thing. Drag in still air is left out, so on a calm day throws go as they always did. */
function blow(it: Item, { wind: { x, z } }: Weather, dt: number): void {
  if (!x && !z) return;
  const v = it.velocity, rx = x - v.x, rz = z - v.z, against = Math.hypot(rx, v.y, rz), still = v.length();
  // Half the density of air, times the drag of something blunt, times its outline.
  const k = ((0.6 * 0.9 * Math.PI * it.def.size ** 2) / it.def.mass) * dt, b = it.body.v;
  const ax = k * (against * rx + still * v.x), ay = -k * (against - still) * v.y, az = k * (against * rz + still * v.z);
  for (let i = 0; i < b.length; i += 3) { b[i] += ax; b[i + 1] += ay; b[i + 2] += az; }
}
