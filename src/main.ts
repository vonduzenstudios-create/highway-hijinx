import './style.css';
import { isForecast } from './core/weather';
import { Game } from './game';
import type { Level } from './graphics/quality';
import { Menu } from './menu/menu';
import { Pace } from './menu/pace';
import { load, parse, rateFor, save, type Settings } from './menu/settings';
import { Tray } from './throwing/tray';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const params = new URLSearchParams(location.search);
const manual = params.has('manual'); // tests step the clock themselves
const measuring = params.has('measure'); // times the parts of the picture and shows a table
const scripted = manual || measuring;
let menu: Menu | undefined;

/** The setting as the game wants it. */
const asForecast = (w: Settings['weather']) => (w === 'any' ? null : w);
const num = (k: string) => (params.has(k) ? Number(params.get(k)) : undefined);

async function boot(): Promise<void> {
  const kept = load(), asked: Level | undefined = parse(JSON.stringify({ level: params.get('level') })).level;
  // A clear day unless asked, until every weather can be seen.
  const sky = params.get('weather'), outside = isForecast(sky) ? sky : 'clear';
  const game = new Game($<HTMLCanvasElement>('view'), {
    seed: num('seed'), pixelRatio: num('pr'), shadowSize: num('shadow'), adaptive: !scripted, level: asked ?? (scripted ? 'high' : kept.level),
    forecast: asForecast(outside),
  });
  const { ctx, gfx, player, round } = game;
  round.enabled = !manual || params.has('rounds');
  if (params.has('busted')) round.fate = true; // to see the policeman without waiting for bad luck

  if (!scripted) {
    $('loading').textContent = ''; // the menu says it
    const first: Settings = { level: gfx.level, fps: rateFor(gfx.level), meter: false, ...kept, weather: outside, ...(asked && { level: asked, fps: rateFor(asked) }) };
    menu = new Menu(first);
    menu.onChange = (s) => { save(s); gfx.level = s.level; game.forecast = asForecast(s.weather); }; // while still loading
  }
  await game.init();
  Object.assign(window, { game });

  const tray = new Tray($('items'), game.catalog, (i) => player.select(i)), loot = new Tray($('loot'), game.loot, (i) => game.window.select(i));
  player.onSelect = (i) => tray.select(i);
  player.onSelect(player.selected);
  game.window.onChange = () => {
    document.body.classList.toggle('driving', game.window.active);
    loot.stock(game.window.left); loot.select(game.window.selected);
  };
  let slow = false;
  player.onSlow = () => { slow = !slow; $('slow').hidden = !slow; };
  player.onReset = () => round.next(ctx);

  const fit = () => { gfx.resize(innerWidth, innerHeight); if (menu?.open) gfx.draw(true); };
  $('loading').remove();
  if (!menu) {
    addEventListener('resize', fit); fit();
    if (measuring) Object.assign(window, { measured: await (await import('./graphics/measure')).measure(game) });
    else Object.assign(window, { tray, loot });
    return;
  }

  if (params.has('drive')) round.takeWheel(ctx); // straight into the getaway car, to try it out
  run(game, menu, [tray, loot], () => slow);
  // One still picture of the road stands behind the menu.
  game.frame(0, false);
  addEventListener('resize', fit); fit();
  menu.ready();
}

/** Plays while the menu is closed, and draws nothing at all while it is open. */
function run(game: Game, menu: Menu, trays: Tray[], slow: () => boolean): void {
  const { ctx, gfx, player, round, drive, audio } = game, view = gfx.renderer.domElement, pace = new Pace(), meter = $('meter');
  let last = 0, drawn = 0, since = 0;

  const tick = (now: number) => {
    if (!pace.ready(now)) return;
    const dt = last ? Math.min(0.1, (now - last) / 1000) : 0;
    last = now;
    if (round.cinematic && slow()) player.onSlow!();
    ctx.timeScale += ((slow() ? 0.14 : 1) - ctx.timeScale) * Math.min(1, dt * 9);
    game.frame(dt);
    trays.some((t) => t.paint(ctx)); // one picture a frame
    $('charge').style.transform = `scaleX(${player.charge || game.window.charge})`;
    document.body.classList.toggle('leaning', game.window.leaning > 0.6);
    drawn++;
    if (now - since < 500) return;
    const fps = (drawn * 1000) / (now - since), work = gfx.work;
    if (menu.settings.meter) meter.textContent = `${Math.round(fps)} fps${work === null ? '' : `, graphics chip ${Math.min(100, Math.round((work * fps) / 10))}% busy`}`;
    drawn = 0; since = now;
  };
  const pause = () => {
    if (menu.open) return;
    gfx.renderer.setAnimationLoop(null);
    player.letGo(); drive.letGo(); game.window.letGo(); audio.pause();
    menu.pause();
    if (document.pointerLockElement) document.exitPointerLock();
  };
  menu.onPlay = () => {
    menu.close();
    audio.start();
    last = 0; since = performance.now(); drawn = 0;
    gfx.renderer.setAnimationLoop(tick);
    // Browsers refuse this for a second after Esc. Then the next click on the game does it.
    try { void Promise.resolve(view.requestPointerLock?.()).catch(() => {}); } catch { /* drag to look still works */ }
  };
  // A new level can need new shaders, and new weather a new sky, which holds the page up for a moment. Say so first, and let that be painted.
  let waiting = false;
  const redraw = () => {
    if (waiting) return;
    waiting = true; menu.busy(true);
    requestAnimationFrame(() => setTimeout(() => {
      waiting = false;
      if (gfx.level !== menu.settings.level) { gfx.level = menu.settings.level; game.sky.change(ctx); }
      game.forecast = asForecast(menu.settings.weather);
      game.sky.render(ctx);
      game.environment.render(ctx); // as many trees as the level has
      gfx.draw(true);
      menu.busy(false);
    }));
  };
  const apply = (settings: Settings) => {
    pace.fps = settings.fps; gfx.period = pace.period;
    meter.hidden = !settings.meter; meter.textContent = '';
    if (gfx.level !== settings.level || game.forecast !== asForecast(settings.weather)) redraw();
  };
  menu.onChange = (s) => { save(s); apply(s); };
  apply(menu.settings);

  // Esc frees the mouse, and the browser keeps that key to itself. Looking at something else pauses too.
  document.addEventListener('pointerlockchange', () => { if (!document.pointerLockElement) pause(); });
  addEventListener('keydown', (e) => { if (e.code === 'Escape') pause(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
  addEventListener('blur', pause);
}

boot().catch((e) => {
  console.error(e);
  const why = 'The game could not start. It needs a browser with WebGL 2 turned on.', l = $('loading');
  if (menu) menu.fail(why); else if (l) l.textContent = why;
});
