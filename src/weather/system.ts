import type { FogExp2 } from 'three';
import { seen, type GameContext, type System } from '../core/context';
import type { Graphics } from '../graphics/graphics';
import { quality } from '../graphics/quality';
import { AIR, air } from './air';
import { Falling } from './falling';
import { Halos } from './halos';
import { Spray } from './spray';
import { MOST } from './lampGlsl';

/** What the weather looks like. The picture's light belongs to `Graphics`; this looks after the lamps and all that falls and splashes. */
export class WeatherSystem implements System {
  /** Seconds of the picture, which run on while the game stands still for the replay. */
  private clock = 0;
  private halos!: Halos; private falling!: Falling; private spray!: Spray;

  constructor(private gfx: Graphics) {}

  init(ctx: GameContext): void {
    this.halos = new Halos(ctx.scene); this.falling = new Falling(ctx.scene, this.gfx.lamps.texture); this.spray = new Spray(ctx.scene, this.gfx.lamps.texture);
    ctx.events.on('weatherChanged', () => this.change(ctx));
    this.change(ctx);
  }

  /** Another weather, or the same at another graphics level. */
  change(ctx: GameContext): void {
    const w = ctx.weather;
    this.gfx.setWeather(w);
    for (const k of ['wet', 'cover', 'rain', 'snow', 'hail'] as const) air[AIR[k]] = w[k];
    air[AIR.white] = w.snow ? w.cover : 0; air[AIR.windX] = w.wind.x; air[AIR.windZ] = w.wind.z;
    air[AIR.most] = quality.level === 'low' ? 3 : MOST;
  }

  /** Runs last of all that is seen, once cars and camera are where the picture has them. */
  render(ctx: GameContext, dt = 0): void {
    const { camera, weather } = ctx, vehicles = seen(ctx), { position } = camera, { density } = ctx.scene.fog as FogExp2;
    air[AIR.time] = (this.clock += dt) % 600;
    this.gfx.lamps.update(vehicles, position, this.clock);
    this.halos.update(vehicles, position, this.clock, density, this.gfx.lamps.bulbs);
    air[AIR.within] = this.gfx.mirrors?.car ? 1 : 0;
    this.falling.thick = density; this.falling.update(weather, camera, this.gfx.post.drawn.h, dt, this.gfx.mirrors?.car ?? null);
    this.spray.update(weather, vehicles, position, this.clock, density);
  }
}
