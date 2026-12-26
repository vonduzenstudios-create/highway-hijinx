import { isForecast, type Forecast } from '../core/weather';
import type { Level } from '../graphics/quality';

export interface Settings {
  level: Level;
  /** Frames a second at most, 0 for no limit. */
  fps: number;
  /** Show the frame rate in a corner. */
  meter: boolean;
  /** Everything to throw, without end, and no shopping. */
  free: boolean;
  /** Show the chat of his livestream, and read donations aloud. */
  chat: boolean;
  aloud: boolean;
  /** The weather to play in, or a new one each round. */
  weather: Forecast | 'any';
}

export const RATES = [30, 60, 0];
const KEY = 'highway-hijinx', LEVEL_NAMES = ['low', 'medium', 'high'];

/** The pace that suits a level: what makes a weak laptop hot is mostly how often it draws. */
export const rateFor = (l: Level): number => (l === 'high' ? 60 : 30);

/** What the player chose last time, with anything missing or odd left out. */
export function parse(text: string | null): Partial<Settings> {
  let raw: unknown;
  try { raw = JSON.parse(text ?? ''); } catch { return {}; }
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>, out: Partial<Settings> = {};
  if (LEVEL_NAMES.includes(o.level as string)) out.level = o.level as Level;
  if (RATES.includes(o.fps as number)) out.fps = o.fps as number;
  if (typeof o.meter === 'boolean') out.meter = o.meter;
  if (typeof o.free === 'boolean') out.free = o.free;
  if (typeof o.chat === 'boolean') out.chat = o.chat;
  if (typeof o.aloud === 'boolean') out.aloud = o.aloud;
  if (o.weather === 'any' || isForecast(o.weather)) out.weather = o.weather;
  return out;
}

// Browsers can forbid storage; the game then simply forgets.
export function load(): Partial<Settings> { try { return parse(localStorage.getItem(KEY)); } catch { return {}; } }
export function save(s: Settings): void { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* see load */ } }
