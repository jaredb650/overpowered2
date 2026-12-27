/**
 * Demolition Satchel Charges (Slot 3): throw-and-stick canvas demolition packs with remote RMB clacker detonation,
 * massive structural blast damage (`source: 'satchel'`, radius 10.5 m, damage 420), and pack + clacker viewmodel.
 * The pack is bottomless (no reload, 16 charges out at once), and a planted charge goes with what it is on (hold.ts):
 * a body's bone, alive, as a ragdoll and on a cut limb; a vehicle's hit box; a driven vehicle's model.
 */
import * as THREE from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CharacterInstance, SeveredLimb } from '../core/contracts';
import type { ExplosionSpec, ProjectileSpec } from '../core/gameplay';
import { HudState } from '../ui/state';
import { DRIVE_VEHICLES } from '../vehicles/drive/data';
import { createPhysicsState, stepVehiclePhysics } from '../vehicles/drive/physics';
import type { VehicleInput } from '../vehicles/drive/types';
import { carry } from './hold';
import { WEAPONS as UI_WEAPONS } from '../ui/data';
import { weaponIcon } from '../ui/icons';
import { TUNING, WEAPONS } from './data';
import { familyOfSlot } from './families';
import { makeRange, type Range } from './testkit';
import { Anim } from './viewmodels/def';
import { Kit } from './viewmodels/kit/kit';
import type { VmMaterials } from './viewmodels/kit/materials';
import { satchelDef } from './viewmodels/models/satchel';
import { restingModel } from './viewmodels/rest';

function makeKit(): Kit {
  const material = new THREE.MeshStandardMaterial();
  const mats = {
    hard: material,
    glass: material,
    decal: material,
    decalRegions: {
      optic4x: [0, 0, 1, 1],
      crucible: [0, 0, 1, 1],
      serial: [0, 0, 1, 1],
      hazard: [0, 0, 1, 1],
    },
    glow(color: number, intensity: number) {
      const glow = new THREE.MeshBasicMaterial({ color });
      glow.color.multiplyScalar(intensity);
      glow.userData.base = glow.color.clone();
      return glow;
    },
  } as unknown as VmMaterials;
  return new Kit(mats);
}

describe('Satchel Charges (Slot 3 demolition weapon)', () => {
  let r: Range;
  let spawned: ProjectileSpec[];
  let explodedSpecs: ExplosionSpec[];
  let worldBlasts: { center: THREE.Vector3; radius: number; damage: number; source: string }[];
  let muzzleFlashes: number;

  beforeEach(async () => {
    r = await makeRange();
    spawned = [];
    explodedSpecs = [];
    worldBlasts = [];
    muzzleFlashes = 0;

    r.ctx.world = {
      objects: {
        damageExplosivesInRadius(center: THREE.Vector3, radius: number, amount: number, source: string) {
          worldBlasts.push({ center: center.clone(), radius, damage: amount, source });
        },
        damageExplosive() { return false; },
      },
    } as unknown as typeof r.ctx.world;

    const origFx = r.ctx.fx;
    r.ctx.fx = new Proxy(origFx, {
      get: (t, k) => k === 'muzzleFlash' ? () => { muzzleFlashes++; } : Reflect.get(t, k),
    });

    const origSpawn = r.combat.spawnProjectile.bind(r.combat);
    r.combat.spawnProjectile = (spec: ProjectileSpec) => {
      spawned.push({
        ...spec,
        origin: spec.origin.clone(),
        velocity: spec.velocity.clone(),
        explosion: spec.explosion ? { ...spec.explosion } : undefined,
      });
      origSpawn(spec);
    };

    const origExplode = r.combat.explode.bind(r.combat);
    r.combat.explode = (position: THREE.Vector3, spec: ExplosionSpec) => {
      explodedSpecs.push({ ...spec });
      origExplode(position, spec);
    };

    r.weapons.give('satchel');
    r.weapons.switchTo('satchel');
    r.run(0.6);
    r.record.sounds.length = 0;
    r.record.blasts.length = 0;
    r.record.explosions = 0;
    spawned.length = 0;
    explodedSpecs.length = 0;
    worldBlasts.length = 0;
    muzzleFlashes = 0;
  });

  it('lives on Slot 3 as SATCHEL CHARGE with heavy lobbed sticky ballistics and UI icon/metadata', () => {
    expect(familyOfSlot(3)).toContain('satchel');
    expect(WEAPONS.satchel.name).toBe('SATCHEL CHARGE');
    expect(WEAPONS.satchel.slot).toBe(3);
    expect(WEAPONS.satchel.base).toBe('rocket');
    expect(WEAPONS.satchel.mode).toBe('semi');
    expect(WEAPONS.satchel.round).toBe('grenade');
    expect(WEAPONS.satchel.bottomless).toBe(true);
    expect(WEAPONS.satchel.grenade).toEqual({ speed: 19, gravity: 22, life: 14, radius: 10.5, blast: 420 });
    expect(UI_WEAPONS.satchel.name).toBe('Satchel Charge');
    expect(weaponIcon('satchel')).toContain('<svg');

    // Works cleanly with campaign loadouts and weapon racks (`give`).
    r.weapons.setLoadout(['smg', 'satchel'], 2);
    expect(r.weapons.owned.has('satchel')).toBe(true);
    r.weapons.switchTo('satchel');
    r.run(0.4);
    expect(r.weapons.ammoMode).toBe('TOSS');
  });

  it('tosses always-sticky satchel charges without muzzle flash, sticks with thud + warning beep, counts planted charges, and detonates all on RMB with source satchel', () => {
    r.wall(-7, 1);

    // Toss first satchel charge onto the wall.
    r.tap('fire');
    expect(spawned).toHaveLength(1);
    expect(spawned[0]!.sticky).toBe(true);
    expect(spawned[0]!.source).toBe('satchel');
    expect(spawned[0]!.gravity).toBe(22);
    expect(spawned[0]!.explosion?.radius).toBe(10.5);
    expect(spawned[0]!.explosion?.damage).toBe(420);
    expect(spawned[0]!.explosion?.kind).toBe('barrel');
    expect(muzzleFlashes).toBe(0);
    expect(r.record.sounds).toContain('grenade_throw');
    // The pack is bottomless: the toss spent nothing.
    expect(r.weapons.ammo('satchel').mag).toBe(WEAPONS.satchel.magSize);

    // Wait for it to fly and stick to the wall.
    r.run(0.6);
    expect(r.record.explosions).toBe(0);
    expect(r.combat.projectiles.stickyCount('satchel')).toBe(1);
    expect(r.weapons.ammoMode).toBe('RMB DETONATE · 1');
    expect(r.record.sounds).toContain('body_thud');
    expect(r.record.sounds).toContain('mgl_stick');
    expect(r.record.sounds).toContain('stake_beep');

    // Toss a second satchel after cooldown.
    r.run(0.45);
    r.tap('fire');
    r.run(0.6);
    expect(r.combat.projectiles.stickyCount('satchel')).toBe(2);
    expect(r.weapons.ammoMode).toBe('RMB DETONATE · 2');
    expect(r.record.explosions).toBe(0);

    // Periodic soft warning beep triggers while satchels sit armed.
    const beepsBefore = r.record.sounds.filter(s => s === 'stake_beep').length;
    r.run(TUNING.satchel.beepInterval + 0.1);
    const beepsAfter = r.record.sounds.filter(s => s === 'stake_beep').length;
    expect(beepsAfter).toBeGreaterThan(beepsBefore);

    // Remote RMB clacker detonates all planted satchels with source: 'satchel', radius: 10.5, damage: 420.
    r.record.sounds.length = 0;
    r.record.blasts.length = 0;
    r.record.explosions = 0;
    explodedSpecs.length = 0;
    worldBlasts.length = 0;

    r.tap('aim');
    r.run(0.1);

    expect(r.combat.projectiles.stickyCount('satchel')).toBe(0);
    expect(r.weapons.ammoMode).toBe('TOSS');
    expect(r.record.sounds).toContain('mgl_detonate');
    expect(r.record.explosions).toBe(2);
    expect(explodedSpecs).toHaveLength(2);
    for (const spec of explodedSpecs) {
      expect(spec.source).toBe('satchel');
      expect(spec.radius).toBe(10.5);
      expect(spec.damage).toBe(420);
      expect(spec.kind).toBe('barrel');
    }
    // Demolition blast reaches world.objects.damageExplosivesInRadius with source: 'satchel'!
    expect(worldBlasts).toHaveLength(2);
    for (const wb of worldBlasts) {
      expect(wb.source).toBe('satchel');
      expect(wb.radius).toBe(10.5);
      expect(wb.damage).toBe(420);
    }
  });

  it('keeps planted satchels armed across weapon switches, detonates on death/part, and clears silently on reset', () => {
    r.wall(-7, 1);

    // Plant one satchel, switch away to SMG and back — satchel stays armed until RMB clacker!
    r.tap('fire');
    r.run(0.6);
    expect(r.combat.projectiles.stickyCount('satchel')).toBe(1);

    r.weapons.switchTo('smg');
    r.run(0.3);
    expect(r.combat.projectiles.stickyCount('satchel')).toBe(1);
    expect(r.record.explosions).toBe(0);

    r.weapons.switchTo('satchel');
    r.run(0.4);
    expect(r.weapons.ammoMode).toBe('RMB DETONATE · 1');
    r.tap('aim');
    r.run(0.05);
    expect(r.combat.projectiles.stickyCount('satchel')).toBe(0);
    expect(r.record.explosions).toBe(1);

    // player:died auto-detonates planted satchels.
    r.run(0.5);
    r.tap('fire');
    r.run(0.6);
    expect(r.combat.projectiles.stickyCount('satchel')).toBe(1);
    r.record.explosions = 0;
    r.ctx.events.emit('player:died', { source: 'test' });
    expect(r.combat.projectiles.stickyCount('satchel')).toBe(0);
    expect(r.record.explosions).toBe(1);

    // part('satchel') auto-detonates planted satchels.
    r.run(0.5);
    r.tap('fire');
    r.run(0.6);
    expect(r.combat.projectiles.stickyCount('satchel')).toBe(1);
    r.record.explosions = 0;
    r.weapons.part('satchel');
    expect(r.combat.projectiles.stickyCount('satchel')).toBe(0);
    expect(r.record.explosions).toBe(1);

    // reset() clears planted satchels silently with zero explosions.
    r.weapons.give('satchel');
    r.weapons.switchTo('satchel');
    r.run(0.5);
    r.tap('fire');
    r.run(0.6);
    expect(r.combat.projectiles.stickyCount('satchel')).toBe(1);
    r.record.explosions = 0;
    r.weapons.reset();
    expect(r.combat.projectiles.stickyCount('satchel')).toBe(0);
    expect(r.record.explosions).toBe(0);
  });

  it('has a bottomless pack: no reload, nothing spent, never dry, and the HUD shows no count', () => {
    r.wall(-7, 1);
    const ammo = r.weapons.ammo('satchel');
    const { mag, reserve } = ammo;
    const reloads: string[] = [];
    const dry: string[] = [];
    r.ctx.events.on('weapon:reload', e => reloads.push(e.phase));
    r.ctx.events.on('weapon:empty', e => dry.push(e.weapon));

    // More tosses than the old pack and its spares held (4 + 12), one after another with no reload between them.
    for (let i = 0; i < 6; i++) {
      r.tap('fire');
      r.run(1);
      expect(r.weapons.reloading).toBe(false);
    }
    expect(spawned).toHaveLength(6);
    expect(r.combat.projectiles.stickyCount('satchel')).toBe(6);
    expect(ammo.mag).toBe(mag);
    expect(ammo.reserve).toBe(reserve);

    // The reload key does nothing, and nothing ever started or asked for a reload.
    r.tap('reload');
    r.run(0.5);
    expect(r.weapons.reloading).toBe(false);
    expect(reloads).toEqual([]);
    expect(dry).toEqual([]);
    expect(r.record.sounds).not.toContain('reload_mag_out');
    expect(r.weapons.current).toBe('satchel');

    // The HUD reads it as it reads the bottomless-magazine perk: an infinity sign, no count, no reload or dry prompt.
    const ui = new HudState();
    r.ctx.progression = {} as typeof r.ctx.progression;
    r.ctx.waves = {} as typeof r.ctx.waves;
    ui.read(r.ctx);
    expect(ui.weapon).toBe('satchel');
    expect(ui.bottomless).toBe(true);
    expect(ui.reloading).toBe(false);
    r.weapons.switchTo('smg');
    r.run(0.4);
    ui.read(r.ctx);
    expect(ui.bottomless).toBe(false);
  });

  it('lets 16 charges be out at once, refuses the next with a callout, and throws again once they are set off', () => {
    r.wall(-7, 1);
    const callouts: string[] = [];
    (r.ctx.hud as unknown as { callout(text: string): void }).callout = text => callouts.push(text);
    expect(TUNING.satchel.maxOut).toBe(16);
    for (let i = 0; i < TUNING.satchel.maxOut; i++) {
      r.tap('fire');
      r.run(1);
    }
    expect(spawned).toHaveLength(16);
    expect(r.combat.projectiles.chargesOut('satchel')).toBe(16);

    r.record.sounds.length = 0;
    r.tap('fire');
    r.run(1);
    expect(spawned).toHaveLength(16);
    expect(r.record.sounds).toContain('weapon_dry');
    expect(callouts).toEqual(['16 CHARGES OUT · RMB DETONATE']);
    // It is not "dry": the gun stays in hand and nothing swaps it away.
    r.run(2);
    expect(r.weapons.current).toBe('satchel');

    // One press sets them all off in that very frame. What they break of the map follows a charge a frame, or the game froze.
    const broke = vi.fn(), world = r.ctx.world as unknown as { objects: unknown };
    r.record.explosions = 0;
    r.ctx.world = new Proxy(world, { get: (t, k) => (k === 'objects' ? { damageExplosivesInRadius: broke } : Reflect.get(t, k)) }) as unknown as typeof r.ctx.world;
    r.tap('aim');
    expect(r.combat.projectiles.stickyCount('satchel')).toBe(0);
    expect(r.record.explosions).toBe(16);
    expect(broke.mock.calls.length).toBeLessThanOrEqual(3);
    r.run(16 / 60);
    expect(broke).toHaveBeenCalledTimes(16);
    expect(r.record.explosions).toBe(16);
    expect(r.combat.projectiles.chargesOut('satchel')).toBe(0);
    r.run(1);
    r.tap('fire');
    r.run(0.6);
    expect(spawned).toHaveLength(17);
    expect(r.combat.projectiles.stickyCount('satchel')).toBe(1);
  });

  /** The one live satchel charge. */
  const charge = () => r.combat.projectiles.active.find(p => p.sticky && p.source === 'satchel')!;

  /**
   * A dummy with a body that can be moved: his chest bone hangs under a root, as a character's bones hang under its own,
   * and `epoch` is the pool's count of times the body was given back (Character.release).
   */
  function rigged(x: number, z: number, health = 500) {
    const enemy = r.enemies.add(x, z, health);
    const root = new THREE.Group();
    root.position.copy(enemy.position);
    const chest = enemy.char.bones[2]!;
    chest.position.set(0, 1, 0);
    root.add(chest);
    root.updateMatrixWorld(true);
    const char = enemy.char as unknown as { epoch: number; live: boolean };
    char.epoch = 0;
    char.live = true;
    /** Moves the man and his body together, as the enemy system does. */
    const move = (nx: number, ny: number, nz: number, yaw = 0) => {
      enemy.position.set(nx, ny, nz);
      enemy.center.set(nx, ny + 1.2, nz);
      root.position.set(nx, ny, nz);
      root.rotation.y = yaw;
    };
    return { enemy, root, chest, char, move };
  }

  it('sticks to a stand-in enemy with no body, goes where he goes, and drops to the floor under him when he dies', () => {
    const enemy = r.enemies.add(0, -6, 500);

    r.tap('fire');
    r.run(0.45);
    expect(r.combat.projectiles.stickyCount('satchel')).toBe(1);
    expect(r.record.explosions).toBe(0);
    const offset = charge().position.clone().sub(enemy.position);

    enemy.position.set(5, 0, -9);
    r.run(0.1);
    expect(r.combat.projectiles.stickyCount('satchel')).toBe(1);
    expect(charge().position.distanceTo(enemy.position.clone().add(offset))).toBeLessThan(1e-6);

    // He dies and is taken away: the charge does not hang in the air where he stood. It falls and sticks to the floor.
    enemy.alive = false;
    r.run(0.1);
    enemy.position.set(45, 0, -45);
    r.run(1.2);
    expect(r.combat.projectiles.stickyCount('satchel')).toBe(1);
    expect(charge().position.y).toBeLessThan(0.2);
    expect(Math.hypot(charge().position.x - 5, charge().position.z - (-9))).toBeLessThan(1);

    r.tap('aim');
    r.run(0.05);
    expect(r.record.explosions).toBe(1);
    const blastPos = r.record.blasts[0]!;
    expect(Math.hypot(blastPos.x - 5, blastPos.z - (-9))).toBeLessThan(1);
    expect(blastPos.y).toBeLessThan(0.5);
  });

  it('rides the bone it struck: with the man as he walks and turns, on his ragdoll when he dies, and goes off where it has got to', () => {
    const man = rigged(0, -6);

    r.tap('fire');
    r.run(0.45);
    expect(r.combat.projectiles.stickyCount('satchel')).toBe(1);
    const p = charge();
    // Where it is in the chest's own space: that never changes while it rides.
    const local = man.chest.worldToLocal(p.position.clone());
    const onChest = () => man.chest.localToWorld(local.clone());
    expect(p.position.distanceTo(onChest())).toBeLessThan(1e-6);

    // He runs off and turns round: it stays on his chest, on the far side of him now.
    for (let i = 1; i <= 30; i++) {
      man.move(i * 0.4, 0, -6 - i * 0.2, i * 0.1);
      r.run(1 / 60);
      expect(p.position.distanceTo(onChest())).toBeLessThan(1e-4);
    }
    expect(p.position.x).toBeGreaterThan(11);

    // He dies. The body is a ragdoll now, the same bones thrown about by physics: the charge goes with the bone.
    man.enemy.alive = false;
    for (let i = 1; i <= 20; i++) {
      man.root.position.set(12 + i * 0.3, 0, -12);
      man.chest.position.set(0, 1 - i * 0.04, 0);
      man.chest.rotation.x = i * 0.07;
      r.run(1 / 60);
      expect(p.resting).toBe(true);
      expect(p.position.distanceTo(onChest())).toBeLessThan(1e-4);
    }
    expect(p.position.x).toBeGreaterThan(17);

    // Set off: the blast is where the body lies now, not where the charge was thrown.
    const at = p.position.clone();
    r.tap('aim');
    r.run(0.05);
    expect(r.record.explosions).toBe(1);
    expect(r.record.blasts[0]!.distanceTo(at)).toBeLessThan(0.3);
    expect(worldBlasts[0]!.center.distanceTo(at)).toBeLessThan(0.3);
  });

  it('goes with the limb when its bone is cut off, and drops when the limb or the body is cleared away', () => {
    const man = rigged(0, -6);
    r.tap('fire');
    r.run(0.45);
    const p = charge();
    const local = man.chest.worldToLocal(p.position.clone());

    // Gore cuts the chest away as a limb of its own, posed as the body is, and says so. A bone that did not go is not his.
    const limbRoot = new THREE.Group();
    const limbBones = man.enemy.char.bones.map(() => new THREE.Bone());
    const limbChest = limbBones[2]!;
    limbRoot.position.copy(man.root.position);
    limbChest.position.copy(man.chest.position);
    limbRoot.add(limbChest);
    limbRoot.updateMatrixWorld(true);
    const limb = { root: limbRoot, bones: limbBones, epoch: 3 };
    const mask = new Uint8Array(limbBones.length);
    r.ctx.events.emit('gore:limb', { char: man.enemy.char, limb: limb as unknown as SeveredLimb, mask });
    man.move(-8, 0, -6);
    r.run(1 / 60);
    expect(p.position.distanceTo(man.chest.localToWorld(local.clone()))).toBeLessThan(1e-4);

    mask[2] = 1;
    r.ctx.events.emit('gore:limb', { char: man.enemy.char, limb: limb as unknown as SeveredLimb, mask });
    // The body walks on without it; the limb flies the other way with the charge on it.
    for (let i = 1; i <= 20; i++) {
      man.move(-8 - i, 0, -6);
      limbRoot.position.set(i * 0.25, 0.5, -6 - i * 0.1);
      limbRoot.rotation.z = i * 0.2;
      r.run(1 / 60);
      expect(p.resting).toBe(true);
      expect(p.position.distanceTo(limbChest.localToWorld(local.clone()))).toBeLessThan(1e-4);
    }
    // The body is cleared away and its pooled instance given to another man: nothing to do with the charge any more.
    man.char.epoch++;
    r.run(0.1);
    expect(p.resting).toBe(true);

    // The limb is cleared away too: the charge drops with the speed the limb had, and sticks to the floor near where it was.
    const was = p.position.clone();
    limb.epoch++;
    r.run(1 / 60);
    expect(p.resting).toBe(false);
    // Falling, it is still the player's planted charge: counted on the HUD, and RMB would set it off in the air.
    expect(r.combat.projectiles.stickyCount('satchel')).toBe(1);
    expect(r.weapons.ammoMode).toBe('RMB DETONATE · 1');
    r.run(1.5);
    expect(r.combat.projectiles.stickyCount('satchel')).toBe(1);
    expect(p.position.y).toBeLessThan(0.2);
    expect(Math.hypot(p.position.x - was.x, p.position.z - was.z)).toBeLessThan(6);
    expect(r.record.explosions).toBe(0);
  });

  it('drops off a bone that is burst away with no limb left, and off a body given back to its pool', () => {
    const man = rigged(0, -6);
    r.tap('fire');
    r.run(0.45);
    const p = charge();
    expect(p.resting).toBe(true);
    // A burst head or a limb blown to pieces: the bone is folded away to nothing (Character.hideLimb).
    man.chest.scale.setScalar(1e-5);
    r.run(1 / 60);
    expect(p.resting).toBe(false);
    r.run(1.5);
    expect(r.combat.projectiles.stickyCount('satchel')).toBe(1);
    expect(p.position.y).toBeLessThan(0.2);
    r.tap('aim');
    r.run(0.05);

    // A second man, gibbed: his body goes back to its pool that frame.
    const other = rigged(0, -6);
    r.run(1);
    r.tap('fire');
    r.run(0.45);
    const q = charge();
    expect(q.resting).toBe(true);
    other.char.epoch++;
    other.move(60, 0, 60);
    r.run(0.1);
    // Set off while it falls: it goes off in the air where the body was, not where the pooled body went next.
    expect(q.resting).toBe(false);
    r.record.explosions = 0;
    r.record.blasts.length = 0;
    r.tap('aim');
    r.run(0.05);
    expect(r.record.explosions).toBe(1);
    expect(Math.hypot(r.record.blasts[0]!.x, r.record.blasts[0]!.z + 6)).toBeLessThan(1.5);
    expect(r.record.blasts[0]!.y).toBeGreaterThan(0.4);
  });

  it('rides a vehicle: a hit box that is moved and turned takes the charge with it, and the blast is where it has got to', () => {
    // An enemy vehicle's part is a static box its owner moves by hand every frame (enemies/vehicles/vehicle.ts).
    const box = r.physics.addStaticBox(new THREE.Vector3(0, 1.5, -6.5), new THREE.Vector3(1.5, 1.5, 0.5), null, 'metal');
    r.physics.flushQueries();
    r.tap('fire');
    r.run(0.5);
    expect(r.combat.projectiles.stickyCount('satchel')).toBe(1);
    const p = charge();
    const local = p.position.clone().sub(new THREE.Vector3(0, 1.5, -6.5));
    expect(local.z).toBeGreaterThan(0.5);
    expect(local.z).toBeLessThan(0.6);

    // It drives off and turns a quarter round.
    const at = new THREE.Vector3();
    const q = new THREE.Quaternion();
    const expected = new THREE.Vector3();
    for (let i = 1; i <= 60; i++) {
      at.set(i * 0.5, 1.5, -6.5 - i * 0.25);
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), (i / 60) * Math.PI / 2);
      box.setTranslation(at);
      box.setRotation(q);
      r.run(1 / 60);
      expected.copy(local).applyQuaternion(q).add(at);
      expect(p.position.distanceTo(expected)).toBeLessThan(1e-4);
    }
    expect(p.position.x).toBeGreaterThan(29);
    // It faces out of the same face of the box, which now looks down +X.
    expect(p.velocity.clone().normalize().x).toBeGreaterThan(0.99);

    r.tap('aim');
    r.run(0.05);
    expect(r.record.explosions).toBe(1);
    // The blast stands 0.15 m off the face it was on.
    expect(r.record.blasts[0]!.distanceTo(expected)).toBeLessThan(0.2);
    expect(worldBlasts[0]!.center.x).toBeGreaterThan(29);
  });

  it('notices a parked box that starts to move within a tenth of a second, and drops when the box is taken off the map', () => {
    const box = r.physics.addStaticBox(new THREE.Vector3(0, 1.5, -6.5), new THREE.Vector3(1.5, 1.5, 0.5), null, 'metal');
    r.physics.flushQueries();
    r.tap('fire');
    r.run(0.5);
    const p = charge();
    const local = p.position.clone().sub(new THREE.Vector3(0, 1.5, -6.5));
    // Parked for three seconds, then away at 20 m/s.
    r.run(3);
    const at = new THREE.Vector3(0, 1.5, -6.5);
    let worst = 0;
    for (let i = 1; i <= 60; i++) {
      at.x = i / 3;
      box.setTranslation(at);
      r.run(1 / 60);
      worst = Math.max(worst, p.position.distanceTo(at.clone().add(local)));
      if (i > 6) expect(p.position.distanceTo(at.clone().add(local))).toBeLessThan(1e-4);
    }
    expect(worst).toBeLessThan(2.1);

    // Destroyed: its hit box is put away under the map (a wreck's are, a driven vehicle's is). The charge lets go.
    box.setTranslation(new THREE.Vector3(at.x, -1e4, at.z));
    r.run(2);
    expect(r.combat.projectiles.stickyCount('satchel')).toBe(1);
    expect(p.position.y).toBeLessThan(0.2);
    expect(p.position.y).toBeGreaterThan(-0.1);
    // It kept the vehicle's 20 m/s as it fell, so it lands ahead of where the vehicle went.
    expect(p.position.x).toBeGreaterThan(at.x + 1);
    expect(r.record.explosions).toBe(0);
  });

  it('rides a player vehicle by its model: on board, with the hit box put away, the charge stays on the hull', () => {
    // drive/vehicle.ts: a static hull box that answers for the model (`carry`), and is put away while the player drives.
    const root = new THREE.Group();
    const body = new THREE.Group();
    root.add(body);
    // The model is thinner than its box: its side is 0.4 m in from the box's face, with an empty seat's hidden rider in between.
    const side = new THREE.Mesh(new THREE.BoxGeometry(2.6, 3, 0.2), new THREE.MeshBasicMaterial());
    side.position.set(0, 1.5, 0);
    const rider = new THREE.Mesh(new THREE.BoxGeometry(2.6, 3, 0.2), new THREE.MeshBasicMaterial());
    rider.position.set(0, 1.5, 0.3);
    rider.visible = false;
    body.add(side, rider);
    const scene = new THREE.Scene();
    scene.add(root);
    root.position.set(0, 0, -6.5);
    root.updateMatrixWorld(true);
    const box = r.physics.addStaticBox(new THREE.Vector3(0, 1.5, -6.5), new THREE.Vector3(1.5, 1.5, 0.5), null, 'metal');
    carry(box, body, root);
    r.physics.flushQueries();

    r.tap('fire');
    r.run(0.5);
    const p = charge();
    // It sits on the model's own side (z -6.4), not out on the face of the box round it (z -6.0).
    expect(p.position.z).toBeCloseTo(-6.4 + 0.055, 3);
    const local = body.worldToLocal(p.position.clone());

    // The player gets on: the box goes under the map, and the bike drives off, leaning into a turn.
    box.setTranslation(new THREE.Vector3(0, -1e4, 0));
    for (let i = 1; i <= 90; i++) {
      root.position.set(i * 0.6, 0, -6.5 - i * 0.1);
      root.rotation.y = i * 0.02;
      body.rotation.z = Math.sin(i * 0.1) * 0.3;
      r.run(1 / 60);
      expect(p.resting).toBe(true);
      expect(p.position.distanceTo(body.localToWorld(local.clone()))).toBeLessThan(1e-4);
    }
    expect(p.position.x).toBeGreaterThan(50);

    // The player jumps off and it rolls on: still there, and that is where it goes off.
    for (let i = 1; i <= 30; i++) {
      root.position.x += 0.3;
      r.run(1 / 60);
    }
    const at = body.localToWorld(local.clone());
    r.tap('aim');
    r.run(0.05);
    expect(r.record.explosions).toBe(1);
    expect(r.record.blasts[0]!.distanceTo(at)).toBeLessThan(0.2);
    expect(r.record.blasts[0]!.x).toBeGreaterThan(60);

    // A second charge on a vehicle that is then destroyed (its model leaves the scene): it drops.
    box.setTranslation(new THREE.Vector3(root.position.x, 1.5, root.position.z));
    box.setRotation(new THREE.Quaternion());
    root.rotation.set(0, 0, 0);
    body.rotation.set(0, 0, 0);
    r.physics.flushQueries();
    r.player.position.set(root.position.x, 0, root.position.z + 6.5);
    r.player.eye.set(root.position.x, 1, root.position.z + 6.5);
    r.run(1);
    r.tap('fire');
    r.run(0.5);
    const second = charge();
    expect(second.resting).toBe(true);
    box.setTranslation(new THREE.Vector3(0, -1e4, 0));
    scene.remove(root);
    r.run(1.5);
    expect(r.combat.projectiles.stickyCount('satchel')).toBe(1);
    expect(second.position.y).toBeLessThan(0.2);
  });

  it('as the frame is drawn, puts a charge exactly on a body that moved after the projectiles had their turn', () => {
    // Ragdolls and driven vehicles move after the projectiles step. The renderer's `beforeDraw` hook closes that gap.
    const hooks = new Set<() => void>();
    const range = r;
    range.ctx.render = new Proxy(range.ctx.render, { get: (t, k) => (k === 'beforeDraw' ? hooks : Reflect.get(t, k)) });
    range.combat.projectiles.init();
    expect(hooks.size).toBe(1);

    const man = rigged(0, -6);
    r.tap('fire');
    r.run(0.45);
    const p = charge();
    const local = man.chest.worldToLocal(p.position.clone());
    r.run(1 / 60);
    // Physics throws the body 2 m after the step...
    man.root.position.x += 2;
    man.root.updateMatrixWorld(true);
    expect(p.position.distanceTo(man.chest.localToWorld(local.clone()))).toBeGreaterThan(1.9);
    // ...and the hook, run by the renderer before it draws, puts the charge back on it.
    for (const hook of hooks) hook();
    expect(p.position.distanceTo(man.chest.localToWorld(local.clone()))).toBeLessThan(1e-4);
  });

  it('co-op: a friend\'s copy goes where the thrower\'s game says it took hold, on the same bone of the same enemy', () => {
    const man = rigged(4, -10);
    // A friend's charge: a copy that hurts nothing, flying its own way on this screen (it would land on the floor here).
    const tag = (1 << 16) | 7;
    r.combat.spawnProjectile({
      origin: new THREE.Vector3(0, 1, 0), velocity: new THREE.Vector3(0, 2, -8), kind: 'shell', team: 'player', damage: 1,
      source: 'satchel', gravity: 22, lifetime: 14, sticky: true, cosmetic: true, tag,
      explosion: { radius: 1, damage: 0, kind: 'rocket' },
    });
    r.run(0.2);
    const copy = r.combat.projectiles.active.find(q => q.cosmetic && q.tag === tag)!;
    expect(copy.resting).toBe(false);

    // The thrower's word: on the chest (bone 2) of enemy `uid`, at this point in the bone's own space.
    const local = new THREE.Vector3(0.1, 0.2, 0.3);
    r.combat.projectiles.hold(tag, local, new THREE.Vector3(0, 0, 1), man.enemy.uid, 2);
    expect(copy.resting).toBe(true);
    expect(copy.position.distanceTo(man.chest.localToWorld(local.clone()))).toBeLessThan(1e-4);
    for (let i = 1; i <= 20; i++) {
      man.move(4 + i * 0.5, 0, -10, i * 0.05);
      r.run(1 / 60);
      expect(copy.position.distanceTo(man.chest.localToWorld(local.clone()))).toBeLessThan(1e-4);
    }
    // A copy is nobody's planted charge here, and it never goes off by itself: it ends where the thrower says theirs did.
    expect(r.combat.projectiles.stickyCount('satchel')).toBe(0);
    r.combat.projectiles.land(tag, new THREE.Vector3(30, 1, -30));
    expect(r.combat.projectiles.active.includes(copy)).toBe(false);
    expect(r.record.explosions).toBe(0);
  });

  it('co-op: a copy told a place in the world takes hold of the vehicle this screen has there', () => {
    const box = r.physics.addStaticBox(new THREE.Vector3(8, 1.5, -6.5), new THREE.Vector3(1.5, 1.5, 0.5), null, 'metal');
    r.physics.flushQueries();
    const tag = (2 << 16) | 3;
    r.combat.spawnProjectile({
      origin: new THREE.Vector3(0, 1, 0), velocity: new THREE.Vector3(0, 2, -8), kind: 'shell', team: 'player', damage: 1,
      source: 'satchel', gravity: 22, lifetime: 14, sticky: true, cosmetic: true, tag,
      explosion: { radius: 1, damage: 0, kind: 'rocket' },
    });
    r.run(0.1);
    const copy = r.combat.projectiles.active.find(q => q.cosmetic && q.tag === tag)!;
    // The thrower's lies on the near face of that box.
    const at = new THREE.Vector3(8.4, 1.8, -5.945);
    r.combat.projectiles.hold(tag, at, new THREE.Vector3(0, 0, 1), 0, -1);
    expect(copy.resting).toBe(true);
    expect(copy.position.distanceTo(at)).toBeLessThan(1e-6);
    const moved = new THREE.Vector3(8, 1.5, -6.5);
    for (let i = 1; i <= 30; i++) {
      moved.x = 8 + i * 0.4;
      box.setTranslation(moved);
      r.run(1 / 60);
    }
    expect(copy.position.x).toBeCloseTo(8.4 + 12, 3);
  });

  it('a motorcycle nobody is on rolls on: about 33 m from 20 m/s, where it used to stop in under 5', () => {
    const input: VehicleInput = {
      throttle: 0, steer: 0, climb: 0, boost: false, handbrake: false, firePrimary: false, fireSecondary: false,
      specialPressed: false, reloadPressed: false, cameraTogglePressed: false, lookX: 0, lookY: 0,
    };
    const coast = (id: 'moto' | 'jackal' | 'aegis'): number => {
      const def = DRIVE_VEHICLES[id];
      const state = createPhysicsState(new THREE.Vector3(0, 0, 0), 0, new THREE.Vector3(0, 0, 20));
      state.grounded = true;
      for (let i = 0; i < 60 * 12; i++) stepVehiclePhysics(def, state, input, 1 / 60, undefined, undefined, false, undefined, false);
      return Math.hypot(state.position.x, state.position.z);
    };
    const moto = coast('moto');
    expect(moto).toBeGreaterThan(28);
    expect(moto).toBeLessThan(36);
    // A truck rolls less far, and a tank's tracks stop it as before.
    const jackal = coast('jackal');
    expect(jackal).toBeGreaterThan(9);
    expect(jackal).toBeLessThan(moto);
    expect(coast('aegis')).toBeLessThan(6);
  });

  it('builds a demolition satchel pack + clacker viewmodel with throw, clacker squeeze, empty-pack hide, and restingModel support', () => {
    const def = satchelDef(makeKit());
    for (const part of ['pack', 'clacker', 'clackerLever']) {
      expect(def.model.parts[part]).toBeDefined();
    }
    expect(def.model.glows.packLed).toBeDefined();
    expect(def.model.glows.clackerLed).toBeDefined();

    const runClip = (opts: Partial<Anim>) => {
      const anim = new Anim();
      anim.model = def.model;
      anim.parts = def.model.parts;
      anim.mag = 4;
      anim.magSize = 4;
      Object.assign(anim, opts);
      def.model.resetParts();
      def.animate(anim);
    };

    // Idle with charges: pack visible, lever at rest.
    runClip({ sinceFire: 5, mag: 4, charge: 0 });
    expect(def.model.parts.pack!.visible).toBe(true);
    const restLeverZ = def.model.parts.clackerLever!.rotation.z;

    // Empty mag: pack hidden while clacker remains ready.
    runClip({ sinceFire: 5, mag: 0, charge: 1 });
    expect(def.model.parts.pack!.visible).toBe(false);
    expect(def.model.parts.clacker!.visible).toBe(true);

    // RMB clacker squeeze (`strength < 0.5`): clacker lever pivots sharply.
    runClip({ sinceFire: 0.08, strength: 0.35, mag: 3, charge: 1 });
    expect(Math.abs(def.model.parts.clackerLever!.rotation.z - restLeverZ)).toBeGreaterThan(0.1);

    // Resting model clone for racks/shop turntable works cleanly.
    const rest = restingModel('satchel', def);
    expect(rest.size).toBeGreaterThan(0.1);
  });
});
