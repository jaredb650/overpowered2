/**
 * The Elite Troops' looks, as the game asks for them (docs/notes/elite-looks.md; the bodies are characters/elite).
 *
 *  - `preloadEliteModels(ctx)` loads the eleven bodies and their kit.
 *  - `dressElite(enemy, id, ctx)` puts the Elite's own body on an enemy, before its plates are fitted, and returns the
 *    parts that move (`spinner`: the minigun's barrels, about their local Z; `wings`: the shield's two, about their local
 *    Y, the one on his left first). It also plays the weapon's reload whenever his soldier reloads.
 *  - `bindElitePlates(enemy)` (called by `EnemyManager.fitPlates`) gives each plate the game fitted to the piece the body
 *    really wears there, so hits and debris use the visible guard.
 *  - `setEliteAdaptation`, `setEliteShieldCant`, `reloadElite`: for the behaviour builders.
 */
import type * as THREE from 'three';
import type { HumanoidAnimator } from '../../../characters/animation/index';
import { isBladeId } from '../../../characters/blade/ids';
import { BLADE_PAINT } from '../../../characters/blade/kit';
import { ELITE_PAINT } from '../../../characters/elite/geometry';
import { eliteLook, type EliteMount, type EliteSlot } from '../../../characters/elite/kit';
import { HumanoidBone as B } from '../../../characters/rig';
import type { Ctx } from '../../../core/contracts';
import { registerImpactPlate } from '../../../gore/surface';
import { clearDecalAnchor } from '../../../render/Decals';
import { resetPlateDeform, type Plate, type PlateSpec } from '../../armor';
import type { Enemy } from '../../Enemy';
import { soldierOf } from '../soldier';
import type { EliteRig } from './body';
import { ELITE_IDS, isEliteId, type EliteId } from './plan';

export { setEliteAdaptation, ELITE_ADAPTATIONS, type EliteAdaptation } from '../../../characters/elite/kit';

const NONE: EliteRig = { spinner: null, wings: null };

export function preloadEliteModels(ctx?: Ctx | null): Promise<void> {
  const load = ctx?.characters?.load;
  if (!load) return Promise.resolve();
  return load.call(ctx.characters, [...ELITE_IDS]).catch(err => console.warn('[elite] models did not load', err));
}

export function dressElite(e: Enemy, id: EliteId, ctx: Ctx): EliteRig {
  const lib = ctx.characters;
  const scene = ctx.render?.scene;
  if (!e.char || !scene) return NONE;
  if (e.char.archetype !== id) {
    // Not loaded yet (or a test's stand-in library): he keeps the body he has.
    if (!lib?.has?.(id)) return NONE;
    const was = e.char;
    const next = lib.spawn(id);
    next.root.position.copy(was.root.position);
    next.root.rotation.copy(was.root.rotation); // The angles, never the quaternion: see `swapBody` (outpost/variants/index.ts).
    scene.add(next.root);
    ctx.gore?.releaseChar?.(was);
    was.release();
    e.char = next;
  }
  const look = eliteLook(e.char);
  if (!look) return NONE;
  watchReload(e, ctx);
  return { spinner: look.barrels, wings: look.wings };
}

/** His hands follow his soldier's reload: the animation takes as long as the reload does. */
function watchReload(e: Enemy, ctx: Ctx): void {
  const char = e.char;
  const anim = char.anim as unknown as HumanoidAnimator;
  let seen = 0;
  anim.onTick = () => {
    if (e.char !== char) {
      anim.onTick = null;
      return;
    }
    const until = soldierOf(e)?.reloadUntil ?? 0;
    if (until !== seen) {
      if (until > 0 && e.alive) anim.reload(Math.max(0.6, until - ctx.time.elapsed));
      else anim.cancelReload();
      seen = until;
    }
  };
}

/** Plays the reload by hand: a Lab body, or a guest's copy told of one. */
export function reloadElite(e: { char: { anim: unknown } }, seconds: number): boolean {
  return (e.char.anim as unknown as HumanoidAnimator).reload?.(seconds) ?? false;
}

/** Turns the Bulwark's shield edge-on by `radians` (0 squares it up): for a doorway. */
export function setEliteShieldCant(e: { char: { anim: unknown } }, radians: number): void {
  (e.char.anim as unknown as HumanoidAnimator).setShieldCant?.(radians);
}

const slotOf = (spec: PlateSpec): EliteSlot | null => {
  if (spec.eliteSlot) return spec.eliteSlot;
  if (spec.bone === B.chest) return spec.facing === 'back' ? 'back' : 'front';
  if (spec.bone === B.spine) return 'abdomen';
  if (spec.bone === B.upperArmL) return 'armL';
  return spec.bone === B.upperArmR ? 'armR' : null;
};

const specs = new WeakMap<PlateSpec, Map<string, PlateSpec>>();

/** The game's plate spec reseated on the Elite's own piece: its place and size, his black paint for the shards. */
function reseated(spec: PlateSpec, key: string, mount: EliteMount | null, look: string): PlateSpec {
  let byKey = specs.get(spec);
  if (!byKey) specs.set(spec, (byKey = new Map()));
  let out = byKey.get(key);
  if (!out) {
    out = mount
      ? { ...spec, shape: 'slab', paint: isBladeId(look) ? BLADE_PAINT[look] : ELITE_PAINT, offset: mount.offset, tilt: mount.tilt, size: mount.size }
      : { ...spec, paint: ELITE_PAINT };
    byKey.set(key, out);
  }
  return out;
}

/** The slab the game built is not worn: it waits off the body for the next time the game asks for it. */
function stow(mesh: THREE.Mesh): void {
  mesh.visible = false;
  mesh.removeFromParent();
}

/**
 * Hands each fitted plate to the piece the Elite wears. Several guards can share a bone,
 * including a helmet and a separate face assembly. Safe to call again.
 */
export function bindElitePlates(e: Enemy): void {
  if (!e.char || (!isEliteId(e.char.archetype) && !isBladeId(e.char.archetype))) return;
  const look = eliteLook(e.char);
  if (!look) return;
  for (let i = 0; i < e.plates.length; i++) {
    const plate: Plate = e.plates[i]!;
    const spec = plate.spec;
    if (!spec.eliteSlot && spec.regions.includes('head')) {
      const helmet = look.helmet;
      if (!helmet) continue;
      if (plate.mesh !== helmet) {
        stow(plate.mesh);
        plate.mesh = helmet;
      }
      registerImpactPlate(helmet, i);
      resetPlateDeform(helmet);
      clearDecalAnchor(helmet);
      plate.worn = true;
      plate.spec = reseated(spec, `${look.id}:head`, null, look.id);
      continue;
    }
    const slot = slotOf(spec);
    const mount = slot ? look.plates.get(slot) : undefined;
    if (!mount) continue;
    if (plate.mesh !== mount.mesh) {
      stow(plate.mesh);
      plate.mesh = mount.mesh;
    }
    resetPlateDeform(mount.mesh);
    clearDecalAnchor(mount.mesh);
    plate.worn = false;
    plate.spec = reseated(spec, `${look.id}:${slot}`, mount, look.id);
    registerImpactPlate(mount.mesh, i);
  }
}
