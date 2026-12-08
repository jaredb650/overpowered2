/**
 * Stage 3E — Weapons Team unit & behavior test suite.
 *
 * Proves:
 * 1. Setup completes in exact 4.0 s and aborts cleanly if interrupted or crew killed/broken.
 * 2. Deployment spot selection finds a clear firing lane >= 25 m on BOTH real Kill House and real Office maps.
 * 3. Map-wide cap of 3 emplaced Weapons Team guns (`gunsOnMap: 3`) evicts oldest unmanned gun cleanly.
 * 4. Killing gunner promotes loader; killing both crew leaves gun intact for player to man with `E`,
 *    clearing `gunUp` and setting `playerHasGun`.
 * 5. Front ballistic shield blocks frontal shots while flanking (side/rear) hits the crew cleanly (real Rapier physics).
 * 6. Steady fire from the deployed Mount I gun severs the attack helicopter's tail within 6–10 s (`tailOffMin..tailOffMax`).
 * 7. Rounds 1–10 untouched, never parachutes (`ways: ['gate', 'rope']`), clean pool reuse, and staged voice lines valid.
 */
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { CG, type Ctx } from '../../../../core/contracts';
import type { EnemyId } from '../../../../core/gameplay';
import { Physics } from '../../../../physics/Physics';
import { ModelMaterials } from '../../../../progression/modelkit';
import { Emplacements, MOUNT_LEVELS } from '../../../../vehicles/emplacement';
import type { SeatRig } from '../../../../vehicles/seat';
import { bulletDamage } from '../../../vehicles/armour';
import { VEHICLES } from '../../../vehicles/data';
import type { Enemy } from '../../../Enemy';
import type { Outpost } from '../../index';
import type { Soldier } from '../../soldier';
import { TROOPS, overtimeRound } from '../plan';
import { TroopLedger, isBuilt } from '../troops';
import {
  WEAPONS_TEAM_GUNS_ON_MAP,
  WEAPONS_TEAM_LANE_MIN,
  WEAPONS_TEAM_PITCH_MAX,
  WEAPONS_TEAM_SETUP_SECONDS,
  WEAPONS_TEAM_TAIL_OFF_MAX,
  WEAPONS_TEAM_TAIL_OFF_MIN,
  WeaponsTeamSystem,
  dressWeaponsTeamMember,
  isDeploymentSpotClear,
  measureLaneLength,
  registerWeaponsTeamTroop,
  selectDeploymentSpot,
  type DeploymentSpot,
} from './weaponsTeam';

interface HarnessOpts {
  physics?: Physics;
}

function makeHarness(opts: HarnessOpts = {}) {
  let now = 0;
  let nextHandle = 100;
  const listeners = new Map<string, ((e: unknown) => void)[]>();
  const facts: { fact: string; on: boolean }[] = [];
  const troopEvents: { troop: string; id: number; state: string }[] = [];
  const commsLines: { text: string; radio: boolean }[] = [];
  const commsCuts: { speaker: string; at: number }[] = [];
  const scene = new THREE.Scene();

  let interactPressed = false;
  let seatOccupied = false;

  const mockPhysics = opts.physics ?? ({
    addStaticBox: (pos: THREE.Vector3, half: THREE.Vector3) => {
      const handle = nextHandle++;
      const p = pos.clone();
      const h = half.clone();
      return {
        handle,
        setTranslation: (v: THREE.Vector3) => p.copy(v),
        setRotation: () => {},
        setHalfExtents: (v: THREE.Vector3) => h.copy(v),
      };
    },
    // Flat floor at y = 0, completely open 60 m+ horizontal lanes everywhere.
    raycast: (origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number) => {
      if (dir.y < -0.5 && origin.y >= 0) {
        const d = origin.y / -dir.y;
        if (d <= maxDist) {
          return { distance: d, point: new THREE.Vector3(origin.x, 0, origin.z), normal: new THREE.Vector3(0, 1, 0) };
        }
      }
      return null;
    },
    raycastInto: () => false,
    world: {
      removeCollider: vi.fn(),
    },
  } as unknown as Physics);

  const ctx = {
    time: { get elapsed() { return now; }, dt: 0.016 },
    render: {
      scene,
      materials: { patch: <T>(m: T) => m },
      lights: { flash: vi.fn() },
    },
    physics: mockPhysics,
    world: {
      nav: {
        groundHeight: () => 0,
        nearest: (p: THREE.Vector3, _r: number, out: THREE.Vector3) => { out.set(p.x, 0, p.z); return true; },
      },
    },
    player: {
      position: new THREE.Vector3(0, 0, -28),
      eye: new THREE.Vector3(0, 1.6, -28),
      velocity: new THREE.Vector3(),
      alive: true,
      parked: false,
      sensitivity: 1,
      lookScale: 1,
      invertY: false,
      park: vi.fn(),
      unpark: vi.fn(),
      teleport: vi.fn(),
    },
    input: {
      pressed: (k: string) => k === 'interact' && interactPressed,
      isDown: () => false,
      frameLook: { x: 0, y: 0 },
      consumeLook: () => ({ dx: 0, dy: 0 }),
      labelFor: () => 'E',
    },
    audio: {
      play: vi.fn(),
      startLoop: vi.fn(() => ({ alive: true, setVolume: vi.fn(), setPitch: vi.fn(), setPosition: vi.fn(), stop: vi.fn() })),
    },
    fx: {
      explosion: vi.fn(),
      chips: vi.fn(),
      embers: vi.fn(),
      sparks: vi.fn(),
      smoke: vi.fn(),
      muzzleFlash: vi.fn(),
      tracer: vi.fn(),
      shellCasing: vi.fn(),
    },
    hud: {
      hitMarker: vi.fn(),
      feed: vi.fn(),
      seat: vi.fn(),
      follow: () => () => {},
    },
    camera: {
      addTrauma: vi.fn(),
      kick: vi.fn(),
      lock: vi.fn(),
      unlock: vi.fn(),
      snap: vi.fn(),
      setFov: vi.fn(),
      setSeat: vi.fn(),
      syncSeat: vi.fn(),
      setZoom: vi.fn(),
      camera: new THREE.PerspectiveCamera(),
    },
    events: {
      on: (type: string, fn: (e: unknown) => void) => {
        const list = listeners.get(type) ?? [];
        list.push(fn);
        listeners.set(type, list);
        return () => {};
      },
      emit: (type: string, payload: unknown) => {
        if (type === 'overtime:fact') facts.push(payload as { fact: string; on: boolean });
        if (type === 'overtime:troop') troopEvents.push(payload as { troop: string; id: number; state: string });
        if (type === 'comms:line') commsLines.push(payload as { text: string; radio: boolean });
        if (type === 'comms:cut') commsCuts.push(payload as { speaker: string; at: number });
        for (const fn of listeners.get(type) ?? []) fn(payload);
      },
    },
    enemies: {
      vehicles: {
        addExtra: vi.fn(),
        removeExtra: vi.fn(),
      },
      applyDamage: vi.fn(),
    },
    combat: { fireRay: vi.fn() },
    allies: { allies: [], focusDistance: Infinity },
    progression: {} as Record<string, unknown>,
  } as unknown as Ctx;

  let currentSeat: unknown = null;
  const rig = {
    get seat() { return currentSeat; },
    set seat(v: unknown) { currentSeat = v; seatOccupied = v !== null; },
    get occupied() { return seatOccupied; },
    hud: { open: vi.fn(), close: vi.fn(), update: vi.fn() },
    shell: { show: vi.fn(), hide: vi.fn() },
    holdGrade: vi.fn(),
    releaseGrade: vi.fn(),
  } as unknown as SeatRig;

  const materials = new ModelMaterials(ctx);
  const emplacements = new Emplacements(ctx, materials, rig, () => {});
  (ctx.progression as unknown as { callInsManager: { emplacements: Emplacements } }).callInsManager = { emplacements };

  const outpost = {
    w: {
      ctx,
      get now() { return now; },
    },
  } as unknown as Outpost;

  const system = new WeaponsTeamSystem(outpost);

  let nextUid = 1;
  function makeSoldier(pos: THREE.Vector3, squadId = 1, callsign = 'Bravo-1'): Soldier & { fighting: boolean } {
    const props: { bone: number; obj: THREE.Object3D; clean: boolean }[] = [];
    const disarmed = { value: false };
    const e = {
      uid: nextUid++,
      alive: true,
      position: pos.clone(),
      yaw: 0,
      mode: 'hold',
      face: 'lock',
      pace: 1,
      moveTarget: pos.clone(),
      behaviours: [],
      char: {
        attachProp: (bone: number, obj: THREE.Object3D, clean = false) => {
          props.push({ bone, obj, clean });
          const dummyBone = new THREE.Group();
          dummyBone.add(obj);
        },
        anim: {
          disarm: () => { disarmed.value = true; },
          rearm: () => { disarmed.value = false; },
        },
      },
      _props: props,
      _disarmed: disarmed,
    } as unknown as Enemy & { _props: typeof props; _disarmed: typeof disarmed };

    const s = {
      e,
      squad: { id: squadId, name: `Squad ${squadId}` },
      callsign,
      fighting: true,
      surrendered: false,
    } as unknown as Soldier & { fighting: boolean };
    return s;
  }

  function step(dt: number, steps = 1) {
    for (let i = 0; i < steps; i++) {
      now += dt;
      emplacements.update(dt, true);
      system.update(dt);
    }
  }

  return {
    ctx,
    emplacements,
    system,
    facts,
    troopEvents,
    commsLines,
    commsCuts,
    makeSoldier,
    step,
    setInteract(on: boolean) { interactPressed = on; },
    setNow(t: number) { now = t; },
    getNow() { return now; },
  };
}

describe('Stage 3E — Weapons Team', () => {
  it('completes tripod setup in exact 4.0 s and never finishes early', () => {
    const h = makeHarness();
    const spot: DeploymentSpot = { pos: new THREE.Vector3(0, 0, 0), yaw: 0, laneLength: 35 };
    const gunner = h.makeSoldier(new THREE.Vector3(0, 0, 0.2), 1, 'Hammer-1');
    const loader = h.makeSoldier(new THREE.Vector3(0.6, 0, 0.2), 1, 'Hammer-2');

    h.system.enlist(gunner, spot);
    h.system.enlist(loader, spot);

    // First tick transitions from moving -> setting_up (setupElapsed = 0).
    h.step(0.1);
    expect(h.system.guns.length).toBe(0);
    expect(h.system.gunUp).toBe(false);

    // Advance 3.9 s total inside setup (just shy of 4.0 s).
    h.step(0.1, 39);
    expect(h.system.guns.length).toBe(0);
    expect(h.emplacements.all.length).toBe(0);
    expect(h.system.gunUp).toBe(false);

    // Final 0.1 s crosses 4.0 s -> deploys the tripod gun, puts gunner on it, flips gunUp = true.
    h.step(0.1);
    expect(WEAPONS_TEAM_SETUP_SECONDS).toBe(4);
    expect(h.system.guns.length).toBe(1);
    expect(h.emplacements.all.length).toBe(1);
    expect(h.system.gunUp).toBe(true);
    expect(h.system.playerHasGun).toBe(false);
    expect(h.system.guns[0]!.gun.occupant).toBe(gunner.e);
    expect(h.system.guns[0]!.gun.hostile).toBe(true);
    expect(h.system.guns[0]!.gun.spec.pitchMax).toBe(WEAPONS_TEAM_PITCH_MAX);
    expect(h.facts).toContainEqual({ fact: 'gunUp', on: true });
    // Both crewmen emitted arrived events for OvertimeNet pairing.
    expect(h.troopEvents.filter(e => e.troop === 'weaponsTeam' && e.state === 'arrived').length).toBe(2);
  });

  it('gives the gun up when a wall keeps the Garrison crew from getting to its place, however it shuffles', () => {
    const h = makeHarness();
    const spot: DeploymentSpot = { pos: new THREE.Vector3(0, 0, -20), yaw: 0, laneLength: 35 };
    const gunner = h.makeSoldier(new THREE.Vector3(0, 0, 0), 1);
    const loader = h.makeSoldier(new THREE.Vector3(0.6, 0, 0), 1);
    h.system.enlist(gunner, spot);
    h.system.enlist(loader, spot);
    // Every fresh lane it is offered lies beyond the same wall.
    (h.system as unknown as { pickSpotFor: () => DeploymentSpot }).pickSpotFor = () => spot;
    const team = (): { state: string } => (h.system as unknown as { teams: { state: string }[] }).teams[0]!;
    // Sliding to and fro along the wall: it moves well over 0.6 m and gets no nearer.
    const shuffle = (seconds: number): void => {
      for (let t = 0; t < seconds * 10; t++) {
        const x = (Math.floor(t / 10) % 2) * 1.4;
        gunner.e.position.x = x;
        loader.e.position.x = x + 0.6;
        h.step(0.1);
      }
    };
    shuffle(7);
    expect(team().state).toBe('moving');
    shuffle(14);
    expect(team().state).toBe('aborted');
    expect(h.system.guns.length).toBe(0);
  });

  it('aborts setup cleanly and places no gun if gunner or loader is killed or breaks before 4.0 s', () => {
    // Case A: Gunner killed at 2.5 s into setup.
    const hA = makeHarness();
    const spot: DeploymentSpot = { pos: new THREE.Vector3(0, 0, 0), yaw: 0, laneLength: 32 };
    const gA = hA.makeSoldier(new THREE.Vector3(0, 0, 0.2), 1);
    const lA = hA.makeSoldier(new THREE.Vector3(0.5, 0, 0.2), 1);
    hA.system.enlist(gA, spot);
    hA.system.enlist(lA, spot);
    hA.step(0.1); // enters setting_up
    hA.step(0.1, 25); // 2.5 s elapsed
    expect(hA.system.guns.length).toBe(0);

    gA.e.alive = false;
    gA.fighting = false;
    hA.system.onHit(gA, true);
    hA.step(0.5, 10); // 5 more seconds
    expect(hA.system.guns.length).toBe(0);
    expect(hA.emplacements.all.length).toBe(0);
    expect(hA.system.gunUp).toBe(false);

    // Case B: Loader killed at 3.2 s into setup.
    const hB = makeHarness();
    const gB = hB.makeSoldier(new THREE.Vector3(0, 0, 0.2), 2);
    const lB = hB.makeSoldier(new THREE.Vector3(0.5, 0, 0.2), 2);
    hB.system.enlist(gB, spot);
    hB.system.enlist(lB, spot);
    hB.step(0.1);
    hB.step(0.1, 32);
    lB.e.alive = false;
    lB.fighting = false;
    hB.system.onHit(lB, true);
    hB.step(0.5, 10);
    expect(hB.system.guns.length).toBe(0);
    expect(hB.system.gunUp).toBe(false);

    // Case C: Crew breaks nerve (fleeing -> fighting = false) at 1.5 s into setup.
    const hC = makeHarness();
    const gC = hC.makeSoldier(new THREE.Vector3(0, 0, 0.2), 3);
    const lC = hC.makeSoldier(new THREE.Vector3(0.5, 0, 0.2), 3);
    hC.system.enlist(gC, spot);
    hC.system.enlist(lC, spot);
    hC.step(0.1);
    hC.step(0.1, 15);
    gC.fighting = false;
    hC.step(0.5, 10);
    expect(hC.system.guns.length).toBe(0);
    expect(hC.system.gunUp).toBe(false);
  });

  it('enforces the max 3 guns on map cap by evicting the oldest unmanned gun', () => {
    const h = makeHarness();
    expect(WEAPONS_TEAM_GUNS_ON_MAP).toBe(3);

    const deployTeamAt = (x: number, squadId: number) => {
      const spot: DeploymentSpot = { pos: new THREE.Vector3(x, 0, 0), yaw: 0, laneLength: 35 };
      const g = h.makeSoldier(new THREE.Vector3(x, 0, 0.2), squadId);
      const l = h.makeSoldier(new THREE.Vector3(x + 0.5, 0, 0.2), squadId);
      h.system.enlist(g, spot);
      h.system.enlist(l, spot);
      h.step(0.1); // enter setting_up
      h.step(0.5, 8); // 4.0 s -> deploy
      return { g, l, gun: h.system.guns[h.system.guns.length - 1]!.gun };
    };

    const t1 = deployTeamAt(-20, 1);
    const t2 = deployTeamAt(0, 2);
    const t3 = deployTeamAt(20, 3);
    expect(h.system.guns.length).toBe(3);
    expect(h.emplacements.all.length).toBe(3);

    // Abandon gun #1 so it is the oldest unmanned gun when team #4 deploys.
    t1.g.e.alive = false;
    t1.g.fighting = false;
    t1.l.e.alive = false;
    t1.l.fighting = false;
    h.system.onHit(t1.g, true);
    h.system.onHit(t1.l, true);
    h.step(0.1);
    expect(t1.gun.occupant).toBeNull();

    // Deploy 4th team -> total guns remains capped at 3 and gun #1 was evicted.
    const t4 = deployTeamAt(40, 4);
    expect(h.system.guns.length).toBe(3);
    expect(h.emplacements.all.length).toBe(3);
    expect(t1.gun.destroyed).toBe(true);
    expect(h.emplacements.all).not.toContain(t1.gun);
    expect(h.emplacements.all).toContain(t2.gun);
    expect(h.emplacements.all).toContain(t3.gun);
    expect(h.emplacements.all).toContain(t4.gun);
  });

  it('promotes loader on gunner death, leaves gun usable by player with E when both die, and toggles gunUp / playerHasGun', () => {
    const h = makeHarness();
    const spot: DeploymentSpot = { pos: new THREE.Vector3(0, 0, 0), yaw: 0, laneLength: 35 };
    const gunner = h.makeSoldier(new THREE.Vector3(0, 0, 0.2), 1);
    const loader = h.makeSoldier(new THREE.Vector3(0.5, 0, 0.2), 1);

    h.system.enlist(gunner, spot);
    h.system.enlist(loader, spot);
    h.step(0.1);
    h.step(0.5, 8);

    const gun = h.system.guns[0]!.gun;
    expect(gun.occupant).toBe(gunner.e);
    expect(h.system.gunUp).toBe(true);
    expect(h.system.playerHasGun).toBe(false);

    // Kill Gunner -> Loader moves to standAt and takes over the gun; gunUp stays true.
    gunner.e.alive = false;
    gunner.fighting = false;
    h.system.onHit(gunner, true);
    loader.e.position.copy(gun.standAt);
    h.step(0.1);
    expect(gun.occupant).toBe(loader.e);
    expect(gun.hostile).toBe(true);
    expect(h.system.gunUp).toBe(true);

    // Kill Loader too -> Gun remains intact and unoccupied, gunUp clears to false.
    loader.e.alive = false;
    loader.fighting = false;
    h.system.onHit(loader, true);
    h.step(0.1);
    expect(gun.destroyed).toBe(false);
    expect(gun.occupant).toBeNull();
    expect(gun.hostile).toBe(false);
    expect(h.system.gunUp).toBe(false);
    expect(h.system.playerHasGun).toBe(false);
    expect(h.facts).toContainEqual({ fact: 'gunUp', on: false });

    // Player walks up to gun.standAt and presses E -> mans the gun, sets playerHasGun = true!
    h.ctx.player.position.copy(gun.standAt);
    h.setInteract(true);
    h.step(0.016);
    h.setInteract(false);
    expect(gun.occupant).toBe('player');
    expect(h.system.playerHasGun).toBe(true);
    expect(h.system.gunUp).toBe(false);
    expect(h.facts).toContainEqual({ fact: 'playerHasGun', on: true });

    // Player presses E again to dismount -> seat leaves on press frame, Emplacement clears occupant on next frame.
    h.setInteract(true);
    h.step(0.016);
    h.setInteract(false);
    h.step(0.016);
    expect(gun.occupant).toBeNull();
    expect(h.system.playerHasGun).toBe(false);
    expect(h.facts).toContainEqual({ fact: 'playerHasGun', on: false });
  });

  it('blocks frontal fire with the ballistic shield while flanking hits crew/gun cleanly (real Rapier physics)', async () => {
    const physics = await Physics.create();
    // Solid floor slab at y = 0.
    physics.addStaticBox(new THREE.Vector3(0, -0.5, 0), new THREE.Vector3(40, 0.5, 40), null, 'concrete');
    (physics as unknown as { flushQueries(): void }).flushQueries();

    const h = makeHarness({ physics });
    const spot: DeploymentSpot = { pos: new THREE.Vector3(0, 0, 0), yaw: 0, laneLength: 35 };
    const gunner = h.makeSoldier(new THREE.Vector3(0, 0, 0.2), 1);
    const loader = h.makeSoldier(new THREE.Vector3(0.5, 0, 0.2), 1);
    h.system.enlist(gunner, spot);
    h.system.enlist(loader, spot);
    h.step(0.1);
    h.step(0.5, 8);
    (physics as unknown as { flushQueries(): void }).flushQueries();

    const gun = h.system.guns[0]!.gun;
    const shieldCollider = gun.colliderFor('shield');
    // Gun faces -Z (yaw = 0); Mount I shield spans y in [0.60, 1.28] at z = -0.45, gunner stands behind at z = +0.95.
    const gunnerTorso = new THREE.Vector3(gun.standAt.x, 1.05, gun.standAt.z);

    // 1. Frontal shot straight from -Z (in front of shield) aimed at gunner's torso.
    const frontOrigin = new THREE.Vector3(0, 1.05, -12);
    const frontDir = gunnerTorso.clone().sub(frontOrigin).normalize();
    const distToGunner = frontOrigin.distanceTo(gunnerTorso);
    const frontHit = physics.raycast(frontOrigin, frontDir, distToGunner, CG.World);
    expect(frontHit).not.toBeNull();
    expect(frontHit!.collider).not.toBeNull();
    expect(frontHit!.collider!.handle).toBe(shieldCollider.handle);
    expect(frontHit!.distance).toBeLessThan(distToGunner - 1.0);
    // Vehicle/ExtraTarget routing intercepts the shot on the shield so it does not pass through to the gunner.
    const hpBefore = gun.hp;
    const absorbed = h.emplacements.shot(frontHit!.collider!, frontHit!.point, 25, 'rifle');
    expect(absorbed).toBe(true);
    expect(gun.hp).toBeLessThan(hpBefore);

    // 2. Side flank shot from +X aimed straight at gunner's torso at standAt (z = +0.95): completely clear of shield!
    const sideOrigin = new THREE.Vector3(10, 1.05, gun.standAt.z);
    const sideDir = gunnerTorso.clone().sub(sideOrigin).normalize();
    const sideHit = physics.raycast(sideOrigin, sideDir, sideOrigin.distanceTo(gunnerTorso), CG.World);
    expect(sideHit).toBeNull();

    // 3. Rear flank shot from +Z aimed straight at gunner's torso: completely clear of shield!
    const rearOrigin = new THREE.Vector3(0, 1.05, 10);
    const rearDir = gunnerTorso.clone().sub(rearOrigin).normalize();
    const rearHit = physics.raycast(rearOrigin, rearDir, rearOrigin.distanceTo(gunnerTorso), CG.World);
    expect(rearHit).toBeNull();
  });

  it('severs the attack helicopter tail within 6–10 s of steady fire without damaging heavy armour hull', () => {
    const mount = MOUNT_LEVELS[0]!;
    const chopper = VEHICLES.chopper;
    const tailPart = chopper.parts.find(p => p.id === 'tail')!;
    const bodyPart = chopper.parts.find(p => p.id === 'body')!;
    const tankHull = VEHICLES.tank.parts[0]!;
    expect(tailPart).toBeDefined();

    // Verify per-round damage against chopper tail vs armoured bodies.
    const dmgPerRound = bulletDamage(chopper, tailPart, mount.damage, 'emplacement');
    expect(dmgPerRound).toBeGreaterThan(0);
    expect(bulletDamage(chopper, bodyPart, mount.damage, 'emplacement')).toBe(0);
    expect(bulletDamage(VEHICLES.tank, tankHull, mount.damage, 'emplacement')).toBe(0);

    // Simulate steady continuous fire at Mount I's exact fire rate & heat budget.
    let tailHp = tailPart.pool!;
    let heat = 0;
    let overheated = false;
    let elapsed = 0;
    let rounds = 0;
    const dt = 1 / mount.roundsPerSecond;
    while (tailHp > 0 && elapsed < 20) {
      rounds++;
      elapsed = rounds * dt;
      tailHp -= dmgPerRound;
      heat += mount.heatPerShot;
      if (heat >= 1 && tailHp > 0) overheated = true;
    }

    expect(overheated).toBe(false);
    expect(elapsed).toBeGreaterThanOrEqual(WEAPONS_TEAM_TAIL_OFF_MIN);
    expect(elapsed).toBeLessThanOrEqual(WEAPONS_TEAM_TAIL_OFF_MAX);

    // Confirm pitchMax (0.95 rad ~ 54.4 deg) easily elevates to a hovering chopper 22 m up at 24 m range.
    const requiredPitch = Math.atan2(22 - 1.28, 24);
    expect(WEAPONS_TEAM_PITCH_MAX).toBeGreaterThan(requiredPitch);
  });

  it('rejects cramped spaces (< 25 m lane) and finds >= 25 m lanes on both real Kill House and real Office maps', async () => {
    // 1. Cramped synthetic 11x11 m enclosed room (no exterior floor overhang): selectDeploymentSpot must return null.
    const cramped = await Physics.create();
    cramped.addStaticBox(new THREE.Vector3(0, -0.5, 0), new THREE.Vector3(5.5, 0.5, 5.5), null, 'concrete');
    cramped.addStaticBox(new THREE.Vector3(0, 2, -6), new THREE.Vector3(6.5, 2, 0.5), null, 'concrete');
    cramped.addStaticBox(new THREE.Vector3(0, 2, 6), new THREE.Vector3(6.5, 2, 0.5), null, 'concrete');
    cramped.addStaticBox(new THREE.Vector3(-6, 2, 0), new THREE.Vector3(0.5, 2, 6.5), null, 'concrete');
    cramped.addStaticBox(new THREE.Vector3(6, 2, 0), new THREE.Vector3(0.5, 2, 6.5), null, 'concrete');
    (cramped as unknown as { flushQueries(): void }).flushQueries();

    const none = selectDeploymentSpot(cramped, {
      laneMin: WEAPONS_TEAM_LANE_MIN,
      anchor: new THREE.Vector3(0, 0, 0),
      scanRadius: 6,
      scanStep: 2,
    });
    expect(none).toBeNull();

    // 2. Real Kill House map.
    vi.resetModules();
    const { buildMarkWorld: buildKillhouseWorld } = await import('../../../../world/map/overtimeMarks.testkit');
    const kh = await buildKillhouseWorld('killhouse');
    const khSpot = selectDeploymentSpot(kh.physics, {
      laneMin: WEAPONS_TEAM_LANE_MIN,
      anchor: new THREE.Vector3(0, 0, -20),
      threat: new THREE.Vector3(0, 0, 0),
      nav: kh.world.nav,
    });
    expect(khSpot).not.toBeNull();
    expect(khSpot!.laneLength).toBeGreaterThanOrEqual(WEAPONS_TEAM_LANE_MIN);
    expect(measureLaneLength(khSpot!.pos, khSpot!.yaw, kh.physics)).toBeGreaterThanOrEqual(WEAPONS_TEAM_LANE_MIN);
    expect(isDeploymentSpotClear(khSpot!.pos, khSpot!.yaw, kh.physics)).toBe(true);

    // 3. Real Office map.
    vi.resetModules();
    const { buildMarkWorld: buildOfficeWorld } = await import('../../../../world/map/overtimeMarks.testkit');
    const off = await buildOfficeWorld('office');
    const offSpot = selectDeploymentSpot(off.physics, {
      laneMin: WEAPONS_TEAM_LANE_MIN,
      anchor: new THREE.Vector3(0, 0, 35),
      threat: new THREE.Vector3(0, 0, 0),
      nav: off.world.nav,
    });
    expect(offSpot).not.toBeNull();
    expect(offSpot!.laneLength).toBeGreaterThanOrEqual(WEAPONS_TEAM_LANE_MIN);
    expect(measureLaneLength(offSpot!.pos, offSpot!.yaw, off.physics)).toBeGreaterThanOrEqual(WEAPONS_TEAM_LANE_MIN);
    expect(isDeploymentSpotClear(offSpot!.pos, offSpot!.yaw, off.physics)).toBe(true);
  }, 30_000);

  it('keeps rounds 1–10 untouched, restricts arrival to gate/rope (never parachute), and supports clean pool reuse', () => {
    registerWeaponsTeamTroop();
    expect(isBuilt('weaponsTeam')).toBe(true);
    expect(TROOPS.weaponsTeam.from).toBe(15);
    expect(TROOPS.weaponsTeam.men).toBe(2);

    const ledger = new TroopLedger();
    const squadMembers: EnemyId[] = ['trooper', 'trooper', 'trooper', 'trooper'];

    // Rounds 1–10: not Overtime rounds at all; ledger has no round active and seats nothing.
    for (let round = 1; round <= 10; round++) {
      expect(() => overtimeRound(round)).toThrow(RangeError);
      expect(ledger.seat({ way: 'gate', members: squadMembers })).toBeNull();
      expect(ledger.seat({ way: 'rope', members: squadMembers })).toBeNull();
    }

    // Overtime rounds 11–14: before weaponsTeam.from (15), never scheduled or seated.
    for (let round = 11; round <= 14; round++) {
      const r = overtimeRound(round);
      expect(r.troops.some(t => t.troop === 'weaponsTeam')).toBe(false);
      ledger.begin(r);
      expect(ledger.seat({ way: 'gate', members: squadMembers })).not.toBe('weaponsTeam');
      expect(ledger.seat({ way: 'rope', members: squadMembers })).not.toBe('weaponsTeam');
      expect(ledger.seat({ way: 'parachute', members: squadMembers })).not.toBe('weaponsTeam');
    }

    // Round 15: Weapons Team enters the roster (1 team/round, 2 men, gate/rope ONLY, NEVER parachute).
    const r15 = overtimeRound(15);
    const wtOpen = r15.troops.find(t => t.troop === 'weaponsTeam');
    expect(wtOpen).toBeDefined();
    expect(wtOpen!.perRound).toBe(1);
    expect(wtOpen!.alive).toBe(1);

    // Isolate weaponsTeam in r15 ledger check to prove way-filtering & perRound cap deterministically.
    const r15WtOnly = { ...r15, troops: [wtOpen!] };
    ledger.begin(r15WtOnly);
    expect(ledger.seat({ way: 'parachute', members: squadMembers })).toBeNull();
    expect(ledger.seat({ way: 'gate', members: squadMembers })).toBe('weaponsTeam');
    // Rationing: 1 team per round at round 15 -> second squad same round gets none.
    expect(ledger.seat({ way: 'gate', members: squadMembers })).toBeNull();

    // Rope arrival also allowed.
    ledger.begin(r15WtOnly);
    expect(ledger.seat({ way: 'rope', members: squadMembers })).toBe('weaponsTeam');

    // Pool reuse check: props attach with cleanOnReset = true and detached/reused UID does not leak.
    const h = makeHarness();
    const s = h.makeSoldier(new THREE.Vector3(0, 0, 0), 10);
    const visuals = dressWeaponsTeamMember(s.e, 'gunner', h.ctx, true);
    expect(visuals.carriedGroup.visible).toBe(true);
    const props = (s.e as unknown as { _props: { clean: boolean }[] })._props;
    expect(props.length).toBeGreaterThanOrEqual(3);
    expect(props.every(p => p.clean)).toBe(true);

    // Simulate pool recycling: detach + increment uid -> system ignores old record cleanly.
    h.system.enlist(s, { pos: new THREE.Vector3(0, 0, 0), yaw: 0, laneLength: 30 });
    h.system.onDetach(s);
    s.e.uid = 9999;
    h.step(0.1);
    expect(h.system.guns.length).toBe(0);
  });

  it('ships complete staged dialogue lines JSON for Stage 3W Net Writer', () => {
    const file = path.resolve(process.cwd(), 'tools/voice/ot-3e-weapons-team-lines.json');
    const raw = fs.readFileSync(file, 'utf8');
    const lines = JSON.parse(raw) as Array<{
      id: string;
      layer: string;
      text: string;
      exchange_id?: string;
      voice?: string;
      unit?: string | null;
    }>;

    const crewLines = lines.filter(l => l.layer === 'crew_banter');
    const squadLines = lines.filter(l => l.layer === 'squad_reaction');
    const exchangeIds = new Set(lines.filter(l => l.layer === 'command_exchange').map(l => l.exchange_id));
    const cutoffLines = lines.filter(l => l.layer === 'crew_cutoff');

    expect(crewLines.length).toBeGreaterThanOrEqual(12);
    expect(squadLines.length).toBeGreaterThanOrEqual(8);
    expect(exchangeIds.size).toBeGreaterThanOrEqual(4);
    expect(cutoffLines.length).toBeGreaterThanOrEqual(1);

    // Signature lines from design spec present.
    const texts = new Set(lines.map(l => l.text));
    expect(texts.has('Left leg. Your other left.')).toBe(true);
    expect(texts.has('It was level when I put it down.')).toBe(true);
    expect(texts.has("Gun's up! Stay out of its lane!")).toBe(true);
    expect(texts.has("He's got our gun. Why has he got our gun?")).toBe(true);
    // Unique IDs.
    expect(new Set(lines.map(l => l.id)).size).toBe(lines.length);
  });
});
