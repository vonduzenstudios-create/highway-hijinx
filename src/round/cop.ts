import { BufferAttribute, BufferGeometry, Color, Group, Matrix4, Mesh, MeshStandardMaterial, Quaternion, Vector3, type PerspectiveCamera } from 'three';
import type { Crowd, Figure } from '../drivers/people/crowd';
import { bone, FACE, HEAD, Pose, RIG, type FaceShape } from '../drivers/people/rig';
import bin from './cop/cop.bin?url';
import map from './cop/cop.webp?url';
import normalMap from './cop/cop-n.webp?url';
import { box, cut, egg, join, limb, skinOf, within, type Field, type P3 } from './figure';
import { Stance } from './stance';

/** What he wears besides his clothes, in metres round him as he stands at rest. */
interface Gear { bone: string; field: Field; min: P3; max: P3; h: number; color: number; roughness: number; metalness?: number }

const EYES = 1.714, BACK = 0.052; // height of his eyes, middle of his head front to back
const crown: Field = (x, y, z0) => {
  const z = z0 - BACK, r = Math.hypot(x / 0.098, z / 0.118);
  // A stiff band, and above it a flat top wider than the head, higher in front.
  const band = Math.max((r - 1) * 0.1, Math.abs(y - EYES - 0.062) - 0.024);
  const top = egg(x, y, z, [0, EYES + 0.112 + z * 0.16, 0.012], [0.137, 0.036, 0.152]);
  return cut(join(band, top, 0.02), egg(x, y, z, [0, EYES + 0.03, 0], [0.088, 0.075, 0.108]), 0.004);
};
const peak: Field = (x, y, z0) => {
  const z = z0 - BACK, out = Math.hypot(x / 0.094, (z - 0.066) / 0.112);
  return Math.max((out - 1) * 0.09, Math.abs(y - (EYES + 0.052 - Math.max(0, z - 0.08) * 0.42 - x * x * 2.6)) - 0.0055, 0.085 - z - Math.abs(x) * 0.12);
};
const belt: Field = (x, y, z0) => {
  const z = z0 - 0.032, ring = Math.abs((Math.hypot(x / 0.196, z / 0.152) - 1) * 0.17) - 0.006;
  let d = within(ring, Math.abs(y - 1.03 - z * 0.08) - 0.024, 0.004);
  d = Math.min(d, box(x, y, z0, [-0.212, 0.985, 0.0], [0.024, 0.075, 0.045], 0.014)); // holster
  d = Math.min(d, box(x, y, z0, [0.205, 1.02, 0.03], [0.018, 0.045, 0.03], 0.01), box(x, y, z0, [0.17, 1.02, 0.115], [0.018, 0.035, 0.022], 0.01), box(x, y, z0, [0.16, 1.02, -0.07], [0.03, 0.05, 0.018], 0.01));
  return Math.min(d, limb(x, y, z0, [-0.2, 1.07, -0.02], [-0.215, 1.1, 0.02], 0.014, 0.011));
};
const star = (cx: number, cy: number, cz: number, r: number): Field => (x, y, z) => {
  const a = Math.atan2(x - cx, y - cy), l = Math.hypot(x - cx, y - cy);
  return Math.max(l - r * (0.8 + 0.2 * Math.cos(a * 7)), Math.abs(z - cz) - 0.006 + l * 0.12);
};
const buckle: Field = (x, y, z) => box(x, y, z, [0, 1.043, 0.19], [0.028, 0.02, 0.006], 0.004);
const metal: Field = (x, y, z) => Math.min(star(0.1, 1.405, 0.163, 0.034)(x, y, z), buckle(x, y, z));
const moustache: Field = (x0, y, z) => {
  const x = Math.abs(x0), hair = 0.0016 * Math.sin(x0 * 900 + y * 260);
  return join(limb(x, y, z, [0.004, 1.663, 0.17], [0.026, 1.659, 0.161], 0.0085, 0.0095), limb(x, y, z, [0.026, 1.659, 0.161], [0.043, 1.645, 0.147], 0.0085, 0.0035), 0.006) + hair;
};
/** Front of the shirt at the middle, from the throat down: height, distance. */
const FRONT = [[1.56, 0.106], [1.53, 0.11], [1.5, 0.122], [1.48, 0.133], [1.45, 0.153], [1.42, 0.165], [1.38, 0.176], [1.3, 0.183], [1.2, 0.188], [1.08, 0.186]];
const front = (y: number) => { let i = 0; while (i < FRONT.length - 2 && y < FRONT[i + 1][0]) i++; const [a, p] = FRONT[i], [b, q] = FRONT[i + 1]; return p + ((q - p) * (y - a)) / (b - a); };
const collar: Field = (x, y, z) => Math.max(Math.abs(z - front(y) + 0.009 + x * x * 2) - 0.007, Math.abs(x) - 0.05, y - 1.555, 1.42 - y);
const tie: Field = (x, y, z) => {
  const wide = 0.012 + 0.02 * Math.min(1, Math.max(0, (1.53 - y) / 0.3)), blade = Math.max(Math.abs(z - front(y) - 0.003 + x * x * 2) - 0.006, (Math.abs(x) - wide) * 0.9, y - 1.54, 1.1 + Math.abs(x) - y);
  return join(blade, egg(x, y, z, [0, 1.535, 0.117], [0.02, 0.02, 0.013]), 0.006);
};
const radio: Field = (x, y, z) => Math.min(box(x, y, z, [-0.135, 1.455, 0.135], [0.02, 0.03, 0.013], 0.007), limb(x, y, z, [-0.135, 1.43, 0.135], [-0.15, 1.2, 0.17], 0.0035, 0.0035));

const GEAR: Gear[] = [
  { bone: 'head', field: crown, min: [-0.15, 1.72, -0.12], max: [0.15, 1.88, 0.23], h: 0.009, color: 0x141b2e, roughness: 0.9 },
  { bone: 'head', field: peak, min: [-0.11, 1.66, 0.09], max: [0.11, 1.79, 0.25], h: 0.005, color: 0x08090b, roughness: 0.22 },
  { bone: 'head', field: star(0, EYES + 0.082, BACK + 0.131, 0.024), min: [-0.04, 1.75, 0.16], max: [0.04, 1.84, 0.21], h: 0.003, color: 0xc79a3e, roughness: 0.32, metalness: 0.9 },
  { bone: 'head', field: moustache, min: [-0.06, 1.625, 0.12], max: [0.06, 1.685, 0.19], h: 0.0032, color: 0x3a2718, roughness: 0.85 },
  { bone: 'hips', field: belt, min: [-0.26, 0.89, -0.15], max: [0.26, 1.14, 0.22], h: 0.0095, color: 0x0b0b0d, roughness: 0.5 },
  { bone: 'chest', field: metal, min: [-0.04, 1.36, 0.14], max: [0.15, 1.45, 0.18], h: 0.003, color: 0xc79a3e, roughness: 0.32, metalness: 0.9 },
  { bone: 'hips', field: buckle, min: [-0.04, 1.01, 0.17], max: [0.04, 1.08, 0.21], h: 0.004, color: 0xb5b0a4, roughness: 0.3, metalness: 0.9 },
  { bone: 'chest', field: collar, min: [-0.06, 1.41, 0.08], max: [0.06, 1.565, 0.175], h: 0.005, color: 0x141b2e, roughness: 0.9 },
  { bone: 'chest', field: tie, min: [-0.045, 1.08, 0.09], max: [0.045, 1.565, 0.205], h: 0.005, color: 0x07080b, roughness: 0.7 },
  { bone: 'chest', field: radio, min: [-0.18, 1.18, 0.11], max: [-0.1, 1.5, 0.19], h: 0.0045, color: 0x0b0b0d, roughness: 0.6 },
];

const Q = new Quaternion(), P = new Vector3(), T = new Vector3(), UP = new Vector3(0, 1, 0), ONE = new Vector3(1, 1, 1), M = new Matrix4();
/** The trunk above the hips, by how it follows the chest. */
const TRUNK = RIG.map((_, i) => i).filter((i) => i > bone.spine && !HEAD.includes(i) && !/^(thigh|shin|foot|toe)/.test(RIG[i][0]));

/** The policeman. He is one of the realistic people, with a cap, belt and badge built here. */
export class Cop {
  /** The things he wears. His body is drawn by the crowd. */
  readonly group = new Group();
  /** False until his files have arrived. */
  ready = false;
  readonly stance = new Stance();
  /** Which way his hands reach and how tight they grip, 0..1. */
  readonly fingers = [new Vector3(0, -1, 0), new Vector3(0, -1, 0)];
  readonly fist = [0.3, 0.3];
  /** Where his eyes point relative to his head: left, up, radians. */
  readonly gaze = [0, 0];
  private figure: Figure = { model: 0, pose: new Pose(), matrix: new Matrix4(), tint: new Color(1, 1, 1), indoors: 0, headless: false };
  private sprint = new Pose();
  private gear: { mesh: Mesh; bone: number }[] = [];
  private phase = 0;

  constructor(private crowd: Crowd | null) {
    this.group.visible = false;
  }

  /** Fetches his files. The game goes on without him if they do not arrive. */
  async load(): Promise<void> {
    try {
      if (!this.crowd) return;
      this.figure.model = await this.crowd.enlist(bin, map, normalMap); this.dress(); this.ready = true;
    } catch (e) { console.warn('the policeman did not arrive', e); }
  }

  private dress(): void {
    const { rest } = this.crowd!.models[this.figure.model].skeleton;
    for (const g of GEAR) {
      const { pos, nor, idx } = skinOf(g.field, g.min, g.max, g.h), geo = new BufferGeometry(), b = bone[g.bone];
      geo.setAttribute('position', new BufferAttribute(pos, 3)); geo.setAttribute('normal', new BufferAttribute(nor, 3)); geo.setIndex(new BufferAttribute(idx, 1));
      geo.translate(-rest[b].x, -rest[b].y, -rest[b].z);
      const mesh = new Mesh(geo, new MeshStandardMaterial({ color: g.color, roughness: g.roughness, metalness: g.metalness ?? 0 }));
      mesh.castShadow = mesh.receiveShadow = true; mesh.matrixAutoUpdate = false; mesh.frustumCulled = false;
      this.group.add(mesh); this.gear.push({ mesh, bone: b });
    }
  }

  /** Puts the body in place: `run` 1 is a sprint at `speed` toward `yaw`, 0 is the stance. `at` is the ground under him, `quick` how fast his face follows. */
  pose(at: Vector3, yaw: number, speed: number, run: number, dt: number, face: Partial<Record<FaceShape, number>>, quick = 9): void {
    if (!this.ready) return;
    const { pose, matrix, model } = this.figure, sk = this.crowd!.models[model].skeleton, s = this.stance, m = this.crowd!.motion;
    matrix.makeTranslation(at.x, at.y, at.z);
    pose.point[0] = pose.point[1] = 0;
    if (run < 1) {
      pose.rest(sk);
      pose.rot[bone.hips].copy(s.pelvis); pose.rot[bone.spine].copy(s.spine);
      for (const b of TRUNK) pose.rot[b].copy(s.chest);
      for (const b of HEAD) pose.rot[b].copy(s.head);
      pose.rot[bone.neck].copy(s.chest).slerp(s.head, 0.5);
      pose.hips.subVectors(s.hips, at);
      pose.solve(sk);
      (['armL', 'armR', 'legL', 'legR'] as const).forEach((l, i) => pose.reach(sk, l, T.subVectors(s.ends[i], at), s.poles[i]));
      (['L', 'R'] as const).forEach((side, i) => {
        pose.aim(sk, side, this.fingers[i], P.set(i ? 1 : -1, 0.4, 0.3).applyQuaternion(s.chest));
        pose.rot[bone[`foot${side}`]].copy(s.soles[i]); pose.rot[bone[`toe${side}`]].copy(s.soles[i]);
        pose.fist[i] = this.fist[i];
      });
    }
    if (run > 0) {
      const o = run < 1 ? this.sprint : pose, c = m.clips.get('sprint')!;
      this.phase += (dt * speed) / (c.speed * sk.leg);
      o.sample(m, 'sprint', this.phase, sk); o.fist[0] = o.fist[1] = 0.6;
      Q.setFromAxisAngle(UP, yaw);
      for (const r of o.rot) r.premultiply(Q);
      o.hips.applyQuaternion(Q);
      if (o !== pose) pose.blend(o, run);
    }
    FACE.forEach((f, i) => { pose.face[i] += ((face[f] ?? 0) - pose.face[i]) * Math.min(1, dt * quick); });
    pose.eyeX = this.gaze[0]; pose.eyeY = this.gaze[1];
    pose.finish(sk);
  }

  /** Where his mouth is, in the world. */
  mouth(out: Vector3): Vector3 {
    const { pose, matrix } = this.figure;
    return out.set(0, 0.04, 0.12).applyQuaternion(pose.rot[bone.head]).add(pose.pos[bone.head]).applyMatrix4(matrix);
  }

  /** Draws him. Call once a frame, after the drivers have been drawn. */
  draw(camera: PerspectiveCamera): void {
    if (!this.ready) return;
    const { pose, matrix } = this.figure;
    this.group.visible = true;
    camera.updateMatrixWorld();
    this.crowd!.append([this.figure], camera);
    for (const g of this.gear) g.mesh.matrix.compose(pose.pos[g.bone], pose.rot[g.bone], ONE).premultiply(M.copy(matrix));
  }
}
