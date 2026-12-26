/**
 * How the wall and breakable damage table classes a source by name. The `_cluster` suffix is the bomb bay's (a jet's or a
 * truck's cluster bomb, the howitzer's, the Frame's): siege ordnance. The Quiver's cluster bomblets are not that: each is a
 * small grenade, and break walls like one.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { StructuralMaterial } from '../core/contracts';
import type { ModId, ShotSpec, WeaponId, WeaponModifiers } from '../core/gameplay';
import { WEAPONS, WEAPON_ORDER } from '../weapons/data';
import { MODS, moddedDef } from '../weapons/mods';
import { fillShot } from '../weapons/shot';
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

/** Guns that break structure (owner, 2026-12-25: 12 mm and up, and cannons), and what no bullet does: blasts, blades, fire, the exploding bolts. */
const BIG_BORE: readonly WeaponId[] = ['piledriver', 'sabot', 'auger', 'autocannon', 'lance'];
const NO_BULLET: readonly WeaponId[] = [
  'rocket', 'quiver', 'mgl', 'satchel', 'howitzer', 'sword', 'greatsword', 'fists', 'knife', 'crowbar', 'shovel', 'baton', 'kiln', 'autoclave', 'stakegun', 'gaff',
];
/** Mods that turn a gun into a big bore one. */
const REBORED: readonly ModId[] = ['trommel12', 'awl50'];

describe('which bullets break structure', () => {
  const plain = { damage: 1, explosiveRounds: false, blastRadius: 1 } as WeaponModifiers;
  /** What one trigger pull of this gun counts as against a wall. */
  const against = (id: WeaponId, ...mods: ModId[]) => {
    const def = moddedDef(id, new Set(mods)), s = {} as ShotSpec;
    fillShot(s, def, def.damage, plain, new THREE.Vector3());
    return s.wallSource ?? s.source;
  };
  const breaks = (source: string) => MATERIALS.filter(m => m !== 'glass' && canDamageMaterial(m, source));

  it('every gun in the game, as it comes', () => {
    for (const id of WEAPON_ORDER) {
      const source = against(id);
      expect(canDamageMaterial('glass', source), `${id} on glass`).toBe(true);
      if (NO_BULLET.includes(id)) continue;
      const hit = breaks(source);
      if (BIG_BORE.includes(id)) expect(hit, id).toEqual(expect.arrayContaining(['drywall', 'timber']));
      else expect(hit, id).toEqual([]);
      // No bullet takes down concrete or steel.
      expect(hit.filter(m => m === 'concrete' || m === 'heavy_steel' || m === 'reinforced_concrete'), id).toEqual([]);
    }
    expect(Object.keys(WEAPONS).length).toBe(WEAPON_ORDER.length);
  });

  it('every mod in the shop: only a new calibre changes it', () => {
    for (const mod of Object.values(MODS)) {
      if (NO_BULLET.includes(mod.weapon)) continue;
      const small = !BIG_BORE.includes(mod.weapon) && !REBORED.includes(mod.id);
      expect(breaks(against(mod.weapon, mod.id)).length === 0, `${mod.weapon} with ${mod.id}`).toBe(small);
    }
  });

  it('vehicle, call-in and enemy guns by the names they shoot under', () => {
    for (const s of ['minigun', 'lmg', 'valkyrie_m134', 'kestrel_mg', 'aegis_mg', 'jackal_mg', 'quad_mg', 'raptor_m134', 'enemy_rifle', 'enemy_smg', 'frame_shotgun', 'auger_spall', 'some_new_gun']) {
      expect(breaks(s), s).toEqual([]);
    }
    for (const s of ['50cal', 'hmg', 'heavy_mg', 'frame_rotary', 'jackal_hmg', 'kestrel_hmg', 'aegis_hmg', 'bastion_vulcan', 'ac130_25mm', 'warthog_gau8', 'chopper_cannon', 'raptor_cannon']) {
      expect(breaks(s), s).toEqual(expect.arrayContaining(['drywall', 'timber']));
    }
  });
});
