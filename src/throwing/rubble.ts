import { BatchedMesh, type BufferGeometry, type Material, Matrix4, type Mesh, type Object3D, type Scene } from 'three';

interface Pile { mesh: BatchedMesh; shapes: Map<BufferGeometry, number>; vertices: number; cap: number; used: number }
interface Part { pile: Pile; shape: number; id: number; local: Matrix4 }

const M = new Matrix4();

/** A batch of pieces of one material. */
function batch(mat: Material, pieces: number, vertices: number): BatchedMesh {
  const mesh = new BatchedMesh(pieces, vertices, 0, mat);
  mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false; mesh.sortObjects = mat.transparent;
  return mesh;
}

/** One shape of a material as it is drawn once it lies in pieces. Broken things need shaders of their own; this gets them ready. */
export function sampleOf(m: Mesh): BatchedMesh {
  const b = batch(m.material as Material, 1, m.geometry.attributes.position.count);
  b.addInstance(b.addGeometry(m.geometry));
  return b;
}

/**
 * Draws broken pieces together, one call per material, however many lie about. A piece stays an
 * ordinary object to everyone else: move it, add it to the scene or remove it as usual.
 */
export class Rubble {
  private piles = new Map<Material, Pile>();
  private live = new Map<Object3D, Part[]>();
  constructor(private scene: Scene) {}

  /** Takes over drawing of a piece whose shapes are shared with other copies. Call before adding it to the scene. */
  adopt(o: Object3D): void {
    const parts: { pile: Pile; shape: number; local: Matrix4 }[] = [], gone: Object3D[] = [];
    o.updateMatrixWorld(true);
    const inv = o.matrixWorld.clone().invert();
    o.traverse((c) => {
      const m = c as Mesh;
      if (!m.isMesh) return;
      const pile = this.pile(m.material as Material);
      parts.push({ pile, shape: this.shape(pile, m.geometry), local: inv.clone().multiply(m.matrixWorld) }); gone.push(m);
    });
    for (const m of gone) m.removeFromParent();
    o.addEventListener('added', () => {
      if (this.live.has(o)) return;
      this.live.set(o, parts.map((p) => {
        if (p.pile.used >= p.pile.cap) p.pile.mesh.setInstanceCount((p.pile.cap *= 2));
        p.pile.used++;
        return { ...p, id: p.pile.mesh.addInstance(p.shape) };
      }));
    });
    o.addEventListener('removed', () => {
      for (const p of this.live.get(o) ?? []) { p.pile.mesh.deleteInstance(p.id); p.pile.used--; }
      this.live.delete(o);
    });
  }

  private pile(mat: Material): Pile {
    let p = this.piles.get(mat);
    if (!p) {
      const mesh = batch(mat, 32, 4096);
      this.piles.set(mat, (p = { mesh, shapes: new Map(), vertices: 4096, cap: 32, used: 0 }));
      this.scene.add(mesh);
    }
    return p;
  }

  private shape(p: Pile, g: BufferGeometry): number {
    let id = p.shapes.get(g);
    if (id === undefined) {
      const n = g.attributes.position.count;
      if (p.mesh.unusedVertexCount < n) p.mesh.setGeometrySize((p.vertices = p.vertices * 2 + n), 0);
      p.shapes.set(g, (id = p.mesh.addGeometry(g)));
    }
    return id;
  }

  /** Copies places into the batches. Call after everything has moved. */
  sync(): void {
    for (const [o, parts] of this.live) {
      o.updateMatrix();
      for (const p of parts) { p.pile.mesh.setMatrixAt(p.id, M.multiplyMatrices(o.matrix, p.local)); p.pile.mesh.setVisibleAt(p.id, o.visible); }
    }
    for (const p of this.piles.values()) p.mesh.visible = p.used > 0;
  }
}
