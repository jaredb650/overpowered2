/** The Kiln's four mods: high-pressure nozzle, gel thickener, thermite additive, and backpack tank. */
import * as THREE from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { archetypeById, rigFor } from '../characters/archetypes';
import { modWares, weaponWares } from '../contracts/shop/data';
import type { CharacterInstance, Ctx } from '../core/contracts';
import type { EnemyId, ModId } from '../core/gameplay';
import { EnemyManager } from '../enemies/EnemyManager';
import { makeCtx } from '../sandbox/harness';
import { HudState } from '../ui/state';
import { TUNING, WEAPONS } from './data';
import { brand, FUEL, KILN_MODS, streamOf } from './kilnMods';
import { MOD_ORDER, MODS, moddedDef } from './mods';
import { makeRange, type Range } from './testkit';
import { Kit } from './viewmodels/kit/kit';
import type { VmMaterials } from './viewmodels/kit/materials';
import { kilnDef } from './viewmodels/models/kiln';
import { dressModel } from './viewmodels/rest';
import { REMOTE_MODS } from './watch';

const N = TUNING.napalm;
const UP = new THREE.Vector3(0, 1, 0);
const KILN_MOD_IDS: readonly ModId[] = ['kilnNozzle', 'kilnGel', 'kilnThermite', 'kilnTank'];

let r: Range;
beforeEach(async () => {
  r = await makeRange();
  r.reset();
  r.player.eye.set(0, 1.6, 0);
  r.player.forward.set(0, 0, -1);
  r.weapons.give('kiln');
  r.weapons.switchTo('kiln');
  r.run(0.6);
});

function fit(...ids: ModId[]): void {
  for (const id of ids) {
    r.weapons.grantMod(id);
    r.weapons.fitMod(id, true);
  }
}

function squeeze(seconds: number): void {
  r.input.simulate('fire', true);
  r.run(seconds);
  r.input.simulate('fire', false);
}

const live = () => r.combat.flames.patches.filter(p => p.live);

/** Measures the mean floor landing distance (-z) of a short burst at `pitch` radians. */
function measureReach(pitch = 0, settle = 2.6): number {
  r.combat.flames.clear();
  r.player.forward.set(0, Math.sin(pitch), -Math.cos(pitch)).normalize();
  squeeze(0.2);
  r.run(settle);
  const ps = live();
  expect(ps.length).toBeGreaterThan(0);
  return ps.reduce((s, p) => s + -p.position.z, 0) / ps.length;
}

/** Measures the time from trigger pull until the first floor patch appears. */
function measureDropTime(): number {
  r.combat.flames.clear();
  r.player.forward.set(0, 0, -1);
  r.input.simulate('fire', true);
  let elapsed = 0;
  const step = 0.02;
  while (elapsed < 2 && live().length === 0) {
    r.run(step);
    elapsed += step;
  }
  r.input.simulate('fire', false);
  return elapsed;
}

function stubCharacter(id: EnemyId): CharacterInstance & { burn: number } {
  const rig = rigFor(archetypeById(id));
  const root = new THREE.Group();
  new THREE.Scene().add(root);
  const bones = rig.bones.map(() => new THREE.Bone());
  rig.bones.forEach((def, i) => (def.parent >= 0 ? bones[def.parent]! : root).add(bones[i]!));
  const anim = {
    flinch: vi.fn(), stumble: vi.fn(), play: vi.fn(), daze: vi.fn(), guard: vi.fn(),
    holdWound: vi.fn(), getUp: vi.fn(), setLocomotion: vi.fn(), update: vi.fn(),
  };
  const char = {
    archetype: id, rig, root, bones, severed: new Set(), anim,
    hitFlash: vi.fn(), setBloodiness: vi.fn(), isFractured: () => false,
    attachProp: (bone: number, prop: THREE.Object3D) => bones[bone]!.add(prop),
    release: vi.fn(), setLod: vi.fn(), setFrost: vi.fn(),
    burn: 0, setBurn(amount: number) { char.burn = amount; },
    setEmber: vi.fn(), setBurnOrigin: vi.fn(),
  };
  return char as unknown as CharacterInstance & { burn: number };
}

function makeEnemyWorld() {
  const player = {
    position: new THREE.Vector3(), eye: new THREE.Vector3(0, 1.6, 0),
    velocity: new THREE.Vector3(), forward: new THREE.Vector3(0, 0, -1),
    grounded: true, alive: true, sliding: false, wallRunning: false, speed: 0,
  };
  const gore = {
    wound: vi.fn(() => false), headPellets: vi.fn(() => 1), sever: vi.fn(),
    knockdown: vi.fn(() => true), downed: vi.fn(() => null), handedBack: vi.fn(() => null),
    rouse: vi.fn(), ragdoll: vi.fn(), collapse: vi.fn(), headshot: vi.fn(),
    gib: vi.fn(), slice: vi.fn(), blowOut: vi.fn(), vaporize: vi.fn(),
    owns: () => false, alight: vi.fn(), burnOn: vi.fn(),
  };
  const ctx = makeCtx({
    gore: gore as unknown as Ctx['gore'],
    player: player as unknown as Ctx['player'],
    characters: { spawn: (id: EnemyId) => stubCharacter(id) } as unknown as Ctx['characters'],
    audio: { play: () => {}, playOneOf: () => {}, startLoop: () => null } as unknown as Ctx['audio'],
  });
  (ctx as { progression: unknown }).progression = { isActive: () => false };
  const manager = new EnemyManager(ctx);
  const spawn = (id: EnemyId, z = -6) => {
    const e = manager.spawn(id, new THREE.Vector3(0, 0, z))!;
    e.dist = Math.abs(z);
    e.inView = true;
    e.attacks = [];
    e.behaviours = [];
    return e;
  };
  return { ctx, manager, spawn };
}

describe('Kiln mods', () => {
  describe('High-pressure nozzle (kilnNozzle)', () => {
    it('throws flat shots further (~16 m vs ~12 m) and lobs ~30 m instead of ~20 m', () => {
      const stockFlat = measureReach(0, 1.8);
      const stockLob = measureReach(0.35, 2.2);
      expect(stockFlat).toBeGreaterThan(10);
      expect(stockFlat).toBeLessThan(14);
      expect(stockLob).toBeGreaterThan(17);
      expect(stockLob).toBeLessThan(23);

      fit('kilnNozzle');
      const nozzleFlat = measureReach(0, 2.2);
      const nozzleLob = measureReach(0.35, 3.0);
      expect(nozzleFlat).toBeGreaterThan(stockFlat + 3);
      expect(nozzleFlat).toBeGreaterThan(14.5);
      expect(nozzleLob).toBeGreaterThan(28);
      expect(nozzleLob).toBeLessThan(35);
    });
  });

  describe('Gel thickener (kilnGel)', () => {
    it('drops faster onto the floor, forms wider longer-burning pools, and coats targets longer', () => {
      const stockDrop = measureDropTime();
      const stockReach = measureReach(0, 1.6);

      fit('kilnGel');
      const gelDrop = measureDropTime();
      const gelReach = measureReach(0, 1.6);
      expect(gelDrop).toBeLessThan(stockDrop * 0.8);
      expect(gelReach).toBeLessThan(stockReach - 1.5);

      // Pool grows wider and burns longer than stock napalm.
      const f = r.combat.flames;
      f.clear();
      const gelStream = streamOf({ fuel: 'gel' });
      for (let i = 0; i < 60; i++) {
        f.feed(new THREE.Vector3(0.08 * Math.sin(i), 0, -20), UP, 'kiln', false, gelStream);
        r.run(0.05);
      }
      expect(f.burning).toBe(1);
      expect(live()[0]!.radius).toBeCloseTo(KILN_MODS.gel.patch.maxRadius, 4);
      expect(KILN_MODS.gel.patch.maxRadius).toBeGreaterThan(N.patch.maxRadius);
      // Still burning well past stock patch life, dies after gel patch life.
      r.run(N.patch.life + 1.5);
      expect(f.burning).toBe(1);
      r.run(KILN_MODS.gel.patch.life - N.patch.life);
      expect(f.burning).toBe(0);

      // Direct hit coats for gel.coatSeconds (14 vs 8); walking in pool lights for gel.walkSeconds (7 vs 4).
      const direct = r.enemies.add(0, -4);
      squeeze(0.25);
      expect(direct.burning).toBeGreaterThan(N.coatSeconds + 4);
      expect(direct.burning).toBeLessThanOrEqual(KILN_MODS.gel.coatSeconds);

      const walker = r.enemies.add(6, 0);
      f.feed(new THREE.Vector3(6, 0, 0), UP, 'kiln', false, gelStream);
      r.run(N.patch.tick * 2);
      expect(walker.burning).toBeGreaterThan(TUNING.kiln.burnSeconds + 1);
      expect(walker.burning).toBeLessThanOrEqual(KILN_MODS.gel.walkSeconds);
    });

    it('stacks with the high-pressure nozzle for longer heavy-gel reach', () => {
      fit('kilnGel');
      const gelOnly = measureReach(0.35, 2.2);

      fit('kilnNozzle');
      const stacked = measureReach(0.35, 2.8);
      expect(stacked).toBeGreaterThan(gelOnly + 5);
      // Keeps gel's pool life and coating while gaining nozzle speed.
      const mix = streamOf(moddedDef('kiln', r.weapons.fitted).kiln);
      expect(mix.fuel).toBe(FUEL.gel);
      expect(mix.nozzle).toBe(true);
      expect(mix.coatSeconds).toBe(KILN_MODS.gel.coatSeconds);
      expect(mix.speed).toBeCloseTo(N.speed * KILN_MODS.nozzle.speed, 5);
    });
  });

  describe('Backpack tank (kilnTank)', () => {
    it('feeds continuously from one combined reserve pool without reloading, runs dry at 0, and refills from pickups', () => {
      const kilnAmmo = (r.weapons as unknown as { slots: { kiln: { ammo: { mag: number; reserve: number } } } }).slots.kiln.ammo;
      const beforeMag = kilnAmmo.mag;
      const beforeReserve = kilnAmmo.reserve;

      // Fitting merges the loaded canister into the single tank reserve and clears mag.
      fit('kilnTank');
      expect(r.weapons.packFed).toBe(true);
      expect(kilnAmmo.mag).toBe(0);
      expect(kilnAmmo.reserve).toBe(Math.min(750, beforeMag + beforeReserve));
      const tankStart = kilnAmmo.reserve;

      // Pour well past a normal 150-round canister (30 globs/s * 6s = 180 > 150) without ever reloading.
      squeeze(6.0);
      expect(kilnAmmo.mag).toBe(0);
      expect(kilnAmmo.reserve).toBeLessThan(tankStart - WEAPONS.kiln.magSize);
      expect(kilnAmmo.reserve).toBeGreaterThan(0);
      expect(r.weapons.reloading).toBe(false);
      expect(r.combat.flames.patches.some(p => p.live)).toBe(true);

      // Manual R reload is ignored.
      r.input.simulate('reload', true);
      r.run(0.1);
      r.input.simulate('reload', false);
      expect(r.weapons.reloading).toBe(false);

      // Weapon switching keeps the tank reserve intact.
      const reserveBeforeSwitch = kilnAmmo.reserve;
      r.weapons.switchTo('smg');
      r.run(0.5);
      r.weapons.switchTo('kiln');
      r.run(0.6);
      expect(kilnAmmo.mag).toBe(0);
      expect(kilnAmmo.reserve).toBe(reserveBeforeSwitch);

      // HUD marks packFed (single reserve counter) rather than infinite bottomless.
      const hudCtx = makeCtx({
        weapons: r.weapons,
        enemies: r.enemies,
        player: { health: 100, maxHealth: 100, armor: 0, maxArmor: 100, alive: true, grounded: true, stamina: 1, dashCooldown: 0, dashCharges: 2, maxDashCharges: 2, slideActive: false, speed: 0, position: new THREE.Vector3(), velocity: new THREE.Vector3() } as unknown as Ctx['player'],
        progression: { score: 0, kills: 0, highScore: 0, combo: 0, comboTimer: 0, multiplier: 1, activePerks: [], callins: [], targeting: null } as unknown as Ctx['progression'],
        waves: { wave: 1, phase: 'combat', remaining: 0, nextWaveIn: 0 } as unknown as Ctx['waves'],
      });
      const hud = new HudState();
      hud.read(hudCtx);
      expect(hud.packFed).toBe(true);
      expect(hud.bottomless).toBe(false);
      expect(hud.reserve).toBe(kilnAmmo.reserve);

      // Draining the reserve stops firing at 0 (no infinite ammo) and emits weapon:empty.
      let empties = 0;
      const offEmpty = r.ctx.events.on('weapon:empty', () => { empties++; });
      kilnAmmo.reserve = 5;
      r.combat.flames.clear();
      squeeze(0.5);
      expect(kilnAmmo.reserve).toBe(0);
      expect(r.weapons.reloading).toBe(false);
      r.combat.flames.clear();
      squeeze(0.25);
      expect(r.combat.flames.patches.some(p => p.live)).toBe(false);
      expect(empties).toBeGreaterThan(0);
      offEmpty();

      // Ammo pickup refills the reserve directly; switching back after dry auto-swap resumes firing with no reload.
      r.weapons.addAmmo(0.5);
      expect(kilnAmmo.mag).toBe(0);
      expect(kilnAmmo.reserve).toBeGreaterThan(0);
      r.weapons.switchTo('kiln');
      r.run(0.6);
      squeeze(0.25);
      r.run(1.5);
      expect(live().length).toBeGreaterThan(0);

      // refillMagazines pours one canister (90) into the backpack reserve, capped at 750, keeping mag at 0.
      const beforeRefill = kilnAmmo.reserve;
      r.weapons.refillMagazines();
      expect(kilnAmmo.mag).toBe(0);
      expect(kilnAmmo.reserve).toBe(Math.min(750, beforeRefill + WEAPONS.kiln.magSize));
      // Full resupply tops the backpack up to its 750 cap.
      r.weapons.addAmmo(1);
      expect(kilnAmmo.mag).toBe(0);
      expect(kilnAmmo.reserve).toBe(750);

      // A refill that writes the gun's own tank (a rack, the tutorial) is not lost: the next squeeze pours it into the pack.
      kilnAmmo.reserve = 0;
      kilnAmmo.mag = WEAPONS.kiln.magSize;
      squeeze(0.25);
      expect(kilnAmmo.mag).toBe(0);
      expect(kilnAmmo.reserve).toBeGreaterThan(0);
      expect(kilnAmmo.reserve).toBeLessThan(WEAPONS.kiln.magSize);

      // Co-op receive keeps backpack fuel in reserve without splitting into a mag.
      kilnAmmo.reserve = 100;
      r.weapons.receive({ weapon: 'kiln', mods: ['kilnTank'], fitted: ['kilnTank'], mag: 0, reserve: 220 });
      expect(r.weapons.packFed).toBe(true);
      expect(kilnAmmo.mag).toBe(0);
      expect(kilnAmmo.reserve).toBe(320);

      // Unfitting pours a canister back into mag and restores normal magazine consumption.
      r.weapons.fitMod('kilnTank', false);
      expect(r.weapons.packFed).toBe(false);
      expect(kilnAmmo.mag).toBe(WEAPONS.kiln.magSize);
      expect(kilnAmmo.reserve).toBe(320 - WEAPONS.kiln.magSize);
      squeeze(0.35);
      expect(kilnAmmo.mag).toBeLessThan(WEAPONS.kiln.magSize);
    });
  });

  describe('Thermite additive (kilnThermite)', () => {
    it('brands targets with pinned burnRate, deals boosted glob and pool sear damage, and plays 3D sizzle', () => {
      fit('kilnThermite');
      const target = r.enemies.add(0, -5);
      squeeze(0.2);
      expect(target.burning).toBeGreaterThan(0);
      expect(target.burnRate).toBe(KILN_MODS.thermite.burnRate);
      expect(target.hits.length).toBeGreaterThan(0);
      expect(target.hits[0]!.amount).toBeCloseTo(9 * KILN_MODS.thermite.damage, 4);

      // Standing in a thermite pool brands and sears the enemy, and plays 3D-placed char_sizzle.
      const kilnPatchCalls: number[] = [];
      const kilnSplashCalls: number[] = [];
      const sounds: { id: string; placed: boolean }[] = [];
      const origFx = r.ctx.fx;
      (r.ctx as { fx: Ctx['fx'] }).fx = new Proxy(origFx, {
        get(target, prop, receiver) {
          if (prop === 'kilnPatch') return (_p: THREE.Vector3, _n: THREE.Vector3, _r: number, _i: number, fuel: number) => { kilnPatchCalls.push(fuel); };
          if (prop === 'kilnSplash') return (_p: THREE.Vector3, _n: THREE.Vector3, fuel: number) => { kilnSplashCalls.push(fuel); };
          return Reflect.get(target, prop, receiver);
        },
      });
      const origPlay = r.ctx.audio.play.bind(r.ctx.audio);
      r.ctx.audio.play = (id, opts) => {
        sounds.push({ id, placed: !!opts?.position });
        origPlay(id, opts);
      };

      const walker = r.enemies.add(8, 0);
      const beforeHp = walker.health;
      const thermiteStream = streamOf({ fuel: 'thermite' });
      r.combat.flames.feed(new THREE.Vector3(8, 0, 0), UP, 'kiln', false, thermiteStream);
      r.run(0.7);
      expect(walker.burning).toBeGreaterThan(0);
      expect(walker.burnRate).toBe(KILN_MODS.thermite.burnRate);
      expect(beforeHp - walker.health).toBeGreaterThanOrEqual(KILN_MODS.thermite.sear);
      expect(kilnPatchCalls.some(f => f === FUEL.thermite)).toBe(true);
      const sizzles = sounds.filter(s => s.id === 'char_sizzle');
      expect(sizzles.length).toBeGreaterThan(0);
      expect(sizzles.every(s => s.placed)).toBe(true);

      // Firing onto the floor calls kilnSplash with FUEL.thermite.
      squeeze(0.2);
      r.run(1.5);
      expect(kilnSplashCalls.some(f => f === FUEL.thermite)).toBe(true);
    });

    it('damages vehicles with thermite globs and pools, while plain napalm and gel leave vehicles untouched', () => {
      const shots: { amount: number; source: string; quiet?: boolean }[] = [];
      const blasts: { damage: number; radius: number; source: string; kind: string }[] = [];
      let sparks = 0;
      const origVehicles = (r.enemies as unknown as { vehicles?: Ctx['enemies']['vehicles'] }).vehicles;
      (r.enemies as unknown as { vehicles: Ctx['enemies']['vehicles'] }).vehicles = {
        shot: (_col, _pt, amount, source, quiet) => { shots.push({ amount, source, quiet }); return true; },
        direct: () => false,
        blast: (_c, spec) => { blasts.push({ damage: spec.damage, radius: spec.radius, source: spec.source, kind: spec.kind }); return 1; },
        chopperAt: () => false,
        setFriendly: () => {},
      };
      const origFx = r.ctx.fx;
      (r.ctx as { fx: Ctx['fx'] }).fx = new Proxy(origFx, {
        get(target, prop, receiver) {
          if (prop === 'sparks') return () => { sparks++; };
          return Reflect.get(target, prop, receiver);
        },
      });

      // Plain napalm: globs and pools do not call vehicles.shot or vehicles.blast.
      r.player.pitch = -0.35;
      squeeze(0.25);
      r.run(1.0);
      expect(shots.length).toBe(0);
      expect(blasts.length).toBe(0);

      // Gel thickener: still does not damage vehicles.
      r.combat.flames.clear();
      fit('kilnGel');
      squeeze(0.25);
      r.run(1.0);
      expect(shots.length).toBe(0);
      expect(blasts.length).toBe(0);

      // Thermite: globs hit vehicles with kiln_thermite + sparks, and pools sear nearby vehicles.
      r.combat.flames.clear();
      r.weapons.fitMod('kilnGel', false);
      fit('kilnThermite');
      squeeze(0.25);
      r.run(1.0);
      expect(shots.length).toBeGreaterThan(0);
      expect(shots.every(x => x.source === 'kiln_thermite')).toBe(true);
      expect(shots[0]!.amount).toBeCloseTo(9 * KILN_MODS.thermite.damage * KILN_MODS.thermite.vehicleGlob, 4);
      expect(blasts.length).toBeGreaterThan(0);
      expect(blasts.every(b => b.source === 'kiln_thermite' && b.damage === KILN_MODS.thermite.vehicleSear)).toBe(true);
      expect(sparks).toBeGreaterThan(0);

      (r.enemies as unknown as { vehicles: Ctx['enemies']['vehicles'] }).vehicles = origVehicles;
      (r.ctx as { fx: Ctx['fx'] }).fx = origFx;
    });

    it('burns through enemies dramatically faster in EnemyManager and leaves bosses/machines unhurried', () => {
      const { ctx, manager, spawn } = makeEnemyWorld();
      const plain = spawn('trooper', -6);
      const hot = spawn('trooper', -8);
      const brief = spawn('trooper', -12);
      const hp = 100;
      plain.health = plain.maxHealth = hp;
      hot.health = hot.maxHealth = hp;
      brief.health = brief.maxHealth = hp;

      manager.afflict(plain, 'burn', 10);
      manager.afflict(hot, 'burn', 10);
      manager.afflict(brief, 'burn', 1.2);
      brand(hot, KILN_MODS.thermite.burnRate);
      brand(brief, KILN_MODS.thermite.burnRate);
      expect(hot.burnRate).toBe(KILN_MODS.thermite.burnRate);

      const step = (seconds: number) => {
        const dt = 1 / 60;
        ctx.time.dt = dt;
        const frames = Math.round(seconds / dt);
        for (let i = 0; i < frames; i++) {
          ctx.time.elapsed += dt;
          manager.update();
        }
      };

      // After 0.35 s, brief (1.2 s / 6 = 0.2 s) has already burned out and reset burnRate to 1,
      // while hot has taken far more burn ticks and char than plain.
      step(0.35);
      expect(brief.burning).toBeLessThanOrEqual(0);
      expect(brief.burnRate).toBe(1);
      expect(hp - hot.health).toBeGreaterThan((hp - plain.health) * 3);
      expect(hot.charred).toBeGreaterThan(plain.charred * 4);

      // By 2.0 s, hot has burned completely through and died while plain is still alive.
      step(1.65);
      expect(hot.alive).toBe(false);
      expect(plain.alive).toBe(true);

      // Bosses, machines and juggernauts are never sped up by brand().
      const jug = spawn('juggernaut', -10);
      jug.burning = 4;
      brand(jug, KILN_MODS.thermite.burnRate);
      expect(jug.burnRate).toBe(1);
    });

    it('brands already-burning enemies near a co-op teammate thermite pool', () => {
      const burningEnemy = r.enemies.add(0, -10);
      burningEnemy.burning = 5;
      const thermiteStream = streamOf({ fuel: 'thermite' });
      r.combat.flames.feed(new THREE.Vector3(0, 0, -10), UP, 'kiln', true, thermiteStream);
      r.run(0.2);
      expect(burningEnemy.burnRate).toBe(KILN_MODS.thermite.burnRate);
    });
  });

  describe('Slots, shop locks, co-op table, and viewmodel parts', () => {
    it('enforces gel vs thermite exclusion while letting nozzle, tank and one fuel stack', () => {
      fit('kilnNozzle', 'kilnTank', 'kilnGel');
      expect(r.weapons.fitted.has('kilnNozzle')).toBe(true);
      expect(r.weapons.fitted.has('kilnTank')).toBe(true);
      expect(r.weapons.fitted.has('kilnGel')).toBe(true);

      // Fitting thermite removes gel (same ammo slot), keeping nozzle and tank.
      fit('kilnThermite');
      expect(r.weapons.fitted.has('kilnThermite')).toBe(true);
      expect(r.weapons.fitted.has('kilnGel')).toBe(false);
      expect(r.weapons.fitted.has('kilnNozzle')).toBe(true);
      expect(r.weapons.fitted.has('kilnTank')).toBe(true);

      // Fitting gel removes thermite.
      r.weapons.fitMod('kilnGel', true);
      expect(r.weapons.fitted.has('kilnGel')).toBe(true);
      expect(r.weapons.fitted.has('kilnThermite')).toBe(false);
    });

    it('registers all four mods in shop (< round 10 in Endless Humans), lab order, and co-op REMOTE_MODS', () => {
      const outpostWeapons = weaponWares('outpost');
      const outpostMods = modWares('outpost');
      const kilnWave = outpostWeapons.kiln!.wave;

      for (const id of KILN_MOD_IDS) {
        expect(MODS[id].weapon).toBe('kiln');
        expect(MOD_ORDER).toContain(id);
        expect(REMOTE_MODS[id]).toBeTruthy();
        const ware = outpostMods[id];
        expect(ware.price).toBeGreaterThan(0);
        expect(ware.lore.length).toBeGreaterThan(20);
        expect(ware.wave).toBeGreaterThanOrEqual(kilnWave);
        expect(ware.wave).toBeLessThan(10);
      }
    });

    it('visibly swaps viewmodel and studio parts for each mod', () => {
      const mat = new THREE.MeshStandardMaterial();
      const mats = {
        hard: mat, glass: mat, decal: mat,
        decalRegions: new Proxy({}, { get: () => [0, 0, 1, 1] }),
        screen: () => mat,
        glow(color: number) { return new THREE.MeshBasicMaterial({ color }); },
      } as unknown as VmMaterials;
      const def = kilnDef(new Kit(mats));
      const m = def.model;
      const vis = (name: string) => m.parts[name]?.visible;

      dressModel(m.root, def, new Set());
      expect(vis('stockNozzle')).toBe(true);
      expect(vis('tankRig')).toBe(true);
      expect(vis('hpNozzle')).toBe(false);
      expect(vis('gelMixer')).toBe(false);
      expect(vis('thermiteFeed')).toBe(false);
      expect(vis('packHose')).toBe(false);

      const pilotBaseZ = m.parts.pilot!.position.z;
      dressModel(m.root, def, new Set(['kilnNozzle']));
      expect(vis('hpNozzle')).toBe(true);
      expect(vis('stockNozzle')).toBe(false);
      expect(m.sockets.muzzleHp).toBeDefined();
      expect(m.parts.pilot!.position.z).toBeLessThan(pilotBaseZ - 0.1);

      dressModel(m.root, def, new Set(['kilnGel']));
      expect(vis('gelMixer')).toBe(true);
      expect(vis('thermiteFeed')).toBe(false);

      dressModel(m.root, def, new Set(['kilnThermite']));
      expect(vis('thermiteFeed')).toBe(true);
      expect(vis('gelMixer')).toBe(false);

      dressModel(m.root, def, new Set(['kilnTank']));
      expect(vis('packHose')).toBe(true);
      expect(vis('tankRig')).toBe(false);
    });
  });
});
