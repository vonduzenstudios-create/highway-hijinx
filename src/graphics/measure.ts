import type { Object3D } from 'three';
import type { Game } from '../game';
import { quality } from './quality';

/**
 * Times the picture with parts of it left out, on the graphics card at hand. Opened with `?measure`.
 * Shows a table, and keeps it in `window.measured`.
 */
export async function measure(game: Game): Promise<string> {
  const { gfx, ctx } = game, r = gfx.renderer, gl = r.getContext(), px = new Uint8Array(4), post = gfx.post, sh = gfx.sun.shadow;
  const rows: string[] = [], box = document.createElement('pre');
  box.style.cssText = 'position:fixed;inset:0;z-index:99;margin:0;padding:24px;overflow:auto;background:#10141acc;color:#e8edf2;font:14px/1.5 ui-monospace,monospace;user-select:text;cursor:text';
  document.body.append(box);
  const ext = gl.getExtension('WEBGL_debug_renderer_info'), { w, h } = post.drawn;
  const head = `${ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'unknown card'}\n${w} x ${h}, screen scale ${devicePixelRatio}`;
  const show = (tail: string) => { box.textContent = [head, ...rows, tail].join('\n'); };
  // Reading a pixel back waits for the card to finish.
  const draw = () => { const t = performance.now(); gfx.draw(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); return performance.now() - t; };
  const time = async (name: string) => {
    show('measuring...');
    draw(); draw();
    const a: number[] = [];
    for (let i = 0; i < 7; i++) { a.push(draw()); await new Promise((f) => setTimeout(f)); }
    rows.push(name.padEnd(34) + a.sort((x, y) => x - y)[3].toFixed(1).padStart(8) + ' ms' + (r.info.render.triangles / 1e6).toFixed(2).padStart(7) + ' M triangles');
  };
  const without = async (name: string, list: Object3D[]) => {
    const was = list.map((o) => o.visible);
    for (const o of list) o.visible = false;
    await time(`without ${name}`);
    list.forEach((o, i) => { o.visible = was[i]; });
  };
  ctx.camera.position.set(-5, 8.4, -5.5); ctx.camera.lookAt(-5, 0, -30); ctx.camera.updateMatrixWorld();
  game.environment.render(ctx);
  const parts = game.environment.parts, all = Object.values(parts).flat();
  await time('everything');
  for (const [name, list] of Object.entries(parts)) await without(name, list);
  await without('all of the above', all);
  await without('cars', [game.traffic.fleet.group]);
  await without('anything but sky', ctx.scene.children.filter((o) => o.name !== 'sky' && o !== (gfx.sun as Object3D)));
  gfx.sun.castShadow = false; await time('no shadows'); gfx.sun.castShadow = true;
  r.shadowMap.autoUpdate = false; await time('shadows not redrawn'); r.shadowMap.autoUpdate = true;
  const size = sh.mapSize.x, samples = post.samples;
  for (const n of [2048, 1024]) if (n < size) { gfx.shadowSize = n; await time(`shadow maps ${n}`); }
  gfx.shadowSize = size;
  for (const n of [2, 0]) { post.samples = n; await time(`edge smoothing ${n}x`); }
  post.samples = samples;
  if (post.ambientOcclusion) { post.ambientOcclusion = false; await time('no corner shading'); post.ambientOcclusion = true; }
  post.resize(w / 2, h / 2); await time('half resolution'); post.resize(w, h);
  const was = { ...quality };
  Object.assign(quality, { trees: 0, grass: 0 }); game.environment.render(ctx); await time('lightest scenery'); Object.assign(quality, was);
  game.environment.render(ctx);
  await time('everything again');
  show('done');
  return box.textContent!;
}
