/**
 * Dynamic auto-instancing batcher for repeated bone-attached character props (weapons, helmets, packs, armor plates).
 *
 * Keeps every source `THREE.Mesh` intact on its parent bone so gameplay code (muzzle sockets, visibility, shoot-offs,
 * material charring, X-ray highlights, snapshots) works unchanged, while collapsing hundreds of identical opaque
 * draw calls (both main pass and per-frame dynamic shadow pass) into ~10–18 `InstancedMesh` draws.
 */
import * as THREE from 'three';

/** Dedicated layer for source meshes currently drawn by an `InstancedMesh` batch. Kept off layer 0 (main/shadows). */
export const BATCHED_PROP_LAYER = 6;

const INITIAL_CAPACITY = 64;
/** Slightly above `MoonShadows`'s `DYNAMIC_HALF = 34` so nearby off-camera props still cast dynamic shadows. */
const SHADOW_KEEP_RADIUS = 38;

interface Bucket {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  castShadow: boolean;
  mesh: THREE.InstancedMesh;
  capacity: number;
  count: number;
  prevCount: number;
  dirty: boolean;
  hasNearShadow: boolean;
  hasInFrustum: boolean;
}

const _frustum = new THREE.Frustum();
const _projScreen = new THREE.Matrix4();
const _camPos = new THREE.Vector3();
const _sphere = new THREE.Sphere();

function isEffectivelyVisibleIn(obj: THREE.Object3D, root: THREE.Object3D): boolean {
  let cur: THREE.Object3D | null = obj;
  while (cur) {
    if (!cur.visible) return false;
    if (cur === root) return true;
    cur = cur.parent;
  }
  return false;
}

export class PropBatcher {
  readonly group = new THREE.Group();
  private readonly sources: THREE.Mesh[] = [];
  private readonly registered = new WeakSet<THREE.Mesh>();
  private readonly buckets = new Map<number, Bucket>();
  private readonly activeBuckets: Bucket[] = [];

  constructor() {
    this.group.name = 'prop-batches';
    this.group.matrixAutoUpdate = false;
    this.group.updateMatrix();
  }

  /** Registers a bone-attached prop or armor plate mesh for automatic instanced batching when inside the world scene. */
  register(mesh: THREE.Mesh): void {
    if (this.registered.has(mesh)) return;
    this.registered.add(mesh);
    mesh.userData.autoBatch = true;
  }

  /** A piece of equipment becomes an independent mesh (for example, a torn-off panel). */
  unregister(mesh: THREE.Mesh): void {
    if (!this.registered.delete(mesh)) return;
    delete mesh.userData.autoBatch;
    this.restore(mesh);
  }

  private restore(mesh: THREE.Mesh): void {
    if (mesh.layers.isEnabled(BATCHED_PROP_LAYER)) {
      mesh.layers.disable(BATCHED_PROP_LAYER);
      mesh.layers.enable(0);
    }
  }

  /** Keep strong references for just one frame. A discarded weapon can otherwise
   * retain an entire character rig after it leaves the world. */
  beginFrame(): void {
    for (const mesh of this.sources) this.restore(mesh);
    this.sources.length = 0;
  }

  collect(obj: THREE.Object3D): void {
    if (this.registered.has(obj as THREE.Mesh)) this.sources.push(obj as THREE.Mesh);
  }

  /** Boot compiles outside the normal visible-matrix traversal. */
  sync(scene: THREE.Scene, camera: THREE.Camera): void {
    this.beginFrame();
    scene.traverseVisible(o => this.collect(o));
    this.syncCollected(scene, camera);
  }

  /** Pack props collected during the visible-matrix pass, after late pose changes. */
  syncCollected(scene: THREE.Scene, camera: THREE.Camera, casters?: THREE.Object3D[]): void {
    // Reset counts on previously active buckets.
    for (let i = 0; i < this.activeBuckets.length; i++) {
      const b = this.activeBuckets[i]!;
      b.mesh.visible = false;
      b.mesh.count = 0;
      b.mesh.castShadow = false;
      b.prevCount = b.count;
      b.count = 0;
      b.dirty = false;
      b.hasNearShadow = false;
      b.hasInFrustum = false;
    }
    this.activeBuckets.length = 0;
    if (!this.sources.length) return;

    // Build frustum + camera world position once for per-instance culling.
    _projScreen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    _frustum.setFromProjectionMatrix(_projScreen);
    _camPos.setFromMatrixPosition(camera.matrixWorld);

    const sources = this.sources;
    for (let i = 0; i < sources.length; i++) {
      const m = sources[i]!;
      const mat = m.material;
      // Only batch single opaque undeformed materials; leave anything else on layer 0 for normal rendering.
      if (Array.isArray(mat) || !mat || mat.transparent || !m.geometry || m.userData.deformed) continue;
      // beforeDraw can detach, hide or release a prop after collection.
      if (!this.registered.has(m) || !isEffectivelyVisibleIn(m, scene)) continue;

      // Suppress individual rendering on layer 0 (opaque + shadow) while leaving XRAY_LAYER (4) untouched.
      if (m.layers.isEnabled(0)) {
        m.layers.disable(0);
        m.layers.enable(BATCHED_PROP_LAYER);
      }

      // Per-instance frustum + shadow-range cull (skipped when frustumCulled=false, e.g. shader warm-up props).
      const g = m.geometry;
      let nearShadow = m.castShadow;
      let inFrustum = true;
      if (m.frustumCulled) {
        if (!g.boundingSphere) g.computeBoundingSphere();
        const bs = g.boundingSphere;
        if (bs) {
          const te = m.matrixWorld.elements;
          // Max column length of upper 3x3 gives exact uniform/non-uniform scale bound.
          const sx2 = te[0]! * te[0]! + te[1]! * te[1]! + te[2]! * te[2]!;
          const sy2 = te[4]! * te[4]! + te[5]! * te[5]! + te[6]! * te[6]!;
          const sz2 = te[8]! * te[8]! + te[9]! * te[9]! + te[10]! * te[10]!;
          const maxScale = Math.sqrt(Math.max(sx2, sy2, sz2));
          const r = bs.radius * maxScale;
          const cx = te[0]! * bs.center.x + te[4]! * bs.center.y + te[8]! * bs.center.z + te[12]!;
          const cy = te[1]! * bs.center.x + te[5]! * bs.center.y + te[9]! * bs.center.z + te[13]!;
          const cz = te[2]! * bs.center.x + te[6]! * bs.center.y + te[10]! * bs.center.z + te[14]!;
          if (nearShadow) {
            const dx = cx - _camPos.x;
            const dy = cy - _camPos.y;
            const dz = cz - _camPos.z;
            const shadowRange = SHADOW_KEEP_RADIUS + r;
            nearShadow = dx * dx + dy * dy + dz * dz <= shadowRange * shadowRange;
          }
          _sphere.center.set(cx, cy, cz);
          _sphere.radius = r;
          inFrustum = _frustum.intersectsSphere(_sphere);
          if (!nearShadow && !inFrustum) continue;
        }
      }

      const cast = m.castShadow;
      const key = g.id * 1048576 + mat.id * 2 + (cast ? 1 : 0);
      let bucket = this.buckets.get(key);
      if (!bucket) {
        bucket = this.createBucket(key, g, mat, cast);
      }
      if (bucket.count === 0) this.activeBuckets.push(bucket);
      if (nearShadow) bucket.hasNearShadow = true;
      if (inFrustum) bucket.hasInFrustum = true;
      if (bucket.count >= bucket.capacity) this.growBucket(bucket);

      const dst = bucket.mesh.instanceMatrix.array as Float32Array;
      const src = m.matrixWorld.elements;
      const off = bucket.count * 16;
      // Once one soldier has moved the batch needs uploading. Copy the remaining
      // transforms directly, without comparing every component of every prop.
      if (!bucket.dirty) {
        for (let k = 0; k < 16; k++) {
          if (dst[off + k] !== Math.fround(src[k]!)) {
            bucket.dirty = true;
            break;
          }
        }
      }
      if (bucket.dirty) m.matrixWorld.toArray(dst, off);
      bucket.count++;
    }

    // Only revisit batches used this frame, regardless of how many LODs and
    // equipment combinations appeared earlier in the run.
    for (const bucket of this.activeBuckets) {
      const mesh = bucket.mesh;
      mesh.count = bucket.count;
      mesh.visible = true;
      mesh.castShadow = bucket.castShadow && bucket.hasNearShadow;
      if (mesh.castShadow) casters?.push(mesh);
      mesh.userData.shadowOnly = !bucket.hasInFrustum;
      if (bucket.dirty || bucket.count !== bucket.prevCount) {
        mesh.instanceMatrix.clearUpdateRanges();
        mesh.instanceMatrix.addUpdateRange(0, bucket.count * 16);
        mesh.instanceMatrix.needsUpdate = true;
      }
    }
  }

  private createBucket(key: number, geometry: THREE.BufferGeometry, material: THREE.Material, castShadow: boolean): Bucket {
    const capacity = INITIAL_CAPACITY;
    const mesh = new THREE.InstancedMesh(geometry, material, capacity);
    mesh.name = 'prop-batch';
    mesh.count = 0;
    mesh.visible = false;
    mesh.frustumCulled = false;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    mesh.userData.dynamicShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.group.add(mesh);
    const bucket: Bucket = {
      geometry, material, castShadow, mesh, capacity, count: 0, prevCount: 0, dirty: true,
      hasNearShadow: false, hasInFrustum: false,
    };
    this.buckets.set(key, bucket);
    return bucket;
  }

  private growBucket(bucket: Bucket): void {
    const nextCap = bucket.capacity * 2;
    const oldMesh = bucket.mesh;
    const nextMesh = new THREE.InstancedMesh(bucket.geometry, bucket.material, nextCap);
    nextMesh.name = 'prop-batch';
    nextMesh.count = bucket.count;
    nextMesh.visible = true;
    nextMesh.frustumCulled = false;
    nextMesh.castShadow = bucket.castShadow;
    nextMesh.receiveShadow = true;
    nextMesh.userData.dynamicShadow = true;
    nextMesh.matrixAutoUpdate = false;
    nextMesh.updateMatrix();
    nextMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    (nextMesh.instanceMatrix.array as Float32Array).set(
      (oldMesh.instanceMatrix.array as Float32Array).subarray(0, bucket.count * 16),
    );
    this.group.remove(oldMesh);
    oldMesh.dispose();
    this.group.add(nextMesh);
    bucket.mesh = nextMesh;
    bucket.capacity = nextCap;
    bucket.dirty = true;
  }

  dispose(): void {
    this.beginFrame();
    for (const bucket of this.buckets.values()) {
      this.group.remove(bucket.mesh);
      bucket.mesh.dispose();
    }
    this.buckets.clear();
    this.activeBuckets.length = 0;
  }
}
