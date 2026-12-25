import {
  BufferAttribute, BufferGeometry, DynamicDrawUsage, HalfFloatType, LinearFilter, Mesh, PerspectiveCamera, ShaderMaterial, Vector3, WebGLRenderTarget,
  type Object3D, type Scene, type WebGLRenderer,
} from 'three';
import { quality, type Level } from '../graphics/quality';
import { BEND, ROAD_BEND } from '../world/bend';
import { bendVertex } from './bend';
import { mirrorPlan, type MirrorPlan } from './mirrorPlan';
import type { Vehicle } from './vehicle';

/** Most pixels across a mirror, samples per pixel, and how many mirrors are drawn anew in a frame. */
const LEVELS: Record<Level, { wide: number; samples: number; each: number }> = {
  low: { wide: 256, samples: 2, each: 1 }, medium: { wide: 448, samples: 4, each: 2 }, high: { wide: 720, samples: 4, each: 3 },
};

/** Changes how things look in a mirror: whatever is not worth drawing there is left out. */
export interface Behind { mirrored(on: boolean): void }

interface Pane { mesh: Mesh<BufferGeometry, ShaderMaterial>; target: WebGLRenderTarget | null; seen: boolean; fresh: boolean; age: number; /** Width as a share of the height of the main picture. */ size: number }

const C = [0, 1, 2, 3].map(() => new Vector3()), E = new Vector3(), M = new Vector3(), N = new Vector3(), R = new Vector3(), U = new Vector3(), P = new Vector3(), STILL = [0, 0, 0], AT = [0, 0, 0];

/**
 * Mirrors that really show what is behind the car somebody sits in. Each is a small second picture of the road,
 * taken from where the driver's eye would be on the far side of the glass, so the view shifts as the head moves.
 * Taken after the main picture, whose shadows it shares, and shown in the next.
 */
export class Mirrors {
  /** The car the camera is in. Null: no mirrors are drawn. */
  car: Vehicle | null = null;
  /** Things that must not show up in the glass, like the body of a driver whose head is the camera. */
  hide: (Object3D | null | undefined)[] = [];
  private panes: Pane[] = [];
  private shown: Vehicle | null = null;
  private level: Level | null = null;
  private frame = 0;
  private lens = new PerspectiveCamera();

  constructor(private scene: Scene, private behind: Behind[]) {
    this.lens.matrixAutoUpdate = this.lens.matrixWorldAutoUpdate = false;
    // Small pictures: cars go without their finest shapes.
    this.lens.fov = 65; this.lens.userData.least = 1;
  }

  private build(): void {
    for (let i = 0; i < 3; i++) {
      const g = new BufferGeometry(), at = new BufferAttribute(new Float32Array(12), 3);
      at.setUsage(DynamicDrawUsage);
      g.setAttribute('position', at); g.setAttribute('uv', new BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2)); g.setIndex([0, 1, 2, 0, 2, 3]);
      const mesh = new Mesh(g, new ShaderMaterial({
        uniforms: { hhRoad: ROAD_BEND, uView: { value: null }, uSize: { value: new Vector3() } }, toneMapped: false, fog: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
        vertexShader: `${BEND} varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * viewMatrix * vec4(position + hhBend(position.z), 1.); }`,
        fragmentShader: /* glsl */ `uniform sampler2D uView; uniform vec3 uSize; varying vec2 vUv;
          void main() {
            vec2 q = abs(vUv - .5) * uSize.xy - uSize.xy * .5 + uSize.z;
            float d = length(max(q, 0.)) + min(max(q.x, q.y), 0.) - uSize.z, px = fwidth(d);
            if (d > 0.) discard;
            // Seen the other way round. The ground edge of the glass is darker, and a little light is lost in it.
            vec3 c = texture2D(uView, vec2(1. - vUv.x, vUv.y)).rgb * vec3(.84, .87, .88) + .004;
            gl_FragColor = vec4(c * mix(.35, 1., smoothstep(-.0012 - px, -.0022 - px, d)), 1.);
          }`,
      }));
      mesh.frustumCulled = false; mesh.visible = false;
      this.scene.add(mesh);
      this.panes.push({ mesh, target: null, seen: false, fresh: false, age: 0, size: 0 });
    }
  }

  /** Puts the glass where the car is now. Call before the main picture, once the camera is in place. */
  place(camera: PerspectiveCamera): void {
    const v = this.car;
    if (!v) { if (this.shown) { this.shown = null; for (const p of this.panes) { p.mesh.visible = p.fresh = false; } } return; }
    if (!this.panes.length) this.build();
    if (v !== this.shown) { this.shown = v; for (const p of this.panes) p.fresh = false; }
    camera.updateMatrixWorld();
    const plan = mirrorPlan(v.spec), look = P.setFromMatrixColumn(camera.matrixWorld, 2).negate(), half = Math.tan((camera.fov * Math.PI) / 360), cone = Math.cos(Math.atan(half * Math.hypot(1, camera.aspect)) + 0.12);
    this.panes.forEach((p, i) => {
      const m = plan[i], part = v.parts.find((q) => q.name === m.part)!;
      this.corners(v, m);
      if (part.mount && part.angle) for (const c of C) c.sub(part.pivot).applyAxisAngle(part.axis, part.angle).add(part.pivot);
      M.addVectors(C[0], C[2]).multiplyScalar(0.5);
      this.normal();
      E.setFromMatrixPosition(camera.matrixWorld).sub(M);
      const far = E.length();
      p.seen = part.state !== 'gone' && E.dot(N) > 0.03 && far < 2.6 && E.normalize().dot(look) < -cone;
      p.mesh.visible = p.seen && p.fresh; p.size = m.w / Math.max(0.2, far) / half / 2;
      if (!p.seen) { p.fresh = false; return; }
      const a = p.mesh.geometry.attributes.position as BufferAttribute;
      C.forEach((c, k) => a.setXYZ(k, c.x, c.y, c.z)); a.needsUpdate = true;
      p.mesh.material.uniforms.uSize.value.set(m.w, m.h, m.r);
    });
  }

  /** Corners of the glass in the world: from below left, as seen in it, against the clock. */
  private corners(v: Vehicle, m: MirrorPlan): void {
    [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([a, b], k) => {
      const q = (i: number) => m.at[i] + (m.right[i] * a * m.w + m.up[i] * b * m.h) / 2 + m.n[i] * 0.0015;
      if (v.driven) { v.deform(q(0), q(1), q(2), C[k]); return; }
      // Exactly as the case around it is bent and dented. Things inside do not crease.
      bendVertex(v, [q(0), q(1), q(2)], m.part === 'shell' ? STILL : m.n, 0, AT); C[k].fromArray(AT);
    });
  }

  /** Axes of the glass from its corners. */
  private normal(): void {
    R.subVectors(C[1], C[0]).add(C[2]).sub(C[3]).normalize(); U.subVectors(C[3], C[0]).add(C[2]).sub(C[1]);
    N.crossVectors(R, U).normalize(); U.crossVectors(N, R);
  }

  /** Takes the pictures. Call after the main one, which is `height` pixels high. */
  render(r: WebGLRenderer, camera: PerspectiveCamera, height: number): void {
    if (!this.car) return;
    const { wide, samples, each } = LEVELS[quality.level], due = this.panes.filter((p) => p.seen);
    if (!due.length || (due.every((p) => p.fresh) && ++this.frame % quality.mirrors)) return;
    if (this.level !== quality.level) { this.level = quality.level; for (const p of this.panes) { p.target?.dispose(); p.target = null; } }
    // Those that have waited longest go first.
    for (const p of due) p.age++;
    due.sort((a, b) => +a.fresh - +b.fresh || b.age - a.age);
    const plan = mirrorPlan(this.car.spec), to = r.getRenderTarget(), { shadowMap, info } = r, live = shadowMap.autoUpdate, auto = info.autoReset;
    const hidden = [...this.hide.filter((o): o is Object3D => !!o?.visible), ...this.panes.map((p) => p.mesh).filter((m) => m.visible)];
    for (const o of hidden) o.visible = false;
    for (const b of this.behind) b.mirrored(true);
    shadowMap.autoUpdate = false; info.autoReset = false;
    for (const p of due.slice(0, each)) {
      const m = plan[this.panes.indexOf(p)];
      // As sharp as the picture it is part of. A new size only when the old one is far off.
      const want = Math.max(64, Math.min(wide, p.size * height * 1.15)), has = p.target?.width ?? 0;
      if (!p.target || want > has * 1.12 || want < has * 0.6) {
        const w = Math.round(Math.min(wide, want * 1.1));
        p.target?.dispose();
        p.target = new WebGLRenderTarget(w, Math.round((w * m.h) / m.w), { type: HalfFloatType, samples, minFilter: LinearFilter, magFilter: LinearFilter });
      }
      this.aim(p, camera);
      r.setRenderTarget(p.target); r.render(this.scene, this.lens);
      p.mesh.material.uniforms.uView.value = p.target.texture; p.fresh = true; p.age = 0;
    }
    shadowMap.autoUpdate = live; info.autoReset = auto;
    for (const b of this.behind) b.mirrored(false);
    for (const o of hidden) o.visible = true;
    r.setRenderTarget(to);
  }

  /** The eye behind the glass, looking through it as through a window. */
  private aim(p: Pane, camera: PerspectiveCamera): void {
    const a = p.mesh.geometry.attributes.position as BufferAttribute, l = this.lens;
    C.forEach((c, k) => c.fromBufferAttribute(a, k));
    M.addVectors(C[0], C[2]).multiplyScalar(0.5);
    this.normal();
    E.setFromMatrixPosition(camera.matrixWorld);
    E.addScaledVector(N, -2 * P.subVectors(E, M).dot(N));
    R.negate(); // the way the eye behind the glass sees it
    l.matrixWorld.makeBasis(R, U, P.copy(N).negate()).setPosition(E);
    l.matrixWorldInverse.copy(l.matrixWorld).invert();
    M.sub(E);
    // The near plane lies just in front of the glass, so nothing behind it gets in the way.
    const d = M.dot(N), k = (d + 0.012) / d, x = M.dot(R) * k, y = M.dot(U) * k, w = (C[0].distanceTo(C[1]) / 2) * k, h = (C[0].distanceTo(C[3]) / 2) * k;
    l.near = d * k; l.far = camera.far;
    l.projectionMatrix.makePerspective(x - w, x + w, y + h, y - h, l.near, l.far, l.coordinateSystem);
    l.projectionMatrixInverse.copy(l.projectionMatrix).invert();
  }
}
