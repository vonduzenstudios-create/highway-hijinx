import { Quaternion, Scene, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { mulberry, type GameContext } from '../src/core/context';
import { EventBus } from '../src/core/events';
import { SeatedBody, type SeatedWish } from '../src/drivers/people/seated';
import dan from '../src/drivers/people/assets/dan.bin?url&inline';
import { bone, Pose, Skeleton } from '../src/drivers/people/rig';
import { H, PhysicsWorld } from '../src/physics/world';
import { CATALOG } from '../src/throwing/catalog';
import { ItemSystem } from '../src/throwing/items';
import { DamageSystem } from '../src/vehicles/damage';
import { lowered, pressed } from '../src/vehicles/ruin';
import { SPECS } from '../src/vehicles/spec';
import { Vehicle } from '../src/vehicles/vehicle';

const STEP = 16 * H;

/** A thing thrown from the bridge comes down on a car at 27 m/s, `ahead` metres in front of its middle. */
function drop(id: string, ahead: number, model = 'sedan', lean = 0.2) {
  const v = new Vehicle(SPECS.find((s) => s.id === model)!, 0);
  v.place(0, 0, 0, 27);
  const ctx = { scene: new Scene(), events: new EventBus(), physics: new PhysicsWorld(), vehicles: [v], items: [], time: 0, timeScale: 1, random: mulberry(5) } as unknown as GameContext;
  ctx.physics.add(v.body);
  const damage = new DamageSystem(), items = new ItemSystem(), def = CATALOG.find((d) => d.id === id)!;
  items.init(ctx); items.onShard = () => {};
  const top = (ahead > v.spec.cowl ? 1 : v.spec.height) + def.size + 0.1;
  // It falls 11 m/s fast and moves toward the car a little.
  const item = items.spawn(ctx, def, new Vector3(0.25, top, ahead + (27 * 0.1) / 11), new Quaternion().setFromAxisAngle(new Vector3(1, 0.4, 0).normalize(), lean), new Vector3(0, -11, -4), new Vector3(1, 0, 0));
  const log = { met: -1, broke: -1, up: -99, pieces: 0 };
  ctx.events.on('itemHitVehicle', (e) => { if (e.item === item && log.met < 0) log.met = ctx.time; });
  ctx.events.on('itemBroke', (e) => { if (e.item === item) log.broke = ctx.time; });
  const run = (seconds: number) => {
    for (let t = 0; t < seconds; t += STEP) {
      v.preStep(STEP); ctx.physics.step(16); v.postStep(STEP);
      damage.postStep(ctx, STEP); items.postStep(ctx, STEP);
      if (ctx.items.includes(item)) log.up = Math.max(log.up, item.velocity.y);
      ctx.time += STEP;
    }
  };
  return { v, item, ctx, log, run };
}

describe('heavy things', () => {
  it('weigh what they weigh in life', () => {
    const kg = (id: string) => CATALOG.find((d) => d.id === id)!.mass;
    expect(kg('piano')).toBeGreaterThan(270); expect(kg('safe')).toBeGreaterThan(220); expect(kg('oil-drum')).toBeGreaterThan(170);
  });
  it('cave a roof in until nobody has room under it, and a melon does not', () => {
    const { v, run } = drop('safe', 0.5), melon = drop('watermelon', 0.5);
    run(0.6); melon.run(0.6);
    expect(pressed(v, v.spec.seat)).toBeGreaterThan(0.85);
    expect(lowered(v, v.spec.seat)).toBeLessThan(0.75);
    expect(pressed(melon.v, melon.v.spec.seat)).toBeLessThan(0.1);
    expect(melon.v.engineAlive).toBe(true);
  }, 20000);
  it('end the engine under the bonnet they land on, and take as much speed as their weight can', () => {
    for (const id of ['piano', 'safe']) {
      const { v, run } = drop(id, 1.4), m = CATALOG.find((d) => d.id === id)!.mass;
      run(0.4);
      // If the thing went along with the car from then on, it would take this much.
      const most = (27 + 4) * (m / (m + v.spec.mass));
      expect(27 - v.speed, id).toBeGreaterThan(0.6 * most);
      expect(27 - v.speed, id).toBeLessThan(1.6 * most);
      run(1.5);
      expect(v.engineAlive, id).toBe(false);
      expect(v.body.x.every(Number.isFinite)).toBe(true);
    }
  }, 20000);
  it('stay in the dent they make instead of bouncing', () => {
    for (const id of ['piano', 'safe', 'oil-drum']) { const { log, run } = drop(id, -0.2); run(0.8); expect(log.up, id).toBeLessThan(3); }
  }, 20000);
  it('put all of their weight into a car before they fly apart, and leave the heavy part whole', () => {
    const { ctx, log, run } = drop('piano', 1.2);
    run(1);
    expect(log.broke - log.met).toBeGreaterThan(0.08);
    expect(log.broke - log.met).toBeLessThan(0.4);
    const pieces = ctx.items.filter((i) => i.def.id === 'piece');
    expect(Math.max(...pieces.map((p) => p.def.mass))).toBeGreaterThan(150);
    // The lid came off before the rest did. It must not be there twice.
    expect(pieces.reduce((s, p) => s + p.def.mass, 0)).toBeLessThan(345);
  }, 20000);
});

describe('what a wreck can no longer do', () => {
  it('is roll on wheels that crumpled metal holds', () => {
    const far = (jam: number) => {
      const { v, run } = drop('bottle', 40);
      for (const w of v.wheels) if (w.steered) w.jam = jam;
      v.engineAlive = false; run(3);
      return v.position.z;
    };
    expect(far(1)).toBeLessThan(far(0) - 12);
  }, 20000);
  it('leaves people folded over under a low roof, with their heads below it', async () => {
    const b = await new Response((await fetch(dan)).body!.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
    const sk = new Skeleton(JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, new DataView(b).getUint32(0, true)))).joints);
    const v = new Vehicle(SPECS[0], 0), seat = new Vector3(...v.spec.seat);
    v.place(0, 0, 0, 0);
    const head = (squash: number) => {
      const body = new SeatedBody(0.5), pose = new Pose(), wish: SeatedWish = { look: null, tone: 0, guard: [0, 0], stiff: 0, duck: 0, squash, spare: 'wheel', bag: null, fired: 0 };
      for (let i = 0; i < 90; i++) body.update(v, sk, seat, wish, 1 / 60, pose);
      return pose.pos[bone.head].y;
    };
    expect(head(0.4)).toBeLessThan(head(0) - 0.25);
  });
});
