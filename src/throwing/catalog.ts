import {
  BoxGeometry, CylinderGeometry, Group, LatheGeometry, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, SphereGeometry, Vector2,
  type Object3D,
} from 'three';
import { rimGeometry, tyreGeometry } from '../vehicles/fleet';

/** Something the player can throw. Add an entry here and it shows up in the game. */
export interface ItemDef {
  id: string;
  name: string;
  /** kg */ mass: number;
  /** Bounding radius-ish, metres. Sets dent width. */ size: number;
  /** Collision spheres: [x, y, z, radius]. At least four, not all in one plane. */
  spheres: [number, number, number, number][];
  /** 1 is blunt. Higher cuts glass and dents deeper. */
  sharpness: number;
  friction: number;
  restitution: number;
  /** Impulse (N·s) in one step that breaks it apart. Omit for unbreakable. */
  breakAt?: number;
  /** What it turns into. */
  pieces?: { color: number; count: number; size: number; wet?: boolean };
  build(): Object3D;
}

const mesh = (g: ConstructorParameters<typeof Mesh>[0], m: ConstructorParameters<typeof Mesh>[1]) => {
  const o = new Mesh(g, m);
  o.castShadow = o.receiveShadow = true;
  return o;
};

const corners = (x: number, y: number, z: number, r: number): [number, number, number, number][] =>
  [-1, 1].flatMap((a) => [-1, 1].flatMap((b) => [-1, 1].map((c) => [a * (x - r), b * (y - r), c * (z - r), r] as [number, number, number, number])));

/** Overlapping spheres that read as one ball. */
const ball = (r: number) => corners(r * 0.88, r * 0.88, r * 0.88, r * 0.6);

const ring = (r: number, tube: number, n: number): [number, number, number, number][] =>
  Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    return [i % 2 ? tube * 0.25 : -tube * 0.25, Math.sin(a) * (r - tube), Math.cos(a) * (r - tube), tube];
  });

export const wheelDef = (radius: number): ItemDef => ({
  id: 'wheel', name: 'Wheel', mass: 21, size: radius * 0.7, spheres: ring(radius, 0.11, 10), sharpness: 0.8, friction: 0.8, restitution: 0.45,
  build() {
    const g = new Group();
    g.add(mesh(tyreGeometry(), new MeshStandardMaterial({ color: 0x121213, roughness: 0.92 })),
      mesh(rimGeometry(), new MeshStandardMaterial({ color: 0xa9adb2, roughness: 0.32, metalness: 0.9 })));
    g.scale.setScalar(radius);
    return g;
  },
});

export const CATALOG: ItemDef[] = [
  {
    id: 'bowling-ball', name: 'Bowling ball', mass: 7.2, size: 0.11, spheres: ball(0.11), sharpness: 1.35, friction: 0.25, restitution: 0.3,
    build: () => mesh(new SphereGeometry(0.11, 40, 28), new MeshPhysicalMaterial({ color: 0x1a0a3a, roughness: 0.16, clearcoat: 1, clearcoatRoughness: 0.03 })),
  },
  {
    id: 'cinder-block', name: 'Cinder block', mass: 16, size: 0.19, spheres: corners(0.1, 0.1, 0.2, 0.06).concat([[0, 0, 0, 0.09]]), sharpness: 1.7,
    friction: 0.8, restitution: 0.08, breakAt: 420, pieces: { color: 0x8b8984, count: 26, size: 0.055 },
    build() {
      const g = new Group(), m = new MeshStandardMaterial({ color: 0x8b8984, roughness: 0.97 });
      for (const x of [-0.083, 0.083]) g.add(mesh(new BoxGeometry(0.034, 0.2, 0.4), m).translateX(x));
      for (const z of [-0.183, 0, 0.183]) g.add(mesh(new BoxGeometry(0.14, 0.2, 0.034), m).translateZ(z));
      return g;
    },
  },
  {
    id: 'watermelon', name: 'Watermelon', mass: 8, size: 0.16, spheres: ball(0.15), sharpness: 0.7, friction: 0.5, restitution: 0.02,
    breakAt: 45, pieces: { color: 0xc3202b, count: 34, size: 0.05, wet: true },
    build: () => mesh(new SphereGeometry(0.15, 36, 26).scale(1, 1, 1.25), new MeshPhysicalMaterial({ color: 0x1d4a1c, roughness: 0.42, clearcoat: 0.4 })),
  },
  { ...wheelDef(0.33), id: 'tyre', name: 'Spare tyre' },
  {
    id: 'paint-can', name: 'Paint can', mass: 5.5, size: 0.1, spheres: corners(0.09, 0.1, 0.09, 0.045), sharpness: 1.4, friction: 0.4, restitution: 0.2,
    breakAt: 70, pieces: { color: 0xf0f0ea, count: 30, size: 0.045, wet: true },
    build() {
      const g = new Group();
      g.add(mesh(new CylinderGeometry(0.085, 0.085, 0.19, 32), new MeshStandardMaterial({ color: 0xc8ccd0, roughness: 0.3, metalness: 0.9 })),
        mesh(new CylinderGeometry(0.0862, 0.0862, 0.12, 32), new MeshStandardMaterial({ color: 0x1f5fa8, roughness: 0.6 })));
      return g;
    },
  },
  {
    id: 'washing-machine', name: 'Washing machine', mass: 64, size: 0.36, spheres: corners(0.3, 0.42, 0.3, 0.1).concat([[0, 0, 0, 0.24]]), sharpness: 1.3,
    friction: 0.5, restitution: 0.08,
    build() {
      const g = new Group(), white = new MeshPhysicalMaterial({ color: 0xeeeeec, roughness: 0.35, clearcoat: 0.6 });
      const steel = new MeshStandardMaterial({ color: 0xb9bdc2, roughness: 0.25, metalness: 0.9 });
      g.add(mesh(new BoxGeometry(0.6, 0.84, 0.6), white));
      g.add(mesh(new LatheGeometry([[0.13, 0], [0.19, 0], [0.2, 0.03], [0.15, 0.035]].map(([a, b]) => new Vector2(a, b)), 36), steel).rotateX(Math.PI / 2).translateY(0.3));
      g.add(mesh(new CylinderGeometry(0.15, 0.15, 0.02, 32), new MeshPhysicalMaterial({ color: 0x050608, roughness: 0.05, clearcoat: 1 })).rotateX(Math.PI / 2).translateY(0.305));
      const panel = mesh(new BoxGeometry(0.56, 0.1, 0.01), new MeshStandardMaterial({ color: 0x2a2c30, roughness: 0.4 }));
      panel.position.set(0, 0.35, 0.302);
      g.add(panel);
      return g;
    },
  },
];
