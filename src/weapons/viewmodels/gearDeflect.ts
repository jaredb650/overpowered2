import { Box3, Matrix4, Triangle, Vector3, type Mesh, type Object3D } from 'three';
import { CG, type Ctx, type RayHit } from '../../core/contracts';
import { DevFlags } from '../../core/devflags';
import { Gore6 } from '../../core/gore6';
import type { Arm } from './arms';
import { coverBox, type GearSweep, sweepCover } from './gearSurface';

declare module '../../core/gameplay' {
  interface ViewmodelRig {
    /** Read-only query for local cosmetic debris after the world camera has moved. */
    readonly gearDeflect?: Pick<GearDeflect, 'begin' | 'cast' | 'normal' | 'motion' | 'glove'>;
  }
}

class Surface {
  mesh?: Mesh;
  box!: Box3;
  valid = false;
  readonly stretch = new Vector3();
  readonly last = new Matrix4();
  readonly pose = new Matrix4();
  readonly before = new Matrix4();
  readonly inverse = new Matrix4();
}

const transform = new Matrix4(), scale = new Vector3();
const from = new Vector3(), to = new Vector3(), point = new Vector3(), axis = new Vector3();
const span = new Box3();
const wall: RayHit = { point: new Vector3(), normal: new Vector3(), distance: 0, surface: 'concrete', collider: null };

const tri = new Triangle(), face = new Vector3(), center = new Vector3();
const touch = new Vector3(), separation = new Vector3();

/** Start in the latest surface frame so the sphere remains round even
 * when the projection stretches the model. Advance to a separating plane
 * through the nearest point. A face takes one step, a corner up to four. */
class Sweep implements GearSweep {
  readonly point = new Vector3();
  readonly normal = new Vector3();
  readonly origin = new Vector3();
  readonly travel = new Vector3();
  pose!: Matrix4;
  fraction = 1;
  radius = 0;
  readonly padding = new Vector3();
  budget = 0;

  test(a: Vector3, b: Vector3, c: Vector3): boolean {
    const { min, max } = span;
    if (Math.min(a.x, b.x, c.x) > max.x || Math.max(a.x, b.x, c.x) < min.x ||
        Math.min(a.y, b.y, c.y) > max.y || Math.max(a.y, b.y, c.y) < min.y ||
        Math.min(a.z, b.z, c.z) > max.z || Math.max(a.z, b.z, c.z) < min.z) return false;
    tri.set(a, b, c);
    tri.a.applyMatrix4(this.pose);
    tri.b.applyMatrix4(this.pose);
    tri.c.applyMatrix4(this.pose);
    tri.getNormal(face);
    const dist = separation.subVectors(this.origin, tri.a).dot(face);
    const approach = -this.travel.dot(face);
    if (dist < 0 || dist - Math.max(0, approach) * this.fraction > this.radius) return false;
    let t = dist > this.radius ? (dist - this.radius) / approach : 0;
    for (let i = 0; i < 4 && t < this.fraction; i++) {
      center.copy(this.origin).addScaledVector(this.travel, t);
      tri.closestPointToPoint(center, touch);
      const length = separation.subVectors(center, touch).length();
      const closing = -separation.dot(this.travel);
      if (closing <= 0) break;
      if (length <= this.radius + 0.00002) {
        if (t === 0) return false; // Already overlapping at the previous sample.
        this.fraction = t;
        this.point.copy(touch);
        // Shorten the remaining search to the first contact so far.
        span.makeEmpty().expandByPoint(from).expandByPoint(axis.lerpVectors(from, to, t)).expandByVector(this.padding);
        this.normal.copy(separation).normalize();
        return true;
      }
      t += (length - this.radius) * length / closing;
    }
    return false;
  }
}

/** The rig poses on player time. FX samples these same rigid surfaces on
 * world time, after the two cameras have their final transforms. */
export class GearDeflect {
  private readonly parts = Array.from({ length: 12 }, () => new Surface());
  private readonly hit = new Sweep();
  private readonly eye = new Vector3();
  private owner?: Object3D;
  private right!: Arm;
  private left!: Arm;
  private count = 0;
  private posed = -1;
  private sampled = -1;

  readonly normal = new Vector3();
  readonly motion = new Vector3();
  glove = false;

  pose(frame: number, owner: Object3D | undefined, right: Arm, left: Arm): void {
    if (!owner || this.owner !== owner) this.sampled = -1;
    this.posed = frame;
    this.owner = owner;
    this.right = right;
    this.left = left;
  }

  begin(ctx: Ctx): boolean {
    const { render, time } = ctx;
    const { camera, viewCamera } = render;
    const model = this.owner;
    if (!model?.visible || this.posed !== time.frame || time.paused || !Gore6.deflect ||
        !DevFlags.vmBlood || !DevFlags.closeSpatter || !DevFlags.returnSpray ||
        !render.viewScene.visible || render.qualityLevel === 0 || render.dynamicResolution?.starved) {
      this.sampled = -1;
      return false;
    }
    const continuous = this.sampled === time.frame - 1 && this.sampled >= 0;
    this.sampled = time.frame;
    // Projecting this point with the world camera now lands on the same
    // pixel as its view-scene counterpart, including a FOV change.
    const v = viewCamera.projectionMatrix.elements, w = camera.projectionMatrix.elements;
    scale.set(v[0] / w[0], v[5] / w[5], 1);
    transform.copy(camera.matrixWorld).scale(scale).multiply(viewCamera.matrixWorldInverse);
    this.eye.setFromMatrixPosition(camera.matrixWorld);
    this.count = 0;
    this.hand(this.right);
    this.hand(this.left);
    this.collect(model);
    for (let i = this.count; i < this.parts.length; i++) this.parts[i].mesh = undefined;
    this.hit.budget = 4096;
    return continuous;
  }

  private hand(arm: Arm): void {
    if (!arm.mesh.visible) return;
    const frame = arm.bones[3]!;
    frame.updateWorldMatrix(true, false);
    this.record(arm.mesh, frame);
  }

  private collect(node: Object3D): void {
    if (!node.visible || this.count === this.parts.length) return;
    if ((node as Mesh).geometry) this.record(node as Mesh, node);
    for (const child of node.children) this.collect(child);
  }

  private record(mesh: Mesh, frame: Object3D): void {
    const { material, geometry } = mesh;
    const box = coverBox(geometry);
    if (!box || box.isEmpty()) return;
    // The cached triangles cover a whole single-material mesh. A subset
    // or mixed group can contain hidden faces, so leave it out.
    if (Array.isArray(material) || !material.visible || (material.transparent && material.opacity <= 0) ||
        geometry.drawRange.start !== 0 || geometry.drawRange.count < geometry.index!.count) return;
    const p = this.parts[this.count++];
    p.valid = p.mesh === mesh;
    p.mesh = mesh;
    p.box = box;
    p.last.copy(p.pose);
    p.before.copy(p.inverse);
    p.pose.multiplyMatrices(transform, frame.matrixWorld);
    p.inverse.copy(p.pose).invert();
    // Exact axis-aligned half widths of a unit sphere after projection.
    const m = p.inverse.elements;
    p.stretch.set(Math.hypot(m[0], m[4], m[8]), Math.hypot(m[1], m[5], m[9]), Math.hypot(m[2], m[6], m[10]));
  }

  /** Intersect in each moving part's rest frame, then measure the travel
   * of the actual point that met the chip, including angular motion. */
  cast(ctx: Ctx, start: Vector3, end: Vector3, radius: number): number {
    const h = this.hit;
    if (h.budget <= 0 || start.distanceToSquared(this.eye) > 1.65 ** 2) return -1;
    h.fraction = 1;
    h.radius = radius;
    let surface: Surface | undefined;
    for (let i = 0; i < this.count; i++) {
      const p = this.parts[i];
      if (!p.valid) continue;
      from.copy(start).applyMatrix4(p.before);
      to.copy(end).applyMatrix4(p.inverse);
      h.padding.copy(p.stretch).multiplyScalar(radius);
      span.makeEmpty().expandByPoint(from).expandByPoint(axis.lerpVectors(from, to, h.fraction)).expandByVector(h.padding);
      if (!span.intersectsBox(p.box)) continue;
      h.pose = p.pose;
      h.origin.copy(from).applyMatrix4(p.pose);
      h.travel.subVectors(end, h.origin);
      if (sweepCover(p.mesh!.geometry, from, to, h)) surface = p;
      if (h.budget < 0) return -1;
    }
    if (!surface) return -1;
    from.copy(h.point).applyMatrix4(surface.inverse).applyMatrix4(surface.last);
    to.copy(h.point);
    this.motion.subVectors(to, from);
    if (this.motion.lengthSq() > 0.25 ** 2) return -1;
    point.lerpVectors(from, to, h.fraction);
    const camera = ctx.render.camera;
    axis.copy(point).applyMatrix4(camera.matrixWorldInverse);
    if (axis.z > -0.13) return -1;
    axis.applyMatrix4(camera.projectionMatrix);
    if (Math.abs(axis.x) > 1 || Math.abs(axis.y) > 1) return -1;
    // Overdrawn first-person geometry can extend through a close wall.
    // No reflection on its hidden side.
    axis.subVectors(point, this.eye);
    const distance = axis.length();
    if (ctx.physics.raycastInto(this.eye, axis.normalize(), distance, CG.World, wall)) return -1;
    this.normal.copy(h.normal);
    this.glove = !!surface.mesh!.geometry.attributes.skinIndex;
    return h.fraction;
  }
}
