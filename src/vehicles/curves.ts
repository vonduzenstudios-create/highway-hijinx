/** Small maths shared by the car shapes. No dependencies, runs without a screen. */
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const sat = (t: number) => (t < 0 ? 0 : t > 1 ? 1 : t);
export const step01 = (a: number, b: number, v: number) => { const t = sat((v - a) / (b - a)); return t * t * (3 - 2 * t); };
export const bump = (v: number, width: number) => Math.exp(-(v * v) / (width * width));

/** Largest of two values with a rounded corner of size k. Curvature stays continuous, so reflections do not kink. */
export function smax(a: number, b: number, k: number): number {
  const h = k - Math.abs(a - b);
  return h <= 0 ? Math.max(a, b) : Math.max(a, b) + (h * h * h) / (6 * k * k);
}
export const smin = (a: number, b: number, k: number) => -smax(-a, -b, k);

/** Smooth curve through points [[x, y], ...] sorted by x. Straight beyond the ends. */
export function curve(p: readonly (readonly [number, number])[]): (x: number) => number {
  const n = p.length, m = new Float64Array(n), u = new Float64Array(n);
  for (let i = 1; i < n - 1; i++) {
    const s = (p[i][0] - p[i - 1][0]) / (p[i + 1][0] - p[i - 1][0]), q = s * m[i - 1] + 2;
    m[i] = (s - 1) / q;
    u[i] = (p[i + 1][1] - p[i][1]) / (p[i + 1][0] - p[i][0]) - (p[i][1] - p[i - 1][1]) / (p[i][0] - p[i - 1][0]);
    u[i] = ((6 * u[i]) / (p[i + 1][0] - p[i - 1][0]) - s * u[i - 1]) / q;
  }
  for (let i = n - 2; i >= 0; i--) m[i] = m[i] * m[i + 1] + u[i];
  const slope = (i: number, end: boolean) => {
    const h = p[i + 1][0] - p[i][0], d = (p[i + 1][1] - p[i][1]) / h;
    return end ? d + (h * (m[i] + 2 * m[i + 1])) / 6 : d - (h * (2 * m[i] + m[i + 1])) / 6;
  };
  const s0 = slope(0, false), s1 = slope(n - 2, true);
  const exact = (x: number) => {
    if (x <= p[0][0]) return p[0][1] + s0 * (x - p[0][0]);
    if (x >= p[n - 1][0]) return p[n - 1][1] + s1 * (x - p[n - 1][0]);
    let i = 0;
    while (x > p[i + 1][0]) i++;
    const h = p[i + 1][0] - p[i][0], a = (p[i + 1][0] - x) / h, b = 1 - a;
    return a * p[i][1] + b * p[i + 1][1] + (((a * a * a - a) * m[i] + (b * b * b - b) * m[i + 1]) * h * h) / 6;
  };
  // Shapes ask for these millions of times, so look the answer up.
  const lo = p[0][0] - 0.5, span = p[n - 1][0] + 0.5 - lo, N = 8192, T = Float64Array.from({ length: N + 2 }, (_, i) => exact(lo + (span * i) / N));
  return (x) => {
    const u = ((x - lo) / span) * N;
    if (!(u >= 0 && u <= N)) return exact(x);
    const i = u | 0;
    return T[i] + (T[i + 1] - T[i]) * (u - i);
  };
}
