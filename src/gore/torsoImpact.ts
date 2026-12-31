import { Vector3 } from 'three';
import type { GoreRegion } from '../characters/rig';
import type { CharacterInstance, DamageInfo } from '../core/contracts';
import { clamp } from '../core/math';

/**
 * What it takes to open a trunk, landed in one place. A round's own hole, its torn lips and the skin hanging off it are what a hit
 * leaves (anatomy/flesh, gore/flaps.ts), and holes side by side grow into one by themselves. This is for when there is nothing left
 * between them: a point-blank shell, a cannon's round, a second magnum in the same hole, half a magazine held on one spot. It used to be
 * 82, anywhere on the trunk, with what came before still counting for a moment: two rifle rounds or four of a pistol's blew a chest
 * open, the same hole every time, over whatever the rounds had done.
 */
export const OPEN_ENERGY = 240;
const FORCE_WEIGHT = 0.8;
/** A soft lead pellet leaves all it has in him: four of a shell's six in one place are enough. */
const PELLET_WEIGHT = 1.5;
/** Hits this close together on a 1.85 m body are in one place. */
const SPOT = 0.095;
/** A shell's pellets land wider than that and tear what is between them: up close they are one blow. */
const PELLET_SPOT = 0.16;
/** Places remembered on one body. */
const MOST_SPOTS = 6;

/** A place on the trunk and what has gone into it, in its bone's own space. */
export interface TorsoSpot { bone: number; x: number; y: number; z: number; energy: number }

/** Hits that can open the trunk while leaving the body in one piece. */
export function isTrunkRound(d: DamageInfo, region: GoreRegion | undefined): boolean {
  return (region === 'chest' || region === 'abdomen') && (d.type === 'bullet' || d.type === 'pellet')
    && !d.slicePlaneNormal && !d.vaporize;
}

/** Energy still left after a hit gets past armour. */
function torsoEnergy(d: DamageInfo, amount: number): number {
  return (amount + d.force * FORCE_WEIGHT * Math.min(1, amount / d.amount)) * (d.type === 'pellet' ? PELLET_WEIGHT : 1);
}

export function opensTorsoOnItsOwn(d: DamageInfo, amount: number): boolean {
  return torsoEnergy(d, amount) >= OPEN_ENERGY;
}

const _at = new Vector3();

/** The remembered place this hit goes into, or undefined. Leaves the hit in its bone's space in `_at`. */
function spotOf(char: CharacterInstance, d: DamageInfo, spots: readonly TorsoSpot[]): TorsoSpot | undefined {
  const bone = boneOf(d), node = char.bones[bone];
  if (node) node.worldToLocal(_at.copy(d.point)); else _at.copy(d.point);
  let found: TorsoSpot | undefined, near = (d.type === 'pellet' ? PELLET_SPOT : SPOT) * (char.rig.height / 1.85);
  for (const s of spots) {
    if (s.bone !== bone) continue;
    const far = Math.hypot(s.x - _at.x, s.y - _at.y, s.z - _at.z);
    if (far < near) { near = far; found = s; }
  }
  return found;
}
const boneOf = (d: DamageInfo): number => (d.bone !== undefined && d.bone >= 0 ? d.bone : 0);

/**
 * Whether this hit might open the trunk with what others have put into it, which only the host knows (a co-op guest's guess at a
 * death, enemies/damage.ts). Far from it, a guest need not wait for the answer.
 */
export function mayOpenTorso(char: CharacterInstance, d: DamageInfo, amount: number): boolean {
  const spots = char.torsoTrauma?.spots;
  return torsoEnergy(d, amount) + (spots && spotOf(char, d, spots)?.energy || 0) >= OPEN_ENERGY * 0.6;
}

/**
 * Books a hit where it landed and says whether that place has just given way. How far past giving way goes into `trauma.load`
 * (0 only just, 1 twice what it takes or more), which sizes the opening (`Gore.blowOut`).
 */
export function takesTorsoOpen(char: CharacterInstance, d: DamageInfo, region: GoreRegion | undefined, amount: number, now: number): boolean {
  if (!isTrunkRound(d, region) || amount <= 0 || char.severed.has('abdomen')) return false;
  const trauma = char.torsoTrauma;
  if (trauma?.opened) return false;
  let energy = torsoEnergy(d, amount);
  if (trauma) {
    const spots = trauma.spots ??= [];
    let spot = spotOf(char, d, spots);
    if (spot) {
      // The place moves toward where the weight of it went in.
      const k = energy / (spot.energy + energy);
      spot.x += (_at.x - spot.x) * k; spot.y += (_at.y - spot.y) * k; spot.z += (_at.z - spot.z) * k;
      energy = spot.energy += energy;
    } else {
      spot = { bone: boneOf(d), x: _at.x, y: _at.y, z: _at.z, energy };
      if (spots.length < MOST_SPOTS) spots.push(spot);
      // The lightest place makes room.
      else spots[spots.reduce((least, s, i) => (s.energy < spots[least]!.energy ? i : least), 0)] = spot;
    }
    trauma.energy = energy;
    trauma.at = now;
    // Only for the opening this hit makes: one asked for by name later (an execution's) is made at its full size.
    trauma.load = energy >= OPEN_ENERGY ? clamp(energy / OPEN_ENERGY - 1, 0, 1) : undefined;
  }
  return energy >= OPEN_ENERGY;
}
