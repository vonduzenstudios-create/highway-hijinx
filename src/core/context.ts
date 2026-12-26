import type { PerspectiveCamera, Scene, WebGLRenderer } from 'three';
import type { PhysicsWorld } from '../physics/world';
import type { Item } from '../throwing/item';
import type { Vehicle } from '../vehicles/vehicle';
import type { EventBus } from './events';
import type { Weather } from './weather';

/** Shared state handed to every system. */
export interface GameContext {
  readonly scene: Scene;
  readonly camera: PerspectiveCamera;
  readonly renderer: WebGLRenderer;
  readonly events: EventBus;
  readonly physics: PhysicsWorld;
  /** Every car in the world, owned by Traffic. */
  readonly vehicles: Vehicle[];
  /** Cars that are only seen and heard, such as a patrol car on the bridge: no physics, no traffic. Whoever needs one puts it here and takes it away. */
  extras?: Vehicle[];
  /** Everything loose in the world, owned by ItemSystem. */
  readonly items: Item[];
  /** The same all through a round. */
  readonly weather: Weather;
  /** Game seconds since start. */
  time: number;
  /** 1 is real time, 0.15 is slow motion. */
  timeScale: number;
  /** All randomness goes through here so a seed replays the same traffic. */
  readonly random: () => number;
  /** Runs `take`, which draws a photograph, in the light of a clear day. */
  readonly daylight?: <T>(take: () => T) => T;
}

/** Every car there is to see and hear. */
export const seen = (ctx: Pick<GameContext, 'vehicles' | 'extras'>): readonly Vehicle[] => (ctx.extras?.length ? [...ctx.vehicles, ...ctx.extras] : ctx.vehicles);

/** A self-contained part of the game. Hooks run in the order systems are listed in game.ts. */
export interface System {
  init?(ctx: GameContext): void | Promise<void>;
  /** Before physics. dt is game time. Set controls, spawn things. */
  preStep?(ctx: GameContext, dt: number): void;
  /** After physics. Contacts are fresh in ctx.physics.contacts. */
  postStep?(ctx: GameContext, dt: number): void;
  /** Once per drawn frame. dt is game time, realDt is wall time. */
  render?(ctx: GameContext, dt: number, realDt: number): void;
}

export function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
