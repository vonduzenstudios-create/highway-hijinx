import { BatchedMesh, type Object3D } from 'three';
import { EventBus } from './core/events';
import { mulberry, type GameContext, type System } from './core/context';
import { FORECASTS, nextForecast, setWeather, WARMTH, weatherOf, type Forecast } from './core/weather';
import { Drive } from './drive/drive';
import { DriverSystem } from './drivers/drivers';
import { GameAudio } from './fx/audio';
import { Burning, type BurningFrame } from './fx/burning';
import { Effects } from './fx/effects';
import { Graphics, type GraphicsOptions } from './graphics/graphics';
import { quality } from './graphics/quality';
import { Home } from './home/home';
import { Stream } from './stream/stream';
import { Pursuit } from './police/pursuit';
import { H, PhysicsWorld } from './physics/world';
import { RoundSystem } from './round/round';
import { CATALOG } from './throwing/catalog';
import { ItemSystem } from './throwing/items';
import { LOOT } from './throwing/loot';
import { Tricks, type TricksFrame } from './throwing/tricks';
import { Player } from './throwing/player';
import { WindowThrower } from './throwing/window';
import { DamageSystem } from './vehicles/damage';
import { HAULS } from './vehicles/rig';
import { POLICE } from './vehicles/spec';
import { Ledger } from './shop/ledger';
import { BRAND } from './shop/brand';
import { CLICKED } from './shop/film';
import type { Shop } from './shop/shop';
import { gps } from './vehicles/carMaterial';
import { Mirrors } from './vehicles/mirrors';
import { samplePanel } from './vehicles/panels';
import { Traffic } from './vehicles/traffic';
import { WeatherSystem } from './weather/system';
import { Environment } from './world/environment';

/** Products that must have their picture before he goes shopping. */
const ON_FILM = 12;
/** Most substeps in one frame. Past this the game slows down instead of stuttering. */
const MAX_SUBSTEPS = 40;
/** Milliseconds a frame may spend on simulation before the game slows down as well, and the fewest substeps it then takes. */
const ALLOWANCE = 16, MIN_SUBSTEPS = 16;

export interface GameOptions extends GraphicsOptions {
  seed?: number;
  /** The weather to play in. Left out, every round has its own. */
  forecast?: Forecast | null;
}

/** Wires the modules together and runs the clock. */
export class Game {
  readonly gfx: Graphics;
  readonly ctx: GameContext;
  readonly environment = new Environment();
  readonly drivers = new DriverSystem();
  readonly traffic = new Traffic();
  readonly damage = new DamageSystem();
  /** The police chase. Runs only while the driving phase steps it. */
  readonly pursuit = new Pursuit(this.traffic, this.drivers.brains);
  readonly items = new ItemSystem();
  readonly player = new Player(this.items);
  /** Throwing out of the getaway car. Whoever drives calls enter(), view() and leave(). */
  readonly window = new WindowThrower(this.items);
  /** After the player, so it can take over the camera; before effects and sound, which follow it. */
  readonly round: RoundSystem;
  /** The player at the wheel, the last part of a round. */
  readonly drive: Drive;
  /** Oil, spikes and splashes. After everything has moved. */
  readonly tricks = new Tricks();
  /** Burning petrol. After everyone has moved and the camera is placed; before effects and sound, which read it. */
  readonly burning = new Burning();
  readonly effects = new Effects(this.items, this.burning, this.tricks);
  readonly audio = new GameAudio(this.burning, this.tricks);
  /** Sky, light, lamps and all that falls. After whoever moves cars and camera. */
  readonly sky: WeatherSystem;
  /** Mirrors of the car the player looks out of. */
  readonly mirrors: Mirrors;
  /** The map in the dashboards. */
  readonly gps = gps();
  readonly catalog = CATALOG;
  readonly police = POLICE;
  /** Everything big that can come down the road. */
  readonly hauls = HAULS;
  readonly loot = LOOT;
  /** Adds up what every round costs other people. */
  readonly ledger = new Ledger();
  /** His livestream: viewers, chat, donations. Silent for scripts. */
  readonly stream = new Stream();
  /** The online store. Null for scripts that have everything anyway. */
  shop: Shop | null = null;
  /** How wide chat is beside the page of the store, pixels. */
  aside: () => number = () => 0;
  /** The end of a round, and the moment he needs things to throw. For whoever keeps his money and his things. */
  onSettle?: (round: number, busted: boolean) => void;
  onSupply?: () => string | void;
  /** Run order matters: drivers decide, traffic moves, then damage reads the contacts. */
  private systems: System[];
  /** What effects and sound listen to: live events, and recorded ones during the instant replay. */
  private readonly stage = { effects: new EventBus(), audio: new EventBus() };
  private owed = 0;
  /** Milliseconds the last frame spent on simulation. */
  simMs = 0;
  /**
   * Lets the biggest pile-ups run a little slower on a slow computer, so that they do not take the frame rate down.
   * Off for scripts, which would no longer get the same game twice.
   */
  sparing = false;
  /** Milliseconds a substep takes lately. */
  private cost = 0;

  /** The player's choice of weather, `null` for a surprise each round. */
  private wanted: Forecast | null;
  /** The weather now. */
  private outside: Forecast;
  /** Chooses the weather. Not `ctx.random`, so a seed has the same traffic in any weather. */
  private readonly dice: () => number;

  constructor(canvas: HTMLCanvasElement, opts: GameOptions = {}) {
    const seed = opts.seed ?? (Math.random() * 1e9) | 0;
    this.dice = mulberry(seed ^ 0x5eed); this.wanted = opts.forecast ?? null; this.outside = this.wanted ?? nextForecast(this.dice, null);
    this.gfx = new Graphics(canvas, opts);
    this.drivers.fires = this.burning.hearths; this.drivers.tricks = this.tricks; this.tricks.unruly.hearths = this.burning.hearths; this.tricks.unruly.outside = () => this.drivers.outside(); this.tricks.boarding.seated = (v) => this.drivers.seated(v); this.burning.torches = () => this.drivers.torches(); this.burning.lamps = this.damage.fires;
    type Wreck = ReturnType<DamageSystem['snapshot']>;
    const { damage, burning, tricks } = this, wreckage = {
      snapshot: (): [Wreck, BurningFrame, TricksFrame] => [damage.snapshot(), burning.snapshot(), tricks.snapshot()],
      restore: (c: GameContext, a: unknown, b: unknown, k: number) => {
        const [w, f, s] = a as [Wreck, BurningFrame, TricksFrame], n = b as [Wreck, BurningFrame, TricksFrame];
        damage.restore(c, w, n[0], k); burning.restore(f); tricks.restore(s, n[2], k);
      },
    };
    this.round = new RoundSystem({
      player: this.player, environment: this.environment, gfx: this.gfx, restart: () => this.reset(), sweep: () => this.sweep(),
      traffic: this.traffic, fleet: this.traffic.fleet, items: this.items, drivers: this.drivers, wreckage, stage: this.stage,
      wipe: () => { this.effects.clear(); this.audio.clear(); }, drift: (dt) => this.effects.render(this.ctx, dt),
      bid: () => this.stream.bid, blind: () => this.stream.dares.blind,
      earned: () => (this.player.supplies ? this.ledger.bill().pay : null),
      settle: (round, busted) => this.onSettle?.(round, busted), supply: () => this.onSupply?.(),
    });
    this.drive = this.round.drive = new Drive({ environment: this.environment, traffic: this.traffic });
    this.drive.window = this.window; this.drive.chase = this.pursuit;
    const { stream, drive, round, player, pursuit } = this;
    stream.throws = () => round.rules.left; stream.bike = () => !!round.home?.wheels; stream.onLeak = () => pursuit.tip();
    stream.holds = () => (player.enabled ? CATALOG[player.selected].id : null);
    stream.wheel = () => ({ mph: (drive.car?.speed ?? 0) * 2.237, back: drive.lookingBack, lost: pursuit.lost });
    this.gfx.mirrors = this.mirrors = new Mirrors(this.gfx.scene, [this.environment, this.effects]);
    this.sky = new WeatherSystem(this.gfx);
    this.systems = [this.environment, this.drivers, this.drive, this.traffic, this.damage, this.items, this.player, this.window, this.round, this.stream, this.tricks, this.burning, this.effects, this.sky, this.audio];
    this.ctx = {
      scene: this.gfx.scene, camera: this.gfx.camera, renderer: this.gfx.renderer, events: new EventBus(), physics: new PhysicsWorld(),
      vehicles: [], items: [], time: 0, timeScale: 1, random: mulberry(seed),
      weather: weatherOf(...FORECASTS[this.outside]), daylight: (take) => this.gfx.daylight(take),
    };
  }

  async init(): Promise<void> {
    await this.gfx.init();
    this.ledger.listen(this.ctx.events, () => this.round.enabled);
    this.ctx.events.heardBy.push(this.stage.effects, this.stage.audio);
    const hears = (events: EventBus): GameContext => Object.create(this.ctx, { events: { value: events } });
    for (const s of this.systems) await s.init?.(s === this.effects ? hears(this.stage.effects) : s === this.audio ? hears(this.stage.audio) : this.ctx);
  }

  /** Builds his place and gets its shaders ready. Needs the picture's size, and leaves the road on screen. */
  async furnish(): Promise<void> {
    const { round, ctx, gfx, player, shop } = this;
    if (!round.enabled || !shop) return;
    const home = new Home(round.figure!, {
      shop, brand: { ...BRAND, dark: BRAND.teal, accent: BRAND.pink }, clicked: CLICKED, player, channel: this.stream, stage: (s) => { gfx.stage = s; }, infrared: (k) => { gfx.post.infrared = k; }, aside: () => this.aside(),
    }, ctx);
    await home.load();
    for (let i = 0; i < ON_FILM && shop.paint(); i++); // what is seen on his monitor in the opening
    gfx.draw(true); // the surroundings are photographed with the first picture of the road
    home.warm(ctx, gfx.renderer, () => { this.environment.render(ctx); gfx.draw(true); });
    this.environment.render(ctx); gfx.draw(true);
    round.home = home;
  }

  /** Gets everything ready that shows only once something is hit, so that no hit has to wait for it. Again after a change of level. Leaves the road on screen. */
  rehearse(): void {
    const { gfx, ctx, items, traffic: { fleet } } = this;
    let samples: Object3D[] = [];
    if (!this.rehearsed) {
      this.rehearsed = true;
      const panel = samplePanel(ctx.vehicles[0]);
      samples = [items.samples([...this.catalog, ...this.loot]), ...(panel ? [panel] : [])];
    }
    fleet.rehearsing = true;
    try { gfx.rehearse(samples); } finally { fleet.rehearsing = false; }
    for (const s of samples) s.traverse((o) => { if (o instanceof BatchedMesh) o.dispose(); });
    gfx.draw(true);
  }
  private rehearsed = false;

  /** Advances game time without drawing. */
  simulate(dt: number): number {
    const c = this.ctx, t0 = performance.now();
    const most = this.sparing && this.cost ? Math.max(MIN_SUBSTEPS, Math.min(MAX_SUBSTEPS, ALLOWANCE / this.cost)) : MAX_SUBSTEPS;
    this.owed = Math.min(most, this.owed + dt / H);
    const n = Math.floor(this.owed), step = n * H;
    this.owed -= n;
    if (n > 0) {
      for (const s of this.systems) s.preStep?.(c, step);
      c.physics.step(n);
      for (const s of this.systems) s.postStep?.(c, step);
      c.time += step;
    }
    this.simMs = performance.now() - t0;
    // One slow frame, such as the one that breaks something, says little.
    if (n > 0) this.cost += (Math.min(this.simMs / n, this.cost * 2 || 1) - this.cost) * 0.1;
    return step;
  }

  /** One displayed frame. */
  frame(realDt: number, draw = true): void {
    // The world holds its breath during the instant replay, and recorded frames are drawn instead.
    this.gfx.lamps.bulbs = this.ctx.weather.night && this.round.home?.bulbs || [];
    this.pursuit.watching = !this.stream.dark;
    if (this.round.away) { this.indoors(realDt, draw); return; }
    const step = this.round.replaying ? this.round.replay(this.ctx, realDt) : this.simulate(realDt * this.ctx.timeScale);
    for (const s of this.systems) s.render?.(this.ctx, step, realDt);
    if (!this.round.replaying) this.ledger.watch(this.ctx.vehicles, step);
    this.seat(realDt);
    if (draw) this.gfx.draw();
  }

  /** A frame of his nights at home. The highway waits, so only he, the camera and the sound go on. */
  private indoors(dt: number, draw: boolean): void {
    const c = this.ctx, home = this.round.home!;
    this.player.render(c, 0, dt); this.round.render(c, 0, dt); this.stream.render(c, 0, dt);
    if (home.place !== 'room') { this.environment.render(c); this.sky.render(c, dt); }
    this.audio.render(c, dt);
    this.mirrors.car = null;
    if (draw && !home.still) this.gfx.draw();
  }

  /** Whose mirrors and GPS to look at: those of the car the player drives, or of the driver whose eyes the replay borrows. */
  private seat(dt: number): void {
    const m = this.mirrors, { drive, drivers } = this, own = drive.steering && this.round.phase === 'drive';
    m.car = own ? drive.car : drivers.pointOfView;
    const w = this.ctx.weather;
    this.traffic.fleet.within = w.rain || w.snow || w.hail ? m.car : null;
    this.gps.outside = WARMTH[w.kind][w.night ? 1 : 0];
    this.gps.update(m.car, own ? drive.reports.ahead : null, dt);
    // The head of whoever looks out is missing, so the body must not be seen. Nor what he holds in front of the camera.
    m.hide = [this.ctx.camera, own && quality.level !== 'low' ? null : drivers.figures?.group, own ? this.round.figure?.group : null];
  }

  /** The weather asked for, `null` for a surprise each round. A choice holds from this moment, a surprise from the next round. */
  get forecast(): Forecast | null { return this.wanted; }
  set forecast(f: Forecast | null) { this.wanted = f; if (f) this.turn(f); }

  private turn(f: Forecast): void {
    if (f === this.outside) return;
    this.outside = f;
    setWeather(this.ctx.weather, ...FORECASTS[f]);
    this.ctx.events.emit('weatherChanged', {});
  }

  /** A fresh road: new traffic, nothing broken, nothing lying about, other weather, and nothing on the bill. */
  reset(): void {
    this.sweep(true);
    this.ledger.clear();
  }

  /** A fresh road in the middle of a stream: the bill and the weather stay. */
  private sweep(turn = false): void {
    this.window.leave(this.ctx);
    this.items.clear(this.ctx);
    this.drive.reset(this.ctx);
    if (turn) this.turn(this.wanted ?? nextForecast(this.dice, this.outside));
    this.traffic.restart(this.ctx);
    this.damage.clear(this.ctx);
    this.burning.clear();
    this.tricks.clear(this.ctx);
    this.effects.clear();
    this.audio.clear();
  }
}
