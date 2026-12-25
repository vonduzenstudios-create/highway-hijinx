import { Mesh, type Object3D, type Group } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import type { Surface } from '../graphics/surfaces';
import { loadPicture } from '../graphics/surfaces';
import { LinearSRGBColorSpace } from 'three';
import THINGS from './assets/things.glb?url';

const PICTURES = import.meta.glob<string>('./assets/*.webp', { eager: true, query: '?url', import: 'default' });

/** A photographed surface of the house, packed like those in src/assets. */
export async function surface(name: string): Promise<Surface> {
  const [c, n] = await Promise.all([loadPicture(PICTURES[`./assets/${name}_c.webp`]), loadPicture(PICTURES[`./assets/${name}_n.webp`], LinearSRGBColorSpace)]);
  return { c, n };
}

/** The furniture of things.glb, by name. Without the file the rooms are simply bare. */
export class Things {
  private constructor(private all: Group | null) {}

  static async load(): Promise<Things> {
    try { return new Things((await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(THINGS)).scene); }
    catch (e) { console.warn('could not load the furniture', e); return new Things(null); }
  }

  /** Puts one of them into `into`, turned by `turn` about the vertical. Each can be taken more than once. */
  put(name: string, into: Object3D, x: number, y: number, z: number, turn = 0): Object3D | null {
    const found = this.all?.getObjectByName(name);
    if (!found) return null;
    const o = found.clone(true);
    o.traverse((m) => { if (m instanceof Mesh) m.castShadow = m.receiveShadow = true; });
    o.position.set(x, y, z); o.rotation.set(0, turn, 0);
    into.add(o);
    return o;
  }
}
