import { cardName } from '../graphics/quality';

export interface Reading {
  fps: number; size: { w: number; h: number }; level: string;
  /** What the graphics card calls itself. */
  card: string;
  /** Milliseconds of the processor per frame, and how many of them went into handing the picture to the graphics card. */
  game: number; sending: number;
  /** Milliseconds the graphics card worked on a frame, null while unknown. */
  work: number | null;
}

/** The same small sum every time. How long it takes tells how fast the processor runs at the moment. */
function sum(): number {
  let x = 1;
  for (let i = 0; i < 60000; i++) x = (Math.imul(x, 1103515245) + i) | 0;
  return x;
}

/**
 * The words of the frame rate display. A laptop that is too hot slows both of its chips down, often to a fraction, and
 * then everything takes longer though nothing more is done. So it also shows how each compares with its best.
 */
export class Gauge {
  private least = Infinity;
  private quick = Infinity;
  private times: number[] = [];
  /** Kept, so that no compiler finds the sum useless and leaves it out. */
  private total = 0;

  /** `clock` is for tests. */
  constructor(private readonly clock: () => number = () => performance.now()) {}

  /** Share of its best speed the processor runs at, 0 to 1. The middle of the last few tries, as anything can get in the way of one. */
  private pace(): number {
    const t = this.clock(); this.total = (this.total + sum()) | 0;
    const took = Math.max(1e-3, this.clock() - t);
    this.times.push(took);
    if (this.times.length > 7) this.times.shift();
    const middle = [...this.times].sort((a, b) => a - b)[this.times.length >> 1];
    if (this.times.length > 3) this.quick = Math.min(this.quick, middle);
    return Math.min(1, this.quick / middle);
  }

  read(r: Reading): string {
    const speed = Math.round(this.pace() * 100), ms = (n: number) => (n < 10 ? n.toFixed(1) : n.toFixed(0)), { work } = r;
    if (work !== null) this.least = Math.min(this.least, work);
    return [
      `${Math.round(r.fps)} fps, ${r.level}, ${r.size.w} x ${r.size.h}`,
      `game ${ms(r.game - r.sending)} ms, drawing ${ms(r.sending)} ms`,
      ...(work === null ? [] : [`graphics chip ${ms(work)} ms (${Math.min(100, Math.round((work * r.fps) / 10))}% busy), at best ${ms(this.least)} ms`]),
      `processor at ${speed}% of its best speed`,
      ...(cardName(r.card) ? [cardName(r.card)] : []),
    ].join('\n');
  }
}
