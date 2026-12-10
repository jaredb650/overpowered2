/**
 * The katana's gash along the blade's line (owner, 2026-12-06: "instead of generic blood stickers ... draw a line across
 * their body that creates a wound that looks like sliced flesh, looks 3D"). A katana hit that cuts nothing off leaves one
 * gash where the swing's cut plane crossed the skin facing the swing, the whole way across what it met (at most `maxHalf`
 * either side), carved into the body by the wound list's gash (`WoundKind.gash`: a slot cut through the skin into the meat,
 * narrowing to a point at both ends).
 *
 * `bladeLine` finds that line on the body's hit capsules: from the struck point it walks along the plane, square to the way
 * the blade was looking, `step` at a time each way, a ray along that way finding the body at each step. It stops where the
 * body ends, where the surface jumps (an arm in front of the chest is a part of its own), where the body has turned away from
 * the blade (`turn` deeper than the struck point), or where it reaches another limb. Pure: capsules only, nothing allocated,
 * tested in Node (`bladeGash.test.ts`). Gore draws it (`wounds.ts` `katanaGash`).
 */
import * as THREE from 'three';
import type { Object3D } from 'three';
import { boneRay, rayBones } from './raycast';
import type { RigInfo } from './rigInfo';
import type { DamageInfo } from '../core/contracts';
import { DevFlags } from '../core/devflags';
import { isClaymoreSource, isKatanaSource } from '../audio/severSound';

export const GASH = {
  /** Metres between the rays that find the line. */
  step: 0.015,
  /** Half the longest gash: 45 cm end to end. */
  maxHalf: 0.225,
  /** A step further from the eye than this past the last is a part of its own (an arm held across the chest). */
  jump: 0.06,
  /** Past this much deeper than the struck point the body has turned away from the blade: the gash ends. */
  turn: 0.09,
  /** The shortest gash: a swing that only nicks him still opens this much. */
  minHalf: 0.055,
  /** Half its width in the middle (it narrows to a point at each end): 3.7 cm open on a light cut, 4.8 cm on a heavy/kill cut. */
  radius: { light: 0.0185, heavy: 0.024 },
  /** How far into the meat it is cut. */
  depth: { light: 0.062, heavy: 0.088 },
  ragged: 0.14,
  /** Blood from its lower lip: a bleed every this many metres of gash, at most `lips`, the middle ones heavier. */
  lipEvery: 0.075,
  lips: 5,
  /** The soak round each of those, as a share of a plain wound's: rich crimson lips feeding visible runs down the body. */
  soak: 0.72,
  /**
   * The farthest that soak reaches past the lip it bleeds from, metres, however much he has bled (`BleedWoundOptions.soakMost`):
   * reads clearly along the cut at combat distance without turning the whole chest into one flat coat.
   */
  soakMost: 0.034,
} as const;

/** The soak a katana's wound bleeds with, wherever its bleed is started: tight at the cut (`GASH.soakMost`). */
const BLADE_SOAK = { soak: GASH.soak, soakMost: GASH.soakMost } as const;

/**
 * For any bleed a katana hit starts (its gash's lips, a hit that found no gash, the damage model's heavy bleed, a soldier's
 * wound record): the soak share and limit to pass to `bleedWound`, or undefined for every other weapon (owner, 2026-12-06:
 * a katana leaves cuts and thin streaks, not a coat of blood over his chest).
 */
export function bladeSoak(source: string): { readonly soak: number; readonly soakMost: number } | undefined {
  return isKatanaSource(source) || isClaymoreSource(source) ? BLADE_SOAK : undefined;
}

/** A hit the gash is drawn for: a katana or claymore edge (not its thrust) with the plane its swing cut on. */
export function bladeGashes(d: Pick<DamageInfo, 'type' | 'source' | 'slicePlaneNormal'>): boolean {
  return DevFlags.bladeGash && d.type === 'slash' && !!d.slicePlaneNormal && (isKatanaSource(d.source) || isClaymoreSource(d.source))
    && d.source !== 'sword_stab' && d.source !== 'sword_flurry' && d.source !== 'greatsword_stab' && d.source !== 'greatsword_flurry';
}

export interface GashLine {
  /** The two ends, on the capsules. */
  readonly a: THREE.Vector3;
  readonly b: THREE.Vector3;
  /** Where the wound's slot is centred: between the ends, a little under the skin it was found on. */
  readonly centre: THREE.Vector3;
  /** Along the line, unit, and into the body (the way the blade was looking, in the plane), unit. */
  readonly along: THREE.Vector3;
  readonly into: THREE.Vector3;
  /** Half the length, metres. */
  half: number;
  /** The bone struck at the middle. */
  bone: number;
  /** Where its lower lip bleeds from (`lipCount` of them, x y z each) and the bone under each. */
  readonly lips: Float32Array;
  readonly lipBones: Int8Array;
  lipCount: number;
}

export const newGashLine = (): GashLine => ({
  a: new THREE.Vector3(), b: new THREE.Vector3(), centre: new THREE.Vector3(), along: new THREE.Vector3(), into: new THREE.Vector3(), half: 0, bone: -1,
  lips: new Float32Array(GASH.lips * 3), lipBones: new Int8Array(GASH.lips), lipCount: 0,
});

/** Which part a bone is on, for a humanoid's 17 bones: the trunk and head, or one limb. Any other rig is all one part. */
export function partOf(bone: number, humanoid: boolean): number {
  if (!humanoid) return 0;
  return bone <= 4 ? 0 : bone <= 7 ? 1 : bone <= 10 ? 2 : bone <= 13 ? 3 : 4;
}

const _o = new THREE.Vector3();
const _p = new THREE.Vector3();

/**
 * The gash line of a cut by the plane with normal `normal` through `point`, the blade looking along `view`, on the body whose
 * hit capsules are `info` posed by `bones` (`skip`: parts that are off). False when the plane runs along the view (no line
 * across the body) or the struck point has no body under it.
 */
export function bladeLine(
  info: RigInfo, bones: readonly Object3D[], skip: Uint8Array | null, point: THREE.Vector3, normal: THREE.Vector3,
  view: THREE.Vector3, humanoid: boolean, out: GashLine, scale = 1,
): boolean {
  const nl = Math.hypot(normal.x, normal.y, normal.z);
  if (nl < 1e-9) return false;
  const nx = normal.x / nl, ny = normal.y / nl, nz = normal.z / nl;
  const vn = view.x * nx + view.y * ny + view.z * nz;
  const into = out.into.set(view.x - nx * vn, view.y - ny * vn, view.z - nz * vn);
  if (into.lengthSq() < 1e-6) return false;
  into.normalize();
  const along = out.along.set(ny * into.z - nz * into.y, nz * into.x - nx * into.z, nx * into.y - ny * into.x).normalize();
  const back = 0.6 * scale;
  const reach = 1.2 * scale;
  const step = GASH.step * scale;
  const max = GASH.maxHalf * scale;
  // The middle: the struck point's own ray.
  _o.copy(point).addScaledVector(into, -back);
  if (!rayBones(info, bones, skip, _o.x, _o.y, _o.z, into.x, into.y, into.z, reach)) return false;
  const d0 = boneRay.distance;
  out.bone = boneRay.bone;
  const part = partOf(out.bone, humanoid);
  let plus = 0, minus = 0;
  for (const side of [1, -1]) {
    let last = d0;
    let reached = 0;
    for (let s = step; s <= max + 1e-6; s += step) {
      _p.copy(_o).addScaledVector(along, side * s);
      if (!rayBones(info, bones, skip, _p.x, _p.y, _p.z, into.x, into.y, into.z, reach)) break;
      const d = boneRay.distance;
      if (Math.abs(d - last) > GASH.jump * scale || d - d0 > GASH.turn * scale || partOf(boneRay.bone, humanoid) !== part) break;
      last = d;
      reached = s;
    }
    if (side > 0) plus = reached;
    else minus = reached;
  }
  // Too short a line (a nick on a limb seen end on): it still opens `minHalf` either side of the middle.
  const least = GASH.minHalf * scale;
  if (plus + minus < 2 * least) {
    const grow = least - (plus + minus) / 2;
    plus += grow;
    minus += grow;
  }
  out.half = (plus + minus) / 2;
  const mid = (plus - minus) / 2;
  out.a.copy(_o).addScaledVector(along, plus).addScaledVector(into, d0);
  out.b.copy(_o).addScaledVector(along, -minus).addScaledVector(into, d0);
  // A centimetre and a half under where it was struck: the skin there is above it, and where the body curves away from the
  // blade toward the ends it is under it, both inside what the slot reaches (`OP2_SKIN_ABOVE`, `op2SkinBelow`).
  out.centre.copy(_o).addScaledVector(along, mid).addScaledVector(into, d0 + 0.015 * scale);
  // Its lips' bleeds: one a `lipEvery` of its length, spread evenly between the ends, each on the skin where the line is,
  // a centimetre under it (blood leaves a cut from its lower lip).
  const count = Math.max(1, Math.min(GASH.lips, Math.round((2 * out.half) / (GASH.lipEvery * scale))));
  out.lipCount = 0;
  for (let i = 0; i < count; i++) {
    const s = -minus + ((i + 0.5) / count) * (plus + minus);
    _p.copy(_o).addScaledVector(along, s);
    _p.y -= 0.01 * scale;
    if (!rayBones(info, bones, skip, _p.x, _p.y, _p.z, into.x, into.y, into.z, reach)) continue;
    const k = out.lipCount++;
    out.lips[k * 3] = _p.x + into.x * boneRay.distance;
    out.lips[k * 3 + 1] = _p.y + into.y * boneRay.distance;
    out.lips[k * 3 + 2] = _p.z + into.z * boneRay.distance;
    out.lipBones[k] = boneRay.bone;
  }
  return true;
}
