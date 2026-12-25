import { Box3, DataUtils, HalfFloatType, PerspectiveCamera, Sphere, Vector3, WebGLRenderTarget, type DirectionalLight, type Light } from 'three';
import type { GameContext } from '../core/context';
import type { ItemDef } from './catalog';
import { model } from './stock';

/** The bridge deck shades everything below it, so pictures are taken in open sky. */
const HIGH = 60, LAYER = 7, V = new Vector3();

/** A photograph of an item, `px` square, on nothing. Costs one drawing, so take no more than one a frame. */
export function photograph(ctx: GameContext, def: Pick<ItemDef, 'build' | 'sheds'>, px: number): HTMLCanvasElement {
  const r = ctx.renderer, { scene } = ctx, o = model(def), ball = new Box3().setFromObject(o).getBoundingSphere(new Sphere());
  const cam = new PerspectiveCamera(24, 1, 0.05, 50), target = new WebGLRenderTarget(px, px, { type: HalfFloatType, samples: 4 });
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
  r.shadowMap.autoUpdate = false; r.autoClear = true; scene.background = null; r.setClearAlpha(0); r.setRenderTarget(target); r.clear();
  const take = () => r.render(scene, cam);
  if (ctx.daylight) ctx.daylight(take); else take();
  const raw = new Uint16Array(px * px * 4);
  r.readRenderTargetPixels(target, 0, 0, px, px, raw);
  r.setRenderTarget(was); r.setClearAlpha(alpha); r.autoClear = auto; r.shadowMap.autoUpdate = shadows; scene.background = back; scene.remove(o); target.dispose();

  const c = document.createElement('canvas'), g = c.getContext('2d')!, im = g.createImageData(px, px);
  c.width = c.height = px;
  for (let y = 0; y < px; y++) for (let x = 0; x < px; x++) {
    const s = ((px - 1 - y) * px + x) * 4, t = (y * px + x) * 4, a = Math.min(1, DataUtils.fromHalfFloat(raw[s + 3]));
    for (let k = 0; k < 3; k++) im.data[t + k] = 255 * Math.pow(1 - Math.exp((-1.15 * DataUtils.fromHalfFloat(raw[s + k])) / Math.max(0.02, a)), 1 / 2.2);
    im.data[t + 3] = a * 255;
  }
  g.putImageData(im, 0, 0);
  return c;
}
