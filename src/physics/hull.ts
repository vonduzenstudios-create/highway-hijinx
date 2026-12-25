type P3 = [number, number, number];

/** A solid with flat faces and no hollows, such as a ramp. In the frame of the body that has it. */
export interface Hull {
  /** Friction of its faces against cars. What it stands on the road with has its own. */
  grip: number;
  /** Corners of each face, anticlockwise when seen from outside. */
  faces: P3[][];
  /** Way out of each face, and how far the face is from the origin along it. */
  planes: number[][];
}

export function hull(grip: number, faces: P3[][]): Hull {
  return {
    grip, faces,
    planes: faces.map(([a, b, c]) => {
      const u = b.map((v, i) => v - a[i]), w = c.map((v, i) => v - a[i]);
      const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(...n);
      const [x, y, z] = n.map((v) => v / l);
      return [x, y, z, x * a[0] + y * a[1] + z * a[2]];
    }),
  };
}

/** A box whose top is smaller than its floor: half sizes of the floor, half sizes of the top, and their heights. */
export function frustum(grip: number, [x, z]: [number, number], [u, w]: [number, number], low: number, top: number): Hull {
  const f: P3[] = [[-x, low, -z], [x, low, -z], [x, low, z], [-x, low, z]], t: P3[] = [[-u, top, -w], [u, top, -w], [u, top, w], [-u, top, w]];
  return hull(grip, [f, [...t].reverse(), ...[0, 1, 2, 3].map((i) => [f[(i + 1) % 4], f[i], t[i], t[(i + 1) % 4]])]);
}

/**
 * Nearest point on the surface to (x, y, z). Returns the distance, below zero inside, and writes that
 * point and the way out there into `out`: [px, py, pz, nx, ny, nz].
 */
export function nearest({ faces, planes }: Hull, x: number, y: number, z: number, out: number[]): number {
  let deep = -Infinity, face = 0;
  for (let i = 0; i < planes.length; i++) {
    const p = planes[i], d = p[0] * x + p[1] * y + p[2] * z - p[3];
    if (d > deep) { deep = d; face = i; }
  }
  const n = planes[face];
  if (deep <= 0) {
    for (let c = 0; c < 3; c++) out[c + 3] = n[c];
    out[0] = x - n[0] * deep; out[1] = y - n[1] * deep; out[2] = z - n[2] * deep;
    return deep;
  }
  // Outside: on one of the faces it is in front of, or on an edge of them.
  let near = Infinity;
  for (let i = 0; i < planes.length; i++) {
    const p = planes[i], d = p[0] * x + p[1] * y + p[2] * z - p[3];
    if (d <= 0) continue;
    const f = faces[i], qx = x - p[0] * d, qy = y - p[1] * d, qz = z - p[2] * d;
    let over = true;
    for (let k = 0; k < f.length; k++) {
      const a = f[k], b = f[(k + 1) % f.length], ex = b[0] - a[0], ey = b[1] - a[1], ez = b[2] - a[2], rx = qx - a[0], ry = qy - a[1], rz = qz - a[2];
      // Left of every edge, seen from outside, is over the face.
      if ((ey * rz - ez * ry) * p[0] + (ez * rx - ex * rz) * p[1] + (ex * ry - ey * rx) * p[2] >= 0) continue;
      over = false;
      const t = Math.max(0, Math.min(1, (ex * rx + ey * ry + ez * rz) / (ex * ex + ey * ey + ez * ez)));
      const cx = a[0] + ex * t, cy = a[1] + ey * t, cz = a[2] + ez * t, l = Math.hypot(x - cx, y - cy, z - cz);
      if (l < near) { near = l; out[0] = cx; out[1] = cy; out[2] = cz; }
    }
    if (over) { out[0] = qx; out[1] = qy; out[2] = qz; near = d; break; }
  }
  const l = near || 1e-9;
  out[3] = (x - out[0]) / l; out[4] = (y - out[1]) / l; out[5] = (z - out[2]) / l;
  return near;
}
