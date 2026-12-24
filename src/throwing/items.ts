import { Quaternion, Vector3 } from 'three';
import type { GameContext, System } from '../core/context';
import { wheelDef, type ItemDef } from './catalog';
import { Item } from './item';

const MAX_ITEMS = 40;

/** Owns loose objects: spawning, breaking, tidying up. */
export class ItemSystem implements System {
  private doomed = new Set<Item>();

  init(ctx: GameContext): void {
    const touch = (i: Item, impulse: number, point: Vector3) => {
      i.airborne = false;
      if (i.def.breakAt && impulse > i.def.breakAt && !this.doomed.has(i)) {
        this.doomed.add(i);
        ctx.events.emit('itemBroke', { item: i, point, velocity: i.velocity });
      }
    };
    ctx.events.on('itemHitVehicle', (e) => touch(e.item, e.impulse, e.point));
    ctx.events.on('itemHitWorld', (e) => touch(e.item, e.impulse, e.point));
    ctx.events.on('wheelDetached', ({ vehicle: v, wheel: w }) => {
      const it = this.spawn(ctx, wheelDef(v.spec.wheelRadius), w.pos, new Quaternion().setFromRotationMatrix(v.matrix),
        v.velocity.clone().add(new Vector3(0, 1.5, 0)).addScaledVector(new Vector3().setFromMatrixColumn(v.matrix, 0), Math.sign(w.x) * 3),
        new Vector3().setFromMatrixColumn(v.matrix, 0).multiplyScalar(w.spinRate));
      it.airborne = false;
    });
  }

  spawn(ctx: GameContext, def: ItemDef, p: Vector3, q: Quaternion, v: Vector3, spin: Vector3): Item {
    if (ctx.items.length >= MAX_ITEMS) this.remove(ctx, ctx.items[0]);
    const it = new Item(def);
    it.launch(p, q, v, spin);
    ctx.items.push(it);
    ctx.physics.add(it.body);
    ctx.scene.add(it.object);
    return it;
  }

  remove(ctx: GameContext, it: Item): void {
    const i = ctx.items.indexOf(it);
    if (i >= 0) ctx.items.splice(i, 1);
    ctx.physics.remove(it.body);
    ctx.scene.remove(it.object);
  }

  clear(ctx: GameContext): void { for (const i of [...ctx.items]) this.remove(ctx, i); }

  postStep(ctx: GameContext, dt: number): void {
    for (const it of this.doomed) this.remove(ctx, it);
    this.doomed.clear();
    for (const it of [...ctx.items]) {
      it.age += dt;
      it.sync();
      if (it.age > 90 || it.position.y < -10) this.remove(ctx, it);
    }
  }
}
