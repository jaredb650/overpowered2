/**
 * The Harrow's calibre conversions (`harrow9mm`, `harrow556`) and its vented forend (`harrowForend`): the row each makes, how the
 * gun's other mods work on it, what a hit wounds like, the parts that show, and the clear magazine emptying.
 */
import * as THREE from 'three';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { DamageInfo } from '../core/contracts';
import type { ModId, ShotSpec } from '../core/gameplay';
import { MOD_WARES, lockWave } from '../contracts/shop/data';
import { SHIELD_MODES } from '../enemies/shieldRules';
import { woundSource } from '../gore/calibre';
import { damageFamily, Family } from '../gore/damageFamily';
import { headImpact } from '../gore/headTrauma';
import { isSmallArm } from '../gore/wounds';
import { PVP_CONVERSIONS, PVP_WEAPON_STATS, pvpModdedStats } from '../pvp/balance';
import { clashNote, replacedMods } from '../ui/screens/catalogue';
import { AMMO, WEAPONS } from './data';
import { CHAMBERINGS, HARROW_556, HARROW_9MM, MODS, MOD_ORDER, moddedDef, modsClash } from './mods';
import { fillShot } from './shot';
import { makeRange } from './testkit';
import { REMOTE_MODS } from './watch';
import { Anim, type ViewDef } from './viewmodels/def';
import { Kit } from './viewmodels/kit/kit';
import type { VmMaterials } from './viewmodels/kit/materials';
import { harrowDef } from './viewmodels/models/harrow';
import { dressModel } from './viewmodels/rest';

const set = (...m: ModId[]) => new Set<ModId>(m);
const rpm = (...m: ModId[]) => 60 / moddedDef('harrow', set(...m)).interval;
const row = (...m: ModId[]) => moddedDef('harrow', set(...m));
let def: ViewDef;

beforeAll(() => {
  vi.stubGlobal('document', {
    createElement: () => ({ getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }) }),
  });
  const material = new THREE.MeshStandardMaterial();
  def = harrowDef(new Kit({
    hard: material, glass: material, decal: material,
    decalRegions: new Proxy({}, { get: () => [0, 0, 1, 1] }),
    glow(color: number) { const g = new THREE.MeshBasicMaterial({ color }); g.userData.base = g.color.clone(); return g; },
  } as unknown as VmMaterials));
});

describe('Harrow calibre conversions', () => {
  it('hold 30 rounds, and 40 with the extended magazine', () => {
    for (const cal of ['harrow9mm', 'harrow556'] as const) {
      expect(row(cal).magSize).toBe(30);
      expect(row(cal, 'harrowMag').magSize).toBe(40);
    }
    expect(row().magSize).toBe(24);
  });

  it('trade the big round for rate and a lighter kick, the 9 mm furthest', () => {
    expect(rpm('harrow9mm')).toBeCloseTo(800, 6);
    expect(rpm('harrow556')).toBeCloseTo(750, 6);
    const [big, mid, small] = [row(), row('harrow556'), row('harrow9mm')];
    for (const k of ['damage', 'kick', 'shake', 'force', 'penetration', 'recoil'] as const) {
      expect(small[k], k).toBeLessThan(mid[k]);
      expect(mid[k], k).toBeLessThan(big[k]);
    }
    // Still a step up from the guns that fire those rounds for less.
    expect(small.damage).toBeGreaterThan(WEAPONS.smg.damage);
    expect(mid.damage).toBeGreaterThan(WEAPONS.gimlet.damage);
    // Never a cone.
    for (const d of [small, mid]) expect(d.spread).toBe(0);
  });

  it('are one or neither, and go with every other mod', () => {
    expect(CHAMBERINGS).toEqual(['harrow9mm', 'harrow556']);
    expect(modsClash('harrow9mm', 'harrow556')).toBe(true);
    for (const m of MOD_ORDER.filter(m => MODS[m].weapon === 'harrow' && !CHAMBERINGS.includes(m))) {
      for (const cal of CHAMBERINGS) expect(modsClash(cal, m), m).toBe(false);
    }
  });

  it('are what the ammunition, barrels and cans work on: each keeps its share of the new round', () => {
    for (const [cal, own] of [['harrow9mm', HARROW_9MM], ['harrow556', HARROW_556]] as const) {
      expect(row(cal, 'harrowAp').damage).toBeCloseTo(own.damage * AMMO.ap.flesh, 6);
      expect(row(cal, 'harrowHp').damage).toBeCloseTo(own.damage * AMMO.hp.flesh, 6);
      expect(row(cal, 'harrowPlusP').damage).toBeCloseTo(own.damage * AMMO.plusP.flesh, 6);
      expect(row(cal, 'harrowAp').penetration).toBeCloseTo(own.penetration + AMMO.ap.penetration, 6);
      expect(row(cal, 'harrowHp').penetration).toBe(0);
      expect(row(cal, 'harrowPlusP').penetration).toBeCloseTo(own.penetration, 6);
      const rate = 60 / own.interval;
      expect(rpm(cal, 'harrowShort')).toBeCloseTo(rate * 1.15, 6);
      expect(rpm(cal, 'harrowSd')).toBeCloseTo(rate * 1.15, 6);
      expect(rpm(cal, 'harrowLong')).toBeCloseTo(rate * 0.95, 6);
      expect(row(cal, 'harrowLong').damage).toBeCloseTo(own.damage * 1.2, 6);
      expect(row(cal, 'harrowLong').falloff!.from).toBeCloseTo(own.falloff.from * 1.3, 6);
      // The SD barrel is still exactly the short barrel and the can.
      expect(row(cal, 'harrowSd')).toEqual(row(cal, 'harrowShort', 'harrowCan'));
    }
    // A pistol round never takes a rifle's bite on plates from a barrel.
    expect(row('harrow9mm', 'harrowLong').armour).toBe('medium');
    expect(row('harrow9mm', 'harrowLong', 'harrowAp').armorPiercing).toBeFalsy();
  });

  it('sound and flash as their own calibre, loud and through a can', () => {
    const id = (...m: ModId[]) => row(...m).sounds[0]!.id;
    expect([id('harrow9mm'), id('harrow9mm', 'harrowShort'), id('harrow9mm', 'harrowCan'), id('harrow9mm', 'harrowSd')])
      .toEqual(['smg_shot', 'smg_shot', 'smg_suppressed_shot', 'smg_suppressed_shot']);
    expect([id('harrow556'), id('harrow556', 'harrowShort'), id('harrow556', 'harrowCan'), id('harrow556', 'harrowSd')])
      .toEqual(['gimlet_shot', 'gimlet_shot', 'gimlet_suppressed_shot', 'gimlet_suppressed_shot']);
    // The short barrel's side blast is a rifle round's: the 9 mm has none.
    expect(row('harrow9mm', 'harrowShort').muzzle).toBe('smg');
    expect(row('harrow556', 'harrowShort').muzzle).toBe('carbineShort');
    expect(row('harrow9mm').casing).toBe('pistol');
  });

  it('wound like the gun that fires that round, and count as the Harrow for the kill', () => {
    const shot = (...m: ModId[]) => fillShot({} as ShotSpec, row(...m), 30, { ricochet: 0 } as never, new THREE.Vector3());
    const hit = (s: ShotSpec) => ({ type: 'bullet', source: s.source, shieldMode: s.shieldMode } as DamageInfo);
    const nine = hit(shot('harrow9mm')), five = hit(shot('harrow556')), big = hit(shot());
    for (const h of [nine, five, big]) expect(h.source).toBe('harrow');
    expect([woundSource(nine), woundSource(five), woundSource(big)]).toEqual(['smg', 'gimlet', 'harrow']);
    expect([isSmallArm(nine), isSmallArm(five), isSmallArm(big)]).toEqual([true, false, false]);
    expect([headImpact(nine), headImpact(five), headImpact(big)]).toEqual([undefined, 'rifle', 'rifle']);
    expect([damageFamily(nine), damageFamily(five), damageFamily(big)]).toEqual([Family.rapid, Family.rapid, Family.heavy]);
    // The tag a co-op guest's claim carries is one the host lets through.
    for (const h of [nine, five]) expect(SHIELD_MODES.has(h.shieldMode!)).toBe(true);
    expect([shot('harrow9mm').wallSource, shot('harrow556').wallSource, shot().wallSource]).toEqual(['smg', 'gimlet', undefined]);
  });

  it('refill to the new magazine in the game and go back to 24 when taken off', async () => {
    const w = (await makeRange()).weapons;
    w.give('harrow');
    for (const m of ['harrow556', 'harrow9mm', 'harrowMag'] as const) w.grantMod(m);
    w.fitMod('harrow556', true);
    expect(w.ammo('harrow')).toMatchObject({ magSize: 30, maxReserve: 360 });
    w.fitMod('harrowMag', true);
    expect(w.ammo('harrow').magSize).toBe(40);
    w.fitMod('harrow9mm', true);
    expect(w.fitted.has('harrow556')).toBe(false);
    w.fitMod('harrow9mm', false);
    w.fitMod('harrowMag', false);
    expect(w.ammo('harrow')).toMatchObject({ magSize: 24, maxReserve: WEAPONS.harrow.maxReserve });
  });

  it('have PVP rows of their own that the other mods build on', () => {
    for (const cal of CHAMBERINGS) {
      expect(pvpModdedStats('harrow', [cal])).toEqual(PVP_CONVERSIONS[cal]);
      expect(pvpModdedStats('harrow', [cal, 'harrowMag']).magSize).toBe(40);
      expect(pvpModdedStats('harrow', [cal, 'harrowPlusP']).damage).toBeCloseTo(PVP_CONVERSIONS[cal]!.damage * 1.2, 6);
      const dps = PVP_CONVERSIONS[cal]!.damage * PVP_CONVERSIONS[cal]!.rpm;
      expect(dps).toBeGreaterThan(PVP_WEAPON_STATS.smg.damage * PVP_WEAPON_STATS.smg.rpm * 0.95);
      expect(dps).toBeLessThan(PVP_WEAPON_STATS.harrow.damage * PVP_WEAPON_STATS.harrow.rpm * 1.06);
    }
  });
});

describe('Harrow vented forend', () => {
  it('changes nothing but the look, and gives way to the SD barrel\'s own shroud', () => {
    expect(row('harrowForend')).toEqual(row());
    for (const m of MOD_ORDER.filter(m => MODS[m].weapon === 'harrow' && m !== 'harrowForend')) expect(modsClash('harrowForend', m), m).toBe(m === 'harrowSd');
    expect(replacedMods(set('harrowForend', 'harrowCan'), 'harrowSd')).toEqual(['harrowForend', 'harrowCan'].sort((a, b) => MOD_ORDER.indexOf(a as ModId) - MOD_ORDER.indexOf(b as ModId)));
    expect(clashNote('harrowForend', ['harrowSd'])).toMatch(/SD barrel brings its own shroud/);
  });
});

describe('rows for the shop and co-op', () => {
  it.each([['harrow9mm', 600], ['harrow556', 700], ['harrowForend', 300]] as const)('%s costs %i, opens before round 10 of Endless Humans', (id, price) => {
    expect(MOD_WARES[id].price).toBe(price);
    expect(lockWave('outpost', MOD_WARES[id].wave)).toBeLessThanOrEqual(9);
    expect(MOD_WARES[id].lore.length).toBeGreaterThan(40);
    expect(REMOTE_MODS[id]).toBeDefined();
  });
});

describe('the parts they show', () => {
  const dressed = (...mods: ModId[]) => {
    const root = def.model.root.clone();
    root.visible = true;
    dressModel(root, def, set(...mods));
    return (name: string) => {
      let o: THREE.Object3D | null = root.getObjectByName(name) ?? null;
      expect(o, name).not.toBeNull();
      for (; o; o = o.parent) if (!o.visible) return false;
      return true;
    };
  };
  const RECV = { '': 'recvStd', harrow9mm: 'recv9', harrow556: 'recv556' } as const;
  const TAG = { '': '762', harrow9mm: '9', harrow556: '556' } as const;

  it('one receiver, one magazine of the right length, one round, for every calibre', () => {
    for (const cal of ['', 'harrow9mm', 'harrow556'] as const) for (const ext of [false, true]) {
      const vis = dressed(...([cal, ext && 'harrowMag'].filter(Boolean) as ModId[]));
      for (const c of ['', 'harrow9mm', 'harrow556'] as const) {
        expect(vis(RECV[c]), `${cal} ${RECV[c]}`).toBe(c === cal);
        expect(vis(`magStd${TAG[c]}`)).toBe(c === cal && !ext);
        expect(vis(`magExt${TAG[c]}`)).toBe(c === cal && ext);
        expect(vis(`round${TAG[c]}`)).toBe(c === cal);
      }
    }
  });

  it('the handle, its sights and the Flat Top\'s plate go black with the 5.56 receiver and only with it', () => {
    for (const cal of [null, 'harrow9mm', 'harrow556'] as const) {
      const on = (m: ModId[], part: string) => {
        const vis = dressed(...(cal ? [cal, ...m] : m));
        expect([vis(`${part}Steel`), vis(`${part}Poly`)], `${cal} ${part}`).toEqual(cal === 'harrow556' ? [false, true] : [true, false]);
      };
      for (const part of ['handleFeet', 'handleArch', 'handleRail', 'rearSight']) on([], part);
      on(['harrowFlatTop'], 'flatTop');
      on(['harrowIsight'], 'isight');
    }
    const flat = dressed('harrow556', 'harrowFlatTop');
    for (const part of ['handleArchPoly', 'rearSightPoly', 'isightPoly']) expect(flat(part), part).toBe(false);
  });

  it('a forend for each barrel in place of its own, black, or green with the green furniture', () => {
    for (const [barrel, tag] of [[null, 'Std'], ['harrowShort', 'Short'], ['harrowLong', 'Long']] as const) {
      const own = tag.toLowerCase() + 'Furniture';
      const plain = dressed(...(barrel ? [barrel] : []));
      expect([plain(own), plain(`forend${tag}`)]).toEqual([true, false]);
      const vis = dressed('harrowForend', ...(barrel ? [barrel] : []));
      expect(vis(own)).toBe(false);
      for (const t of ['Std', 'Short', 'Long']) expect(vis(`forend${t}Dark`), `${tag} ${t}`).toBe(t === tag);
      const green = dressed('harrowForend', 'harrowGreen', ...(barrel ? [barrel] : []));
      expect([green(`forend${tag}Dark`), green(`forend${tag}Green`)]).toEqual([false, true]);
    }
  });

  it('empties the clear magazine as it fires and brings up a full one', () => {
    const shown = (mag: number, reload = -1, ext = false) => {
      const a = new Anim();
      a.parts = def.model.parts;
      a.model = def.model;
      a.mods = set('harrow556');
      a.magSize = ext ? 40 : 30;
      a.mag = mag;
      a.reload = reload;
      a.reloadFromEmpty = mag === 0;
      def.model.resetParts();
      def.animate(a);
      return Object.entries(def.model.parts).filter(([n, p]) => n.startsWith(ext ? 'roundsExt' : 'roundsStd') && p.visible).length;
    };
    expect([shown(30), shown(16), shown(1), shown(0)]).toEqual([4, 3, 1, 0]);
    expect([shown(40, -1, true), shown(0, -1, true)]).toEqual([5, 0]);
    expect([shown(0, 0.2), shown(0, 0.55)]).toEqual([0, 4]);
  });
});
