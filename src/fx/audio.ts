import { Vector3 } from 'three';
import { mulberry, seen, type GameContext, type System } from '../core/context';
import type { Household } from '../core/events';
import type { ItemDef } from '../throwing/catalog';
import { coverAt } from '../core/weather';
import type { Vehicle } from '../vehicles/vehicle';
import type { Item } from '../throwing/item';
import type { Tricks } from '../throwing/tricks';
import { AIR, air } from '../weather/air';
import { swish } from '../weather/noise';
import { WeatherSound } from '../weather/sound';
import { BRIDGE, wrap } from '../world/road';
import type { Burning } from './burning';
import * as S from './synth';
import { Voices } from './voices';

const FILES = import.meta.glob<string>('./sounds/*.mp3', { query: '?inline', import: 'default', eager: true });
const CRIES = import.meta.glob<string>('./voices/*.mp3', { query: '?inline', import: 'default', eager: true });
/** Who a swarm's sound belongs to: the replay makes new swarms for every picture. */
const HUM = [{}, {}];
const SOUND = 343, MAX_VOICES = 44;

/** Every sound that gets ready before it is needed: how many takes, and how to make one. */
const RECIPES: Record<string, [number, (b: S.Bank, r: () => number) => Float32Array]> = {
  distance: [1, (_b, r) => S.distance(r)], roar: [2, (_b, r) => S.tyreRoar(r)], engine: [2, (_b, r) => S.engine(r)],
  hornA: [1, () => S.horn(420, 505)], hornB: [1, () => S.horn(349, 440)], hornC: [1, () => S.horn(466, 466 * 1.19)],
  wail: [1, () => S.siren(4.4)], yelp: [1, () => S.siren(0.33)],
  whoosh: [2, (_b, r) => S.whoosh(r)],
  panel: [4, (b, r) => S.panelHit(b, r, 0.25)], panelBig: [3, (b, r) => S.panelHit(b, r, 1)],
  crash0: [4, (b, r) => S.crash(b, r, 0.12)], crash1: [4, (b, r) => S.crash(b, r, 0.5)], crash2: [3, (b, r) => S.crash(b, r, 1)],
  carGlass: [4, S.carGlass], scrape: [2, S.scrape], hiss: [1, (_b, r) => S.hiss(r)],
  stone: [3, (b, r) => S.masonry(b, r, false)], stoneBreak: [3, (b, r) => S.masonry(b, r, true)],
  glass: [2, S.bottle], glassBreak: [3, S.bottle], ceramic: [2, S.ceramic], ceramicBreak: [3, S.ceramic],
  chain: [2, S.chain], stretch: [2, (_b, r) => S.stretch(r)], twang: [2, S.twang],
  bell: [2, (b, r) => S.bell(b, r)], golf: [4, (_b, r) => S.golf(r)], egg: [3, S.egg], fizz: [3, S.fizz],
  rustle: [4, (_b, r) => S.rustle(r)], flap: [3, (_b, r) => S.flap(r)], squelch: [3, S.squelch],
  steel: [3, (b, r) => S.clang(b, r, 1)], tin: [3, S.rattle], wet: [3, S.splat], rubber: [2, (_b, r) => S.rubber(r)],
  wood: [2, (b, r) => S.woodHit(b, r, false)], woodBreak: [2, (b, r) => S.woodHit(b, r, true)],
  soft: [2, (_b, r) => S.soft(r, false)], softBreak: [2, (_b, r) => S.soft(r, true)], pop: [2, S.pop], tackle: [2, S.tackle],
  bodyFall: [3, (_b, r) => S.bodyFall(r)], chime: [1, () => S.chime()], coins: [1, () => S.coins()], faceSlap: [3, (_b, r) => S.faceSlap(r)], glassesFall: [2, (_b, r) => S.glassesFall(r)],
  click: [2, (_b, r) => S.click(r)], bedBounce: [2, (_b, r) => S.bedBounce(r)], snore: [2, (_b, r) => S.snore(r)], doorbell: [1, () => S.doorbell()], airhorn: [2, (_b, r) => S.airhorn(r)],
  doorOpens: [1, S.doorOpens], bikeBell: [1, (_b, r) => S.bikeBell(r)], bikeBrake: [1, (_b, r) => S.bikeBrake(r)],
  piano: [2, (b, r) => S.piano(b, r, false)], pianoBreak: [2, (b, r) => S.piano(b, r, true)], balloon: [2, (_b, r) => S.balloon(r)], blowout: [3, S.blowout],
  explosion: [2, S.explosion], rocket: [3, (_b, r) => S.rocket(r)], rocketBurst: [3, S.rocketBurst], buzz: [1, (_b, r) => S.buzz(r)],
  whoomp: [3, (_b, r) => S.whoomp(r)], flames: [2, (_b, r) => S.flames(r)], swish: [2, (_b, r) => swish(r)],
};

/** What his place sounds like: which take, how loud, how fast. */
const HOUSEHOLD: Record<Household, [string, number, number]> = {
  alarm: ['airhorn', 0.55, 1], click: ['click', 0.5, 1], chair: ['wood', 0.35, 0.7], step: ['soft', 0.5, 0.9], bounce: ['bedBounce', 0.9, 1], snore: ['snore', 0.8, 1], bell: ['doorbell', 0.6, 1],
  door: ['doorOpens', 0.7, 1], box: ['soft', 0.6, 1.2], bicycle: ['bikeBell', 0.5, 1], brake: ['bikeBrake', 0.35, 1], stand: ['steel', 0.25, 1.5],
};

const keep = (x: Float32Array) => { const b = new AudioBuffer({ length: x.length, numberOfChannels: 1, sampleRate: S.RATE }); b.getChannelData(0).set(x); return b; };

interface Shot { src: AudioBufferSourceNode; rate: number; gain: number }
interface Want { key: object; at: Vector3; gain: number; rate: number }

/** A few looping voices shared by whatever is loudest right now, each staying with its owner. */
class Loops {
  private slots: { key: object | null; g: GainNode; p: PannerNode; s: AudioBufferSourceNode }[] = [];
  constructor(private ac: AudioContext, out: AudioNode, takes: AudioBuffer[], n: number, tone = 20000) {
    for (let i = 0; i < n; i++) {
      const s = ac.createBufferSource(), g = ac.createGain(), p = panner(ac, false), f = ac.createBiquadFilter();
      s.buffer = takes[i % takes.length]; s.loop = true; g.gain.value = 0; f.type = 'lowpass'; f.frequency.value = tone;
      s.connect(f).connect(g).connect(p).connect(out); s.start(0, (i * 0.37) % s.buffer.duration);
      this.slots.push({ key: null, g, p, s });
    }
  }
  update(wants: Want[]): void {
    const t = this.ac.currentTime;
    wants.sort((a, b) => b.gain - a.gain); wants.length = Math.min(wants.length, this.slots.length);
    for (const s of this.slots) if (s.key && !wants.some((w) => w.key === s.key)) { s.key = null; s.g.gain.setTargetAtTime(0, t, 0.06); }
    for (const w of wants) {
      let s = this.slots.find((q) => q.key === w.key);
      if (!s) {
        s = this.slots.find((q) => !q.key);
        if (!s) continue;
        s.key = w.key; s.s.playbackRate.setValueAtTime(w.rate, t); move(s.p, w.at, t, 0.001);
      }
      s.g.gain.setTargetAtTime(w.gain, t, 0.04); s.s.playbackRate.setTargetAtTime(w.rate, t, 0.05); move(s.p, w.at, t, 0.03);
    }
  }
}

function panner(ac: AudioContext, close: boolean): PannerNode {
  const p = ac.createPanner();
  p.panningModel = close ? 'HRTF' : 'equalpower'; p.distanceModel = 'inverse'; p.refDistance = 9; p.rolloffFactor = 1.1;
  return p;
}
function move(p: PannerNode, v: Vector3, t: number, k: number): void {
  p.positionX.setTargetAtTime(v.x, t, k); p.positionY.setTargetAtTime(v.y, t, k); p.positionZ.setTargetAtTime(v.z, t, k);
}

const F = new Vector3(), U = new Vector3(), R = new Vector3();

/**
 * Plays the world in 3D: passing cars with Doppler, crashes built from layered recordings, delay and
 * muffling with distance, echo off the cutting. Sounds are made while the player reads the title.
 */
export class GameAudio implements System {
  private ac: AudioContext | null = null;
  private takes: Record<string, AudioBuffer[]> = {};
  private ready = false;
  private out!: GainNode; private wet!: GainNode;
  private shots = new Set<Shot>();
  private rnd = mulberry(99);
  private heat = new Map<object, { level: number; t: number }>();
  private loops?: { roar: Loops; engine: Loops; skid: Loops; scrape: Loops; hiss: Loops; jet: Loops; bees: Loops; swish: Loops; flames: Loops; horn: Loops[]; siren: Loops[] };
  private grind = new Map<Vehicle, { at: Vector3; force: number }>();
  private bed!: GainNode; private weather!: WeatherSound;
  private pace = 1;
  /** How much of the highway can be heard from where he is. */
  private near = 1;
  private voices = new Voices();

  /** Gas and smoke that hiss out of something, seconds left. */
  private vents: { item: Item; left: number; what: 'gas' | 'smoke' }[] = [];

  constructor(private fires?: Burning, private tricks?: Tricks) {}

  start(): void {
    if (!this.ac) {
      try { this.ac = new AudioContext({ sampleRate: S.RATE }); } catch { return; }
      const ac = this.ac, squeeze = ac.createDynamicsCompressor(), room = ac.createConvolver(), ir = ac.createBuffer(2, Math.ceil(1.6 * S.RATE), S.RATE);
      squeeze.threshold.value = -14; squeeze.ratio.value = 5; squeeze.attack.value = 0.002; squeeze.release.value = 0.22;
      this.out = ac.createGain(); this.wet = ac.createGain(); this.wet.gain.value = 0.55;
      for (const c of [0, 1]) ir.getChannelData(c).set(S.echo(this.rnd));
      room.buffer = ir;
      this.out.connect(squeeze); this.wet.connect(room).connect(squeeze); squeeze.connect(ac.destination);
    }
    void this.ac.resume();
    this.wire();
  }

  /** Silence until the next `start()`, which carries on where the sound stopped. */
  pause(): void { void this.ac?.suspend(); }

  /** Starts the constant sounds once both the player has clicked and the takes exist. */
  private wire(): void {
    const ac = this.ac, k = this.takes;
    if (!ac || !this.ready || this.loops) return;
    const L = (name: string, n: number, tone?: number) => new Loops(ac, this.out, k[name], n, tone);
    this.loops = { roar: L('roar', 10), engine: L('engine', 6, 1400), skid: L('squeal', 4), scrape: L('scrape', 3), hiss: L('hiss', 2), jet: L('hiss', 2), bees: L('buzz', 2), swish: L('swish', 7), flames: L('flames', 4), horn: ['hornA', 'hornB', 'hornC'].map((h) => L(h, 2)), siren: ['wail', 'yelp'].map((h) => L(h, 3, 7000)) };
    this.weather = new WeatherSound(ac, this.out);
    const s = ac.createBufferSource(); this.bed = ac.createGain();
    s.buffer = k.distance[0]; s.loop = true; this.bed.gain.value = 0; s.connect(this.bed).connect(this.out); s.start();
  }

  /** Decodes the recordings, then makes one take at a time so the page never freezes. */
  private async prepare(): Promise<void> {
    if (typeof OfflineAudioContext === 'undefined') return;
    const bank: S.Bank = {}, dec = new OfflineAudioContext(1, 1, S.RATE);
    const load = async (url: string) => {
      const raw = Uint8Array.from(atob(url.slice(url.indexOf(',') + 1)), (c) => c.charCodeAt(0));
      const x = (await dec.decodeAudioData(raw.buffer)).getChannelData(0);
      // The encoder pads the start with silence, and trims can end mid-ring.
      let a = 0; while (a < x.length && Math.abs(x[a]) < 0.004) a++;
      const y = x.slice(Math.max(0, a - 20)), n = Math.min(500, y.length);
      for (let i = 0; i < n; i++) y[y.length - 1 - i] *= i / n;
      return y;
    };
    const named = (path: string) => path.replace(/^.*\/|\.mp3$/g, '');
    await Promise.all([
      ...Object.entries(FILES).map(async ([path, url]) => { bank[named(path)] = await load(url); }),
      ...Object.entries(CRIES).map(async ([path, url]) => { this.voices.add(named(path), await load(url)); }),
    ]);
    for (const [name, [n, make]] of Object.entries(RECIPES)) {
      this.takes[name] = [];
      for (let i = 0; i < n; i++) {
        this.takes[name].push(keep(make(bank, this.rnd)));
        await new Promise((d) => setTimeout(d, 0));
      }
    }
    this.takes.squeal = [keep(S.finish(S.seamless(bank.squeal, 0.3), 1, true))];
    this.ready = true;
    this.wire();
  }

  init(ctx: GameContext): void {
    addEventListener('pointerdown', () => this.start()); addEventListener('keydown', () => this.start());
    this.prepare().catch((e) => console.warn('sound is off:', e));
    const e = ctx.events, say = (n: string, p: Vector3, g: number, rate = 1) => this.play(ctx, n, p, g, rate);
    e.on('vehicleHit', ({ vehicle, impulse, speed, slide, point, surface }) => {
      if (slide > 3 && surface !== 'grass') {
        const g = this.grind.get(vehicle);
        if (!g) this.grind.set(vehicle, { at: point.clone(), force: impulse }); else { g.force = Math.max(g.force, impulse); g.at.copy(point); }
      }
      if (speed < 1.5 || impulse < 500 || !this.fresh(ctx, vehicle, impulse)) return;
      const k = Math.min(1, impulse / 15000);
      say(k > 0.55 ? 'crash2' : k > 0.16 ? 'crash1' : 'crash0', point, 0.35 + 1.5 * Math.sqrt(k), 1.1 - 0.15 * k);
    });
    e.on('itemHitVehicle', ({ item, vehicle, impulse, speed, point }) => {
      if (speed < 1.5 || !this.fresh(ctx, item, impulse)) return;
      const k = Math.min(1, impulse / 320);
      say(k > 0.5 ? 'panelBig' : 'panel', point, 0.25 + 1.1 * k, Math.max(0.55, 1.15 - 0.2 * k - (vehicle.spec.mass - 1500) / 9000));
      this.knock(ctx, item.def, point, impulse, 0.8);
    });
    e.on('itemHitWorld', ({ item, impulse, speed, point }) => { if (speed > 0.8 && this.fresh(ctx, item, impulse)) this.knock(ctx, item.def, point, impulse, 1); });
    e.on('itemBroke', ({ item, point }) => {
      const n = item.def.sound ?? 'stone';
      say(item.def.bursts ? 'pop' : this.takes[n + 'Break'] ? n + 'Break' : n, point, 1.1, this.pitch(item.def));
    });
    e.on('pelletHit', ({ kind, vehicle, point, speed, burst }) => {
      const k = Math.min(1, speed / 18);
      if (kind === 'egg') { say('egg', point, 0.5, 1); return; }
      if (kind === 'golf') say('golf', point, 0.15 + 0.5 * k, vehicle ? 1 : 1.12); else say(burst ? 'fizz' : 'tin', point, 0.2 + 0.4 * k, burst ? 1 : 1.6);
      if (vehicle && k > 0.3) say('panel', point, 0.12 + 0.4 * k, kind === 'golf' ? 1.5 : 1.25);
    });
    e.on('itemBoarded', ({ item, how, point }) => { if (how === 'clings') say('flap', point, item.def.cloth ? 1 : 0.5, item.def.cloth ? 1 : 1.3); });
    e.on('cashGrabbed', ({ position }) => say('rustle', position, 0.5));
    e.on('carGlued', ({ point, vehicle }) => say('squelch', point, 1, vehicle.spec.mass > 5000 ? 0.7 : 1));
    e.on('itemDragged', ({ item, vehicle, point, speed, force, first }) => {
      const { sound = 'stone', mass } = item.def, hard = sound === 'steel' || sound === 'tin';
      if (first) say(hard ? 'tin' : 'panel', point, 0.7, 0.8);
      // Steel on asphalt screams, everything else only grumbles.
      const g = this.grind.get(vehicle), much = force * (hard ? 3800 : sound === 'soft' || sound === 'rubber' ? 260 : 1100) * Math.min(1.3, 0.6 + mass / 60) * Math.min(1, speed / 15);
      if (!g) this.grind.set(vehicle, { at: point.clone(), force: much }); else { g.force = Math.max(g.force, much); g.at.copy(point); }
    });
    e.on('itemHooked', ({ point }) => { say('steel', point, 0.8, 1.35); say('panel', point, 0.6, 1.2); });
    e.on('tetherPulled', ({ kind, point, force }) => say(kind === 'chain' ? 'chain' : 'stretch', point, kind === 'chain' ? Math.min(1, 0.25 + force / 60000) : 1));
    e.on('tetherSnapped', ({ point }) => say('twang', point, 1.1));
    e.on('itemThrown', ({ item }) => say('whoosh', item.position, Math.min(0.7, item.velocity.length() * 0.035 + item.def.size * 0.4), 1.25 - Math.min(0.6, item.def.size)));
    e.on('glassBroke', ({ point, pane }) => say('carGlass', point, pane === 'windshield' ? 0.9 : 1.1));
    e.on('glassCracked', ({ point }) => say('glass', point, 0.35, 0.8));
    e.on('wheelDetached', ({ wheel }) => say('tin', wheel.pos, 0.7, 0.7));
    e.on('partDetached', ({ point }) => { say('tin', point, 0.7, 0.65); say('crash0', point, 0.5, 1.2); });
    e.on('partLoosened', ({ point }) => say('tin', point, 0.5, 0.8));
    e.on('doorSlammed', ({ position }) => { say('panel', position, 0.4, 0.55); say('soft', position, 1, 0.8); say('steel', position, 0.12, 1.6); });
    e.on('lampBroke', ({ point }) => say('glassBreak', point, 0.5, 1.3));
    e.on('airbagFired', ({ position }) => say('pop', position, 0.9, 1.15));
    e.on('airbagHitFace', ({ position, glasses }) => { say('faceSlap', position, 1.2); if (glasses) say('glassesFall', position, 0.45); });
    e.on('fireStarted', ({ point }) => say('softBreak', point, 1.2, 0.5));
    e.on('blast', ({ point }) => say('explosion', point, 2.4));
    e.on('rocketFired', ({ point }) => say('rocket', point, 0.7));
    e.on('rocketBurst', ({ point }) => say('rocketBurst', point, 1.1));
    e.on('itemVents', ({ item, seconds, what }) => { this.vents.push({ item, left: seconds, what }); });
    e.on('tyreBurst', ({ point }) => say('blowout', point, 1.3));
    e.on('petrolLit', ({ point, radius }) => say('whoomp', point, 0.7 + 0.35 * radius, 1.15 - 0.12 * radius));
    e.on('personBurns', ({ position, stage }) => { if (stage === 'alight') say('whoomp', position, 0.55, 1.5); else if (stage === 'drop') say('bodyFall', position, 0.7); });
    e.on('bodyLanded', ({ position, speed }) => say('bodyFall', position, 0.45 + Math.min(1, speed / 12) * 0.9, 1.1 - Math.min(0.2, speed / 60)));
    e.on('tackle', ({ position }) => { if (this.ac && this.takes.tackle?.length) this.send(ctx, this.takes.tackle[Math.floor(Math.random() * this.takes.tackle.length)], position, 1.3, 1); });
    e.on('home', ({ place }) => { this.near = place === 'road' ? 1 : place === 'yard' ? 0.25 : 0; });
    e.on('roundPhase', ({ phase }) => { if (phase !== 'home') this.near = 1; });
    e.on('household', ({ sound, position }) => { const [n, g, rate] = HOUSEHOLD[sound]; say(n, position, g, rate); });
    e.on('policeReported', ({ position }) => say('chime', position, 0.5));
    e.on('donation', () => say('coins', ctx.camera.position, 0.35));
    // Made on the spot, so it is exactly as long as asked and never the same twice.
    e.on('fart', ({ position, seconds }) => { if (this.ac) this.send(ctx, keep(S.fart(Math.random, seconds)), position, 1.1, 1); });
    e.on('voice', (v) => { if (this.ac) this.voices.cry(ctx, this.ac, this.out, this.wet, v); });
  }

  /** What the thing itself is made of, on top of whatever it hit. */
  private knock(ctx: GameContext, d: ItemDef, p: Vector3, impulse: number, k: number): void {
    const hard = Math.min(1, impulse / d.mass / 7);
    if (hard > 0.03) this.play(ctx, d.sound ?? 'stone', p, k * (0.08 + 0.75 * hard) * Math.min(1.2, 0.45 + d.mass / 14), this.pitch(d));
  }
  private pitch(d: ItemDef): number { return Math.max(0.6, Math.min(1.6, Math.pow(7 / d.mass, 0.16))); }

  /** Contacts repeat every step while things touch. Only a new, harder blow gets a new sound. */
  private fresh(ctx: GameContext, key: object, force: number): boolean {
    const h = this.heat.get(key), level = h ? h.level * Math.exp((h.t - ctx.time) / 0.16) : 0;
    if (force < level * 1.5) return false;
    this.heat.set(key, { level: force, t: ctx.time });
    return !h || ctx.time - h.t > 0.05;
  }

  private play(ctx: GameContext, name: string, p: Vector3, gain: number, rate = 1): void {
    const t = this.takes[name];
    if (this.ac && t?.length) this.send(ctx, t[Math.floor(Math.random() * t.length)], p, gain, rate * (0.94 + Math.random() * 0.12));
  }

  private send(ctx: GameContext, buffer: AudioBuffer, p: Vector3, gain: number, rate: number): void {
    const ac = this.ac!, d = ctx.camera.position.distanceTo(p), loud = gain * (9 / Math.max(9, d));
    if (loud < 0.012) return;
    if (this.shots.size >= MAX_VOICES) {
      let q: Shot | null = null;
      for (const s of this.shots) if (!q || s.gain < q.gain) q = s;
      if (!q || q.gain > loud) return;
      q.src.stop(); this.shots.delete(q);
    }
    const src = ac.createBufferSource(), air = ac.createBiquadFilter(), g = ac.createGain(), pan = panner(ac, d < 45), far = ac.createGain(), t = ac.currentTime;
    src.buffer = buffer; src.playbackRate.value = rate * this.pace;
    air.type = 'lowpass'; air.frequency.value = Math.max(900, 17000 * Math.exp(-d / 85)); air.Q.value = 0.3;
    g.gain.value = gain; far.gain.value = Math.min(1, 0.25 + d / 90);
    pan.positionX.value = p.x; pan.positionY.value = p.y; pan.positionZ.value = p.z;
    src.connect(air).connect(g).connect(pan); pan.connect(this.out); pan.connect(far).connect(this.wet);
    // You see it before you hear it.
    src.start(t + Math.min(0.6, d / SOUND));
    const shot = { src, rate, gain: loud };
    this.shots.add(shot);
    src.onended = () => { this.shots.delete(shot); pan.disconnect(); far.disconnect(); };
  }

  /** Stops everything still ringing or shouting. For a jump in the picture, or a fresh round. */
  cut(): void {
    for (const s of this.shots) s.src.stop();
    this.shots.clear(); this.heat.clear(); this.grind.clear(); this.vents = [];
    if (this.ac) this.voices.cut(this.ac);
  }
  clear(): void { this.cut(); }

  render(ctx: GameContext, dt: number): void {
    const ac = this.ac, L = this.loops;
    if (!ac) return;
    const t = ac.currentTime, cam = ctx.camera, pos = cam.position, l = ac.listener;
    cam.getWorldDirection(F); U.set(0, 1, 0).applyQuaternion(cam.quaternion);
    if (l.positionX) {
      l.positionX.value = pos.x; l.positionY.value = pos.y; l.positionZ.value = pos.z;
      l.forwardX.value = F.x; l.forwardY.value = F.y; l.forwardZ.value = F.z; l.upX.value = U.x; l.upY.value = U.y; l.upZ.value = U.z;
    } else { l.setPosition(pos.x, pos.y, pos.z); l.setOrientation(F.x, F.y, F.z, U.x, U.y, U.z); }
    // Slow motion lowers and stretches everything, but not all the way or it would vanish.
    const pace = Math.max(0.3, Math.pow(Math.max(0.001, ctx.timeScale), 0.6));
    if (Math.abs(pace - this.pace) > 0.004) { this.pace = pace; for (const s of this.shots) s.src.playbackRate.setTargetAtTime(s.rate * pace, t, 0.03); }
    this.voices.render(ctx, ac, dt);
    if (!L) return;
    const roar: Want[] = [], engine: Want[] = [], skid: Want[] = [], hiss: Want[] = [], swishes: Want[] = [], horn: Want[][] = [[], [], []], siren: Want[][] = [[], []];
    // Snow swallows sound, and on a slippery road tyres do not squeal.
    const w = ctx.weather, soft = 1 - 0.55 * (w.snow ? w.cover : 0), dry = 1 - 0.85 * Math.max(w.wet, w.cover);
    for (const v of this.near < 1 ? [] : seen(ctx)) {
      R.copy(v.position).sub(pos);
      const d = Math.max(1, R.length());
      const wail = v.police?.siren ?? 0;
      if (d > (wail ? 400 : 170)) continue;
      const doppler = Math.max(0.7, Math.min(1.45, SOUND / (SOUND + R.dot(v.velocity) / d))) * pace, near = 1 / (1 + d / 60);
      const at = v.position;
      roar.push({ key: v, at, gain: Math.min(1, (v.speed / 30) ** 2) * 1.15 * near * 1.6 * soft, rate: doppler * (0.7 + v.speed / 100) });
      const heavy = !!v.spec.truck;
      if (v.spec.crewless) { /* no engine, only tyres */ } else if (v.engineAlive) engine.push({ key: v, at, gain: (heavy ? 0.24 + 0.4 * v.controls.throttle : 0.09 + 0.3 * v.controls.throttle) * near, rate: doppler * (heavy ? 0.42 + v.speed / 110 : 0.75 + v.speed / 34) });
      else if (v.speed < 15) hiss.push({ key: v, at, gain: 0.16 * near, rate: pace });
      let slip = 0;
      for (const w of v.wheels) if (w.attached && w.slip > 2.5) slip = Math.max(slip, w.slip);
      if (slip) skid.push({ key: v, at, gain: Math.min(0.7, slip / 16) * near * 1.5 * dry, rate: doppler * (0.82 + Math.min(0.3, slip / 70)) });
      const water = Math.max(w.wet, 0.4 * coverAt(w, at.x)) * (Math.abs(wrap(at.z)) < BRIDGE.halfWidth ? 0.4 : 1);
      if (water > 0.1) swishes.push({ key: v, at, gain: water * near * (Math.min(1, (v.speed / 28) ** 2) + Math.min(0.5, slip / 25)) * 1.1, rate: doppler * (0.75 + v.speed / 110) });
      if (wail) siren[wail - 1].push({ key: v, at, gain: 0.6 / (1 + d / 90) + 0.05, rate: doppler });
      if (v.controls.horn) horn[Math.floor(v.spec.mass + v.color.r * 97) % 3].push({ key: v, at, gain: (v.spec.truck ? 1.1 : 0.75) * near + 0.05, rate: doppler * (v.spec.truck ? 0.62 : 1) });
    }
    const scrape: Want[] = [];
    for (const [v, g] of this.grind) {
      scrape.push({ key: v, at: g.at, gain: Math.min(0.9, Math.sqrt(g.force / 5000)) * Math.min(1, v.speed / 12), rate: pace * (0.75 + v.speed / 60) });
      g.force *= 0.86;
      if (g.force < 40) this.grind.delete(v);
    }
    L.roar.update(roar); L.engine.update(engine); L.skid.update(skid); L.scrape.update(scrape); L.hiss.update(hiss); L.swish.update(swishes);
    for (const o of this.vents) o.left -= dt;
    this.vents = this.vents.filter((o) => o.left > 0);
    L.jet.update(this.vents.map((o) => ({ key: o.item, at: o.item.position, gain: ((o.what === 'gas' ? 1.5 : 0.35) * Math.min(1, o.left)) / (1 + o.item.position.distanceTo(pos) / 45), rate: pace * (o.what === 'gas' ? 1.5 : 1) })));
    L.bees.update((this.tricks?.swarms ?? []).slice(0, HUM.length).map((s, i) => ({ key: HUM[i], at: s.at, gain: (0.8 * s.amount) / (1 + s.at.distanceTo(pos) / 14), rate: pace })));
    L.flames.update((this.fires?.shown ?? []).map((f) => ({ key: f.key, at: f.at, gain: 1.7 * f.heat * Math.min(1.2, 0.45 + 0.4 * f.radius) / (1 + f.at.distanceTo(pos) / 50), rate: pace * (1.25 - 0.18 * Math.min(2, f.radius)) })));
    L.horn.forEach((h, i) => h.update(horn[i])); L.siren.forEach((h, i) => h.update(siren[i]));
    this.bed.gain.setTargetAtTime(0.09 * pace * this.near * soft, t, 0.4);
    this.weather.render(w, air[AIR.within] > 0, pos.y < BRIDGE.under && Math.abs(wrap(pos.z)) < BRIDGE.halfWidth, this.near === 0, pace);
  }
}
