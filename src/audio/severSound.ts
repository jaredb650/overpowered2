/**
 * What a limb or a head coming off sounds like, chosen the same way on every screen: the cutter's (audio/reactions.ts, on
 * `enemy:severed`) and a watching teammate's (net/world/hits.ts, on the host's `sever`). Pure: nothing here allocates.
 */
import type { DamageInfo } from '../core/contracts';
import type { GoreRegion } from '../characters/rig';

/** A cut by the katana: any of its moves (`sword`, `sword_wave`, `sword_flurry` ...) but a parried shot sent back. */
export function isKatanaSource(source: string): boolean {
  return source === 'sword' || (source.startsWith('sword_') && source !== 'sword_deflect' && source !== 'sword_ricochet' && source !== 'sword_parry');
}

/**
 * A katana execution's own damage (`execute_katanaRise` ...): the scene plays its cut's sound itself (the katana's set,
 * enemies/outpost/executions/scenes), so gore's slicing kill adds no blade sound of its own over it.
 */
export function isKatanaExecution(source: string): boolean {
  return source.startsWith('execute_katana');
}

// The bare knife-hand shear also stages armour on the split body and supplies its own impact audio.
export function isBladeExecution(source: string): boolean {
  return isKatanaExecution(source) || source.startsWith('execute_claymore') || source === 'execute_handShear';
}

/** A cut by the claymore greatsword: any of its moves (`greatsword`, `greatsword_heavy` ...), excluding deflected/parried shots. */
export function isClaymoreSource(source: string): boolean {
  return source === 'greatsword' || (source.startsWith('greatsword_') && source !== 'greatsword_deflect' && source !== 'greatsword_ricochet' && source !== 'greatsword_parry');
}

/** True when a bisecting slash should chop the target apart immediately on contact with no delayed hold/slide. */
export function isInstantChopSlice(damage: Pick<DamageInfo, 'source' | 'sliceOpts'>): boolean {
  return damage.sliceOpts?.instant === true || isClaymoreSource(damage.source);
}

/**
 * The sound of `region` coming off by `damage`, or null when it is silent. The katana's edge takes it clean, its own chop
 * through the joint or through the neck; the energy blade's cut is cauterized and already heard as its sear (Melee).
 * The claymore hacks it off with a heavy cleaver chop. Anything else rips.
 */
export function severSound(region: GoreRegion | string, damage: Pick<DamageInfo, 'type' | 'source' | 'vaporize'>): string | null {
  if (damage.type === 'slash' && isClaymoreSource(damage.source)) {
    return 'claymore_chop_bisect';
  }
  const katana = damage.type === 'slash' && isKatanaSource(damage.source);
  if (!katana) return 'limb_rip';
  if (damage.vaporize) return null;
  return region === 'head' ? 'katana_behead' : 'katana_sever';
}
