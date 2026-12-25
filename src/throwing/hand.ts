import type { Camera, Mesh, Object3D } from 'three';
import type { ItemDef } from './catalog';
import { model } from './stock';

/** The thing in the player's hands: drawn in front of the camera, wound up, thrown, and the next one lifted in. */
export class Hand {
  /** 1 just after a throw, dying away. Kicks the view. */
  kick = 0;
  /** 0..1 while the next thing is lifted into view. */
  private lift = 1;
  private held: Object3D | null = null;
  private def: ItemDef | null = null;

  threw(power: number): void { this.kick = power; this.lift = 0; }
  hide(): void { if (this.held) this.held.visible = false; }

  /** `charge` 0..1 is the wind-up, `sway` a sideways swing from walking or steering, metres. */
  render(camera: Camera, def: ItemDef | null, dt: number, charge: number, show: boolean, sway = 0): void {
    this.kick *= Math.exp(-dt * 7);
    if (def !== this.def) {
      if (this.held) camera.remove(this.held);
      this.held = def && model(def);
      this.def = def; this.lift = Math.min(this.lift, 0.35);
      this.held?.traverse((o) => {
        // Always in front of railing and car door: it is in your arms, not beyond them.
        const m = o as Mesh; m.castShadow = false;
        m.onBeforeRender = (r) => r.getContext().depthRange(0, 0.02); m.onAfterRender = (r) => r.getContext().depthRange(0, 1);
      });
      if (this.held) camera.add(this.held);
    }
    const h = this.held;
    if (!h || !def) return;
    const { mass, held: size = def.size } = def, near = 0.62 + size * 2.4, strain = charge * Math.min(1, mass / 40);
    if (this.kick < 0.12) this.lift = Math.min(1, this.lift + dt / 0.38);
    const up = 1 - (1 - this.lift) ** 3, t = performance.now() / 1000, breath = Math.sin(t * 1.7) * 0.004;
    h.visible = show && this.kick < 0.12;
    // Winding up draws it back over the shoulder; heavy things tremble at the top.
    h.position.set(0.27 + size * 0.9 + charge * 0.05 + sway, -0.27 - size * 0.8 + charge * (0.1 + size * 0.3) + breath - (1 - up) * (0.5 + size), -near + charge * 0.17);
    h.position.x += Math.sin(t * 47) * 0.004 * strain * charge; h.position.y += Math.sin(t * 39) * 0.004 * strain * charge;
    h.rotation.set(0.25 - charge * 0.75 + (1 - up) * 0.5, 0.5 + charge * 0.12, 0.1 - charge * 0.1);
  }
}
