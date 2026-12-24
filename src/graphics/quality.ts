export type Level = 'low' | 'medium' | 'high';

/** What each level starts from. On a card that is still too slow, `Graphics` goes below these by itself. */
export const LEVELS: Record<Level, {
  /** Most real pixels drawn per screen pixel, along one side. */
  ratio: number;
  /** Most pixels drawn in all, whatever the size of the window. */
  pixels: number;
  /** Pixels along one side of each shadow map. */
  shadows: number;
  /** Edge smoothing: samples per pixel. */
  samples: number;
  /** Corner shading. */
  corners: boolean;
  /** See `quality`. */
  trees: number; grass: number;
  /** Milliseconds the graphics card may work on a frame before it is spared further. Infinity: only what a smooth picture needs. */
  work: number;
}> = {
  low: { ratio: 1, pixels: 1280 * 720, shadows: 1024, samples: 2, corners: false, trees: 20, grass: 0.3, work: 18 },
  medium: { ratio: 1, pixels: 1920 * 1080, shadows: 2048, samples: 2, corners: true, trees: 32, grass: 0.6, work: Infinity },
  high: { ratio: 1.5, pixels: Infinity, shadows: 4096, samples: 4, corners: true, trees: 48, grass: 1, work: Infinity },
};

/** How much of the scenery to draw. `Graphics` sets these; the scenery reads them every frame. */
export const quality = {
  /** The level chosen. Set before anything loads. Change it through `Graphics.level`. */
  level: 'high' as Level,
  /** Metres from the camera within which trees are full models. */
  trees: 48,
  /** Share of the grass that grows. */
  grass: 1,
};

/**
 * The level to start with on a graphics card, from the name the browser gives it. Chips built into the processor
 * share its heat and memory, so they start low, and so does anything unknown.
 */
export function levelFor(card: string): Level {
  if (/\bRTX\b|Radeon (RX|Pro W) ?[5-9]\d{3}/i.test(card)) return /laptop|mobile|max-q|\d{4}[MS]\b/i.test(card) ? 'medium' : 'high';
  if (/GTX 1[06]\d\d|Radeon RX [45][5-9]0\b|\bArc(\(TM\))? [AB]\d{3}|Apple M\d/i.test(card)) return 'medium';
  return 'low';
}
