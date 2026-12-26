import type { GameEvents } from '../core/events';
import type { Topic } from './lines';

/** One thing that he does in front of his cameras. By now that is everything. */
export interface Scene {
  /** What his stream is called meanwhile. */
  title: string;
  /** How many watch it, against a quiet minute on the bridge. */
  pull: number;
  /** Seconds in which people drift off once it gets dull. In what the player can only watch nobody leaves (`HELD`): it must never pay to skip it. */
  stays: number;
  /** What people talk about when nothing happens. */
  talk: Topic;
}

const HELD = Infinity;
export const SCENES = {
  desk: { title: 'Shopping with chat', pull: 0.8, stays: 40, talk: 'desk' },
  bed: { title: 'Going to bed', pull: 0.7, stays: 40, talk: 'bed' },
  asleep: { title: 'Sleeping, live', pull: 0.7, stays: 40, talk: 'asleep' },
  door: { title: 'Opening the mail', pull: 0.9, stays: 40, talk: 'door' },
  way: { title: 'Riding to the bridge', pull: 0.9, stays: 40, talk: 'way' },
  bridge: { title: 'On the bridge', pull: 1, stays: 14, talk: 'idle' },
  replay: { title: 'Showing his footage', pull: 1.1, stays: HELD, talk: 'replay' },
  back: { title: 'Riding home', pull: 1, stays: HELD, talk: 'leaves' },
  run: { title: 'On the run', pull: 1.4, stays: HELD, talk: 'getaway' },
  drive: { title: 'Driving a borrowed car', pull: 1.6, stays: 14, talk: 'drive' },
  busted: { title: 'Getting arrested', pull: 2, stays: HELD, talk: 'caught' },
  woods: { title: 'Hiding in the woods', pull: 1.2, stays: HELD, talk: 'escaped' },
} satisfies Record<string, Scene>;
export type SceneName = keyof typeof SCENES;

const AT_HOME: Record<string, SceneName> = { hello: 'desk', film: 'desk', sit: 'desk', shop: 'desk', back: 'desk', bed: 'bed', night: 'asleep', step: 'door', leave: 'way', bridge: 'way' };
const PHASES: Record<GameEvents['roundPhase']['phase'], SceneName> = { home: 'desk', play: 'bridge', aftermath: 'replay', ride: 'back', getaway: 'run', drive: 'drive', arrest: 'busted', vanish: 'woods' };

/** What he is doing, by the phase of the round and, at home, the part of the film. */
export const sceneOf = (phase: GameEvents['roundPhase']['phase'], part?: string): SceneName => (phase === 'home' ? AT_HOME[part ?? ''] ?? 'desk' : PHASES[phase]);
