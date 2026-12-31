/**
 * What the renderer hands to three.js each frame, kept cheap (docs/notes/render.md, "What is not drawn"):
 *
 *  - `materialFor`: one shared material drawn on plain, instanced, coloured and skinned meshes needs a program for each. three keeps
 *    only the last one per material and works the right one out again at every change, some forty times a frame on the Office. Each
 *    kind of mesh gets a view of the material of its own here, so nothing is worked out twice.
 *  - `FlatPass`: draws a list of things without walking the scene, its thousands of bones and empty groups again for every pass.
 */
import * as THREE from 'three';

const SKINNED = 1, INSTANCED = 2, COLOURED = 4, ALPHAS = 8;

const HOME = Symbol('op2.home');
const VIEWS = Symbol('op2.views');
const SHARED = Symbol('op2.shared');
type SharedMaterial = THREE.Material & { [HOME]?: number; [VIEWS]?: Map<number, THREE.Material>; [SHARED]?: true };

/** Ids for the views, far from three's own running count. They only sort draws and tell one material from the next. */
let nextId = 1 << 28;

/** Says a material is drawn on several kinds of mesh. Only for the built-in materials: their uniforms are read off the material. */
export function shareAcrossMeshes<T extends THREE.Material>(material: T): T {
  (material as SharedMaterial)[SHARED] = true;
  return material;
}

/** What three tells programs apart by, of the things that belong to the mesh. */
function kindOf(object: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material): number {
  let kind = 0;
  if ((object as THREE.SkinnedMesh).isSkinnedMesh) kind |= SKINNED;
  if ((object as THREE.InstancedMesh).isInstancedMesh) kind |= INSTANCED | ((object as THREE.InstancedMesh).instanceColor ? COLOURED : 0);
  if (material.vertexColors && geometry.attributes.color?.itemSize === 4) kind |= ALPHAS;
  return kind;
}

/**
 * The material as this kind of mesh draws it: the material itself for the kind that came first, and for any other a view of it, an
 * object that has the material as its prototype. Every property read through a view is the material's own, now and later.
 */
export function materialFor(material: THREE.Material, object: THREE.Object3D, geometry: THREE.BufferGeometry): THREE.Material {
  const m = material as SharedMaterial;
  if (!m[SHARED]) return material;
  const kind = kindOf(object, geometry, material);
  const home = m[HOME];
  if (home === undefined) {
    m[HOME] = kind;
    return material;
  }
  if (home === kind) return material;
  let views = m[VIEWS];
  if (!views) {
    m[VIEWS] = views = new Map();
    material.addEventListener('dispose', () => {
      for (const view of views!.values()) view.dispose();
      views!.clear();
      m[HOME] = undefined;
    });
  }
  let view = views.get(kind);
  if (!view) {
    view = Object.create(material, {
      id: { value: nextId++ },
      // Its own, or it would share the material's list and be freed for it.
      _listeners: { value: undefined, writable: true, configurable: true },
    }) as THREE.Material;
    views.set(kind, view);
  }
  return view;
}

/** What `materialFor` made this a view of, or the material itself. */
export function plainMaterial(material: THREE.Material): THREE.Material {
  return material.id >= 1 << 28 ? Object.getPrototypeOf(material) as THREE.Material : material;
}

const NONE: THREE.Object3D[] = [];

/** Draws lights and things as they are given, each by itself: their children are not visited. */
export class FlatPass {
  private readonly list: THREE.Object3D[] = [];
  private readonly parents: THREE.Object3D[] = [];
  private readonly kept: THREE.Object3D[][] = [];

  /** `whole` are drawn with everything under them. */
  render(
    renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera,
    lights: readonly THREE.Object3D[], things: readonly THREE.Object3D[], whole: readonly (THREE.Object3D | null)[] = NONE,
  ): void {
    const { list, parents, kept } = this;
    const saved = scene.children;
    list.length = 0;
    for (const o of whole) if (o) list.push(o);
    this.take(lights);
    this.take(things);
    scene.children = list;
    try {
      renderer.render(scene, camera);
    } finally {
      scene.children = saved;
      for (let i = 0; i < parents.length; i++) parents[i]!.children = kept[i]!;
      parents.length = kept.length = list.length = 0;
    }
  }

  private take(things: readonly THREE.Object3D[]): void {
    for (let i = 0; i < things.length; i++) {
      const o = things[i]!;
      this.list.push(o);
      if (o.children.length === 0) continue;
      this.parents.push(o);
      this.kept.push(o.children);
      o.children = NONE;
    }
  }
}

const _ball = new THREE.Sphere();
const _at = new THREE.Vector3();

/** Whether a drawn thing may be judged by its ball: solid enough to be hidden, with a ball that is kept up. */
export function ballOf(o: THREE.Object3D): THREE.Sphere | null {
  if (!o.frustumCulled || (o as THREE.InstancedMesh).isInstancedMesh || (o as THREE.Sprite).isSprite) return null;
  const mesh = o as THREE.Mesh & { boundingSphere?: THREE.Sphere | null };
  const { geometry } = mesh;
  if (!geometry) return null;
  let ball: THREE.Sphere | null;
  if (mesh.boundingSphere !== undefined) ball = mesh.boundingSphere;
  else {
    if (geometry.boundingSphere === null) geometry.computeBoundingSphere();
    ball = geometry.boundingSphere;
  }
  if (!ball || !(ball.radius >= 0) || ball.radius === Infinity) return null;
  return _ball.copy(ball).applyMatrix4(o.matrixWorld);
}

const PIECES = 'piecesPlaced';

/**
 * Says every instance of this mesh lies where its matrix puts it, within its geometry's ball: loose pieces, limbs, halves. The mesh
 * itself has no ball worth testing (they are all over the map), so it is left out only when not one of them can be seen.
 */
export function placedPieces(mesh: THREE.InstancedMesh): void {
  mesh.userData[PIECES] = true;
}

export const isPlacedPieces = (o: THREE.Object3D): boolean => o.userData[PIECES] === true;

/** Slack on a piece's ball for what its shader moves (a wobbling organ, a swinging edge), metres. */
const PIECE_SLACK = 0.06;

/** False when `seen` (a ball in the world, its radius) says no to every piece. */
export function anyPiece(mesh: THREE.InstancedMesh, seen: (x: number, y: number, z: number, radius: number) => boolean): boolean {
  const g = mesh.geometry;
  if (g.boundingSphere === null) g.computeBoundingSphere();
  const { center: c, radius } = g.boundingSphere!;
  const m = mesh.instanceMatrix.array as Float32Array;
  for (let i = 0, k = 0; i < mesh.count; i++, k += 16) {
    const xx = m[k]! * m[k]! + m[k + 1]! * m[k + 1]! + m[k + 2]! * m[k + 2]!;
    const yy = m[k + 4]! * m[k + 4]! + m[k + 5]! * m[k + 5]! + m[k + 6]! * m[k + 6]!;
    const zz = m[k + 8]! * m[k + 8]! + m[k + 9]! * m[k + 9]! + m[k + 10]! * m[k + 10]!;
    const scale = Math.max(xx, yy, zz);
    // An empty slot is a piece of no size.
    if (!(scale > 1e-8)) continue;
    _at.set(
      m[k]! * c.x + m[k + 4]! * c.y + m[k + 8]! * c.z + m[k + 12]!,
      m[k + 1]! * c.x + m[k + 5]! * c.y + m[k + 9]! * c.z + m[k + 13]!,
      m[k + 2]! * c.x + m[k + 6]! * c.y + m[k + 10]! * c.z + m[k + 14]!,
    ).applyMatrix4(mesh.matrixWorld);
    if (seen(_at.x, _at.y, _at.z, radius * Math.sqrt(scale) * mesh.matrixWorld.getMaxScaleOnAxis() + PIECE_SLACK)) return true;
  }
  return false;
}

/** Drawn over whatever is in front of it (a marker, an x-ray), or placed as it is drawn: always drawn. */
export function drawnOverAll(o: THREE.Object3D): boolean {
  if (o.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender || o.userData.alwaysDraw === true) return true;
  const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
  if (!m) return true;
  if (!Array.isArray(m)) return !m.depthTest;
  for (let i = 0; i < m.length; i++) if (m[i] && !m[i]!.depthTest) return true;
  return false;
}
