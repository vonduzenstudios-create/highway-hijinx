import { Box3, DataUtils, HalfFloatType, PerspectiveCamera, Sphere, Vector3, WebGLRenderTarget, type DirectionalLight, type Light } from 'three';
import type { GameContext } from '../core/context';
import type { ItemDef } from './catalog';
import { model } from './stock';

const PX = 160;
/** The bridge deck shades everything below it, so pictures are taken in open sky. */
const HIGH = 60, LAYER = 7, V = new Vector3();

/** The row of things to throw: a small photograph of each, the chosen one in the middle. */
export class Tray {
  private cells: HTMLButtonElement[];
  private row = document.createElement('div');
  private name = document.createElement('p');
  private shot = 0;
  private at = -1;

  constructor(private host: HTMLElement, private defs: ItemDef[], pick: (i: number) => void) {
    this.cells = this.defs.map((d, i) => {
      const b = document.createElement('button');
      b.type = 'button'; b.title = d.name; b.setAttribute('aria-label', d.name);
      b.addEventListener('click', () => pick(i));
      return b;
    });
    this.row.className = 'row'; this.row.append(...this.cells);
    host.replaceChildren(this.name, this.row);
    addEventListener('resize', () => this.centre());
  }

  select(i: number): void {
    const d = this.defs[i];
    this.at = i;
    this.name.textContent = `${d.name}, ${d.mass < 1 ? `${Math.round(d.mass * 1000)} g` : `${Math.round(d.mass)} kg`}`;
    this.cells.forEach((c, k) => { c.classList.toggle('on', k === i); c.setAttribute('aria-pressed', String(k === i)); });
    this.centre();
  }

  /** How many there are of each. What has run out leaves the row. */
  stock(left: number[]): void {
    this.cells.forEach((c, i) => { c.hidden = !left[i]; c.dataset.n = left[i] > 1 ? String(left[i]) : ''; });
    this.centre();
  }

  private centre(): void {
    const c = this.cells[this.at];
    if (c) this.row.style.transform = `translateX(${this.host.clientWidth / 2 - c.offsetLeft - c.offsetWidth / 2}px)`;
  }

  /** Photographs one more item. Call once a frame until it returns false. */
  paint(ctx: GameContext): boolean {
    const i = this.shot;
    if (i >= this.defs.length) return false;
    this.shot++;
    const r = ctx.renderer, { scene } = ctx, o = model(this.defs[i]), ball = new Box3().setFromObject(o).getBoundingSphere(new Sphere());
    const cam = new PerspectiveCamera(24, 1, 0.05, 50), target = new WebGLRenderTarget(PX, PX, { type: HalfFloatType, samples: 4 });
    // Taken in the real scene, high in the air and on a layer of its own. That also gets every shader ready, so the first throw does not stutter.
    o.traverse((q) => q.layers.set(LAYER)); cam.layers.set(LAYER);
    scene.traverse((q) => { if ((q as Light).isLight) q.layers.enable(LAYER); });
    o.position.y = HIGH; ball.center.y += HIGH;
    // From the sunny side, whichever that is.
    const sun = scene.getObjectByProperty('isDirectionalLight', true) as DirectionalLight | undefined;
    if (sun) V.copy(sun.position).sub(sun.target.position).setY(0).normalize(); else V.set(0, 0, 1);
    o.rotation.y = Math.atan2(V.x, V.z) + 0.35;
    cam.position.copy(new Vector3(0.62, 0.42, 1).normalize().applyAxisAngle(o.up, o.rotation.y).multiplyScalar((ball.radius * 1.04) / Math.sin((12 * Math.PI) / 180)).add(ball.center)); cam.lookAt(ball.center);
    scene.add(o);
    const was = r.getRenderTarget(), shadows = r.shadowMap.autoUpdate, alpha = r.getClearAlpha(), auto = r.autoClear, back = scene.background;
    r.shadowMap.autoUpdate = false; r.autoClear = true; scene.background = null; r.setClearAlpha(0); r.setRenderTarget(target); r.clear(); r.render(scene, cam);
    const raw = new Uint16Array(PX * PX * 4);
    r.readRenderTargetPixels(target, 0, 0, PX, PX, raw);
    r.setRenderTarget(was); r.setClearAlpha(alpha); r.autoClear = auto; r.shadowMap.autoUpdate = shadows; scene.background = back; scene.remove(o); target.dispose();

    const c = document.createElement('canvas'), g = c.getContext('2d')!, im = g.createImageData(PX, PX);
    c.width = c.height = PX;
    for (let y = 0; y < PX; y++) for (let x = 0; x < PX; x++) {
      const s = ((PX - 1 - y) * PX + x) * 4, t = (y * PX + x) * 4, a = Math.min(1, DataUtils.fromHalfFloat(raw[s + 3]));
      for (let k = 0; k < 3; k++) im.data[t + k] = 255 * Math.pow(1 - Math.exp((-1.15 * DataUtils.fromHalfFloat(raw[s + k])) / Math.max(0.02, a)), 1 / 2.2);
      im.data[t + 3] = a * 255;
    }
    g.putImageData(im, 0, 0);
    this.cells[i].append(c);
    return true;
  }
}
