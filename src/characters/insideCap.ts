/**
 * Gore overhaul 2b's cost cap on the inner body (docs/notes/characters.md, "The layer under the skin"). The full inner body
 * costs about 0.35 ms a body a frame on an M1 laptop (stage 1's estimate), and strips and bores put it on many more bodies
 * than before. Every body that has an inner body registers here once (`Character.showWounds`); gore ranks them each frame.
 */
import * as THREE from 'three';

/** What the cap needs of a body (`Character`). */
export interface InsideBody {
  readonly bones: readonly THREE.Object3D[];
  /** On the scene, opened, up close, with something to see the full inner body through. */
  wantsFullInside(): boolean;
  /** The full inner body, or past the cap its lighter level. */
  allowFullInside(full: boolean): void;
}

/** Bodies that have an inner body to draw. A body's inner body lives as long as the body's pooled instance. */
export const insideBodies: InsideBody[] = [];
const _rankBody: (InsideBody | null)[] = [];
const _rankDist: number[] = [];
const _rankAt = new THREE.Vector3();

/**
 * Of the opened bodies that want the full inner body, only the `most` nearest `eye` draw it; the rest draw its lighter
 * level (about 11,000 triangles to 28,000), which is what any body past the nearest level of detail draws. Once a frame,
 * from gore. Returns how many wanted it.
 */
export function rankInsides(eye: THREE.Vector3, most: number, bodies: readonly InsideBody[] = insideBodies): number {
  let n = 0;
  for (let i = 0; i < bodies.length; i++) {
    const c = bodies[i]!;
    if (!c.wantsFullInside()) continue;
    const d = _rankAt.setFromMatrixPosition(c.bones[0]!.matrixWorld).distanceToSquared(eye);
    // Insertion into a list kept nearest first: a few dozen bodies at most.
    let k = n++;
    while (k > 0 && _rankDist[k - 1]! > d) {
      _rankDist[k] = _rankDist[k - 1]!;
      _rankBody[k] = _rankBody[k - 1]!;
      k--;
    }
    _rankDist[k] = d;
    _rankBody[k] = c;
  }
  for (let i = 0; i < n; i++) {
    _rankBody[i]!.allowFullInside(i < most);
    _rankBody[i] = null;
  }
  return n;
}
