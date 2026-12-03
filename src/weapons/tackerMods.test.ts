/** Tacker machine pistol: gameplay row, mod stacking (incl. stock + akimbo / shield), shop locks, co-op rows, and viewmodel holds. */
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { ModId } from '../core/gameplay';
import { modWares, weaponWares } from '../contracts/shop/data';
import { FINAL_WAVE } from '../enemies/commander/adaptations';
import { isWeaponSuppressed } from '../enemies/outpost/acoustics';
import { modCheat } from '../lab/mods';
import { ADS_ZOOM } from './adsZoom';
import { WEAPONS } from './data';
import { familyOf } from './families';
import { AKIMBO_GUNS, AMMO_GUNS, LIGHT_GUNS, MAGWELL_GUNS, MODS, MOD_ORDER, SHIELD_GUNS, moddedDef } from './mods';
import { makeRange } from './testkit';
import { REMOTE_FX, REMOTE_MODS } from './watch';
import { Kit } from './viewmodels/kit/kit';
import type { VmMaterials } from './viewmodels/kit/materials';
import { buildDefs } from './viewmodels/models';
import { dressModel, restingModel } from './viewmodels/rest';

const TACKER_MODS: readonly ModId[] = [
  'tackerMag', 'tackerCan', 'tackerComp', 'tackerDot', 'tackerLam', 'tackerLight',
  'tackerMagwell', 'tackerAp', 'tackerHp', 'tackerPlusP', 'tackerStock', 'tackerShield', 'tackerAkimbo',
];

function buildAllDefs() {
  vi.stubGlobal('document', {
    createElement: () => ({
      getContext: () => ({
        createRadialGradient: () => ({ addColorStop() {} }),
        fillRect() {},
        clearRect() {},
        fillText() {},
      }),
    }),
  });
  const material = new THREE.MeshStandardMaterial();
  const mats = {
    hard: material,
    glass: material,
    decal: material,
    decalRegions: new Proxy({}, { get: () => [0, 0, 1, 1] }),
    glow(c: number) {
      const m = new THREE.MeshBasicMaterial({ color: c });
      m.userData.base = m.color.clone();
      return m;
    },
  } as unknown as VmMaterials;
  const defs = buildDefs(new Kit(mats));
  vi.unstubAllGlobals();
  return defs;
}

describe('Tacker gameplay row and balance', () => {
  it('sits in pistol slot 6 under Judge, full auto, 30 rounds, faster than the SMG, zero spread', () => {
    const t = WEAPONS.tacker;
    const smg = WEAPONS.smg;
    expect(t.slot).toBe(6);
    expect(t.base).toBe('judge');
    expect(t.mode).toBe('auto');
    expect(familyOf('tacker')).toContain('tacker');
    expect(t.magSize).toBe(30);
    expect(t.interval).toBeLessThan(smg.interval);
    expect(60 / t.interval).toBeCloseTo(1250, 0);
    expect(t.spread).toBe(0);
    expect(t.climb).toBeDefined();
    expect(t.climb!.pitch).toBeGreaterThan(0);
    expect(t.ads).toBeDefined();
    expect(t.casing).toBe('pistol');
    expect(t.tracer).toBe('pistol');
    expect(t.muzzle).toBe('pistol');

    // Stronger bullet hose up close, weaker DPS than SMG at mid/long range.
    const tackerFarDps = (t.damage * t.falloff!.floor) / t.interval;
    const smgFarDps = (smg.damage * smg.falloff!.floor) / smg.interval;
    expect(tackerFarDps).toBeLessThan(smgFarDps);
  });

  it('never introduces bullet spread under any mod combination', () => {
    for (const id of TACKER_MODS) {
      expect(moddedDef('tacker', new Set([id])).spread, id).toBe(0);
    }
    expect(moddedDef('tacker', new Set<ModId>(['tackerStock', 'tackerAkimbo', 'tackerMag', 'tackerCan'])).spread).toBe(0);
  });
});

describe('Tacker mods and stock stacking', () => {
  it('joins all shared pistol mod lists and registers every dedicated mod in MOD_ORDER', () => {
    expect(AMMO_GUNS).toContain('tacker');
    expect(LIGHT_GUNS).toContain('tacker');
    expect(MAGWELL_GUNS).toContain('tacker');
    expect(AKIMBO_GUNS).toContain('tacker');
    expect(SHIELD_GUNS).toContain('tacker');
    expect(isWeaponSuppressed('tacker', new Set())).toBe(false);
    expect(isWeaponSuppressed('tacker', new Set(['tackerCan']))).toBe(true);
    for (const id of TACKER_MODS) {
      expect(MODS[id], id).toBeDefined();
      expect(MODS[id].weapon, id).toBe('tacker');
      expect(MOD_ORDER, id).toContain(id);
    }
  });

  it('extends magazine from 30 to 45, and akimbo doubles mag and reload time (stacking with magwell)', () => {
    const base = WEAPONS.tacker;
    expect(moddedDef('tacker', new Set(['tackerMag'])).magSize).toBe(45);

    const ak = moddedDef('tacker', new Set(['tackerAkimbo']));
    expect(ak.akimbo).toBe(true);
    expect(ak.magSize).toBe(60);
    expect(ak.reloadTime).toBeCloseTo(base.reloadTime * 2, 6);

    const akExt = moddedDef('tacker', new Set(['tackerAkimbo', 'tackerMag']));
    expect(akExt.magSize).toBe(90);

    const akMagwell = moddedDef('tacker', new Set(['tackerAkimbo', 'tackerMagwell']));
    expect(akMagwell.reloadTime).toBeCloseTo(base.reloadTime * 2 * 0.85, 6);
  });

  it('suppressor switches muzzle to suppressed and quiet report; compensator cuts climb & kick; laser snaps ADS', () => {
    const base = WEAPONS.tacker;
    const can = moddedDef('tacker', new Set(['tackerCan']));
    expect(can.muzzle).toBe('suppressed');
    expect(can.sounds[0]!.id).toBe('smg_suppressed_shot');

    const comp = moddedDef('tacker', new Set(['tackerComp']));
    expect(comp.climb!.pitch).toBeCloseTo(base.climb!.pitch * 0.65, 6);
    expect(comp.kick).toBeCloseTo(base.kick * 0.65, 6);
    expect(comp.interval).toBe(base.interval);

    const lam = moddedDef('tacker', new Set(['tackerLam']));
    expect(lam.ads!.time).toBeCloseTo(base.ads!.time * 0.7, 6);
    expect(lam.interval).toBe(base.interval);
  });

  it('retains stock climb, kick, draw, and breath-zoom benefits alone, with akimbo, and with the riot shield', async () => {
    const base = WEAPONS.tacker;
    const checkStockEffects = (mods: ModId[]) => {
      const d = moddedDef('tacker', new Set(mods));
      expect(d.climb!.pitch).toBeCloseTo(base.climb!.pitch * 0.6, 6);
      expect(d.climb!.yaw).toBeCloseTo(base.climb!.yaw * 0.6, 6);
      expect(d.kick).toBeCloseTo(base.kick * 0.6, 6);
      expect(d.drawTime).toBeCloseTo(base.drawTime + 0.04, 6);
      expect(d.breath?.hold).toBeCloseTo(ADS_ZOOM.hold * 1.6, 6);
      expect(d.breath?.cooldown).toBeCloseTo(ADS_ZOOM.cooldown * 0.7, 6);
    };

    checkStockEffects(['tackerStock']);
    checkStockEffects(['tackerStock', 'tackerAkimbo']);
    checkStockEffects(['tackerStock', 'tackerShield']);

    // Verify WeaponSystem.fitMod permits fitting stock alongside akimbo AND alongside shield without excluding each other.
    const r = await makeRange();
    r.reset();
    r.weapons.give('tacker');
    modCheat(r.weapons, 'tackerStock', 'fit');
    modCheat(r.weapons, 'tackerAkimbo', 'fit');
    expect(r.weapons.fitted.has('tackerStock')).toBe(true);
    expect(r.weapons.fitted.has('tackerAkimbo')).toBe(true);
    expect(r.weapons.ammo('tacker').magSize).toBe(60);

    // Switching akimbo to shield keeps stock fitted while swapping out akimbo (shared sight slot).
    modCheat(r.weapons, 'tackerShield', 'fit');
    expect(r.weapons.fitted.has('tackerStock')).toBe(true);
    expect(r.weapons.fitted.has('tackerShield')).toBe(true);
    expect(r.weapons.fitted.has('tackerAkimbo')).toBe(false);
    expect(r.weapons.ammo('tacker').magSize).toBe(30);
  });
});

describe('Tacker shop unlocks and co-op watch rows', () => {
  it('unlocks the gun and every mod before round 10 in Endless Humans (outpost)', () => {
    const outpostGuns = weaponWares('outpost');
    const gunWare = outpostGuns.tacker!;
    expect(gunWare).toBeDefined();
    expect(gunWare.price).toBeGreaterThan(0);
    expect(gunWare.wave).toBeLessThan(FINAL_WAVE);

    const outpostMods = modWares('outpost');
    for (const id of TACKER_MODS) {
      const ware = outpostMods[id];
      expect(ware, id).toBeDefined();
      expect(ware.price, id).toBeGreaterThan(0);
      expect(ware.lore.length, id).toBeGreaterThan(30);
      expect(ware.wave, `${id} Endless Humans unlock`).toBeLessThan(FINAL_WAVE);
    }
  });

  it('has co-op REMOTE_FX and REMOTE_MODS rows for the gun and every mod', () => {
    expect(REMOTE_FX.tacker).toBeDefined();
    expect(REMOTE_FX.tacker.kind).toBe('rounds');
    for (const id of TACKER_MODS) {
      expect(REMOTE_MODS[id], id).toBeDefined();
    }
  });
});

describe('Tacker viewmodel holds and shop studio dressing', () => {
  it('dresses stock extended + foregrip down alone, and stock retracted + foregrip folded with akimbo or shield', () => {
    const defs = buildAllDefs();
    const def = defs.tacker!;
    const leftDef = defs.tackerLeft!;
    expect(def).toBeDefined();
    expect(leftDef).toBeDefined();

    const { root } = restingModel('tacker', def);

    // Bare gun: collapsed stock is always fitted and visible at rest z = 0 (toe stowed), foregrip folded up.
    dressModel(root, def, new Set());
    expect(root.getObjectByName('stock')!.visible).toBe(true);
    expect(root.getObjectByName('stockSlide')!.position.z).toBeCloseTo(0, 6);
    expect(root.getObjectByName('stockToe')!.position.y).toBeCloseTo(0, 6);
    expect(root.getObjectByName('foregrip')!.rotation.x).toBeGreaterThan(1.2);

    // Stock alone: stock visibly extends rearward > 20 cm, drop buttpad descends, foregrip swings down vertical.
    dressModel(root, def, new Set(['tackerStock']));
    expect(root.getObjectByName('stock')!.visible).toBe(true);
    expect(root.getObjectByName('stockSlide')!.position.z).toBeGreaterThan(0.2);
    expect(root.getObjectByName('stockToe')!.position.y).toBeLessThan(-0.04);
    expect(root.getObjectByName('foregrip')!.rotation.x).toBeCloseTo(0, 6);

    // Stock + Akimbo: stock stays visible and collapsed to rest z = 0 (toe stowed), foregrip folded up.
    dressModel(root, def, new Set(['tackerStock', 'tackerAkimbo']));
    expect(root.getObjectByName('stock')!.visible).toBe(true);
    expect(root.getObjectByName('stockSlide')!.position.z).toBeCloseTo(0, 6);
    expect(root.getObjectByName('stockToe')!.position.y).toBeCloseTo(0, 6);
    expect(root.getObjectByName('foregrip')!.rotation.x).toBeGreaterThan(1.2);

    // Stock + Shield: stock stays visible and collapsed to rest z = 0 (toe stowed), foregrip folded up, shield visible.
    dressModel(root, def, new Set(['tackerStock', 'tackerShield']));
    expect(root.getObjectByName('stock')!.visible).toBe(true);
    expect(root.getObjectByName('shield')!.visible).toBe(true);
    expect(root.getObjectByName('stockSlide')!.position.z).toBeCloseTo(0, 6);
    expect(root.getObjectByName('stockToe')!.position.y).toBeCloseTo(0, 6);
    expect(root.getObjectByName('foregrip')!.rotation.x).toBeGreaterThan(1.2);

    // Left akimbo gun twin also wears the collapsed stock cleanly (with or without tackerStock fitted).
    const leftRest = restingModel('tacker', leftDef);
    dressModel(leftRest.root, leftDef, new Set(['tackerAkimbo']));
    expect(leftRest.root.getObjectByName('stock')!.visible).toBe(true);
    expect(leftRest.root.getObjectByName('stockSlide')!.position.z).toBeCloseTo(0, 6);
    dressModel(leftRest.root, leftDef, new Set(['tackerStock', 'tackerAkimbo']));
    expect(leftRest.root.getObjectByName('stock')!.visible).toBe(true);
    expect(leftRest.root.getObjectByName('stockSlide')!.position.z).toBeCloseTo(0, 6);
    expect(leftRest.root.getObjectByName('foregrip')!.rotation.x).toBeGreaterThan(1.2);

    // Every toggleable visual mod part shows when fitted and hides when removed.
    const partMods: readonly [ModId, string][] = [
      ['tackerMag', 'magExt'], ['tackerCan', 'can'], ['tackerComp', 'comp'], ['tackerDot', 'dot'],
      ['tackerLam', 'lam'], ['tackerLight', 'light'], ['tackerMagwell', 'magwell'],
      ['tackerAp', 'ammoAp'], ['tackerHp', 'ammoHp'], ['tackerPlusP', 'ammoPlusP'],
      ['tackerShield', 'shield'],
    ];
    for (const [id, partName] of partMods) {
      dressModel(root, def, new Set([id]));
      expect(root.getObjectByName(partName)!.visible, `${id} on`).toBe(true);
      dressModel(root, def, new Set());
      expect(root.getObjectByName(partName)!.visible, `${id} off`).toBe(false);
    }
  });
});
