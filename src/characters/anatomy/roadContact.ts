import { Matrix4, Vector3, type Object3D } from 'three';
import { HumanoidBone as H } from '../rig';

const inverse = new Matrix4();
const p = new Vector3(), n = new Vector3(), t = new Vector3();
const b = new Vector3(), c = new Vector3(), old = new Vector3();

/**
 * One independent non-cutting scrape per body. The bumper leaves the first
 * imprint in its ordinary wound slot. The road can press on the opposite
 * side, several metres away, after that slot has been recycled.
 *
 * xyz is the original bind point, w the world time it caught. The second
 * texel stores the inward normal times wear and bone + angle in turns.
 */
export class RoadContact {
  until = -Infinity;
  constructor(readonly data: Float32Array, private readonly bind: readonly Vector3[],
      private readonly changed: () => void) {}

  get bone(): number { return Math.floor(this.data[7]!) - 1; }

  scrape(bone: number, joint: Object3D, point: Vector3, inward: Vector3, slip: Vector3,
         work: number, now: number): void {
    const rest = this.bind[bone];
    if (!rest || bone > H.footR || work <= 0 || now > this.until) return;
    inverse.copy(joint.matrixWorld).invert();
    p.copy(point).applyMatrix4(inverse).add(rest);
    n.copy(inward).transformDirection(inverse);
    t.copy(slip).transformDirection(inverse);
    if (Math.abs(t.dot(n)) > 0.98 || t.lengthSq() < 0.9 || n.lengthSq() < 0.9) return;
    const d = this.data;
    const spent = old.fromArray(d, 4).length();
    const follows = this.bone === bone && old.dot(n) > 0.72 * spent &&
      old.fromArray(d).distanceToSquared(p) < 0.125 ** 2;
    // Once a broad stroke is established, a brief heel tap cannot move
    // it. Several frames of slip strengthen a stroke in its own frame.
    if (!follows && work <= spent) return;
    const wear = Math.min(1, work + (follows ? spent : 0));
    if (!follows) {
      p.toArray(d);
      d[3] = now;
      if (Math.abs(n.y) < 0.9) c.set(0, 1, 0);
      else c.set(1, 0, 0);
      b.crossVectors(n, c).normalize();
      c.crossVectors(n, b);
      const turn = Math.atan2(t.dot(c), t.dot(b)) / (2 * Math.PI);
      d[7] = bone + 1 + Math.min(0.99999, turn - Math.floor(turn));
    } else {
      n.fromArray(d, 4).normalize();
      if (spent >= 0.99999) return;
    }
    n.multiplyScalar(wear).toArray(d, 4);
    this.changed();
  }
}
