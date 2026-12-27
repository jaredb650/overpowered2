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
    // Owner, 2026-12-27: the 9 mm "slightly more damaging than an SMG", the 5.56 "around the Gimlet, if not just a touch more".
    for (const [conv, gun] of [[small, WEAPONS.smg], [mid, WEAPONS.gimlet]] as const) {
      expect(conv.damage / gun.damage).toBeGreaterThan(1);
      expect(conv.damage / gun.damage).toBeLessThanOrEqual(1.1);
      const a_second = (d: { damage: number; interval: number }) => d.damage / d.interval;
      expect(a_second(conv) / a_second(gun)).toBeGreaterThan(0.95);
      expect(a_second(conv) / a_second(gun)).toBeLessThanOrEqual(1.1);
      expect(conv.severMult).toBe(gun.severMult);
    }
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
    expect(row('harrowSkeleton')).toEqual(row());
    for (const m of ['harrowPoly', 'harrowStock'] as const) expect(modsClash('harrowSkeleton', m)).toBe(true);
    for (const m of MOD_ORDER.filter(m => MODS[m].weapon === 'harrow' && m !== 'harrowForend')) expect(modsClash('harrowForend', m), m).toBe(m === 'harrowSd');
    expect(replacedMods(set('harrowForend', 'harrowCan'), 'harrowSd')).toEqual(['harrowForend', 'harrowCan'].sort((a, b) => MOD_ORDER.indexOf(a as ModId) - MOD_ORDER.indexOf(b as ModId)));
    expect(clashNote('harrowForend', ['harrowSd'])).toMatch(/SD barrel brings its own shroud/);
  });
});

describe('rows for the shop and co-op', () => {
  it.each([['harrow9mm', 600], ['harrow556', 700], ['harrowForend', 300], ['harrowSkeleton', 350]] as const)('%s costs %i, opens before round 10 of Endless Humans', (id, price) => {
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

  it('every metal part of the top takes the receiver\'s finish: steel, dark steel or black polymer', () => {
    for (const [cal, want] of [[null, 'Steel'], ['harrow9mm', 'Dark'], ['harrow556', 'Poly']] as const) {
      const on = (m: ModId[], part: string) => {
        const vis = dressed(...(cal ? [cal, ...m] : m));
        for (const f of ['Steel', 'Dark', 'Poly']) expect(vis(part + f), `${cal} ${part}${f}`).toBe(f === want);
      };
      for (const part of ['handleFeet', 'handleArch', 'handleRail', 'rearSight']) on([], part);
      on(['harrowFlatTop'], 'flatTop');
      on(['harrowIsight'], 'isight');
      const vis = dressed(...(cal ? [cal] : []));
      for (const part of ['frontSightStd', 'stockStdMetal']) expect([vis(`${part}Bright`), vis(`${part}Dark`)], `${cal} ${part}`).toEqual(cal ? [false, true] : [true, false]);
    }
    const flat = dressed('harrow556', 'harrowFlatTop');
    for (const part of ['handleArchPoly', 'rearSightPoly', 'isightPoly']) expect(flat(part), part).toBe(false);
  });

  const BARRELS = [[null, 'Std', 'std'], ['harrowShort', 'Short', 'short'], ['harrowLong', 'Long', 'long']] as const;
  /** Half the width of what shows of a part, and how far it reaches forward. */
  const size = (part: string) => {
    const box = new THREE.Box3().setFromObject(def.model.parts[part]!);
    return { half: box.max.x, front: box.min.z, top: box.max.y, bottom: box.min.y };
  };

  it('the 9 mm slims every handguard, barrel and muzzle device; the 5.56 its metal', () => {
    for (const [barrel, tag, own] of BARRELS) for (const cal of [null, 'harrow9mm', 'harrow556'] as const) {
      const vis = dressed(...([barrel, cal].filter(Boolean) as ModId[]));
      const note = `${barrel} ${cal}`;
      expect([vis(`${own}Own762`), vis(`${own}Own9`)], note).toEqual(cal === 'harrow9mm' ? [false, true] : [true, false]);
      expect([vis(`${own}BoreBig`), vis(`${own}BoreSlim`)], note).toEqual(cal ? [false, true] : [true, false]);
      expect([vis(`collar${tag}Big`), vis(`collar${tag}Slim`)], note).toEqual(cal ? [false, true] : [true, false]);
      expect([vis('muzzleStdBig'), vis('muzzleStdSlim'), vis('muzzleStdLug')], note).toEqual([!cal, cal === 'harrow556', cal === 'harrow9mm']);
      const brake = dressed(...([barrel, cal, 'harrowBrake'].filter(Boolean) as ModId[]));
      expect([brake('brakeBig'), brake('brakeSlim')], note).toEqual(cal ? [false, true] : [true, false]);
      const can = dressed(...([barrel, cal, 'harrowCan'].filter(Boolean) as ModId[]));
      expect([can('canBig'), can('canSlim')], note).toEqual(cal ? [false, true] : [true, false]);
      // Really slimmer: a fifth or more off the handguard, a quarter off the barrel.
      expect(size(`${own}Guard9Walnut`).half).toBeLessThan(size(`${own}GuardWalnut`).half * 0.8);
      expect(size(`${own}BoreSlim`).half).toBeLessThan(size(`${own}BoreBig`).half * 0.77);
    }
    for (const cal of [null, 'harrow9mm', 'harrow556'] as const) {
      const vis = dressed(...(['harrowSd', cal].filter(Boolean) as ModId[]));
      expect([vis('sd762'), vis('sd9')]).toEqual(cal === 'harrow9mm' ? [false, true] : [true, false]);
    }
    expect(size('sd9').half).toBeLessThan(size('sd762').half * 0.8);
    // Same reach, so the same muzzle point serves both.
    expect(size('sd9').front).toBeCloseTo(size('sd762').front, 2);
  });

  it('a forend for each barrel in place of its own, slim on the 9 mm, black, or green with the green furniture', () => {
    for (const [barrel, tag, own] of BARRELS) {
      const plain = dressed(...(barrel ? [barrel] : []));
      expect([plain(`${own}Furniture`), plain(`forend${tag}`)]).toEqual([true, false]);
      for (const cal of [null, 'harrow9mm'] as const) {
        const mods = [barrel, cal, 'harrowForend'].filter(Boolean) as ModId[];
        const n = cal ? '9' : '762';
        const vis = dressed(...mods);
        expect(vis(`${own}Furniture`)).toBe(false);
        // It swallows the front collar: nothing but the barrel and the sights stands out of it.
        expect(vis(`collar${tag}`)).toBe(false);
        for (const t of ['Std', 'Short', 'Long']) for (const s of ['762', '9']) expect(vis(`forend${t}${s}Dark`), `${mods} ${t}${s}`).toBe(t === tag && s === n);
        const green = dressed(...mods, 'harrowGreen');
        expect([green(`forend${tag}${n}Dark`), green(`forend${tag}${n}Green`)]).toEqual([false, true]);
      }
      expect(size(`forend${tag}9Dark`).half).toBeLessThan(size(`forend${tag}762Dark`).half * 0.86);
      // Every slot is really open, on both flanks, and so is the handle's way along the left one.
      def.model.root.updateMatrixWorld(true);
      const ray = new THREE.Raycaster();
      const open = (side: 1 | -1, y: number) => {
        let holes = 0, was = true, longest = 0, run = 0;
        const part = def.model.parts[`forend${tag}762Dark`]!;
        for (let z = size(`forend${tag}762Dark`).front + 0.03; z < -0.158; z += 0.001) {
          ray.set(new THREE.Vector3(side, y, z), new THREE.Vector3(-side, 0, 0));
          const hit = ray.intersectObject(part, true)[0];
          const solid = !!hit && hit.point.x * side > 0;
          if (!solid && was) holes++;
          run = solid ? 0 : run + 0.001;
          longest = Math.max(longest, run);
          was = solid;
        }
        return { holes, longest };
      };
      const least = { Std: 8, Short: 7, Long: 12 }[tag];
      expect(open(1, 0.0745).holes, `${tag} right`).toBeGreaterThanOrEqual(least);
      expect(open(-1, 0.0745).holes, `${tag} left`).toBeGreaterThanOrEqual(4);
      expect(open(-1, 0.0725).longest, `${tag} handle`).toBeGreaterThan(0.10);
    }
  });

  it('folds the cocking handle into the forend, and swings it out only for a reload that uses it', () => {
    /** How far the handle stands out to the left of the gun's middle. */
    const reach = (mods: ModId[], reload = -1, empty = true) => {
      const a = new Anim();
      a.parts = def.model.parts;
      a.model = def.model;
      a.mods = set(...mods);
      a.magSize = 30;
      a.mag = empty ? 0 : 12;
      a.reload = reload;
      a.reloadFromEmpty = empty && reload >= 0;
      def.model.resetParts();
      def.animate(a);
      def.model.root.updateMatrixWorld(true);
      const p = def.model.parts.chargeStd!;
      const v = new THREE.Vector3();
      let x = 0;
      p.traverse(o => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        const at = mesh.geometry.getAttribute('position');
        const toRoot = def.model.root.matrixWorld.clone().invert().multiply(mesh.matrixWorld);
        for (let i = 0; i < at.count; i++) x = Math.min(x, v.fromBufferAttribute(at, i).applyMatrix4(toRoot).x);
      });
      return -x;
    };
    expect(reach([])).toBeGreaterThan(0.029);
    // Folded, it stays inside the handguard's own width.
    expect(reach(['harrowForend'])).toBeLessThan(size('forendStd762Dark').half);
    expect(reach(['harrowForend'], 0.3, false)).toBeLessThan(size('forendStd762Dark').half);
    expect(reach(['harrowForend'], 0.07)).toBeCloseTo(reach([], 0.07), 5);
    expect(reach(['harrowForend'], 0.98)).toBeLessThan(size('forendStd762Dark').half);
  });

  it('the polymer and skeleton stocks take the receiver\'s end cap off and wrap their own over its back', () => {
    for (const cal of [null, 'harrow9mm', 'harrow556'] as const) {
      const cap = cal === 'harrow9mm' ? 'cap9' : cal === 'harrow556' ? 'cap556' : 'cap762';
      for (const stock of [null, 'harrowStock', 'harrowPoly', 'harrowSkeleton'] as const) {
        const vis = dressed(...([cal, stock].filter(Boolean) as ModId[]));
        expect(vis(cap), `${cal} ${stock}`).toBe(stock === null || stock === 'harrowStock');
      }
    }
    for (const part of ['stockPoly', 'stockSkeleton']) {
      const box = new THREE.Box3().setFromObject(def.model.parts[part]!);
      // From over the receiver's end (z 0.13) to the walnut stock's length.
      expect(box.min.z, part).toBeLessThan(0.12);
      expect(box.max.z, part).toBeGreaterThan(0.40);
      expect(box.max.z, part).toBeLessThan(0.43);
    }
  });

  it('the polymer and skeleton stocks fall from the receiver to the comb once, in one curve', () => {
    for (const part of ['stockPoly', 'stockSkeleton']) {
      const stock = def.model.parts[part]!;
      stock.visible = true;
      stock.updateWorldMatrix(true, true);
      const top = (z: number): number => new THREE.Raycaster(new THREE.Vector3(0, 0.2, z), new THREE.Vector3(0, -1, 0)).intersectObject(stock, true)[0]!.point.y;
      let falls = 0;
      let falling = false;
      for (let z = 0.120; z < 0.375; z += 0.005) {
        const drop = top(z) - top(z + 0.005);
        expect(drop, `${part} rises at ${z}`).toBeGreaterThan(-0.0004);
        if (drop > 0.0004 && !falling) falls++;
        falling = drop > 0.0004;
      }
      expect(falls, part).toBe(1);
      expect(top(0.120) - top(0.300), part).toBeGreaterThan(0.02);
    }
  });

  it('the pistol grip leans back from a hollow for the hand, to a lip at its foot, in every finish', () => {
    for (const finish of ['Walnut', 'Green', 'Black']) {
      const grip = def.model.parts[`gripPanel${finish}`]!;
      grip.visible = true;
      grip.updateWorldMatrix(true, true);
      const hit = (from: THREE.Vector3, dir: THREE.Vector3): THREE.Vector3 => new THREE.Raycaster(from, dir).intersectObject(grip, true)[0]!.point;
      const back = (y: number): number => hit(new THREE.Vector3(0, y, 0.3), new THREE.Vector3(0, 0, -1)).z;
      const front = (y: number): number => hit(new THREE.Vector3(0, y, -0.3), new THREE.Vector3(0, 0, 1)).z;
      // The tang above the hollow, the hollow, and the body below it.
      expect(back(-0.008) - back(-0.027), finish).toBeGreaterThan(0.012);
      expect(back(-0.080) - back(-0.027), finish).toBeGreaterThan(0.012);
      expect(front(-0.100) - front(-0.040), finish).toBeGreaterThan(0.020);
      // Solid from outside (an inside-out loft shows its far wall), and narrower than the receiver.
      const side = hit(new THREE.Vector3(0.3, -0.080, 0.075), new THREE.Vector3(-1, 0, 0)).x;
      expect(side, finish).toBeGreaterThan(0.014);
      expect(side, finish).toBeLessThan(0.019);
    }
  });

  it('comes with a stock that is wood from the end cap to the butt plate, unlike the polymer stock in profile', () => {
    const wood = def.model.parts.stockPanelWalnut!;
    const metal = new THREE.Box3().setFromObject(def.model.parts.stockStdMetalBright!);
    const box = new THREE.Box3().setFromObject(wood);
    expect(box.min.z).toBeLessThan(0.150);
    expect(box.max.z).toBeGreaterThan(0.385);
    // The only metal is at the butt end: the plate and the sling loop.
    expect(metal.min.z).toBeGreaterThan(0.32);
    for (const p of ['stockPanelWalnut', 'stockPoly']) { def.model.parts[p]!.visible = true; def.model.parts[p]!.updateWorldMatrix(true, true); }
    const top = (part: string, z: number): number => new THREE.Raycaster(new THREE.Vector3(0, 0.2, z), new THREE.Vector3(0, -1, 0)).intersectObject(def.model.parts[part]!, true)[0]!.point.y;
    for (let z = 0.170; z < 0.380; z += 0.010) expect(top('stockPanelWalnut', z), `${z}`).toBeGreaterThan(top('stockPanelWalnut', z + 0.010));
    expect(top('stockPanelWalnut', 0.230) - top('stockPoly', 0.230)).toBeGreaterThan(0.010);
  });

  it('keeps the extended 7.62 magazine straight for its upper half and bends it a little toward the foot', () => {
    const mag = def.model.parts.magExt762!;
    mag.visible = true;
    mag.updateWorldMatrix(true, true);
    const foot = new THREE.Box3().setFromObject(mag).min.y;
    const origin = mag.getWorldPosition(new THREE.Vector3());
    const front = (y: number): number => new THREE.Raycaster(new THREE.Vector3(0, y, -0.6), new THREE.Vector3(0, 0, 1)).intersectObject(mag, true)[0]!.point.z;
    expect(front(origin.y - 0.080)).toBeCloseTo(front(origin.y), 4);
    const bend = front(origin.y) - front(foot + 0.020);
    expect(bend).toBeGreaterThan(0.006);
    expect(bend).toBeLessThan(0.018);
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
