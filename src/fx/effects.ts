import { Color, MeshPhysicalMaterial, MeshStandardMaterial, SphereGeometry, Vector3 } from 'three';
import type { GameContext, System } from '../core/context';
import type { Spill } from '../throwing/catalog';
import { coverAt } from '../core/weather';
import { quality } from '../graphics/quality';
import type { Item } from '../throwing/item';
import { BRIDGE, wrap } from '../world/road';
import type { ItemSystem } from '../throwing/items';
import { topline } from '../vehicles/shape';
import { MAX_SPLATS, type Vehicle } from '../vehicles/vehicle';
import type { Tricks } from '../throwing/tricks';
import { Bees } from './bees';
import type { Burning } from './burning';
import { Chunks, crumb, Shards } from './debris';
import { Dozens } from './dozens';
import { Linen } from './linen';
import { Marks } from './marks';
import { Ropes } from './ropes';
import { Smoke, Sparks } from './smoke';
import { Surfaces } from './surfaces';

const v3 = new Vector3(), lo = new Vector3(), hi = new Vector3(), GREY = new Color(0xa8a298), tint = new Color();
/** Industrial glue: thick, pale, a little yellow. */
const GLUE = 0xe3d8b0;
/** Broken stuff ground fine loses most of its colour. */
const dustOf = (color: number) => tint.set(color).lerp(GREY, 0.72).getHex();

/** Watches events and sliding tyres and throws up smoke, sparks, glass, spills and marks. */
export class Effects implements System {
  private glass!: Chunks; private bits!: Chunks; private wet!: Chunks; private shards!: Shards;
  private smoke!: Smoke; private sparks!: Sparks; private marks!: Marks;
  private surfaces = new Surfaces();
  private owed = 0;
  /** The car each item last touched, and when. */
  private struck = new WeakMap<object, { vehicle: Vehicle; time: number }>();
  private leaking = new Map<Vehicle, number>();
  private jets: { item: { position: Vector3; velocity: Vector3 }; left: number; color: number }[] = [];
  /** Gas or smoke that streams out of an item, seconds left. */
  private vents: { item: Item; left: number; what: 'gas' | 'smoke' }[] = [];
  private rockets: { at: Vector3; v: Vector3; left: number }[] = [];
  private bees!: Bees;
  private dozens!: Dozens;
  private ropes!: Ropes;
  private linen!: Linen;

  /** Someone breaking wind: where, and for how long it has gone on out of how long. */
  private wind = { at: new Vector3(), t: 1, seconds: 0 };

  constructor(private items?: ItemSystem, private fires?: Burning, private tricks?: Tricks) {}

  init(ctx: GameContext): void {
    const r = ctx.random, on = ctx.events, rnd = (s: number) => (r() - 0.5) * 2 * s;
    // Tempered glass breaks into dice a few millimetres across, green-white and very bright in the sun.
    this.glass = new Chunks(5200, crumb(1, 0.85), new MeshPhysicalMaterial({ color: 0xd5ebe4, roughness: 0.04, transparent: true, opacity: 0.8, clearcoat: 1, envMapIntensity: 2.2, flatShading: true }), 0.28, 0.12);
    this.glass.mesh.castShadow = false;
    this.bits = new Chunks(1500, crumb(5, 0.55), new MeshStandardMaterial({ roughness: 0.85, metalness: 0.05, flatShading: true }), 0.25, 0.16);
    this.wet = new Chunks(700, new SphereGeometry(0.5, 7, 5).scale(1, 1.25, 1), new MeshPhysicalMaterial({ roughness: 0.12, clearcoat: 1 }), 0, 1, true);
    this.shards = new Shards(ctx.scene); this.smoke = new Smoke(900, r); this.sparks = new Sparks(1400); this.marks = new Marks(ctx.scene, r); this.bees = new Bees(ctx.scene); this.dozens = new Dozens(ctx.scene); this.ropes = new Ropes(ctx.scene); this.linen = new Linen(ctx.scene);
    ctx.scene.add(this.glass.mesh, this.bits.mesh, this.wet.mesh, this.smoke.mesh, this.sparks.mesh);
    this.wet.onLand = (x, _y, z, size, color, car) => { if (!car && r() < 0.75) this.marks.wet.add(x, z, size * (5 + r() * 9), color); };
    if (this.items) this.items.onShard = (s) => this.shards.add(s, r);

    on.on('glassBroke', ({ vehicle: v, pane, point }) => this.shatter(ctx, v, pane, point));
    on.on('glassCracked', ({ vehicle: v, point }) => {
      for (let i = 0; i < 40; i++) this.glass.add(point.x + rnd(0.1), point.y + 0.03, point.z + rnd(0.1), v.velocity.x + rnd(2), v.velocity.y + 1 + r() * 2.5, v.velocity.z + rnd(2), 0.003 + r() * 0.004, 20, 0xffffff, r);
    });
    on.on('lampBroke', ({ vehicle: v, point }) => {
      for (let i = 0; i < 45; i++) this.glass.add(point.x + rnd(0.1), point.y + rnd(0.05), point.z + rnd(0.1), v.velocity.x * 0.8 + rnd(2.4), 0.5 + r() * 2.2, v.velocity.z * 0.8 + rnd(2.4), 0.004 + r() * r() * 0.02, 60, 0xffffff, r);
    });
    on.on('itemHitVehicle', ({ item, vehicle }) => { this.struck.set(item, { vehicle, time: ctx.time }); });
    on.on('itemBroke', ({ item, velocity, point }) => {
      const { pieces: c, spill, bursts, size } = item.def, p = item.position;
      if (c) {
        const pool = c.wet ? this.wet : this.bits;
        for (let i = 0; i < c.count; i++) {
          const k = c.size * (0.25 + 1.1 * r() * r());
          pool.add(p.x + rnd(size * 0.7), Math.max(0.03, p.y + rnd(size * 0.5)), p.z + rnd(size * 0.7), velocity.x * 0.5 + rnd(3.2), Math.abs(velocity.y) * 0.15 + r() * 3.4, velocity.z * 0.5 + rnd(3.2), k, 60, c.color, r);
        }
        if (!c.wet) for (let i = 0; i < 9; i++) this.smoke.add({ x: point.x + rnd(0.15), y: point.y + 0.1, z: point.z + rnd(0.15), vx: velocity.x * 0.2 + rnd(1.5), vy: 0.3 + r(), vz: velocity.z * 0.2 + rnd(1.5), size: 0.12 + size * 0.5, grow: 1.1, life: 0.8 + r() * 1.2, color: dustOf(c.color), alpha: 0.18, rise: -0.1, drag: 2.4 }, r);
      }
      if (spill) this.burst(spill, p, velocity, r);
      const hit = this.struck.get(item);
      if (spill && hit && ctx.time - hit.time < 0.1) this.splat(hit.vehicle, p, spill);
      if (spill?.kind === 'foam') this.jets.push({ item, left: 4.5, color: spill.color });
      if (bursts) for (let i = 0; i < 30; i++) this.sparks.add(p.x, p.y, p.z, rnd(6), r() * 6, rnd(6), 0.15 + r() * 0.3);
    });
    on.on('tetherSnapped', ({ point: p }) => { for (let i = 0; i < 18; i++) this.sparks.add(p.x, p.y, p.z, rnd(5), 1 + r() * 4, rnd(5), 0.2 + r() * 0.4); });
    on.on('pelletHit', ({ kind, vehicle: v, point: p, speed, burst }) => {
      const vx = v?.velocity.x ?? 0, vz = v?.velocity.z ?? 0;
      if (kind === 'egg') {
        // Yolk and bits of shell fly on, and the rest runs.
        for (let i = 0; i < 9; i++) this.wet.add(p.x, p.y + 0.02, p.z, vx * 0.8 + rnd(2.6), 0.4 + r() * 2.2, vz * 0.8 + rnd(2.6), 0.004 + r() * r() * 0.016, 4, r() < 0.5 ? 0xe8a81c : 0xe9e2c8, r);
        for (let i = 0; i < 6; i++) this.bits.add(p.x + rnd(0.03), p.y + 0.02, p.z + rnd(0.03), vx * 0.9 + rnd(2.4), 0.5 + r() * 2, vz * 0.9 + rnd(2.4), 0.006 + r() * 0.01, 60, i % 3 ? 0xc98f63 : 0xf3ece0, r);
        if (!v) this.marks.wet.add(p.x, p.z, 0.1, 0xd9a93a, 0.2 + r() * 0.12, 0.5);
        return;
      }
      if (kind === 'can' && burst) {
        for (let i = 0; i < 14; i++) this.wet.add(p.x, Math.max(0.03, p.y), p.z, vx * 0.7 + rnd(3), 0.8 + r() * 4.2, vz * 0.7 + rnd(3), 0.004 + r() * r() * 0.018, 4, 0x8c2a55, r);
        this.smoke.add({ x: p.x, y: p.y + 0.05, z: p.z, vx: vx * 0.6 + rnd(1), vy: 1.4 + r(), vz: vz * 0.6 + rnd(1), size: 0.07, grow: 0.9, life: 0.35 + r() * 0.3, color: 0xf6dbe6, alpha: 0.3, rise: -2 }, r);
        if (!v) this.marks.wet.add(p.x, p.z, 0.12, 0x3a1424, 0.3 + r() * 0.3, 0.7);
      }
      // It takes a flake of paint with it.
      if (v && speed > 8) for (let i = 0; i < 3; i++) this.bits.add(p.x, p.y + 0.02, p.z, vx * 0.85 + rnd(2), 0.6 + r() * 2, vz * 0.85 + rnd(2), 0.003 + r() * 0.006, 30, v.color.getHex(), r);
    });
    on.on('vehicleHit', ({ vehicle: v, other, surface, impulse, speed, slide, point }) => {
      const hard = !!other || surface !== 'grass', vx = v.velocity.x, vz = v.velocity.z;
      const n = hard && slide > 3 ? Math.min(26, 1.5 + impulse / 450) : 0;
      for (let i = 0; i < n; i++) this.sparks.add(point.x + rnd(0.1), Math.max(0.03, point.y), point.z + rnd(0.1), vx * (0.4 + r() * 0.6) + rnd(2.6), 0.4 + r() * r() * 6, vz * (0.4 + r() * 0.6) + rnd(2.6), 0.25 + r() * 0.9);
      if (speed > 4 && impulse > 1500) {
        const k = Math.min(14, impulse / 1500);
        for (let i = 0; i < k * 2; i++) this.bits.add(point.x + rnd(0.2), point.y + rnd(0.15) + 0.05, point.z + rnd(0.2), vx * 0.8 + rnd(4.5), 0.6 + r() * 4, vz * 0.8 + rnd(4.5), 0.012 + r() * r() * 0.085, 70, [0x0d0d0e, 0x0d0d0e, 0x3b3d40, v.color.getHex()][Math.floor(r() * 4)], r);
        // Dirt shaken loose, then a haze that hangs.
        for (let i = 0; i < k; i++) this.smoke.add({ x: point.x + rnd(0.4), y: point.y + rnd(0.2), z: point.z + rnd(0.4), vx: vx * 0.45 + rnd(2.4), vy: 0.4 + r() * 1.4, vz: vz * 0.45 + rnd(2.4), size: 0.25 + r() * 0.3, grow: 1.5, life: 1 + r() * 2, color: r() < 0.6 ? 0x8d8376 : 0x6a655e, alpha: 0.32, rise: 0.05 }, r);
        for (let i = 0; i < k * 3; i++) this.glass.add(point.x + rnd(0.2), point.y + 0.05, point.z + rnd(0.2), vx * 0.8 + rnd(4), 0.5 + r() * 3, vz * 0.8 + rnd(4), 0.004 + r() * 0.012, 60, r() < 0.25 ? 0xff9a3a : 0xffffff, r);
      }
      if (surface === 'grass' && slide > 2) {
        this.smoke.add({ x: point.x, y: point.y + 0.15, z: point.z, vx: vx * 0.35 + rnd(1), vy: 0.8 + r() * 1.4, vz: vz * 0.35 + rnd(1), size: 0.35, grow: 1.7, life: 1.2 + r(), color: 0x5d4a32, alpha: 0.5, rise: -0.3 }, r);
        for (let i = 0; i < 4; i++) this.bits.add(point.x + rnd(0.2), point.y + 0.08, point.z + rnd(0.2), vx * 0.6 + rnd(2), 1 + r() * 4, vz * 0.6 + rnd(2), 0.015 + r() * 0.06, 60, r() < 0.4 ? 0x35491d : 0x3a2a18, r);
      }
    });
    on.on('itemHitVehicle', ({ item, impulse, speed, point, vehicle: v }) => {
      if (speed < 5 || impulse < 40) return;
      const metal = ['steel', 'tin', 'stone'].includes(item.def.sound ?? 'stone');
      if (metal) for (let i = 0; i < Math.min(16, impulse / 14); i++) this.sparks.add(point.x, point.y, point.z, v.velocity.x * 0.6 + rnd(4), 0.6 + r() * 3.4, v.velocity.z * 0.6 + rnd(4), 0.12 + r() * 0.35);
      // Flakes of paint and the dust every car carries.
      for (let i = 0; i < Math.min(14, impulse / 18); i++) this.bits.add(point.x + rnd(0.1), point.y + 0.03, point.z + rnd(0.1), v.velocity.x * 0.8 + rnd(3), 0.8 + r() * 3, v.velocity.z * 0.8 + rnd(3), 0.004 + r() * 0.012, 40, v.color.getHex(), r);
      for (let i = 0; i < 3; i++) this.smoke.add({ x: point.x + rnd(0.2), y: point.y + 0.08, z: point.z + rnd(0.2), vx: v.velocity.x * 0.7, vy: 0.5 + r(), vz: v.velocity.z * 0.7, size: 0.2, grow: 1.2, life: 0.6 + r() * 0.5, color: 0x9c9488, alpha: 0.2 }, r);
    });
    on.on('bodyLanded', ({ position: p, speed }) => {
      const k = Math.min(1, speed / 10);
      for (let i = 0; i < 4 + 7 * k; i++) this.smoke.add({ x: p.x + rnd(0.35), y: Math.max(0.08, p.y - 0.35) + r() * 0.12, z: p.z + rnd(0.5), vx: rnd(1.6), vy: 0.2 + r() * 0.6, vz: rnd(2), size: 0.16 + r() * 0.16, grow: 1.1, life: 0.7 + r() * 1.1, color: 0x9c9488, alpha: 0.2 * (0.5 + 0.5 * k), rise: 0.03, drag: 2.2 }, r);
    });
    on.on('itemDragged', ({ item: { def }, vehicle: v, point: p, speed, force }) => {
      if (!force) return;
      // It throws up sparks, crumbs and dust all along the way it has gone since the last time.
      const k = Math.min(1, speed / 22), vx = v.velocity.x, vz = v.velocity.z, steel = def.sound === 'steel' || def.sound === 'tin', dirt = this.dry(ctx, p.x, p.z) ? 1 : 0;
      const x = (u: number) => p.x - vx * 0.06 * u + rnd(def.size * 0.7), z = (u: number) => p.z - vz * 0.06 * u + rnd(0.15);
      if (steel) for (let i = 0; i < 18 * k; i++) { const u = r(), f = 0.2 + 0.6 * r(); this.sparks.add(x(u), p.y + 0.03, z(u), vx * f + rnd(2.8), 0.6 + 4 * r() * r(), vz * f + rnd(2.8), 0.2 + 0.5 * r()); }
      if (r() < 0.75 * k) this.smoke.add({ x: x(r()), y: p.y + 0.08, z: z(r()), vx: vx * 0.35 + rnd(0.7), vy: 0.3 + r() * 0.5, vz: vz * 0.35 + rnd(0.7), size: 0.13, grow: 0.95, life: 0.6 + r() * 0.9, color: dirt ? 0xa8a49c : 0xe4e8ea, alpha: steel ? 0.12 : 0.24 }, r);
      if (!steel && def.pieces) for (let i = 0; i < 2.5 * k; i++) this.bits.add(x(r()), p.y + 0.05, z(r()), vx * 0.5 + rnd(2), 1 + r() * 2.5, vz * 0.5 + rnd(2), def.pieces.size * (0.3 + 0.5 * r()), 60, def.pieces.color, r);
      if (dirt && !steel && r() < 0.6 * k) this.marks.dry.add(x(r()), p.z - vz * 0.03, 0.18 + 0.2 * r(), def.pieces?.color ?? 0x8d8a84);
    });
    const dusty = new WeakMap<Item, number>();
    on.on('itemHitWorld', ({ item, impulse, speed, point, surface }) => {
      // What slides along touches the road in every step. It need not vanish in its own dust.
      const since = Math.abs(ctx.time - (dusty.get(item) ?? -9)), some = since < 0.7 ? 0.3 : 1;
      if (speed < 4 || since < 0.09) return;
      dusty.set(item, ctx.time);
      const k = Math.min(1, impulse / 500), dirt = surface === 'grass';
      if (item.def.sound === 'steel' || item.def.sound === 'tin') for (let i = 0; i < 10 * k + 2; i++) this.sparks.add(point.x, 0.03 + point.y, point.z, item.velocity.x * 0.5 + rnd(3), r() * 3, item.velocity.z * 0.5 + rnd(3), 0.1 + r() * 0.3);
      for (let i = 0; i < (3 + 8 * k) * some; i++) this.smoke.add({ x: point.x + rnd(0.3), y: point.y + 0.08, z: point.z + rnd(0.3), vx: rnd(2.2), vy: 0.2 + r() * 0.8, vz: rnd(2.2), size: 0.12 + 0.2 * k, grow: 0.9 + k, life: 0.7 + r() * 1.1, color: dirt ? 0x5d4a32 : 0x8a857c, alpha: 0.16 + 0.22 * k, rise: 0, drag: 3 }, r);
      if (!dirt) for (let i = 0; i < 10 * k; i++) this.bits.add(point.x + rnd(0.2), point.y + 0.03, point.z + rnd(0.2), rnd(3), 1 + r() * 2.5, rnd(3), 0.004 + r() * 0.014, 60, 0x4a4845, r);
    });
    on.on('engineDied', ({ vehicle }) => this.leaking.set(vehicle, 0));
    on.on('airbagFired', ({ vehicle: v, position: p }) => {
      for (let i = 0; i < 6; i++) this.smoke.add({ x: p.x + rnd(0.2), y: p.y + rnd(0.15), z: p.z + rnd(0.2), vx: v.velocity.x + rnd(0.8), vy: 0.2, vz: v.velocity.z + rnd(0.8), size: 0.15, grow: 0.5, life: 1.5 + r(), color: 0xe9e7e0, alpha: 0.3 }, r);
    });
    on.on('tackle', ({ position: p }) => {
      // Dry grass and dust off the ground they are about to hit.
      for (let i = 0; i < 24; i++) this.bits.add(p.x + rnd(0.5), p.y - 0.8, p.z + rnd(0.5), rnd(2), 1 + r() * 2.5, rnd(2), 0.005 + r() * 0.012, 60, i % 3 ? 0x8a8248 : 0x4c3d28, r);
    });
    on.on('petrolLit', ({ point: p, radius, vehicle: v }) => {
      const vx = v?.velocity.x ?? 0, vz = v?.velocity.z ?? 0;
      // A ball of black smoke rolls up out of the flash, and burning drops fly.
      for (let i = 0; i < 9; i++) this.smoke.add({ x: p.x + rnd(radius * 0.4), y: p.y + 0.8 + r() * 0.8, z: p.z + rnd(radius * 0.4), vx: vx * 0.4 + rnd(1.2), vy: 2.2 + r() * 2.4, vz: vz * 0.4 + rnd(1.2), size: 0.3 + r() * 0.25, grow: 1.1, life: 1.2 + r() * 1.6, color: 0x2a2622, alpha: 0.3, rise: 1.2, drag: 1.3 }, r);
      for (let i = 0; i < 34; i++) this.sparks.add(p.x + rnd(0.2), p.y + 0.1, p.z + rnd(0.2), vx * 0.6 + rnd(4.5), 1 + r() * 4, vz * 0.6 + rnd(4.5), 0.3 + r() * 0.6);
      if (!v) this.marks.dry.add(p.x, p.z, radius * 2.3, 0x0b0908);
    });
    on.on('oilSpilt', ({ point: p, radius, glue }) => {
      const color = glue ? GLUE : 0x0a0805;
      // A pool has a dark middle and a thin edge, so it takes a few splashes on top of one another.
      this.marks.wet.add(p.x, p.z, radius * 0.9, color, radius * 2.7, glue ? 2 : 1.2);
      // Glue is too thick to run thin anywhere.
      if (glue) for (let i = 0; i < 9; i++) { const a = i * 2.4, k = radius * (0.2 + 0.07 * i); this.marks.wet.add(p.x + Math.cos(a) * k, p.z + Math.sin(a) * k, radius * 0.5, color, radius * (1.5 - 0.06 * i), 1.6); }
      else for (let i = 0; i < 3; i++) { const a = r() * 6.28; this.marks.wet.add(p.x + Math.cos(a) * radius * 0.55, p.z + Math.sin(a) * radius * 0.55, radius * 0.4, color, radius * (1.2 + r() * 0.6), 1.6); }
    });
    on.on('itemVents', ({ item, seconds, what }) => { this.vents.push({ item, left: seconds, what }); });
    on.on('rocketFired', ({ point, velocity, seconds }) => {
      this.rockets.push({ at: point.clone(), v: velocity.clone(), left: seconds });
      for (let i = 0; i < 3; i++) this.smoke.add({ x: point.x, y: point.y, z: point.z, vx: rnd(0.8), vy: 0.6, vz: rnd(0.8), size: 0.12, grow: 0.7, life: 0.9 + r(), color: 0xcfcac2, alpha: 0.25 }, r);
    });
    on.on('rocketBurst', ({ point: p, color }) => {
      const n = quality.level === 'low' ? 60 : 110, speed = 8 + 4 * r();
      for (let i = 0; i < n; i++) {
        const y = 1 - (2 * (i + 0.5)) / n, a = i * 2.39996, q = Math.sqrt(1 - y * y), k = speed * (0.82 + 0.3 * r());
        this.sparks.add(p.x, p.y, p.z, Math.cos(a) * q * k, y * k + 1.5, Math.sin(a) * q * k, 0.55 + r() * 0.75, i % 5 ? color : 0xffffff);
      }
      for (let i = 0; i < 4; i++) this.smoke.add({ x: p.x + rnd(0.3), y: p.y + rnd(0.3), z: p.z + rnd(0.3), vx: rnd(2), vy: rnd(1.5), vz: rnd(2), size: 0.35, grow: 1.4, life: 1.2 + r() * 1.2, color: 0xd8d4cc, alpha: 0.2 }, r);
    });
    on.on('blast', ({ point: p }) => {
      const few = quality.level === 'low' ? 0.6 : 1;
      // A ring of dust runs out along the road, black smoke climbs, and scraps of the tank and tarmac fly.
      for (let i = 0; i < 26 * few; i++) { const a = r() * 6.28, k = 9 + r() * 7; this.smoke.add({ x: p.x + Math.cos(a), y: 0.2 + r() * 0.3, z: p.z + Math.sin(a), vx: Math.cos(a) * k, vy: 0.3 + r(), vz: Math.sin(a) * k, size: 0.4 + r() * 0.4, grow: 1.7, life: 0.9 + r() * 1.5, color: 0x9a9184, alpha: 0.3, drag: 3.2 }, r); }
      for (let i = 0; i < 22 * few; i++) this.smoke.add({ x: p.x + rnd(1), y: p.y + 0.6 + r() * 1.6, z: p.z + rnd(1), vx: rnd(3), vy: 3 + r() * 5, vz: rnd(3), size: 0.7 + r() * 0.6, grow: 1.5, life: 2 + r() * 3, color: r() < 0.7 ? 0x25211d : 0x4a443d, alpha: 0.42, rise: 1.4, drag: 1.5 }, r);
      for (let i = 0; i < 130 * few; i++) this.sparks.add(p.x + rnd(0.3), p.y + 0.3, p.z + rnd(0.3), rnd(16), 2 + r() * 13, rnd(16), 0.4 + r() * 1.1);
      for (let i = 0; i < 70; i++) this.bits.add(p.x + rnd(0.4), 0.1 + r() * 0.4, p.z + rnd(0.4), rnd(11), 2 + r() * 11, rnd(11), 0.01 + r() * r() * 0.07, 80, r() < 0.4 ? 0xcfcfc8 : 0x2a2a2b, r);
      this.marks.dry.add(p.x, p.z, 5.5, 0x0b0908);
    });
    on.on('tyreBurst', ({ vehicle: v, point: p }) => {
      const vx = v.velocity.x, vz = v.velocity.z;
      for (let i = 0; i < 7; i++) this.smoke.add({ x: p.x + rnd(0.1), y: 0.15, z: p.z + rnd(0.1), vx: vx * 0.6 + rnd(2.4), vy: 0.5 + r(), vz: vz * 0.6 + rnd(2.4), size: 0.14, grow: 1.6, life: 0.6 + r() * 0.7, color: 0xb9b6b0, alpha: 0.3 }, r);
      for (let i = 0; i < 12; i++) this.bits.add(p.x + rnd(0.1), 0.12, p.z + rnd(0.1), vx * 0.8 + rnd(3.5), 0.8 + r() * 3.5, vz * 0.8 + rnd(3.5), 0.012 + r() * r() * 0.07, 60, 0x0d0d0e, r);
    });
    on.on('fart', ({ position, seconds }) => { this.wind.at.copy(position); this.wind.t = 0; this.wind.seconds = seconds; });
  }

  private shatter(ctx: GameContext, v: Vehicle, pane: 'windshield' | 'rear' | 'left' | 'right', point: Vector3): void {
    const r = ctx.random, rnd = (s: number) => (r() - 0.5) * 2 * s, s = v.spec, w = s.width * 0.4, side = pane === 'left' ? 1 : pane === 'right' ? -1 : 0;
    const [z0, z1] = pane === 'windshield' ? [s.roofFront, s.cowl] : pane === 'rear' ? [s.deck, s.roofRear] : [s.sideGlassEnd, s.cowl - 0.3], lid = Math.min(s.height, s.beltY + 1.4);
    // Windscreens are laminated: a plastic layer holds most of it, and only slivers fly.
    const count = pane === 'windshield' ? 260 : 620, e = v.matrix.elements;
    for (let i = 0; i < count; i++) {
      const u = r(), x = side ? side * w : rnd(w * 0.85), z = z0 + (z1 - z0) * u;
      const y = side ? s.beltY + r() * (lid - s.beltY - 0.1) : s.beltY + (lid - s.beltY) * (pane === 'windshield' ? 1 - u : u);
      const p = v.toWorld(x, y, z, v3), push = 1.7 / (0.3 + p.distanceTo(point)), out = side * (0.6 + r() * 2.4);
      const size = pane === 'windshield' ? 0.002 + r() * r() * 0.012 : 0.0055 + r() * 0.007;
      this.glass.add(p.x, p.y, p.z, v.velocity.x + rnd(1.3) + e[0] * out + (p.x - point.x) * push, v.velocity.y + 0.2 + r() * 2.2, v.velocity.z + rnd(1.3) + e[2] * out + (p.z - point.z) * push, size, 70 + r() * 30, 0xffffff, r);
    }
    v.toWorld(side * w, (s.beltY + s.height) / 2, (z0 + z1) / 2, v3);
    for (let i = 0; i < 5; i++) this.smoke.add({ x: v3.x + rnd(0.3), y: v3.y + rnd(0.15), z: v3.z + rnd(0.3), vx: v.velocity.x * 0.85, vy: 0.4, vz: v.velocity.z * 0.85, size: 0.22, grow: 1.1, life: 0.5 + r() * 0.4, color: 0xdfe8e6, alpha: 0.16 }, r);
  }

  /** What was inside now covers the car. */
  private splat(v: Vehicle, p: Vector3, s: Spill): void {
    if (s.kind === 'water' || s.kind === 'foam') return;
    const l = v.toLocal(p, v3), half = v.spec.length / 2, z = Math.max(-half, Math.min(half, l.z)), y = Math.max(v.spec.clearance, Math.min(topline(v.spec, z), l.y));
    const x = Math.max(-v.spec.width / 2, Math.min(v.spec.width / 2, l.x)), radius = (s.kind === 'powder' ? 0.38 : 0.44) * Math.cbrt(s.litres);
    // A replay sends the same blow again.
    if (v.splats.some((q) => q.color === s.color && Math.hypot(q.x - x, q.y - y, q.z - z) < 0.2)) return;
    if (v.splats.length >= MAX_SPLATS) v.splats.shift();
    v.splats.push({ x, y, z, radius, color: s.color, wet: s.kind === 'powder' ? 0 : s.kind === 'paint' || s.kind === 'oil' ? 1 : 0.7 });
  }

  /** A container gives way. */
  private burst(s: Spill, p: Vector3, v: Vector3, r: () => number): void {
    const rnd = (k: number) => (r() - 0.5) * 2 * k, big = Math.cbrt(s.litres);
    if (s.kind === 'powder' || s.kind === 'foam') {
      for (let i = 0; i < 40; i++) this.smoke.add({
        x: p.x + rnd(0.2), y: p.y + rnd(0.15), z: p.z + rnd(0.2), vx: v.x * 0.35 + rnd(4.2), vy: r() * 3, vz: v.z * 0.35 + rnd(4.2), size: 0.16 + r() * 0.2, grow: 1.5 + r() * 0.7, life: 1.4 + r() * r() * 5.5, color: s.color, alpha: 0.46, rise: -0.12, drag: 2.6,
      }, r);
      if (p.y < 1) for (let i = 0; i < 5; i++) this.marks.dry.add(p.x + rnd(0.7) + v.x * 0.03, p.z + rnd(0.7) + v.z * 0.03, 0.9 + r() * 1.5, s.color);
      return;
    }
    const n = Math.min(240, 45 * s.litres);
    for (let i = 0; i < n; i++) {
      const a = r() * 6.28, h = r() * 5.5;
      this.wet.add(p.x, Math.max(0.06, p.y), p.z, v.x * 0.55 + Math.cos(a) * h, 0.5 + r() * 3.6, v.z * 0.55 + Math.sin(a) * h, 0.006 + r() * r() * 0.034, 6, s.color, r);
    }
    for (let i = 0; i < 8; i++) this.smoke.add({ x: p.x, y: p.y + 0.1, z: p.z, vx: v.x * 0.4 + rnd(2), vy: 0.5 + r(), vz: v.z * 0.4 + rnd(2), size: 0.16, grow: 1.4, life: 0.4 + r() * 0.4, color: s.kind === 'water' ? 0xe4eaee : s.color, alpha: 0.22, rise: -2 }, r);
    if (p.y < 1.2) this.marks.wet.add(p.x + v.x * 0.02, p.z + v.z * 0.02, 0.7 * big, s.color, 1.25 * big, 0.5);
  }

  /** Crumbs of glass and drops are too small to make out in a mirror. */
  mirrored(on: boolean): void { this.dozens?.hide(on); this.ropes?.hide(on); for (const c of [this.glass, this.wet]) if (c) c.mesh.visible = !on; }

  /** Clean road for a new round. */
  clear(): void {
    for (const s of [this.glass, this.bits, this.wet, this.shards, this.smoke, this.sparks, this.marks]) s?.clear();
    this.leaking.clear(); this.jets.length = this.vents.length = this.rockets.length = 0; this.wind.seconds = 0;
  }

  render(ctx: GameContext, dt: number): void {
    if (dt) {
      const r = ctx.random, rnd = (k: number) => (r() - 0.5) * 2 * k;
      this.owed += dt * 40;
      if (this.owed >= 1) { this.owed %= 1; this.trail(ctx, r, rnd); }
      // Only cars near something moving are worth testing.
      lo.set(Infinity, Infinity, Infinity); hi.set(-Infinity, -Infinity, -Infinity);
      for (const c of [this.glass, this.bits, this.wet]) if (c.bounds()) { lo.min(c.lo); hi.max(c.hi); }
      this.shards.bounds(lo, hi);
      this.surfaces.use(ctx.vehicles, lo, hi);
      for (const c of [this.glass, this.bits, this.wet, this.shards]) c.update(dt, this.surfaces);
      this.streak(dt, r, rnd);
      this.sparks.update(dt, ctx.camera.position); this.marks.update(dt, ctx.vehicles, (x, z) => this.dry(ctx, x, z));
    }
    this.items?.rubble.sync();
    this.bees.draw(this.tricks?.swarms ?? [], ctx.time);
    if (this.tricks) { this.dozens.draw(this.tricks.pellets.frame); this.ropes.draw(this.tricks.tethers.frame, ctx.time); this.linen.draw(this.tricks.sheets.frame); }
    this.smoke.update(dt, ctx.time, ctx.camera);
  }

  /** Is the road dry and bare here? Under the bridge it always is. */
  private dry({ weather }: GameContext, x: number, z: number): boolean {
    return Math.abs(wrap(z)) < BRIDGE.halfWidth - 1 || (weather.wet < 0.4 && coverAt(weather, x) < 0.15);
  }

  /** Rockets on their way: a hot tail and a thread of smoke. Moves them just as `Unruly` does. */
  private streak(dt: number, r: () => number, rnd: (k: number) => number): void {
    for (const q of this.rockets) {
      q.left -= dt; q.v.y -= 2.5 * dt; q.at.addScaledVector(q.v, dt);
      if (q.at.y < 0.1) { q.at.y = 0.1; q.v.y = Math.abs(q.v.y) * 0.4; }
      for (let i = 0; i < 3; i++) this.sparks.add(q.at.x, q.at.y, q.at.z, q.v.x * 0.25 + rnd(1.2), q.v.y * 0.25 + rnd(1.2), q.v.z * 0.25 + rnd(1.2), 0.12 + r() * 0.3, 0xffb347);
      if (r() < dt * 26) this.smoke.add({ x: q.at.x, y: q.at.y, z: q.at.z, vx: rnd(0.3), vy: 0.1, vz: rnd(0.3), size: 0.08, grow: 0.5, life: 0.9 + r() * 0.8, color: 0xd8d4cc, alpha: 0.2 }, r);
    }
    this.rockets = this.rockets.filter((q) => q.left > 0);
  }

  /** What streams out of tanks and tins. */
  private vent(r: () => number, rnd: (k: number) => number): void {
    const low = quality.level === 'low';
    for (const o of this.vents) {
      o.left -= 1 / 40;
      const { item: { position: p, velocity: u } } = o;
      if (o.what === 'gas') {
        // White with cold, straight out of the valve.
        const d = o.item.toWorld(v3.set(0, 1, 0), lo).sub(p), k = Math.min(1, o.left), s = o.item.def.size * 1.6;
        for (let i = 0; i < 2; i++) this.smoke.add({ x: p.x + d.x * s, y: p.y + d.y * s, z: p.z + d.z * s, vx: u.x + d.x * 13 + rnd(1.2), vy: u.y + d.y * 13 + rnd(1.2), vz: u.z + d.z * 13 + rnd(1.2), size: 0.05, grow: 1.6, life: 0.35 + r() * 0.7, color: 0xf0f4f7, alpha: 0.4 * k, drag: 3.5 }, r);
      } else if (r() < (low ? 0.55 : 0.9)) {
        // Fewer but larger clouds where drawing is dear.
        const a = r() * 6.28, k = 1 + r() * 2.6;
        this.smoke.add({ x: p.x, y: Math.max(0.12, p.y), z: p.z, vx: Math.cos(a) * k, vy: 0.7 + r() * 1.3, vz: Math.sin(a) * k * 2.7, size: low ? 0.6 : 0.35, grow: low ? 0.85 : 0.75, life: 5 + r() * 3.5, color: r() < 0.7 ? 0xcf7034 : 0xb85a22, alpha: 0.62, rise: 0.1, drag: 0.55 }, r);
      }
    }
    this.vents = this.vents.filter((o) => o.left > 0);
  }

  /** Steady sources, 40 times a second: tyres, radiators, leaks, extinguishers. */
  private trail(ctx: GameContext, r: () => number, rnd: (k: number) => number): void {
    this.vent(r, rnd);
    const w = this.wind;
    if (w.t < w.seconds) {
      // Like its sound: it swells again halfway and ends in sputters.
      const u = (w.t += 1 / 40) / w.seconds, hard = u > 0.75 ? (Math.sin(u * 90) > 0 ? 0.8 : 0) : 0.6 + 0.4 * Math.sin(u * 9 - 1);
      if (r() < 0.8 * hard) this.smoke.add({ x: w.at.x + rnd(0.08), y: w.at.y + rnd(0.04), z: w.at.z + rnd(0.08), vx: rnd(0.9), vy: 0.1 + r() * 0.5, vz: rnd(0.9), size: 0.07, grow: 0.42, life: 1 + r() * 1.3, color: 0x868a50, alpha: 0.2 * hard, rise: 0.25, drag: 2.2 }, r);
    }
    // Petrol burns with a lot of soot. Clothes that have just gone out only smoulder.
    const plenty = quality.level === 'low' ? 0.5 : 1;
    for (const f of this.fires?.shown ?? []) {
      const u = f.car?.velocity, big = f.radius * f.heat;
      if (r() < Math.min(0.75, 0.16 + 0.32 * big) * plenty) this.smoke.add({ x: f.at.x + rnd(f.radius * 0.5), y: f.at.y + 0.5 + 0.7 * big, z: f.at.z + rnd(f.radius * 0.5), vx: (u?.x ?? 0) * 0.5 + rnd(0.4), vy: 1.5 + r() * 1.3, vz: (u?.z ?? 0) * 0.5 + rnd(0.4), size: 0.16 + 0.17 * big, grow: 0.85, life: 2 + r() * 2.2, color: r() < 0.7 ? 0x221f1c : 0x3b3733, alpha: 0.08 + 0.2 * Math.min(1, big), rise: 0.9, drag: 0.7 }, r);
      if (r() < 0.05 * f.heat) this.sparks.add(f.at.x + rnd(f.radius * 0.6), f.at.y + 0.3, f.at.z + rnd(f.radius * 0.6), (u?.x ?? 0) * 0.6 + rnd(1), 2 + r() * 2.5, (u?.z ?? 0) * 0.6 + rnd(1), 0.3 + r() * 0.4);
    }
    for (const t of this.fires?.torches() ?? []) if (t.fume > 0.02 && r() < 0.5 * t.fume * plenty) {
      const k = Math.floor(r() * t.count) * 3;
      this.smoke.add({ x: t.joints[k], y: t.joints[k + 1] + 0.14, z: t.joints[k + 2], vx: rnd(0.2), vy: 0.4 + r() * 0.5, vz: rnd(0.2), size: 0.05, grow: 0.34, life: 1 + r() * 1.4, color: 0x6f6b67, alpha: 0.12 * (0.4 + 0.6 * t.fume), rise: 0.6, drag: 1.4 }, r);
    }
    for (const v of ctx.vehicles) {
      const vx = v.velocity.x, vz = v.velocity.z;
      // Tyres that came through glue leave some of it on the road, less and less.
      for (const w of v.wheels) if (w.tack > 0.25 && w.attached && v.speed > 1.5 && w.pos.y < v.spec.wheelRadius + 0.15 && r() < v.speed / 38) this.marks.wet.add(w.pos.x, w.pos.z, (0.12 + 0.16 * r()) * (0.6 + w.tack), GLUE);
      for (const w of v.wheels) if (w.attached && w.slip > 3.5 && w.pos.y < v.spec.wheelRadius + 0.15 && r() < Math.min(1, w.slip / 14))
        // Rubber smokes on a dry road. Else it is water or snow that a sliding wheel throws up.
        if (!this.dry(ctx, w.pos.x, w.pos.z)) this.smoke.add({ x: w.pos.x + rnd(0.15), y: 0.1, z: w.pos.z + rnd(0.15), vx: vx * 0.55 + rnd(1.4), vy: 0.5 + r() * 1.1, vz: vz * 0.55 + rnd(1.4), size: 0.1 + r() * 0.1, grow: 1.5, life: 0.35 + r() * 0.5, color: ctx.weather.snow ? 0xe6eaf0 : 0xc3c8cd, alpha: Math.min(0.3, 0.06 + w.slip * 0.012), rise: -1.2 }, r);
        else this.smoke.add({ x: w.pos.x + rnd(0.1), y: 0.14, z: w.pos.z + rnd(0.1), vx: vx * 0.3 + rnd(0.7), vy: 0.35 + r() * 0.5, vz: vz * 0.3 + rnd(0.7), size: 0.18 + r() * 0.12, grow: 1.35, life: 1.1 + r() * 2.2, color: 0xd6d7d9, alpha: Math.min(0.34, 0.05 + w.slip * 0.014), rise: 0.35 }, r);
      if (v.speed > 4 && r() < 0.5) for (const c of [this.glass, this.bits]) c.stir(v.position.x, v.position.z, v.spec.width * 0.5, vx, vz, r);
      if (v.engineAlive || v.spec.crewless) continue;
      const age = (this.leaking.get(v) ?? 0) + 1 / 40;
      this.leaking.set(v, age);
      // Coolant boils off hard at first, then dribbles away.
      const steam = Math.exp(-age / 25);
      if (!v.fire && r() < 0.55 * steam) {
        v.toWorld(rnd(0.5), v.spec.noseY + 0.05, v.spec.rearEngine ? -v.spec.length / 2 : v.spec.frontAxle + 0.2, v3);
        this.smoke.add({ x: v3.x, y: v3.y, z: v3.z, vx: vx * 0.6 + rnd(0.4), vy: 0.9 + r() * 1.3 * steam, vz: vz * 0.6 + rnd(0.4), size: 0.13, grow: 0.95, life: 1.6 + r() * 2.6, color: 0xeef0f2, alpha: 0.3, rise: 0.75 }, r);
      }
      if (age > 1 && age < 1.03 + 1 / 40 && v.speed < 6) { v.toWorld(rnd(0.3), 0, v.spec.frontAxle + 0.3, v3); this.marks.wet.add(v3.x, v3.z, 0.2, r() < 0.5 ? 0x050505 : 0x16301a, 1.3 + r() * 1.1, 26); }
      else if (age > 1 && v.speed >= 6) this.leaking.set(v, 0.98);
    }
    for (const v of this.leaking.keys()) if (v.slot < 0) this.leaking.delete(v);
    for (const j of this.jets) {
      j.left -= 1 / 40; const p = j.item.position, a = j.left * 9;
      for (let i = 0; i < 2; i++) this.smoke.add({ x: p.x, y: p.y, z: p.z, vx: Math.cos(a) * 7 + rnd(1), vy: 1.4 + r() * 2, vz: Math.sin(a) * 7 + rnd(1), size: 0.09, grow: 1.9, life: 1.8 + r() * 3, color: j.color, alpha: 0.5 * Math.min(1, j.left), rise: -0.1, drag: 2.2 }, r);
      if (r() < 0.1 && p.y < 1) this.marks.dry.add(p.x + rnd(1.6), p.z + rnd(1.6), 0.8 + r(), j.color);
    }
    this.jets = this.jets.filter((j) => j.left > 0);
  }
}
