import { bridgeCamera, neonSign, poleCamera, ringLight } from '../home/gear';
import { trailerModel } from '../home/trailer';
import { CATALOG, type ItemDef, type ItemKind } from '../throwing/catalog';

export type Shelf = ItemKind | 'gear';
/** Anything the store sells: things to throw, and gear that he keeps. */
export interface Goods extends Pick<ItemDef, 'id' | 'name' | 'price' | 'pitch' | 'starter' | 'mass' | 'bulky' | 'build' | 'sheds'> {
  kind?: Shelf;
  /** Bought once, never used up and never thrown. */
  keeps?: boolean;
  /** Where gear is once he has it, for the store. */
  where?: string;
  /** What it does for his stream: how many more watch, and how much more they give. */
  draws?: Partial<Boost>;
}
/** Factors on viewers and donations, 1 for nothing. */
export interface Boost { viewers: number; donations: number }

/** Without it he can bring nothing `bulky` to the bridge. */
export const TRAILER: Goods = {
  id: 'trailer', name: 'Bike trailer', price: 240, kind: 'gear', keeps: true, mass: 14, where: 'On your bike', build: trailerModel,
  pitch: 'Carries a sofa, a safe or an upright piano behind any bicycle. Rated for 40 kilos, but who is counting. Flag included, brakes not.',
};
/** Better cameras and light. Each shows up where he lives and films, and brings more viewers or more donations. */
export const STUDIO: readonly Goods[] = [
  { id: 'ring-light', name: 'Ring light', price: 75, kind: 'gear', keeps: true, mass: 1.8, where: 'In your room', draws: { donations: 1.1 }, build: ringLight, pitch: 'Makes anyone look trustworthy. Viewers give 10% more to a face they can see, even one behind a mask.' },
  { id: 'bike-camera', name: '360 camera on a pole', price: 130, kind: 'gear', keeps: true, mass: 0.6, where: 'On your bike', draws: { viewers: 1.1 }, build: () => poleCamera(), pitch: 'Films in every direction, so nobody can say you did not see them. 10% more viewers.' },
  { id: 'neon-sign', name: 'Neon sign', price: 220, kind: 'gear', keeps: true, mass: 2.5, where: 'In your room', draws: { donations: 1.15 }, build: () => neonSign(), pitch: 'Says SEND IT, in pink, all night long. People do: 15% more in donations.' },
  { id: 'bridge-camera', name: 'Pro camera on a tripod', price: 320, kind: 'gear', keeps: true, mass: 4.2, where: 'On the bridge', draws: { viewers: 1.2 }, build: () => bridgeCamera(), pitch: 'Sharp enough to read a license plate on its way through the air. 20% more viewers than your phone on a clamp.' },
];
export const GOODS: readonly Goods[] = [TRAILER, ...STUDIO, ...CATALOG];

/** What all his gear together does for the stream. */
export function boost(owns: (id: string) => boolean): Boost {
  const out = { viewers: 1, donations: 1 };
  for (const { id, draws } of STUDIO) if (owns(id)) { out.viewers *= draws!.viewers ?? 1; out.donations *= draws!.donations ?? 1; }
  return out;
}

/** Everything for sale by price. The trailer comes first until he has it, and gear he has comes last. */
export const shelved = (defs: readonly Goods[], owns: (id: string) => boolean): Goods[] => {
  const rank = (d: Goods) => (d.keeps && owns(d.id) ? (d === TRAILER ? 2e6 : 1e6) : d === TRAILER ? -1e6 : 0) + d.price!;
  return defs.filter((d) => d.price).sort((a, b) => rank(a) - rank(b));
};
