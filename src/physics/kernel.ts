import { KERNEL } from './kernel.wasm';

/**
 * The inner loops of the solver in WebAssembly, which does the same maths nearly three times as fast as JavaScript.
 * The source is scripts/kernel/kernel.ts. Bodies keep their numbers in its memory, where JavaScript reads and writes
 * them as ordinary typed arrays. Where it is missing (no SIMD, memory used up) `SoftBody` does the work itself, with
 * the same results to the last bit.
 */
interface Loops {
  first(list: number, n: number, h: number, fall: number): void;
  last(list: number, n: number, h: number): void;
}

/** Bytes for all bodies, reserved once: growing would take the arrays away from everyone who holds them. Unused pages cost nothing. */
const ROOM = 64 << 20, PAGE = 65536;

function start(): { loops: Loops; memory: WebAssembly.Memory } | null {
  try {
    const code = Uint8Array.from(atob(KERNEL), (c) => c.charCodeAt(0)), memory = new WebAssembly.Memory({ initial: ROOM / PAGE, maximum: ROOM / PAGE });
    const { exports } = new WebAssembly.Instance(new WebAssembly.Module(code), { env: { memory, abort() {} } });
    return { loops: exports as unknown as Loops, memory };
  } catch { return null; }
}

const made = start();
export const loops: Loops | null = made?.loops ?? null;

/** Where the bodies of one step are listed for the kernel, and how many fit. */
export const QUEUE = 1024, MOST = 1024;
export const queue: Int32Array = made ? new Int32Array(made.memory.buffer, QUEUE, MOST) : new Int32Array(0);

/** Freed pieces by size. Cars of one model all need the same, so pieces are never split or joined. */
const free = new Map<number, number[]>();
let top = QUEUE + MOST * 4;
const gone = typeof FinalizationRegistry === 'undefined' ? null
  : new FinalizationRegistry<{ at: number; size: number }>(({ at, size }) => { const l = free.get(size); if (l) l.push(at); else free.set(size, [at]); });

type Numbers = Float64Array | Int32Array;

/** A piece of the kernel's memory for one body, handed out as arrays in order. Falls back to ordinary arrays. */
export class Arena {
  /** Where it starts, or 0 without a kernel. */
  readonly at: number = 0;
  private next = 0;

  /** The memory is taken back once `owner` is garbage. */
  constructor(owner: object, bytes: number) {
    if (!made || !gone) return;
    const size = (bytes + 15) & ~15, old = free.get(size)?.pop();
    if (old === undefined && top + size > ROOM) return;
    this.at = old ?? top;
    if (old === undefined) top += size;
    this.next = this.at;
    gone.register(owner, { at: this.at, size });
  }

  floats(n: number): Float64Array { return this.take(Float64Array, n, 8); }
  ints(n: number): Int32Array { return this.take(Int32Array, n, 4); }

  private take<T extends Numbers>(Kind: { new (n: number): T; new (b: ArrayBufferLike, at: number, n: number): T }, n: number, each: number): T {
    if (!this.at) return new Kind(n);
    const a = new Kind(made!.memory.buffer, this.next, n);
    this.next += (n * each + 15) & ~15;
    a.fill(0); // may be second-hand
    return a;
  }
}
/** Bytes that arrays of these many floats and ints take up in an `Arena`. */
export const roomFor = (floats: number[], ints: number[]): number =>
  floats.reduce((s, n) => s + ((n * 8 + 15) & ~15), 0) + ints.reduce((s, n) => s + ((n * 4 + 15) & ~15), 0);
