/**
 * Motion passes between the detailed edge, the surrounding solid and
 * neighbouring regions. Everything here is a displacement from the rig.
 * Changing a pose does not by itself load a spring.
 */
import { Matrix4, Quaternion, Vector3 as V, type Object3D } from 'three';
import { splitBasis, type MaterialCuts, type SectionCuts } from './cutField';
import type { MaterialPatch } from './tissueCoupling';
import type { VolumeState } from './volumeField';
import { HEAD_REGION, regionOfBone, type VolumeShape } from './volumeShape';

const clamp = (v: number, max: number) => Math.max(0, Math.min(max, v));

/** A material point on a fitted hexahedron. Interpolate velocity with the
 * same weights used to scatter its reaction. No new nodes per contact. */
class Basis {
  readonly at = new Uint16Array(8);
  readonly w = new Float32Array(8);
  private intact?: Float32Array;
  bind(s: VolumeShape, x: number, y: number, z: number): void {
    const yf = clamp((y - s.base) * s.invHeight, s.y - 1);
    const j = Math.min(s.y - 2, Math.floor(yf)), b = yf - j;
    const r = s.rows, o = 4 * j;
    const cx = r[o] + (r[o + 4] - r[o]) * b;
    const cz = r[o + 1] + (r[o + 5] - r[o + 1]) * b;
    const ix = r[o + 2] + (r[o + 6] - r[o + 2]) * b;
    const iz = r[o + 3] + (r[o + 7] - r[o + 3]) * b;
    const xf = clamp((x - cx) * ix + (s.x - 1) / 2, s.x - 1);
    const zf = clamp((z - cz) * iz + (s.z - 1) / 2, s.z - 1);
    const i = Math.min(s.x - 2, Math.floor(xf)), k = Math.min(s.z - 2, Math.floor(zf));
    const a = xf - i, c = zf - k;
    for (let h = 0; h < 8; h++) {
      this.at[h] = 4 * (((j + (h >> 2)) * s.z + k + ((h >> 1) & 1)) * s.x + i + (h & 1));
      this.w[h] = (h & 1 ? a : 1 - a) * (h & 2 ? c : 1 - c) * (h & 4 ? b : 1 - b);
    }
  }

  /** A fitted joint can be shared by bodies with different cut histories.
   * Always start from the immutable rest weights. */
  restrict(cut: SectionCuts | undefined): void {
    if (this.intact) this.w.set(this.intact);
    if (!cut?.plane?.[this.at[0] >> 2]) return;
    this.intact ??= this.w.slice();
    splitBasis(cut.plane, this.at[0] >> 2, this.w, cut.junction?.[this.at[0] >> 2]);
  }

  gather(u: Float32Array, p: V): number {
    let x = 0, y = 0, z = 0, support = 0;
    for (let i = 0; i < 8; i++) {
      const a = this.at[i], w = this.w[i];
      x += u[a] * w;
      y += u[a + 1] * w;
      z += u[a + 2] * w;
      support += u[a + 3] * w;
    }
    p.set(x, y, z);
    return support;
  }

  scatter(m: VolumeState, force: V, scale: number): void {
    const v = m.v;
    let kept = 0;
    for (let i = 0; i < 8; i++) if (m.u[this.at[i] + 3]) kept += this.w[i];
    if (kept < 1e-6) return;
    const strength = scale / kept;
    for (let i = 0; i < 8; i++) {
      const a = this.at[i];
      if (!m.u[a + 3]) continue;
      const w = this.w[i] * strength;
      v[a] += force.x * w;
      v[a + 1] += force.y * w;
      v[a + 2] += force.z * w;
    }
  }
}

const strain = new V(), vel = new V(), diff = new V(), step = new V(), reaction = new V();
const m4 = new Matrix4(), toTrunk = new Quaternion(), toBranch = new Quaternion();

/** Fit once to the nodes at the root of a limb or neck. The closest torso
 * cell can straddle two rows, so a shoulder stays distributed over a
 * band even on very narrow characters. */
class Seam {
  readonly rows: Basis[] = [];
  readonly root: number;
  readonly owner: number;
  readonly start: number;
  constructor(body: VolumeShape, limb: VolumeShape) {
    const neck = limb.region === HEAD_REGION;
    const j = neck ? 0 : limb.y - 1, r = limb.rows, a = j * 4;
    this.start = 4 * j * limb.z * limb.x;
    this.root = limb.bones[j];
    const y = limb.base + j / limb.invHeight + (neck ? 0.012 : -0.012) * limb.scale;
    this.owner = body.bones[clamp(Math.round((y - body.base) * body.invHeight), body.y - 1)];
    for (let k = 0; k < limb.z; k++) for (let i = 0; i < limb.x; i++) {
      const b = new Basis();
      const x = r[a] + (i - (limb.x - 1) / 2) / r[a + 2];
      const z = r[a + 1] + (k - (limb.z - 1) / 2) / r[a + 3];
      b.bind(body, x, y, z);
      this.rows.push(b);
    }
  }

  exchange(body: VolumeState, limb: VolumeState, bones?: readonly Object3D[], cut?: SectionCuts): void {
    if ((!limb.hot && !body.hot) || !limb.u[this.start + 3]) return;
    const left = bones?.[this.owner], right = bones?.[this.root];
    if (left && right) {
      // The parent and child do not share the same axes in a pose. An
      // impulse on one side must be equal and opposite in world space.
      toTrunk.setFromRotationMatrix(m4.extractRotation(left.matrixWorld)).invert();
      toBranch.setFromRotationMatrix(m4.extractRotation(right.matrixWorld));
      toTrunk.multiply(toBranch).normalize();
      toBranch.copy(toTrunk).invert();
    } else {
      toTrunk.identity();
      toBranch.identity();
    }
    for (let i = 0; i < this.rows.length; i++) {
      const a = this.start + 4 * i, basis = this.rows[i];
      basis.restrict(cut);
      const k = basis.gather(body.u, strain) * limb.u[a + 3];
      if (k <= 0) continue;
      basis.gather(body.v, vel);
      diff.fromArray(limb.u, a).applyQuaternion(toTrunk).sub(strain);
      step.fromArray(limb.v, a).applyQuaternion(toTrunk).sub(vel);
      reaction.copy(diff).multiplyScalar(0.152 * k).addScaledVector(step, 0.055 * k);
      if (reaction.lengthSq() < 1e-14) continue;
      reaction.clampLength(0, 0.003);
      basis.scatter(body, reaction, 1);
      reaction.applyQuaternion(toBranch);
      limb.v[a] -= reaction.x;
      limb.v[a + 1] -= reaction.y;
      limb.v[a + 2] -= reaction.z;
      body.hot = limb.hot = true;
    }
  }
}

const anchors = [9, 10, 12, 14, 16] as const;
const fitted = new WeakMap<readonly VolumeShape[], readonly Seam[]>();
export interface MovingPatch extends MaterialPatch { readonly prev: readonly V[] }

/** The innermost disk carries shear through the material left at its
 * centre and four distinct shoulders. Store pre-solve velocity so an
 * incoming wave can pull an otherwise resting lip on the return pass. */
class Binding {
  private readonly basis = new Basis();
  private readonly before = new V();
  private readonly force = new V();
  private patch!: MovingPatch;
  private state!: VolumeState;
  private at = 0;
  private strength = 0;

  attach(p: MovingPatch, r: V, n: number, s: VolumeShape, m: VolumeState, strength: number, cut?: SectionCuts): void {
    this.patch = p;
    this.state = m;
    this.at = n;
    const c = p.cell!, [x, y, z] = p.axes;
    // Connect on the material side of the contact. A displaced point
    // cannot walk through its own backing to a different rest cell.
    diff.copy(x).multiplyScalar(r.x).addScaledVector(y, r.y).addScaledVector(z, r.z * 0.24);
    this.basis.bind(s, c.cx + diff.x * p.radius, c.cy + diff.y * p.radius, c.cz + diff.z * p.radius);
    if (cut?.plane) splitBasis(cut.plane, this.basis.at[0] >> 2, this.basis.w, cut.junction?.[this.basis.at[0] >> 2]);
    this.strength = this.basis.gather(m.u, diff) * strength;
    this.basis.gather(m.v, this.before);
    diff.subVectors(p.p[n], r).multiplyScalar(0.125);
    step.subVectors(p.p[n], p.prev[n]);
    diff.addScaledVector(step, 0.16);
    this.force.copy(x).multiplyScalar(diff.x).addScaledVector(y, diff.y).addScaledVector(z, diff.z)
      .multiplyScalar(p.radius * this.strength).clampLength(0, 0.0025);
  }

  push(): void {
    // A disk node represents a small part of the mass of its host cell.
    this.basis.scatter(this.state, this.force, 0.25);
  }

  receive(): void {
    // p is relative displacement. Subtract the motion of the accelerating
    // support, or the vertex shader would apply that acceleration twice.
    const p = this.patch, [x, y, z] = p.axes;
    this.basis.gather(this.state.v, vel);
    vel.sub(this.before).multiplyScalar(0.78 * this.strength).add(this.force).clampLength(0, 0.004);
    diff.set(vel.dot(x), vel.dot(y), vel.dot(z));
    p.p[this.at].addScaledVector(diff, -1 / p.radius);
  }
}

/** Reused by one body on the 120 Hz material clock. */
export class MaterialLinks {
  private readonly seams: readonly Seam[];
  private readonly bindings: Binding[] = [];
  private count = 0;
  constructor(private readonly shapes: readonly VolumeShape[], private readonly bones?: readonly Object3D[]) {
    let seams = fitted.get(shapes);
    if (!seams) {
      seams = shapes.slice(1).map(s => new Seam(shapes[0], s));
      fitted.set(shapes, seams);
    }
    this.seams = seams;
  }

  begin(regions: readonly (VolumeState | undefined)[], patches: readonly MovingPatch[], rest: readonly V[],
      mask: number, hidden?: Uint8Array, cuts?: MaterialCuts): void {
    this.count = 0;
    for (const p of patches) {
      const c = p.cell;
      if (!c || !(mask & (1 << c.bone)) || hidden?.[c.bone]) continue;
      const region = regionOfBone(c.bone), m = regions[region];
      if (!m?.hot) continue;
      const support = 0.25 + 0.75 * c.muscle;
      for (const n of anchors) {
        if (n === 9 ? !c.muscle : (c.breaks & (1 << (n - 2)))) continue;
        const link = this.bindings[this.count++] ??= new Binding();
        link.attach(p, rest[n], n, this.shapes[region], m, n === 9 ? c.muscle : support, cuts?.sections[region]);
      }
    }
    for (let i = 0; i < this.count; i++) this.bindings[i].push();
    const trunk = regions[0];
    if (trunk) for (let i = 0; i < this.seams.length; i++) {
      const branch = regions[i + 1];
      if (branch) this.seams[i].exchange(trunk, branch, this.bones, cuts?.sections[0]);
    }
  }

  end(): void {
    for (let i = 0; i < this.count; i++) this.bindings[i].receive();
  }
}
