/** Tacker machine pistol: gameplay row, mod stacking (incl. stock + akimbo / shield), shop locks, co-op rows, and viewmodel holds. */
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { ModId } from '../core/gameplay';
import { modWares, weaponWares } from '../contracts/shop/data';
import { FINAL_WAVE } from '../enemies/commander/adaptations';
import { isWeaponSuppressed } from '../enemies/outpost/acoustics';
import { modCheat } from '../lab/mods';
import { ADS_ZOOM } from './adsZoom';
import { isDart } from '../core/contracts';
import { LIGHT_WEAR, armourHit, classOf, dartBleed } from '../enemies/damage';
import { rangeFalloff } from './Combat';
import { WEAPONS } from './data';
import { familyOf } from './families';
import { AKIMBO_GUNS, AMMO_GUNS, LIGHT_GUNS, MAGWELL_GUNS, MODS, MOD_ORDER, SHIELD_GUNS, moddedDef, modsClash } from './mods';
import { makeRange } from './testkit';
import { REMOTE_FX, REMOTE_MODS } from './watch';
import { Kit } from './viewmodels/kit/kit';
import type { VmMaterials } from './viewmodels/kit/materials';
import { buildDefs } from './viewmodels/models';
import { dressModel, restingModel } from './viewmodels/rest';

const TACKER_MODS: readonly ModId[] = [
  'tackerMag', 'tackerCan', 'tackerComp', 'tackerDot', 'tackerLam', 'tackerLight',
  'tackerMagwell', 'tackerAp', 'tackerHp', 'tackerPlusP', 'tackerNeedle', 'tackerStock', 'tackerShield', 'tackerAkimbo',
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
    expect(can.sounds.map(l => l.id)).toEqual(['tacker_suppressed_shot']);
    expect(can.sounds[0]!.pitch ?? 1).toBe(1);
    expect(base.sounds.map(l => l.id)).toEqual(['tacker_shot']);
    expect(base.sounds[0]!.pitch ?? 1).toBe(1);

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

describe('Tacker shredder needles', () => {
  const base = WEAPONS.tacker;
  const needle = moddedDef('tacker', new Set(['tackerNeedle']));
  const dps = (d: typeof base, at: number) => (d.damage * (d.falloff ? rangeFalloff(d.falloff, at) : 1)) / d.interval;

  it('fires 500 more rounds a minute (1,250 to 1,750) and stacks with akimbo, compensator, stock and suppressor', () => {
    expect(60 / needle.interval).toBeCloseTo(1750, 6);
    for (const extra of [['tackerComp'], ['tackerStock'], ['tackerCan'], ['tackerMag', 'tackerMagwell'], ['tackerShield']] as ModId[][]) {
      expect(60 / moddedDef('tacker', new Set<ModId>(['tackerNeedle', ...extra])).interval, extra.join()).toBeCloseTo(1750, 6);
    }
    // Akimbo keeps the row's interval and fires the two guns in turn at twice it (Weapons.ts `interval / ak`): 3,500 a minute.
    const ak = moddedDef('tacker', new Set<ModId>(['tackerNeedle', 'tackerAkimbo']));
    expect(ak.akimbo).toBe(true);
    expect((60 / ak.interval) * 2).toBeCloseTo(3500, 6);
    expect(ak.magSize).toBe(60);
    expect(moddedDef('tacker', new Set<ModId>(['tackerNeedle', 'tackerComp'])).kick).toBeCloseTo(base.kick * 0.65, 6);
  });

  it('takes the ammo slot: fitting it takes off AP, HP and +P, and they take it off', async () => {
    expect(MODS.tackerNeedle.slot).toBe('ammo');
    for (const other of ['tackerAp', 'tackerHp', 'tackerPlusP'] as ModId[]) expect(modsClash('tackerNeedle', other), other).toBe(true);
    for (const other of ['tackerStock', 'tackerAkimbo', 'tackerCan', 'tackerMag'] as ModId[]) expect(modsClash('tackerNeedle', other), other).toBe(false);
    const r = await makeRange();
    r.reset();
    r.weapons.give('tacker');
    modCheat(r.weapons, 'tackerHp', 'fit');
    modCheat(r.weapons, 'tackerNeedle', 'fit');
    expect(r.weapons.fitted.has('tackerNeedle')).toBe(true);
    expect(r.weapons.fitted.has('tackerHp')).toBe(false);
  });

  it('is a lighter dart that bleeds, with no spread, a flatter falloff, its own tracer and a sharper report', () => {
    expect(needle.spread).toBe(0);
    expect(moddedDef('tacker', new Set<ModId>(['tackerNeedle', 'tackerAkimbo', 'tackerStock'])).spread).toBe(0);
    expect(needle.load).toBe('needle');
    expect(isDart(needle.load)).toBe(true);
    expect(dartBleed({ load: needle.load, source: 'tacker' }, 10)).toBeGreaterThan(dartBleed({ load: undefined, source: 'tacker' }, 10));
    expect(needle.damage).toBeLessThan(base.damage);
    expect(needle.tracer).toBe('needle');
    expect(needle.falloff!.from).toBeGreaterThan(base.falloff!.from);
    expect(needle.falloff!.floor).toBeGreaterThan(base.falloff!.floor);
    // Not a straight 40% buff: direct damage up close within a few percent of ball; ahead past the base falloff.
    expect(dps(needle, 5) / dps(base, 5)).toBeGreaterThan(0.95);
    expect(dps(needle, 5) / dps(base, 5)).toBeLessThan(1.05);
    expect(dps(needle, 35)).toBeGreaterThan(dps(base, 35));
    expect(needle.sounds.map(l => l.id)).toEqual(['tacker_shot', 'bodkin_shot']);
    expect(needle.sounds[0]!.pitch!).toBeCloseTo((base.sounds[0]!.pitch ?? 1) * 1.06, 6);
    const quiet = moddedDef('tacker', new Set<ModId>(['tackerNeedle', 'tackerCan']));
    expect(quiet.sounds.map(l => l.id)).toEqual(['tacker_suppressed_shot', 'bullet_flyby']);
  });

  it('is stopped by a plate like the gun\'s ball, and wears it less', () => {
    const cls = classOf('tacker', needle.damage);
    const ball = armourHit(cls, 50, base.damage, base.damage, 1, undefined);
    const hit = armourHit(cls, 50, needle.damage, needle.damage, 1, needle.load);
    expect(hit.through).toBe(0);
    expect(hit.wear).toBeCloseTo(needle.damage * LIGHT_WEAR, 6);
    expect(hit.wear).toBeLessThan(ball.wear);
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
  it('keeps the stock collapsed on the bare gun and extends it with the stock mod on every gun, akimbo and shield too', () => {
    const defs = buildAllDefs();
    const def = defs.tacker!;
    const leftDef = defs.tackerLeft!;
    expect(def).toBeDefined();
    expect(leftDef).toBeDefined();
    // One-handed by default: no support hand on the gun; the rifle hold's support hand sits on the forend.
    expect(def.left).toBeNull();
    expect(def.model.sockets.forendL).toBeDefined();

    const { root } = restingModel('tacker', def);
    expect(root.getObjectByName('foregrip')).toBeUndefined();

    // Bare gun: collapsed stock is always fitted and visible at rest z = 0.
    dressModel(root, def, new Set());
    expect(root.getObjectByName('stock')!.visible).toBe(true);
    expect(root.getObjectByName('stockSlide')!.position.z).toBeCloseTo(0, 6);

    // The stock mod extends the stock > 20 cm rearward, alone, with akimbo and with the shield.
    for (const mods of [['tackerStock'], ['tackerStock', 'tackerAkimbo'], ['tackerStock', 'tackerShield']] as ModId[][]) {
      dressModel(root, def, new Set(mods));
      expect(root.getObjectByName('stock')!.visible).toBe(true);
      expect(root.getObjectByName('stockSlide')!.position.z).toBeGreaterThan(0.2);
    }
    expect(root.getObjectByName('shield')!.visible).toBe(true);

    // Left akimbo gun twin: collapsed without the stock mod, extended with it.
    const leftRest = restingModel('tacker', leftDef);
    dressModel(leftRest.root, leftDef, new Set(['tackerAkimbo']));
    expect(leftRest.root.getObjectByName('stock')!.visible).toBe(true);
    expect(leftRest.root.getObjectByName('stockSlide')!.position.z).toBeCloseTo(0, 6);
    dressModel(leftRest.root, leftDef, new Set(['tackerStock', 'tackerAkimbo']));
    expect(leftRest.root.getObjectByName('stockSlide')!.position.z).toBeGreaterThan(0.2);

    // Every toggleable visual mod part shows when fitted and hides when removed.
    const partMods: readonly [ModId, string][] = [
      ['tackerMag', 'magExt'], ['tackerCan', 'can'], ['tackerComp', 'comp'], ['tackerDot', 'dot'],
      ['tackerLam', 'lam'], ['tackerLight', 'light'], ['tackerMagwell', 'magwell'],
      ['tackerAp', 'ammoAp'], ['tackerHp', 'ammoHp'], ['tackerPlusP', 'ammoPlusP'], ['tackerNeedle', 'ammoNeedle'],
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
