import { CylinderGeometry, DynamicDrawUsage, InstancedMesh, Matrix4, Quaternion, TorusGeometry, Vector3, type Scene } from 'three';
import { std } from '../throwing/models';
import type { LineFrame } from '../throwing/tethers';
import { cord } from '../throwing/tied';
import { BRIDGE } from '../world/road';
import { send } from './upload';

/** Links and pieces of cord at most, metres from link to link, and thickness of the cord. */
const LINKS = 260, PIECES = 150, PITCH = 0.112, THICK = 0.024, ASIDE = 0.95;
const M = new Matrix4(), Q = new Quaternion(), TWIST = new Quaternion(), S = new Vector3(1, 1, 1), UP = new Vector3(0, 1, 0), D = new Vector3(), P = new Vector3();

/** Draws what ties things to the bridge: a chain link by link, a cord in short pieces. */
export class Ropes {
  private links = new InstancedMesh(new TorusGeometry(0.04, 0.0135, 6, 10).scale(1, 1.75, 1), std(0x6a665f, 0.45, 0.8), LINKS);
  private pieces = new InstancedMesh(new CylinderGeometry(1, 1, 1, 7, 1, true), cord(), PIECES);
  private points = Array.from({ length: 48 }, () => new Vector3());

  constructor(scene: Scene) {
    for (const m of [this.links, this.pieces]) { m.instanceMatrix.setUsage(DynamicDrawUsage); m.frustumCulled = false; m.castShadow = m.receiveShadow = true; m.count = 0; scene.add(m); }
  }

  draw(lines: readonly LineFrame[], time: number): void {
    let links = 0, pieces = 0;
    for (const l of lines) {
      const chain = l.kind === 'chain', n = this.way(l, time);
      let run = 0;
      for (let i = 0; i + 1 < n; i++) {
        const a = this.points[i], b = this.points[i + 1], far = D.subVectors(b, a).length();
        if (far < 1e-4) continue;
        Q.setFromUnitVectors(UP, D.divideScalar(far));
        if (!chain) {
          if (pieces >= PIECES) break;
          // The further it is stretched, the thinner it gets.
          const thick = THICK * Math.sqrt(Math.min(1, l.length / Math.max(l.length, l.pin.distanceTo(l.end))));
          this.pieces.setMatrixAt(pieces++, M.compose(P.addVectors(a, b).multiplyScalar(0.5), Q, S.set(thick, far * 1.02, thick)));
          continue;
        }
        // Every other link stands across.
        for (; run < far && links < LINKS; run += PITCH) this.links.setMatrixAt(links++, M.compose(P.copy(a).addScaledVector(D, run), TWIST.setFromAxisAngle(UP, links % 2 ? Math.PI / 2 : 0).premultiply(Q), S.set(1, 1, 1)));
        run -= far;
      }
    }
    for (const [m, n] of [[this.links, links], [this.pieces, pieces]] as const) { m.count = n; m.visible = n > 0; send(m.instanceMatrix, 0, n); }
  }

  /** The way it takes: over the railing, down to the edge of the bridge, and out to what hangs on it. Returns how many points that is. */
  private way({ pin, end, length, loose }: LineFrame, time: number): number {
    const p = this.points, side = Math.sign(pin.z), top = BRIDGE.deck + BRIDGE.parapet;
    // It goes over the railing a step beside him, or it would hang right before his eyes.
    const x = pin.x + ASIDE, inside = side * (BRIDGE.halfWidth - 0.21);
    p[0].set(x, BRIDGE.deck + 0.05, inside); p[1].set(x, top + 0.03, inside); p[2].set(x, top + 0.03, pin.z); p[3].copy(pin);
    const n = 40;
    if (loose) {
      // Torn: what is left hangs down and swings itself out.
      const l = Math.min(length * 0.45, pin.y - 0.5), sway = 1.2 * Math.exp(-loose * 0.5) * Math.cos(loose * 4.2);
      for (let i = 1; i <= 8; i++) { const u = i / 8; p[3 + i].set(pin.x + 0.25 * sway * u * u * Math.sin(time), pin.y - l * u * Math.cos(sway * u), pin.z + side * l * u * Math.sin(sway * u)); }
      return 12;
    }
    const far = pin.distanceTo(end), slack = Math.max(0, length - far), sag = Math.min(Math.sqrt((3 * far * slack) / 8), length * 0.5);
    for (let i = 1; i <= n; i++) { const u = i / n, q = p[3 + i].lerpVectors(pin, end, u); q.y = Math.max(Math.min(0.04, end.y), q.y - 4 * sag * u * (1 - u)); }
    return n + 4;
  }

  hide(on: boolean): void { for (const m of [this.links, this.pieces]) m.visible = !on && m.count > 0; }
}
