import { Vector3 } from 'three';
import type { GameContext } from '../core/context';
import type { Item } from '../throwing/item';
import { Glass } from '../vehicles/vehicle';
import type { Person } from './person';

const L = new Vector3();

/** What a thing leaves on people: `null` for water, foam and whatever holds nothing. */
const stains = (item: Item) => { const s = item.def.spill; return s && s.kind !== 'water' && s.kind !== 'foam' ? s : null; };

/** A thing bursts at `at`. Everybody near by gets some of what was in it, and in a car whose glass it took along, those behind that glass get most of it. */
export function daub(ctx: GameContext, people: Iterable<Person>, item: Item, at: Vector3): void {
  const s = stains(item);
  if (!s) return;
  const big = Math.cbrt(s.litres), reach = 0.7 + 0.75 * big + (s.reach ?? 0) * 0.8, wet = s.kind !== 'powder', color = s.worn ?? s.color;
  for (const p of people) {
    if (p.inCar) {
      const v = p.car, q = v.spec;
      if (Math.abs(at.x - v.position.x) > 5 || Math.abs(at.z - v.position.z) > q.length) continue;
      v.toLocal(at, L);
      const [x, y, z] = p.place.seat, pane = L.z > z + 0.25 ? 'windshield' : L.x > 0 ? 'left' : 'right';
      if (!(v.brokenGlass & Glass[pane])) continue;
      const far = Math.hypot(x - L.x, y + 0.55 - L.y, z - L.z);
      if (far < 2.4) p.smear(ctx, color, Math.min(1, 1.25 - 0.4 * far), wet);
    } else if (p.state !== 'exit') {
      const far = Math.hypot(p.position.x - at.x, p.position.z - at.z);
      if (far < reach && at.y < 3.5) p.smear(ctx, color, Math.min(1, 1.2 * (1 - far / reach) + 0.15), wet);
    }
  }
}
