import { DynamicDrawUsage, InstancedBufferAttribute, Quaternion, Vector3, type BufferGeometry } from 'three';
import { Organ, type OrganInjury, type OrganSection } from '../characters/anatomy/organId';
import { Gore8 } from '../core/gore8';
import { Gore11 } from '../core/gore11';
import type { OrganKind } from './organs';
import { softMeshes } from './organSurfaces';
import { OrganPressure } from './organPressure';

const axis = new Vector3(), spin = new Vector3(), brake = new Vector3(), target = new Vector3();
const local = new Vector3(), inverse = new Quaternion(), zero = new Vector3();

// The broad end responds first. The liver wedge and the curved bag
// run along local X. The lung and the heart run along local Y.
const profiles = {
  lung:    { across: false, low: 21, high: 15 },
  liver:   { across: true,  low: 26, high: 16 },
  heart:   { across: false, low: 20, high: 29 },
  stomach: { across: true,  low: 22, high: 14 },
};

class End {
  private readonly lag = new Vector3();
  readonly speed = new Vector3();

  constructor(private readonly data: InstancedBufferAttribute, private readonly slot: number,
    private readonly span: number, private readonly rate: number) {}

  reset(): void {
    this.lag.setScalar(0);
    this.speed.setScalar(0);
    this.write(zero);
  }

  // The sign of the reciprocal half-length selects the local long axis.
  private write(offset: Vector3): void {
    this.data.setXYZW(this.slot, offset.x, offset.y, offset.z, this.span);
    this.data.needsUpdate = true;
  }

  advance(side: number, v: Vector3, resting: boolean, steps: number, h: number): boolean {
    // Carry momentum through a change of velocity. The ends trail a turn
    // in opposite directions. Fade gravity on the supported, lower end.
    this.speed.addScaledVector(brake, 0.85).clampLength(0, 9);
    target.copy(v).multiplyScalar(-0.016).addScaledVector(spin, side);
    if (resting) target.y -= 0.085 * (1 + side * axis.y);
    target.clampLength(0, 0.17);
    const k = this.rate;
    for (let i = 0; i < steps; i++) {
      this.speed.multiplyScalar(1 - 0.74 * k * h)
        .addScaledVector(target, k * k * h).addScaledVector(this.lag, -k * k * h);
      this.lag.addScaledVector(this.speed, h);
    }
    const settled = resting && this.lag.distanceToSquared(target) < 1e-6 && this.speed.lengthSq() < 0.0004;
    if (settled) {
      this.lag.copy(target);
      this.speed.setScalar(0);
    }
    local.copy(this.lag).applyQuaternion(inverse).clampLength(0, 0.26);
    this.write(local);
    return settled;
  }
}

/** Two world-space springs per loose organ slot. Only the membrane shader
 * reads their offsets. The rigid pose also drives the separate shadow pass. */
export class OrganInertia {
  section?: OrganSection;
  private readonly priorAxis = new Vector3();
  private readonly priorVelocity = new Vector3();
  private sleeping = false;

  private constructor(private readonly across: boolean, private readonly low: End, private readonly high: End,
    private readonly kind: OrganKind, private readonly slot: number, private readonly damage?: InstancedBufferAttribute,
    readonly pressure?: OrganPressure) {}

  static bind(kind: OrganKind, geometry: BufferGeometry, slots: { inertia?: OrganInertia }[]): void {
    const { across, low, high } = profiles[kind];
    const bounds = geometry.boundingBox!;
    const dim = across ? 'x' : 'y';
    const span = across ? -1 : 1;
    const buffer = (name: string) => {
      const attr = new InstancedBufferAttribute(new Float32Array(4 * slots.length), 4).setUsage(DynamicDrawUsage);
      geometry.setAttribute(name, attr);
      return attr;
    };
    const a = buffer('aOrganLow'), b = buffer('aOrganHigh');
    const seat = softMeshes() ? buffer('aOrganSeat') : null;
    const side = softMeshes() ? buffer('aOrganSide') : null;
    const damage = Gore8.organs ? buffer('aOrganDamage') : undefined;
    slots.forEach((slot, i) => {
      slot.inertia = new OrganInertia(across,
        new End(a, i, -span / bounds.min[dim], low),
        new End(b, i, span / bounds.max[dim], high),
        kind, i, damage, seat && side ? new OrganPressure(seat, side, i) : undefined);
    });
  }

  private direction(q: Quaternion): Vector3 {
    return axis.set(this.across ? 1 : 0, this.across ? 0 : 1, 0).applyQuaternion(q);
  }

  reset(q: Quaternion): void {
    this.section = undefined;
    if (this.damage?.getW(this.slot)) {
      this.damage.setXYZW(this.slot, 0, 0, 0, 0);
      this.damage.needsUpdate = true;
    }
    this.pressure?.reset();
    this.low.reset();
    this.high.reset();
    this.priorAxis.copy(this.direction(q));
    this.priorVelocity.setScalar(0);
    this.sleeping = false;
  }

  /** Project a fitted section onto the pool's different, shared topology.
   * A generic reveal can choose either lung. A named side must match. */
  inherit(injuries: readonly OrganInjury[] | undefined, left?: boolean): void {
    if (!this.damage || !injuries?.length) return;
    const id = this.kind === 'lung' ? (left === false ? Organ.lungR : Organ.lungL) : Organ[this.kind];
    const wound = injuries.find(i => i.id === id) ??
      (this.kind === 'lung' && left === undefined ? injuries.find(i => i.id === Organ.lungR) : undefined);
    if (!wound || !(wound.loss > 0) || !Number.isFinite(wound.x+wound.y+wound.z+wound.loss)) return;
    this.section = Gore11.shape ? wound.surface : undefined;
    this.mark(wound);
  }

  mark(wound: Pick<OrganInjury, 'x' | 'y' | 'z' | 'loss'>): void {
    if (!this.damage) return;
    const axis = local.set(wound.x, wound.y, wound.z);
    if (axis.lengthSq() < 1e-8) axis.set(0, 0, 1);
    axis.normalize();
    this.damage.setXYZW(this.slot, axis.x, axis.y, axis.z, Math.min(1, wound.loss));
    this.damage.needsUpdate = true;
  }

  quiver(p: Vector3, at: Vector3, strength: number): void {
    if (strength <= 0) return;
    const impulse = local.subVectors(p, at).normalize();
    this.low.speed.addScaledVector(impulse, 2.6 * strength).clampLength(0, 9);
    this.high.speed.addScaledVector(impulse, 2.6 * strength).clampLength(0, 9);
    this.sleeping = false;
  }

  advance(dt: number, q: Quaternion, velocity: Vector3, resting: boolean): void {
    if (dt <= 0 || (resting && this.sleeping)) return;
    const v = resting ? zero : velocity;
    brake.subVectors(this.priorVelocity, v);
    this.priorVelocity.copy(v);
    spin.subVectors(this.priorAxis, this.direction(q)).multiplyScalar(0.012 / dt);
    this.priorAxis.copy(axis);
    inverse.copy(q).invert();
    const time = Math.min(dt, 1 / 30), steps = Math.ceil(time * 120), h = time / steps;
    const low = this.low.advance(-1, v, resting, steps, h);
    const high = this.high.advance(1, v, resting, steps, h);
    this.sleeping = low && high;
  }
}

// Bend the already moving mesh into the two actual contact planes. Work
// relative to the instance centre, with normals in world space. The soft
// maximum gives a rounded lip instead of rows of coincident vertices.
const press = /* glsl */ `
  attribute vec4 aOrganSeat;
  attribute vec4 aOrganSide;
  void organSeat(inout vec3 p, inout vec3 n, vec4 plane, float knee) {
    float h = dot(p, plane.xyz) + plane.w;
    if (h >= knee || dot(plane.xyz, plane.xyz) < 0.5) return;
    float t = clamp(0.5 + 0.5 * h / knee, 0.0, 1.0);
    vec3 side = p - plane.xyz * dot(p, plane.xyz);
    float spread = 0.13 * (1.0 - t) * (1.0 - t);
    p += plane.xyz * (knee * t * t - h) + spread * side;
    // Cofactor of the compression and the spreading lip, with the
    // common transverse factor omitted. Keep a normal on the flat part.
    float ny = dot(n, plane.xyz);
    float grad = h > -knee ? 0.13 * (1.0 - t) / knee : 0.0;
    n = max(0.018, t) * (n - plane.xyz * ny)
      + plane.xyz * ((1.0 + spread) * ny + grad * dot(side, n));
  }
`;

// Carry the radial depression in the material frame, before the existing
// bending and contact planes. For p' = s(direction) * p, grad(s) is tangent.
// The inverse-transpose up to scale is I - grad(s) * p^T / s.
const recess = /* glsl */ `
      vOrganCut = vec2(0.0);
      ${Gore11.shape ? `
      // A negative marker belongs to a retained mesh. Its channel
      // already has cut walls. Keep those exact vertices and shade by depth.
      if (aOrganDamage.w < -0.5) {
        float lining = -1.0 - aOrganDamage.w;
        vOrganCut = vec2(lining > 0.0 ? 0.54 + 0.48 * lining : 0.21, 1.0 + lining);
      } else` : ''}
      if (aOrganDamage.w > 0.0) {
        vec3 dir = across ? aOrganDamage.yxz : aOrganDamage.xyz;
        float radius = max(1e-5, length(p));
        vec3 ray = p / radius;
        float d = dot(ray, dir);
        float loss = sqrt(aOrganDamage.w);
        float span = 0.19 + 0.96 * loss;
        float f = clamp((d - 1.0) / span + 1.0, 0.0, 1.0);
        float depth = min(0.62, 1.16 * loss);
        float s = 1.0 - 0.18 * loss - depth * f * f * (3.0 - 2.0 * f);
        vec3 grad = (-6.0 * depth * f * (1.0-f) / (span*radius)) * (dir - ray*d);
        n -= grad * (dot(n,p) / s);
        p *= s;
        vOrganCut = vec2(f, min(1.0, loss * 6.0));
      }
`;

/** Each end bends quadratically, with cubic compression along the long
 * axis. The transverse scale cancels the axial derivative, so det J = 1.
 * Both maps and their first derivatives agree at the fixed middle. */
export function deformOrgan(vertex: string): string {
  return vertex
    .replace('#include <common>', '#include <common>\nattribute vec4 aOrganLow;\nattribute vec4 aOrganHigh;' + (softMeshes() ? press : '') +
      (Gore8.organs ? '\nattribute vec4 aOrganDamage;\nvarying vec2 vOrganCut;' : ''))
    .replace('#include <defaultnormal_vertex>', /* glsl */ `
      bool across = aOrganLow.w < 0.0;
      vec3 p = across ? position.yxz : position;
      vec3 n = across ? objectNormal.yxz : objectNormal;
      ${Gore8.organs ? recess : ''}
      vec4 endLag = p.y < 0.0 ? aOrganLow : aOrganHigh;
      vec3 lag = across ? endLag.yxz : endLag.xyz;
      float u = p.y * abs(endLag.w);
      float k = 0.5 * lag.y * abs(u);
      // A newly cut tip can briefly pass the original half-length.
      float slope = max(0.12, 1.0 + 3.0 * k * u);
      float width = inversesqrt(slope);
      vec2 bend = lag.xz * u;
      vec2 derivative = 2.0 * bend - (3.0 * k * width / slope) * p.xz * abs(endLag.w);
      n.xz /= width;
      n.y = (n.y - dot(n.xz, derivative)) / slope;
      p.xz = p.xz * width + bend * p.y;
      p.y *= 1.0 + k * u;
      vec3 organPosition = across ? p.yxz : p;

      // World squash after rotation makes the instance columns oblique.
      // Use cofactors for the normal, including that non-orthogonal basis.
      mat3 m = mat3(instanceMatrix);
      mat3 cof = mat3(cross(m[1], m[2]), cross(m[2], m[0]), cross(m[0], m[1]));
      vec3 organNormal = cof * (across ? n.yxz : n);
      ${softMeshes() ? /* glsl */ `
        float detM = dot(m[0], cof[0]);
        if (detM > 1e-10 && (dot(aOrganSeat.xyz, aOrganSeat.xyz) + dot(aOrganSide.xyz, aOrganSide.xyz)) > 0.5) {
          vec3 offset = m * organPosition;
          float knee = max(0.002, 0.17 * length(m[1]));
          organSeat(offset, organNormal, aOrganSide, knee);
          organSeat(offset, organNormal, aOrganSeat, knee);
          organPosition = transpose(cof) * offset / detM;
        }
      ` : ''}
      vec3 transformedNormal = normalMatrix * organNormal;
    `)
    .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed = organPosition;');
}
