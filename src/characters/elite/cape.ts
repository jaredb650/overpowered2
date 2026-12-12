/**
 * The Advisor's half cape: a hanging sheet off his right shoulder, laid again every frame it is seen. It falls with the
 * world's down and a little with his own, stays behind his back, and lies out along the floor where it reaches it, so in
 * a kick, a dive or on a knee it folds with him instead of standing out like a blade or going under the ground. No
 * physics and no memory: what it looks like depends only on how he stands now.
 */
import * as THREE from 'three';

const COLS = 7;
const ROWS = 9;
/** Where it hangs from, on a 1.85 m body from the chest bone: along the top edge, inner to outer. */
const INNER: readonly [number, number, number] = [-0.14, 0.278, -0.15];
const OUTER: readonly [number, number, number] = [-0.429, 0.236, -0.136];
/** Per column, inner to outer: its length (uneven, so the hem hangs in points) and whether it is a fold's back. */
const LENGTH = [0.7, 0.79, 0.76, 0.94, 0.89, 1.045, 0.96];
const FOLD = [0, 1, 0, 1, 0, 1, 0];
/** How far behind the chest bone the sheet is held, at its top. */
export const CAPE_BEHIND = 0.15;
/** The rows the red line runs down, beside the outer edge. */
const LINE_FROM = 2;
const LINE_TO = 6;

const FACE = new THREE.Color(0x9c1729);
const BACK = new THREE.Color(0x420c1c);
const HEM = new THREE.Color(0x211b25);

export interface CapeGeometry {
  sheet: THREE.BufferGeometry;
  line: THREE.BufferGeometry;
}

export function capeGeometry(): CapeGeometry {
  const sheet = new THREE.BufferGeometry();
  const colors = new Float32Array(COLS * ROWS * 3);
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) (r === ROWS - 1 || c === COLS - 1 ? HEM : FOLD[c] ? BACK : FACE).toArray(colors, (r * COLS + c) * 3);
  }
  const index: number[] = [];
  for (let r = 0; r < ROWS - 1; r++) {
    for (let c = 0; c < COLS - 1; c++) {
      const a = r * COLS + c;
      index.push(a, a + COLS, a + 1, a + 1, a + COLS, a + COLS + 1);
    }
  }
  sheet.setAttribute('position', new THREE.BufferAttribute(new Float32Array(COLS * ROWS * 3), 3).setUsage(THREE.DynamicDrawUsage));
  sheet.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  sheet.setIndex(index);
  const line = new THREE.BufferGeometry();
  const n = LINE_TO - LINE_FROM + 1;
  const lineIndex: number[] = [];
  for (let r = 0; r < n - 1; r++) lineIndex.push(r * 2, r * 2 + 2, r * 2 + 1, r * 2 + 1, r * 2 + 2, r * 2 + 3);
  line.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 2 * 3), 3).setUsage(THREE.DynamicDrawUsage));
  line.setIndex(lineIndex);
  // Never culled by its own shape: it moves.
  sheet.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 2);
  line.boundingSphere = sheet.boundingSphere;
  return { sheet, line };
}

const _inv = new THREE.Matrix4();
const _down = new THREE.Vector3();
const _back = new THREE.Vector3();
const _p = new THREE.Vector3();
const _d = new THREE.Vector3();
const _w = new THREE.Vector3();
const _v = new THREE.Vector3();

/**
 * Lays the sheet for the chest it hangs on (`chest` its world matrix) over a floor at `floorY`, for a body of `scale`.
 * Positions are written in the chest's own space.
 */
export function layCape(g: CapeGeometry, chest: THREE.Matrix4, floorY: number, scale: number): void {
  const at = g.sheet.getAttribute('position') as THREE.BufferAttribute;
  _inv.copy(chest).invert();
  _down.set(0, -1, 0).transformDirection(_inv);
  // Behind him, level with the floor: where the sheet runs out to when it reaches it.
  _back.setFromMatrixColumn(chest, 2).negate().setY(0);
  if (_back.lengthSq() < 1e-4) _back.set(0, 0, 1);
  _back.normalize();
  // A body thrown down below where he stood takes the floor with it.
  const floor = Math.min(floorY, chest.elements[13]! - 0.12 * scale) + 0.014;
  for (let c = 0; c < COLS; c++) {
    const u = c / (COLS - 1);
    const seg = (LENGTH[c]! / (ROWS - 1)) * scale;
    _p.set(INNER[0] + (OUTER[0] - INNER[0]) * u, INNER[1] + (OUTER[1] - INNER[1]) * u, INNER[2] + (OUTER[2] - INNER[2]) * u).multiplyScalar(scale);
    _w.copy(_p).applyMatrix4(chest);
    // Rolling over, even its top can come to the floor.
    _v.copy(_p);
    if (_w.y < floor) _v.copy(_w.setY(floor)).applyMatrix4(_inv);
    at.setXYZ(c, _v.x, _v.y, _v.z);
    let laid = false;
    for (let r = 1; r < ROWS; r++) {
      const t = r / (ROWS - 1);
      if (!laid) {
        _d.copy(_down).multiplyScalar(0.72);
        _d.y -= 0.28;
        _d.x -= 0.01 + 0.19 * u;
        _d.z -= 0.05;
        _p.addScaledVector(_d.normalize(), seg);
        _p.z = Math.min(_p.z, -(CAPE_BEHIND + 0.06 * t) * scale);
        _w.copy(_p).applyMatrix4(chest);
        if (_w.y < floor) {
          _w.y = floor;
          _p.copy(_w).applyMatrix4(_inv);
          laid = true;
        }
      } else {
        _w.copy(_p).applyMatrix4(chest).addScaledVector(_back, seg);
        _w.y = floor;
        _p.copy(_w).applyMatrix4(_inv);
      }
      // Pleats down it, opening toward the hem.
      _v.copy(_p);
      if (!laid) _v.z -= FOLD[c]! * 0.062 * Math.min(1, t * 1.6) * scale;
      _w.copy(_v).applyMatrix4(chest);
      if (_w.y < floor) _v.copy(_w.setY(floor)).applyMatrix4(_inv);
      at.setXYZ(r * COLS + c, _v.x, _v.y, _v.z);
    }
  }
  at.needsUpdate = true;
  const line = g.line.getAttribute('position') as THREE.BufferAttribute;
  for (let r = LINE_FROM; r <= LINE_TO; r++) {
    for (const [side, share] of [[0, 0.38], [1, 0.54]] as const) {
      const a = r * COLS + (COLS - 2), b = a + 1;
      line.setXYZ(
        (r - LINE_FROM) * 2 + side,
        at.getX(a) + (at.getX(b) - at.getX(a)) * share,
        at.getY(a) + (at.getY(b) - at.getY(a)) * share,
        at.getZ(a) + (at.getZ(b) - at.getZ(a)) * share + 0.009 * scale,
      );
    }
  }
  line.needsUpdate = true;
}
