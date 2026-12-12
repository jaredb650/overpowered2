import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { Action, Ctx, RayHit } from '../../core/contracts';
import { noop } from '../../core/stubs';
import { ModelMaterials } from '../../progression/modelkit';
import { WEAPONS } from '../../weapons/data';
import { Weapons } from '../../weapons/Weapons';
import type { SeatRig } from '../seat';
import { DRIVE_VEHICLES } from './data';
import { DriveableVehicle } from './vehicle';

function makeMaterials(): ModelMaterials {
  return new ModelMaterials({
    render: {
      materials: {
        patch: <T extends THREE.Material>(m: T): T => m,
      },
    },
  } as unknown as Ctx);
}

function makeHarness() {
  const scene = new THREE.Scene();
  const held = new Set<Action>();
  const justPressed = new Set<Action>();
  const listeners = new Map<string, ((p: unknown) => void)[]>();
  const fireRay = vi.fn(() => new THREE.Vector3(0, 1.4, 30));
  const spawnProjectile = vi.fn();
  const materials = makeMaterials();

  const player = {
    alive: true,
    health: 100,
    maxHealth: 100,
    sensitivity: 0.002,
    lookScale: 1,
    invertY: false,
    grounded: true,
    dashing: false,
    sliding: false,
    speed: 0,
    yaw: 0,
    pitch: 0,
    position: new THREE.Vector3(0, 0, 0),
    eye: new THREE.Vector3(0, 1.7, 0),
    forward: new THREE.Vector3(0, 0, 1),
    velocity: new THREE.Vector3(),
    modifiers: { speed: 1 },
    interceptor: null as ((d: unknown) => boolean) | null,
    park: vi.fn(),
    unpark: vi.fn(),
    carry(p: THREE.Vector3) {
      this.position.copy(p);
    },
    heal: vi.fn(),
    push: vi.fn(),
  };

  const ctx = {
    time: { dt: 1 / 60, playerDt: 1 / 60, realDt: 1 / 60, elapsed: 0, paused: false, pushScale: vi.fn(), popScale: vi.fn(), hitStop: vi.fn() },
    render: {
      scene,
      camera: new THREE.PerspectiveCamera(75, 16 / 9, 0.1, 500),
      renderer: { domElement: { style: { filter: '' } } },
      highlight: vi.fn(),
      post: { flash: vi.fn() },
      lights: { flash: vi.fn() },
    },
    physics: {
      addStaticBox: () => ({ handle: 42, setTranslation: vi.fn(), setRotation: vi.fn() }),
      world: { removeCollider: vi.fn() },
      raycast: () => null,
      raycastInto: (_o: THREE.Vector3, dir: THREE.Vector3, _m: number, _mask: number, out: RayHit) => {
        if (dir.y < -0.5) {
          out.point.set(0, 0, 0);
          out.normal.set(0, 1, 0);
          out.distance = 2;
          return true;
        }
        return false;
      },
    },
    world: {
      bounds: new THREE.Box3(new THREE.Vector3(-120, -10, -120), new THREE.Vector3(120, 120, 120)),
      playerSpawns: [{ position: new THREE.Vector3(0, 0, 0), yaw: 0 }],
      nav: { groundHeight: () => 0, nearest: () => false },
      objects: { hazardAt: () => null },
    },
    player,
    input: {
      frameLook: { x: 0, y: 0 },
      isDown: (a: Action) => held.has(a),
      pressed: (a: Action) => justPressed.has(a),
      released: () => false,
      consumeWheel: () => 0,
      labelFor: () => 'E',
    },
    camera: {
      fov: 75,
      setSeat: vi.fn(),
      setZoom: vi.fn(),
      setAim: vi.fn(),
      syncSeat: vi.fn(),
      addTrauma: vi.fn(),
      kick: vi.fn(),
      fovPunch: vi.fn(),
    },
    viewmodel: {
      equip: vi.fn(),
      holster: vi.fn(),
      fire: vi.fn(),
      reload: vi.fn(),
      cancelReload: vi.fn(),
      setAim: vi.fn(),
      setAkimbo: vi.fn(),
      setCharge: vi.fn(),
      swing: vi.fn(),
      cycle: vi.fn(),
      muzzle: (out: THREE.Vector3) => out.copy(player.eye).addScaledVector(player.forward, 0.5),
      ejectPort: vi.fn(),
    },
    hud: {
      seat: vi.fn(),
      feed: vi.fn(),
      callout: vi.fn(),
      hold: vi.fn(),
      damageFlash: vi.fn(),
      follow: vi.fn(() => vi.fn()),
    },
    audio: {
      play: vi.fn(),
      startLoop: vi.fn(() => ({ alive: true, setVolume: vi.fn(), setPitch: vi.fn(), setPosition: vi.fn(), stop: vi.fn() })),
    },
    fx: noop('fx'),
    enemies: {
      alive: [],
      query: () => 0,
      raycast: () => null,
      raycastAll: () => [],
      applyDamage: vi.fn(),
    },
    combat: {
      fireRay,
      spawnProjectile,
      explode: vi.fn(),
      feel: { shake: vi.fn(), hit: vi.fn(), kill: vi.fn(), headshot: vi.fn() },
      projectiles: {
        clearStickies: vi.fn(),
        stickyCount: () => 0,
        detonateStickies: () => 0,
      },
      interceptEnemyProjectiles: vi.fn(() => 0),
      hasIncomingEnemyMissile: vi.fn(() => false),
    },
    progression: { award: vi.fn() },
    events: {
      emit: (name: string, payload?: unknown) => {
        for (const fn of listeners.get(name) ?? []) fn(payload);
      },
      on: (name: string, fn: (p: unknown) => void) => {
        const list = listeners.get(name) ?? [];
        list.push(fn);
        listeners.set(name, list);
        return () => {
          const i = list.indexOf(fn);
          if (i >= 0) list.splice(i, 1);
        };
      },
    },
  } as unknown as Ctx;

  const weapons = new Weapons(ctx);
  (ctx as unknown as { weapons: Weapons }).weapons = weapons;
  weapons.init();

  const seatsState: { seat: SeatRig['seat'] } = { seat: null };
  const seats = {
    get seat() {
      return seatsState.seat;
    },
    set seat(v: SeatRig['seat']) {
      seatsState.seat = v;
    },
    get occupied() {
      return seatsState.seat !== null;
    },
    prisoners: new Set<number>(),
    shell: { show: vi.fn(), hide: vi.fn(), update: vi.fn() },
    hud: { open: vi.fn() },
    holdGrade: vi.fn(),
  } as unknown as SeatRig;

  const stepFrame = (vehicle: DriveableVehicle, dt = 1 / 60) => {
    (ctx.time as { dt: number; playerDt: number; realDt: number; elapsed: number }).dt = dt;
    (ctx.time as { dt: number; playerDt: number; realDt: number; elapsed: number }).playerDt = dt;
    (ctx.time as { dt: number; playerDt: number; realDt: number; elapsed: number }).realDt = dt;
    (ctx.time as { dt: number; playerDt: number; realDt: number; elapsed: number }).elapsed += dt;
    weapons.update();
    vehicle.update(dt);
    justPressed.clear();
  };

  return { ctx, materials, seats, weapons, held, justPressed, fireRay, spawnProjectile, stepFrame };
}

describe('Quad & Moto 1P driver pistols (slot 6)', () => {
  it('configures fpWeaponSlot to the rivet slot (6) on quad and moto drivers only', () => {
    expect(WEAPONS.rivet.slot).toBe(6);
    expect(WEAPONS.sprig.slot).toBe(6);
    expect(WEAPONS.tacker.slot).toBe(6);
    expect(DRIVE_VEHICLES.quad.seats[0]!.fpWeaponSlot).toBe(WEAPONS.rivet.slot);
    expect(DRIVE_VEHICLES.moto.seats[0]!.fpWeaponSlot).toBe(WEAPONS.rivet.slot);
    expect(DRIVE_VEHICLES.jackal.seats[0]!.fpWeaponSlot).toBeUndefined();
    expect(DRIVE_VEHICLES.aegis.seats[0]!.fpWeaponSlot).toBeUndefined();
    // Upright seated 1P eyes stay at least 0.40 m above Quad steering cap (1.35 m) & Moto fly-screen top (1.36 m).
    expect(DRIVE_VEHICLES.quad.seats[0]!.fpEye[1]).toBeGreaterThanOrEqual(1.75);
    expect(DRIVE_VEHICLES.moto.seats[0]!.fpEye[1]).toBeGreaterThanOrEqual(1.75);
    expect(DRIVE_VEHICLES.quad.seats[1]!.fpEye[1]).toBeGreaterThan(DRIVE_VEHICLES.quad.seats[0]!.fpEye[1]);
    expect(DRIVE_VEHICLES.moto.seats[1]!.fpEye[1]).toBeGreaterThan(DRIVE_VEHICLES.moto.seats[0]!.fpEye[1]);
  });

  for (const vehicleId of ['quad', 'moto'] as const) {
    it(`allows driving and shooting all slot-6 pistols (incl. SPRIG & Tacker) in both views on ${vehicleId}, blocks other slots and preserves the pistol across camera changes`, () => {
      const h = makeHarness();
      h.weapons.setLoadout(['smg', 'shotgun', 'rivet', 'judge', 'ultramag', 'autoraffica', 'tacker', 'sprig', 'sword'], 3);
      expect(h.weapons.current).toBe('smg');

      const holster = () => h.weapons.setHolstered(true);
      const veh = new DriveableVehicle(h.ctx, h.materials, h.seats, holster, vehicleId, new THREE.Vector3(), 0);
      expect(veh.board(0)).toBe(true);

      expect(veh.thirdPersonPistol).toBe(true);
      expect(h.weapons.allowedSlot).toBe(6);
      expect(h.seats.seat?.vehicleHud?.hudMode).toBe('passenger');
      for (let i = 0; i < 25; i++) h.stepFrame(veh);
      const ammo = h.weapons.ammo().mag;
      h.justPressed.add('fire');
      h.held.add('fire');
      h.stepFrame(veh);
      h.held.delete('fire');
      expect(h.weapons.ammo().mag).toBeLessThan(ammo);
      expect(h.fireRay).toHaveBeenCalled();
      expect(h.ctx.player.eye.distanceTo(veh.position)).toBeLessThan(2);
      h.fireRay.mockClear();

      // Press C (slide action toggles camera on ground vehicles) -> enters 1P!
      h.justPressed.add('slide');
      h.stepFrame(veh);

      expect(veh.usingHandWeapons).toBe(true);
      expect(h.weapons.allowedSlot).toBe(6);
      expect(WEAPONS[h.weapons.current].slot).toBe(6);
      expect(h.seats.seat?.vehicleHud?.hudMode).toBe('passenger');
      expect(h.seats.seat?.vehicleHud?.cameraLabel).toBe('1P');

      // Wait out pistol draw time while driving forward with W!
      h.held.add('forward');
      for (let i = 0; i < 20; i++) h.stepFrame(veh);
      expect(veh.phys.speed).toBeGreaterThan(2);

      // Right after entering 1P (before switching between pistols), weaponLast still points to a non-pistol -> blocked!
      const initialPistol = h.weapons.current;
      h.justPressed.add('weaponLast');
      h.stepFrame(veh);
      expect(h.weapons.current).toBe(initialPistol);

      // Fire pistol while driving!
      const magBefore = h.weapons.ammo().mag;
      h.justPressed.add('fire');
      h.held.add('fire');
      h.stepFrame(veh);
      h.held.delete('fire');
      expect(h.fireRay).toHaveBeenCalled();
      expect(h.weapons.ammo().mag).toBeLessThan(magBefore);

      // Key 6 cycles through every owned slot-6 pistol (including SPRIG and Tacker)!
      const seen = new Set<string>([h.weapons.current]);
      for (let i = 0; i < 6; i++) {
        h.justPressed.add('weapon6');
        h.stepFrame(veh);
        expect(WEAPONS[h.weapons.current].slot).toBe(6);
        seen.add(h.weapons.current);
      }
      expect(seen).toEqual(new Set(['judge', 'rivet', 'ultramag', 'autoraffica', 'tacker', 'sprig']));

      // Switch specifically to SPRIG and Tacker and verify both fire while driving!
      for (const pistol of ['sprig', 'tacker'] as const) {
        h.weapons.switchTo(pistol);
        expect(h.weapons.current).toBe(pistol);
        for (let i = 0; i < 15; i++) h.stepFrame(veh);
        const before = h.weapons.ammo().mag;
        h.justPressed.add('fire');
        h.held.add('fire');
        h.stepFrame(veh);
        h.held.delete('fire');
        expect(h.weapons.ammo().mag).toBeLessThan(before);
      }

      // Scroll wheel cycles ONLY within slot-6 pistols.
      const beforeWheel = h.weapons.current;
      h.justPressed.add('weaponNext');
      h.stepFrame(veh);
      expect(WEAPONS[h.weapons.current].slot).toBe(6);
      expect(h.weapons.current).not.toBe(beforeWheel);

      // Non-pistol weapon keys (1/2/3/5) and grenade do NOT switch out of slot 6, throw grenades, or eject from driver seat.
      const heldPistol = h.weapons.current;
      const grenadesBefore = h.weapons.grenades;
      h.justPressed.add('weapon1');
      h.justPressed.add('weapon2');
      h.justPressed.add('weapon3');
      h.justPressed.add('weapon5');
      h.justPressed.add('grenade');
      h.stepFrame(veh);
      expect(veh.seatIndex).toBe(0);
      expect(h.weapons.current).toBe(heldPistol);
      expect(h.weapons.grenades).toBe(grenadesBefore);
      expect(h.spawnProjectile).not.toHaveBeenCalled();

      // Camera changes keep the pistol, ammo and slot restriction.
      h.held.delete('forward');
      h.justPressed.add('slide');
      h.stepFrame(veh);
      expect(veh.thirdPersonPistol).toBe(true);
      expect(h.weapons.allowedSlot).toBe(6);
      expect(h.weapons.current).toBe(heldPistol);
      expect(h.seats.seat?.vehicleHud?.cameraLabel).toBe('3P');

      // Re-entering 1P remembers the pistol we switched to last!
      h.justPressed.add('slide');
      h.stepFrame(veh);
      expect(veh.usingHandWeapons).toBe(true);
      expect(h.weapons.allowedSlot).toBe(6);
      expect(h.weapons.current).toBe(heldPistol);

      // Switching to passenger seat (seat 1) lifts slot-6 restriction so ALL weapons work!
      veh.switchSeat(1);
      expect(veh.usingHandWeapons).toBe(true);
      expect(h.weapons.allowedSlot).toBeNull();
      h.justPressed.add('weapon1');
      h.stepFrame(veh);
      expect(h.weapons.current).toBe('smg');

      // Exiting cleanly leaves no restriction.
      veh.exit(false);
      expect(h.weapons.allowedSlot).toBeNull();
      veh.dispose();
    });
  }

  it('keeps weapons holstered in 1P when the player owns no slot-6 pistol', () => {
    const h = makeHarness();
    h.weapons.setLoadout(['smg', 'shotgun', 'sword'], 2);

    const veh = new DriveableVehicle(h.ctx, h.materials, h.seats, () => h.weapons.setHolstered(true), 'moto', new THREE.Vector3(), 0);
    expect(veh.board(0)).toBe(true);

    h.justPressed.add('slide');
    h.stepFrame(veh);

    expect(veh.usingHandWeapons).toBe(false);
    expect(h.weapons.allowedSlot).toBeNull();
    expect(h.weapons.current).toBe('smg');
    expect(h.seats.seat?.vehicleHud?.hudMode).toBe('standard');
    expect(h.seats.seat?.vehicleHud?.cameraLabel).toBe('1P');

    veh.dispose();
  });

  it('lifts the slot-6 restriction on direct exit from 1P without interrupting the held pistol', () => {
    const h = makeHarness();
    h.weapons.setLoadout(['smg', 'rivet', 'sword'], 2);

    const veh = new DriveableVehicle(h.ctx, h.materials, h.seats, () => h.weapons.setHolstered(true), 'quad', new THREE.Vector3(), 0);
    veh.board(0);
    h.justPressed.add('slide');
    h.stepFrame(veh);
    expect(h.weapons.current).toBe('rivet');
    expect(h.weapons.allowedSlot).toBe(6);

    // Bail out directly from 1P: keeps rivet in hand and unlocks all other slots immediately.
    veh.exit(false);
    expect(h.weapons.allowedSlot).toBeNull();
    expect(h.weapons.current).toBe('rivet');

    h.justPressed.add('weapon1');
    h.stepFrame(veh);
    expect(h.weapons.current).toBe('smg');

    veh.dispose();
  });

  it('does not enable driver pistols in 1P on other vehicles like Jackal', () => {
    const h = makeHarness();
    h.weapons.setLoadout(['smg', 'rivet', 'sword'], 2);

    const veh = new DriveableVehicle(h.ctx, h.materials, h.seats, () => h.weapons.setHolstered(true), 'jackal', new THREE.Vector3(), 0);
    veh.board(0);
    h.justPressed.add('slide');
    h.stepFrame(veh);

    expect(veh.usingHandWeapons).toBe(false);
    expect(h.weapons.allowedSlot).toBeNull();
    veh.dispose();
  });

  it('keeps dry-swap inside slot 6 and switches seats on F without starting a kick', () => {
    const h = makeHarness();
    h.weapons.setLoadout(['smg', 'rivet', 'judge', 'sword'], 2);

    const veh = new DriveableVehicle(h.ctx, h.materials, h.seats, () => h.weapons.setHolstered(true), 'moto', new THREE.Vector3(), 0);
    veh.board(0);
    h.justPressed.add('slide');
    h.stepFrame(veh);
    expect(h.weapons.current).toBe('rivet');

    // Wait out draw time, empty rivet completely, and pull trigger to trigger dry-swap.
    for (let i = 0; i < 15; i++) h.stepFrame(veh);
    const rivetAmmo = h.weapons.ammo('rivet');
    rivetAmmo.mag = 0;
    rivetAmmo.reserve = 0;
    h.justPressed.add('fire');
    h.held.add('fire');
    h.stepFrame(veh);
    h.held.delete('fire');
    // Advance past dry-swap delay -> should swap to judge (slot 6), NOT smg!
    for (let i = 0; i < 30; i++) h.stepFrame(veh);
    expect(h.weapons.current).toBe('judge');

    // Empty judge too -> stays in slot 6 instead of swapping to smg or sword!
    const judgeAmmo = h.weapons.ammo('judge');
    judgeAmmo.mag = 0;
    judgeAmmo.reserve = 0;
    h.justPressed.add('fire');
    h.held.add('fire');
    h.stepFrame(veh);
    h.held.delete('fire');
    for (let i = 0; i < 30; i++) h.stepFrame(veh);
    expect(WEAPONS[h.weapons.current].slot).toBe(6);

    // Pressing F (melee) switches cleanly to seat 1 (passenger) without kicking!
    h.justPressed.add('melee');
    h.stepFrame(veh);
    expect(veh.seatIndex).toBe(1);
    expect(h.weapons.allowedSlot).toBeNull();
    veh.dispose();
  });
});
