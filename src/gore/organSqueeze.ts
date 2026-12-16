import type RAPIER from '@dimforge/rapier3d-compat';
import { Quaternion, Vector3 } from 'three';
import { CG, type Ctx } from '../core/contracts';
import { DevFlags } from '../core/devflags';
import { Gore6 } from '../core/gore6';
import { clamp } from '../core/math';
import type { FlyingPiece } from './partingFilm';
import type { OrganPiece, OrganPressure } from './organPressure';
import { softMeshes } from './organSurfaces';

type Collider = RAPIER.Collider;
export type PressedPiece = OrganPiece & FlyingPiece & { readonly born: number };

export interface OrganPress {
  readonly support: Collider;
  readonly root: Vector3;
  readonly foot: Vector3;
  readonly point: Vector3;
  readonly normal: Vector3;
  readonly jet: Vector3;
  readonly ink: number;
}

const localA = new Vector3(), localB = new Vector3(), n = new Vector3();
const a = new Vector3(), b = new Vector3(), delta = new Vector3();
const half = new Vector3(), centre = new Vector3(), q = new Quaternion();

/** A deceleration selects candidates. Only a closing, loaded pair can
 * actually express liquid. Both feet of the bridge stay in local space. */
export class OrganSqueeze {
  private readonly others: Collider[] = [];
  private readonly root = new Vector3();
  private readonly foot = new Vector3();
  private readonly normal = new Vector3();
  private load = 0;
  private tick = -1;
  private searches = 0;
  private pairs = 0;
  private readonly point = new Vector3();
  private readonly jet = new Vector3();

  private readonly collect = (other: Collider): void => {
    if (this.others.length < 3 && (other.collisionGroups() >>> 16 & CG.World) && !other.isSensor()) this.others.push(other);
  };

  // Use the impulse-weighted centre of a broad landing. Picking just
  // one corner would make the outlet jump by a whole face on a flat hit.
  private readonly read = (m: RAPIER.TempContactManifold, flipped: boolean): void => {
    m.normal(n);
    if (!flipped) n.negate();
    if (n.y < 0.60 || delta.dot(n) < 1.25) return;
    let load = 0;
    a.setScalar(0);
    b.setScalar(0);
    for (let i = 0; i < m.numContacts(); i++) {
      const weight = m.contactImpulse(i);
      if (!(weight > 0) || !m.localContactPoint1(i, localA) || !m.localContactPoint2(i, localB)) continue;
      a.addScaledVector(flipped ? localB : localA, weight);
      b.addScaledVector(flipped ? localA : localB, weight);
      load += weight;
    }
    if (!(load > this.load)) return;
    this.load = load;
    this.normal.copy(n);
    this.root.copy(a).divideScalar(load);
    this.foot.copy(b).divideScalar(load);
  };

  sample(ctx: Ctx, piece: PressedPiece, pressure: OrganPressure, body: RAPIER.RigidBody,
    vx: number, vy: number, vz: number): void {
    const { physics, render, time } = ctx;
    const age = time.elapsed - piece.born;
    if (!Gore6.squeeze || !Gore6.liquid || !softMeshes() || !DevFlags.liquidSheets || !ctx.fx?.organPress ||
        piece.dry || !pressure.ink || age < 0.035 || age >= 8 || (physics as { stepped?: boolean }).stepped === false ||
        (render.qualityLevel ?? 0) < 2 || render.dynamicResolution?.starved ||
        !render.camera || render.camera.position.distanceToSquared(piece.p) > 49) return;
    delta.set(piece.v.x - vx, piece.v.y - vy, piece.v.z - vz);
    if (delta.lengthSq() < 1.25 ** 2) return;
    if (this.tick !== time.elapsed) {
      this.tick = time.elapsed;
      this.searches = 3;
      this.pairs = 6;
    }
    if (!this.searches || !this.pairs) return;
    this.searches--;
    const own = body.collider(0);
    const { world, R } = physics;
    world.contactPairsWith(own, this.collect);
    this.load = 0;
    let support: Collider | undefined;
    for (const other of this.others) {
      if (!this.pairs || other.shapeType() !== R.ShapeType.Cuboid) continue;
      const prior = this.load;
      this.pairs--;
      world.contactPair(own, other, this.read);
      if (this.load > prior) support = other;
    }
    this.others.length = 0;
    if (!support || !support.halfExtents(half)) return;

    const { point, foot, root, normal, jet } = this;
    const impact = Math.min(delta.dot(normal), this.load / body.mass());
    if (!(impact > 1.25)) return;
    // Rapier can solve a predictive point while the surfaces are still
    // apart. Require the actual top face under the fitted piece.
    support.rotation(q);
    support.translation(centre);
    if (n.set(0, 1, 0).applyQuaternion(q).dot(normal) < 0.999 ||
        Math.abs(foot.y - half.y) > 0.005 || Math.abs(foot.x) > half.x + 0.001 || Math.abs(foot.z) > half.z + 0.001) return;
    foot.set(clamp(foot.x, -half.x, half.x), half.y, clamp(foot.z, -half.z, half.z));
    point.copy(foot).applyQuaternion(q).add(centre);
    a.copy(root).applyQuaternion(piece.q).add(piece.p).sub(point);
    if (a.dot(normal) > 0.022 || a.dot(normal) < -piece.size) return;

    // Incoming slip favours the leading edge. A tilted corner vents
    // outward from the centre of pressure. Remove support spin as well
    // as translation, so a moving tray can reverse the flow.
    jet.set(vx, vy, vz);
    const moving = support.parent();
    if (moving) {
      moving.velocityAtPoint(point, b);
      jet.sub(b);
    }
    ctx.fx.wetLanding?.(support, point, normal, jet, impact, piece.size * 0.86);
    jet.addScaledVector(a.subVectors(point, piece.p), 1.6 / piece.size).projectOnPlane(normal);
    if (jet.lengthSq() < 0.04) jet.set(1, 0, 0).applyQuaternion(piece.q).projectOnPlane(normal);
    if (jet.lengthSq() < 0.04) jet.set(0, 0, 1).applyQuaternion(piece.q).projectOnPlane(normal);
    const load = clamp((impact - 1.25) / 5.2);
    jet.setLength(1.5 + 2.1 * load);
    // A piece has one wet charge. What hasn't escaped at this press
    // stays in the tissue, even if FX is saturated or the piece rebounds.
    const ink = pressure.ink * (0.24 + 0.76 * load) * Math.min(1, (8 - age) / 6);
    pressure.ink = 0;
    if (ink >= 0.055) ctx.fx.organPress(piece, { support, root, foot, point, normal, jet, ink });
  }
}
