import type { Vector3 } from 'three';
import type { Item } from '../throwing/item';
import type { PelletKind } from '../throwing/pellets';
import type { PartName } from '../vehicles/shape';
import type { GlassPane, Vehicle, Wheel } from '../vehicles/vehicle';

/** What can be heard at his place. */
export type Household = 'alarm' | 'click' | 'chair' | 'step' | 'bounce' | 'snore' | 'bell' | 'door' | 'box' | 'bicycle' | 'brake' | 'stand';

/** How hot it is for him: nobody has noticed, people are calling, the police are looking for him, they are close, on their way, and there. */
export type HeatStage = 'cold' | 'noticed' | 'wanted' | 'hot' | 'coming' | 'here';

/** Something a viewer sends him: an item by its id in the catalog, how many, who from, and what the card says. */
export interface Parcel { id: string; count: number; from: string; note: string }

/**
 * Everything one module may want to tell the others. Modules never call each other's insides;
 * they emit and listen here. Vectors are only valid during the call: clone to keep them.
 */
export interface GameEvents {
  /** The player let go of something. */
  itemThrown: { item: Item };
  /** An item touched a car. */
  itemHitVehicle: { item: Item; vehicle: Vehicle; point: Vector3; normal: Vector3; impulse: number; speed: number };
  /** An item touched the road or scenery. */
  itemHitWorld: { item: Item; surface: string; point: Vector3; normal: Vector3; impulse: number; speed: number };
  itemBroke: { item: Item; point: Vector3; velocity: Vector3 };
  /**
   * A thing went into a car through the glass (`pane`) and is now stuck in it, came to rest inside, or went out again on the
   * other side ('through'). On the way it may land in the lap of whoever sits in `seat`. Something flat 'clings' to the windscreen.
   */
  itemBoarded: { item: Item; vehicle: Vehicle; how: 'stuck' | 'inside' | 'lap' | 'clings' | 'through'; pane: GlassPane; point: Vector3; seat?: number };
  /** One of dozens of small things, a golf ball or an egg, hits a car or, without `vehicle`, the road. It `burst` if it broke or split. */
  pelletHit: { kind: PelletKind; vehicle: Vehicle | null; point: Vector3; speed: number; burst: boolean };
  /**
   * A car drags a thing along that has caught under its bumper. Told about 16 times a second, `first` the first time.
   * `point` is where the thing scrapes over the road, `force` (0 to 1) how hard it presses on it.
   */
  itemDragged: { item: Item; vehicle: Vehicle; point: Vector3; speed: number; force: number; first: boolean };
  /** The hook at the end of a cord from the bridge has caught this car. */
  itemHooked: { item: Item; vehicle: Vehicle; point: Vector3 };
  /** A chain or cord goes tight with a jerk, `force` in newtons. For a cord with a car on it only the first time. */
  tetherPulled: { item: Item; kind: 'chain' | 'bungee'; point: Vector3; force: number };
  /** It tears. */
  tetherSnapped: { item: Item; kind: 'chain' | 'bungee'; point: Vector3 };
  /** Somebody on foot picks up `count` banknotes. They belong to `vehicle`. */
  cashGrabbed: { vehicle: Vehicle; position: Vector3; count: number };
  /** A car rolls into the glue that `item` left on the road, and it holds. Once for each car. */
  carGlued: { vehicle: Vehicle; item: Item | null; point: Vector3 };
  /** Somebody on foot has both shoes stuck in it. */
  personGlued: { vehicle: Vehicle; position: Vector3 };
  /** What was in a thing that burst is now all over somebody. `seat` as in `driverEjected`. */
  personDaubed: { vehicle: Vehicle; seat: number; position: Vector3; color: number };
  /** Two cars, or a car and scenery (other = null). Fires every step while they grind together. */
  vehicleHit: {
    vehicle: Vehicle; other: Vehicle | null; surface: string; point: Vector3; normal: Vector3;
    impulse: number; speed: number; slide: number;
  };
  /** A car's first real impact. */
  vehicleCrashed: { vehicle: Vehicle; point: Vector3; speed: number };
  glassCracked: { vehicle: Vehicle; pane: GlassPane; point: Vector3 };
  glassBroke: { vehicle: Vehicle; pane: GlassPane; point: Vector3 };
  /** A headlamp or tail lamp was smashed. */
  lampBroke: { vehicle: Vehicle; front: boolean; point: Vector3 };
  wheelDetached: { vehicle: Vehicle; wheel: Wheel };
  /** A lock or mount failed: the bonnet flies up, a door swings, a bumper hangs from one side. */
  partLoosened: { vehicle: Vehicle; part: PartName; point: Vector3 };
  /** A panel came off and is now flying about on its own. */
  partDetached: { vehicle: Vehicle; part: PartName; point: Vector3; velocity: Vector3 };
  /** The engine bay has caught fire. vehicle.fire grows from here. */
  fireStarted: { vehicle: Vehicle; point: Vector3 };
  engineDied: { vehicle: Vehicle };
  /** Petrol goes up in flames, on the road or, with `vehicle`, on a car. */
  petrolLit: { point: Vector3; radius: number; vehicle: Vehicle | null };
  /** Oil spreads over the road here, as wide as it will get. */
  oilSpilt: { point: Vector3; radius: number; /** It is glue. */ glue?: boolean };
  /** Something streams out of this item for so many seconds: gas under pressure, or thick smoke. */
  itemVents: { item: Item; seconds: number; what: 'gas' | 'smoke' };
  /** A tank blows up. `power` is the speed it gives a car right beside it, m/s. */
  blast: { point: Vector3; power: number };
  /** A rocket leaves its crate, and a while later bursts. */
  rocketFired: { point: Vector3; velocity: Vector3; seconds: number };
  rocketBurst: { point: Vector3; color: number };
  /** A tyre bursts. */
  tyreBurst: { vehicle: Vehicle; point: Vector3 };
  /** Someone from this car catches fire, throws themselves down to roll, or has put the flames out. */
  personBurns: { vehicle: Vehicle; seat?: number; stage: 'alight' | 'drop' | 'out'; position: Vector3 };
  airbagFired: { vehicle: Vehicle; position: Vector3 };
  // Below, `seat` says who in the car it is: 0 or missing for the driver, 1 beside them, 2 and 3 behind.
  /** The bag meets the driver's face, a few hundredths of a second later. `glasses`: it knocked theirs off. */
  airbagHitFace: { vehicle: Vehicle; position: Vector3; glasses: boolean };
  /** Someone is thrown out of their car, at the moment they pass through the glass. `position` is their chest. */
  driverEjected: { vehicle: Vehicle; position: Vector3; velocity: Vector3; seat?: number };
  /** The driver's door is slammed shut from inside. */
  doorSlammed: { vehicle: Vehicle; position: Vector3 };
  /** A person thrown through the air first touches something. `speed` is how hard, m/s. */
  bodyLanded: { vehicle: Vehicle; position: Vector3; speed: number; seat?: number };
  /**
   * Someone cries out, in a language nobody speaks. `pitch` is their speaking voice, Hz: about 110 for a man, 210 for a woman.
   * For 'panic' (words that break into a scream) `seconds` is the time until impact, and the scream peaks then.
   * With `vehicle` the voice rides along, and a new cry from that car's `seat` cuts off the last. The same `seed` gives the same words.
   * A 'line' is the one thing said in plain English: the policeman's "Crime doesn't pay."
   * A 'laugh' lasts about `seconds`, five "ha"s a second from the start; count the seed up to vary it.
   */
  voice: { kind: 'gasp' | 'panic' | 'scream' | 'shout' | 'groan' | 'laugh' | 'line'; position: Vector3; pitch: number; seconds: number; vehicle?: Vehicle; seat?: number; seed?: number };
  /** The cop's body meets the player's. Both are on the ground 0.35 s later, and slide a little. */
  tackle: { position: Vector3 };
  /** A fart that starts now and lasts `seconds`, 0.5 to 3. */
  fart: { position: Vector3; seconds: number };
  /**
   * What a driver just did. 'notice' is the moment they see something coming, 'panic' the moment they
   * act on it, 'hit' the moment they are struck. `source` is what they are looking at or hit by.
   */
  driverReacted: { vehicle: Vehicle; kind: 'startle' | 'brake' | 'swerve' | 'brace' | 'horn' | 'notice' | 'panic' | 'hit'; source?: Vector3 };
  /** The police chase began or ended. 'chase' again each time another car joins; `units` is how many are after the player. */
  pursuit: { state: 'chase' | 'escaped' | 'caught'; units: number };
  /** The GPS in the player's car warns of police ahead. `position` is the dashboard. */
  policeReported: { position: Vector3 };
  /** Somebody who watches his stream gives him money, with a word that is read aloud up there. It is already his. */
  donation: { from: string; amount: number; text: string };
  /** Chat wants to see something and offers money for it: a thing thrown (`item`, by id) or, without one, what `text` says. */
  chatRequest: { state: 'asked' | 'filled' | 'gone'; from: string; text: string; bonus: number; item?: string };
  /** `ctx.weather` is another one now: a new round, or the player picked one in the menu. */
  weatherChanged: Record<string, never>;
  /** A viewer has put something in the mail for him. It is on his doorstep the next morning. */
  shipped: Parcel;
  /** The film between rounds moved on: into his room, in front of the house, to the bridge. */
  home: { place: 'room' | 'yard' | 'road'; /** Which part of it, see `PARTS` in home.ts. */ part?: string; /** It is the opening of a new game. */ first?: boolean };
  /** A small noise in that film: the mouse, a chair, the bed, the doorbell, the bike. */
  household: { sound: Household; position: Vector3 };
  /**
   * The round moved on: throwing, the camera's look at the damage, the ride home on his bike, or the character's escape, the
   * player at the wheel, the police getting him, his nights at home. `round` counts streams. Each has one or more waves of
   * throwing, counted by `wave` from 1, and 'play' comes once for each of them.
   */
  roundPhase: { phase: 'home' | 'play' | 'aftermath' | 'ride' | 'getaway' | 'drive' | 'arrest' | 'vanish'; round: number; wave?: number };
  /** How badly the police want him has changed by a percent or so. `level` runs from 0 to 1. See `HeatStage`. */
  heat: { level: number; stage: HeatStage };
  /** After the replay he can throw more or ride home. Sent when the choice comes up, and with `stay` once it is made. */
  streamChoice: { open: boolean; stay?: boolean };
  /** He makes for his bike. `seconds` is how long it would have taken the police to get there, or null when nobody has set off. */
  bolts: { seconds: number | null };
  /** On the way home he rides without hands: he may from now on, lets go, has them back on the bar, or nearly came off. */
  stunt: { state: 'may' | 'go' | 'safe' | 'fell' };
  /** The replay shows what another of his cameras has filmed: the thing `item` on its way to `vehicle`, or what became of that car. Null when the replay is over. */
  footage: { shows: Footage | null; vehicle?: Vehicle; item?: Item | null };
  /** He keeps a moment of the replay as a clip. `worth` runs from 0, nothing happens in it, to 1. */
  clipped: { worth: number; what: 'flight' | 'fire' | 'smash' | 'strike' | null; vehicle: Vehicle | null; item: Item | null };
  /** An evening on the bridge is over: he rode home on his bike, got away in somebody's car, or was caught. Before the damage is added up. */
  streamOver: { how: 'bike' | 'car' | 'busted' };
}

/** What one of his cameras has filmed, by where it was: on the thing he threw, in the car, beside the road, at a crash, at the barrier, next to an airbag, after somebody in the air or on fire. */
export type Footage = 'fall' | 'seat' | 'verge' | 'smash' | 'wall' | 'bag' | 'flight' | 'fire' | 'money' | 'shoes' | 'drag';

type Handler<T> = (e: T) => void;

export class EventBus {
  /** Buses that hear everything sent here too. */
  readonly heardBy: EventBus[] = [];
  private map = new Map<keyof GameEvents, Set<Handler<never>>>();
  /** Returns a function that stops listening. */
  on<K extends keyof GameEvents>(k: K, f: Handler<GameEvents[K]>): () => void {
    let s = this.map.get(k);
    if (!s) this.map.set(k, (s = new Set()));
    s.add(f as Handler<never>);
    return () => s.delete(f as Handler<never>);
  }
  emit<K extends keyof GameEvents>(k: K, e: GameEvents[K]): void {
    this.map.get(k)?.forEach((f) => (f as Handler<GameEvents[K]>)(e));
    for (const b of this.heardBy) b.emit(k, e);
  }
}
