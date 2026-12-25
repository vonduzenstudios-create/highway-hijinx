import { trailerModel } from '../home/trailer';
import { CATALOG, type ItemDef, type ItemKind } from '../throwing/catalog';

export type Shelf = ItemKind | 'gear';
/** Anything the store sells: things to throw, and gear that he keeps. */
export interface Goods extends Pick<ItemDef, 'id' | 'name' | 'price' | 'pitch' | 'starter' | 'mass' | 'bulky' | 'build' | 'sheds'> {
  kind?: Shelf;
  /** Bought once, never used up and never thrown. */
  keeps?: boolean;
}

/** Without it he can bring nothing `bulky` to the bridge. */
export const TRAILER: Goods = {
  id: 'trailer', name: 'Bike trailer', price: 240, kind: 'gear', keeps: true, mass: 14, build: trailerModel,
  pitch: 'Carries a sofa, a safe or an upright piano behind any bicycle. Rated for 40 kilos, but who is counting. Flag included, brakes not.',
};
export const GOODS: readonly Goods[] = [TRAILER, ...CATALOG];

/** Everything for sale by price. Gear comes first until he has it, then last. */
export const shelved = (defs: readonly Goods[], owns: (id: string) => boolean): Goods[] => {
  const rank = (d: Goods) => (d.keeps ? (owns(d.id) ? 1e6 : -1e6) : 0) + d.price!;
  return defs.filter((d) => d.price).sort((a, b) => rank(a) - rank(b));
};
