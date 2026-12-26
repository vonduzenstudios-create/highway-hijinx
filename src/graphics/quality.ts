export type Level = 'low' | 'medium' | 'high';

/** What each level starts from. On a card that is still too slow, `Graphics` goes below these by itself. */
export const LEVELS: Record<Level, {
  /** Most real pixels drawn per screen pixel, along one side. */
  ratio: number;
  /** Most pixels of the canvas, whatever the size of the window. */
  pixels: number;
  /** Most pixels the scene is drawn with. A smaller picture is enlarged to the canvas along its edges (`enlarge.ts`). */
  drawn: number;
  /** Pixels along one side of each shadow map. */
  shadows: number;
  /** Edge smoothing: samples per pixel. */
  samples: number;
  /** Corner shading. */
  corners: boolean;
  /** See `quality`. */
  trees: number; grass: number; shade: number; deep: number; cars: number;
  /** Plainer shaders (`simple.ts`) and lighter finishing effects. The first picture after this changes waits for new shaders. */
  simple: boolean;
  /** How carefully surfaces seen at a slant are sampled. */
  slant: number;
  /** Milliseconds the graphics card may work on a frame before it is spared further. Infinity: only what a smooth picture needs. */
  work: number;
}> = {
  low: { ratio: 1, pixels: 1440 * 900, drawn: 800 * 500, shadows: 1024, samples: 2, corners: false, trees: 20, grass: 0.3, shade: 110, deep: 200, cars: 1.5, simple: true, slant: 2, work: 18 },
  medium: { ratio: 1, pixels: 1920 * 1080, drawn: Infinity, shadows: 2048, samples: 2, corners: true, trees: 32, grass: 0.6, shade: 200, deep: Infinity, cars: 1, simple: false, slant: 4, work: Infinity },
  high: { ratio: 1.5, pixels: Infinity, drawn: Infinity, shadows: 4096, samples: 4, corners: true, trees: 48, grass: 1, shade: 200, deep: Infinity, cars: 1, simple: false, slant: 8, work: Infinity },
};

/** How much of the scenery to draw. `Graphics` sets these; the scenery reads them every frame. */
export const quality = {
  /** The level chosen. Set before anything loads. Change it through `Graphics.level`. */
  level: 'high' as Level,
  /** Metres from the camera within which trees are full models. */
  trees: 48,
  /** Share of the grass that grows. */
  grass: 1,
  /** Metres within which trees throw shadows. */
  shade: 200,
  /** Metres beyond which trees deep in the woods, hidden behind others, are left out. */
  deep: Infinity,
  /** How much sooner cars switch to their plainer shapes. 2 is at half the distance. Above 1, only one is drawn in full detail at once. */
  cars: 1,
  /** Every how many frames a mirror is drawn anew. */
  mirrors: 1,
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

/** The name of a graphics card without what the browser wraps around it. Empty when unknown. */
export function cardName(card: string): string {
  const inside = /^ANGLE \([^,]*, (.*)\)$/.exec(card)?.[1] ?? card;
  return inside.replace(/\s*(\(0x[\da-f]+\)|Direct3D|OpenGL|, D3D|, or similar).*$/i, '').replace(/\((TM|R)\)/gi, '').replace(/\s+/g, ' ').trim();
}

/** Is this a chip built into the processor? A computer that has one may have a real card as well, which the browser leaves idle. */
export const builtIn = (card: string): boolean => /\bIntel\b(?!.*\bArc(\(TM\))? [AB]\d{3})|Radeon(\(TM\))?( RX)?( Vega)?( \d+M?)? Graphics|Radeon(\(TM\))? \d{3}M\b/i.test(card);
