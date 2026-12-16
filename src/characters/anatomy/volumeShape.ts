import type { Vector3 } from 'three';
import { HumanoidBone as B } from '../rig';

/** One header and one fitted cross-section per row. Node displacement
 * follows in x, z, y order. All five blocks fit the existing bone texture. */
export const BODY_X = 5, BODY_Y = 7, BODY_Z = 4;
export const LIMB_X = 3, LIMB_Y = 6, LIMB_Z = 3;
export const BODY_WORDS = 1 + BODY_Y * (1 + BODY_X * BODY_Z);
export const LIMB_WORDS = 1 + LIMB_Y * (1 + LIMB_X * LIMB_Z);
export const VOLUME_TEXELS = BODY_WORDS + 4 * LIMB_WORDS;

export function regionOfBone(b: number): number {
  return b >= B.hips && b <= B.chest ? 0 :
    b >= B.upperArmL && b <= B.footR ? 1 + Math.floor((b - B.upperArmL) / 3) : -1;
}

export interface Section {
  x: number;
  z: number;
  rx: number;
  rz: number;
  bone: number;
}

/** Shared immutable material frame. A cell is an eight-node volume between
 * adjacent fitted sections, including the lateral slope of the centreline.
 * Positions and gradient coefficients are in bind space. */
export class VolumeShape {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly offset: number;
  readonly invHeight: number;
  readonly corners: Float32Array;
  readonly links: Uint16Array;
  /** Once per archetype. A cut intersects the actual, sloping material
   * edges, including those shared between two pressure cells. */
  readonly positions: Float32Array;
  readonly cellEdges: Uint16Array;
  readonly rows: Float32Array;
  readonly bones: Uint8Array;
  readonly anchoring: Float32Array;
  readonly mask: number;

  constructor(readonly region: number, readonly base: number, top: number,
      readonly scale: number, sections: readonly Section[]) {
    const x = this.x = region ? LIMB_X : BODY_X;
    const y = this.y = region ? LIMB_Y : BODY_Y;
    const z = this.z = region ? LIMB_Z : BODY_Z;
    this.offset = region ? BODY_WORDS + (region - 1) * LIMB_WORDS : 0;
    this.invHeight = (y - 1) / Math.max(top - base, 0.05);
    this.rows = new Float32Array(y * 4);
    this.bones = new Uint8Array(y);
    this.anchoring = new Float32Array(x * y * z);
    this.positions = new Float32Array(x * y * z * 3);
    const edgeAt = new Uint16Array(this.positions.length);
    let mask = 0;
    const edges: number[] = [];
    for (let j = 0; j < y; j++) {
      const s = sections[j]!;
      mask |= 1 << s.bone;
      this.bones[j] = s.bone;
      this.rows.set([s.x, s.z, (x - 1) / (2 * s.rx), (z - 1) / (2 * s.rz)], j * 4);
      for (let k = 0; k < z; k++) for (let i = 0; i < x; i++) {
        const n = (j * z + k) * x + i;
        this.positions[3 * n] = s.x + (2 * i / (x - 1) - 1) * s.rx;
        this.positions[3 * n + 1] = this.base + j / this.invHeight;
        this.positions[3 * n + 2] = s.z + (2 * k / (z - 1) - 1) * s.rz;
        const r2 = (2 * i / (x - 1) - 1) ** 2 + (2 * k / (z - 1) - 1) ** 2;
        // An embedded core and the ends of each sleeve resist translation.
        this.anchoring[n] = 0.03 + 0.065 * Math.max(0, 1 - r2) + (j === 0 || j === y - 1 ? 0.04 : 0);
        if (i) { edgeAt[n * 3] = edges.length / 2; edges.push(4 * n, 4 * (n - 1)); }
        if (k) { edgeAt[n * 3 + 1] = edges.length / 2; edges.push(4 * n, 4 * (n - x)); }
        if (j) { edgeAt[n * 3 + 2] = edges.length / 2; edges.push(4 * n, 4 * (n - z * x)); }
      }
    }
    this.links = Uint16Array.from(edges);
    this.mask = mask;
    this.corners = new Float32Array((x - 1) * (y - 1) * (z - 1) * 8 * 4);
    this.cellEdges = new Uint16Array(this.corners.length / 32 * 12);
    let face = 0;
    let at = 0;
    for (let j = 0; j < y - 1; j++) {
      const a = sections[j]!, b = sections[j + 1]!;
      const dx = (a.rx + b.rx) / (x - 1), dz = (a.rz + b.rz) / (z - 1);
      for (let k = 0; k < z - 1; k++) for (let i = 0; i < x - 1; i++) {
        const driftX = b.x - a.x + (b.rx - a.rx) * ((2 * i + 1) / (x - 1) - 1);
        const driftZ = b.z - a.z + (b.rz - a.rz) * ((2 * k + 1) / (z - 1) - 1);
        // First variation of cell volume. The eight gradients sum to zero
        // so the pressure response alone cannot translate the whole cell.
        let sum = 0;
        for (let c = 0; c < 8; c++) {
          const u = c & 1, v = c >> 1 & 1, w = c >> 2;
          const gx = (2 * u - 1) / dx, gz = (2 * v - 1) / dz;
          const gy = (2 * w - 1 - gx * driftX - gz * driftZ) * this.invHeight;
          const vertex = ((j + w) * z + k + v) * x + i + u;
          this.corners[at++] = 4 * vertex;
          if (u) this.cellEdges[face++] = edgeAt[vertex * 3];
          if (v) this.cellEdges[face++] = edgeAt[vertex * 3 + 1];
          if (w) this.cellEdges[face++] = edgeAt[vertex * 3 + 2];
          this.corners[at++] = gx;
          this.corners[at++] = gy;
          this.corners[at++] = gz;
          sum += gx * gx + gy * gy + gz * gz;
        }
        const norm = 1 / Math.sqrt(sum);
        for (let n = at - 32; n < at; n += 4) {
          this.corners[n + 1] *= norm;
          this.corners[n + 2] *= norm;
          this.corners[n + 3] *= norm;
        }
      }
    }
  }
}

type Slice = { halfX: number; front: number; back: number };

/** Fit once per loaded humanoid from the measurements already used for its interior. */
export function fitVolumes(bind: readonly Vector3[], flesh: Float32Array, scale: number,
    low: number, high: number, sample: (y: number) => Slice): VolumeShape[] {
  const body: Section[] = [];
  for (let j = 0; j < BODY_Y; j++) {
    const y = low + (high - low) * j / (BODY_Y - 1);
    const s = sample(y);
    body.push({ x: 0, z: (s.front + s.back) * 0.5,
      rx: Math.max(scale * 0.075, s.halfX), rz: Math.max(scale * 0.055, (s.front - s.back) * 0.5),
      bone: y < bind[B.spine]!.y ? B.hips : y < bind[B.chest]!.y ? B.spine : B.chest });
  }
  const shapes = [new VolumeShape(0, low, high, scale, body)];
  for (const root of [B.upperArmL, B.upperArmR, B.thighL, B.thighR]) {
    const upper = bind[root]!, joint = bind[root + 1]!, end = bind[root + 2]!;
    const sections: Section[] = [];
    const y0 = end.y - 0.016 * scale, y1 = upper.y + 0.014 * scale;
    for (let j = 0; j < LIMB_Y; j++) {
      const y = y0 + (y1 - y0) * j / (LIMB_Y - 1);
      const bone = y < joint.y ? root + 1 : root;
      const a = bind[bone]!, b = bind[bone + 1]!;
      const f = Math.min(1, Math.max(0, (a.y - y) / Math.max(0.01, a.y - b.y)));
      const r = Math.max(0.023 * scale, flesh[bone]!) * 1.08;
      sections.push({ x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f, rx: r, rz: r, bone });
    }
    shapes.push(new VolumeShape(shapes.length, y0, y1, scale, sections));
  }
  return shapes;
}
