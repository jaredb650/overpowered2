/**
 * Lightweight far-batch proxy meshes for the six generic stumps (60-150 triangles each).
 *
 * A detailed stump is 3,900-5,800 triangles, which exceeds `FarTuning`'s per-corpse and per-limb batch slot budget
 * (`src/gore/far.ts`). When a settled corpse or severed partial head is baked into `FarBatch`, `Character.bakeFar` /
 * `SeveredPart.bakeFar` resolves these compact proxies via `registerFarPropGeometry` with `aColor` and `aMat` already
 * painted in sRGB bytes (skin/hood colours, dried dead-flesh look, blood stains, and char darkening).
 */
import * as THREE from 'three';
import { blob, fan, loft, Paint, ring, Soup, sstep, tissue } from './kit';
import { HEAD_C, headAt, NECK_AXIS_Z } from './head';
import { NECK_R } from './neck';
import type { StumpKind } from './index';

const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const UP = v3(0, 1, 0);
const RIGHT = v3(1, 0, 0);
const _pt = new Paint();

function yRing(n: number, y: number, rx: number, cz = 0, rz = rx): THREE.Vector3[] {
  return ring(v3(0, y, cz), UP, RIGHT, n, () => rx, rz / rx);
}

function farNeckColumn(s: Soup, top = 0.02): void {
  const rings: THREE.Vector3[][] = [];
  for (let i = 0; i <= 2; i++) {
    const t = i / 2;
    const y = -0.115 + (top + 0.115) * t;
    const r = NECK_R * (1.02 - 0.05 * t);
    rings.push(yRing(10, y, r, NECK_AXIS_Z));
  }
  loft(s, rings, (p, out) => tissue.neck(out).stain(sstep(-0.08, top, p.y) * 0.65));
}

function farBrainpan(): Soup {
  const s = new Soup();
  farNeckColumn(s, 0.02);
  const n = v3(0, 0.94, 0.34).normalize();
  const at = v3(0, 0.132, 0);
  blob(s, 10, 6, (d, out) => {
    headAt(d, 0, out);
    const over = (out.x - at.x) * n.x + (out.y - at.y) * n.y + (out.z - at.z) * n.z;
    if (over > 0) out.addScaledVector(n, -over);
  }, (p, out) => {
    const plane = (p.x - at.x) * n.x + (p.y - at.y) * n.y + (p.z - at.z) * n.z;
    if (plane > -0.004) return tissue.brain(out, 0.6).blood(0.45, 0.2);
    return tissue.head(out).stain(sstep(0.06, 0.13, p.y));
  });
  return s;
}

function farJaw(): Soup {
  const s = new Soup();
  farNeckColumn(s, 0.02);
  blob(s, 10, 5, (d, out) => {
    headAt(d, 0.004, out);
    if (out.y > 0.062) out.y = 0.062;
  }, (p, out) => {
    if (p.y > 0.058) return tissue.muscle(out, 0.45).blood(0.6, 0.35);
    return tissue.head(out).stain(sstep(0.0, 0.06, p.y));
  });
  return s;
}

function farShear(): Soup {
  const s = new Soup();
  farNeckColumn(s, 0.02);
  const n = v3(0.92, 0.38, 0.08).normalize();
  const at = v3(0.012, 0.1, 0);
  blob(s, 10, 6, (d, out) => {
    headAt(d, 0, out);
    const over = (out.x - at.x) * n.x + (out.y - at.y) * n.y + (out.z - at.z) * n.z;
    if (over > 0) out.addScaledVector(n, -over);
  }, (p, out) => {
    const plane = (p.x - at.x) * n.x + (p.y - at.y) * n.y + (p.z - at.z) * n.z;
    if (plane > -0.004) return tissue.brain(out, 0.55).blood(0.42, 0.15);
    return tissue.head(out).stain(sstep(-0.04, 0.02, p.x));
  });
  return s;
}

function farShell(): Soup {
  const s = new Soup();
  farNeckColumn(s, 0.02);
  blob(s, 10, 6, (d, out) => {
    headAt(d, 0, out);
    if (out.z > 0.015) out.z = 0.015;
  }, (p, out) => {
    if (p.z > 0.011) return tissue.muscle(out, 0.5).blood(0.65, 0.35);
    return tissue.head(out).stain(sstep(-0.05, 0.015, p.z));
  });
  return s;
}

function farSpike(): Soup {
  const s = new Soup();
  const collar: THREE.Vector3[][] = [];
  for (let i = 0; i <= 2; i++) {
    const t = i / 2;
    const y = -0.115 + 0.135 * t;
    const r = NECK_R * (1.02 - 0.12 * t);
    collar.push(yRing(10, y, r, NECK_AXIS_Z));
  }
  const collarIds = loft(s, collar, (p, out) => tissue.neck(out).stain(sstep(-0.07, 0.02, p.y) * 0.9));
  fan(s, collarIds[2]!, v3(0, 0.022, NECK_AXIS_Z), tissue.pool(_pt));
  // Bare spine spike
  const spine: THREE.Vector3[][] = [
    yRing(6, 0.01, 0.018, NECK_AXIS_Z - 0.02),
    yRing(6, 0.115, 0.013, NECK_AXIS_Z - 0.025),
  ];
  const spineIds = loft(s, spine, (_p, out) => tissue.bone(out, 0.7).blood(0.35));
  fan(s, spineIds[1]!, v3(0, 0.122, NECK_AXIS_Z - 0.025), tissue.bone(_pt, 0.7).blood(0.45));
  // Back skull shard
  const shard: THREE.Vector3[][] = [
    yRing(6, 0.015, 0.032, HEAD_C.z - 0.068, 0.016),
    yRing(6, 0.105, 0.024, HEAD_C.z - 0.088, 0.012),
    yRing(6, 0.165, 0.008, HEAD_C.z - 0.078, 0.006),
  ];
  const shardIds = loft(s, shard, (p, out) => (p.z < HEAD_C.z - 0.075 ? tissue.head(out).stain(0.75) : tissue.bone(out, 0.6).blood(0.55)));
  fan(s, shardIds[2]!, v3(0, 0.17, HEAD_C.z - 0.078), tissue.bone(_pt, 0.6).blood(0.55));
  return s;
}

function farNeckhole(): Soup {
  const s = new Soup();
  const rings: THREE.Vector3[][] = [];
  for (let i = 0; i <= 2; i++) {
    const t = i / 2;
    const y = -0.05 + 0.088 * t;
    const r = NECK_R * (1.03 - 0.04 * t);
    rings.push(yRing(12, y, r, 0));
  }
  const neckIds = loft(s, rings, (p, out) => tissue.neck(out).stain(sstep(-0.02, 0.035, p.y) * 0.85));
  fan(s, neckIds[2]!, v3(0, 0.04, 0), tissue.muscle(_pt, 0.4).blood(0.65, 0.3));
  // Pale vertebra hint in the center-back so even from afar it reads as an anatomical neck cut.
  const vert: THREE.Vector3[][] = [
    yRing(6, 0.036, 0.022, -0.014, 0.02),
    yRing(6, 0.052, 0.015, -0.014, 0.014),
  ];
  const vertIds = loft(s, vert, (_p, out) => tissue.bone(out, 0.75).blood(0.25));
  fan(s, vertIds[1]!, v3(0, 0.054, -0.014), tissue.bone(_pt, 0.75).blood(0.3));
  return s;
}

const farBuilders: Record<StumpKind, () => Soup> = {
  brainpan: farBrainpan,
  jaw: farJaw,
  shear: farShear,
  shell: farShell,
  spike: farSpike,
  neckhole: farNeckhole,
};

const farSoups = new Map<StumpKind, Soup>();

export function farSoup(kind: StumpKind): Soup {
  let s = farSoups.get(kind);
  if (!s) farSoups.set(kind, (s = farBuilders[kind]()));
  return s;
}

const _c = new THREE.Color();
const _blood = new THREE.Color(0.2, 0.004, 0.006);
const _deadDark = new THREE.Color(0.085, 0.022, 0.014);
const _deadPale = new THREE.Color(0.46, 0.42, 0.30);
const _deadMix = new THREE.Color();
const _char = new THREE.Color(0.055, 0.036, 0.028);

/** Paints a Soup's seen sRGB `aColor` and `aMat` byte attributes for `FarBatch` (`bakeProp`). */
export function bakeSeenAttributes(
  s: Soup,
  neckColor: THREE.ColorRepresentation,
  headColor: THREE.ColorRepresentation,
  look: 'fresh' | 'dead' = 'fresh',
  charred = false,
): { aColor: THREE.BufferAttribute; aMat: THREE.BufferAttribute } {
  const n = s.vertices;
  const colOut = new Uint8Array(n * 4);
  const matOut = new Uint8Array(n * 4);
  const neck = new THREE.Color(neckColor);
  const head = new THREE.Color(headColor);
  const dead = look === 'dead' ? 1 : 0;
  for (let i = 0; i < n; i++) {
    const wet = s.coat[i * 4]!;
    const wn = s.coat[i * 4 + 1]!;
    const wh = s.coat[i * 4 + 2]!;
    const soak = s.coat[i * 4 + 3]!;
    const bled = sstep(0.3, 0.7, soak);
    _c.setRGB(
      s.col[i * 3]! * (1 + (neck.r - 1) * wn) * (1 + (head.r - 1) * wh),
      s.col[i * 3 + 1]! * (1 + (neck.g - 1) * wn) * (1 + (head.g - 1) * wh),
      s.col[i * 3 + 2]! * (1 + (neck.b - 1) * wn) * (1 + (head.b - 1) * wh),
    ).lerp(_blood, bled * 0.94);
    if (dead > 0) {
      const lum = _c.r * 0.4 + _c.g * 0.4 + _c.b * 0.2;
      const pale = sstep(0.08, 0.5, lum);
      _deadMix.copy(_deadDark).lerp(_deadPale, pale).multiplyScalar(0.55 + lum * 0.9);
      const tinted = Math.max(wn, wh) * (1 - bled);
      _c.lerp(_deadMix, (1 - tinted) * 0.9);
    }
    if (charred) {
      const lum = _c.r * 0.4 + _c.g * 0.4 + _c.b * 0.2;
      const bone = s.tis[i * 4 + 2]!;
      _c.copy(_char).multiplyScalar(0.35 + lum * 1.6 + bone * 0.6);
    }
    _c.convertLinearToSRGB();
    colOut[i * 4] = Math.round(Math.min(1, _c.r) * 255);
    colOut[i * 4 + 1] = Math.round(Math.min(1, _c.g) * 255);
    colOut[i * 4 + 2] = Math.round(Math.min(1, _c.b) * 255);
    colOut[i * 4 + 3] = 255;
    const stumpWet = Math.max(wet, bled);
    const rough = charred ? 0.88 : (0.72 + (0.3 - 0.72) * stumpWet + dead * 0.22 * stumpWet);
    matOut[i * 4] = Math.round(Math.min(1, rough) * 255);
    matOut[i * 4 + 1] = 0;
    matOut[i * 4 + 2] = 0;
    matOut[i * 4 + 3] = 0;
  }
  return {
    aColor: new THREE.BufferAttribute(colOut, 4, true),
    aMat: new THREE.BufferAttribute(matOut, 4, true),
  };
}
