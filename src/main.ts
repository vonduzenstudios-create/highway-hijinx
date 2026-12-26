import './style.css';
import { isForecast } from './core/weather';
import { Game } from './game';
import type { Level } from './graphics/quality';
import { Menu } from './menu/menu';
import { Gauge } from './menu/gauge';
import { Pace } from './menu/pace';
import { load, parse, rateFor, save, type Settings } from './menu/settings';
import { Bank } from './shop/bank';
import { boost, GOODS } from './shop/goods';
import { fanMail } from './shop/mail';
import { Shop } from './shop/shop';
import { Overlay } from './stream/overlay';
import { morning } from './stream/sleep';
import { Speaker } from './stream/speaker';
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
  // Scripts have a clear day unless they ask for something else.
  const sky = params.get('weather'), outside = isForecast(sky) ? sky : scripted ? 'clear' : kept.weather ?? 'any';
  const game = new Game($<HTMLCanvasElement>('view'), {
    seed: num('seed'), pixelRatio: num('pr'), shadowSize: num('shadow'), adaptive: !scripted, level: asked ?? (scripted ? 'high' : kept.level),
    forecast: asForecast(outside),
  });
  const { ctx, gfx, player, round } = game;
  round.enabled = !manual || params.has('rounds');
  if (params.has('busted')) round.fate = true; // the police come as soon as something is hit

  if (!scripted) {
    $('loading').textContent = ''; // the menu says it
    const first: Settings = { level: gfx.level, fps: rateFor(gfx.level), meter: false, free: false, chat: true, aloud: true, ...kept, weather: outside, ...(asked && { level: asked, fps: rateFor(asked) }) };
    menu = new Menu(first, gfx.card);
    menu.onChange = (s) => { save(s); gfx.level = s.level; game.forecast = asForecast(s.weather); }; // while still loading
  }
  // His money and his things. Scripts have everything without end, unless they ask to go shopping.
  const shop = !scripted || params.has('shop') ? new Shop(new Bank()) : null;
  game.shop = shop;
  await game.init();
  if (shop) shop.ctx = ctx;
  Object.assign(window, { game });

  const tray = new Tray($('items'), game.catalog, (i) => player.select(i)), loot = new Tray($('loot'), game.loot, (i) => game.window.select(i));
  player.onSelect = (i) => tray.select(i);
  player.onSelect(player.selected);
  if (shop) stock(game, shop, tray, () => !!menu?.settings.free);
  const overlay = new Overlay(game.stream);
  game.aside = () => overlay.beside();
  game.window.onChange = () => {
    document.body.classList.toggle('driving', game.window.active);
    loot.stock(game.window.left); loot.select(game.window.selected);
  };
  let slow = false;
  player.onSlow = () => { slow = !slow; $('slow').hidden = !slow; };
  player.onReset = () => round.next(ctx);

  const fit = () => { gfx.resize(innerWidth, innerHeight); round.home?.fit(); if (menu?.open || round.home?.still) gfx.draw(true); };
  $('loading').remove();
  if (!menu) {
    addEventListener('resize', fit); fit();
    await game.furnish();
    game.rehearse();
    if (measuring) Object.assign(window, { measured: await (await import('./graphics/measure')).measure(game) });
    else Object.assign(window, { tray, loot, overlay });
    return;
  }

  game.frame(0, false); fit();
  await game.furnish();
  game.rehearse();
  game.sparing = true;
  if (params.has('drive')) round.takeWheel(ctx); // straight into the getaway car, to try it out
  run(game, menu, shop!, [tray, loot], overlay, () => slow, fit);
  // One still picture of the road stands behind the menu.
  game.frame(0, false);
  addEventListener('resize', fit); fit();
  menu.ready();
}

/** Ties what he owns to what he can throw, and what he wrecks to what he earns. */
function stock(game: Game, shop: Shop, tray: Tray, free: () => boolean): void {
  const { player, ledger, catalog, stream } = game, { bank } = shop;
  stream.owns = () => (free() ? [] : catalog.filter((d) => bank.count(d.id) > 0));
  stream.shelf = () => catalog.filter((d) => d.price && !bank.count(d.id) && d.price <= Math.max(60, bank.money) && (!d.bulky || bank.trailer));
  // Offers to chip in are for what he could pay with that help.
  stream.wares = () => GOODS.filter((d) => d.price && d.price * 0.6 <= bank.money && (!d.bulky || bank.trailer) && !(d.keeps && bank.count(d.id)));
  stream.onDeal = () => shop.refresh();
  shop.crowd = stream;
  stream.mails = () => catalog.filter((d) => d.price && (!d.bulky || bank.trailer));
  stream.onDonation = (dollars) => bank.earn(dollars);
  shop.wish = () => stream.channel.wish;
  const deal = () => {
    stream.counts = !free();
    stream.gear = boost((id) => !free() && bank.count(id) > 0);
    player.supplies = free() ? null : bank;
    tray.stock(free() ? catalog.map(() => 1) : bank.stock);
    player.restock();
  };
  // Each night is told once, when he stands at the rail.
  let told = false;
  game.ctx.events.on('home', ({ part }) => { if (part === 'night') told = false; });
  bank.onChange = () => { shop.refresh(); tray.stock(free() ? catalog.map(() => 1) : bank.stock); game.round.home?.unload(); };
  game.onSettle = (round, busted) => {
    const got = stream.settle(busted);
    if (free()) return;
    shop.settle(ledger.bill(), busted, round, ledger.thing, got);
    // Whoever watched may have put something in the mail.
    for (const p of fanMail({ followers: stream.followers, evening: bank.past.rounds, trailer: bank.trailer, wish: stream.channel.wish?.id })) bank.post(p);
  };
  game.onSupply = () => {
    const found = free() ? 0 : bank.scrounge();
    deal();
    player.tired = free() ? 0 : stream.tired;
    const slept = told ? '' : morning(player.tired);
    told = true;
    return [slept, found ? `You found ${found === 1 ? 'a bottle' : `${found} bottles`} by the road.` : ''].filter(Boolean).join(' ') || undefined;
  };
  shop.onForget = () => { stream.channel.forget(); location.reload(); };
  game.ctx.events.on('shipped', (p) => { if (!free()) bank.post(p); });
  game.onSupply();
}

/** Plays while the menu is closed, and draws nothing at all while it is open. */
function run(game: Game, menu: Menu, shop: Shop, trays: Tray[], overlay: Overlay, slow: () => boolean, fit: () => void): void {
  const { ctx, gfx, player, round, drive, audio, stream } = game, speaker = new Speaker(), view = gfx.renderer.domElement, pace = new Pace(), meter = $('meter'), gauge = new Gauge();
  let last = 0, drawn = 0, since = 0, spent = 0, sending = 0, running = false, asked = 0, nap = 0;

  // The best clip of the evening is what the paper prints.
  let best = 0, print = false;
  ctx.events.on('clipped', ({ worth }) => { if (worth > best) { best = worth; print = true; } });
  ctx.events.on('streamOver', () => { best = 0; });

  const next = () => {
    if (!running) return;
    const rest = pace.rest(performance.now()), ask = () => { asked = requestAnimationFrame(tick); };
    if (rest) nap = window.setTimeout(ask, rest); else ask();
  };
  const go = (on: boolean) => { running = on; cancelAnimationFrame(asked); clearTimeout(nap); next(); };
  const tick = (now: number) => { if (pace.ready(now)) turn(now); next(); };
  const turn = (now: number) => {
    const began = performance.now();
    const dt = last ? Math.min(0.1, (now - last) / 1000) : 0;
    last = now;
    if (round.cinematic && slow()) player.onSlow!();
    ctx.timeScale += ((slow() ? 0.14 : 1) - ctx.timeScale) * Math.min(1, dt * 9);
    game.frame(dt);
    overlay.update(now);
    if (print || (round.photogenic && !shop.snapped)) { shop.snap(view); print = false; }
    if (!trays.some((t) => t.paint(ctx))) shop.paint(); // one picture a frame
    $('charge').style.transform = `scaleX(${player.charge || game.window.charge})`;
    document.body.classList.toggle('leaning', game.window.leaning > 0.6);
    drawn++; spent += performance.now() - began; sending += gfx.sending;
    if (now - since < 500) return;
    if (menu.settings.meter) meter.textContent = gauge.read({ fps: (drawn * 1000) / (now - since), size: gfx.post.drawn, level: gfx.level, card: gfx.card, game: spent / drawn, sending: sending / drawn, work: gfx.work });
    drawn = 0; spent = 0; sending = 0; since = now;
  };
  /** Takes the mouse. Browsers refuse this for a second after Esc. Then the next click on the game does it. */
  const grab = () => { try { void Promise.resolve(view.requestPointerLock?.()).catch(() => {}); } catch { /* drag to look still works */ } };
  const pause = () => {
    if (menu.open) return;
    go(false);
    player.letGo(); drive.letGo(); game.window.letGo(); audio.pause(); speaker.hush();
    menu.pause();
    if (document.pointerLockElement) document.exitPointerLock();
  };
  // The first time, the story starts at his computer. In the store the mouse belongs to the page.
  let begun = drive.steering || round.phase !== 'play';
  const shopping = () => !!round.home?.shopping;
  if (round.home) round.home.wanted = () => !menu.settings.free;
  if (round.home) round.home.onShopping = (on) => { document.body.classList.toggle('shopping', on); if (!on) grab(); else if (document.pointerLockElement) document.exitPointerLock(); };
  menu.onPlay = () => {
    menu.close();
    if (!begun) if (round.home?.wanted()) round.goHome(ctx, shop.fresh); else round.home?.park();
    begun = true;
    audio.start();
    last = 0; since = performance.now(); drawn = 0;
    go(true);
    if (!shopping()) grab();
  };
  // A new level can need new shaders, and new weather a new sky, which holds the page up for a moment. Say so first, and let that be painted.
  let waiting = false;
  const redraw = () => {
    if (waiting) return;
    waiting = true; menu.busy(true);
    requestAnimationFrame(() => setTimeout(() => {
      waiting = false;
      const fresh = gfx.level !== menu.settings.level;
      if (fresh) { gfx.level = menu.settings.level; game.sky.change(ctx); }
      game.forecast = asForecast(menu.settings.weather);
      game.sky.render(ctx);
      game.environment.render(ctx); // as many trees as the level has
      if (fresh) game.rehearse(); else gfx.draw(true);
      menu.busy(false);
    }));
  };
  const apply = (settings: Settings) => {
    const wide = overlay.beside();
    overlay.shown = settings.chat; speaker.on = settings.aloud;
    if (shopping() && overlay.beside() !== wide) fit();
    pace.fps = settings.fps; gfx.period = pace.period;
    meter.hidden = !settings.meter; meter.textContent = '';
    if (gfx.level !== settings.level || game.forecast !== asForecast(settings.weather)) redraw();
  };
  stream.enabled = true;
  ctx.events.on('donation', ({ from, amount, text }) => speaker.say(`${from.replace(/_/g, ' ')} gave ${amount} dollars. ${text}`));
  let free = menu.settings.free;
  menu.onChange = (s) => { save(s); apply(s); if (s.free !== free) { free = s.free; game.onSupply?.(); } };
  apply(menu.settings);

  // Photographs of the things to throw and to buy. Each makes the game wait for the graphics card, so as many as possible are taken before Play is pressed.
  const develop = () => { if (menu.open && (trays.some((t) => t.paint(ctx)) || shop.paint())) setTimeout(develop, 30); };
  setTimeout(develop, 300);

  // Esc frees the mouse, and the browser keeps that key to itself. Looking at something else pauses too.
  document.addEventListener('pointerlockchange', () => { if (!document.pointerLockElement && !shopping()) pause(); });
  addEventListener('keydown', (e) => {
    if (e.code === 'Escape') pause();
    // What he answers his chat: yes to a dare, quiet for the night, and off the air.
    if (e.repeat) return;
    if (e.code === 'KeyF') stream.accept(); else if (e.code === 'KeyM') stream.mute(); else if (e.code === 'KeyL') stream.goDark();
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
  addEventListener('blur', pause);
}

boot().catch((e) => {
  console.error(e);
  const why = 'The game could not start. It needs a browser with WebGL 2 turned on.', l = $('loading');
  if (menu) menu.fail(why); else if (l) l.textContent = why;
});
