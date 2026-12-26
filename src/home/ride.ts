import { Matrix4, Vector3 } from 'three';
import type { GameContext } from '../core/context';
import type { Act } from '../round/acts';
import type { Figure } from '../round/figure';
import { mixStance } from '../round/keys';
import type { Patrol } from '../round/patrol';
import type { Runner } from '../round/runner';
import { frame, smooth, type View } from '../round/shots';
import { ease, Stance } from '../round/stance';
import { BRIDGE } from '../world/road';
import { MOUNT, ride } from './acting';
import type { Bike } from './bike';
import type { Trailer } from './trailer';

/** When he sits in the saddle, when he pushes off, and the cut to the ride home, seconds. */
const SITS = 1.6, PUSH = 1.95, CUT = 3.5;
/** How long it all takes, and the fade at the end of it. */
export const RIDE = 8.4;
const FADE = 0.7;
/** On the way home: where the picture finds him, how fast he rides, m/s, and where the camera stands, metres along the bridge. */
const FROM = 13, PACE = 6.2, LENS = -6;
/** A patrol car that comes the other way passes him here, at this speed, m/s. */
const MEETS = 5.5, HURRY = 21;
/** From when until when he rides with both arms in the air, seconds after the cut. */
const ARMS = [1.9, 3.9] as const;
const LANE = -1.7, deckHigh = () => BRIDGE.deck + 0.012;

const A = new Vector3(), C = new Vector3(), D = new Vector3(), HAND = new Vector3(), M = new Matrix4();

/** He has had enough for today: onto his bike and home, before anybody comes for him. */
export class RideAway implements Act {
  told = false; done = false; dark = 0; shake = 0.7;
  private t = 0;
  private bike: Bike | null = null; private trailer: Trailer | null = null;
  private readonly from = new Vector3();
  private readonly stance = new Stance(); private readonly seat = new Stance();
  private police: Patrol | null = null;
  private away = false;

  constructor(private runner: Runner, private figure: Figure) {}

  /** `police`: they were as good as on their way, so one of them comes past him in the other lane. */
  start(on: { bike: Bike; trailer: Trailer | null }, police: Patrol | null): void {
    this.clear();
    this.bike = on.bike; this.trailer = on.trailer; this.police = police;
    this.from.copy(on.bike.group.position);
    on.bike.rolled = 0; on.bike.turned = 0.4;
  }

  clear(): void { this.t = this.dark = 0; this.told = this.done = this.away = false; this.bike = this.trailer = this.police = null; }

  update(ctx: GameContext, dt: number, v: View): void {
    const b = this.bike!, r = this.runner, was = this.t, t = (this.t += dt), at = (s: number) => was < s && t >= s;
    const say = (sound: 'bicycle' | 'stand' | 'step') => ctx.events.emit('household', { sound, position: b.group.position.clone() });
    v.up = undefined;
    if (t < CUT) this.mount(dt, t, v); else this.homeward(ctx, dt, t - CUT, v);
    if (at(0.1) || at(0.42)) say('step');
    if (at(SITS)) say('stand');
    if (at(PUSH + 0.1) || at(CUT + 0.1) || at(CUT + 2.4)) say('bicycle');
    if (at(CUT + ARMS[0] + 0.2)) ctx.events.emit('voice', { kind: 'laugh', position: r.joints.head.p.clone(), pitch: 125, seconds: 1.4, seed: 5 });
    r.downed = true; r.hold = this.stance; r.held = 1; r.update(Math.max(1e-4, dt)); this.figure.follow(r); this.figure.group.visible = true;
    this.told = t > CUT + 2.2;
    this.dark = Math.max(smooth((t - (RIDE - FADE)) / FADE), t < CUT ? 0 : 1 - (t - CUT) / 0.15);
    this.done = t >= RIDE;
  }

  /** Up onto the bike where it stands, and off. */
  private mount(dt: number, t: number, v: View): void {
    const b = this.bike!, on = t - SITS, go = Math.max(0, t - PUSH), rolled = 0.5 * 2.1 * go * go, foot = 1 - smooth((t - PUSH + 0.1) / 0.45);
    if (t > 0.9) { b.parked = false; b.lean = 0.1 * foot; b.steer = 0.12 * foot; } else b.parked = true;
    b.rolled = rolled; b.turned = 0.4 + rolled * 1.15;
    b.place(A.copy(this.from).setX(this.from.x + rolled), Math.PI / 2);
    this.trailer?.follow(b, deckHigh, t <= dt);
    ride(b, this.seat, foot, foot < 1 ? 0.8 : 0);
    MOUNT.at(Math.min(t, SITS), M.makeRotationY(Math.PI / 2).setPosition(this.from.x, deckHigh(), this.from.z), this.stance);
    mixStance(this.stance, this.seat, ease((on + 0.25) / 0.4), this.stance);
    const k = smooth(t / CUT);
    v.pos.set(this.from.x + 4.6 + 0.5 * k, BRIDGE.deck + 1.3, this.from.z + 3.4 - 0.4 * k);
    v.look.set(this.from.x + 0.1 + rolled * 0.8, BRIDGE.deck + 1.0, this.from.z - 0.35 * (1 - k)); v.fov = 38 - 3 * k; v.focus = undefined;
  }

  /** The other way, home, past the camera at the far rail. */
  private homeward(ctx: GameContext, dt: number, s: number, v: View): void {
    const b = this.bike!, first = !this.away, gone = PACE * s, x = FROM - gone;
    this.away = true;
    if (first && this.police) this.police.drive(ctx, 1, MEETS, (HURRY * (FROM - MEETS)) / PACE, HURRY, false);
    b.parked = false; b.rolled = gone; b.turned = gone * 1.15;
    b.lean = 0.03 * Math.sin(b.turned); b.steer = 0.03 * Math.sin(b.turned + 0.6);
    b.place(A.set(x, deckHigh(), LANE), -Math.PI / 2);
    this.trailer?.follow(b, deckHigh, first);
    const up = ease((s - ARMS[0]) / 0.3) * (1 - ease((s - ARMS[1]) / 0.35));
    // Eyes front while the police go by, then a look at where they went.
    ride(b, this.stance, 0, 0.8 * (1 - up), 0);
    if (up > 0) for (const i of [0, 1]) {
      const l = i ? -1 : 1, wave = 0.07 * Math.sin(s * 11 + i * 1.4);
      b.group.localToWorld(HAND.set(l * (0.4 + wave), 1.98 + 0.04 * Math.sin(s * 9 + i), -0.02));
      this.stance.ends[i].lerp(HAND, up); this.stance.poles[i].lerp(D.set(0, -0.3, -l).normalize(), up);
    }
    const chest = C.set(x, BRIDGE.deck + 1.12, LANE);
    v.pos.set(LENS + 1.2 * smooth(s / 4), BRIDGE.deck + 1.5, 4.0);
    const load = this.trailer ? 0.9 : 0;
    v.look.copy(chest).setX(x + load); v.focus = undefined;
    v.fov = Math.min(50, Math.max(22, frame(v.pos.distanceTo(chest), 3.3 + load * 1.6)));
  }
}
