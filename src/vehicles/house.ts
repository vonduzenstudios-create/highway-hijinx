import type { GlassPane } from './vehicle';

/** A window in a flat wall: middle (height and place along the car, or across it for the back), width, height. */
export interface HouseWindow { side: 1 | -1 | 0; y: number; at: number; w: number; h: number }

/** Windows of the bodies that `big.ts` puts together from walls. */
export const HOUSE: Record<string, readonly HouseWindow[]> = {
  motorhome: [
    { side: 1, y: 1.98, at: 0.55, w: 1.1, h: 0.62 }, { side: 1, y: 1.98, at: -2.75, w: 1.05, h: 0.62 }, { side: 1, y: 2.76, at: 2.1, w: 0.72, h: 0.38 },
    { side: -1, y: 1.98, at: -0.55, w: 1.25, h: 0.62 }, { side: -1, y: 1.98, at: -3.05, w: 0.9, h: 0.62 }, { side: -1, y: 2.76, at: 2.1, w: 0.72, h: 0.38 },
    { side: 0, y: 2.1, at: 0.2, w: 1.0, h: 0.5 },
  ],
  camper: [
    { side: 1, y: 1.75, at: 1.2, w: 0.95, h: 0.55 }, { side: 1, y: 1.75, at: -2.6, w: 1.15, h: 0.55 }, { side: 1, y: 1.9, at: -0.6, w: 0.6, h: 0.4 },
    { side: -1, y: 1.75, at: 1.75, w: 0.7, h: 0.55 }, { side: -1, y: 1.75, at: -1.1, w: 1.35, h: 0.55 }, { side: -1, y: 1.9, at: -3.0, w: 0.55, h: 0.36 },
    { side: 0, y: 1.75, at: 0, w: 1.1, h: 0.5 },
  ],
};

/** Which pane of such a body a point on it belongs to. */
export function housePane(id: string, p: { x: number; y: number; z: number }): GlassPane | null {
  if (id === 'boat') return p.y > 1.84 && p.z > 0.1 && p.z < 1 ? 'windshield' : null;
  for (const q of HOUSE[id] ?? []) {
    const along = q.side ? p.z : p.x;
    if (Math.abs(p.y - q.y) < q.h / 2 + 0.02 && Math.abs(along - q.at) < q.w / 2 + 0.02 && (q.side ? p.x * q.side > 0.9 : p.z < -3.4)) return q.side > 0 ? 'left' : q.side < 0 ? 'right' : 'rear';
  }
  return null;
}
