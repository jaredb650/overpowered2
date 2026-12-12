/**
 * Which mark a blast leaves, and where (docs/notes/fx.md, "Craters"). Every explosion drawn through the `explosion`
 * recipe calls `blastMark` once; so does anything that lands a blast of its own without that recipe. Each screen in
 * co-op lays its own from the explosions it already draws: marks are cosmetic and send nothing.
 *
 * Tier: by the kind where the kind says more than its radius (a 105 is a shell's crater at any radius, a nuke is the
 * nuke's, a fuel-air rocket burns wide and digs shallow), else by blast radius. Width: the tier's, nudged by the radius.
 * Place: on the face the blast struck when it struck a wall or ceiling; else on the ground under it, found with one ray,
 * smaller and lighter the higher the blast went off; nothing for a blast in open air.
 */
import * as THREE from 'three';
import { CG, type CraterSet, type CraterTier, type Ctx, type RayHit, type SurfaceKind } from '../../core/contracts';
import { clamp, rand } from '../../core/math';
import { CRATER_TIERS } from '../../render/craters';
import type { ExplosionRecipeKind } from './explosions';

/** A blast of a smaller radius than this leaves the plain small scorch it always did (a hellfire round, a raufoss). */
export const CRATER_MIN_RADIUS = 3;
/** Mark widths in metres, and the blast radius each tier is drawn for: a mark is wider or narrower with the radius. */
export const CRATER_WIDTH: Readonly<Record<CraterTier, number>> = { grenade: 2.2, rocket: 4, shell: 7, bomb: 12, huge: 36 };
const TIER_RADIUS: Readonly<Record<CraterTier, number>> = { grenade: 5, rocket: 8, shell: 12.5, bomb: 28, huge: 60 };
/**
 * The quad is this much wider than the mark: the pictures' soot fades out over their outer part, so the mark that reads is
 * about three quarters of the picture (measured top-down on the Test Range).
 */
export const CRATER_QUAD = 1.3;
/** Upper bounds of blast radius for each tier but the last, in order. */
const BY_RADIUS: readonly (readonly [number, CraterTier])[] = [[6.5, 'grenade'], [11, 'rocket'], [18, 'shell'], [40, 'bomb']];

/** The tier a blast of this kind and radius leaves, or null for none (acid; a blast too small for one). */
export function craterTier(kind: ExplosionRecipeKind, radius: number): CraterTier | null {
  if (kind === 'acid' || !(radius >= CRATER_MIN_RADIUS)) return null;
  if (kind === 'nuke') return 'huge';
  // Fuel-air: a wide burn, no bowl.
  if (kind === 'thermoRocket') return 'rocket';
  let tier: CraterTier = 'huge';
  for (const [upTo, t] of BY_RADIUS) {
    if (radius < upTo) {
      tier = t;
      break;
    }
  }
  if (kind === 'howitzer' && rank(tier) < rank('shell')) return 'shell';
  if (kind === 'thermobaric' && rank(tier) < rank('bomb')) return 'bomb';
  // Energy: it scorches, it does not dig.
  if ((kind === 'plasma' || kind === 'plasmaBurst') && rank(tier) > rank('shell')) return 'shell';
  return tier;
}

function rank(tier: CraterTier): number {
  return CRATER_TIERS.indexOf(tier);
}

/** Width in metres of a tier's mark for a blast of this radius, before the random spread. */
export function craterWidth(tier: CraterTier, radius: number, kind?: ExplosionRecipeKind): number {
  const k = clamp(Math.sqrt(radius / TIER_RADIUS[tier]), 0.75, 1.3);
  return CRATER_WIDTH[tier] * k * (kind === 'thermoRocket' ? 1.4 : 1);
}

/** How strongly a fresh mark's embers glow: the big ones, and anything that burns. */
export function craterGlow(tier: CraterTier, kind?: ExplosionRecipeKind): number {
  if (rank(tier) >= rank('shell')) return 1;
  if (kind === 'thermobaric' || kind === 'thermoRocket' || kind === 'hellfire') return 0.8;
  return 0;
}

/** The picture set for a face: dirt, metal or concrete on a floor; on a wall or ceiling a soot splash, or metal's own. */
export function craterSet(surface: SurfaceKind, ny: number): CraterSet {
  const metal = surface === 'metal' || surface === 'grate' || surface === 'armor';
  if (Math.abs(ny) < 0.6 || ny < 0) return metal ? 'metal' : 'wall';
  return surface === 'dirt' ? 'dirt' : metal ? 'metal' : 'concrete';
}

const _from = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _hit: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete', collider: null };

/**
 * Lays the mark of a blast of `kind` and `radius` at `position`. `normal` is the face it struck, when it struck one.
 * Returns false when the blast leaves no crater mark (none for its kind or size, or no crater support), so the caller
 * can leave its old small scorch instead. True means it was handled: laid, merged into a mark already there, or
 * nothing because the blast went off in the air.
 */
export function blastMark(ctx: Ctx, position: THREE.Vector3, radius: number, kind: ExplosionRecipeKind, normal?: THREE.Vector3 | null): boolean {
  const decals = ctx.render?.decals;
  if (!decals?.crater) return false;
  let tier = craterTier(kind, radius);
  if (!tier) return false;
  const physics = ctx.physics;
  let found = false;
  let lift = 0;
  if (normal && normal.y < 0.7) {
    // A wall or a ceiling: the face it struck, found again from just off it.
    _dir.copy(normal).normalize().negate();
    _from.copy(position).addScaledVector(_dir, -0.5);
    found = physics.raycastInto(_from, _dir, 0.5 + Math.max(1, radius * 0.25), CG.World, _hit);
  }
  if (!found) {
    const reach = Math.max(radius * 0.75, 1.5);
    _from.set(position.x, position.y + 0.25, position.z);
    _dir.set(0, -1, 0);
    found = physics.raycastInto(_from, _dir, reach + 0.25, CG.World, _hit);
    if (!found) return true;
    lift = clamp((_hit.distance - 0.25) / reach);
  }
  // A blast off the ground marks it less: a size down from a third of the way up, and narrower all the way.
  if (lift > 0.35 && tier !== 'grenade' && tier !== 'huge') tier = CRATER_TIERS[rank(tier) - 1]!;
  const size = craterWidth(tier, radius, kind) * CRATER_QUAD * (1 - 0.45 * lift) * rand(0.9, 1.1);
  const n = _hit.normal;
  const scorchOnly = kind === 'thermoRocket' || kind === 'plasma' || kind === 'plasmaBurst';
  decals.crater(_hit.point, n, tier, craterSet(_hit.surface, n.y), size, craterGlow(tier, kind) * (1 - lift), scorchOnly);
  return true;
}
