import { Group, Mesh, type BufferGeometry, type Material, type Object3D } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { ItemDef } from './catalog';

type Built = Pick<ItemDef, 'build' | 'sheds'>;

const kept = new WeakMap<Built, { whole: Object3D; light: Object3D }>();

function stock(def: Built): { whole: Object3D; light: Object3D } {
  let s = kept.get(def);
  if (!s) { const whole = def.build(); kept.set(def, (s = { whole, light: compact(whole, ['load', ...(def.sheds ?? []).map((q) => q.part)]) })); }
  return s;
}
/** The model with every part separate, for cutting up. Do not change it. */
export const wholeModel = (def: Built): Object3D => stock(def).whole;
/** A copy to put in the world. Copies share shapes, materials and textures, and draw in few calls. */
export const model = (def: Built): Object3D => stock(def).light.clone();

/** Joins all meshes of one material into one. Parts named in `loose` stay separate, because they can come off. */
export function compact(root: Object3D, loose: string[]): Object3D {
  root.updateMatrixWorld(true);
  const join = (top: Object3D): Object3D => {
    const by = new Map<Material, BufferGeometry[]>(), out = new Group(), inv = top.matrixWorld.clone().invert();
    const visit = (o: Object3D) => {
      if (o !== top && loose.includes(o.name)) {
        const part = join(o); part.name = o.name;
        inv.clone().multiply(o.matrixWorld).decompose(part.position, part.quaternion, part.scale);
        out.add(part);
        return;
      }
      const m = o as Mesh;
      if (m.isMesh) {
        const g = m.geometry.clone().applyMatrix4(inv.clone().multiply(m.matrixWorld)), n = g.attributes.position.count, mat = m.material as Material;
        for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
        if (!g.index) g.setIndex(Array.from({ length: n }, (_, i) => i));
        const list = by.get(mat);
        if (list) list.push(g); else by.set(mat, [g]);
      }
      o.children.forEach(visit);
    };
    visit(top);
    for (const [mat, list] of by) {
      const m = new Mesh(list.length > 1 ? mergeGeometries(list)! : list[0], mat);
      m.castShadow = m.receiveShadow = true; out.add(m);
    }
    return out;
  };
  return join(root);
}
