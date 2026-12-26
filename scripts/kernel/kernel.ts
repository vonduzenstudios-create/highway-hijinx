// The inner loops of the crash solver, in AssemblyScript. `npm run kernel` turns this into src/physics/kernel.wasm.ts.
// Every line does the same maths in the same order as the plain version in src/physics/softbody.ts, to the last bit:
// tests/kernel.test.ts compares them. Change them together.
//
// A body is described by a list of numbers at `b`, written by `SoftBody.describe()` in src/physics/softbody.ts.

// @ts-nocheck
const HARDEN: f64 = 2;

// Where in that list everything is.
@inline function X(b: usize): usize { return load<u32>(b); }
@inline function XP(b: usize): usize { return load<u32>(b, 4); }
@inline function V(b: usize): usize { return load<u32>(b, 8); }
@inline function IM(b: usize): usize { return load<u32>(b, 12); }
@inline function A(b: usize): usize { return load<u32>(b, 16); }
@inline function B(b: usize): usize { return load<u32>(b, 20); }
@inline function LEN(b: usize): usize { return load<u32>(b, 24); }
@inline function LEN0(b: usize): usize { return load<u32>(b, 28); }
@inline function YIELD(b: usize): usize { return load<u32>(b, 32); }
@inline function BREAK(b: usize): usize { return load<u32>(b, 36); }
@inline function WORK(b: usize): usize { return load<u32>(b, 40); }
/** What each beam holds by now: `yield` hardened by `work`. */
@inline function HOLD(b: usize): usize { return load<u32>(b, 44); }
/** Numbers in x: three times the nodes. */
@inline function COUNT(b: usize): usize { return load<u32>(b, 48); }
/** Beams that can be solved two at a time, then all beams. */
@inline function PAIRED(b: usize): i32 { return load<i32>(b, 52); }
@inline function BEAMS(b: usize): i32 { return load<i32>(b, 56); }
/** Written here: substeps in which something gave way, and the joules that took. */
const GAVE: usize = 60, CRUSH: usize = 64;

/** The first half of a substep for all bodies: they move on, then their beams pull them back into shape. */
export function first(list: usize, n: i32, h: f64, fall: f64): void {
  for (let i = 0; i < n; i++) {
    const b = <usize>load<u32>(list + (<usize>i << 2));
    advance(b, h, fall);
    if (solveBeams(b, h * h)) store<i32>(b, load<i32>(b, GAVE) + 1, GAVE);
  }
}
/** The second half, after contacts. */
export function last(list: usize, n: i32, h: f64): void { for (let i = 0; i < n; i++) settle(load<u32>(list + (<usize>i << 2)), h); }

/** Moves every node on by one substep. `fall` is what gravity adds to the speed. */
function advance(b: usize, h: f64, fall: f64): void {
  const x = X(b), xp = XP(b), v = V(b), end = COUNT(b) << 3;
  for (let k: usize = 0; k < end; k += 24) {
    const vy = load<f64>(v + k, 8) + fall;
    store<f64>(v + k, vy, 8);
    const x0 = load<f64>(x + k), x1 = load<f64>(x + k, 8), x2 = load<f64>(x + k, 16);
    store<f64>(xp + k, x0); store<f64>(xp + k, x1, 8); store<f64>(xp + k, x2, 16);
    store<f64>(x + k, x0 + load<f64>(v + k) * h); store<f64>(x + k, x1 + vy * h, 8); store<f64>(x + k, x2 + load<f64>(v + k, 16) * h, 16);
  }
}

/** Speeds are how far the nodes came in this substep. */
function settle(b: usize, h: f64): void {
  const x = X(b), xp = XP(b), v = V(b), end = COUNT(b) << 3, H = f64x2.splat(h);
  let k: usize = 0;
  for (; k + 16 <= end; k += 16) v128.store(v + k, f64x2.div(f64x2.sub(v128.load(x + k), v128.load(xp + k)), H));
  if (k < end) store<f64>(v + k, (load<f64>(x + k) - load<f64>(xp + k)) / h);
}

/** Returns whether any beam gave way. Adds the joules that took to the last number of the list. */
function solveBeams(b: usize, h2: f64): i32 {
  const x = X(b), im = IM(b), a = A(b), bb = B(b), len = LEN(b), hold = HOLD(b), pairs = PAIRED(b), n = BEAMS(b), H2 = f64x2.splat(h2), three = f64x2.splat(3), one2 = f64x2.splat(1);
  let gave = 0, i = 0;
  for (; i < pairs; i += 2) {
    const o = <usize>i << 3, q = <usize>i << 2, L = v128.load(len + o);
    const na0 = <usize>load<i32>(a + q), na1 = <usize>load<i32>(a + q, 4), nb0 = <usize>load<i32>(bb + q), nb1 = <usize>load<i32>(bb + q, 4);
    const a0 = x + na0 * 24, a1 = x + na1 * 24, b0 = x + nb0 * 24, b1 = x + nb1 * 24;
    const wa = v128.load64_lane(im + (na1 << 3), v128.load64_zero(im + (na0 << 3)), 1), wb = v128.load64_lane(im + (nb1 << 3), v128.load64_zero(im + (nb0 << 3)), 1);
    const pa0 = v128.load(a0), pa1 = v128.load(a1), pb0 = v128.load(b0), pb1 = v128.load(b1);
    const za = v128.load64_lane(a1 + 16, v128.load64_zero(a0 + 16), 1), zb = v128.load64_lane(b1 + 16, v128.load64_zero(b0 + 16), 1);
    const d0 = f64x2.sub(pb0, pa0), d1 = f64x2.sub(pb1, pa1);
    const dx = v128.shuffle<f64>(d0, d1, 0, 2), dy = v128.shuffle<f64>(d0, d1, 1, 3), dz = f64x2.sub(zb, za);
    const d = f64x2.sqrt(f64x2.add(f64x2.add(f64x2.mul(dx, dx), f64x2.mul(dy, dy)), f64x2.mul(dz, dz)));
    const lambda = f64x2.div(f64x2.sub(d, L), f64x2.add(wa, wb));
    // Stretched metal holds three times as much as squashed metal. Where both hold, nothing bends: that is most of the time.
    // Snapped beams have a length below zero and never pass.
    const most = f64x2.mul(f64x2.mul(v128.load(hold + o), v128.bitselect(one2, three, f64x2.lt(d, L))), H2);
    if (i64x2.all_true(v128.and(f64x2.le(f64x2.abs(lambda), most), f64x2.gt(L, f64x2.splat(1e-6))))) {
      const s = f64x2.div(lambda, d), sx = f64x2.mul(dx, s), sy = f64x2.mul(dy, s), sz = f64x2.mul(dz, s);
      const ax = f64x2.mul(sx, wa), ay = f64x2.mul(sy, wa), bx = f64x2.mul(sx, wb), by = f64x2.mul(sy, wb);
      const az = f64x2.add(za, f64x2.mul(sz, wa)), bz = f64x2.sub(zb, f64x2.mul(sz, wb));
      v128.store(a0, f64x2.add(pa0, v128.shuffle<f64>(ax, ay, 0, 2))); v128.store64_lane(a0 + 16, az, 0);
      v128.store(a1, f64x2.add(pa1, v128.shuffle<f64>(ax, ay, 1, 3))); v128.store64_lane(a1 + 16, az, 1);
      v128.store(b0, f64x2.sub(pb0, v128.shuffle<f64>(bx, by, 0, 2))); v128.store64_lane(b0 + 16, bz, 0);
      v128.store(b1, f64x2.sub(pb1, v128.shuffle<f64>(bx, by, 1, 3))); v128.store64_lane(b1 + 16, bz, 1);
      continue;
    }
    gave |= one(b, i, h2);
    gave |= one(b, i + 1, h2);
  }
  for (; i < n; i++) gave |= one(b, i, h2);
  return gave;
}

function one(b: usize, i: i32, h2: f64): i32 {
  const o = <usize>i << 3, q = <usize>i << 2, len = LEN(b) + o, L = load<f64>(len);
  if (L < 0) return 0;
  const na = <usize>load<i32>(A(b) + q), nb = <usize>load<i32>(B(b) + q), pa = X(b) + na * 24, pb = X(b) + nb * 24;
  const dx = load<f64>(pb) - load<f64>(pa), dy = load<f64>(pb, 8) - load<f64>(pa, 8), dz = load<f64>(pb, 16) - load<f64>(pa, 16);
  const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
  if (d < 1e-9) return 0;
  const wa = load<f64>(IM(b) + (na << 3)), wb = load<f64>(IM(b) + (nb << 3)), hold = load<f64>(HOLD(b) + o);
  let lambda = (d - L) / (wa + wb), gave = 0;
  if (Math.abs(lambda) > hold * h2) {
    const L0 = load<f64>(LEN0(b) + o), ratio = d / L0, work = WORK(b) + o;
    let fy = hold;
    if (d < L) { if (ratio < 0.55) { const s = (0.55 - ratio) * 6; fy *= 1 + s * s * 6; } }
    else fy *= 3 + (ratio > 1.15 ? (ratio - 1.15) * 60 : 0);
    const cap = fy * h2;
    if (lambda > cap || lambda < -cap) {
      const full = lambda;
      lambda = lambda > 0 ? cap : -cap;
      const slip = (full - lambda) * (wa + wb), size = Math.abs(slip);
      store<f64>(len, Math.max(L + slip, L0 * 0.12));
      store<f64>(b, load<f64>(b, CRUSH) + size * fy, CRUSH);
      const worked = load<f64>(work) + size;
      store<f64>(work, worked);
      store<f64>(HOLD(b) + o, load<f64>(YIELD(b) + o) * (1 + (HARDEN * worked) / L0));
      gave = 1;
      if (ratio - 1 > load<f64>(BREAK(b) + o)) { store<f64>(len, -1); return 1; }
    }
  }
  const s = lambda / d;
  store<f64>(pa, load<f64>(pa) + dx * s * wa); store<f64>(pa, load<f64>(pa, 8) + dy * s * wa, 8); store<f64>(pa, load<f64>(pa, 16) + dz * s * wa, 16);
  store<f64>(pb, load<f64>(pb) - dx * s * wb); store<f64>(pb, load<f64>(pb, 8) - dy * s * wb, 8); store<f64>(pb, load<f64>(pb, 16) - dz * s * wb, 16);
  return gave;
}
