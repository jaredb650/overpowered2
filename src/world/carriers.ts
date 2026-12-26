/**
 * What holds things up when the building can fall (world/destruction.ts). After the clusters exist every prop, lamp, sign and ceiling
 * tile asks once what carries it. When a piece lets go, whatever it carried asks again at its own point: a wall that lost one cell
 * keeps the sign on the next one. Only when nothing is left there does the thing fall. What stands on a floor needs a floor: the wall
 * behind a cabinet does not hold it, and what stands on the ground stays. On a map with no clusters this does nothing.
 */
import * as THREE from 'three';
import type { StructuralCluster, StructuralNode } from './destruction';

/** The part of DestructionManager this needs. Both are absent on a build without them. */
export interface CarrierSource {
  /** Fires once when a piece stops being intact, not when it is only cut into cells. Returns the unsubscribe. */
  onRelease?(fn: (cluster: StructuralCluster, node: StructuralNode) => void): () => void;
  /** The intact piece nearest `point`, within `reach`, that `fit` accepts. */
  carrierAt?(point: THREE.Vector3, reach?: number, fit?: (node: StructuralNode) => boolean): StructuralNode | null;
}

export interface Carried {
  /** Where it is fixed or stands. */
  readonly point: THREE.Vector3;
  /** Nothing holds it any more. */
  fall(): void;
}

/** Released boxes looked at in one frame; a nuke's thousands go over several. */
const PER_FRAME = 48;
const _corner = new THREE.Vector3();
/** Lower than this a thing stands on the ground, which never goes. */
const GROUND = 0.1;
/** What is written by its middle, or hangs on rods, is this far at most from what holds it: a window pane, a skylight, a tube light. */
const FAR = 2.2, HIGH = 1.3;
/** Once something near it has gone, what stands on a floor needs floor this close to its middle: at 0.35 a chair stayed up beside the edge. */
const EDGE = 0.12;
const _q = new THREE.Quaternion();

/** The point of a piece nearest to `p`. */
function nearestOn(n: StructuralNode, p: THREE.Vector3): THREE.Vector3 {
  return p.clone().sub(n.basePos).applyQuaternion(_q.copy(n.baseQuat).invert()).clamp(n.half.clone().negate(), n.half).applyQuaternion(n.baseQuat).add(n.basePos);
}

/** A flat piece with its top at `y`: a floor for something standing there. */
const floorAt = (y: number) => (n: StructuralNode): boolean =>
  n.half.y < n.half.x && n.half.y < n.half.z && Math.abs(n.basePos.y + n.half.y - y) < 0.12;

export class Carriers {
  private carried: (Carried & { fit?: (node: StructuralNode) => boolean })[] = [];
  private readonly queue: THREE.Box3[] = [];
  private readonly off: (() => void) | undefined;

  /** `gone` hears the room every released piece took up. */
  constructor(private readonly source: CarrierSource, things: Iterable<Carried>, private readonly gone: (box: THREE.Box3) => void) {
    if (!source.onRelease || !source.carrierAt) return;
    for (const t of things) {
      const fit = floorAt(t.point.y);
      if (source.carrierAt(t.point, undefined, fit)) this.carried.push({ point: t.point, fall: () => t.fall(), fit });
      else if (Math.abs(t.point.y) > GROUND && source.carrierAt(t.point)) this.carried.push(t);
      else if (t.point.y > HIGH) {
        const far = source.carrierAt(t.point, FAR);
        if (far) this.carried.push({ point: nearestOn(far, t.point), fall: () => t.fall() });
      }
    }
    this.off = source.onRelease((_, node) => this.queue.push(boxOf(node)));
  }

  get count(): number { return this.carried.length; }

  update(): void {
    if (!this.queue.length) return;
    const boxes = this.queue.splice(0, PER_FRAME);
    for (const b of boxes) this.gone(b);
    const falling: Carried[] = [];
    this.carried = this.carried.filter(t => {
      if (!boxes.some(b => b.distanceToPoint(t.point) < 0.4) || this.source.carrierAt!(t.point, t.fit && EDGE, t.fit)) return true;
      falling.push(t);
      return false;
    });
    for (const t of falling) t.fall();
  }

  dispose(): void { this.off?.(); }
}

function boxOf(n: StructuralNode): THREE.Box3 {
  const box = new THREE.Box3();
  for (let i = 0; i < 8; i++) {
    box.expandByPoint(_corner.set(i & 1 ? n.half.x : -n.half.x, i & 2 ? n.half.y : -n.half.y, i & 4 ? n.half.z : -n.half.z).applyQuaternion(n.baseQuat).add(n.basePos));
  }
  return box;
}
