import { Color, DynamicDrawUsage, InstancedMesh, MeshStandardMaterial, OctahedronGeometry, Object3D, type Scene } from 'three';
import { quality } from '../graphics/quality';
import type { Swarm } from '../throwing/unruly';

const EACH = 70, SWARMS = 4, one = new Object3D();

/** A cloud of bees, each on a wandering path of its own that depends only on the time, so a replay shows the same flight. */
export class Bees {
  readonly mesh = new InstancedMesh(new OctahedronGeometry(1, 0).scale(0.016, 0.011, 0.011), new MeshStandardMaterial({ roughness: 0.7 }), EACH * SWARMS);

  constructor(scene: Scene) {
    const m = this.mesh, c = new Color();
    m.instanceMatrix.setUsage(DynamicDrawUsage); m.frustumCulled = false; m.count = 0;
    for (let i = 0; i < EACH * SWARMS; i++) m.setColorAt(i, c.set(i % 3 ? 0x2a1c08 : 0xb5790f));
    scene.add(m);
  }

  draw(swarms: readonly Swarm[], time: number): void {
    const { mesh } = this, each = quality.level === 'low' ? 36 : EACH;
    let n = 0;
    for (const s of swarms.slice(0, SWARMS)) {
      // In a car they are packed in with the driver, outside they spread.
      const wide = s.car ? 0.42 : 0.75;
      for (let i = 0; i < each * s.amount; i++) {
        const a = i * 2.399, f = 2.3 + (i % 7) * 0.45, t = time * f + i * 1.7, r = wide * (0.25 + 0.75 * ((i * 0.618) % 1));
        one.position.set(s.at.x + r * Math.sin(t + a), s.at.y + 0.6 * r * Math.sin(t * 1.31 + a * 2) + 0.05 * Math.sin(t * 7), s.at.z + r * Math.cos(t * 0.83 + a));
        one.rotation.set(0, -t - a, 0.4 * Math.sin(t * 3)); one.updateMatrix(); mesh.setMatrixAt(n++, one.matrix);
      }
    }
    mesh.count = n; mesh.visible = n > 0;
    if (n) mesh.instanceMatrix.needsUpdate = true;
  }
}
