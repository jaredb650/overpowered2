/**
 * The body's real holds (`src/player/holds.ts`) as the first-person arms and legs see them.
 *
 * A hold is a point in the world, and the world is drawn by one camera and the arms by another with a narrower view. So a
 * point is taken to the place in the arms' view that lands on the same pixel. That is what makes a palm look like it is on
 * the wall: it is drawn over the bit of wall it is on, whatever the head does. When the view turns away from it, the hand
 * leaves the picture, and the arm is folded away under it instead of being drawn across the middle.
 *
 * The rig runs before the camera in a frame. The look is this frame's already, straight from the player. The camera's own
 * lean, bob and field of view are last frame's, which is a difference no one can see.
 */
import * as THREE from 'three';
import type { Ctx, LimbHold } from '../../core/contracts';
import { clamp, smoothstep } from '../../core/math';

const _along = new THREE.Vector3();
const _back = new THREE.Vector3();
const _x = new THREE.Vector3();
const _z = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _e = new THREE.Euler(0, 0, 0, 'YXZ');

/** Depth the arms are drawn between, metres: a palm against the lens is all sleeve, and one far off is out of reach. */
const NEAR = 0.3;
const FAR = 0.85;
/** From the wrist to the middle of the palm, flat and closed, and from the bones to the skin of it. */
const PALM = 0.088;
const GRIP = 0.062;
const THICK = 0.03;
/** Lowest a kept hand is drawn, in half pictures under the middle. */
const KEEP = 0.62;

export class BodyView {
  private readonly eye = new THREE.Vector3();
  private readonly inv = new THREE.Quaternion();
  /** The head's offset from the eye last frame: bob, dip and the body layer's shift. */
  private readonly sway = new THREE.Vector3();
  private readonly lastEye = new THREE.Vector3();
  private seen = false;
  /** Across and up, one metre at one metre: how much smaller the arms' camera draws the same angle. */
  private k = 1;
  private tanX = 1;
  private tanY = 1;

  /** Once a frame, before any point is asked for. */
  frame(ctx: Ctx, tumble: number, tumbleRoll: number): void {
    const { camera, viewCamera } = ctx.render;
    const p = ctx.player;
    if (this.seen) this.sway.copy(camera.position).sub(this.lastEye).clampLength(0, 0.3);
    this.eye.copy(p.eye).add(this.sway);
    this.lastEye.copy(p.eye);
    this.seen = true;
    // A tumble turns the whole head: last frame's lean would hold some of it.
    const lean = tumble !== 0 ? tumbleRoll : camera.rotation.z;
    this.inv.setFromEuler(_e.set(p.pitch + tumble, p.yaw, lean)).invert();
    this.tanY = Math.tan((viewCamera.fov * Math.PI) / 360);
    this.tanX = this.tanY * viewCamera.aspect;
    this.k = this.tanY / Math.tan((camera.fov * Math.PI) / 360);
  }

  /** A direction in the world, in the view. */
  dir(world: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    return out.copy(world).applyQuaternion(this.inv);
  }

  /** A world point where the arms' camera draws it on the same pixel, at its own depth. */
  point(world: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    out.copy(world).sub(this.eye).applyQuaternion(this.inv);
    out.x *= this.k;
    out.y *= this.k;
    return out;
  }

  /**
   * The wrist of a hand on `hold`, and its turn. Returns how much of it is in the picture, 1 to 0: at 0 the arm is folded
   * down out of it, on its own side (`side` -1 left, +1 right).
   */
  hand(hold: LimbHold, side: number, outP: THREE.Vector3, outQ: THREE.Quaternion): number {
    this.point(hold.p, outP);
    const depth = -outP.z;
    // How far off the middle it is, in half pictures. At the side of the head or behind it, all the way out.
    const off = depth > 0.05 ? Math.max(Math.abs(outP.x) / (depth * this.tanX), Math.abs(outP.y) / (depth * this.tanY)) : 9;
    let shown = 1 - smoothstep(1.25, 2.1, off);
    if (depth > 0.05) {
      outP.multiplyScalar(clamp(depth, NEAR, FAR) / depth);
      // Just out of it at the bottom, and wanted in it: up to the edge.
      const low = -outP.y / (-outP.z * this.tanY);
      if (hold.keep && low > KEEP && low < 3.2) {
        outP.y = outP.z * this.tanY * (KEEP + (low - KEEP) * 0.06);
        shown = Math.max(shown, 1 - smoothstep(2.4, 3.2, low));
      }
    }
    this.turn(hold, outQ);
    const reach = PALM + (GRIP - PALM) * hold.curl;
    outP.addScaledVector(_along, -reach).addScaledVector(_back, THICK);
    if (shown < 1) {
      _x.set(side * 0.34, -0.72, -0.24);
      if (shown <= 0) outP.copy(_x);
      else outP.lerp(_x, 1 - shown);
    }
    return shown;
  }

  /** The turn of a hand or a boot on `hold`: fingers or toes along -Z, the back of it +Y. */
  turn(hold: LimbHold, outQ: THREE.Quaternion): void {
    this.dir(hold.back, _back).normalize();
    this.dir(hold.along, _along);
    _along.addScaledVector(_back, -_along.dot(_back));
    if (_along.lengthSq() < 1e-6) _along.set(0, 1, 0).addScaledVector(_back, -_back.y);
    _along.normalize();
    _z.copy(_along).negate();
    _x.crossVectors(_back, _z);
    outQ.setFromRotationMatrix(_m.makeBasis(_x, _back, _z));
  }
}
