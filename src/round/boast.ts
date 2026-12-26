import { Vector3 } from 'three';
import type { GameContext } from '../core/context';
import { GLOAT, LAUGHS } from './gloat';
import type { Runner } from './runner';
import { smooth, type View } from './shots';

const Q = new Vector3();

/** He dabs and laughs three times at what he did, filmed from wherever the camera is. Whoever owns him updates the runner first. */
export class Boast {
  /** Seconds since he let go of the rail. */
  t = 0;
  get over(): boolean { return this.t >= GLOAT; }

  start(r: Runner): void { this.t = 0; r.gloat(); }

  update(ctx: GameContext, r: Runner, dt: number, v: View): void {
    const t = (this.t += dt);
    LAUGHS.forEach((l, i) => {
      if (t < l.at || t - dt >= l.at) return;
      const mouth = r.joints.head.p.clone().add(Q.set(Math.sin(r.yaw) * 0.12, 0.1, Math.cos(r.yaw) * 0.12));
      ctx.events.emit('voice', { kind: 'laugh', position: mouth, pitch: 125, seconds: l.seconds, seed: i + 1 });
    });
    // The camera snaps in with the dab and creeps closer while he laughs.
    v.look.lerp(Q.copy(r.joints.chest.p).setY(r.pos.y + 1.36), Math.min(1, dt * 5));
    v.fov = 38 - 17 * smooth((t - 0.34) / 0.36) - 4 * smooth((t - 1.7) / 3.5);
  }
}
