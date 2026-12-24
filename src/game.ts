import { EventBus } from './core/events';
import { mulberry, type GameContext, type System } from './core/context';
import { DriverSystem } from './drivers/drivers';
import { GameAudio } from './fx/audio';
import { Effects } from './fx/effects';
import { Graphics } from './graphics/graphics';
import { H, PhysicsWorld } from './physics/world';
import { RoundSystem } from './round/round';
import { CATALOG } from './throwing/catalog';
import { ItemSystem } from './throwing/items';
import { Player } from './throwing/player';
import { DamageSystem } from './vehicles/damage';
import { Traffic } from './vehicles/traffic';
import { Environment } from './world/environment';

/** Most substeps in one frame. Past this the game slows down instead of stuttering. */
const MAX_SUBSTEPS = 40;

export interface GameOptions { seed?: number; pixelRatio?: number; shadowSize?: number; adaptive?: boolean }

/** Wires the modules together and runs the clock. */
export class Game {
  readonly gfx: Graphics;
  readonly ctx: GameContext;
  readonly environment = new Environment();
  readonly drivers = new DriverSystem();
  readonly traffic = new Traffic();
  readonly damage = new DamageSystem();
  readonly items = new ItemSystem();
  readonly player = new Player(this.items);
  /** After the player, so it can take over the camera; before effects and sound, which follow it. */
  readonly round: RoundSystem;
  readonly effects = new Effects(this.items);
  readonly audio = new GameAudio();
  readonly catalog = CATALOG;
  /** Run order matters: drivers decide, traffic moves, then damage reads the contacts. */
  private systems: System[];
  private owed = 0;
  /** Milliseconds the last frame spent on simulation. */
  simMs = 0;

  constructor(canvas: HTMLCanvasElement, opts: GameOptions = {}) {
    this.gfx = new Graphics(canvas, opts);
    this.round = new RoundSystem({ player: this.player, environment: this.environment, gfx: this.gfx, restart: () => this.reset() });
    this.systems = [this.environment, this.drivers, this.traffic, this.damage, this.items, this.player, this.round, this.effects, this.audio];
    this.ctx = {
      scene: this.gfx.scene, camera: this.gfx.camera, renderer: this.gfx.renderer, events: new EventBus(), physics: new PhysicsWorld(),
      vehicles: [], items: [], time: 0, timeScale: 1, random: mulberry(opts.seed ?? (Math.random() * 1e9) | 0),
    };
  }

  async init(): Promise<void> {
    await this.gfx.init();
    for (const s of this.systems) await s.init?.(this.ctx);
  }

  /** Advances game time without drawing. */
  simulate(dt: number): number {
    const c = this.ctx, t0 = performance.now();
    this.owed = Math.min(MAX_SUBSTEPS, this.owed + dt / H);
    const n = Math.floor(this.owed), step = n * H;
    this.owed -= n;
    if (n > 0) {
      for (const s of this.systems) s.preStep?.(c, step);
      c.physics.step(n);
      for (const s of this.systems) s.postStep?.(c, step);
      c.time += step;
    }
    this.simMs = performance.now() - t0;
    return step;
  }

  /** One displayed frame. */
  frame(realDt: number, draw = true): void {
    const step = this.simulate(realDt * this.ctx.timeScale);
    for (const s of this.systems) s.render?.(this.ctx, step, realDt);
    if (draw) this.gfx.draw();
  }

  /** A fresh road: new traffic, nothing broken, nothing lying about. */
  reset(): void {
    this.items.clear(this.ctx);
    this.traffic.restart(this.ctx);
    this.damage.clear(this.ctx);
    this.effects.clear();
    this.audio.clear();
  }
}
