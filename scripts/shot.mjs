/**
 * Plays the built game headlessly and saves pictures. Needs `npm run build` first.
 *   node scripts/shot.mjs [out-dir] [scenario ...]
 * LEVEL=low draws at that graphics level, at the size it would have on a screen.
 * WEATHER=night-rain has that weather; see FORECASTS in src/core/weather.ts.
 * PAGE=1 takes what lies over the game into the picture, too: counters, chat, cards.
 * STRICT=1 plays a graphics chip without mercy: where a shader does maths that GLSL leaves open (a power of a negative
 * number, `smoothstep` between equal edges), it gets not-a-number, and the guards against that are off. Fails on any such pixel.
 * A scenario is a file name plus steps run inside the page; see SCENES.
 */
import { createServer } from 'node:http';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';
import { chromium } from 'playwright-core';

const out = resolve(process.argv[2] ?? 'shots'), want = process.argv.slice(3);
const W = Number(process.env.W ?? 1120), HGT = Number(process.env.H ?? 630);
const SCENES = {
  view: 'go(2)',
  close: 'go(1); const v = pick(); follow(v, 3.4, 1.7, 5.2)',
  side: 'go(1); const v = pick(); follow(v, 5.5, 1.3, 0.4)',
  driver: 'go(1); const v = pick(); follow(v, 0.9, 1.5, 3.4, 0.35, 1.0, 0.1)',
  ball: 'go(1); const v = pick(); drop("bowling-ball", v, 1.75); go(0.12); follow(v, 2.2, 2.4, 4.4)',
  washer: 'go(1); const v = pick(); drop("washing-machine", v, 0.9); go(0.25); follow(v, 3.2, 2.4, 4.6)',
  traffic: 'go(1); const v = pick(); go(0.4); v.place(v.position.x, v.position.z, 0.5, 26); go(4.5)',
  pileup: 'go(1); const v = pick(); v.controls.brake = 1; drop("washing-machine", v, 0.6); go(4); follow(v, 7, 4, 9)',
  // The instant replay of a washing machine on a bonnet: from the driver's seat, then all of it up to the bridge, then the dab.
  replay: 'hit(); while (game.round.show?.angle?.name !== "The driver") go(1 / 30); go(5)',
  // A car runs into the barrier, and the bag meets the driver's face.
  airbag: 'game.round.enabled = true; go(2); const v = pick(); throwNear(v); go(0.6); v.place(-1.9, v.position.z, 0.9, 24); go(4); game.round.aftermath(ctx); while (game.round.show && game.round.show.angle?.name !== "Airbag") go(1 / 30); go(4.6)',
  dab: 'hit(); while (game.round.phase === "aftermath") go(1 / 30); go(1.2)',
  // Down the hill, then the car he takes: over the rail, and throwing the driver out.
  getaway: 'hit(); until(() => game.round.getaway.part === "hill"); go(2.4)',
  vault: 'hit(); until(() => game.round.getaway.part === "hijack"); go(1)',
  hijack: 'hit(); until(() => game.round.getaway.hijack?.part === "door"); go(1.6)',
  // The question after the replay, a patrol car behind him, and the ride home: onto the bike, then past the police.
  choice: 'mess(0.62); until(() => game.round.asked > 1)',
  spotted: 'mess(1); until(() => game.round.getaway.part === "bridge"); go(1)',
  mount: 'mess(0.8); until(() => game.round.asked > 1); press("KeyB"); until(() => game.round.phase === "ride"); go(1)',
  ride: 'mess(0.8); until(() => game.round.asked > 1); press("KeyB"); until(() => game.round.phase === "ride"); go(4.9)',
  // The policeman: on top of him, then sitting on his head.
  tackle: 'hit(); game.round.fate = true; until(() => (game.round.arrest.bust?.t ?? -1) >= 0.3)',
  busted: 'hit(); game.round.fate = true; until(() => (game.round.arrest.bust?.t ?? -1) >= 5)',
  // What he says to the camera first, and the other ending: off into the woods.
  line: 'drive(true); until(() => (game.round.arrest.bust?.t ?? -1) >= 4.62)',
  woods: 'drive(); press("KeyW"); go(4); game.drive.gone = 1800; until(() => game.round.phase === "vanish"); go(3.6)',
  // A patrol car, from the front and from behind.
  police: 'go(1); const v = patrol(); go(0.5); follow(v, 3.0, 1.5, 4.6)',
  policeBack: 'go(1); const v = patrol(); go(0.72); follow(v, -3.4, 1.9, -4.8)',
  // At the wheel of the getaway car, ten seconds on, then a look back.
  drive: 'drive(); press("KeyW"); go(10)',
  'drive-back': 'drive(); press("KeyW"); go(8); press("KeyC"); go(1)',
  // Two patrol cars behind a car that speeds away, one of them with cake on its windscreen.
  chase: 'const q = chase(); go(3.2); const o = game.pursuit.officers[0].car; splash(o); go(0.4); follow(o, 1.4, 1.75, 6.4)',
  officer: 'const q = chase(); go(3.4); const o = game.pursuit.officers[0].car; follow(o, 1.0, 1.45, 2.3, 0.3, 1.05, 0)',
  // A car takes off from the skate ramp with its left wheels.
  ramp: 'go(1); const v = pick(); const r = game.items.spawn(ctx, game.catalog.find((d) => d.id === "ramp"), v.toWorld(0.85, 0.16, 9), ctx.camera.quaternion.clone().identity(), new V(), new V()); r.airborne = false; go(0.62); follow(v, 6.2, 0.9, 4.6)',
  // Big traffic, one by one, and a semi that runs into the back of a queue.
  semi: 'go(0.2); const v = haul("semi"); go(0.3); follow(v, -6.5, 2.4, 9.5, 0, 1.6, -3)',
  semiBack: 'go(0.2); const v = haul("semi", -40, 25, 1, 1).tows; go(0.3); follow(v, -5.5, 2.4, -14, 0, 1.9, -3)',
  coach: 'go(0.2); const v = haul("coach", -40, 25, 1, 5); go(0.3); follow(v, -6.5, 2.4, 11, 0, 1.6, 0)',
  motorhome: 'go(0.2); const v = haul("motorhome"); go(0.3); follow(v, 5.5, 2.2, 7.5, 0, 1.5, 0)',
  boat: 'go(0.2); const v = haul("boat"); go(0.3); follow(v, 7, 2.4, 2, 0, 1.1, -5)',
  camper: 'go(0.2); const v = haul("camper", -40, 25, 1, 1); go(0.3); follow(v, -7, 2.4, 0, 0, 1.2, -5)',
  // Petrol bombs: in the hand, on the road, on a car; then its driver on fire, on the ground, and up again.
  bottle: 'game.player.select(game.catalog.findIndex((d) => d.id === "molotov")); go(1.5)',
  petrol: 'const i = game.items.spawn(ctx, game.catalog.find((d) => d.id === "molotov"), new V(-7, 1, -16), ctx.camera.quaternion.clone().identity(), new V(0, -9, -9), new V(3, 0, 0)); ctx.events.emit("itemThrown", { item: i }); go(1.6); still(new V(-13.6, 1.7, -9.5), new V(-7.4, 0.7, -17))',
  alight: 'const v = bomb(); go(1.1); follow(v, 4.2, 2.0, 5.6)',
  blaze: 'const p = torch(); go(1.1); watch(p, 2.6, 1.5, 3.4)',
  roll: 'const p = torch(); until(() => p.state === "douse" && p.time > 1.8); watch(p, 2.2, 1.7, 2.9)',
  sooty: 'const p = torch(); until(() => p.state === "foot" && p.fume > 0); go(1.2); watch(p, 1.0, 1.6, 2.3)',
  // Things that do more than hit: oil from a drum, a load over the windscreens, spikes, somebody who is not somebody, a big ball, a piano.
  oil: 'lob("oil-drum"); go(2.2); still(new V(-14.5, 5.5, -8), new V(-8, 0, -26))',
  potty: 'go(1); const v = pick(); drop("porta-potty", v, 0.9, 0.5, 4); go(0.35); follow(v, 3.4, 2.1, 6.2)',
  // Dozens of small things: golf balls, eggs, cans out of a vending machine. And a bell.
  golf: 'go(1); const v = pick(); above("golf-balls", v, 37); go(1.05); follow(v, 2.6, 1.7, 4.2, 0, 1, 1)',
  eggs: 'go(1); const v = pick(); above("eggs", v, 34); go(1.3); follow(v, 1.6, 2, 3.6, 0, 1, 0.8)',
  vending: 'go(1); const v = pick(), m = above("vending-machine", v, 33); go(1.5); const p = m.position; still(new V(p.x + 4.5, 2.2, p.z + 5), p.clone().setY(0.7))',
  swing: 'const v = dangle("wrecking-ball", 30, 0.8); go(0.2); const p = v.position; still(new V(p.x - 2.6, 1.7, p.z + 7), new V(p.x, 1.6, p.z + 0.6))',
  bungee: 'const v = dangle("bungee-hook", 34.5, 7.6); go(2); const p = v.position; still(new V(p.x - 7.5, 1.8, p.z + 7), new V(p.x, 2.4, p.z - 5))',
  bell: 'go(1); const v = pick(), m = above("church-bell", v, 33); go(1.1); const p = m.position; still(new V(p.x + 4, 2.4, p.z + 4), p.clone().setY(0.8))',
  spikes: 'go(1); const v = pick(); put("spike-strip", v.toWorld(0, 0.05, 12)); go(1.5); follow(v, 3.6, 0.9, 4.6)',
  mannequin: 'lob("mannequin", 0.5); go(1.5); const i = ctx.items.find((q) => q.def.id === "mannequin") ?? ctx.items[0]; still(i.position.clone().add(new V(-2.4, 1.6, 4)), i.position)',
  beach: 'lob("beach-ball"); go(2.6); const i = ctx.items.find((q) => q.def.id === "beach-ball"); still(i.position.clone().add(new V(-5, 2, 8)), i.position)',
  piano: 'go(1); const v = pick(); drop("piano", v, 0.9, 0.8, 6); go(0.42); follow(v, 3.8, 2.4, 6)',
  // Through the glass: stuck in front of the driver, beside him on the seat, thrown out again in the next crash, flat across the windscreen.
  stuck: 'go(1); const v = pick(); glass("toilet", v, 0.3); go(0.8); follow(v, 1.0, 1.6, 2.9, 0, 1.0, 0.2)',
  aboard: 'go(1); const v = pick(); game.drivers.riders.get(v)?.splice(0); glass("microwave", v, -0.4); go(1.6); follow(v, -0.4, 1.75, 2.3, -0.1, 0.8, 0)',
  flung: 'go(1); const v = pick(); glass("toilet", v, 0.2); go(1.2); game.traffic.deliver(ctx, v.position.x, v.position.z + v.dir * 17, v.dir).pilot = "none"; go(0.86); follow(v, 3, 2, 5, 0, 1, 1)',
  cardboard: 'go(1); const v = pick(); glass("cutout", v, 0); go(0.9); follow(v, 1.0, 1.7, 3.1, 0, 1.0, 0.2)',
  // The scramble for the money, a car in glue with its driver's shoes, a sheet over the windscreen, and who sat behind it when the paint came through.
  cash: 'game.reseed?.(5); lob("cash-bag", 0.5, 0, -0.3); go(13); const h = game.tricks.pellets.hoard.at; still(new V(h.x + 2.2, 3, h.z + 5), new V(h.x, 0.5, h.z))',
  glue: 'lob("glue-drum", 0.3, 0, -0.6); go(9); const p = game.tricks.slicks[0].at; still(new V(p.x + 3.8, 2.8, p.z + 6), new V(p.x, 0.5, p.z - 1))',
  sheet: 'go(1); const v = pick(); game.items.spawn(ctx, find("bedsheet"), v.position.clone().add(new V(0.15, 5.6, v.dir * v.speed * 1.12)), ctx.camera.quaternion.clone().identity(), new V(0, -3, 2 * v.dir), new V()); go(1.8); follow(v, 1.9, 1.8, 3.4, 0, 1.1, 0.2)',
  painted: 'go(1); const v = pick(); glass("paint-can", v, 0.3); go(0.7); follow(v, 2.3, 1.5, 1.2, 0.3, 0.95, 0.1)',
  // A shopping trolley that a car pushes along in front of it.
  dragged: 'go(1); const v = pick(); game.items.spawn(ctx, find("trolley"), v.position.clone().add(new V(0.25, 0.5, v.dir * (v.spec.length / 2 + v.speed * 0.35))), ctx.camera.quaternion.clone().identity(), new V(0, 0, 3 * v.dir), new V()); const dice = ctx.random; ctx.random = () => 0.4; go(0.45); ctx.random = dice; go(0.6); follow(v, 2.4, 0.8, v.spec.length / 2 + 2.4, 0, 0.45, v.spec.length / 2)',
  // His evening at home, scene by scene, then the same from the round before: `shop` is the page he buys from.
  desk: 'home("film", 4)', dive: 'home("bed", 1.4)', asleep: 'home("night", 0.6)', awake: 'home("night", 4)', doorstep: 'home("step", 3.2)', bicycle: 'home("leave", 2)', arrival: 'home("bridge", 3.4)',
  // The same with his trailer: what stands at the door, and the ride with a sofa on top of a piano.
  delivery: 'order(["trailer", "sofa", "gnome"], "step", 3.2)', trailer: 'order(["trailer", "sofa", "piano"], "leave", 2)', towing: 'order(["trailer", "sofa", "piano"], "bridge", 3.4)',
  // Everything he can buy for his streams, and what viewers send: the parcels, his desk, his wall, the bridge.
  mail: 'post("ducks", "slime", "cutout"); order(["gnome"], "step", 3.2)', studio: 'studio(); home("film", 1)', awards: 'studio(); home("bed", 0.3)', neon: 'studio(); home("night", 0.6)',
  camera: 'studio(); home("bridge", 3.2)', kit: 'studio(); home("bridge", 6); until(() => game.round.phase === "play"); const p = game.player.pos; still(new V(p.x - 1.6, p.y + 0.1, p.z + 2.2), new V(p.x + 1.4, p.y - 0.7, p.z))',
  // His livestream, best with PAGE=1 and W=1440 H=810: hello from the webcam, chat beside the store with an offer, an alarm in the night,
  // a vote, a dare, a clip, what they pay if he stays, no hands on the way home, somebody gives him away, and off the air.
  hello: 'air(); game.round.goHome(ctx, false); go(1.05)', 'chat-shop': 'air(); evening(); until(() => game.stream.deal); go(1)', alarm: 'air(); evening("night"); until(() => game.stream.sleep.alarms > 1); go(0.3)',
  vote: 'air(); rail(); until(() => game.stream.poll); go(6)', dare: 'air(); rail(); until(() => game.stream.dares.now); go(1)', clip: 'air(); mess(0.4, false); until(() => game.round.show.clock > 1.2); press("KeyC"); go(0.6)',
  stay: 'air(); mess(0.62); until(() => game.round.asked > 1)', hands: 'air(); mess(0.3); until(() => game.round.asked > 1); press("KeyB"); until(() => game.round.phase === "ride" && game.round.ride.t > 5.2); dispatchEvent(new PointerEvent("pointerdown", { button: 0 })); go(1.6)',
  leak: 'air(); drive(true); press("KeyW"); until(() => game.stream.canGoDark); go(1); game.pursuit.tip = () => {}; game.stream.wheel = () => ({ mph: 70, back: false, lost: 0.6 }); go(1)', dark: 'air(); drive(true); press("KeyW"); until(() => game.stream.canGoDark); go(3); game.stream.goDark(); go(2)',
  // Straight from the wheel, because a drive once left the road's bend behind and his room out of the picture.
  homecoming: 'drive(); press("KeyW"); go(20); home("night", 4)',
  // And things that keep going once they are down.
  jet: 'go(1); const v = pick(); const i = put("gas-cylinder", v.toWorld(-3, 0.2, 14)); ctx.events.emit("itemBroke", { item: i, point: i.position, velocity: i.velocity }); go(0.5); still(i.position.clone().add(new V(-3, 1.6, 5)), i.position)',
  blast: 'go(1); const v = pick(); const i = put("propane-tank", v.toWorld(1.8, 0.2, 9)); game.tricks.unruly.tanks.push({ item: i, age: 0, heat: 0, fuse: 0.3 }); go(0.72); still(new V(-15, 2.6, i.position.z + 13), i.position.clone().setY(1.6))',
  fireworks: 'go(1); const i = put("fireworks", new V(-7, 0.2, -22)); ctx.events.emit("itemBroke", { item: i, point: i.position, velocity: i.velocity }); let b = 0; ctx.events.on("rocketBurst", () => b++); until(() => b > 7); go(0.1); still(new V(-13.5, 2.6, i.position.z + 14), i.position.clone().setY(3))',
  smoke: 'lob("smoke-canister"); go(7); const i = ctx.items.find((q) => q.def.id === "smoke-canister"); still(new V(-13.5, 5, i.position.z + 26), i.position.clone().setY(1))',
  bees: 'go(1); const v = pick(); drop("beehive", v, 0.9); go(1.4); follow(v, 2.0, 1.6, 3.4)',
  beesOut: 'go(1); const v = pick(); drop("beehive", v, 0.9); const mad = () => [...game.drivers.everyone()].find((p) => p.act === "blaze" && p.state === "foot"); until(() => mad() && mad().position.distanceTo(game.tricks.swarms[0].at) < 1.7); go(0.5); watch(mad(), 1.2, 1.7, 2.4)',
  // A minute of throwing everything at the road: looks for blow-ups.
  soak: 'for (let i = 0; i < 60; i++) { game.player.select(i % game.catalog.length); game.player.yaw = Math.sin(i) * 0.35; game.player.pitch = -0.35 - (i % 5) * 0.08; ctx.camera.rotation.set(game.player.pitch, game.player.yaw, 0, "YXZ"); ctx.camera.updateMatrixWorld(); game.player.throw(ctx, 0.6 + (i % 4) * 0.13); go(1); }',
  wall: 'go(1); const v = pick(); go(0.2); v.place(-10, v.position.z, 0.9, 27); go(1.2); follow(v, 3.6, 2.2, 4.6)',
};
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.jpg': 'image/jpeg', '.webp': 'image/webp' };
const dist = resolve('dist');
const server = createServer(async (q, r) => {
  const p = join(dist, new URL(q.url, 'http://x').pathname.replace(/\/$/, '/index.html'));
  try { if (!p.startsWith(dist)) throw 0; const b = await readFile(p); r.writeHead(200, { 'content-type': TYPES[extname(p)] ?? 'application/octet-stream' }).end(b); }
  catch { r.writeHead(404).end(); }
}).listen(0);
await new Promise((r) => server.once('listening', r));
await mkdir(out, { recursive: true });
/** Runs in the page before the game. */
const strict = () => {
  const P = WebGL2RenderingContext.prototype, source = P.shaderSource, each = (n, f) => `return ${n}(${[...'xyzw'].slice(0, +n[3]).map(f).join(', ')});`;
  let d = `
    float hhOpen(bool b, float v) { return b ? uintBitsToFloat(0x7fc00000u) : v; }
    float hhPow(float x, float y) { return hhOpen(x < 0. || x == 0. && y <= 0., pow(x, y)); }
    float hhStep(float a, float b, float x) { return hhOpen(a == b, smoothstep(a, b, x)); }
    float hhAtan(float y, float x) { return hhOpen(x == 0. && y == 0., atan(y, x)); }
    float hhAtan(float y) { return atan(y); }\n`;
  for (const n of ['vec2', 'vec3', 'vec4']) d += `
    ${n} hhPow(${n} x, ${n} y) { ${each(n, (c) => `hhPow(x.${c}, y.${c})`)} }
    ${n} hhStep(${n} a, ${n} b, ${n} x) { ${each(n, (c) => `hhStep(a.${c}, b.${c}, x.${c})`)} }
    ${n} hhStep(float a, float b, ${n} x) { return hhStep(${n}(a), ${n}(b), x); }\n`;
  d += '#define pow hhPow\n#define smoothstep hhStep\n#define atan hhAtan\n';
  P.shaderSource = function (shader, text) {
    const at = 'precision highp float;';
    source.call(this, shader, text.replace(at, () => at + d).replaceAll('if (hhBroken(gl_FragColor))', 'if (false)').replaceAll('gl_FragColor.rgb = clamp(gl_FragColor.rgb, vec3(0.), vec3(90.));', ''));
  };
};
const browser = await chromium.launch({
  executablePath: process.env.CHROME, channel: process.env.CHROME ? undefined : 'chrome',
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
let failed = false;
for (const name of want.length ? want : ['view']) {
  const page = await browser.newPage({ viewport: { width: W, height: HGT } });
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !/GPU stall|swiftshader/i.test(m.text())) { console.log(name, m.type(), m.text().slice(0, 1500)); if (m.type() === 'error' && !/favicon|404/.test(m.text())) failed = true; } });
  page.on('pageerror', (e) => { failed = true; console.log(name, 'pageerror', e.message); });
  if (process.env.STRICT) await page.addInitScript(strict);
  await page.goto(`http://localhost:${server.address().port}/?manual${/\b(home|order|mess|evening|rail|goHome)\(/.test(SCENES[name] ?? name) ? '&rounds&shop' : ''}&seed=${process.env.SEED ?? 7}${process.env.LEVEL ? `&level=${process.env.LEVEL}` : '&pr=1&shadow=2048'}${process.env.WEATHER ? `&weather=${process.env.WEATHER}` : ''}`);
  await page.waitForFunction(() => window.game && (window.game.round.home || !location.search.includes('shop')), null, { timeout: 120000 });
  const res = await page.evaluate(async (code) => {
    const { game } = window, { ctx } = game;
    let cam = null, sim = 0, frames = 0;
    // Every shader has to be there before the game starts. One that comes later freezes it.
    const ready = new Set(ctx.renderer.info.programs.map((p) => p.id));
    const go = (s) => { for (let t = 0; t < s; t += 1 / 60) { game.frame(1 / 60, false); sim += game.simMs; frames++; } };
    const pick = () => { while (true) { const v = ctx.vehicles.find((c) => c.dir > 0 && c.position.z > -60 && c.position.z < -35 && !c.crashed); if (v) return v; go(0.1); } };
    const V = ctx.camera.position.constructor;
    const follow = (v, x, y, z, tx = 0, ty = 0.7, tz = 0.4) => { cam = () => { const l = v.toWorld(tx, ty, tz); ctx.camera.position.copy(v.position).add(new V(x, y, z).applyMatrix4(v.matrix.clone().setPosition(0, 0, 0))); ctx.camera.position.y = Math.max(0.4, ctx.camera.position.y); ctx.camera.lookAt(l); ctx.camera.children.forEach((c) => (c.visible = false)); }; };
    const drop = (id, v, ahead, t = 0.3, down = 4) => {
      const def = game.catalog.find((d) => d.id === id), p = v.toWorld(0.2, 0, ahead).addScaledVector(v.velocity, t);
      p.y = 1.3 + down * t + 4.9 * t * t; const item = game.items.spawn(ctx, def, p, ctx.camera.quaternion.clone().identity(), new V(0, -down, 0), new V(1, 2, 0));
      ctx.events.emit('itemThrown', { item }); go(t);
    };
    /** Lets a thing fall from six metres up, `ahead` metres in front of a car. */
    const above = (id, v, ahead) => {
      const p = v.position.clone(); p.y = 6; p.z += v.dir * ahead;
      const item = game.items.spawn(ctx, find(id), p, ctx.camera.quaternion.clone().identity(), new V(0, 0.5, -8 * v.dir), new V(2, 1, 0));
      ctx.events.emit('itemThrown', { item }); return item;
    };
    /** Something tied to the bridge comes down in front of a car that is `away` metres off. */
    const dangle = (id, away, y) => {
      go(1); const v = pick(); v.pilot = 'none'; v.controls.throttle = 0.3; until(() => v.position.z > -away);
      const item = game.items.spawn(ctx, find(id), new V(v.position.x, y, -5.7), ctx.camera.quaternion.clone().identity(), new V(0, y > 2 ? -1 : 0, 0), new V());
      ctx.events.emit('itemThrown', { item }); until(() => (y > 2 ? item.aboard : v.crashed) || v.position.z > 30); return v;
    };
    /** Throws a thing at a windscreen, `x` metres to the left of its middle. */
    const glass = (id, v, x) => {
      const s = v.spec, t = 0.3, p = v.toWorld(x, (s.cowlY + s.height) / 2 + 7 * t, (s.cowl + s.roofFront) / 2 + (v.speed + 4) * t);
      const item = game.items.spawn(ctx, find(id), p, ctx.camera.quaternion.clone().identity(), new V(0, 4.9 * t - 7, -4 * v.dir), new V(1.2, 0.6, 0.5));
      ctx.events.emit('itemThrown', { item }); go(t);
    };
    const still = (at, look) => { cam = () => { ctx.camera.position.copy(at); ctx.camera.lookAt(look); ctx.camera.children.forEach((c) => (c.visible = false)); }; };
    const bomb = (ahead = 0.9) => { go(1); const v = pick(); drop('molotov', v, ahead, 0.3, 6); return v; };
    const find = (id) => game.catalog.find((d) => d.id === id);
    /** Lays a thing on the road. */
    const put = (id, at, turn = 0) => { const i = game.items.spawn(ctx, find(id), at, ctx.camera.quaternion.clone().setFromAxisAngle(new V(0, 1, 0), turn), new V(), new V()); i.airborne = false; ctx.events.emit('itemThrown', { item: i }); return i; };
    /** Throws a thing the way the player does, `power` 0 to 1, down at the lanes that come towards the bridge. */
    const lob = (id, power = 0.55, yaw = 0.3, pitch = -0.5) => {
      go(2); const p = game.player; p.select(game.catalog.findIndex((d) => d.id === id)); p.yaw = yaw; p.pitch = pitch;
      ctx.camera.rotation.set(pitch, yaw, 0, 'YXZ'); ctx.camera.updateMatrixWorld(); p.throw(ctx, power);
    };
    const torch = () => {
      go(0.5); const v = pick(); v.pilot = 'player'; for (const w of [1, 2, 3]) game.traffic.closed.add(w);
      for (const c of ctx.vehicles) if (c !== v && c.dir > 0) c.place(c.position.x, c.position.z + 400, 0, 25);
      v.place(-9, -30, 0, 0); v.controls.throttle = 0; v.controls.brake = 1; go(0.2);
      game.drivers.oust(ctx, v); const p = game.drivers.driverOf(v); go(0.3); p.ignite(ctx); return p;
    };
    const watch = (p, x, y, z) => { const c = p.position.clone(); still(new V(c.x + (c.x < -6 ? x : -x), y, c.z + z), new V(c.x, p.state === 'douse' ? 0.3 : 0.95, c.z)); };
    const patrol = () => { const o = pick(), v = new o.constructor(game.police, game.police.colors[0]); v.police = { lights: true, siren: 1 }; v.dir = 1; v.lane = 1; v.place(o.position.x - 3.7 * (o.lane === 2 ? -1 : 1), o.position.z, 0, 28); game.traffic.add(ctx, v); return v; };
    /** One of the big ones, by what it is made of ('semi', 'coach', 'motorhome', 'boat', 'camper'), in place of the traffic near the bridge. */
    const haul = (id, z = -40, speed = 25, lane = 1, plate = 0, x = 0) => {
      const h = game.hauls.find((q) => q.units.some((s) => s.id === id));
      for (const v of [...ctx.vehicles]) if (v.slot >= 0 && v.dir > 0 && Math.abs(v.position.z - z) < 60) game.traffic.remove(ctx, v);
      const v = game.traffic.haul(ctx, h.units, x || -(1.6 + 3.7 * (lane + 0.5)), z, 1, speed, lane); for (let t = v; t; t = t.tows) { t.plate = plate; t.dirt = 0.1; } return v;
    };
    const chase = () => {
      go(1); const q = pick(); q.pilot = 'player'; q.place(q.position.x, -320, 0, 36); game.pursuit.start(ctx, q);
      const step = game.traffic.preStep.bind(game.traffic);
      game.traffic.preStep = (c, dt) => { q.controls.throttle = 0.25; q.controls.steer = 0; q.controls.brake = 0; game.pursuit.preStep(c, dt); step(c, dt); };
      const o = game.pursuit.officers[0].car; o.place(q.position.x - 1.2, -329, 0, 38); return q;
    };
    const splash = (v) => { const p = v.toWorld(0.15, 1.25, 4); const i = game.items.spawn(ctx, game.loot.find((d) => d.id === 'cake'), p, ctx.camera.quaternion.clone().identity(), v.velocity.clone().add(new V(0, 0.6, -15)), new V(1, 2, 0)); ctx.events.emit('itemThrown', { item: i }); };
    const throwNear = (v) => { const item = game.items.spawn(ctx, game.catalog.find((d) => d.id === 'bowling-ball'), v.position.clone().add(new V(0, 6, 5)), ctx.camera.quaternion.clone().identity(), v.velocity.clone(), new V()); ctx.events.emit('itemThrown', { item }); };
    const until = (f) => { for (let i = 0; i < 7200 && !f(); i++) go(1 / 60); };
    /** The opening film up to `s` seconds into one of its parts, at the camera of the game. */
    const home = (part, s) => { game.round.goHome(ctx, true); const h = game.round.home; for (let i = 0; i < 3000 && (h.now !== part || h.t < s); i++) { if (h.now !== part) h.skip(ctx); go(1 / 60); } };
    /** The same after an ordinary round, when he has just bought these things. */
    const order = (ids, part, s) => {
      const h = game.round.home, { bank } = game.shop, list = ids.map((id) => ({ id, count: 1 }));
      bank.settle(0, 5000, false); game.round.goHome(ctx, false);
      if (part === 'sit') return;
      until(() => { if (h.now === 'sit') h.skip(ctx); return h.shopping; });
      if (!bank.buy(list)) throw new Error('he cannot buy that'); h.host.shop.onDone(list);
      for (let i = 0; i < 3000 && (h.now !== part || h.t < s); i++) { if (h.now !== part) h.skip(ctx); go(1 / 60); }
    };
    const studio = () => { game.shop.bank.settle(0, 5000, false); game.shop.bank.buy(['ring-light', 'bike-camera', 'neon-sign', 'bridge-camera'].map((id) => ({ id, count: 1 }))); game.stream.channel.put({ followers: 240000 }); };
    const post = (...ids) => ids.forEach((id, i) => game.shop.bank.post({ id, count: 1, from: ['ducklord9000', 'tina_from_payroll', 'uncle_brake'][i % 3], note: ['one of them is not a duck', 'still warm', 'now you can be in two places at once'][i % 3] }));
    /** He is live, with so many followers after a few days, and what chat says and wants is on the page. */
    const air = (followers = 2600) => {
      const s = game.stream; s.channel.put({ followers, days: 4 }); s.enabled = true;
      if (game.round.home) game.round.home.onShopping = (on) => document.body.classList.toggle('shopping', on);
    };
    /** An ordinary evening up to the store, or on to one of the parts after it. */
    const evening = (part) => { if (part) { order(['gnome'], part, 0); return; } game.shop.bank.settle(0, 300, false); game.round.goHome(ctx, false); until(() => game.round.home.shopping); };
    /** At the rail, with his things. */
    const rail = () => { game.round.home.park(); go(1); };
    const hit = () => { game.round.enabled = true; go(2.5); drop('washing-machine', pick(), 0.9, 1.1, 0); go(5); game.round.aftermath(ctx); };
    /** The same with his bike on the bridge, and so much on the heat meter. The replay is skipped. */
    const mess = (level, skip = true) => { const r = game.round; r.home.park(); go(2.5); drop('washing-machine', pick(), 0.9, 1.1, 0); go(5); r.heat.add(level - r.heat.level); go(1 / 60); if (r.phase === 'play') { if (level >= 1) until(() => r.heat.here); if (r.phase === 'play') r.aftermath(ctx); } r.skipAsked = skip; };
    const drive = (pursued = false) => { game.round.enabled = true; game.round.fate = pursued; go(2); game.round.takeWheel(ctx); };
    const press = (...codes) => { for (const code of codes) dispatchEvent(new KeyboardEvent('keydown', { code })); };
    const lift = (...codes) => { for (const code of codes) dispatchEvent(new KeyboardEvent('keyup', { code })); };
    await eval(`(async () => { ${code} })()`);
    if (!game.round.away) game.effects.render(ctx, 0);
    cam?.(); ctx.camera.updateMatrixWorld();
    if (cam) game.drivers.render(ctx, 0); // people out of sight of the last camera were left out
    game.gfx.draw();
    if (game.stream.enabled) window.overlay.update(1e9);
    const url = document.getElementById('view').toDataURL('image/jpeg', 0.92);
    // Pixels of the scene, before the finishing effects, that hold no real number.
    const { main } = game.gfx.post, gl = ctx.renderer.getContext(), px = new Float32Array(main.width * main.height * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, ctx.renderer.properties.get(main).__webglFramebuffer);
    gl.readPixels(0, 0, main.width, main.height, gl.RGBA, gl.FLOAT, px);
    const broken = px.reduce((n, v) => n + !(Math.abs(v) < 4000), 0);
    const late = ctx.renderer.info.programs.filter((p) => !ready.has(p.id)).map((p) => `${p.type} ${p.cacheKey.split(',').slice(-3).join(',').slice(0, 60)}`);
    const soft = ctx.vehicles.filter((v) => !v.driven).length;
    return { url, broken, late, cars: ctx.vehicles.length, soft, crashed: ctx.vehicles.filter((v) => v.crashed).length, simMs: +(sim / frames).toFixed(2), calls: ctx.renderer.info.render.calls, tris: ctx.renderer.info.render.triangles, bad: ctx.vehicles.filter((v) => !Number.isFinite(v.position.x)).length };
  }, SCENES[name] ?? name);
  let shot = Buffer.from(res.url.split(',')[1], 'base64');
  if (process.env.PAGE) {
    // The canvas does not keep its picture, so a copy lies in its place.
    await page.evaluate(async (url) => { const v = document.getElementById('view'), i = new Image(); i.src = url; await i.decode(); i.style.cssText = 'position:fixed;inset:0;width:100%;height:100%'; v.replaceWith(i); }, res.url);
    shot = await page.screenshot({ type: 'jpeg', quality: 92 });
  }
  await writeFile(join(out, (SCENES[name] ? name : 'custom') + '.jpg'), shot);
  delete res.url; console.log(name, JSON.stringify(res));
  if (res.bad || res.broken || res.late.length) failed = true;
  await page.close();
}
await browser.close(); server.close();
process.exit(failed ? 1 : 0);
