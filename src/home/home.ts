import { Box3, CatmullRomCurve3, Group, Matrix4, Object3D, Quaternion, Scene, Vector3, type Mesh, type PerspectiveCamera, type WebGLRenderer } from 'three';
import type { GameContext } from '../core/context';
import type { Household, Parcel } from '../core/events';
import { loadSurface } from '../graphics/surfaces';
import type { Act } from '../round/acts';
import type { Figure } from '../round/figure';
import { type Move } from '../round/keys';
import { Runner } from '../round/runner';
import { frame, smooth, type View } from '../round/shots';
import { Stance } from '../round/stance';
import { BRIDGE } from '../world/road';
import type { Bulb } from '../weather/lamps';
import { YARD } from '../world/yard';
import { atDesk, CHEER, HELLO, collect, dismount, DIVE, LANDS, ride, ROOM_FRAME, sleep, TAKE, under, WAKE } from './acting';
import { Bike } from './bike';
import type { Channel } from './chat';
import { Kit } from './gear';
import { DOOR, House, PORCH } from './house';
import { Letter } from './letter';
import { boxesFor, Packing, unboxed, WRAPS, type Bought, type Box, type Brand } from './parcels';
import { BED, FLOOR, Room, SCREEN } from './room';
import type { Pointer } from '../shop/film';
import { surface, Things } from './things';
import { delivered, Trailer } from './trailer';

/** The online shop, as far as his computer needs to know it. */
export interface Store {
  /** The page itself. It is laid over the glass of the monitor. */
  readonly root: HTMLElement;
  open(): void;
  close(): void;
  /** What was just bought, or nothing. */
  onDone?: (bought: Bought[]) => void;
  /** Nobody has ever shopped here. */
  readonly fresh: boolean;
  /** Whether he has the trailer, and the big things of his that go on it, one id for each. */
  readonly trailer: boolean; readonly bulky: readonly string[];
  /** Whether he has this piece of gear. */
  owns(id: string): boolean;
  /** Hands over what viewers have sent him since the last time. */
  collect(): Parcel[];
  /** What he orders in the opening. */
  readonly starter: Bought[];
  /** Draws the screen while he shops by himself, `t` seconds in. Below 0 it is the plain front page. Tells where the pointer is. */
  film(g: CanvasRenderingContext2D, t: number): Pointer;
}
export interface HomeHost {
  shop: Store; brand: Brand;
  /** His livestream. */
  channel: Channel;
  /** Seconds into the film at which he orders. */
  clicked: number;
  /** Where the player will stand on the bridge, and how he will look out. */
  player: { pos: Vector3; yaw: number; pitch: number };
  /** Swaps the scene that is drawn. */
  stage(scene: Scene | null): void;
  /** Films in black and white, the way cameras see in the dark: 0 not at all, 1. */
  infrared?(k: number): void;
  /** Pixels at the right side of the window that belong to chat while he shops. */
  aside?(): number;
}

type Name = 'hello' | 'film' | 'sit' | 'shop' | 'back' | 'bed' | 'night' | 'step' | 'leave' | 'bridge';
interface Part { place: 'room' | 'yard' | 'road'; seconds: number }
/** Where the bike stops on the bridge, seen from where he will stand: metres back along the road, and in from the rail. */
const STOP = { back: 1.9, side: 2.15, from: 23 }, KERB = 0.148, BRAKE = 1.35, SPEED = 7.4;
const ROLL = (STOP.from - SPEED * BRAKE * 0.5) / SPEED, HALT = ROLL + BRAKE;
/** The bell rings while he sleeps, seconds into the night. */
const BELL = 3.0, UP = BELL + 0.35;
/** With people paying to wake him the night stands still here, until they are done with him. Then it is so late already, as a share of the way to morning. */
const DOZE = 0.9, SMALL_HOURS = 0.72;
/** How long an alarm shakes him, seconds, and how long his lamp flashes. */
const JOLT = 0.75, FLASH = 1.0;
const FADE = 0.45;
/** The ground where he rides: at home up from the path onto the road, then the bridge. */
const yardHigh = (z: number) => YARD.y + 0.03 + 0.045 * smooth((z + 5) / 3), deckHigh = () => BRIDGE.deck + 0.012;

const A = new Vector3(), B = new Vector3(), C = new Vector3(), Q = new Quaternion(), X = new Vector3(1, 0, 0);

/**
 * How a game begins, and what comes between two rounds: he shops at his computer, dives into bed, finds the parcels on
 * the doorstep and rides his bike to the bridge. While he is at home the highway stands still and is not drawn.
 */
export class Home implements Act {
  told = false; done = false; dark = 0; shake = 0.6;
  /** What he bought last. */
  bought: Bought[] = [];
  /** What viewers sent him since the last time. */
  mail: Parcel[] = [];
  /** All that lies on the doorstep. */
  private get came(): Bought[] { return [...this.bought, ...this.mail]; }
  private received = false;
  /** His cameras on the bridge. */
  readonly kit = new Kit();
  private readonly letter = new Letter();
  /** Whether he goes home between rounds at all. */
  wanted: () => boolean = () => true;
  /** The page is open and the mouse belongs to the player. */
  shopping = false;
  /** The page has opened or closed. */
  onShopping?: (on: boolean) => void;
  private room!: Room; private house!: House; private bike!: Bike; private trailer!: Trailer; private packing!: Packing;
  private readonly runner = new Runner(() => 0);
  private readonly stance = new Stance();
  /** Everything of his that stands in the real world. */
  private readonly outside = new Group();
  private readonly world: Scene;
  private hidden: Object3D[] = [];
  private queue: Name[] = [];
  private now: Name = 'sit';
  private t = 0;
  private before = 0;
  /** Metres ridden from the door. */
  private ridden = 0;
  private drawnFilm = -99;
  private take!: Move; private walk!: Move;
  private gift: Mesh | null = null; private giftHigh = 0;
  private path!: CatmullRomCurve3;
  private rect = { left: 0, top: 0, width: 0, height: 0 };
  private camera!: PerspectiveCamera;

  constructor(private figure: Figure, private host: HomeHost, ctx: GameContext) {
    this.world = ctx.scene; this.camera = ctx.camera;
    // He packs up his cameras before he rides home. When he has to run they stay.
    ctx.events.on('roundPhase', ({ phase }) => { if (phase === 'ride') this.kit.group.visible = false; });
  }

  /** Loads the furniture and builds the rooms, then draws each once so that nothing waits for a shader later. */
  async load(): Promise<void> {
    const [things, wallpaper, floor, damask, siding, slates, concrete] = await Promise.all([Things.load(), ...['wallpaper', 'floor', 'damask', 'siding', 'slates'].map(surface), loadSurface('concrete')]);
    this.room = new Room(things, { wallpaper, floor, damask });
    this.house = new House(things, { siding, slates, concrete });
    this.packing = new Packing(this.host.brand);
    this.bike = new Bike();
    this.trailer = new Trailer();
    this.outside.add(this.house.group, this.bike.group, this.trailer.group, this.kit.group);
    this.outside.visible = false; this.world.add(this.outside);
    const y = YARD.y;
    this.path = new CatmullRomCurve3([[-86.7, -9.6], [-86.9, -7], [-86.4, -3.4], [-83.4, 0.2], [-77.5, 1.45], [-68, 1.5], [-50, 1.5]].map(([x, z]) => new Vector3(x, y, z)), false, 'centripetal');
  }

  /** Gets the shaders of both places ready. `draw` makes one picture. */
  warm(ctx: GameContext, r: WebGLRenderer, draw: () => void): void {
    const c = ctx.camera, at = c.position.clone(), q = c.quaternion.clone(), v = this.figure.group.visible;
    this.room.photograph(r);
    this.figure.group.visible = true;
    this.indoors(); this.room.crowd(); c.position.set(0.5, FLOOR + 1.4, 2.4); c.lookAt(0.8, FLOOR + 0.9, -1); c.updateMatrixWorld();
    // Also what stands beside the picture: later the camera looks that way, too.
    const cut: Object3D[] = []; this.room.scene.traverse((o) => { if (o.frustumCulled) { o.frustumCulled = false; cut.push(o); } });
    draw(); for (const o of cut) o.frustumCulled = true;
    this.outdoors(ctx, true); this.trailer.group.visible = this.bike.pole.visible = this.kit.better = this.kit.group.visible = true;
    const wraps = this.packing.stack(this.house.step, Array.from({ length: WRAPS }, (_, fan) => ({ w: 0.4, h: 0.3, d: 0.3, fan })), [{ x: 0, z: 0.9 }]); this.kit.group.position.set(-84, YARD.y, -9); c.position.set(-80, YARD.y + 1.6, -4); c.lookAt(-88, YARD.y + 1.4, -14); c.updateMatrixWorld(); draw();
    for (const w of wraps) w.removeFromParent();
    this.gear(); this.restore(); this.outside.visible = this.kit.group.visible = false;
    this.figure.group.visible = v; c.position.copy(at); c.quaternion.copy(q); c.updateMatrixWorld();
  }

  /** Where he is: in his room, in front of the house, or on the bridge among the traffic. */
  get place(): Part['place'] { return this.part.place; }
  /** The lamp beside his door and the one on the bike, which burn at night. */
  get bulbs(): readonly Bulb[] {
    const { place } = this, { group, parked } = this.bike;
    if (this.done || !this.house.group.visible && !group.visible) return [];
    this.lantern.at.set(0, 0.9, 0.54).applyMatrix4(group.matrixWorld);
    return [...(place === 'yard' ? [this.porch] : []), ...(parked ? [] : [this.lantern])];
  }
  private porch: Bulb = { at: new Vector3(DOOR.x - DOOR.w / 2 - 0.3, PORCH + 1.66, DOOR.z + 0.24), color: [1, 0.66, 0.34], power: 7 };
  private lantern: Bulb = { at: new Vector3(), color: [1, 0.86, 0.62], power: 1.6 };
  /** Nothing moves while the page is open, so nothing needs drawing. */
  get still(): boolean { return this.shopping; }

  /** Starts with him shopping by himself (`opening`), or at the computer with the page open for the player. */
  start(ctx: GameContext, opening: boolean): void {
    this.clear();
    this.figure.headless = false; this.figure.bareheaded = false; this.figure.stow(null); this.figure.packed = false;
    this.bought = opening ? this.host.shop.starter : []; this.mail = []; this.received = false; this.gear();
    this.queue = opening ? ['film', 'bed', 'night', 'step', 'leave', 'bridge'] : ['hello', 'sit', 'shop', 'back', 'bed', 'night', 'step', 'bridge'];
    this.brief = !opening;
    this.follow(ctx);
  }
  private brief = false;
  /** Seconds in this part, also while it stands still. */
  private clock = 0;
  /** Alarms that he has heard tonight. */
  private rung = 0;

  /** To the next part of the story. */
  skip(ctx: GameContext): void { if (!this.shopping) { this.t = this.part.seconds; this.cutShort = true; }}
  private cutShort = false;
  /** Straight to the bridge, with whatever he has. */
  skipAll(ctx: GameContext): void { if (this.shopping) return; if (this.now === 'bridge') { this.skip(ctx); return; } this.queue = ['bridge']; this.t = this.part.seconds; this.cutShort = true; }

  clear(): void {
    this.host.infrared?.(0);
    this.t = this.dark = 0; this.told = this.done = this.cutShort = false; this.ridden = 0; this.drawnFilm = -99;
    if (this.shopping) this.closeShop();
    this.restore();
    this.house.group.visible = false; this.bike.group.visible = this.trailer.group.visible = false; this.bike.load.clear(); this.onBridge = false;
    this.outside.visible = this.kit.group.visible = false; this.letter.hide();
    this.figure.packed = true; this.figure.bareheaded = false; this.figure.headless = false;
  }

  /** Where he stands at the rail, looking down at the traffic. */
  private atRail(): void { const p = this.host.player; p.pos.set(-6.4, BRIDGE.deck + 2.1, -BRIDGE.halfWidth + 0.55); p.yaw = 0; p.pitch = -0.32; }

  /** Him at the rail and his bike behind him, for a round that starts without the ride there. */
  park(): void { if (this.onBridge) return; this.atRail(); this.pack(); this.settle(); }

  /** What he rides home on, if it stands on the bridge. */
  get wheels(): { bike: Bike; trailer: Trailer | null } | null { return this.onBridge ? { bike: this.bike, trailer: this.trailer.group.visible ? this.trailer : null } : null; }

  /** The bike stays on the bridge while he throws, where he left it or would have. */
  settle(): void {
    const b = this.bike, p = this.host.player.pos;
    b.parked = true; b.place(A.set(p.x - STOP.back, deckHigh(), p.z + STOP.side), Math.PI / 2); this.trailer.follow(b, deckHigh, true);
    this.gear(); this.kit.group.position.set(p.x, BRIDGE.deck + KERB, p.z); this.kit.group.visible = true; this.letter.hide();
    this.onBridge = true; this.restore(); this.house.group.visible = false; this.outside.visible = true; this.bike.group.visible = true; this.figure.headless = false; this.done = this.told = false; this.dark = 0;
  }
  private onBridge = false;
  /** Everything he has bought for his streams is where it belongs. */
  private gear(): void {
    const { shop } = this.host, owns = (id: string) => shop.owns(id);
    this.room.equip(owns, this.host.channel.followers); this.bike.pole.visible = owns('bike-camera'); this.kit.better = owns('bridge-camera');
  }
  /** The morning has come: what viewers sent is his now, whether he sees it on the doorstep or skips past it. */
  private receive(): void {
    if (this.received) return;
    this.received = true; this.mail = this.brief ? this.host.shop.collect() : []; this.gear();
    if (this.now === 'step' && this.queue[0] !== 'leave' && this.mail.some((p) => unboxed(p.id))) this.queue.unshift('leave');
    this.letter.show(this.mail);
  }
  /** He has thrown something: if it was on the trailer, it is gone from there. */
  unload(): void { if (this.onBridge && this.trailer.group.visible) this.trailer.fill(this.host.shop.bulky); }
  /** How far along the bridge bike and trailer stand in the way, if there is a trailer. */
  get tail(): number | null { return this.onBridge && this.trailer.group.visible ? new Box3().setFromObject(this.trailer.group).min.x : null; }

  private get part(): Part { return PARTS[this.now](this); }

  private follow(ctx: GameContext): void {
    const next = this.queue.shift();
    if (!next) { this.done = true; return; }
    this.now = next; this.t = this.before = this.clock = this.rung = 0;
    const place = this.part.place;
    this.host.infrared?.(0);
    ctx.events.emit('home', { place, part: next, first: !this.brief });
    if (place === 'room') this.indoors(); else if (place === 'yard') this.outdoors(ctx, false); else this.toBridge(ctx);
    this.begin(ctx);
    // Without the seconds that only matter the first time.
    if (this.brief) { if (next === 'night') this.t = 1.1; if (next === 'step') this.t = 0.45; }
    this.before = this.t;
  }

  private indoors(): void { this.restore(); this.room.hold(this.figure.group); this.figure.group.visible = true; this.host.stage(this.room.scene); }

  private outdoors(ctx: GameContext, all: boolean): void {
    this.restore();
    // The highway is out of sight behind the woods: only the scenery is drawn.
    this.hidden = ctx.scene.children.filter((o) => o.visible && !o.userData.scenery && o.name !== 'sky' && !o.userData.weather && !('isLight' in o) && o !== this.outside && o !== this.figure.group && o !== ctx.camera);
    for (const o of this.hidden) o.visible = false;
    this.outside.visible = this.house.group.visible = this.bike.group.visible = this.figure.group.visible = true;
    void all;
  }

  /** Back to the real world, as it was. */
  private restore(): void {
    for (const o of this.hidden) o.visible = true;
    this.hidden = [];
    this.world.add(this.figure.group);
    this.host.stage(null);
  }

  private toBridge(ctx: GameContext): void {
    this.restore(); this.house.group.visible = false; this.outside.visible = this.bike.group.visible = this.figure.group.visible = true;
  }

  private begin(ctx: GameContext): void {
    const r = this.room, f = this.figure, b = this.bike, w = ctx.weather;
    if (this.part.place !== 'room') this.receive();
    r.grey = w.kind === 'clear' ? 0 : 1; r.white = w.snow ? w.cover : 0;
    f.headless = false; f.bareheaded = this.now === 'night'; f.packed = this.now === 'leave' || this.now === 'bridge';
    r.talk(this.host.channel, this.now === 'film' ? 3 : 8);
    switch (this.now) {
      case 'hello': case 'film': case 'sit': r.day = 0; r.lamp = r.screen = 1; r.hour = 23.2; r.cover([], BED.x + 0.42, 0.05); this.show(-1); break;
      case 'shop': this.openShop(ctx); break;
      case 'back': r.screen = 1; break;
      case 'bed': r.day = 0; r.screen = 0.8; r.cover([], BED.x + 0.42, 0.05); break;
      case 'night': r.day = 0; r.lamp = 0; r.screen = 0; r.hour = 23.4; break;
      case 'step': this.deliver(); this.house.open = 0; b.parked = true; b.rolled = b.turned = 0; this.pack();
        // With the trailer it needs more room than there is beside the camera.
        b.place(A.set(this.trailer.group.visible ? -84.3 : -86.55, YARD.y + 0.03, -10.6), 0.12); this.trailer.follow(b, yardHigh, true); break;
      case 'leave': this.house.open = 0.55; b.parked = false; b.steer = b.lean = 0; this.pack(); this.hitched = false; break;
      case 'bridge': {
        this.atRail();
        b.parked = false; b.rolled = b.turned = 0; this.pack(); this.hitched = false; this.walk = dismount(STOP.side, STOP.back, KERB);
      }
    }
  }

  private hitched = false;
  private big: Object3D[] = [];
  /** The trailer comes along. At the start of a scene it stands straight behind the bike. */
  private tow(ground: (z: number) => number): void { if (this.trailer.group.visible) this.trailer.follow(this.bike, ground, !this.hitched); this.hitched = true; }

  /** The parcels on the porch, with a small one on top that he will pick up, and big things to the left and right as they are. */
  private deliver(): void {
    const boxes = boxesFor(this.came, 8).map((b) => ({ ...b, w: Math.min(b.w, 0.62), h: Math.min(b.h, 0.42), d: Math.min(b.d, 0.5) })), step = this.house.step;
    const gift = this.came.length ? { w: 0.36, h: 0.24, d: 0.27, ...(this.mail.length && { fan: 0 }) } : null, columns = [{ x: 0, z: TAKE.z }, { x: 0.76, z: 0.98 }, { x: -0.76, z: 0.92 }, { x: 1.32, z: 0.86 }, { x: -1.3, z: 0.98 }];
    // The one under the gift stays low, so that he can be seen behind it.
    const base = boxes.pop() ?? { w: 0.5, h: 0.2, d: 0.4 }, big = delivered(this.came.filter((b) => unboxed(b.id)).map((b) => b.id)), free = columns.slice(1).filter((c) => !big.some((_, i) => (i ? 1 : -1) * c.x > 0));
    step.remove(...this.big); this.big = big;
    this.packing.stack(step, free.length ? boxes : [], free, 9);
    big.forEach((o, i) => { o.position.set((i ? 1 : -1) * 1.72, 0, 0.86); o.rotation.y = (i ? -1 : 1) * 0.16; step.add(o); });
    this.gift = null; this.giftHigh = 0;
    if (gift) {
      const o = this.packing.box(base, 41), g = this.packing.box(gift, 42);
      o.position.set(0, base.h / 2, TAKE.z); o.rotation.y = 0.1; this.giftHigh = base.h + gift.h / 2; g.position.set(0, this.giftHigh, TAKE.z); step.add(o, g); this.gift = g;
    }
    this.take = collect(0.18, this.giftHigh + 0.12);
  }

  /** What fits on the rack, and on the trailer if he has one: big things first, parcels when there are none. */
  private pack(): void {
    const { shop } = this.host, t = this.trailer, porch = this.now === 'step', fresh = this.came.filter((b) => unboxed(b.id)).flatMap((b) => Array<string>(b.count).fill(b.id)), big = [...shop.bulky];
    // What has just come still stands at the door.
    for (const id of fresh) { const i = big.indexOf(id); if (i >= 0) big.splice(i, 1); }
    t.group.visible = shop.trailer && !(porch && fresh.includes('trailer'));
    t.fill(porch ? big : [...fresh, ...big], porch ? 0 : fresh.length);
    const boxes = t.group.visible && !t.load.children.length && !porch ? boxesFor(this.came, 6).map((b) => ({ ...b, w: Math.min(b.w, 0.6), h: Math.min(b.h, 0.36), d: Math.min(b.d, 0.55) })) : [];
    this.packing.stack(t.parcels, boxes, [{ x: 0, z: 0.3 }, { x: 0, z: -0.32 }], 33);
    if (boxes.length) { this.packing.stack(this.bike.load, [], [{ x: 0, z: 0 }]); return; }
    const all: Box[] = boxesFor(this.came, 3).map((b) => ({ ...b, w: Math.min(b.w, 0.42), h: Math.min(b.h, 0.26), d: Math.min(b.d, 0.4) }));
    this.packing.stack(this.bike.load, all, [{ x: 0, z: 0 }], 21);
  }

  // ---- the page on the glass

  private openShop(ctx: GameContext): void {
    const shop = this.host.shop;
    this.shopping = true; this.camera = ctx.camera;
    // The ride from home is worth seeing again when there is something new behind the bike.
    shop.onDone = (b) => { this.bought = b; if (b.some((q) => unboxed(q.id))) this.queue.splice(this.queue.indexOf('bridge'), 0, 'leave'); this.closeShop(); this.t = Infinity; };
    shop.open(); this.fit();
    this.onShopping?.(true);
  }
  private closeShop(): void { this.shopping = false; this.host.shop.close(); this.onShopping?.(false); }

  /** Lays the page exactly over the glass, wherever that is on the screen now. Call again when the window changes. */
  fit(): void {
    if (!this.shopping) return;
    this.close(this.camera, 1); this.camera.updateMatrixWorld();
    const a = A.set(SCREEN.x - SCREEN.w / 2, FLOOR + SCREEN.y + SCREEN.h / 2, SCREEN.z).project(this.camera), b = B.set(SCREEN.x + SCREEN.w / 2, FLOOR + SCREEN.y - SCREEN.h / 2, SCREEN.z).project(this.camera);
    const r = this.rect; r.left = ((a.x + 1) / 2) * innerWidth; r.top = ((1 - a.y) / 2) * innerHeight; r.width = ((b.x - a.x) / 2) * innerWidth; r.height = ((a.y - b.y) / 2) * innerHeight;
    r.left -= 1; r.top -= 1; r.width += 2; r.height += 2; // no seam
    Object.assign(this.host.shop.root.style, { position: 'fixed', left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
  }
  /** Square in front of the glass, near enough that it fills the window but for the rim. */
  private close(c: PerspectiveCamera, _k: number): void {
    // Chat has its place beside the monitor, so that goes a little to the left.
    const f = Math.tan((LENS * Math.PI) / 360), aside = (this.host.aside?.() ?? 0) / innerWidth, d = Math.max(SCREEN.h / 0.9, SCREEN.w / (aside ? 0.97 : 0.94) / (1 - aside) / c.aspect) / 2 / f;
    const x = SCREEN.x + aside * f * d * c.aspect;
    c.position.set(x, FLOOR + SCREEN.y, SCREEN.z + d); c.up.set(0, 1, 0); c.lookAt(x, FLOOR + SCREEN.y, SCREEN.z);
    if (c.fov !== LENS) { c.fov = LENS; c.updateProjectionMatrix(); }
  }

  /** Redraws the monitor, no more often than anyone would notice. */
  private show(t: number): Pointer {
    if (t >= 0 && t - this.drawnFilm < 0.045) return this.pointer;
    this.drawnFilm = t;
    this.pointer = this.host.shop.film(this.room.canvas.getContext('2d')!, t);
    this.room.repaint();
    return this.pointer;
  }
  private pointer: Pointer = { x: 0.5, y: 0.5, press: false };

  // ---- playing it

  /** Once a frame. `v` is the camera. */
  update(ctx: GameContext, dt: number, v: View): void {
    v.up = undefined; v.focus = undefined; this.shake = 0.6;
    this.clock += dt;
    const { sleep } = this.host.channel;
    if (this.now === 'night' && sleep && !sleep.over && this.t < BELL) this.t = Math.min(DOZE, this.t + dt); else this.t += dt;
    if (this.t >= this.part.seconds) {
      const cut = this.cutShort; this.cutShort = false;
  
      this.follow(ctx);
      if (this.done) { this.dark = 0; return; }
      if (cut) this.dark = 1;
    }
    const t = this.t, was = this.before;
    this.before = t;
    const at = (s: number) => was < s && t >= s, say = (sound: Household, p: Vector3) => ctx.events.emit('household', { sound, position: p.clone() });
    this[this.now](ctx, dt, t, v, at, say);
    const r = this.runner; r.hold = this.stance; r.held = 1; r.update(Math.max(1e-4, dt)); this.figure.follow(r);
    if (this.part.place === 'room') this.room.light();
    const left = this.part.seconds - t;
    this.dark = this.now === 'bridge' || this.now === 'shop' || this.now === 'hello' || this.now === 'sit' || (this.now === 'film' && t > FADE) || this.now === 'back' ? (this.now === 'bridge' || this.now === 'film' ? Math.max(0, 1 - t / FADE) : 0)
      : Math.max(0, 1 - t / 0.18, 1 - left / (this.now === 'bed' ? 0.6 : 0.18));
    if (this.now === 'hello') this.dark = Math.max(0, 1 - t / FADE);
    if (this.now === 'sit') this.dark = Math.max(0, 1 - t / 0.12);
  }

  private look(v: View, pos: Vector3, look: Vector3, fov: number): void { v.pos.copy(pos); v.look.copy(look); v.fov = fov; }

  /** His hand follows the pointer. Returns true at the moment he clicks. */
  private screening(t: number, dt: number): boolean {
    const was = this.pointer.press, p = this.show(t), c = this.host.clicked, press = p.press ? 1 : 0;
    this.hx += (p.x * 2 - 1 - this.hx) * Math.min(1, dt * 14); this.hy += (p.y * 2 - 1 - this.hy) * Math.min(1, dt * 14);
    this.room.point(this.hx, this.hy);
    atDesk(this.hx, this.hy, press, 0.5 + 0.5 * smooth((t - c + 2) / 2), t, this.stance);
    return p.press && !was;
  }
  private hx = 0; private hy = 0;

  /** What his viewers see of him at home: his mask from above the monitor, lit by the page. He says hello. */
  private 'hello'(ctx: GameContext, dt: number, t: number, v: View, at: At): void {
    this.screening(-1, dt); atDesk(0, 0, 0, 0.8, t, this.stance);
    HELLO.at(t, ROOM_FRAME, this.stance);
    if (at(0.45)) ctx.events.emit('voice', { kind: 'laugh', position: B.set(SCREEN.x, FLOOR + 1.3, -0.6).clone(), pitch: 125, seconds: 0.8, seed: 8 });
    this.look(v, B.set(SCREEN.x + 0.02, FLOOR + SCREEN.y + SCREEN.h / 2 + 0.05, SCREEN.z + 0.05), C.set(SCREEN.x - 0.02, FLOOR + 1.2, -0.62), 62);
    this.shake = 0;
  }

  private 'film'(ctx: GameContext, dt: number, t: number, v: View, at: At, say: Say): void {
    void ctx;
    const c = this.host.clicked, m = A.set(SCREEN.x + 0.3, FLOOR + 0.84, -1.05);
    if (this.screening(t, dt)) say('click', m);
    this.room.talk(this.host.channel, 3 + Math.floor(t / 1.6));
    if (t > c + 0.3) CHEER.at(t - c - 0.3, ROOM_FRAME, this.stance);
    if (at(c + 0.55)) ctx.events.emit('voice', { kind: 'laugh', position: B.set(SCREEN.x, FLOOR + 1.3, -0.6).clone(), pitch: 125, seconds: 1.4, seed: 3 });
    // Over his right shoulder, creeping in until he orders, then back out to give him room.
    const k = smooth(t / (c + 0.2)), back = smooth((t - c - 0.15) / 0.9);
    this.look(v, B.set(-0.18 - 0.1 * k + 0.1 * back, FLOOR + 1.56 - 0.08 * k + 0.08 * back, 0.42 - 0.66 * k + 0.8 * back), C.set(SCREEN.x + 0.14 - 0.08 * k + 0.06 * back, FLOOR + 1.13 + 0.04 * back, SCREEN.z), 44 - 9 * k + 9 * back);
    v.focus = B.distanceTo(C);
  }

  private 'sit'(_ctx: GameContext, dt: number, t: number, v: View): void {
    this.screening(-1, dt); atDesk(0, 0, 0, 0.6, t, this.stance);
    this.glide(v, smooth(t / 1.7));
  }
  /** From behind him (0) to the glass (1). */
  private glide(v: View, k: number): void {
    const c = this.camera, p = c.position.clone(), q = c.quaternion.clone(), f = c.fov;
    this.close(c, 1); A.copy(c.position); const beside = A.x - SCREEN.x; c.position.copy(p); c.quaternion.copy(q); if (f !== c.fov) { c.fov = f; c.updateProjectionMatrix(); }
    // Past his shoulder rather than through his head.
    const u = 1 - k, side = 0.62 * u * u + 0.95 * u * k;
    v.pos.set(A.x + side, A.y + 0.5 * u, A.z + 1.75 * u * u + 0.32 * u * k * 2);
    v.look.set(SCREEN.x + beside * k, FLOOR + SCREEN.y + 0.02 * u, SCREEN.z); v.fov = 46 + (LENS - 46) * k; this.shake = 0.6 * u;
    this.figure.group.visible = k < 0.9;
  }

  private 'shop'(_ctx: GameContext, _dt: number, _t: number, v: View): void { this.glide(v, 1); this.shake = 0; atDesk(0, 0, 0, 0.6, 0, this.stance); }

  private 'back'(ctx: GameContext, _dt: number, t: number, v: View, at: At): void {
    const got = this.bought.length > 0;
    this.show(got ? this.host.clicked + 0.5 : -1);
    if (got) CHEER.at(Math.max(0, t - 0.35), ROOM_FRAME, this.stance); else atDesk(0, 0, 0, 0.3, t, this.stance);
    if (got && at(0.5)) ctx.events.emit('voice', { kind: 'laugh', position: B.set(SCREEN.x, FLOOR + 1.3, -0.6).clone(), pitch: 125, seconds: 0.9, seed: 4 });
    this.glide(v, 1 - 0.75 * smooth(t / 1.1));
  }

  private 'bed'(ctx: GameContext, _dt: number, t: number, v: View, at: At, say: Say): void {
    DIVE.at(t, ROOM_FRAME, this.stance);
    const r = this.room, bed = A.set(BED.x, FLOOR + 0.5, BED.z);
    if (at(0.3)) say('chair', B.set(-0.9, FLOOR, -0.5));
    if (at(0.86) || at(1.16)) say('step', B.set(0.3, FLOOR, 0));
    if (at(1.2)) ctx.events.emit('voice', { kind: 'shout', position: bed.clone(), pitch: 125, seconds: 0.6, seed: 9 });
    for (const l of LANDS) if (at(l)) say('bounce', bed);
    // The jolt puts out the lamp.
    const jolt = t - LANDS[0];
    if (at(LANDS[0] + 0.55)) say('click', B.set(-1.5, FLOOR + 1, -1.3));
    r.lamp = jolt < 0 ? 1 : jolt < 0.55 ? (Math.sin(jolt * 60) * Math.sin(jolt * 23) > 0.35 ? 0.15 : 1) : 0;
    r.screen = 0.8; r.cover([], BED.x + 0.42, 0.05 - 0.04 * smooth(jolt / 0.2));
    const k = smooth((t - 0.2) / 1.7);
    this.look(v, B.set(0.35 + 0.35 * k, FLOOR + 1.5 - 0.1 * k, 2.5), C.set(-0.1 + 1.0 * k, FLOOR + 0.88 - 0.08 * k, -0.7), 47 - 3 * k);
    this.shake = 0.6 + 4 * Math.exp(-Math.max(0, jolt) * 7) * (jolt > 0 ? 1 : 0);
  }

  private 'night'(ctx: GameContext, dt: number, t: number, v: View, at: At, say: Say): void {
    const r = this.room, up = t - UP, { clock } = this, breath = 0.5 - 0.5 * Math.cos(clock * 2.9), head = A.set(BED.x + 0.7, FLOOR + 0.7, BED.z), { sleep: paid } = this.host.channel;
    // Hours pass in a second and a half, then it is a quarter past eight.
    // Before a round at night he sleeps through the day as well, until half past eight in the evening.
    const go = smooth((t - 0.9) / 1.9), dusk = ctx.weather.night, late = paid ? SMALL_HOURS * paid.gone : 0;
    r.day = dusk ? 1 - Math.abs(1 - 2 * go) : go; r.hour = 23.4 + (dusk ? 21.1 : 8.85) * (late + (1 - late) * go); r.lamp = 0; r.screen = 0;
    // Somebody has paid for an alarm: the lamp flashes, and he shoots up and falls back.
    const since = paid?.alarms && t < BELL ? paid.since : Infinity, jolt = since < JOLT ? Math.sin(Math.PI * Math.min(1, since / JOLT)) ** 0.7 : 0;
    if (paid && paid.alarms > this.rung) {
      this.rung = paid.alarms; say('alarm', B.set(1.35, FLOOR + 0.8, -0.2));
      ctx.events.emit('voice', { kind: 'gasp', position: head.clone(), pitch: 125, seconds: 0.4, seed: 7 + this.rung });
    }
    if (since < FLASH) r.lamp = Math.sin(since * 38) > 0 ? 0.9 : 0;
    if (up < 0 && jolt > 0) WAKE.at(0.34 * jolt, ROOM_FRAME, this.stance); else if (up < 0) sleep(breath, this.stance); else WAKE.at(up, ROOM_FRAME, this.stance);
    if (paid ? since > 0.9 && Math.floor(clock / 2.17) !== Math.floor((clock - dt) / 2.17) : at(0.1) || at(2.27)) say('snore', head);
    if (at(BELL)) say('bell', B.set(1, FLOOR + 1.5, 4));
    if (at(UP + 0.05)) ctx.events.emit('voice', { kind: 'gasp', position: head.clone(), pitch: 125, seconds: 0.4, seed: 7 });
    if (at(UP + 1.35)) ctx.events.emit('voice', { kind: 'shout', position: head.clone(), pitch: 125, seconds: 0.8, seed: 12 });
    // As he sits up the blanket slides into his lap. It has to see where his legs are now, not a frame ago.
    this.runner.hold = this.stance; this.runner.held = 1; this.runner.update(1e-4);
    const sit = up < 0 ? smooth(jolt) * 0.9 : smooth(up / 0.3), j = this.runner.joints;
    r.cover(under((n) => j[n].p, sit), BED.x + 0.42 - 0.24 * sit, 0.02 + 0.03 * sit);
    // His cap has slid down over his eyes, and flies off when he sits up.
    const h = j.head;
    if (up < 0.1 && this.rung < 1) { Q.setFromAxisAngle(X, 0.42).premultiply(h.q); this.figure.placeHat(C.copy(h.p).add(B.set(0, 0.0, 0.035).applyQuaternion(h.q)), Q, 0); }
    else this.figure.bareheaded = false;
    this.look(v, B.set(1.3 + 0.08 * go, FLOOR + 1.32, 1.2 - 0.1 * go), C.set(BED.x + 0.42, FLOOR + 0.72 + 0.12 * smooth(up / 0.5), -0.72), 44);
    if (this.brief) {
      // The camera above his desk never sleeps. By night it sees in black and white, and with the first light its colours come back.
      this.look(v, B.set(0.62, FLOOR + 2.02, 0.98), C.set(BED.x + 0.1, FLOOR + 0.66, -0.86), 54); this.shake = 0;
      this.host.infrared?.(r.day < 0.4 ? 1 : 0);
    }
  }

  private 'step'(ctx: GameContext, _dt: number, t: number, v: View, at: At, say: Say): void {
    const h = this.house, door = FRAME.makeTranslation(DOOR.x, PORCH, DOOR.z), s = this.stance;
    h.open = smooth((t - 0.05) / 0.45);
    if (at(0.06)) say('door', A.set(DOOR.x, PORCH + 1, DOOR.z));
    this.take.at(this.gift ? t : Math.min(t, 1.05), door, s);
    if (at(1.2)) ctx.events.emit('voice', { kind: 'laugh', position: A.set(DOOR.x, PORCH + 1.6, DOOR.z).clone(), pitch: 125, seconds: 1.4, seed: 5 });
    if (at(TAKE.at)) say('box', A.set(DOOR.x, PORCH + 0.4, DOOR.z + 0.9));
    if (this.gift && t > TAKE.at) {
      const g = this.gift, k = smooth((t - TAKE.at) / 0.12);
      A.addVectors(s.ends[0], s.ends[1]).multiplyScalar(0.5).sub(h.step.position); A.y += 0.02;
      g.position.lerpVectors(B.set(0, this.giftHigh, TAKE.z), A, k);
      g.rotation.x = -0.35 * smooth((t - TAKE.at) / 0.7);
    }
    const k = smooth(t / 3.4);
    this.look(v, B.set(DOOR.x + 0.95 - 0.55 * k, PORCH + 0.75 + 0.2 * k, DOOR.z + 5.2 - 0.9 * k), C.set(DOOR.x + 0.02, PORCH + 0.95 + 0.2 * k, DOOR.z + 0.4), 38 - 3 * k);
  }

  private 'leave'(_ctx: GameContext, dt: number, t: number, v: View, at: At, say: Say): void {
    const b = this.bike, long = this.path.getLength(), speed = Math.min(6.2, 1.6 + 1.5 * t);
    this.ridden += speed * dt; // metres along the way
    const u = Math.min(0.99, this.ridden / long), p = this.path.getPointAt(u, A), d = this.path.getTangentAt(u, B), yaw = Math.atan2(d.x, d.z), e = this.path.getTangentAt(Math.min(1, u + 0.6 / long), C);
    let turn = Math.atan2(e.x, e.z) - yaw; turn = Math.atan2(Math.sin(turn), Math.cos(turn));
    b.rolled = this.ridden; b.turned = this.ridden * 1.15; b.steer += (turn * 1.4 - b.steer) * Math.min(1, dt * 9); b.lean += (turn * speed * 0.17 + 0.03 * Math.sin(b.turned) - b.lean) * Math.min(1, dt * 6);
    p.y = yardHigh(p.z);
    b.place(p, yaw); this.tow(yardHigh); ride(b, this.stance, 0, 1);
    if (at(0.7) || at(0.95)) say('bicycle', p);
    // What sticks out furthest behind him has to be in the picture too.
    const l = this.trailer, more = l.group.visible ? Math.max(0, l.back - 2.6) : 0, tall = l.group.visible ? Math.max(4.2, l.high * 1.45, 4.2 + more * 0.75) : 4.2;
    const chest = C.copy(p).setY(p.y + 1.05 + (tall - 4.2) * 0.2).addScaledVector(D.set(Math.sin(yaw), 0, Math.cos(yaw)), -more * 0.6), k = smooth((t - 0.6) / 2.6);
    this.look(v, B.set(-80.2, YARD.y + 1.25 + 0.15 * k, -4.6 + 1.2 * k), chest, 40);
    v.fov = Math.min(more ? 60 : 44, Math.max(24, (Math.atan(tall / 2 / B.distanceTo(chest)) * 360) / Math.PI));
  }

  private 'bridge'(ctx: GameContext, dt: number, t: number, v: View, at: At, say: Say): void {
    const b = this.bike, p = this.host.player.pos, x = p.x - STOP.back, z = p.z + STOP.side;
    // Rolls up, brakes, and puts a foot down.
    const s = t - ROLL, gone = s < 0 ? SPEED * t : SPEED * ROLL + SPEED * (Math.min(s, BRAKE) - Math.min(s, BRAKE) ** 2 / (2 * BRAKE)), off = t - HALT - 0.25;
    A.set(x - STOP.from + gone, deckHigh(), z);
    if (s < 0) b.turned = gone * 1.15; else b.turned += (Math.round((b.turned - 0.4) / (Math.PI * 2)) * Math.PI * 2 + 0.4 - b.turned) * Math.min(1, dt * 5);
    b.rolled = gone - 0.15 * smooth(s / 0.5);
    const foot = smooth((t - HALT + 0.35) / 0.4);
    if (off < 0.35) { b.parked = false; b.lean = 0.03 * Math.sin(b.turned) * (s < 0 ? 1 : 0) + 0.10 * foot; b.steer = 0.02 * Math.sin(b.turned) + 0.12 * foot; } else { b.parked = true; b.steer = 0.12 + 0.23 * smooth((off - 0.35) / 0.5); }
    b.place(A, Math.PI / 2); this.tow(deckHigh);
    if (off < 0) ride(b, this.stance, foot, s < 0 ? 0.7 : 0, 0.25 * smooth(s / 1));
    else this.walk.at(off, FRAME.makeRotationY(Math.PI / 2).setPosition(x, BRIDGE.deck + 0.012, z), this.stance);
    if (at(0.5) || at(0.75)) say('bicycle', A);
    if (at(ROLL + 0.1)) say('brake', A);
    if (at(HALT + 0.6)) say('stand', A);
    if (at(HALT + 1.25) || at(HALT + 1.6)) say('step', p);
    // The camera waits by the parapet, then turns to the road and slips in to where his eyes are.
    const eye = B.copy(p), way = C.set(0, 0, -1).applyAxisAngle(X, this.host.player.pitch).add(eye), k = smooth((off - 0.75) / 1.45), mid = smooth((off - 0.1) / 1.3);
    v.pos.set(p.x + 2.6, BRIDGE.deck + 1.35, p.z + 0.75).lerp(D.set(p.x + 2.2, BRIDGE.deck + 1.95, p.z + 0.95), mid).lerp(eye, k);
    v.look.copy(A).setY(A.y + 1.05).lerp(D.copy(p).setY(BRIDGE.deck + 1.35), smooth(off / 0.9)).lerp(way, k);
    const d = v.pos.distanceTo(D.copy(A).setY(A.y + 1));
    v.fov = off < 0.1 ? Math.min(46, Math.max(20, frame(d, 3.1))) : 46; v.fov += (65 - v.fov) * k;
    v.focus = k > 0 ? d + 60 * k * k : undefined;
    this.shake = 0.7 * (1 - k);
    if (k > 0.8) this.figure.group.visible = false;
  }
}
const D = new Vector3(), FRAME = new Matrix4(), LENS = 50;
type At = (s: number) => boolean;
type Say = (sound: Household, p: Vector3) => void;

const PARTS: Record<Name, (h: Home) => Part> = {
  hello: () => ({ place: 'room', seconds: 2.4 }),
  film: (h) => ({ place: 'room', seconds: h['host'].clicked + 2.1 }),
  sit: () => ({ place: 'room', seconds: 1.7 }),
  shop: () => ({ place: 'room', seconds: Infinity }),
  back: (h) => ({ place: 'room', seconds: h.bought.length ? 1.9 : 0.8 }),
  bed: () => ({ place: 'room', seconds: 3.3 }),
  night: (h) => ({ place: 'room', seconds: h['brief'] ? UP + 1.5 : UP + 2.5 }),
  step: (h) => ({ place: 'yard', seconds: h.mail.length ? 4.6 : h.bought.length ? 3.9 : 1.0 }),
  leave: () => ({ place: 'yard', seconds: 4.4 }),
  bridge: () => ({ place: 'road', seconds: HALT + 0.25 + 2.3 }),
};
