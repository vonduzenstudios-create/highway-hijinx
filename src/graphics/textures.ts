import { CanvasTexture, RepeatWrapping, SRGBColorSpace, type Texture } from 'three';
import { mulberry } from '../core/context';

/** Tiling value noise, `cells` lattice cells across the tile, 0..1. */
function noise(seed: number, cells: number): (u: number, v: number) => number {
  const r = mulberry(seed), g = Float32Array.from({ length: cells * cells }, r);
  return (u, v) => {
    const x = u * cells, y = v * cells, i = Math.floor(x), j = Math.floor(y);
    let fx = x - i, fy = y - j; fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
    const at = (a: number, b: number) => g[(((b % cells) + cells) % cells) * cells + (((a % cells) + cells) % cells)];
    const p = at(i, j) + (at(i + 1, j) - at(i, j)) * fx, q = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * fx;
    return p + (q - p) * fy;
  };
}

export interface SurfaceMaps { map: Texture; normalMap: Texture; roughnessMap: Texture }

/** Builds matching colour, normal and roughness maps from one height function. */
function surface(size: number, bump: number, f: (u: number, v: number) => { h: number; rgb: [number, number, number]; rough: number }): SurfaceMaps {
  const make = () => { const c = document.createElement('canvas'); c.width = c.height = size; return c; };
  const cc = make(), cn = make(), cr = make(), H = new Float32Array(size * size);
  const ctx = [cc, cn, cr].map((c) => c.getContext('2d')!), img = ctx.map((c) => c.createImageData(size, size));
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = y * size + x, s = f(x / size, y / size);
    H[i] = s.h;
    img[0].data.set([s.rgb[0] * 255, s.rgb[1] * 255, s.rgb[2] * 255, 255], i * 4);
    const r = s.rough * 255; img[2].data.set([r, r, r, 255], i * 4);
  }
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const at = (a: number, b: number) => H[((b + size) % size) * size + ((a + size) % size)];
    const dx = (at(x - 1, y) - at(x + 1, y)) * bump, dy = (at(x, y + 1) - at(x, y - 1)) * bump, l = Math.hypot(dx, dy, 1);
    img[1].data.set([(dx / l / 2 + 0.5) * 255, (dy / l / 2 + 0.5) * 255, (1 / l / 2 + 0.5) * 255, 255], (y * size + x) * 4);
  }
  ctx.forEach((c, i) => c.putImageData(img[i], 0, 0));
  const [map, normalMap, roughnessMap] = [cc, cn, cr].map((c) => {
    const t = new CanvasTexture(c); t.wrapS = t.wrapT = RepeatWrapping; t.anisotropy = 16; return t;
  });
  map.colorSpace = SRGBColorSpace;
  return { map, normalMap, roughnessMap };
}

export function asphalt(): SurfaceMaps {
  const big = noise(1, 5), mid = noise(2, 24), fine = noise(3, 256), grit = noise(4, 511), tint = noise(5, 400);
  return surface(1024, 1.1, (u, v) => {
    const stone = Math.pow(grit(u, v), 2.2), patch = big(u, v) * 0.6 + mid(u, v) * 0.4;
    const c = 0.27 + patch * 0.07 + (stone - 0.3) * 0.1 + (fine(u, v) - 0.5) * 0.06;
    const k = (tint(u, v) - 0.5) * 0.02;
    return { h: stone * 0.8 + fine(u, v) * 0.4, rgb: [c + k + 0.008, c, c - k - 0.012], rough: 0.8 + 0.15 * fine(u, v) - patch * 0.08 };
  });
}

export function concrete(): SurfaceMaps {
  const big = noise(11, 4), mid = noise(12, 17), fine = noise(13, 200), streak = noise(14, 40);
  return surface(512, 1.4, (u, v) => {
    const stain = Math.max(0, streak(u, v * 0.08) - 0.55) * (1 - v) * 0.5;
    const c = 0.56 + big(u, v) * 0.1 + mid(u, v) * 0.07 + (fine(u, v) - 0.5) * 0.08 - stain;
    return { h: fine(u, v) * 0.7 + mid(u, v) * 0.5, rgb: [c, c * 0.985, c * 0.95], rough: 0.85 + 0.1 * mid(u, v) };
  });
}

export function grass(): SurfaceMaps {
  const big = noise(21, 6), mid = noise(22, 40), fine = noise(23, 300), dry = noise(24, 11);
  return surface(1024, 3, (u, v) => {
    const l = 0.55 + 0.35 * mid(u, v) + 0.5 * (fine(u, v) - 0.5) + 0.2 * big(u, v), d = Math.max(0, dry(u, v) - 0.4);
    return { h: fine(u, v) + mid(u, v), rgb: [l * (0.27 + d * 0.32), l * (0.35 + d * 0.13), l * (0.13 + d * 0.13)], rough: 0.96 };
  });
}
