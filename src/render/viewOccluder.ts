import * as THREE from 'three';

/** Preserve the exact world silhouette. In perspective, only the 1/Z term needs
 * adjusting to bring a contact beyond the visible tip into the viewmodel's reach. */
export function stabProjection(out: THREE.Matrix4, world: THREE.Matrix4, view: THREE.Matrix4, depthScale = 1): void {
  out.copy(world);
  out.elements[10] = view.elements[10];
  out.elements[14] = view.elements[14] / depthScale;
}

/**
 * Zero-allocation collector and material-state guard for the victim depth prepass.
 *
 * Instead of replacing the victim's materials with a generic `MeshDepthMaterial` (which would drop wound
 * vertex displacement, skin/anatomy cutouts, and `BackSide`/`DoubleSide` face rules), this renders the
 * victim's own visible opaque meshes with their real materials, `colorWrite = false`, and an additive
 * polygon-offset depth bias. All scratch buffers are reused across frames.
 */
export class ViewOccluderBatch {
  readonly meshes: THREE.Object3D[] = [];
  readonly meshSet = new Set<THREE.Object3D>();
  readonly materials: THREE.Material[] = [];

  private readonly matSet = new Set<THREE.Material>();
  private readonly savedColorWrite: boolean[] = [];
  private readonly savedPolyOff: boolean[] = [];
  private readonly savedPolyFac: number[] = [];
  private readonly savedPolyUnits: number[] = [];

  private readonly visit = (o: THREE.Object3D): void => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || o.userData.shadowOnly === true) return;
    const mat = m.material;
    if (Array.isArray(mat)) {
      let anyDepthOpaque = false;
      for (let i = 0; i < mat.length; i++) {
        const sub = mat[i];
        if (sub && !sub.transparent && sub.depthWrite) {
          anyDepthOpaque = true;
          break;
        }
      }
      if (!anyDepthOpaque) return;
      // Record every non-transparent sub-material on the mesh so nothing in Three's opaque list can write color.
      for (let i = 0; i < mat.length; i++) {
        const sub = mat[i];
        if (sub && !sub.transparent && !this.matSet.has(sub)) {
          this.matSet.add(sub);
          this.materials.push(sub);
        }
      }
    } else if (mat && !mat.transparent && mat.depthWrite) {
      if (!this.matSet.has(mat)) {
        this.matSet.add(mat);
        this.materials.push(mat);
      }
    } else {
      return;
    }
    this.meshes.push(o);
    this.meshSet.add(o);
  };

  /** Collects visible opaque depth-writing meshes and their unique materials under `root`. Returns mesh count. */
  collect(root: THREE.Object3D): number {
    this.meshes.length = 0;
    this.meshSet.clear();
    this.materials.length = 0;
    this.matSet.clear();
    root.traverseVisible(this.visit);
    return this.meshes.length;
  }

  /**
   * Enables `layer` on collected meshes and switches their real materials to depth-only with an additive
   * polygon-offset bias so flush hands never z-fight while preserving existing offsets (e.g. anatomy backing).
   */
  beginDepthOnly(layer: number, biasFactor = 1, biasUnits = 2): void {
    const meshes = this.meshes;
    for (let i = 0; i < meshes.length; i++) meshes[i]!.layers.enable(layer);

    const mats = this.materials;
    this.savedColorWrite.length = mats.length;
    this.savedPolyOff.length = mats.length;
    this.savedPolyFac.length = mats.length;
    this.savedPolyUnits.length = mats.length;
    for (let i = 0; i < mats.length; i++) {
      const m = mats[i]!;
      this.savedColorWrite[i] = m.colorWrite;
      this.savedPolyOff[i] = m.polygonOffset;
      this.savedPolyFac[i] = m.polygonOffsetFactor;
      this.savedPolyUnits[i] = m.polygonOffsetUnits;
      m.colorWrite = false;
      if (!m.polygonOffset) {
        m.polygonOffset = true;
        m.polygonOffsetFactor = biasFactor;
        m.polygonOffsetUnits = biasUnits;
      } else {
        m.polygonOffsetFactor += biasFactor;
        m.polygonOffsetUnits += biasUnits;
      }
    }
  }

  /** Restores every material property and mesh layer touched by `beginDepthOnly`, and clears scratch sets. */
  endDepthOnly(layer: number): void {
    const mats = this.materials;
    for (let i = 0; i < mats.length; i++) {
      const m = mats[i]!;
      m.colorWrite = this.savedColorWrite[i]!;
      m.polygonOffset = this.savedPolyOff[i]!;
      m.polygonOffsetFactor = this.savedPolyFac[i]!;
      m.polygonOffsetUnits = this.savedPolyUnits[i]!;
    }
    const meshes = this.meshes;
    for (let i = 0; i < meshes.length; i++) meshes[i]!.layers.disable(layer);
    meshes.length = 0;
    this.meshSet.clear();
    mats.length = 0;
    this.matSet.clear();
    this.savedColorWrite.length = 0;
    this.savedPolyOff.length = 0;
    this.savedPolyFac.length = 0;
    this.savedPolyUnits.length = 0;
  }
}

/**
 * Matches `VIEW_OCC_DEPTH_FIX_FRAG`: after rendering world -> victim depth prepass -> viewmodel
 * into `sceneTarget`, keep the viewmodel depth only where the viewmodel beat the victim prepass,
 * and restore the original world depth everywhere else.
 */
export function resolveOccludedDepth(dWorld: number, dPre: number, dAfter: number): number {
  return dAfter < dPre ? dAfter : dWorld;
}

