/**
 * Gore overhaul 2b's cost cap on the inner body (docs/notes/characters.md, "The layer under the skin"). The full inner body
 * costs about 0.35 ms a body a frame on an M1 laptop (stage 1's estimate), and strips and bores put it on many more bodies
 * than before. Every body that has an inner body registers here once (`Character.showWounds`); gore ranks them each frame.
 */
import * as THREE from 'three';
import { Gore4 } from '../core/gore4';
import { TISSUE_SETTLE } from './anatomy/tissueField';

/** What the cap needs of a body (`Character`). */
export interface InsideBody {
  readonly bones: readonly THREE.Object3D[];
  readonly inside?: THREE.SkinnedMesh | null;
  /** Seconds since a measured contact loaded a live patch. Absent once it has been retired. */
  readonly tissueAge?: number;
  readonly secondaryMotion?: boolean;
  stepTissue?(admitted: boolean): void;
  /** On the scene, opened, up close, with something to see the full inner body through. */
  wantsFullInside(): boolean;
  /** The full inner body, or past the cap its lighter level. */
  allowFullInside(full: boolean): void;
}

/** Bodies that have an inner body to draw. A body's inner body lives as long as the body's pooled instance. */
export const insideBodies: InsideBody[] = [];

/** Keep only the winners and a single insertion slot, even if an entire crowd is hit at once. */
class DetailSlots {
  private readonly bodies: (InsideBody | null)[] = new Array(49).fill(null); // DevFlags.insideCap goes up to 48
  private readonly distances = new Array<number>(49);
  private readonly ages = new Array<number>(49);
  private count = 0;

  constructor(private readonly decide: (body: InsideBody, admitted: boolean) => void) {}

  offer(c: InsideBody, d: number, age: number, most: number): void {
    let k = this.count++;
    while (k > 0 && (this.ages[k - 1]! > age || (this.ages[k - 1] === age && this.distances[k - 1]! > d))) {
      this.distances[k] = this.distances[k - 1]!;
      this.ages[k] = this.ages[k - 1]!;
      this.bodies[k] = this.bodies[k - 1]!;
      k--;
    }
    this.distances[k] = d;
    this.ages[k] = age;
    this.bodies[k] = c;
    if (this.count > most) {
      this.decide(this.bodies[--this.count]!, false);
      this.bodies[this.count] = null;
    }
  }

  finish(): void {
    for (let i = 0; i < this.count; i++) {
      this.decide(this.bodies[i]!, true);
      this.bodies[i] = null;
    }
    this.count = 0;
  }
}

const _meshes = new DetailSlots((c, admitted) => c.allowFullInside(admitted));
// Winners advance when drawn. A later hit starts a fresh patch even if this body lost a slot last frame.
const _motion = new DetailSlots((c, admitted) => { if (!admitted) c.stepTissue?.(false); });
const _rankAt = new THREE.Vector3(), _bounds = new THREE.Sphere(_rankAt);
const _frustum = new THREE.Frustum(), _projection = new THREE.Matrix4();
const CONTACT_RANGE = 8;

/**
 * At most `most` full meshes and `most` moving tissue bodies. A small opening can move while using the light mesh,
 * leaving a full mesh available for a larger opening. Nearby contacts come first, newest then nearest. Otherwise keep
 * the old stable distance order. Returns the number of full meshes requested, as before.
 */
export function rankInsides(eye: THREE.Vector3, most: number, bodies: readonly InsideBody[] = insideBodies, camera?: THREE.Camera): number {
  let wanted = 0, checkedView = false;
  for (let i = 0; i < bodies.length; i++) {
    const c = bodies[i]!;
    const full = c.wantsFullInside();
    const age = Gore4.tissue ? c.tissueAge : undefined;
    if (!full && age === undefined) continue;
    const d = _rankAt.setFromMatrixPosition(c.bones[0]!.matrixWorld).distanceToSquared(eye);
    let priority = Infinity;
    if (age !== undefined) {
      let near = most > 0 && age >= 0 && age < TISSUE_SETTLE && d <= CONTACT_RANGE * CONTACT_RANGE;
      if (near && camera?.isCamera && c.inside) {
        if (!checkedView) {
          _frustum.setFromProjectionMatrix(_projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
          checkedView = true;
        }
        // The interior may have just been attached and still have an identity world matrix. Its sphere follows the hips.
        _bounds.radius = c.inside.boundingSphere?.radius ?? 0;
        near = _frustum.intersectsSphere(_bounds);
      }
      if (near) {
        // A fall can keep a soft region moving after a shot has settled.
        // Keep every direct hit ahead of this secondary motion.
        priority = age + (c.secondaryMotion ? TISSUE_SETTLE : 0);
        _motion.offer(c, d, priority, most);
      } else c.stepTissue?.(false);
    }
    if (full) {
      _meshes.offer(c, d, priority, most);
      wanted++;
    }
  }
  _meshes.finish();
  _motion.finish();
  return wanted;
}
