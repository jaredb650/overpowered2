import type { Vector3 } from 'three';
import { HumanoidBone as B } from '../rig';
import { Gore6 } from '../../core/gore6';

/** One header and one fitted cross-section per row. Node displacement
 * follows in x, z, y order. All six blocks fit the existing bone texture. */
export const BODY_X = 5, BODY_Y = 7, BODY_Z = 4;
export const LIMB_X = 3, LIMB_Y = 6, LIMB_Z = 3;
export const BODY_WORDS = 1 + BODY_Y * (1 + BODY_X * BODY_Z);
export const LIMB_WORDS = 1 + LIMB_Y * (1 + LIMB_X * LIMB_Z);
export const HEAD_REGION = 5;
export const HEAD_X = 3, HEAD_Y = 4, HEAD_Z = 4;
export const HEAD_OFFSET = BODY_WORDS + 4 * LIMB_WORDS;
// Two samples per texel on the head. Only the lower corner of each
// cell needs a plane. The final texel has two spare components.
export const HEAD_PAIRS = HEAD_X * HEAD_Y * HEAD_Z / 2;
export const HEAD_CELLS = (HEAD_X - 1) * (HEAD_Y - 1) * (HEAD_Z - 1);
export const HEAD_WORDS = 1 + HEAD_Y + HEAD_PAIRS + Math.ceil(HEAD_CELLS / 4);
export const VOLUME_TEXELS = HEAD_OFFSET + (Gore6.tissue ? HEAD_WORDS : 0);

export function regionOfBone(b: number): number {
  return b >= B.hips && b <= B.chest ? 0 :
    (b === B.neck || b === B.head) && Gore6.tissue ? HEAD_REGION :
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
  readonly words: number;
  readonly invHeight: number;
  readonly corners: Float32Array;
  readonly links: Uint16Array;
  readonly crossing: Uint8Array;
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
    const head = region === HEAD_REGION;
    const x = this.x = head ? HEAD_X : region ? LIMB_X : BODY_X;
    const y = this.y = head ? HEAD_Y : region ? LIMB_Y : BODY_Y;
    const z = this.z = head ? HEAD_Z : region ? LIMB_Z : BODY_Z;
    this.offset = region ? BODY_WORDS + (region - 1) * LIMB_WORDS : 0;
    this.words = head ? HEAD_WORDS : region ? LIMB_WORDS : BODY_WORDS;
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
        if (head && j) this.anchoring[n] += 0.068;
        if (i) { edgeAt[n * 3] = edges.length / 2; edges.push(4 * n, 4 * (n - 1)); }
        if (k) { edgeAt[n * 3 + 1] = edges.length / 2; edges.push(4 * n, 4 * (n - x)); }
        if (j) { edgeAt[n * 3 + 2] = edges.length / 2; edges.push(4 * n, 4 * (n - z * x)); }
      }
    }
    this.links = Uint16Array.from(edges);
    this.crossing = new Uint8Array(edges.length / 2);
    for (let i = 0; i < edges.length; i += 2) {
      if (edges[i] - edges[i + 1] !== x * z * 4) continue;
      const row = Math.floor(edges[i] / (x * z * 4));
      if (this.bones[row] !== this.bones[row - 1]) this.crossing[i >> 1] = row;
    }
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
type Box = { min: readonly number[]; max: readonly number[] };
type Bounds = (bone: number, near?: (y: number) => boolean) => Box | null;
const between = (x: number, low: number, high: number) => Math.max(low, Math.min(high, x));

/** Match the same measured crest limit as the fitted skull. A mask may
 * extend the face but cannot move the entire volume off the neck. */
function headVolume(bind: readonly Vector3[], scale: number, bounds?: Bounds): VolumeShape {
  const head = bind[B.head]!, neck = bind[B.neck]!;
  const base = neck.y - 0.009 * scale;
  const crown = bounds?.(B.head)?.max[1] ?? head.y + 0.2 * scale;
  const top = between(crown, head.y + 0.13 * scale, head.y + 0.226 * scale);
  const sections: Section[] = [];
  for (let j = 0; j < HEAD_Y; j++) {
    const y = base + (top - base) * j / (HEAD_Y - 1);
    const box = bounds?.(B.head, v => Math.abs(v - y) < 0.071 * scale);
    const centre = j ? head : neck;
    const z = box ? (box.max[2] + box.min[2]) * 0.5 : centre.z;
    const rx = box ? (box.max[0] - box.min[0]) * 0.5 : 0.083 * scale;
    const rz = box ? (box.max[2] - box.min[2]) * 0.5 : 0.10 * scale;
    sections.push({ bone: j ? B.head : B.neck, x: centre.x,
      z: between(z, centre.z - 0.038 * scale, centre.z + 0.039 * scale),
      rx: between(rx, 0.059 * scale, (j ? 0.114 : 0.071) * scale),
      rz: between(rz, 0.068 * scale, (j ? 0.147 : 0.092) * scale) });
  }
  return new VolumeShape(HEAD_REGION, base, top, scale, sections);
}

/** Fit once per loaded humanoid from the measurements already used for its interior. */
export function fitVolumes(bind: readonly Vector3[], flesh: Float32Array, scale: number,
    low: number, high: number, sample: (y: number) => Slice, bounds?: Bounds): VolumeShape[] {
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
    const foot = root >= B.thighL, box = Gore6.tissue ? bounds?.(root + 2) : undefined;
    const reach = foot ? 0.064 : 0.119;
    const tip = box ? between(end.y - box.min[1], 0.023 * scale, reach * 1.18 * scale) : reach * scale;
    const y0 = end.y - (Gore6.tissue ? tip : 0.016 * scale), y1 = upper.y + 0.014 * scale;
    for (let j = 0; j < LIMB_Y; j++) {
      if (!j && Gore6.tissue) {
        const x = box ? (box.min[0] + box.max[0]) * 0.5 : end.x;
        const z = box ? (box.min[2] + box.max[2]) * 0.5 : end.z;
        const rx = box ? (box.max[0] - box.min[0]) * 0.5 : scale * 0.046;
        const rz = box ? (box.max[2] - box.min[2]) * 0.5 : scale * (foot ? 0.152 : 0.057);
        sections.push({ bone: root + 2, x: between(x, end.x - 0.04 * scale, end.x + 0.04 * scale),
          z: between(z, end.z - 0.056 * scale, end.z + 0.077 * scale),
          rx: between(rx, 0.034 * scale, 0.082 * scale),
          rz: between(rz, 0.046 * scale, scale * (foot ? 0.175 : 0.091)) });
        continue;
      }
      const y = y0 + (y1 - y0) * j / (LIMB_Y - 1);
      const bone = y < joint.y ? root + 1 : root;
      const a = bind[bone]!, b = bind[bone + 1]!;
      const f = Math.min(1, Math.max(0, (a.y - y) / Math.max(0.01, a.y - b.y)));
      const r = Math.max(0.023 * scale, flesh[bone]!) * 1.08;
      sections.push({ x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f, rx: r, rz: r, bone });
    }
    shapes.push(new VolumeShape(shapes.length, y0, y1, scale, sections));
  }
  if (Gore6.tissue) shapes.push(headVolume(bind, scale, bounds));
  return shapes;
}
