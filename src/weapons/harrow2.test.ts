import * as THREE from 'three';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { ModId } from '../core/gameplay';
import { lookup } from '../audio/catalog';
import { MOD_WARES, lockWave } from '../contracts/shop/data';
import { sanitizeStarterMods } from '../contracts/starter';
import { validateWeaponMods } from '../pvp/loadout';
import { clashNote, previewMods, replacedMods, slotViewAngle } from '../ui/screens/catalogue';
import { REMOTE_MODS } from './watch';
import { WEAPONS } from './data';
import { MODS, moddedDef, modsClash } from './mods';
import { makeRange } from './testkit';
import { Anim, type ViewDef } from './viewmodels/def';
import { Kit } from './viewmodels/kit/kit';
import type { VmMaterials } from './viewmodels/kit/materials';
import { harrowDef } from './viewmodels/models/harrow';
import { dressModel } from './viewmodels/rest';

let def: ViewDef;

function makeStubKit(): Kit {
  vi.stubGlobal('document', {
    createElement: () => ({
      getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }),
    }),
  });
  const material = new THREE.MeshStandardMaterial();
  return new Kit({
    hard: material,
    glass: material,
    decal: material,
    decalRegions: new Proxy({}, { get: () => [0, 0, 1, 1] }),
    glow(color: number, intensity: number) {
      const glow = new THREE.MeshBasicMaterial({ color });
      glow.color.multiplyScalar(intensity);
      glow.userData.base = glow.color.clone();
      return glow;
    },
  } as unknown as VmMaterials);
}

beforeAll(() => {
  def = harrowDef(makeStubKit());
});

describe('Harrow furniture', () => {
  it('swaps finishes independently of the stock and barrel', () => {
    const fitted = new Set<ModId>(['harrowGreen', 'harrowStock', 'harrowSd']);
    expect(replacedMods(fitted, 'harrowBlack')).toEqual(['harrowGreen']);
    expect(MOD_WARES.harrowGreen.price).toBeGreaterThan(0);
    expect(MOD_WARES.harrowBlack.price).toBeGreaterThan(0);
  });

  it('changes all visible walnut together while leaving the SD shroud black', () => {
    const root = def.model.root.clone();
    root.visible = true;
    const colors = (name: string) => {
      const out = new Set<number>();
      root.traverseVisible(part => {
        if (part.name !== name) return;
        part.traverseVisible(mesh => {
          if (!(mesh instanceof THREE.Mesh)) return;
          const a = mesh.geometry.getAttribute('aAlb')?.array;
          if (a) for (let i = 0; i < a.length; i += 4) out.add((a[i] << 16) | (a[i + 1] << 8) | a[i + 2]);
        });
      });
      return out;
    };
    for (const [barrel, guard] of [[null, 'stdGuard'], ['harrowShort', 'shortGuard'], ['harrowLong', 'longGuard'], ['harrowSd', null]] as const) {
      for (const [mod, finish, color] of [['harrowGreen', 'Green', 0x5a604e], ['harrowBlack', 'Black', 0x1f2124], [null, 'Walnut', 0x4a2d1c]] as const) {
        const mods = new Set<ModId>();
        if (barrel) mods.add(barrel);
        if (mod) mods.add(mod);
        dressModel(root, def, mods);
        for (const panel of ['gripPanel', 'stockPanel', 'stdGuard', 'shortGuard', 'longGuard']) {
          const active = panel === 'gripPanel' || panel === 'stockPanel' || panel === guard;
          for (const variant of ['Walnut', 'Green', 'Black']) {
            const visible = colors(panel + variant);
            if (active && variant === finish) expect(visible.has(color), panel + variant).toBe(true);
            else expect(visible.size, panel + variant).toBe(0);
          }
        }
        if (!guard) expect(colors('barrelSd').has(0x1f2124)).toBe(true);
      }
    }
  });
});

describe('Harrow 2.0 stats, mods, and wiring', () => {
  it('keeps base Harrow stats and reload times unchanged', () => {
    const h = WEAPONS.harrow;
    expect(h.damage).toBe(60);
    expect(h.magSize).toBe(24);
    expect(h.interval).toBeCloseTo(60 / 600, 6);
    expect(h.reloadTime).toBeCloseTo(1.35, 6);
    expect(h.tacticalReload!.scale).toBeCloseTo(0.78, 6);
    expect(h.reloadTime * h.tacticalReload!.scale).toBeCloseTo(1.053, 6);
    expect(h.muzzle).toBe('carbine');
  });

  it('registers all four new mods in MODS, shop catalogue, SLOT_ANGLES, and REMOTE_MODS', () => {
    const ids: ModId[] = ['harrowLong', 'harrowCan', 'harrowStock', 'harrowBolt'];
    for (const id of ids) {
      expect(MODS[id]).toBeDefined();
      expect(MODS[id].weapon).toBe('harrow');
      expect(MOD_WARES[id]).toBeDefined();
      expect(REMOTE_MODS[id]).toBeDefined();
    }
    expect(slotViewAngle('stock')).toBeDefined();
    expect(MODS.harrowLong.slot).toBe('barrel');
    expect(MODS.harrowCan.slot).toBe('muzzle');
    expect(MODS.harrowStock.slot).toBe('stock');
    expect(MODS.harrowBolt.slot).toBe('trigger');
  });

  it('computes Harrow 2.0 mod stats and fire-rate stacks cleanly', () => {
    const base = moddedDef('harrow', new Set());
    const long = moddedDef('harrow', new Set<ModId>(['harrowLong']));
    const can = moddedDef('harrow', new Set<ModId>(['harrowCan']));
    const stock = moddedDef('harrow', new Set<ModId>(['harrowStock']));
    const bolt = moddedDef('harrow', new Set<ModId>(['harrowBolt']));
    const fastStack = moddedDef('harrow', new Set<ModId>(['harrowShort', 'harrowBrake', 'harrowBolt']));

    // Long barrel: heavier hit, heavy armour class, 570 rpm, Awl penetration bonus.
    expect(long.damage).toBeCloseTo(72, 3);
    expect(60 / long.interval).toBeCloseTo(570, 1);
    expect(long.armour).toBe('heavy');
    expect(long.penetration).toBeGreaterThan(base.penetration);

    // Suppressor: quiet suppressed flash + the Harrow's own suppressed shot.
    expect(can.muzzle).toBe('suppressed');
    expect(can.sounds[0].id).toBe('harrow2_suppressed_shot');

    // Folding stock: faster draw and ADS in exchange for slightly livelier kick/recoil, same damage/RPM.
    expect(stock.drawTime).toBeLessThan(base.drawTime);
    expect(stock.ads!.time).toBeLessThan(base.ads!.time);
    expect(stock.kick).toBeGreaterThan(base.kick);
    expect(stock.recoil).toBeGreaterThan(base.recoil);
    expect(stock.damage).toBe(base.damage);
    expect(stock.interval).toBe(base.interval);

    // Tuned bolt: +15% RPM solo (690 rpm) and stacks cleanly with short + brake (~833 rpm).
    expect(60 / bolt.interval).toBeCloseTo(690, 1);
    expect(60 / fastStack.interval).toBeCloseTo(600 * 1.15 * 1.05 * 1.15, 1);
  });

  it.each([
    { weapon: 'harrow', stock: true, drawTime: 0.1804 },
    { weapon: 'harrow', stock: false, drawTime: 0.22 },
    { weapon: 'thresher', stock: false, drawTime: WEAPONS.thresher.drawTime },
  ] as const)('uses a $drawTime s draw to switch to $weapon (folding stock: $stock)', async ({ weapon, stock, drawTime }) => {
    const r = await makeRange();
    if (stock) {
      r.weapons.grantMod('harrowStock');
      r.weapons.fitMod('harrowStock');
    }
    r.weapons.give(weapon);
    const equip = vi.spyOn(r.ctx.viewmodel, 'equip');
    const fired = vi.fn();
    r.ctx.events.on('weapon:fired', fired);
    r.weapons.switchTo(weapon);
    expect(r.weapons.current).toBe(weapon);
    expect(equip).toHaveBeenCalledOnce();
    expect(equip.mock.calls[0]![1]).toBeCloseTo(drawTime, 6);
    r.input.simulate('fire', true);
    const frames = Math.ceil(drawTime * 1000);
    r.run((frames - 1) / 1000, 1000);
    expect(fired).not.toHaveBeenCalled();
    r.run(0.002, 1000);
    expect(fired).toHaveBeenCalledOnce();
  });

  it('gives unsuppressed short barrel concussive FX without adding spread, and the suppressor tames it on the short barrel', () => {
    const base = moddedDef('harrow', new Set());
    const short = moddedDef('harrow', new Set<ModId>(['harrowShort']));
    const sd = moddedDef('harrow', new Set<ModId>(['harrowShort', 'harrowCan']));

    expect(short.muzzle).toBe('carbineShort');
    expect(short.fovPunch).toBeGreaterThan(base.fovPunch);
    expect(short.shake).toBeGreaterThan(base.shake);
    expect(short.spread).toBe(base.spread);

    // Short + Suppressor: suppressed muzzle flash & audio, tamed recoil/punch.
    expect(sd.muzzle).toBe('suppressed');
    expect(sd.fovPunch).toBe(base.fovPunch);
    expect(sd.shake).toBe(base.shake);
  });
});

describe('Harrow 2.0 viewmodel, mod dressing, and animations', () => {
  it('builds finite geometry with all Spine v2 parts and sockets', () => {
    let meshCount = 0;
    def.model.root.traverse(o => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      meshCount++;
      const pos = m.geometry.getAttribute('position');
      for (let i = 0; i < pos.count * 3; i++) {
        expect(Number.isFinite(pos.array[i])).toBe(true);
      }
    });
    expect(meshCount).toBeGreaterThan(10);
    for (const part of [
      'barrelStd', 'barrelShort', 'shortNavy', 'barrelSd', 'barrelLong',
      'muzzleStd', 'brake', 'can', 'canRegular',
      'stockStd', 'stockFold',
      'magStd', 'magExt', 'magwell',
      'boltStd', 'boltTuned', 'boltHardware', 'chargeStd', 'chargeTuned',
    ]) {
      expect(def.model.parts[part], `missing part ${part}`).toBeDefined();
    }
    for (const sock of ['muzzle', 'muzzleShort', 'muzzleLong', 'muzzleBrake', 'muzzleCan', 'muzzleSd', 'gripR', 'gripL', 'magHold', 'chargeHold', 'chargeSlapReady', 'chargeSlapHit', 'chargeSlapThrough']) {
      expect(def.model.sockets[sock], `missing socket ${sock}`).toBeDefined();
    }
  });

  it('dresses every major Harrow 2.0 combo cleanly, including MP5SD and long+can', () => {
    const isVis = (root: THREE.Object3D, name: string): boolean => {
      const obj = root.getObjectByName(name);
      if (!obj) return false;
      for (let p: THREE.Object3D | null = obj; p; p = p.parent) {
        if (!p.visible) return false;
      }
      return true;
    };

    const clone = def.model.root.clone();

    // Base
    dressModel(clone, def, new Set());
    expect(isVis(clone, 'barrelStd')).toBe(true);
    expect(isVis(clone, 'muzzleStd')).toBe(true);
    expect(isVis(clone, 'stockStd')).toBe(true);
    expect(isVis(clone, 'boltStd')).toBe(true);
    expect(isVis(clone, 'barrelShort')).toBe(false);
    expect(isVis(clone, 'barrelLong')).toBe(false);
    expect(isVis(clone, 'can')).toBe(false);

    // Short barrel alone (MP5 Navy)
    dressModel(clone, def, new Set<ModId>(['harrowShort']));
    expect(isVis(clone, 'barrelShort')).toBe(true);
    expect(isVis(clone, 'shortNavy')).toBe(true);
    expect(isVis(clone, 'shortSd')).toBe(false);
    expect(isVis(clone, 'barrelStd')).toBe(false);

    // Short barrel + Suppressor: the short Navy forend stays, the regular can on its muzzle.
    dressModel(clone, def, new Set<ModId>(['harrowShort', 'harrowCan']));
    expect(isVis(clone, 'barrelShort')).toBe(true);
    expect(isVis(clone, 'shortNavy')).toBe(true);
    expect(isVis(clone, 'barrelSd')).toBe(false);
    expect(isVis(clone, 'canRegular')).toBe(true);
    expect(isVis(clone, 'muzzleStd')).toBe(false);

    // SD barrel: its own black shroud and integral can, no muzzle mount at all.
    dressModel(clone, def, new Set<ModId>(['harrowSd']));
    expect(isVis(clone, 'barrelSd')).toBe(true);
    expect(isVis(clone, 'barrelShort')).toBe(false);
    expect(isVis(clone, 'barrelStd')).toBe(false);
    expect(isVis(clone, 'muzzleMount')).toBe(false);

    // Long barrel + Suppressor + Folding Stock + Tuned Bolt
    dressModel(clone, def, new Set<ModId>(['harrowLong', 'harrowCan', 'harrowStock', 'harrowBolt']));
    expect(isVis(clone, 'barrelLong')).toBe(true);
    expect(isVis(clone, 'canRegular')).toBe(true);
    expect(isVis(clone, 'stockFold')).toBe(true);
    expect(isVis(clone, 'stockStd')).toBe(false);
    expect(isVis(clone, 'boltTuned')).toBe(true);
    expect(isVis(clone, 'chargeTuned')).toBe(true);
    expect(isVis(clone, 'boltHardware')).toBe(true);
    expect(isVis(clone, 'boltStd')).toBe(false);
    expect(isVis(clone, 'chargeStd')).toBe(false);
  });

  it('orders carry-handle optics before barrels in def.mods and dims front tritium under optics', () => {
    const keys = Object.keys(def.mods ?? {});
    for (const optic of ['reddot', 'harrowHolo', 'harrowAcog']) {
      expect(keys.indexOf(optic)).toBeLessThan(keys.indexOf('harrowShort'));
      expect(keys.indexOf(optic)).toBeLessThan(keys.indexOf('harrowLong'));
    }

    const glowFor = (mods: ModId[]): number => {
      const a = new Anim();
      a.parts = def.model.parts;
      a.model = def.model;
      a.mods = new Set(mods);
      a.mag = a.magSize = 24;
      def.model.resetParts();
      let seen = -1;
      a.glow = (name: string, v: number) => { if (name === 'sight') seen = v; };
      def.animate(a);
      return seen;
    };
    expect(glowFor([])).toBe(1);
    expect(glowFor(['harrowShort'])).toBe(1);
    expect(glowFor(['harrowLong'])).toBe(1);
    expect(glowFor(['reddot'])).toBe(0);
    expect(glowFor(['harrowHolo'])).toBe(0);
    expect(glowFor(['harrowAcog'])).toBe(0);
  });

  it('rolls right without yaw during both reloads and only slaps from empty', () => {
    function checkRoll(a: Anim, p: number): void {
      const right = -THREE.MathUtils.radToDeg(a.gunR.z);
      expect(a.gunR.y).toBe(0);
      expect(right).toBeGreaterThanOrEqual(0);
      expect(right).toBeLessThanOrEqual(16.001);
      if (p >= 0.35 && p <= 0.6) expect(right).toBeCloseTo(16);
      if (p === 0 || p >= 0.93) expect(right).toBeCloseTo(0);
    }

    let maxLockPivot = 0;
    let maxChargeBack = 0;
    let maxMagDrop = 0;

    for (let i = 0; i <= 100; i++) {
      const p = i / 100;
      const a = new Anim();
      a.parts = def.model.parts;
      a.model = def.model;
      a.mods = new Set();
      a.mag = 0;
      a.magSize = 24;
      a.reload = p;
      a.reloadFromEmpty = true;
      def.model.resetParts();
      def.animate(a);

      checkRoll(a, p);
      maxLockPivot = Math.max(maxLockPivot, Math.abs(def.model.parts.chargePivot.rotation.z));
      maxChargeBack = Math.max(maxChargeBack, def.model.parts.charge.position.z);
      maxMagDrop = Math.max(maxMagDrop, -def.model.parts.mag.position.y);
    }
    expect(maxLockPivot).toBeGreaterThan(0.5);
    expect(maxChargeBack).toBeGreaterThan(0.05);
    expect(maxMagDrop).toBeGreaterThan(0.25);

    // The tactical reload leaves the charging handle untouched.
    let tacMaxPivot = 0;
    let tacMaxMagDrop = 0;
    for (let i = 0; i <= 100; i++) {
      const p = i / 100;
      const a = new Anim();
      a.parts = def.model.parts;
      a.model = def.model;
      a.mods = new Set();
      a.mag = 12;
      a.magSize = 24;
      a.reload = p;
      a.reloadFromEmpty = false;
      def.model.resetParts();
      def.animate(a);

      checkRoll(a, p);
      tacMaxPivot = Math.max(tacMaxPivot, Math.abs(def.model.parts.chargePivot.rotation.z));
      tacMaxMagDrop = Math.max(tacMaxMagDrop, -def.model.parts.mag.position.y);
    }
    expect(tacMaxPivot).toBe(0);
    expect(tacMaxMagDrop).toBeGreaterThan(0.25);
  });

  it('carries the edge of the glove through contact before curving back to support', () => {
    const { model } = def;
    const sample = (p: number) => {
      model.resetParts();
      const a = new Anim();
      a.model = model;
      a.parts = model.parts;
      a.reload = p;
      a.reloadFromEmpty = true;
      a.left.begin(def.left);
      def.animate(a);

      const hand = a.left;
      const wrist = new THREE.Vector3();
      const rotation = new THREE.Quaternion();
      for (let i = 0; i < hand.steps; i++) {
        const socket = model.sockets[hand.names[i]!]!;
        wrist.lerp(socket.getWorldPosition(new THREE.Vector3()), hand.weights[i]!);
        rotation.slerp(socket.getWorldQuaternion(new THREE.Quaternion()), hand.weights[i]!);
      }
      wrist.add(hand.nudge);
      const edge = new THREE.Vector3(-0.049, -0.011, -0.066).applyQuaternion(rotation).add(wrist);
      return { wrist, edge, hand };
    };

    const before = sample(0.801);
    const hit = sample(0.806);
    const pad = model.parts.chargePivot!.localToWorld(new THREE.Vector3(-0.029, 0.0008, 0.009));
    expect(hit.edge.distanceTo(pad)).toBeLessThan(0.008);
    for (const base of [4, 8, 12, 16]) expect(hit.hand.pose[base]).toBeLessThan(0.06);
    const after = sample(0.811);
    const incoming = before.wrist.y - hit.wrist.y;
    const outgoing = hit.wrist.y - after.wrist.y;
    expect(incoming).toBeGreaterThan(0.01);
    expect(outgoing / incoming).toBeCloseTo(1, 1);
    const bottom = sample(0.88);
    expect(bottom.wrist.y).toBeLessThan(after.wrist.y - 0.1);
    expect(bottom.wrist.x).toBeLessThan(hit.wrist.x - 0.03);
    const end = sample(1);
    expect(end.wrist.distanceTo(model.sockets.gripL!.getWorldPosition(new THREE.Vector3()))).toBeLessThan(1e-6);
  });

  it('adds concussive unsuppressed short-barrel recoil jolt with zero roll, and suppresses it with harrowCan', () => {
    const sample = (mods: ModId[]) => {
      const a = new Anim();
      a.parts = def.model.parts;
      a.model = def.model;
      a.mods = new Set(mods);
      a.mag = a.magSize = 24;
      a.sinceFire = 0.01;
      def.model.resetParts();
      def.animate(a);
      return { z: a.gunP.z, rx: a.gunR.x, ry: a.gunR.y, rz: a.gunR.z };
    };
    const base = sample([]);
    const short = sample(['harrowShort']);
    const sd = sample(['harrowShort', 'harrowCan']);
    const sdBarrel = sample(['harrowSd']);

    expect(short.z).toBeGreaterThan(base.z + 0.01);
    expect(short.rx).toBeGreaterThan(base.rx + 0.01);
    expect(short.ry).toBe(0);
    expect(short.rz).toBe(0);
    expect(sd.z).toBe(base.z);
    expect(sd.rx).toBe(base.rx);
    expect(sdBarrel.z).toBe(base.z);
    expect(sdBarrel.rx).toBe(base.rx);
  });
  it("plays the owner's Harrow 2.0 shot, suppressed shot and five reload sounds, the can clearly under the bare shot", () => {
    // Loudest-50 ms loudness of each file (src/audio/analyze.ts), as measured when they were levelled (the owner's beefier takes, 2026-12-03).
    const heard = (id: string, loud: number): number => lookup(id)!.volume * loud;
    const bare = heard('harrow2_shot', 0.233);
    const can = heard('harrow2_suppressed_shot', 0.271);
    // 2.6 dB under (4.6 until the owner asked for it 2 dB louder): still clearly quieter, as other guns' cans (2.4 to 3.9 dB).
    expect(20 * Math.log10(can / bare)).toBeCloseTo(-2.6, 1);
    expect(20 * Math.log10(can / bare)).toBeLessThan(-2.4);
    for (const id of ['harrow2_shot', 'harrow2_suppressed_shot', 'harrow2_bolt_open', 'harrow2_bolt_lock', 'harrow2_mag_out', 'harrow2_mag_in', 'harrow2_bolt_slap']) {
      expect(lookup(id)?.file, id).toBe(`guns/${id}.mp3`);
    }
    expect(WEAPONS.harrow.sounds[0]!.id).toBe('harrow2_shot');
    expect(moddedDef('harrow', new Set<ModId>(['harrowShort'])).sounds[0]!.id).toBe('harrow2_shot');
    expect(moddedDef('harrow', new Set<ModId>(['harrowCan'])).sounds[0]!.id).toBe('harrow2_suppressed_shot');
    expect(moddedDef('harrow', new Set<ModId>(['harrowShort', 'harrowCan'])).sounds[0]!.id).toBe('harrow2_suppressed_shot');
    expect(moddedDef('harrow', new Set<ModId>(['harrowSd'])).sounds[0]!.id).toBe('harrow2_suppressed_shot');
    expect(WEAPONS.harrow.reloadFoley.map(([, id]) => id))
      .toEqual(['harrow2_bolt_open', 'harrow2_bolt_lock', 'harrow2_mag_out', 'harrow2_mag_in', 'harrow2_bolt_slap']);
    expect(WEAPONS.harrow.tacticalReload!.foley.map(([, id]) => id)).toEqual(['harrow2_mag_out', 'harrow2_mag_in']);
    // The Shear keeps the first Harrow's reload sounds.
    expect(WEAPONS.shear.reloadFoley.map(([, id]) => id)).toEqual(['harrow_mag_out', 'harrow_mag_in', 'harrow_rack_bolt']);
  });
});

describe('Harrow SD barrel (integral suppressor, shuts the muzzle slot)', () => {
  const rest: ModId[][] = [[], ['harrowBolt'], ['harrowStock'], ['harrowMag'], ['harrowAp'], ['harrowHp'], ['harrowPlusP'], ['harrowApi'],
    ['harrowAcog'], ['harrowBolt', 'harrowStock', 'harrowMag', 'harrowAp', 'harrowHolo']];

  it.each(rest)('fires exactly as short barrel + suppressor with %j', (...others) => {
    const sd = moddedDef('harrow', new Set<ModId>(['harrowSd', ...others]));
    const pair = moddedDef('harrow', new Set<ModId>(['harrowShort', 'harrowCan', ...others]));
    expect(sd).toEqual(pair);
    expect(60 / sd.interval).toBeCloseTo(60 / WEAPONS.harrow.interval * (others.includes('harrowBolt') ? 1.15 * 1.15 : 1.15), 6);
    expect(sd.muzzle).toBe('suppressed');
  });

  it('is a barrel-slot mod with a shop row (about 1100, unlocked before round 10 of Endless Humans) and a co-op row', () => {
    expect(MODS.harrowSd.slot).toBe('barrel');
    expect(MODS.harrowSd.excludes).toEqual(['muzzle', 'forend']);
    expect(MOD_WARES.harrowSd.price).toBe(1100);
    expect(lockWave('outpost', MOD_WARES.harrowSd.wave)).toBeLessThanOrEqual(9);
    expect(REMOTE_MODS.harrowSd.look).toBe('report');
  });

  it('clashes with both barrels and both muzzle devices, and with nothing else', () => {
    for (const m of ['harrowShort', 'harrowLong', 'harrowCan', 'harrowBrake'] as const) {
      expect(modsClash('harrowSd', m)).toBe(true);
      expect(modsClash(m, 'harrowSd')).toBe(true);
    }
    for (const m of ['harrowBolt', 'harrowStock', 'harrowMag', 'harrowAp', 'harrowAcog', 'harrowLight', 'harrowLam', 'awlCan'] as const) {
      expect(modsClash('harrowSd', m)).toBe(false);
    }
    // The short barrel and the can still go together.
    expect(modsClash('harrowShort', 'harrowCan')).toBe(false);
  });

  it('takes off the barrel and the muzzle device when fitted, and comes off when a muzzle device is fitted', async () => {
    const r = await makeRange();
    const w = r.weapons;
    for (const m of ['harrowShort', 'harrowCan', 'harrowBolt', 'harrowSd', 'harrowBrake'] as const) w.grantMod(m);
    w.fitMod('harrowShort');
    w.fitMod('harrowCan');
    w.fitMod('harrowBolt');
    expect(w.fitMod('harrowSd')).toBe(true);
    expect([...w.fitted].filter(m => MODS[m].weapon === 'harrow').sort()).toEqual(['harrowBolt', 'harrowSd']);
    expect(w.fitMod('harrowBrake')).toBe(true);
    expect(w.fitted.has('harrowSd')).toBe(false);
    expect(w.fitted.has('harrowBolt')).toBe(true);
  });

  it("shows the shop what comes off, with the Office's reason", () => {
    const fitted = new Set<ModId>(['harrowShort', 'harrowCan', 'harrowBolt']);
    expect(replacedMods(fitted, 'harrowSd')).toEqual(['harrowCan', 'harrowShort']);
    expect([...previewMods(fitted, 'harrowSd')].sort()).toEqual(['harrowBolt', 'harrowSd']);
    expect(clashNote('harrowSd', ['harrowCan', 'harrowShort'])).toMatch(/SD barrel is its own suppressor.*suppressor to/);
    expect(replacedMods(new Set<ModId>(['harrowSd']), 'harrowBrake')).toEqual(['harrowSd']);
    expect(clashNote('harrowBrake', ['harrowSd'])).toMatch(/no muzzle to attach a muzzle brake/);
    // A plain barrel swap needs no note.
    expect(clashNote('harrowLong', ['harrowShort'])).toBeNull();
  });

  it('resolves saved lists that hold both: SD wins in the def and the look, later wins in starter lists, first in PvP', () => {
    const both = new Set<ModId>(['harrowSd', 'harrowCan', 'harrowBolt']);
    expect(moddedDef('harrow', both)).toEqual(moddedDef('harrow', new Set<ModId>(['harrowSd', 'harrowBolt'])));
    const brake = new Set<ModId>(['harrowSd', 'harrowBrake']);
    expect(moddedDef('harrow', brake).interval).toBeCloseTo(moddedDef('harrow', new Set<ModId>(['harrowSd'])).interval, 9);
    expect(sanitizeStarterMods('harrow', ['harrowCan', 'harrowSd'])).toEqual(['harrowSd']);
    expect(sanitizeStarterMods('harrow', ['harrowSd', 'harrowCan'])).toEqual(['harrowCan']);
    const pvp = validateWeaponMods('harrow', ['harrowSd', 'harrowBrake']);
    expect(pvp.mods).toEqual(['harrowSd']);
    expect(pvp.issues[0]).toMatch(/cannot be fitted together/);

    const clone = def.model.root.clone();
    dressModel(clone, def, both);
    expect(clone.getObjectByName('barrelSd')!.visible).toBe(true);
    expect(clone.getObjectByName('muzzleMount')!.visible).toBe(false);
    // Its muzzle comes before the devices' in the look order, so the flash leaves the SD can, not a hidden one.
    const keys = Object.keys(def.mods ?? {});
    expect(keys.indexOf('harrowSd')).toBeLessThan(keys.indexOf('harrowCan'));
    expect(keys.indexOf('harrowSd')).toBeLessThan(keys.indexOf('harrowBrake'));
  });

  it('puts the SD muzzle at its shorter can, 30% shorter past the shroud than the first MP5SD can', () => {
    def.model.root.updateMatrixWorld(true);
    const z = (name: string) => new THREE.Vector3().setFromMatrixPosition(def.model.sockets[name]!.matrixWorld).z;
    // The first SD can ran 0.271 m past the shroud's bezel (-0.373) to -0.644; this one runs 0.19 m.
    expect(-0.373 - (z('muzzleSd') + 0.004)).toBeCloseTo(0.19, 3);
  });
});
