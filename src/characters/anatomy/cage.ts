/**
 * Where a body's trunk bones lie (ribs, breast bone, spine, pelvis), as a table round his trunk in his bind pose: for each
 * height and each direction round him, how far out from his trunk's line the outermost bone is. The katana's opened body
 * (gore/sliced.ts `bodyWallOf`) reads it so the cavity's lining runs at his ribs and his spine, and they sit half in the
 * muscle of his body wall rather than floating in front of it. Built once a body type from its insides (`buildInterior`),
 * never in a frame.
 */
import * as THREE from 'three';
import { HumanoidBone as B } from '../rig';
import { Part } from './build';

export interface RibCage {
  /** Lowest height (bind, metres) and the height of a row. */
  readonly y0: number;
  readonly dy: number;
  readonly rows: number;
  /** Directions round him a row: angle 0 is his front (+Z), going toward his left (+X). */
  readonly cols: number;
  /** His trunk's line by row: x and z. */
  readonly axis: Float32Array;
  /** The outermost bone's distance from his trunk's line, by row and direction; 0 where none is. */
  readonly r: Float32Array;
  /** The rig's bind positions, three floats a bone: where a bone's own frame sits in the bind pose. */
  readonly bind: Float32Array;
}

const ROW = 0.02;
const COLS = 32;
/** Gaps filled between bones (rows between ribs, directions between a rib's end and the breast bone), in cells. */
const FILL_ROWS = 3;
const FILL_COLS = 3;
const TRUNK = new Set<number>([B.hips, B.spine, B.chest]);

const cache = new WeakMap<THREE.BufferGeometry, RibCage | null>();

/** What `cageCell` found last: the point's distance from the trunk's line (bind, metres). */
export const cageHit = { r: 0 };

/** The cell (row * cols + col) a bind-pose point falls in, its distance from the trunk's line in `cageHit.r`; -1 off it. */
export function cageCell(cage: RibCage, x: number, y: number, z: number): number {
  const row = Math.floor((y - cage.y0) / cage.dy);
  if (row < 0 || row >= cage.rows) return -1;
  const dx = x - cage.axis[row * 2]!;
  const dz = z - cage.axis[row * 2 + 1]!;
  const a = Math.atan2(dx, dz);
  const col = ((Math.round((a / (Math.PI * 2)) * cage.cols) % cage.cols) + cage.cols) % cage.cols;
  cageHit.r = Math.hypot(dx, dz);
  return row * cage.cols + col;
}

/**
 * The table for a body type's insides (bind pose, `aTint` alpha the part, skinned to the rig): his trunk bones only, a
 * limb's (and a collar bone reaching for the shoulder) left out by its skin. `bind` is the rig's bind positions.
 */
export function ribCageOf(interior: THREE.BufferGeometry, bind: readonly THREE.Vector3[]): RibCage | null {
  if (cache.has(interior)) return cache.get(interior)!;
  const cage = build(interior, bind);
  cache.set(interior, cage);
  return cage;
}

function build(interior: THREE.BufferGeometry, bind: readonly THREE.Vector3[]): RibCage | null {
  const pos = interior.getAttribute('position')?.array as Float32Array | undefined;
  const tint = interior.getAttribute('aTint')?.array as Uint8Array | undefined;
  const si = interior.getAttribute('skinIndex')?.array as Uint8Array | undefined;
  const sw = interior.getAttribute('skinWeight')?.array as Uint8Array | undefined;
  if (!pos || !tint || !si || !sw || bind.length <= B.neck) return null;
  const hips = bind[B.hips]!, spine = bind[B.spine]!, chest = bind[B.chest]!, neck = bind[B.neck]!;
  const y0 = hips.y - 0.14;
  const rows = Math.max(1, Math.ceil((neck.y + 0.02 - y0) / ROW));
  const axis = new Float32Array(rows * 2);
  // The trunk's line, through his hips, spine, chest and neck bones by height.
  const line = [hips, spine, chest, neck];
  for (let row = 0; row < rows; row++) {
    const y = y0 + (row + 0.5) * ROW;
    let k = 0;
    while (k < line.length - 2 && y > line[k + 1]!.y) k++;
    const a = line[k]!, b = line[k + 1]!;
    const t = THREE.MathUtils.clamp((y - a.y) / Math.max(b.y - a.y, 1e-4), 0, 1);
    axis[row * 2] = a.x + (b.x - a.x) * t;
    axis[row * 2 + 1] = a.z + (b.z - a.z) * t;
  }
  const bindArr = new Float32Array(bind.length * 3);
  bind.forEach((p, i) => p.toArray(bindArr, i * 3));
  const cage: RibCage = { y0, dy: ROW, rows, cols: COLS, axis, r: new Float32Array(rows * COLS), bind: bindArr };
  const r = cage.r;
  const n = pos.length / 3;
  for (let i = 0; i < n; i++) {
    if ((tint[i * 4 + 3]! & 7) !== Part.bone) continue;
    // Mostly on a trunk bone: not an arm's, a leg's, nor the head's.
    let trunk = 0;
    for (let j = 0; j < 4; j++) if (TRUNK.has(si[i * 4 + j]!)) trunk += sw[i * 4 + j]!;
    if (trunk < 200) continue;
    const at = cageCell(cage, pos[i * 3]!, pos[i * 3 + 1]!, pos[i * 3 + 2]!);
    if (at < 0) continue;
    if (cageHit.r > r[at]!) r[at] = cageHit.r;
  }
  // Between the ribs, and between a rib's end and the breast bone: the wall runs on across, so fill short gaps.
  const filled = new Float32Array(r);
  for (let col = 0; col < COLS; col++) {
    for (let row = 0; row < rows; row++) {
      if (r[row * COLS + col]! > 0) continue;
      let lo = -1, hi = -1;
      for (let k = 1; k <= FILL_ROWS; k++) {
        if (lo < 0 && row - k >= 0 && r[(row - k) * COLS + col]! > 0) lo = row - k;
        if (hi < 0 && row + k < rows && r[(row + k) * COLS + col]! > 0) hi = row + k;
      }
      if (lo >= 0 && hi >= 0) {
        const t = (row - lo) / (hi - lo);
        filled[row * COLS + col] = r[lo * COLS + col]! + (r[hi * COLS + col]! - r[lo * COLS + col]!) * t;
      }
    }
  }
  r.set(filled);
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < COLS; col++) {
      if (r[row * COLS + col]! > 0) continue;
      let lo = -1, hi = -1;
      for (let k = 1; k <= FILL_COLS; k++) {
        if (lo < 0 && r[row * COLS + ((col - k + COLS) % COLS)]! > 0) lo = k;
        if (hi < 0 && r[row * COLS + ((col + k) % COLS)]! > 0) hi = k;
      }
      if (lo >= 0 && hi >= 0) {
        const a = r[row * COLS + ((col - lo + COLS) % COLS)]!, b = r[row * COLS + ((col + hi) % COLS)]!;
        filled[row * COLS + col] = a + (b - a) * (lo / (lo + hi));
      }
    }
  }
  r.set(filled);
  return cage;
}
