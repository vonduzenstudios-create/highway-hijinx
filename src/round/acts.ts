import type { GameContext } from '../core/context';
import type { Vehicle } from '../vehicles/vehicle';
import type { Figure } from './figure';
import type { Runner } from './runner';
import type { View } from './shots';

/** How a stream ended: he rode home in time, got away in somebody's car, or was caught. */
export type Ending = 'bike' | 'car' | 'busted';

/** One act of the ending: the ride home, the hijack, the drive, the arrest. RoundSystem runs them one after the other. */
export interface Act {
  /** It is clear by now how it ended, so the words may go up. */
  readonly told: boolean;
  /** Over: the next act may start. */
  readonly done: boolean;
  /** How dark the picture should be, 0..1, and how unsteady the camera: 1 is someone standing still, 0 is a tripod. */
  readonly dark: number;
  readonly shake: number;
  /** Once per drawn frame, after the simulation. `dt` is real seconds. Moves everyone on and points the camera. */
  update(ctx: GameContext, dt: number, view: View): void;
  /** Anything that can only be drawn once the camera is in place. */
  draw?(ctx: GameContext): void;
  /** Everybody off the stage. Also called when the act is skipped. */
  clear(): void;
}

/**
 * What the hijack leaves behind: an undamaged car from `ctx.vehicles`, standing on the hard shoulder just past the
 * bridge with its engine running and our man at the wheel. Nobody else writes its controls.
 */
export interface Handover {
  car: Vehicle;
  /** The way it points: +1 toward +z on the x < 0 side, -1 the other way. */
  dir: 1 | -1;
  /** The police are coming after him. */
  pursued: boolean;
  round: number;
  /** Our man. `sit()` in seat.ts keeps him in the driver's seat; call `runner.update(dt)` and `figure.follow(runner)` after it. */
  runner: Runner;
  figure: Figure;
}

/** The player drives. Given to the round as `round.drive`; until then a stand-in ends the round. */
export interface DriveAct extends Act {
  start(ctx: GameContext, from: Handover): void;
  /** Set by the time it is `done`. After 'caught' his car must stand still, and the arrest is played there. After 'away' it may be anywhere, in any state: `Vanish` moves it. */
  readonly outcome: 'away' | 'caught' | null;
}
