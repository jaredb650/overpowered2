/**
 * The katana's stab wound (owner, 2026-12-06: "a gaping wound ... a clean hole all the way through the torso where the stab
 * landed, and then it should bleed and run blood down it"). A thrust of the katana (`sword_stab`, the flurry's stabs) that
 * lands in a trunk bores a hole through him along the blade's line with the bores rounds use (`Character.boreThrough`):
 * two bores side by side along the blade's edge, so the hole is taller than wide, a slot the blade's shape. It then bleeds
 * from where it went in and where it came out (`SurfaceBloodField.bleedWound`, the Overgrowth streaks).
 *
 * Read off the hit alone (its source, bone, point and direction, all on the co-op wire), so every screen draws the same.
 * Pure numbers and rules here, tested in Node (`stabHole.test.ts`); `Gore.stabHole` does the drawing.
 */
import * as THREE from 'three';
import type { DamageInfo } from '../core/contracts';
import { HumanoidBone as H } from '../characters/rig';
import { DevFlags } from '../core/devflags';

export const STAB_HOLE = {
  /**
   * The slot the blade leaves where it goes in and where it comes out, in the skin and what the body wears: a puncture
   * (`WoundKind.hole`) and an exit (`WoundKind.exit`) drawn long, as a gash is (clean straight sides, pointed ends), `half` up
   * and down along the edge and `radius` across at its widest: 6 cm tall and 3 cm wide. Not a gash: a gash keeps the
   * meat under it (it is a cut, not a hole), which closed both ends of the tunnel.
   */
  slot: { half: 0.03, radius: 0.015, depth: 0.09 },
  /** The far end: a little wider and longer, the blade's widest part having gone through. */
  exit: { half: 0.034, radius: 0.018 },
  /**
   * The tunnel between them: bores side by side along the edge, each `radius`, `offset` either side of the middle, inside
   * the slot (a bore wider than the slot cuts its own round outline in the skin round it).
   */
  radius: 0.015,
  offset: 0.015,
  /** The tunnel's edge: a blade's clean cut (a round's bore is 0.6, torn). */
  ragged: 0.15,
  /** A stab landing this near a hole already in him (metres, in the struck bone's frame) opens no new one: it bleeds again. */
  same: 0.045,
  /** Holes kept a body: each is two of its 12 openings (bands, bores and burn points share them) and two of its 32 wounds. */
  perBody: 2,
  /** How long both ends bleed on a living man, seconds. */
  bleed: 16,
  /** The soak round each end's bleed, as a share of a plain wound's: the streaks running down are the blood, not a stain. */
  soak: 0.4,
  /** The farthest that soak reaches past the hole's lower end, metres, however much he has bled (as `GASH.soakMost`). */
  soakMost: 0.02,
  /** The pull-out on a kill: a gush out of the hole, back and down, and drops off its lower lip. */
  gush: { jet: 0.75, drops: 5 },
} as const;

/** A stab of the katana: its right-click thrust, or one of the flurry's stabs. Not the energy blade: it cauterizes. */
export function isKatanaThrust(d: Pick<DamageInfo, 'type' | 'source' | 'vaporize'>): boolean {
  return d.type === 'slash' && !d.vaporize && (d.source === 'sword_stab' || d.source === 'sword_flurry');
}

/** The trunk's bones on a man, which the stab bores through: hips, spine, chest. */
export const isTrunkBone = (bone: number | undefined): boolean => bone === H.hips || bone === H.spine || bone === H.chest;

/** Whether a stab draws a hole: a katana thrust that struck a man's trunk. */
export function stabHoles(d: Pick<DamageInfo, 'type' | 'source' | 'vaporize' | 'bone'>): boolean {
  return DevFlags.stabHole && isKatanaThrust(d) && isTrunkBone(d.bone);
}

/**
 * The line along the blade's edge at a stab going `dir`: the world's up, square to the blade. A stab straight down (or up)
 * has no up square to it: the world's x is used. Written to `out` and returned.
 */
export function edgeOf(dir: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  out.set(0, 1, 0).addScaledVector(dir, -dir.y);
  if (out.lengthSq() < 1e-4) out.set(1, 0, 0).addScaledVector(dir, -dir.x);
  return out.normalize();
}

/**
 * The holes a body has, in the struck bone's frame: a stab within `STAB_HOLE.same` of one is the same hole. `epoch` is the
 * body's (a pooled body given back starts again).
 */
export class StabBook {
  epoch = -1;
  count = 0;
  /** bone, x, y, z a hole. */
  readonly at = new Float32Array(STAB_HOLE.perBody * 4);

  /** Index of the hole near (`bone`, local point), or -1. `scale`: the body's height over 1.85 m. */
  near(bone: number, x: number, y: number, z: number, scale: number): number {
    const r = STAB_HOLE.same * scale;
    for (let i = 0; i < this.count; i++) {
      const o = i * 4;
      if (this.at[o] !== bone) continue;
      if (Math.hypot(this.at[o + 1]! - x, this.at[o + 2]! - y, this.at[o + 3]! - z) <= r) return i;
    }
    return -1;
  }

  /** Adds a hole; false when the body already has `perBody`. */
  add(bone: number, x: number, y: number, z: number): boolean {
    if (this.count >= STAB_HOLE.perBody) return false;
    const o = this.count++ * 4;
    this.at[o] = bone;
    this.at[o + 1] = x;
    this.at[o + 2] = y;
    this.at[o + 3] = z;
    return true;
  }

  reset(epoch: number): void {
    this.epoch = epoch;
    this.count = 0;
  }
}
