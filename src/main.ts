import './style.css';
import { Game } from './game';
import { CATALOG } from './throwing/catalog';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const params = new URLSearchParams(location.search);
const manual = params.has('manual'); // tests step the clock themselves

const num = (k: string) => (params.has(k) ? Number(params.get(k)) : undefined);

async function boot(): Promise<void> {
  const game = new Game($<HTMLCanvasElement>('view'), { seed: num('seed'), pixelRatio: num('pr'), shadowSize: num('shadow'), adaptive: !manual });
  const { ctx, player, round } = game;
  round.enabled = !manual || params.has('rounds');
  await game.init();
  Object.assign(window, { game });

  const list = $('items');
  list.replaceChildren(...CATALOG.map((d, i) => {
    const b = document.createElement('button');
    const k = document.createElement('kbd'); k.textContent = String(i + 1);
    b.append(k, d.name);
    b.addEventListener('click', () => player.select(i));
    return b;
  }));
  player.onSelect = (i) => [...list.children].forEach((c, k) => c.classList.toggle('on', k === i));
  player.onSelect(player.selected);
  let slow = false;
  player.onSlow = () => { slow = !slow; $('slow').hidden = !slow; };
  player.onReset = () => round.next(ctx);
  const hide = () => $('intro').classList.add('gone');
  addEventListener('pointerdown', hide, { once: true }); addEventListener('keydown', hide, { once: true });

  const fit = () => game.gfx.resize(innerWidth, innerHeight);
  addEventListener('resize', fit); fit();
  $('loading').remove();
  if (manual) return;

  let last = performance.now();
  game.gfx.renderer.setAnimationLoop(() => {
    const now = performance.now(), dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (round.cinematic && slow) player.onSlow!();
    ctx.timeScale += ((slow ? 0.14 : 1) - ctx.timeScale) * Math.min(1, dt * 9);
    game.frame(dt);
    $('charge').style.transform = `scaleX(${player.charge})`;
  });
}

boot().catch((e) => {
  console.error(e);
  const l = $('loading');
  if (l) l.textContent = 'The game could not start. It needs a browser with WebGL 2 turned on.';
});
