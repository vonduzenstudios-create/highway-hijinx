import { BoxGeometry, CapsuleGeometry, CylinderGeometry, Group, PlaneGeometry, SphereGeometry, TorusGeometry, type BufferGeometry, type Object3D } from 'three';
import { BRIDGE } from '../world/road';
import { box, dark, gloss, mesh, once, paint, rod, std, tube, weld } from '../throwing/models';

/** What a man needs who films everything he does: on the bridge, on his bike and at his desk. Metres, front to +z. */

/** The little red lamp that says it is recording. */
export const tally = once(() => std(0x200000, 0.4, 0, { emissive: 0xff1408, emissiveIntensity: 5 }));
const glass = once(() => gloss(0x07080d, 0.04));
const fur = once(() => std(0x4d4a45, 1));
const disc = (r: number, l: number, x: number, y: number, z: number, n = 20) => new CylinderGeometry(r, r, l, n).rotateX(Math.PI / 2).translate(x, y, z);
const block = (w: number, h: number, d: number, x: number, y: number, z: number, r = 0.004) => box(w, h, d, r).translate(x, y, z);

/** What the phone shows: himself, small, in his own broadcast. */
const onAir = once(() => {
  const map = paint(180, 372, (g, r) => {
    const sky = g.createLinearGradient(0, 0, 0, 372); sky.addColorStop(0, '#6f9ccb'); sky.addColorStop(0.5, '#cfd8d6'); sky.addColorStop(0.52, '#5c6153'); sky.addColorStop(1, '#3b3d3c'); g.fillStyle = sky; g.fillRect(0, 0, 180, 372);
    g.fillStyle = '#9b1c18'; g.beginPath(); g.ellipse(90, 262, 62, 90, 0, 0, 7); g.fill(); g.beginPath(); g.ellipse(90, 150, 32, 40, 0, 0, 7); g.fill(); g.fillStyle = '#17191e'; g.fillRect(68, 150, 44, 30);
    g.fillStyle = '#e0231c'; g.fillRect(12, 14, 46, 20); g.fillStyle = '#fff'; g.font = '800 14px Arial, sans-serif'; g.fillText('LIVE', 19, 29);
    g.fillStyle = 'rgba(0,0,0,.45)'; g.fillRect(0, 268, 180, 104);
    for (let i = 0; i < 5; i++) { g.fillStyle = ['#ff9f43', '#5ad1ff', '#b6ff6a', '#ff7ab8', '#ffe066'][i]; g.fillRect(12, 280 + i * 18, 24 + r() * 20, 7); g.fillStyle = '#e8e8e8'; g.fillRect(62, 280 + i * 18, 30 + r() * 76, 7); }
  });
  return std(0x050505, 0.15, 0, { emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.9 });
});
/** A phone standing up, its screen to the front. */
export function phone(): Group {
  const g = new Group();
  g.add(mesh(block(0.078, 0.162, 0.009, 0, 0, 0), dark()), mesh(new PlaneGeometry(0.071, 0.152).translate(0, 0, 0.0052), onAir()), mesh(weld([disc(0.007, 0.004, 0.022, 0.06, -0.006), disc(0.007, 0.004, 0.022, 0.04, -0.006)]), glass()));
  return g;
}

/** A camera that means business, its lens to the front: furry microphone, a lamp on top. The middle of its underside at 0. */
function camera(): Group {
  const g = new Group(), body: BufferGeometry[] = [block(0.14, 0.095, 0.075, 0, 0.055, 0, 0.012), block(0.05, 0.025, 0.05, 0, 0.112, -0.005, 0.006), block(0.035, 0.085, 0.09, 0.062, 0.055, 0.008, 0.012), disc(0.036, 0.09, 0, 0.055, 0.08), disc(0.042, 0.03, 0, 0.055, 0.128), rod([0, 0.12, 0], [0, 0.2, 0], 0.005), block(0.16, 0.09, 0.018, 0, 0.245, 0.0)];
  const panel = std(0x2a2620, 0.5, 0, { emissive: 0xfff0d8, emissiveIntensity: 1.6 });
  g.add(mesh(weld(body), dark()), mesh(weld([disc(0.034, 0.004, 0, 0.055, 0.143)]), glass()), mesh(new PlaneGeometry(0.146, 0.076).translate(0, 0.245, 0.0095), panel), mesh(new CapsuleGeometry(0.026, 0.13, 6, 16).rotateX(Math.PI / 2).translate(0, 0.162, 0.05), fur()), mesh(new SphereGeometry(0.005, 8, 6).translate(-0.05, 0.09, 0.038), tally()));
  return g;
}
/** Three legs, `high` to the plate. */
function tripod(high: number): BufferGeometry[] {
  const parts: BufferGeometry[] = [rod([0, high * 0.55, 0], [0, high, 0], 0.011), new CylinderGeometry(0.03, 0.034, 0.05, 14).translate(0, high * 0.82, 0), block(0.07, 0.02, 0.07, 0, high - 0.01, 0), rod([0, high - 0.04, 0], [-0.05, high - 0.13, -0.24], 0.007)];
  for (const a of [0.5, 0.5 + (Math.PI * 2) / 3, 0.5 + (Math.PI * 4) / 3]) {
    const x = Math.sin(a), z = Math.cos(a), foot = [x * 0.36, 0.012, z * 0.36], knee = [x * 0.19, high * 0.42, z * 0.19];
    parts.push(rod([x * 0.03, high * 0.81, z * 0.03], knee, 0.013), rod(knee, foot, 0.009), rod([0, high * 0.56, 0], knee, 0.004), new SphereGeometry(0.016, 8, 6).translate(foot[0], foot[1], foot[2]));
  }
  return parts;
}
export function bridgeCamera(high = 1.42): Object3D { const g = new Group(), c = camera(); c.position.y = high; g.add(mesh(weld(tripod(high)), dark()), c); return g; }

/** The camera that sees all round, at the top of its pole. The clamp at the bottom is at 0. */
export function poleCamera(high = 1.05): Object3D {
  const g = new Group();
  g.add(mesh(weld([rod([0, 0, 0], [0, high * 0.55, 0], 0.009), rod([0, high * 0.5, 0], [0, high, 0], 0.006), block(0.04, 0.05, 0.04, 0, 0.01, 0), block(0.042, 0.115, 0.026, 0, high + 0.05, 0, 0.012)]), dark()),
    mesh(weld([1, -1].map((s) => new SphereGeometry(0.0165, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2).rotateX((s * Math.PI) / 2).translate(0, high + 0.083, s * 0.011))), glass()), mesh(new SphereGeometry(0.0045, 8, 6).translate(0, high + 0.035, 0.0135), tally()));
  return g;
}

/** A ring of light on a stand, facing the front, its middle `high` up. */
export function ringLight(high = 1.5, r = 0.19): Object3D {
  const g = new Group(), lit = std(0xf4efe6, 0.5, 0, { emissive: 0xffecd2, emissiveIntensity: 2.4 });
  const legs = [0, 1, 2].flatMap((i) => { const a = (i * Math.PI * 2) / 3, x = Math.sin(a), z = Math.cos(a); return [rod([0, 0.32, 0], [x * 0.26, 0.012, z * 0.26], 0.008)]; });
  g.add(mesh(weld([...legs, rod([0, 0.1, 0], [0, high - r - 0.02, 0], 0.01), new TorusGeometry(r, 0.03, 10, 48).scale(1, 1, 0.5).translate(0, high, -0.006)]), dark()), mesh(new TorusGeometry(r, 0.024, 10, 48).scale(1, 1, 0.55).translate(0, high, 0.004), lit));
  g.userData.lit = lit;
  return g;
}

/** What the neon over his desk says. */
const WORDS = 'SEND IT';
export function neonSign(w = 0.86): Object3D {
  const g = new Group(), h = w * 0.36, map = paint(1024, 368, (c) => {
    c.clearRect(0, 0, 1024, 368); c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = c.lineCap = 'round'; c.font = 'italic 800 208px "Trebuchet MS", Arial, sans-serif';
    for (const [wide, color] of [[70, 'rgba(255,20,120,.05)'], [48, 'rgba(255,20,120,.09)'], [30, 'rgba(255,30,130,.22)'], [15, '#ff2d8a'], [6, '#ffd9ec']] as const) { c.lineWidth = wide; c.strokeStyle = color; c.strokeText(WORDS, 512, 184, 900); }
  });
  // Tubes on a clear sheet: black shows nothing, light adds up.
  const lit = std(0x000000, 0.4, 0, { emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 2.2, transparent: true, alphaMap: null, map, depthWrite: false });
  const o = mesh(new PlaneGeometry(w, h).translate(0, 0, 0.022), lit); o.castShadow = false;
  g.add(mesh(weld([block(w * 0.94, 0.012, 0.018, 0, h * 0.42, 0.006), block(w * 0.94, 0.012, 0.018, 0, -h * 0.42, 0.006)]), dark()), o);
  g.userData.lit = lit;
  return g;
}

/** The little camera on top of a monitor. */
export function webcam(): Object3D {
  const g = new Group();
  g.add(mesh(weld([new CapsuleGeometry(0.0155, 0.062, 6, 16).rotateZ(Math.PI / 2).translate(0, 0.016, 0), block(0.03, 0.012, 0.04, 0, -0.003, -0.012, 0.003)]), dark()), mesh(disc(0.0105, 0.004, 0, 0.016, 0.0155), glass()), mesh(new SphereGeometry(0.0035, 8, 6).translate(0.026, 0.016, 0.015), tally()));
  return g;
}

/** A microphone on a jointed arm, from the clamp at `foot` over `elbow` to `head`, pointing at `mouth`. */
export function boomMic(foot: number[], elbow: number[], head: number[], mouth: number[]): Object3D {
  const g = new Group(), d = mouth.map((m, i) => m - head[i]), l = Math.hypot(...d), u = d.map((q) => q / l), along = (k: number) => head.map((h, i) => h + u[i] * k);
  const twin = (a: number[], b: number[]) => [-0.011, 0.011].map((o) => rod([a[0], a[1], a[2] + o], [b[0], b[1], b[2] + o], 0.0045));
  g.add(mesh(weld([...twin(foot, elbow), ...twin(elbow, along(-0.09)), new CylinderGeometry(0.018, 0.018, 0.09, 14).translate(foot[0], foot[1] - 0.03, foot[2]), new SphereGeometry(0.014, 10, 8).translate(elbow[0], elbow[1], elbow[2]), rod(along(-0.1), along(0.02), 0.026)]), dark()));
  const foam = mesh(new CapsuleGeometry(0.036, 0.035, 6, 18), std(0x1b1b1d, 1)); foam.position.set(...(along(0.045) as [number, number, number])); foam.lookAt(mouth[0], mouth[1], mouth[2]); foam.rotateX(Math.PI / 2); g.add(foam);
  return g;
}

/** A computer with more light in it than sense, 0.46 m high, its window to the left. */
export function tower(): Object3D {
  const g = new Group(), fans = [0.1, 0.23, 0.36], hue = [0xff2a6d, 0x8a3cff, 0x12c8ff];
  g.add(mesh(weld([block(0.2, 0.46, 0.42, 0, 0.23, 0, 0.008)]), dark()), mesh(new BoxGeometry(0.003, 0.4, 0.36).translate(-0.102, 0.24, 0), glass()));
  fans.forEach((y, i) => g.add(mesh(weld([new TorusGeometry(0.052, 0.0045, 6, 28).translate(0, y, 0.212), new TorusGeometry(0.018, 0.003, 6, 18).translate(0, y, 0.212)]), std(0x050505, 0.5, 0, { emissive: hue[i], emissiveIntensity: 2 }))));
  return g;
}

/** Awards for his wall, by followers. */
export const AWARDS: readonly { at: number; says: string; metal: number }[] = [
  { at: 100, says: '100', metal: 0x8a6a48 }, { at: 1e3, says: '1,000', metal: 0xb0672c }, { at: 1e4, says: '10,000', metal: 0xc3c7cc }, { at: 1e5, says: '100,000', metal: 0xd9a52c },
];
export function award(i: number): Object3D {
  const { says, metal } = AWARDS[i], g = new Group(), map = paint(200, 240, (c) => {
    c.fillStyle = '#121216'; c.fillRect(0, 0, 200, 240); c.fillStyle = `#${metal.toString(16).padStart(6, '0')}`; c.fillRect(38, 24, 124, 104);
    c.fillStyle = '#121216'; c.beginPath(); c.moveTo(82, 48); c.lineTo(82, 104); c.lineTo(128, 76); c.fill();
    c.fillStyle = '#f0ece2'; c.textAlign = 'center'; c.font = '800 30px Arial, sans-serif'; c.fillText(says, 100, 168, 170); c.font = '600 17px Arial, sans-serif'; c.fillText('followers who should', 100, 196); c.fillText('know better', 100, 216);
  });
  g.add(mesh(weld([block(0.21, 0.25, 0.018, 0, 0, 0.009)]), std(0x1a120c, 0.4)), mesh(new PlaneGeometry(0.185, 0.222).translate(0, 0, 0.0185), std(map ? 0xffffff : metal, 0.35, 0.1, { map })));
  return g;
}

/** Middle of the steel rail on the wall: above the walkway, and in front of where he stands. */
const RAIL = BRIDGE.parapet - 0.148, AHEAD = 0.55;
/** His cameras on the bridge: a phone clamped to the wall beside him, and a real one on legs once he owns it. Stands where he throws, with him at 0 looking to -z. */
export class Kit {
  readonly group = new Group();
  private readonly good = bridgeCamera();
  constructor() {
    const p = phone(), arm = new Group(), g = this.group;
    // Up from a clamp round the rail in front of him, and turned back to his face.
    arm.add(mesh(weld([disc(0.05, 0.045, 0, 0, 0).rotateY(Math.PI / 2).translate(0, RAIL, 0), block(0.03, 0.03, 0.06, 0, RAIL + 0.01, 0.06), tube([[0, RAIL + 0.03, 0], [0, RAIL + 0.2, 0.0], [-0.03, RAIL + 0.36, 0.05], [-0.06, RAIL + 0.46, 0.09]], 0.007, 20), block(0.03, 0.1, 0.02, -0.066, RAIL + 0.5, 0.1)]), dark()), p);
    p.position.set(-0.072, RAIL + 0.53, 0.112); arm.position.set(0.85, 0, -AHEAD); p.rotation.set(0, -1.0, 0);
    this.good.position.set(2.3, 0, 0.05); this.good.rotation.y = -Math.PI / 2 - 0.15;
    g.add(arm, this.good);
  }
  /** Whether he has the good camera. */
  set better(on: boolean) { this.good.visible = on; }
}
