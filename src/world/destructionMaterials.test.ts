/**
 * How the wall and breakable damage table classes a source by name. The `_cluster` suffix is the bomb bay's (a jet's or a
 * truck's cluster bomb, the howitzer's, the Frame's): siege ordnance. The Quiver's cluster bomblets are not that: each is a
 * small grenade, and break walls like one.
 */
import { describe, expect, it } from 'vitest';
import type { StructuralMaterial } from '../core/contracts';
import { canDamageMaterial, classifyDamageSource, damageMultiplierForMaterial } from './destructionMaterials';

const MATERIALS: readonly StructuralMaterial[] = [
  'glass', 'drywall', 'timber', 'masonry', 'concrete', 'heavy_steel', 'reinforced_concrete',
];

describe('cluster sources in the wall damage table', () => {
  it('a Quiver bomblet breaks walls like a grenade, not like siege ordnance', () => {
    expect(classifyDamageSource('quiver_cluster')).toBe('light_explosive');
    expect(classifyDamageSource('quiver_cluster')).toBe(classifyDamageSource('grenade'));
    for (const m of MATERIALS) {
      expect(canDamageMaterial(m, 'quiver_cluster')).toBe(canDamageMaterial(m, 'grenade'));
      expect(damageMultiplierForMaterial(m, 'quiver_cluster')).toBe(damageMultiplierForMaterial(m, 'grenade'));
    }
  });

  it('every other cluster source stays siege ordnance', () => {
    for (const s of [
      'warthog_cluster', 'harrier_cluster', 'lancer_cluster', 'howitzer_cluster', 'frame_cluster', 'frame_mortar_cluster',
      // Composed at run time: a drivable's bomb bay (`${def.id}_cluster`) and a cluster shell (`${source}_cluster`).
      'raptor_cluster', 'hornet_cluster', 'kestrel_cluster', 'mortar_cluster',
    ]) {
      expect(classifyDamageSource(s), s).toBe('siege_ordnance');
    }
  });
});
