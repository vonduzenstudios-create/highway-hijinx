/** A bar with the same convex outline all along its length: a ramp, for one. */
export interface Prism {
  /** Half its width, along x. */
  half: number;
  /** Friction of its faces against cars. What it stands on the road with has its own. */
  grip: number;
  /** Corners of the outline as [z, y] pairs, going round so that the inside is on the left. */
  line: [number, number][];
}

/**
 * Nearest point on the surface to (x, y, z), in the prism's own frame. Returns the distance, below
 * zero inside, and writes that point and the way out of the prism there into `out`: [px, py, pz, nx, ny, nz].
 */
export function nearest({ half, line }: Prism, x: number, y: number, z: number, out: number[]): number {
  // The face that is least far below the point. If none is above it, the point is inside.
  let deep = Math.abs(x) - half, nx = Math.sign(x) || 1, ny = 0, nz = 0, near = Infinity, qz = 0, qy = 0, flat = -Infinity;
  for (let i = 0; i < line.length; i++) {
    const [az, ay] = line[i], [bz, by] = line[(i + 1) % line.length], ez = bz - az, ey = by - ay, l = Math.hypot(ez, ey);
    const oz = ey / l, oy = -ez / l, d = (z - az) * oz + (y - ay) * oy;
    if (d > flat) flat = d;
    if (d > deep) { deep = d; nx = 0; ny = oy; nz = oz; }
    const t = Math.max(0, Math.min(1, ((z - az) * ez + (y - ay) * ey) / (l * l))), cz = az + ez * t, cy = ay + ey * t, q = Math.hypot(z - cz, y - cy);
    if (q < near) { near = q; qz = cz; qy = cy; }
  }
  if (deep <= 0) { out[0] = x - nx * deep; out[1] = y - ny * deep; out[2] = z - nz * deep; out[3] = nx; out[4] = ny; out[5] = nz; return deep; }
  const px = Math.max(-half, Math.min(half, x)), py = flat <= 0 ? y : qy, pz = flat <= 0 ? z : qz, d = Math.hypot(x - px, y - py, z - pz) || 1e-9;
  out[0] = px; out[1] = py; out[2] = pz; out[3] = (x - px) / d; out[4] = (y - py) / d; out[5] = (z - pz) / d;
  return d;
}
