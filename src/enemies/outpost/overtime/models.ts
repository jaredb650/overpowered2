/**
 * Custom SDF character archetypes for Endless Humans: Overtime (baked via `tools/bake/archetypes/overtime.ts`).
 * All of them are marked `onRequest: true` so regular modes never pay to load them; Outpost, Proving Ground, Test Range,
 * and co-op guests preload them in the background via `preloadOvertimeModels(ctx)`.
 */
import * as THREE from 'three';
import type { CharacterInstance, Ctx } from '../../../core/contracts';
import type { Enemy } from '../../Enemy';

export const OVERTIME_ARCHETYPES = [
  'ot_officer',
  'ot_item9',
  'ot_linked',
  'ot_rook',
  'ot_provost_coat',
  'ot_provost_tunic',
  'ot_mp',
  'ot_retainer',
  'ot_incumbent',
] as const;

export type OvertimeArchetypeId = (typeof OVERTIME_ARCHETYPES)[number];

/** Preloads all custom Overtime SDF models and their baked props (`mpShield`, `mpHelmet`, etc.). Safe under mocked tests. */
export function preloadOvertimeModels(ctx?: Ctx | null): Promise<void> {
  const load = ctx?.characters?.load;
  if (!load) return Promise.resolve();
  return load.call(ctx.characters, [...OVERTIME_ARCHETYPES]).catch(err => {
    console.warn('[overtime] custom SDF models did not load', err);
  });
}

export interface SwapArchetypeOptions {
  /** Clear and remove previous armor plate entries (for units with no shoot-off plates). */
  clearPlates?: boolean;
  /** Optional baked prop name to rebind an existing `head` armor plate to (e.g. `'mpHelmet'`). */
  rebindHelmetProp?: string;
}

/**
 * Replaces `e.char` with a pooled custom SDF `CharacterInstance` when `archetypeId` is loaded in `ctx.characters`.
 * Returns `true` if `e.char.archetype === archetypeId` on exit, or `false` when running under a mocked library or
 * while the model is still streaming so callers can fall back gracefully.
 */
export function swapEnemyArchetype(
  e: Enemy,
  ctx: Ctx | null | undefined,
  archetypeId: OvertimeArchetypeId | 'outpost_commander',
  opts: SwapArchetypeOptions = {},
): boolean {
  if (!e?.char) return false;
  if (e.char.archetype === archetypeId) return true;
  const lib = ctx?.characters;
  const scene = ctx?.render?.scene;
  if (!lib?.has || !lib.spawn || !scene || !lib.has(archetypeId)) return false;

  const prev = e.char;
  const next: CharacterInstance = lib.spawn(archetypeId);
  next.root.position.copy(prev.root.position);
  next.root.rotation.copy(prev.root.rotation); // The angles, never the quaternion: see `swapBody` (outpost/variants/index.ts).
  next.root.scale.setScalar(1);
  next.root.visible = prev.root.visible;

  if (e.plates && e.plates.length > 0) {
    if (opts.clearPlates) {
      for (const pl of e.plates) {
        if (pl.mesh) {
          pl.mesh.visible = false;
          pl.mesh.removeFromParent();
        }
      }
      e.plates.length = 0;
    } else {
      for (const pl of e.plates) {
        const rebound = opts.rebindHelmetProp
          ? next.bones[pl.spec.bone]?.getObjectByName(opts.rebindHelmetProp)
          : undefined;
        if (rebound instanceof THREE.Mesh) {
          if (pl.mesh && pl.mesh !== rebound) pl.mesh.visible = false;
          pl.mesh = rebound;
          pl.worn = true;
          rebound.visible = pl.hp > 0;
        } else if (pl.mesh) {
          pl.mesh.visible = false;
        }
      }
    }
  }

  scene.add(next.root);
  ctx?.gore?.releaseChar?.(prev);
  prev.release();
  e.char = next;
  return true;
}
