/**
 * Six new Rocket Launcher (`rocket`) mods:
 * - `rocketTandem` (ammo): precursor strips riot shields & all non-boss armour plates before main charge lands.
 * - `rocketAirburst` (trigger): hold fire to dial range on HUD/crosshair, release to fire; bursts mid-air over cover.
 * - `rocketTwin` (mag): two loaded rockets, rapid alternating twin-barrel salvo, longer reload, visible second tube.
 * - `rocketBunker` (ammo): penetrates one wall/obstacle up to 2.8 m and detonates on the far side with a tighter blast.
 * - `rocketBooster` (grip): amplified recoilless backblast throws player backward grounded or mid-air, zero self-damage.
 * - `rocketTripwire` (ammo): sticks to surfaces, arms thin visible beam, detonates when enemy crosses, hard cap 6.
 */
import * as THREE from 'three';
import { beforeEach, describe, expect, it } from 'vitest';
import { lockWave, modWares } from '../contracts/shop/data';
import type { FireNote, ModId, ProjectileSpec } from '../core/gameplay';
import { FINAL_WAVE } from '../enemies/commander/adaptations';
import { modCheat } from '../lab/mods';
import { TUNING, WEAPONS } from './data';
import { MODS, MOD_ORDER, moddedDef } from './mods';
import { makeRange, type Dummy, type Range } from './testkit';
import { REMOTE_MODS, Watcher, type Shooter } from './watch';
import { Kit } from './viewmodels/kit/kit';
import type { VmMaterials } from './viewmodels/kit/materials';
import { rocketDef } from './viewmodels/models/rocket';
import { dressModel, restingModel } from './viewmodels/rest';

const NEW_ROCKET_MODS: readonly ModId[] = [
  'rocketTandem',
  'rocketAirburst',
  'rocketTwin',
  'rocketBunker',
  'rocketBooster',
  'rocketTripwire',
];

const AMMO_MODS: readonly ModId[] = [
  'rocketWp',
  'rocketThermo',
  'rocketTandem',
  'rocketBunker',
  'rocketTripwire',
];

function testMats(): VmMaterials {
  const material = new THREE.MeshStandardMaterial();
  const unit: [number, number, number, number] = [0, 0, 1, 1];
  return {
    hard: material,
    glass: material,
    decal: material,
    decalRegions: { hazard: unit, he: unit, arrow: unit, crucible: unit, serial: unit, warn: unit },
    glow(color: number, intensity: number) {
      const glow = new THREE.MeshBasicMaterial({ color });
      glow.color.multiplyScalar(intensity);
      glow.userData.base = glow.color.clone();
      return glow;
    },
    screen(w: number, h: number) {
      return {
        canvas: { width: w, height: h },
        g: { fillStyle: '', font: '', textBaseline: '', globalAlpha: 1, fillRect() {}, fillText() {} },
        texture: { needsUpdate: false },
        material,
      };
    },
  } as unknown as VmMaterials;
}

describe('rocket mod catalogue, slots, shop, lab, viewmodel, and co-op registration', () => {
  it('registers all six mods in MODS and MOD_ORDER with expected slots', () => {
    for (const id of NEW_ROCKET_MODS) {
      expect(MOD_ORDER).toContain(id);
      expect(MODS[id].weapon).toBe('rocket');
    }
    expect(MODS.rocketTandem.slot).toBe('ammo');
    expect(MODS.rocketBunker.slot).toBe('ammo');
    expect(MODS.rocketTripwire.slot).toBe('ammo');
    expect(MODS.rocketAirburst.slot).toBe('trigger');
    expect(MODS.rocketTwin.slot).toBe('mag');
    expect(MODS.rocketBooster.slot).toBe('grip');
  });

  it('stacks mods across different slots cleanly while ammo mods share one slot', () => {
    const stacked = moddedDef('rocket', new Set<ModId>([
      'rocketTube', 'rocketTwin', 'rocketAirburst', 'rocketBooster', 'rocketTandem',
    ]));
    expect(stacked.rocket?.speed).toBe(56);
    expect(stacked.magSize).toBe(TUNING.rocketTwin.magSize);
    expect(stacked.interval).toBe(TUNING.rocketTwin.interval);
    expect(stacked.reloadTime).toBe(TUNING.rocketTwin.reloadTime);
    expect(stacked.twinTube).toBe(true);
    expect(stacked.airburstFuze).toBe(true);
    expect(stacked.booster).toBe(true);
    expect(stacked.tandem).toBe(true);
    expect(stacked.sounds.map(s => s.id)).toEqual(['rocket_fire', 'quiver_tube', 'dash', 'jump_pad']);
  });

  it('gives each mod a shop ware that unlocks before wave 10 in Endless Humans', () => {
    const crucible = modWares('crucible');
    const outpost = modWares('outpost');
    for (const id of NEW_ROCKET_MODS) {
      const w = crucible[id];
      expect(w, id).toBeDefined();
      expect(w.price, id).toBeGreaterThanOrEqual(900);
      expect(w.lore.length, id).toBeGreaterThan(20);
      expect(w.wave, id).toBeGreaterThanOrEqual(4);
      expect(lockWave('outpost', w.wave), id).toBeLessThan(FINAL_WAVE);
      expect(outpost[id].wave, id).toBeLessThan(FINAL_WAVE);
    }
  });

  it('lists every new mod in the lab cheat panel and REMOTE_MODS', () => {
    for (const id of NEW_ROCKET_MODS) {
      const mods = new Set<ModId>();
      const fitted = new Set<ModId>();
      modCheat(
        {
          mods,
          fitted,
          grantMod: m => { mods.add(m); },
          fitMod: (m, on) => { if (on) fitted.add(m); else fitted.delete(m); return on; },
        },
        id,
        'fit',
      );
      expect(mods.has(id) && fitted.has(id), id).toBe(true);
      expect(REMOTE_MODS[id].look, id).not.toBe('none');
      expect(REMOTE_MODS[id].sees.length, id).toBeGreaterThan(10);
    }
  });

  it('shows distinct 3D parts on both the first-person viewmodel and the shop studio clone', () => {
    const hadDoc = 'document' in globalThis;
    const prevDoc = (globalThis as unknown as { document?: unknown }).document;
    if (!hadDoc) {
      (globalThis as unknown as { document: unknown }).document = {
        createElement: () => ({
          width: 0,
          height: 0,
          getContext: () => ({ fillStyle: '', font: '', textBaseline: '', globalAlpha: 1, fillRect() {}, fillText() {} }),
        }),
      };
    }
    try {
      const def = rocketDef(new Kit(testMats()));
      expect(def.model.sockets.muzzle1).toBeDefined();
      expect(def.model.sockets.muzzleLong1).toBeDefined();
      const { root } = restingModel('rocket', def);

      const expectedParts: Record<string, string> = {
        rocketTandem: 'tandemKit',
        rocketAirburst: 'airburstKit',
        rocketTwin: 'twinRack',
        rocketBunker: 'bunkerKit',
        rocketBooster: 'boosterVent',
        rocketTripwire: 'tripwireKit',
      };
      for (const id of NEW_ROCKET_MODS) {
        const partName = expectedParts[id]!;
        expect(def.mods?.[id]?.part, id).toBe(partName);
        dressModel(root, def, new Set<ModId>([id]));
        expect(root.getObjectByName(partName)?.visible, `${id} shown`).toBe(true);
        if (MODS[id].slot === 'ammo') {
          expect(root.getObjectByName('heNose')?.visible, `${id} hides heNose`).toBe(false);
        }
        dressModel(root, def, new Set<ModId>());
        expect(root.getObjectByName(partName)?.visible, `${id} hidden when unfitted`).toBe(false);
      }
      // Twin-tube rack exposes its second loaded rocket and matching warhead on the studio clone.
      dressModel(root, def, new Set<ModId>(['rocketTwin', 'rocketTandem']));
      expect(root.getObjectByName('twinRack')?.visible).toBe(true);
      expect(root.getObjectByName('twinRocket')?.visible).toBe(true);
      expect(root.getObjectByName('tandemNose2')?.visible).toBe(true);
      expect(root.getObjectByName('heNose2')?.visible).toBe(false);
    } finally {
      if (!hadDoc) delete (globalThis as unknown as { document?: unknown }).document;
      else (globalThis as unknown as { document?: unknown }).document = prevDoc;
    }
  });
});

describe('rocket launcher mods in action', () => {
  let r: Range;
  let spawned: ProjectileSpec[];
  let notes: FireNote[];
  let beams: { from: THREE.Vector3; to: THREE.Vector3; kind: string }[];

  beforeEach(async () => {
    r = await makeRange();
    r.reset();
    spawned = [];
    notes = [];
    beams = [];
    const spawn = r.combat.spawnProjectile.bind(r.combat);
    r.combat.spawnProjectile = (spec: ProjectileSpec) => {
      spawned.push({ ...spec, origin: spec.origin.clone(), velocity: spec.velocity.clone(), explosion: spec.explosion && { ...spec.explosion } });
      spawn(spec);
    };
    const origFx = r.ctx.fx;
    r.ctx.fx = new Proxy(origFx, {
      get: (t, k) => {
        if (k === 'beam') {
          return (from: THREE.Vector3, to: THREE.Vector3, kind: string) => {
            beams.push({ from: from.clone(), to: to.clone(), kind });
          };
        }
        return Reflect.get(t, k);
      },
    });
    r.ctx.events.on('weapon:fired', e => {
      if (e.note) notes.push({ ...e.note, to: e.note.to.clone() });
    });
    r.weapons.give('rocket');
    r.weapons.switchTo('rocket');
    r.run(0.6);
  });

  const fit = (id: ModId, on = true): void => {
    r.weapons.grantMod(id);
    r.weapons.fitMod(id, on);
  };

  it('enforces mutual exclusion across all five rocket ammo-slot mods', () => {
    for (const id of AMMO_MODS) {
      fit(id);
      for (const other of AMMO_MODS) {
        expect(r.weapons.fitted.has(other), `${id} active vs ${other}`).toBe(other === id);
      }
    }
  });

  it('Tandem warhead: fires an explosive armor-piercing precursor that strips shields & armour before the main blast', () => {
    fit('rocketTandem');
    expect(r.weapons.ammoMode).toBe('TANDEM');

    const target = r.enemies.add(0, -10, 400) as Dummy;
    target.armor = 3;
    const origApply = r.enemies.applyDamage.bind(r.enemies);
    r.enemies.applyDamage = (e, d) => {
      // Simulate real enemies/damage.ts: explosive armorPiercing strips all non-boss plates before main charge lands.
      if (d.armorPiercing && d.type === 'explosive') e.armor = 0;
      return origApply(e, d);
    };

    r.tap('fire');
    const p = spawned.at(-1)!;
    expect(p.tandem).toBe(true);
    expect(p.explosion?.radius).toBe(TUNING.rocketTandem.radius);
    expect(p.explosion?.damage).toBeCloseTo(WEAPONS.rocket.damage * TUNING.rocketTandem.splashMult);

    r.run(0.5);
    // Precursor lands first with armorPiercing explosive, stripping all 3 plates before main direct + blast arrive,
    // and the main shaped charge keeps its 2x armoured direct multiplier (35 + 135*2 = 305 direct + splash).
    expect(target.hits.length).toBeGreaterThanOrEqual(2);
    expect(target.hits[0]!.type).toBe('explosive');
    expect(target.hits[0]!.armorPiercing).toBe(true);
    expect(target.hits[0]!.pierces).toBe(true);
    expect(target.hits[0]!.amount).toBe(TUNING.rocketTandem.precursorDamage);
    expect(target.hits[1]!.amount).toBeCloseTo(WEAPONS.rocket.damage * TUNING.rocketTandem.directMult * 2, 4);
    expect(target.armor).toBe(0);
    expect(target.health).toBeLessThan(100);
  });

  it('Airburst fuze: hold fire dials range on HUD, release fires rocket that bursts in mid-air over cover', () => {
    fit('rocketAirburst');
    expect(r.weapons.rocketAirburst?.active).toBe(true);
    expect(r.weapons.rocketAirburst?.dialing).toBe(false);

    // Place a 2.2 m tall cover wall at z = -12..-12.8 and an enemy hiding directly behind it at z = -15.
    r.physics.addStaticBox(new THREE.Vector3(0, 1.1, -12.4), new THREE.Vector3(10, 1.1, 0.4), null, 'concrete');
    r.physics.flushQueries();
    const hidden = r.enemies.add(0, -15, 100) as Dummy;

    // Hold fire to dial ~15 m airburst range.
    const t = TUNING.rocketAirburst;
    const targetRange = 15;
    const holdSeconds = t.holdDelay + (targetRange - t.minRange) / t.dialRate;

    // Aim cleanly over the top of the 2.2 m cover wall so the rocket sails over cover and bursts above the enemy.
    r.player.forward.set(0, 0.16, -0.987).normalize();
    r.input.simulate('fire', true);
    r.run(holdSeconds);

    // While holding, no rocket has left yet and HUD reports dialing state & range.
    expect(spawned.length).toBe(0);
    expect(r.weapons.rocketAirburst?.dialing).toBe(true);
    expect(r.weapons.rocketAirburst?.range).toBeGreaterThan(12);
    expect(r.weapons.rocketAirburst?.range).toBeLessThan(20);
    expect(r.weapons.charge).toBeGreaterThan(0);

    // Release fire: rocket launches with dialed airburstDist.
    r.input.simulate('fire', false);
    r.run(1 / 60);

    expect(spawned.length).toBe(1);
    const p = spawned[0]!;
    expect(p.airburstDist).toBeGreaterThan(12);
    expect(p.airburstDist).toBeLessThan(20);
    expect(r.weapons.rocketAirburst?.dialing).toBe(false);

    // Step flight: bursts mid-air right around 15 m, raining shrapnel & blast onto the enemy behind cover.
    const explosionsBefore = r.record.explosions;
    r.run(0.7);
    expect(r.record.explosions).toBeGreaterThan(explosionsBefore);
    const boom = r.record.blasts.at(-1)!;
    expect(boom.z).toBeLessThan(-12);
    expect(boom.z).toBeGreaterThan(-20);
    expect(r.record.tracers.length).toBeGreaterThanOrEqual(6);
    expect(hidden.health).toBeLessThan(100);
  });

  it('Twin-tube rack: loads two rockets, fires twice rapidly from alternating barrels, then reloads longer', () => {
    fit('rocketTwin');
    const def = moddedDef('rocket', r.weapons.fitted);
    expect(def.magSize).toBe(2);
    expect(def.reloadTime).toBe(TUNING.rocketTwin.reloadTime);
    expect(def.reloadTime).toBeGreaterThan(WEAPONS.rocket.reloadTime);
    r.weapons.refillMagazines();
    expect(r.weapons.ammo().mag).toBe(2);

    // First shot: barrel 0.
    r.tap('fire');
    expect(spawned.length).toBe(1);
    expect(r.weapons.ammo().mag).toBe(1);
    expect(notes.at(-1)!.barrel).toBe(0);

    // Wait just past twin interval (0.22 s, far shorter than base 1.0 s) and fire second shot: barrel 1.
    r.run(TUNING.rocketTwin.interval + 0.05);
    r.tap('fire');
    expect(spawned.length).toBe(2);
    expect(r.weapons.ammo().mag).toBe(0);
    expect(notes.at(-1)!.barrel).toBe(1);

    // Magazine empty auto-reloads after shot cooldown, taking ~2.35 s.
    r.run(0.3);
    expect(r.weapons.reloading).toBe(true);
    r.run(1.5);
    expect(r.weapons.reloading).toBe(true);
    r.run(1.2);
    expect(r.weapons.reloading).toBe(false);
    expect(r.weapons.ammo().mag).toBe(2);
  });

  it('Bunker buster: punches through a wall up to 2.8 m thick and detonates on the far side with a tighter blast', () => {
    fit('rocketBunker');
    expect(r.weapons.ammoMode).toBe('BUNKER');

    // Near face at z = -10, thickness 1.2 m -> far face at z = -11.2. Enemy hiding behind it at z = -12.5.
    r.wall(-10, 1.2);
    const behind = r.enemies.add(0, -12.5, 120) as Dummy;

    r.tap('fire');
    const p = spawned.at(-1)!;
    expect(p.bunker).toBe(true);
    expect(p.explosion?.radius).toBe(TUNING.rocketBunker.radius);
    expect(p.explosion?.radius).toBeLessThan(TUNING.rocket.radius);

    r.run(0.6);
    expect(r.record.explosions).toBe(1);
    const boom = r.record.blasts[0]!;
    // Explosion happened BEYOND the far face of the wall (-11.2), not on the near face (-10.0)!
    expect(boom.z).toBeLessThan(-11.2);
    expect(behind.health).toBeLessThan(120);
  });

  it('Bunker buster: explodes on the near face when a wall is thicker than maxWallThickness', () => {
    fit('rocketBunker');
    // Near face at z = -10, thickness 4.0 m -> far face at z = -14.0 (exceeds 2.8 m max).
    r.wall(-10, 4.0);

    r.tap('fire');
    r.run(0.6);
    expect(r.record.explosions).toBe(1);
    const boom = r.record.blasts[0]!;
    expect(boom.z).toBeGreaterThan(-10.5);
  });

  it('Plain rocket applies subtle backward knockback (gentler grounded than airborne), and Recoilless booster cancels it', () => {
    // Stock rocket grounded: subtle backward push (+Z when facing -Z), horizontal only, zero self-damage.
    r.player.grounded = true;
    r.player.velocity.set(0, 0, 0);
    r.player.damage.length = 0;
    r.tap('fire');
    expect(r.player.velocity.z).toBeCloseTo(TUNING.rocket.push * TUNING.rocket.groundPush, 3);
    expect(r.player.velocity.z).toBeGreaterThanOrEqual(1.5);
    expect(r.player.velocity.z).toBeLessThanOrEqual(2.5);
    expect(r.player.velocity.y).toBeCloseTo(0, 4);
    expect(r.player.damage.length).toBe(0);

    // Stock rocket airborne: slightly stronger backward push, still subtle.
    r.run(2.5);
    r.player.grounded = false;
    r.player.velocity.set(0, 0, 0);
    r.tap('fire');
    expect(r.player.velocity.z).toBeCloseTo(TUNING.rocket.push, 3);
    expect(r.player.velocity.z).toBeGreaterThan(TUNING.rocket.push * TUNING.rocket.groundPush);
    expect(r.player.velocity.z).toBeLessThanOrEqual(2.5);

    // With Recoilless booster fitted: firing moves the player by 0 both grounded and mid-air.
    r.run(2.5);
    fit('rocketBooster');
    r.player.grounded = true;
    r.player.velocity.set(0, 0, 0);
    r.tap('fire');
    expect(r.player.velocity.length()).toBe(0);
    expect(r.player.damage.length).toBe(0);

    r.run(2.5);
    r.player.grounded = false;
    r.player.velocity.set(0, 0, 0);
    r.player.forward.set(0, -0.5, -0.866).normalize();
    r.tap('fire');
    expect(r.player.velocity.length()).toBe(0);
    expect(r.player.damage.length).toBe(0);
  });

  it('Ammo override: all five rocket ammo mods replace HE without hold-R, and R only reloads', () => {
    const expected: Record<ModId, { label: string; check: (p: ProjectileSpec) => boolean }> = {
      rocketWp: { label: 'WP', check: p => p.wp === true },
      rocketThermo: { label: 'THERMOBARIC', check: p => p.thermo === true },
      rocketTandem: { label: 'TANDEM', check: p => p.tandem === true },
      rocketBunker: { label: 'BUNKER', check: p => p.bunker === true },
      rocketTripwire: { label: 'TRIPWIRE', check: p => p.tripwire === true },
    } as Record<ModId, { label: string; check: (p: ProjectileSpec) => boolean }>;

    for (const id of AMMO_MODS) {
      expect(MODS[id].patch.altAmmo, id).toBeUndefined();
      fit(id);
      expect(r.weapons.ammoMode, id).toBe(expected[id]!.label);
      // Holding R does not switch back to HE.
      r.input.simulate('reload', true);
      r.run(0.45);
      r.input.simulate('reload', false);
      r.run(1 / 60);
      expect(r.weapons.ammoMode, `${id} after hold R`).toBe(expected[id]!.label);
      r.weapons.refillMagazines();
      r.run(1.2);
      r.tap('fire');
      expect(expected[id]!.check(spawned.at(-1)!), `${id} fired`).toBe(true);
    }

    // Starting a run via setLoadout({ mods }) also loads the special round with no toggle.
    r.weapons.setLoadout(['rocket'], { mods: ['rocketWp'], exclusiveMods: true });
    r.run(0.6);
    expect(r.weapons.ammoMode).toBe('WP');
    r.tap('fire');
    expect(spawned.at(-1)!.wp).toBe(true);
  });

  it('Tandem direct hit on a tank is not hijacked by proximity fuse and passes rocket_tandem to vehicles.direct', () => {
    fit('rocketTandem');
    // Put a wall (standing in for a tank hull collider) at z = -10 and an enemy right beside it at x = 0.8, z = -9.6.
    r.wall(-10, 1.5);
    const gunner = r.enemies.add(0.8, -9.6, 200) as Dummy;
    const directs: { collider: unknown; source: string; kind: string; damage: number }[] = [];
    (r.ctx.enemies as unknown as { vehicles: unknown }).vehicles = {
      direct: (collider: unknown, _point: THREE.Vector3, damage: number, kind: string, source: string) => {
        directs.push({ collider, source, kind, damage });
        return collider != null;
      },
      blast: () => 0,
    } as unknown as typeof r.ctx.enemies.vehicles;

    r.tap('fire');
    r.run(0.5);
    // Must hit the hull directly as rocket_tandem instead of proximity-fusing on the nearby gunner.
    expect(directs.length).toBe(1);
    expect(directs[0]!.collider).toBeTruthy();
    expect(directs[0]!.source).toBe('rocket_tandem');
    expect(directs[0]!.kind).toBe('rocket');
    expect(gunner.health).toBeLessThan(200);
  });

  it('Rocket combos: tube, twin, booster, airburst, and laser compose cleanly with every ammo mod', () => {
    // 1. Tube + Twin + Booster + every ammo mod: faster rocket, 2 alternating shots, 0 knockback, right ammo.
    fit('rocketTube');
    fit('rocketTwin');
    fit('rocketBooster');
    for (const id of AMMO_MODS) {
      fit(id);
      r.weapons.refillMagazines();
      r.player.velocity.set(0, 0, 0);
      r.run(0.4);
      r.tap('fire');
      const first = spawned.at(-1)!;
      expect(first.velocity.length(), `${id} tube speed`).toBeCloseTo(56, 1);
      expect(r.player.velocity.length(), `${id} booster cancel`).toBe(0);
      r.run(TUNING.rocketTwin.interval + 0.05);
      r.tap('fire');
      const second = spawned.at(-1)!;
      expect(second.velocity.length(), `${id} twin second`).toBeCloseTo(56, 1);
      expect(r.player.velocity.length(), `${id} twin booster cancel`).toBe(0);
      if (id === 'rocketWp') expect(first.wp && second.wp).toBe(true);
      if (id === 'rocketThermo') expect(first.thermo && second.thermo).toBe(true);
      if (id === 'rocketTandem') expect(first.tandem && second.tandem).toBe(true);
      if (id === 'rocketBunker') expect(first.bunker && second.bunker).toBe(true);
      if (id === 'rocketTripwire') expect(first.tripwire && second.tripwire).toBe(true);
    }

    // 2. Airburst + Tripwire: quick tap plants a tripwire; holding fire dials mid-air airburst detonation.
    fit('rocketAirburst');
    fit('rocketTripwire');
    r.weapons.refillMagazines();
    r.wall(-12, 1);
    r.run(0.4);
    r.tap('fire');
    expect(spawned.at(-1)!.tripwire).toBe(true);
    expect(spawned.at(-1)!.airburstDist ?? 0).toBe(0);

    r.run(0.5);
    const t = TUNING.rocketAirburst;
    r.input.simulate('fire', true);
    r.run(t.holdDelay + (8 - t.minRange) / t.dialRate);
    r.input.simulate('fire', false);
    r.run(1 / 60);
    const abTrip = spawned.at(-1)!;
    expect(abTrip.tripwire).toBe(true);
    expect(abTrip.airburstDist).toBeGreaterThan(6);
    expect(abTrip.airburstDist).toBeLessThan(11);

    // 3. Airburst + Tandem: overhead burst fires tandem precursor stripping armour before blast & shrapnel.
    fit('rocketTandem');
    r.weapons.refillMagazines();
    r.run(0.5);
    const armoured = r.enemies.add(0, -10, 300) as Dummy;
    armoured.armor = 3;
    const origApply = r.enemies.applyDamage.bind(r.enemies);
    r.enemies.applyDamage = (e, d) => {
      if (d.armorPiercing && d.type === 'explosive') e.armor = 0;
      return origApply(e, d);
    };
    r.player.forward.set(0, 0.14, -0.99).normalize();
    r.input.simulate('fire', true);
    r.run(t.holdDelay + (10 - t.minRange) / t.dialRate);
    r.input.simulate('fire', false);
    r.run(0.5);
    expect(armoured.armor).toBe(0);
    expect(armoured.health).toBeLessThan(300);

    // 4. Bunker & Tripwire direct hits on vehicles detonate on the hull instead of breaching or sticking.
    for (const ammo of ['rocketBunker', 'rocketTripwire'] as ModId[]) {
      r.reset();
      r.weapons.give('rocket');
      r.weapons.switchTo('rocket');
      r.run(0.6);
      fit(ammo);
      r.wall(-10, 1.0);
      let hits = 0;
      (r.ctx.enemies as unknown as { vehicles: unknown }).vehicles = {
        direct: (collider: unknown) => {
          if (collider != null) { hits++; return true; }
          return false;
        },
        blast: () => 0,
      } as unknown as typeof r.ctx.enemies.vehicles;
      r.tap('fire');
      r.run(0.5);
      expect(hits, `${ammo} vehicle direct`).toBe(1);
      expect(r.record.explosions, `${ammo} exploded on vehicle`).toBe(1);
      expect(r.combat.projectiles.tripwireCount(), `${ammo} no stuck tripwire`).toBe(0);
    }
  });

  it('Tripwire rockets: sticks to wall, arms visible laser beam, detonates when enemy crosses, and enforces hard cap 6', () => {
    fit('rocketTripwire');
    expect(r.weapons.ammoMode).toBe('TRIPWIRE');
    r.weapons.modifiers.bottomlessMag = true;

    // Wall at z = -8 facing +Z back toward the player.
    r.wall(-8, 0.8);

    r.tap('fire');
    expect(spawned.at(-1)!.tripwire).toBe(true);
    // Let it hit the wall and arm (> 0.35 s after impact).
    r.run(0.75);
    expect(r.record.explosions).toBe(0);
    expect(r.combat.projectiles.tripwireCount()).toBe(1);
    expect(r.weapons.ammoMode).toBe('TRIPWIRE · 1/6');
    expect(beams.some(b => b.kind === 'laser')).toBe(true);

    // Walk an enemy into the armed tripwire beam at z = -5 -> triggers detonation and damages enemy!
    const walker = r.enemies.add(0, -5, 120) as Dummy;
    r.run(0.15);
    expect(r.record.explosions).toBe(1);
    expect(walker.health).toBeLessThan(120);
    expect(r.combat.projectiles.tripwireCount()).toBe(0);

    // Hard cap test: fire 8 tripwire rockets spaced horizontally along the wall; never more than 6 active.
    for (let i = 0; i < 8; i++) {
      const yaw = (i - 3.5) * 0.06;
      r.player.forward.set(-Math.sin(yaw), 0, -Math.cos(yaw)).normalize();
      r.tap('fire');
      r.run(1.1);
    }
    expect(r.combat.projectiles.tripwireCount()).toBe(TUNING.rocketTripwire.maxActive);
  });

  it('Co-op Watcher draws booster backblast and hears booster layers without hurting anything', () => {
    const friend: Shooter = {
      eye: new THREE.Vector3(2, 1.6, 0),
      forward: new THREE.Vector3(0, 0, -1),
      velocity: new THREE.Vector3(),
      seat: 1,
      muzzle: out => out.set(2.2, 1.4, -0.5),
      gesture: () => {},
    };
    const watcher = new Watcher(r.ctx, friend);
    watcher.hold('rocket', ['rocketBooster', 'rocketTwin']);
    const soundsBefore = r.record.sounds.length;
    watcher.fire('rocket', friend.eye, friend.forward, {
      kind: 'gun', left: false, barrel: 1, rays: 0, cone: 0, seed: 0, alt: false, aimed: false, to: new THREE.Vector3(),
    });
    const played = r.record.sounds.slice(soundsBefore);
    expect(played).toContain('rocket_fire');
    expect(played).toContain('quiver_tube');
    expect(played).toContain('dash');
    expect(played).toContain('jump_pad');
  });
});
