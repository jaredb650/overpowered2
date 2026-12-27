import type { DamageInfo } from '../core/contracts';

/**
 * The gun a hit wounds like. A calibre conversion keeps its gun's name for kills and credit (`DamageInfo.source`), but its round
 * makes the hole of the gun that fires that calibre: the Harrow's 9 mm the SMG's, its 5.56 the Gimlet's (weapons/mods.ts
 * `HARROW_9MM`, `HARROW_556`). The tag rides on `shieldMode`, which every hit and co-op claim already carries.
 */
export function woundSource(d: Pick<DamageInfo, 'source'> & { shieldMode?: DamageInfo['shieldMode'] }): string {
  return d.shieldMode === 'cal9mm' ? 'smg' : d.shieldMode === 'cal556' ? 'gimlet' : d.source;
}
