import {
  BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, Color, CylinderGeometry, DirectionalLight, Group, HemisphereLight, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, Object3D, Path,
  PlaneGeometry, PMREMGenerator, PointLight, RepeatWrapping, Scene, ShaderMaterial, Shape, ShapeGeometry, SpotLight, SRGBColorSpace, Vector3,
  type IUniform, type Material, type WebGLRenderer, type WebGLRenderTarget,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Surface } from '../graphics/surfaces';
import { worldMaterial } from '../world/materials';
import { drape, type Lump } from './blanket';
import { ChatScreen, type Channel } from './chat';
import { award, AWARDS, boomMic, neonSign, ringLight, tower, webcam } from './gear';
import type { Things } from './things';

/** The room hangs high over the bridge in numbers of its own, so nothing of the road's light and shade reaches it. */
export const FLOOR = 20;
/** Walls of the room: x from the shelf to the head of the bed, z from the window to the side the camera looks in from. */
export const ROOM = { x0: -2.2, x1: 3, z0: -1.9, z1: 2.7, high: 2.55 };
/** The glass of the monitor: its middle, and its size. He sits in front of it and looks toward -z. */
export const SCREEN = { x: -0.9, y: 1.115, z: -1.47, w: 0.64, h: 0.36 };
/** Where he sits, and where the hand on the mouse belongs. */
export const SEAT = { x: -0.9, z: -0.56 }, MOUSE = { x: -0.5, z: -1.06 };
/** Top of the mattress, and its middle. The head of the bed is at the +x wall. */
export const BED = { x: 1.94, y: 0.47, z: -1.1 };
/** Where his second screen stands, and how far it is turned to him. */
const CHAT = { x: -0.36, z: -1.45, turn: -0.42 };
const WINDOW = { x0: 1.05, x1: 2.25, y0: 1.1, y1: 2.15 };

const plain = (color: number, roughness = 0.7, metalness = 0) => new MeshStandardMaterial({ color, roughness, metalness });
const box = (w: number, h: number, d: number, x: number, y: number, z: number) => new BoxGeometry(w, h, d).translate(x, y, z);
const merged = (parts: BufferGeometry[]) => mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)))!;

/** What is seen through the window: moon and stars, then dawn. `uDay` runs from 0 to 1. `uGrey` is a sky full of clouds, `uWhite` snow on the hills. */
const outside = () => new ShaderMaterial({
  toneMapped: false, uniforms: { uDay: { value: 0 }, uGrey: { value: 0 }, uWhite: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
  fragmentShader: /* glsl */ `varying vec2 vUv; uniform float uDay, uGrey, uWhite;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      float y = vUv.y, hill = .16 + .05 * sin(vUv.x * 9.) + .03 * sin(vUv.x * 23. + 1.), tree = hill + .04 * hash(vec2(floor(vUv.x * 60.), 1.));
      vec3 night = mix(vec3(.012, .018, .04), vec3(.003, .005, .015), y);
      vec2 g = vUv * vec2(60., 40.), f = fract(g) - .5; float star = step(.94, hash(floor(g))) * max(0., 1. - length(f) * 7.);
      night += star * .5;
      vec2 m = (vUv - vec2(.62 + uDay * .9, .66 - uDay * .5)) * vec2(1.5, 1.); float r = length(m);
      night += vec3(.9, .92, 1.) * 1.6 * (1. - smoothstep(.05, .056, r)) * (.8 + .2 * hash(floor(vUv * 70.))) + vec3(.10, .13, .2) * exp(-r * 9.);
      vec3 red = mix(vec3(2.4, .9, .35), vec3(.35, .4, .75), smoothstep(.1, .8, y)), day = mix(vec3(.95, .92, .84), vec3(.26, .50, 1.), y);
      vec3 c = mix(mix(night, red, smoothstep(.25, .6, uDay)), day, smoothstep(.6, 1., uDay));
      c = mix(c, mix(vec3(.022, .024, .032), vec3(.62, .66, .72) * (.85 + .3 * y), smoothstep(.25, 1., uDay)), uGrey);
      c = mix(mix(vec3(.002, .003, .004), mix(vec3(.10, .13, .07) * (1. - .4 * uGrey), vec3(.5, .53, .58), uWhite), smoothstep(.5, 1., uDay)), c, smoothstep(tree - .004, tree + .004, y));
      gl_FragColor = vec4(c, 1.);
    }`,
});

/** His bedroom: a desk with a glowing screen, a gothic bed, a window. A scene of its own, lit by its own lamps. */
export class Room {
  readonly scene = new Scene();
  /** Everything stands in here, with the floor at 0. */
  readonly group = new Group();
  /** The picture on the monitor, 1024 x 576. */
  readonly canvas = document.createElement('canvas');
  private readonly page = new CanvasTexture(this.canvas);
  private readonly sky = outside();
  private readonly sun = new DirectionalLight(0xffffff, 0);
  private readonly bulb = new SpotLight(0xffb066, 0, 6, 0.85, 0.6, 1.6);
  private readonly shine = new PointLight(0x9fc4ff, 0, 7, 1.4);
  /** What walls and ceiling throw back. */
  private readonly fill = new HemisphereLight(0xffffff, 0x3a2a20, 0);
  /** The ring light, when he has one. Without it the lamp stays in place, dark: a lamp less would need new shaders. */
  private readonly soft = new PointLight(0xffe6c8, 0, 5, 1.6);
  private readonly ring = ringLight(1.52); private readonly neon = neonSign();
  private readonly awards = AWARDS.map((_, i) => award(i));
  private readonly chat = new ChatScreen();
  private readonly second: MeshStandardMaterial;
  private readonly glass: MeshStandardMaterial;
  private readonly hot = new MeshStandardMaterial({ color: 0x000000, emissive: 0xffb470, emissiveIntensity: 0 });
  private readonly hands: Object3D[] = [];
  private readonly sheet: Mesh<BufferGeometry, Material>;
  private env: { night: WebGLRenderTarget; day: WebGLRenderTarget } | null = null;
  /** How far the night is over, 0..1, whether the desk lamp is on, and how bright the screen is. */
  day = 0; lamp = 1; screen = 1;
  /** Time on the alarm clock, hours. */
  hour = 23.2;
  /** Clouds and snow outside, 0..1. */
  grey = 0; white = 0;

  constructor(things: Things, surf: Record<'wallpaper' | 'floor' | 'damask', Surface>) {
    this.canvas.width = 1024; this.canvas.height = 576;
    this.page.colorSpace = SRGBColorSpace; this.page.anisotropy = 4;
    this.group.position.y = FLOOR;
    this.scene.add(this.group);
    const g = this.group, { x0, x1, z0, z1, high } = ROOM, put = (geo: BufferGeometry, m: Material, shadow = true) => {
      const o = new Mesh(geo, m); o.castShadow = shadow; o.receiveShadow = true; g.add(o); return o;
    };

    // The shell. Every wall faces inward only, so the camera may stand behind one.
    const paper = worldMaterial('home-paper', { a: surf.wallpaper }, /* glsl */ `
      s = hhTake(aC, aN, uv / 2.5); float up = p.y - ${FLOOR}.;
      // Bottle green paper with a faded damask figure above a dark wainscot.
      vec2 q = vec2(uv.x / .34, uv.y / .46), c = fract(vec2(q.x, q.y + .5 * floor(q.x))) - .5; c.x = abs(c.x);
      float leaf = length(c * vec2(1.5, 1.) - vec2(.14, .06)) - .13, bud = length(c * vec2(1.3, .8) - vec2(0., -.17)) - .09, stem = abs(length(c - vec2(.2, -.1)) - .2) - .012;
      float fig = 1. - smoothstep(0., max(.012, hhPx * 4.), min(min(leaf, bud), stem)), old = dot(s.c, vec3(.4)) * 2.6;
      s.c = mix(vec3(.030, .062, .050), vec3(.135, .115, .052), fig * .75) * (.55 + old * .85); s.r = .78 - .12 * fig;
      `, 'none', { gloss: true, bump: 0.5 });
    const boards = worldMaterial('home-floor', { a: surf.floor }, 's = hhTake(aC, aN, uv / 2.0); s.c *= .62; s.r = clamp(s.r * .9 + .06, .2, 1.);', 'none', { gloss: true });
    const wood = worldMaterial('home-wood', { a: surf.floor }, 's = hhTake(aC, aN, uv.yx / vec2(1.7, 1.3)); s.c *= vec3(.20, .17, .16); s.r = .42; s.n *= .6;', 'none', { gloss: true });
    put(new PlaneGeometry(x1 - x0, z1 - z0).rotateX(-Math.PI / 2).translate((x0 + x1) / 2, 0, (z0 + z1) / 2), boards, false);
    put(new PlaneGeometry(x1 - x0, z1 - z0).rotateX(Math.PI / 2).translate((x0 + x1) / 2, high, (z0 + z1) / 2), plain(0x8d8272, 0.95), false);
    const back = new Shape(); back.moveTo(x0, 0); back.lineTo(x1, 0); back.lineTo(x1, high); back.lineTo(x0, high); back.closePath();
    const w = WINDOW, hole = new Path(); hole.moveTo(w.x0, w.y0); hole.lineTo(w.x0, w.y1); hole.lineTo(w.x1, w.y1); hole.lineTo(w.x1, w.y0); hole.closePath(); back.holes.push(hole);
    put(new ShapeGeometry(back).translate(0, 0, z0), paper);
    put(new PlaneGeometry(z1 - z0, high).rotateY(Math.PI / 2).translate(x0, high / 2, (z0 + z1) / 2), paper, false);
    put(new PlaneGeometry(z1 - z0, high).rotateY(-Math.PI / 2).translate(x1, high / 2, (z0 + z1) / 2), paper, false);
    put(new PlaneGeometry(x1 - x0, high).rotateY(Math.PI).translate((x0 + x1) / 2, high / 2, z1), paper, false);
    // A thick wall behind the paper, or light leaks in at the edges of its shadow.
    for (const [a, b, c, d] of [[x0, w.x0, 0, high], [w.x1, x1, 0, high], [w.x0, w.x1, 0, w.y0], [w.x0, w.x1, w.y1, high]]) put(box(b - a, d - c, 0.2, (a + b) / 2, (c + d) / 2, z0 - 0.11), plain(0x333333));
    // Wainscot, skirting, the rail over it, and the window's frame and bars.
    const mx = (w.x0 + w.x1) / 2, my = (w.y0 + w.y1) / 2, ww = w.x1 - w.x0, wh = w.y1 - w.y0, trim: BufferGeometry[] = [];
    for (const [a, b, at, turn] of [[x0, x1, z0, 0], [z0, z1, x0, 1], [z0, z1, x1, -1]] as const) {
      const wide = b - a, piece = (geo: BufferGeometry) => { if (turn) geo.rotateY((turn * Math.PI) / 2).translate(at, 0, (a + b) / 2); else geo.translate((a + b) / 2, 0, at); trim.push(geo); };
      piece(box(wide, 0.86, 0.014, 0, 0.43, 0.007)); piece(box(wide, 0.13, 0.022, 0, 0.065, 0.022)); piece(box(wide, 0.045, 0.03, 0, 0.875, 0.02));
      const n = Math.round(wide / 0.5);
      for (let i = 0; i <= n; i++) piece(box(0.07, 0.7, 0.012, -wide / 2 + (i / n) * (wide - 0.07) + 0.035, 0.49, 0.018));
    }
    trim.push(box(ww + 0.16, 0.08, 0.05, mx, w.y1 + 0.04, z0 + 0.02), box(ww + 0.22, 0.05, 0.11, mx, w.y0 - 0.025, z0 + 0.04));
    for (const s of [-1, 1]) trim.push(box(0.08, wh, 0.05, mx + s * (ww / 2 + 0.04), my, z0 + 0.02));
    trim.push(box(0.035, wh, 0.03, mx, my, z0 - 0.02), box(ww, 0.035, 0.03, mx, my + 0.12, z0 - 0.02));
    put(merged(trim), wood);
    const view = new Mesh(new PlaneGeometry(5, 3.4).translate(mx, my + 0.4, z0 - 1.6), this.sky); g.add(view);
    // Heavy curtains.
    const cloth = worldMaterial('home-damask', { a: surf.damask }, 's = hhTake(aC, aN, uv / .28); s.c = vec3(.125, .055, .012) * (.75 + 3. * abs(s.n.x)); s.r = .8;', 'none', { gloss: true, bump: 0.7 });
    for (const s of [-1, 1]) {
      const c = new PlaneGeometry(0.42, 1.95, 40, 6), a = c.attributes.position as BufferAttribute;
      for (let i = 0; i < a.count; i++) { const u = a.getX(i) / 0.42, v = 0.5 - a.getY(i) / 1.95; a.setXYZ(i, a.getX(i) * (0.85 + 0.25 * v) + s * 0.02 * v, a.getY(i), 0.035 * Math.sin(u * 34 + Math.sin(v * 3)) * (0.6 + 0.4 * v)); }
      c.computeVertexNormals();
      put(c.translate(mx + s * (ww / 2 + 0.14), 1.33, z0 + 0.1), Object.assign(cloth, { side: 2 }));
    }
    put(new CylinderGeometry(0.014, 0.014, ww + 1.0, 10).rotateZ(Math.PI / 2).translate(mx, 2.32, z0 + 0.1), plain(0x6d5a2c, 0.35, 0.9));

    // Desk, chair and computer.
    things.put('desk', g, SCREEN.x, 0, -1.4); things.put('chair', g, SEAT.x, 0, SEAT.z + 0.06, Math.PI);
    const black = plain(0x0b0c0e, 0.45), top = 0.79;
    put(merged([
      box(SCREEN.w + 0.03, SCREEN.h + 0.03, 0.022, SCREEN.x, SCREEN.y, SCREEN.z - 0.013), box(0.3, 0.2, 0.03, SCREEN.x, SCREEN.y, SCREEN.z - 0.035),
      box(0.05, 0.32, 0.02, SCREEN.x, top + 0.17, SCREEN.z - 0.055), box(0.24, 0.012, 0.18, SCREEN.x, top + 0.006, SCREEN.z - 0.03),
    ]), black);
    this.glass = new MeshPhysicalMaterial({ color: 0x050506, roughness: 0.6, specularIntensity: 0.15, emissive: 0xffffff, emissiveMap: this.page });
    const pane = put(new PlaneGeometry(SCREEN.w, SCREEN.h).translate(SCREEN.x, SCREEN.y, SCREEN.z), this.glass, false); pane.receiveShadow = false;
    const keys: BufferGeometry[] = [], kx = SCREEN.x - 0.05, kz = -1.12;
    for (let r = 0; r < 5; r++) for (let i = 0; i < 15; i++) {
      if (r === 4 && i > 3 && i < 10) { if (i === 4) keys.push(box(0.11, 0.009, 0.016, kx - 0.025, top + 0.019 + r * -0.0005, kz + (r - 2) * 0.0195)); continue; }
      keys.push(box(0.0165, 0.009, 0.0165, kx + (i - 7) * 0.0195 + (r % 2) * 0.004, top + 0.0195, kz + (r - 2) * 0.0195));
    }
    put(box(0.325, 0.014, 0.12, kx, top + 0.007, kz), black); put(merged(keys), plain(0x1d1f23, 0.6));
    const mouse = new CylinderGeometry(0.031, 0.034, 0.03, 20).scale(1, 1, 1.75); this.mouse = put(mouse, black); this.point(0, 0);
    put(box(0.27, 0.003, 0.24, MOUSE.x, top + 0.0015, MOUSE.z), plain(0x24262b, 0.95));
    things.put('lamp', g, -1.72, top + 0.09, -1.5, 0.95); things.put('cactus', g, -0.02, top, -1.66);
    // Two cans, a mug, and notes for tomorrow.
    const can = (x: number, z: number, c: number) => { put(new CylinderGeometry(0.033, 0.033, 0.12, 20).translate(x, top + 0.06, z), plain(c, 0.3, 0.6)); put(new CylinderGeometry(0.026, 0.033, 0.006, 20).translate(x, top + 0.123, z), plain(0xb9bcc0, 0.3, 0.9)); };
    can(0.0, -1.3, 0x1f7a3d); can(-0.075, -1.19, 0x1f7a3d);
    for (const [x, z, t, w] of [[-1.42, -1.13, 0.2, 1], [-1.36, -1.17, -0.12, 0]] as const) {
      const p = put(new PlaneGeometry(0.21, 0.297).rotateX(-Math.PI / 2), new MeshStandardMaterial({ map: w ? plot() : notes(), roughness: 0.9 }), false); p.position.set(x, top + 0.003 + w * 0.002, z); p.rotation.y = t;
    }

    // What he streams with: a camera on the screen, a microphone, his chat on a second screen, and what he has bought since.
    const stand = (o: Object3D, x: number, y: number, z: number, turn = 0) => { o.position.set(x, y, z); o.rotation.y = turn; o.traverse((m) => { if (m instanceof Mesh) m.receiveShadow = true; }); g.add(o); return o; };
    stand(webcam(), SCREEN.x, SCREEN.y + SCREEN.h / 2 + 0.022, SCREEN.z - 0.012);
    stand(boomMic([-1.66, top + 0.05, -1.02], [-1.56, 1.36, -1.2], [-1.24, 1.21, -1.02], [-0.98, 1.2, -0.78]), 0, 0, 0);
    this.second = new MeshPhysicalMaterial({ color: 0x050506, roughness: 0.6, specularIntensity: 0.15, emissive: 0xffffff, emissiveMap: this.chat.map });
    const side = stand(new Group(), CHAT.x, top, CHAT.z, CHAT.turn), sw = 0.29, sh = (sw * 640) / 360, sy = 0.07 + sh / 2;
    for (const [geo, m] of [[merged([box(sw + 0.022, sh + 0.022, 0.02, 0, sy, -0.012), box(0.05, 0.3, 0.02, 0, 0.17, -0.045), box(0.2, 0.012, 0.16, 0, 0.006, -0.03)]), black], [new PlaneGeometry(sw, sh).translate(0, sy, 0), this.second]] as const) { const o = new Mesh(geo, m); o.castShadow = m === black; side.add(o); }
    stand(tower(), 0.47, 0, -1.58, -0.25); stand(this.ring, 0.2, 0, -1.5, -0.62); stand(this.neon, 0.2, 2.24, z0 + 0.012);
    this.awards.forEach((a, i) => stand(a, 0.555, 2.02 - i * 0.275, z0 + 0.012));
    this.soft.position.set(0.12, 1.52, -1.38); g.add(this.soft);
    this.equip(() => false, 0);

    // Around it.
    things.put('bed', g, BED.x, 0, BED.z, -Math.PI / 2);
    things.put('nightstand', g, 2.7, 0, -0.1, -Math.PI / 2);
    const clock = things.put('clock', g, 2.62, 0.7, -0.02, -0.75);
    if (clock) {
      // The recording of its glass is black: a face and hands behind it.
      const face = new Mesh(new PlaneGeometry(0.1, 0.1), new MeshStandardMaterial({ map: dial(), roughness: 0.6, alphaTest: 0.5 })); face.position.set(0, 0.062, 0.046); clock.add(face);
      for (const [l, w, c] of [[0.024, 0.0045, 0x111111], [0.036, 0.003, 0x111111]] as const) { const h = new Mesh(new PlaneGeometry(w, l).translate(0, l / 2 - 0.004, 0), plain(c, 0.5)); h.position.set(0, 0.062, 0.047 + w * 0.1); clock.add(h); this.hands.push(h); }
    }
    const shelf = things.put('shelf', g, -1.93, 0, 0.55, Math.PI / 2);
    if (shelf) { things.put('books', g, -1.9, 1.02, 0.95, Math.PI / 2); things.put('boombox', g, -1.88, 1.36, 0.5, Math.PI / 2); }
    things.put('bag', g, -1.6, 0, 1.55, 0.6); things.put('pillows', g, 2.5, 0, 0.75, -1.9);
    things.put('darts', g, -1.75, 1.72, z0 + 0.012);
    const poster = (m: CanvasTexture, x: number, y: number, w: number, h: number, tilt: number) => { const p = put(new PlaneGeometry(w, h), new MeshStandardMaterial({ map: m, roughness: 0.7 }), false); p.position.set(x, y, z0 + 0.012); p.rotation.z = tilt; };
    poster(plan(), -0.78, 1.78, 0.84, 0.56, 0.012); poster(wanted(), 0.2, 1.66, 0.42, 0.6, -0.03);

    this.sheet = new Mesh(new BufferGeometry(), Object.assign(worldMaterial('home-sheet', { a: surf.damask }, 's = hhTake(aC, aN, p.xz / .30); s.c = vec3(.062, .030, .125) * (.7 + 3.5 * abs(s.n.y)); s.r = .72;', 'none', { gloss: true, bump: 0.5 }), { side: 2 }));
    this.sheet.castShadow = this.sheet.receiveShadow = true; this.sheet.frustumCulled = false; g.add(this.sheet);
    this.cover([], BED.x + 0.45);

    // Light: the bulb in the lamp, the glow of the screen, and moon or sun through the window.
    this.bulb.position.set(-1.42, 1.44, -1.3); this.bulb.target.position.set(-1.05, 0.79, -1.0); g.add(this.bulb, this.bulb.target);
    const bulbSeen = new Mesh(new PlaneGeometry(0.07, 0.07), this.hot); bulbSeen.position.set(-1.42, 1.435, -1.3); bulbSeen.rotation.x = Math.PI / 2; g.add(bulbSeen);
    this.shine.position.set(SCREEN.x, SCREEN.y, SCREEN.z + 0.16); g.add(this.shine); this.scene.add(this.fill);
    this.sun.target.position.set(mx, 0.5, -0.5); g.add(this.sun, this.sun.target);
    for (const [l, size] of [[this.bulb, 1024], [this.sun, 1024]] as const) { l.castShadow = true; l.shadow.mapSize.set(size, size); l.shadow.bias = -0.0006; l.shadow.normalBias = 0.012; l.shadow.radius = 3; }
    this.bulb.shadow.camera.near = 0.08; this.bulb.shadow.camera.far = 6;
    const c = this.sun.shadow.camera; c.left = c.bottom = -2.6; c.right = c.top = 2.6; c.near = 0.5; c.far = 9;
    this.light();
  }

  private readonly mouse: Mesh;
  /** Moves the mouse on its pad. `x` and `y` are where the pointer is on the screen, -1 to 1. */
  point(x: number, y: number): void { this.mouse.position.set(MOUSE.x + x * 0.045, 0.79 + 0.018, MOUSE.z + y * 0.03); }

  /** Puts up what he has bought for his streams, and an award for each big number of followers. */
  equip(owns: (id: string) => boolean, followers: number): void {
    this.ring.visible = owns('ring-light'); this.neon.visible = owns('neon-sign');
    this.awards.forEach((a, i) => { a.visible = followers >= AWARDS[i].at; });
  }
  /** Everything at once, for the first picture. */
  crowd(): void { this.equip(() => true, Infinity); }
  /** His chat on the second screen, so many lines of it. */
  talk(c: Channel, lines: number): void { this.chat.draw(c, lines); }

  /** The page on the monitor has changed. */
  repaint(): void { this.page.needsUpdate = true; }

  /** Lays the blanket over whoever is in the bed, up to `top` metres along x. */
  cover(lumps: readonly Lump[], top: number, ruffle = 0): void {
    const g = this.sheet.geometry, { pos, idx, uv } = drape(lumps, top, ruffle);
    if (!g.index) { g.setIndex(idx); g.setAttribute('position', new BufferAttribute(pos, 3)); g.setAttribute('uv', new BufferAttribute(uv, 2)); }
    else { (g.attributes.position as BufferAttribute).copyArray(pos).needsUpdate = true; }
    g.computeVertexNormals();
  }

  /** Photographs the room by night and by day, which then lights its corners the way walls do. */
  photograph(r: WebGLRenderer): void {
    const pm = new PMREMGenerator(r), at = { size: 128, position: new Vector3(0.6, FLOOR + 1.3, 0.3) }, { day, lamp } = this;
    this.scene.environment = null;
    const take = (d: number, l: number) => { this.day = d; this.lamp = l; this.light(); return pm.fromScene(this.scene, 0.02, 0.05, 20, at); };
    this.env?.night.dispose(); this.env?.day.dispose();
    this.env = { night: take(0, 1), day: take(1, 0) };
    pm.dispose();
    this.day = day; this.lamp = lamp;
    this.light();
  }

  /** Sets every light by the hour. */
  light(): void {
    const { day, lamp, screen } = this, dawn = Math.max(0, (day - 0.35) / 0.65);
    const u = this.sky.uniforms as Record<string, IUniform<number>>;
    u.uDay.value = day; u.uGrey.value = this.grey; u.uWhite.value = this.white;
    this.bulb.intensity = 9 * lamp; this.hot.emissiveIntensity = 14 * lamp;
    this.shine.intensity = 1.15 * screen; this.glass.emissiveIntensity = 1.05 * screen; this.second.emissiveIntensity = 0.95 * screen;
    // He turns the ring off with the lamp. The neon stays on all night.
    const ring = this.ring.visible ? lamp : 0; this.soft.intensity = 1.5 * ring; (this.ring.userData.lit as MeshStandardMaterial).emissiveIntensity = 2.4 * ring;
    // The moon sets, and the sun comes round low and climbs.
    const moon = dawn <= 0, a = moon ? -0.9 + day * 1.2 : -0.62 + 0.5 * dawn, h = moon ? 0.78 - 0.8 * day : 0.42 + 0.3 * dawn;
    this.sun.position.copy(this.sun.target.position).add(P.set(Math.sin(a) * 4, h * 4, -Math.cos(a) * 4));
    this.sun.color.copy(moon ? MOON : C.copy(RED).lerp(DAY, dawn)); this.sun.intensity = (moon ? 5 * (1 - day / 0.35) : 9 * dawn) * (1 - (moon ? 0.35 : 0.88) * this.grey);
    if (!moon) this.sun.color.lerp(MOON, this.grey);
    this.fill.color.copy(MOON).lerp(WARM, Math.min(1, 0.7 * lamp + dawn * (1 - this.grey))); this.fill.intensity = Math.max(1.1 - 0.3 * lamp, 1.7 * dawn);
    if (this.env) {
      this.scene.environment = (day < 0.5 ? this.env.night : this.env.day).texture;
      this.scene.environmentIntensity = day < 0.5 ? 3 * (0.25 + 0.75 * lamp) : 0.4 + 2 * dawn;
    }
    this.hands.forEach((o, i) => { o.rotation.z = -(i ? this.hour % 1 : this.hour / 12) * Math.PI * 2; });
  }

  /** Whether he is in here now, to be drawn with the rest. */
  hold(o: Object3D): void { this.scene.add(o); }
}
const P = new Vector3(), C = new Color(), MOON = new Color(0.82, 0.88, 1), RED = new Color(1, 0.42, 0.16), DAY = new Color(1, 0.86, 0.66), WARM = new Color(1, 0.84, 0.68);

function sheetOf(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): CanvasTexture {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d')!);
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; t.anisotropy = 4; t.wrapS = t.wrapT = RepeatWrapping;
  return t;
}

/** The face of the alarm clock. */
const dial = () => sheetOf(256, 256, (g) => {
  g.fillStyle = '#efe9d8'; g.beginPath(); g.arc(128, 128, 122, 0, 7); g.fill();
  g.fillStyle = '#22211e'; g.font = '700 34px Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  for (let i = 1; i <= 12; i++) { const a = (i / 6) * Math.PI; g.fillText(String(i), 128 + Math.sin(a) * 92, 130 - Math.cos(a) * 92); }
  for (let i = 0; i < 60; i++) { const a = (i / 30) * Math.PI; g.fillRect(127 + Math.sin(a) * 116, 127 - Math.cos(a) * 116, 3, 3); }
});

const wobble = (g: CanvasRenderingContext2D, pts: number[][]) => { g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x + Math.sin(i * 9 + x) * 2, y + Math.cos(i * 7 + y) * 2) : g.moveTo(x, y))); g.stroke(); };

/** Blueprint of a bridge over a highway, with his plan drawn on it. */
const plan = () => sheetOf(1024, 683, (g) => {
  g.fillStyle = '#1b3d6d'; g.fillRect(0, 0, 1024, 683);
  g.strokeStyle = '#ffffff22'; g.lineWidth = 1; for (let i = 0; i < 1024; i += 32) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 683); g.moveTo(0, i); g.lineTo(1024, i); g.stroke(); }
  g.strokeStyle = '#e8eef6'; g.lineWidth = 3; g.strokeRect(24, 24, 976, 635);
  for (const y of [250, 262, 300]) { g.beginPath(); g.moveTo(90, y); g.lineTo(934, y); g.stroke(); }
  for (const x of [230, 512, 794]) g.strokeRect(x - 12, 300, 24, 210);
  g.beginPath(); g.moveTo(60, 512); g.lineTo(964, 512); g.stroke();
  for (const x of [330, 420, 610, 700]) { g.strokeRect(x - 38, 478, 76, 24); g.strokeRect(x - 22, 460, 44, 18); g.beginPath(); g.arc(x - 22, 506, 8, 0, 7); g.arc(x + 22, 506, 8, 0, 7); g.stroke(); }
  g.fillStyle = '#e8eef6'; g.font = '600 26px "Courier New", monospace'; g.fillText('OVERPASS RD, ELEVATION', 60, 80); g.fillText('6.7 m', 850, 400);
  g.strokeStyle = g.fillStyle = '#ff5a4a'; g.lineWidth = 7;
  g.beginPath(); g.arc(560, 214, 40, 0, 7); g.stroke(); wobble(g, [[590, 190], [650, 220], [690, 300], [700, 430]]); wobble(g, [[676, 404], [700, 440], [722, 402]]);
  g.font = '700 54px "Comic Sans MS", "Marker Felt", cursive'; g.fillText('ME', 520, 160); g.fillText('SPLAT!', 740, 590);
});

/** A poster of himself, drawn by an admirer. */
const wanted = () => sheetOf(512, 732, (g) => {
  g.fillStyle = '#d9c79c'; g.fillRect(0, 0, 512, 732);
  g.fillStyle = '#2b2018'; g.textAlign = 'center'; g.font = '700 104px Georgia, serif'; g.fillText('WANTED', 256, 118);
  g.fillStyle = '#b8a477'; g.fillRect(76, 150, 360, 380);
  g.fillStyle = '#5c1a14'; g.beginPath(); g.ellipse(256, 380, 130, 165, 0, 0, 7); g.fill(); g.fillRect(100, 440, 312, 90);
  g.fillStyle = '#8e5c42'; g.beginPath(); g.ellipse(256, 350, 78, 100, 0, 0, 7); g.fill();
  g.fillStyle = '#14171c'; g.beginPath(); g.ellipse(256, 410, 84, 66, 0, 0, 7); g.fill(); g.beginPath(); g.ellipse(256, 280, 92, 46, 0, 3.1, 6.3); g.fill(); g.fillRect(160, 276, 192, 14);
  g.fillStyle = '#f4efe2'; for (const s of [-1, 1]) { g.beginPath(); g.ellipse(256 + s * 32, 334, 15, 9, 0, 0, 7); g.fill(); } g.fillStyle = '#111'; for (const s of [-1, 1]) { g.beginPath(); g.arc(258 + s * 32, 335, 6, 0, 7); g.fill(); }
  g.fillStyle = '#2b2018'; g.font = '700 46px Georgia, serif'; g.fillText('FOR LITTERING', 256, 602); g.font = '600 34px Georgia, serif'; g.fillText('Reward: $27', 256, 664);
});

/** A sheet of scribbled sums, and one with the way to the bridge. */
const notes = () => sheetOf(256, 362, (g) => { g.fillStyle = '#ece8dc'; g.fillRect(0, 0, 256, 362); g.strokeStyle = '#3a4a78'; g.lineWidth = 2; for (let y = 40; y < 340; y += 22) wobble(g, Array.from({ length: 9 }, (_, i) => [24 + i * 22 + ((y * 7) % 11), y + ((i * 13 + y) % 9)])); });
const plot = () => sheetOf(256, 362, (g) => {
  g.fillStyle = '#f1ede2'; g.fillRect(0, 0, 256, 362); g.strokeStyle = '#b02a20'; g.lineWidth = 4; wobble(g, [[40, 310], [60, 220], [130, 190], [150, 110], [210, 60]]); wobble(g, [[196, 46], [226, 76]]); wobble(g, [[226, 46], [196, 76]]);
  g.strokeStyle = '#333'; g.strokeRect(20, 304, 40, 34); g.beginPath(); g.moveTo(14, 306); g.lineTo(40, 284); g.lineTo(66, 306); g.stroke();
});
