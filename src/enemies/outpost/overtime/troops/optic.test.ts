import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { Ctx, PhysicsSystem, RayHit } from '../../../../core/contracts';
import type { WeaponId } from '../../../../core/gameplay';
import type { Enemy } from '../../../Enemy';
import type { Outpost } from '../../index';
import { Intel } from '../../perception';
import type { Soldier } from '../../soldier';
import { composeOvertimeRound } from '../compose';
import { overtimeRound, TROOPS } from '../plan';
import { isBuilt, TroopLedger } from '../troops';
import { mulberry32 } from '../../../../core/math';
import {
  buildOpticVisuals,
  canOpticSee,
  formatOpticCommentary,
  isEyeGlowVisible,
  observePlayer,
  OPTIC_EYE_SHOWS_TO,
  OPTIC_MAX_FIX_AGE,
  OPTIC_MAX_FIX_ERROR,
  OPTIC_RESTORE_WITHIN,
  OPTIC_WALLS_SEEN,
  OpticSystem,
  registerOpticTroop,
  syncOpticGlow,
  type ObserveInput,
} from './optic';

// -------------------------------------------------------------------------------------------------
// Helpers for deterministic unit/behavior harnesses
// -------------------------------------------------------------------------------------------------

interface WallSlab {
  /** X interval [xMin, xMax] of a vertical wall perpendicular to the X axis. */
  xMin: number;
  xMax: number;
}

/**
 * Physics raycast mock simulating Rapier solid box colliders along the X axis:
 * - Starting inside a slab returns `distance: 0` (exactly like Rapier `castRay` with `solid: true`).
 * - Hitting the front face of a slab returns distance to entry face and outward normal.
 */
function makeWallPhysics(slabs: readonly WallSlab[]): Pick<PhysicsSystem, 'raycast'> {
  return {
    raycast(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number): RayHit | null {
      const dx = dir.x;
      // Check if starting inside any solid slab.
      for (const s of slabs) {
        if (origin.x >= s.xMin && origin.x <= s.xMax) {
          return {
            point: origin.clone(),
            normal: new THREE.Vector3(dx >= 0 ? -1 : 1, 0, 0),
            distance: 0,
            surface: 'concrete',
            collider: null as unknown as RayHit['collider'],
          };
        }
      }
      if (Math.abs(dx) < 1e-6) return null;
      let bestDist = Infinity;
      let bestNormalX = 0;
      for (const s of slabs) {
        const entryX = dx > 0 ? s.xMin : s.xMax;
        const t = (entryX - origin.x) / dx;
        if (t >= 0 && t <= maxDist && t < bestDist) {
          bestDist = t;
          bestNormalX = dx > 0 ? -1 : 1;
        }
      }
      if (!Number.isFinite(bestDist)) return null;
      return {
        point: origin.clone().addScaledVector(dir, bestDist),
        normal: new THREE.Vector3(bestNormalX, 0, 0),
        distance: bestDist,
        surface: 'concrete',
        collider: null as unknown as RayHit['collider'],
      };
    },
  };
}

function makeHarness(slabs: readonly WallSlab[]) {
  const physics = makeWallPhysics(slabs);
  const eventsLog: Array<{ type: string; payload: unknown }> = [];
  const playerPos = new THREE.Vector3(12, 0, 0);
  const playerChest = new THREE.Vector3(12, 1.15, 0);
  const playerEye = new THREE.Vector3(12, 1.65, 0);
  const playerForward = new THREE.Vector3(0, 0, 1);

  const player = {
    position: playerPos,
    eye: playerEye,
    forward: playerForward,
    speed: 0,
    health: 100,
    maxHealth: 100,
    state: 'ground',
    crouched: false,
    sliding: false,
    wallRunning: false,
    dashing: false,
    grounded: true,
    vaulting: false,
    alive: true,
  };

  const weapons = {
    current: 'shotgun' as WeaponId,
    reloading: false,
  };

  let currentZone: string | null = 'RECORDS';
  const cameraPos = new THREE.Vector3(12, 1.65, 0);

  const ctx = {
    physics,
    player,
    weapons,
    render: { camera: { position: cameraPos } },
    world: {
      zoneAt: () => (currentZone ? { id: currentZone.toLowerCase(), name: currentZone, bounds: new THREE.Box3() } : null),
    },
    events: {
      emit(type: string, payload: unknown) {
        eventsLog.push({ type, payload });
      },
    },
  } as unknown as Ctx;

  const intel = new Intel(physics as unknown as PhysicsSystem);
  const squads = [
    {
      name: 'Alpha',
      knownAt: -Infinity,
      threat: new THREE.Vector3(),
      adopt: vi.fn(function (this: { knownAt: number; threat: THREE.Vector3 }, pos: THREE.Vector3, now: number) {
        this.threat.copy(pos);
        this.knownAt = now;
      }),
    },
    {
      name: 'Bravo',
      knownAt: -Infinity,
      threat: new THREE.Vector3(),
      adopt: vi.fn(function (this: { knownAt: number; threat: THREE.Vector3 }, pos: THREE.Vector3, now: number) {
        this.threat.copy(pos);
        this.knownAt = now;
      }),
    },
  ];

  const worldState = {
    ctx,
    now: 0,
    player: {
      alive: true,
      position: playerPos,
      chest: playerChest,
      eye: playerEye,
    },
  };

  const outpost = {
    w: worldState,
    intel,
    squads,
  } as unknown as Outpost;

  const opticSys = new OpticSystem(outpost);

  const makeSoldier = (uid: number, pos: THREE.Vector3): Soldier => {
    const headBone = new THREE.Bone();
    headBone.position.set(pos.x, pos.y + 1.5, pos.z);
    headBone.updateMatrixWorld(true);
    const chestBone = new THREE.Bone();
    chestBone.position.set(pos.x, pos.y + 1.15, pos.z);
    chestBone.updateMatrixWorld(true);

    const bones: THREE.Bone[] = [];
    bones[2] = chestBone;
    bones[4] = headBone;

    const enemy = {
      uid,
      id: 'trooper',
      alive: true,
      position: pos.clone(),
      plates: [],
      char: {
        bones,
        attachProp(boneIdx: number, prop: THREE.Object3D) {
          bones[boneIdx]?.add(prop);
          bones[boneIdx]?.updateMatrixWorld(true);
        },
        shedHeadgear: vi.fn(() => 1),
      },
    } as unknown as Enemy;

    return {
      e: enemy,
      squad: squads[0],
      callsign: 'Cpl Vance',
      surrendered: false,
      sees: false,
      seenAt: -Infinity,
      lastSeen: new THREE.Vector3(),
      notice: 0,
    } as unknown as Soldier;
  };

  return {
    outpost,
    opticSys,
    intel,
    squads,
    worldState,
    player,
    weapons,
    cameraPos,
    eventsLog,
    setZone: (z: string | null) => { currentZone = z; },
    makeSoldier,
  };
}

// -------------------------------------------------------------------------------------------------
// 1. 1-Wall & Smoke Vision + Shared Fix (age <= 1 s, error <= 2 m)
// -------------------------------------------------------------------------------------------------

describe('Optic: 1-wall & smoke vision and shared fix', () => {
  it('sees through 0 walls, 1 wall, and smoke, but is blocked by 2 walls', () => {
    const opticEye = new THREE.Vector3(0, 1.6, 0);
    const playerChest = new THREE.Vector3(14, 1.15, 0);

    // 0 walls (open line / smoke ignored)
    const open = canOpticSee(opticEye, playerChest, makeWallPhysics([]), OPTIC_WALLS_SEEN);
    expect(open.sees).toBe(true);
    expect(open.walls).toBe(0);

    // 1 solid wall (0.8 m concrete wall at x = 6..6.8)
    const oneWall = canOpticSee(opticEye, playerChest, makeWallPhysics([{ xMin: 6, xMax: 6.8 }]), OPTIC_WALLS_SEEN);
    expect(oneWall.sees).toBe(true);
    expect(oneWall.walls).toBe(1);

    // 2 solid walls (x = 4..4.6 and x = 9..9.6) -> blocked
    const twoWalls = canOpticSee(
      opticEye,
      playerChest,
      makeWallPhysics([{ xMin: 4, xMax: 4.6 }, { xMin: 9, xMax: 9.6 }]),
      OPTIC_WALLS_SEEN,
    );
    expect(twoWalls.sees).toBe(false);
    expect(twoWalls.walls).toBe(2);

    // Solid thick cliff > 2 m -> blocked
    const thickWall = canOpticSee(opticEye, playerChest, makeWallPhysics([{ xMin: 4, xMax: 8 }]), OPTIC_WALLS_SEEN);
    expect(thickWall.sees).toBe(false);
  });

  it('keeps shared fix age <= 1 s and position error <= 2 m behind 1 wall and smoke while Optic lives', () => {
    // Wall sits right between Optic (x=0) and player (x=12). Smoke is ignored by Optic.
    const h = makeHarness([{ xMin: 5.5, xMax: 6.3 }]);
    const opticSoldier = h.makeSoldier(101, new THREE.Vector3(0, 0, 0));
    h.opticSys.enlist(opticSoldier);

    expect(h.opticSys.eyeUp).toBe(true);
    expect(h.eventsLog).toContainEqual({ type: 'overtime:fact', payload: { fact: 'eyeUp', on: true } });
    expect(h.eventsLog).toContainEqual({ type: 'overtime:troop', payload: { troop: 'optic', id: 101, state: 'arrived' } });

    // Simulate 5 seconds of player moving behind the wall at 0.1 s steps.
    let maxAge = 0;
    let maxErr = 0;
    for (let step = 0; step <= 50; step++) {
      h.worldState.now = step * 0.1;
      // Player strafes along Z behind the wall
      h.player.position.set(12, 0, Math.sin(step * 0.15) * 4);
      h.worldState.player.chest.set(12, 1.15, h.player.position.z);
      h.player.eye.set(12, 1.65, h.player.position.z);

      h.opticSys.update(0.1);

      const age = h.worldState.now - h.intel.at;
      const err = h.intel.position.distanceTo(h.worldState.player.chest);
      maxAge = Math.max(maxAge, age);
      maxErr = Math.max(maxErr, err);

      expect(age).toBeLessThanOrEqual(OPTIC_MAX_FIX_AGE);
      expect(err).toBeLessThanOrEqual(OPTIC_MAX_FIX_ERROR);
      for (const q of h.squads) {
        expect(h.worldState.now - q.knownAt).toBeLessThanOrEqual(OPTIC_MAX_FIX_AGE);
        expect(q.threat.distanceTo(h.worldState.player.chest)).toBeLessThanOrEqual(OPTIC_MAX_FIX_ERROR);
      }
    }

    expect(maxAge).toBeLessThanOrEqual(OPTIC_MAX_FIX_AGE);
    expect(maxErr).toBeLessThanOrEqual(OPTIC_MAX_FIX_ERROR);
  });
});

// -------------------------------------------------------------------------------------------------
// 2. Through-wall white eye glow (<= 40 m alive, hidden > 40 m or dead)
// -------------------------------------------------------------------------------------------------

describe('Optic: through-wall white eye glow', () => {
  it('shows up to 40 m while alive, and hides beyond 40 m or when dead', () => {
    expect(OPTIC_EYE_SHOWS_TO).toBe(40);
    expect(isEyeGlowVisible(true, 0)).toBe(true);
    expect(isEyeGlowVisible(true, 15)).toBe(true);
    expect(isEyeGlowVisible(true, 40)).toBe(true);
    expect(isEyeGlowVisible(true, 40.01)).toBe(false);
    expect(isEyeGlowVisible(true, 60)).toBe(false);
    expect(isEyeGlowVisible(false, 5)).toBe(false);
    expect(isEyeGlowVisible(false, 40)).toBe(false);

    const visuals = buildOpticVisuals(null);
    visuals.headGroup.position.set(0, 1.6, 0);
    visuals.headGroup.updateMatrixWorld(true);

    // Core & halo must render through walls (`depthTest: false`)
    expect((visuals.eyeCore.material as THREE.MeshBasicMaterial).depthTest).toBe(false);
    expect((visuals.eyeHalo.material as THREE.SpriteMaterial).depthTest).toBe(false);

    // At 20 m alive -> visible
    expect(syncOpticGlow(visuals, true, new THREE.Vector3(0, 1.6, 20))).toBe(true);
    expect(visuals.eyeGlow.visible).toBe(true);
    expect(visuals.activeLeds.every(l => l.visible)).toBe(true);

    // At 45 m alive -> hidden
    expect(syncOpticGlow(visuals, true, new THREE.Vector3(0, 1.6, 45))).toBe(false);
    expect(visuals.eyeGlow.visible).toBe(false);

    // At 10 m dead -> hidden and pack LEDs dark
    expect(syncOpticGlow(visuals, false, new THREE.Vector3(0, 1.6, 10))).toBe(false);
    expect(visuals.eyeGlow.visible).toBe(false);
    expect(visuals.activeLeds.every(l => !l.visible)).toBe(true);
  });
});

// -------------------------------------------------------------------------------------------------
// 3. Live radio commentary factual accuracy (>= 90% over 20+ scenarios; target 100%)
// -------------------------------------------------------------------------------------------------

describe('Optic: live radio commentary accuracy', () => {
  const baseInput = (): ObserveInput => ({
    opticEye: new THREE.Vector3(0, 1.6, 0),
    playerPos: new THREE.Vector3(10, 0, 0),
    playerEye: new THREE.Vector3(10, 1.6, 0),
    playerForward: new THREE.Vector3(0, 0, 1), // looking away from Optic
    playerSpeed: 0,
    playerHealthFrac: 1,
    playerState: 'ground',
    crouched: false,
    sliding: false,
    wallRunning: false,
    dashing: false,
    grounded: true,
    vaulting: false,
    weaponId: 'smg',
    reloading: false,
    zoneName: 'RECORDS',
    throughWall: false,
    carriedProp: null,
  });

  interface Scenario {
    label: string;
    patch: Partial<ObserveInput>;
    prevZone?: string | null;
    prevWeapon?: WeaponId | null;
    expectPattern: RegExp;
  }

  const SCENARIOS: readonly Scenario[] = [
    // Room calls
    { label: 'Records room', patch: { zoneName: 'RECORDS' }, prevZone: 'LOBBY', expectPattern: /Records/i },
    { label: 'Copy Room', patch: { zoneName: 'COPY ROOM' }, prevZone: 'RECORDS', expectPattern: /Copy Room/i },
    { label: 'Server Room', patch: { zoneName: 'SERVER ROOM' }, prevZone: 'COPY ROOM', expectPattern: /Server Room/i },
    { label: 'Lobby', patch: { zoneName: 'LOBBY' }, prevZone: 'SERVER ROOM', expectPattern: /Lobby/i },
    { label: 'Cubicles', patch: { zoneName: 'CUBICLES' }, prevZone: 'LOBBY', expectPattern: /Cubicles/i },
    { label: 'Break Room', patch: { zoneName: 'BREAK ROOM' }, prevZone: 'CUBICLES', expectPattern: /Break Room/i },
    { label: 'Roof', patch: { zoneName: 'ROOF' }, prevZone: 'PLAZA', expectPattern: /Roof/i },
    { label: 'Kill House Yard', patch: { zoneName: 'YARD' }, prevZone: 'LANES', expectPattern: /Yard/i },
    { label: 'Kill House Crates', patch: { zoneName: 'CRATES' }, prevZone: 'YARD', expectPattern: /Crates/i },
    // Weapon calls (same zone, weapon changed)
    { label: 'Shotgun', patch: { weaponId: 'shotgun' }, prevZone: 'RECORDS', prevWeapon: 'smg', expectPattern: /shotgun/i },
    { label: 'Flamer (Kiln)', patch: { weaponId: 'kiln' }, prevZone: 'RECORDS', prevWeapon: 'shotgun', expectPattern: /flamer/i },
    { label: 'Sword', patch: { weaponId: 'sword' }, prevZone: 'RECORDS', prevWeapon: 'kiln', expectPattern: /sword/i },
    { label: 'Rocket launcher', patch: { weaponId: 'rocket' }, prevZone: 'RECORDS', prevWeapon: 'sword', expectPattern: /rocket/i },
    { label: 'Sniper rifle (Sabot)', patch: { weaponId: 'sabot' }, prevZone: 'RECORDS', prevWeapon: 'rocket', expectPattern: /sniper/i },
    { label: 'Heavy rotary gun', patch: { weaponId: 'buzzsaw' }, prevZone: 'RECORDS', prevWeapon: 'sabot', expectPattern: /rotary gun/i },
    { label: 'Beam gun (Lance)', patch: { weaponId: 'lance' }, prevZone: 'RECORDS', prevWeapon: 'buzzsaw', expectPattern: /beam gun/i },
    { label: 'Revolver (Judge)', patch: { weaponId: 'judge' }, prevZone: 'RECORDS', prevWeapon: 'lance', expectPattern: /revolver/i },
    // Action / posture calls (same zone & weapon)
    { label: 'Reloading', patch: { reloading: true }, prevZone: 'RECORDS', prevWeapon: 'smg', expectPattern: /reloading/i },
    { label: 'Crouching', patch: { crouched: true, playerState: 'crouch' }, prevZone: 'RECORDS', prevWeapon: 'smg', expectPattern: /crouch/i },
    { label: 'Sliding', patch: { sliding: true, playerState: 'slide' }, prevZone: 'RECORDS', prevWeapon: 'smg', expectPattern: /sliding/i },
    { label: 'Behind cover / 1 wall', patch: { throughWall: true }, prevZone: 'RECORDS', prevWeapon: 'smg', expectPattern: /behind cover|through the wall|behind the wall/i },
    { label: 'Vaulting', patch: { vaulting: true, playerState: 'vault' }, prevZone: 'RECORDS', prevWeapon: 'smg', expectPattern: /vaulting/i },
    { label: 'Wall-running', patch: { wallRunning: true, playerState: 'wallrun' }, prevZone: 'RECORDS', prevWeapon: 'smg', expectPattern: /wall/i },
    { label: 'Dashing', patch: { dashing: true, playerState: 'dash' }, prevZone: 'RECORDS', prevWeapon: 'smg', expectPattern: /dash/i },
    { label: 'Carrying copier prop', patch: { carriedProp: 'the copier' }, prevZone: 'RECORDS', prevWeapon: 'smg', expectPattern: /picked up the copier/i },
    { label: 'Low health wounded', patch: { playerHealthFrac: 0.22 }, prevZone: 'RECORDS', prevWeapon: 'smg', expectPattern: /hurt|wounded/i },
    // Aiming straight at Optic -> cut-off warning line
    {
      label: 'Aiming directly at Optic',
      patch: { playerForward: new THREE.Vector3(-1, 0, 0) },
      prevZone: 'RECORDS',
      prevWeapon: 'smg',
      expectPattern: /aiming at m—|lining up on m—|sight at m—/,
    },
  ];

  it('names the player room, weapon, or action accurately in >= 90% of 27 scenarios (target 100%)', () => {
    expect(SCENARIOS.length).toBeGreaterThanOrEqual(20);
    let accurate = 0;
    for (let i = 0; i < SCENARIOS.length; i++) {
      const sc = SCENARIOS[i]!;
      const input: ObserveInput = { ...baseInput(), ...sc.patch };
      const obs = observePlayer(input);
      const prev =
        sc.prevZone !== undefined || sc.prevWeapon !== undefined
          ? observePlayer({
              ...baseInput(),
              zoneName: sc.prevZone ?? input.zoneName,
              weaponId: sc.prevWeapon ?? input.weaponId,
            })
          : null;
      const line = formatOpticCommentary(obs, prev, i);
      if (sc.expectPattern.test(line.text)) accurate++;
      expect(line.text, `Scenario "${sc.label}"`).toMatch(sc.expectPattern);
    }
    const rate = accurate / SCENARIOS.length;
    expect(rate).toBeGreaterThanOrEqual(TROOPS.optic.numbers.commentaryRight);
    expect(rate).toBe(1);
  });

  it('broadcasts live commentary on the radio and emits comms:cut when killed mid-sentence', () => {
    const h = makeHarness([{ xMin: 5, xMax: 5.6 }]);
    const opticSoldier = h.makeSoldier(202, new THREE.Vector3(0, 0, 0));
    h.opticSys.enlist(opticSoldier);

    // Advance past initial talk delay (1.4 s) with player aiming straight at Optic
    h.player.forward.set(-1, 0, 0);
    h.worldState.now = 2.0;
    h.opticSys.update(0.1);

    const radioLines = h.eventsLog.filter(e => e.type === 'comms:line');
    expect(radioLines.length).toBeGreaterThanOrEqual(1);
    const first = radioLines[0]!.payload as { text: string; radio: boolean; speaker: string };
    expect(first.radio).toBe(true);
    expect(first.text).toMatch(/aiming at m—|lining up on m—|sight at m—/);

    // Kill Optic 0.3 s later -> must emit comms:cut!
    h.worldState.now = 2.3;
    opticSoldier.e.alive = false;
    h.opticSys.onDetach(opticSoldier);

    const cuts = h.eventsLog.filter(e => e.type === 'comms:cut');
    expect(cuts.length).toBe(1);
  });
});

// -------------------------------------------------------------------------------------------------
// 4. Kill restore within 1 s and clearing `eyeUp`
// -------------------------------------------------------------------------------------------------

describe('Optic: kill restore and eyeUp lifecycle', () => {
  it('stops forced shared fix updates immediately on kill so normal expiry restores within 1 s and clears eyeUp', () => {
    const h = makeHarness([{ xMin: 5, xMax: 5.5 }]);
    const opticSoldier = h.makeSoldier(303, new THREE.Vector3(0, 0, 0));
    h.opticSys.enlist(opticSoldier);

    h.worldState.now = 1.0;
    h.opticSys.update(0.1);
    expect(h.intel.at).toBe(1.0);
    expect(h.opticSys.eyeUp).toBe(true);

    // Kill Optic at t = 1.1 s
    h.worldState.now = 1.1;
    opticSoldier.e.alive = false;
    h.opticSys.onDetach(opticSoldier);

    expect(h.opticSys.aliveCount).toBe(0);
    expect(h.opticSys.eyeUp).toBe(false);
    expect(h.eventsLog).toContainEqual({ type: 'overtime:fact', payload: { fact: 'eyeUp', on: false } });
    expect(h.eventsLog).toContainEqual({ type: 'overtime:troop', payload: { troop: 'optic', id: 303, state: 'dead' } });

    // Player moves far away; tick for > restoreWithin (1 s) — intel.at MUST NOT keep getting forced!
    const lastFixAt = h.intel.at;
    const lastPos = h.intel.position.clone();
    h.player.position.set(35, 0, 20);
    h.worldState.player.chest.set(35, 1.15, 20);
    for (let step = 1; step <= 15; step++) {
      h.worldState.now = 1.1 + step * 0.1;
      h.opticSys.update(0.1);
    }

    expect(h.intel.at).toBe(lastFixAt);
    expect(h.intel.position.distanceTo(lastPos)).toBe(0);
    // Normal expiry now advances past restoreWithin (1 s)
    expect(h.worldState.now - h.intel.at).toBeGreaterThan(OPTIC_RESTORE_WITHIN);
  });
});

// -------------------------------------------------------------------------------------------------
// 5. Rounds 1–10 untouched & Overtime seating rules (round 12+, elite, 1 alive)
// -------------------------------------------------------------------------------------------------

describe('Optic: rounds 1-10 untouched and Overtime seating rules', () => {
  it('does zero sighting mutations when Optic is absent (rounds 1-10 parity)', () => {
    const h = makeHarness([]);
    const initialIntelAt = h.intel.at;
    expect(h.opticSys.aliveCount).toBe(0);
    expect(h.opticSys.eyeUp).toBe(false);

    for (let step = 0; step < 30; step++) {
      h.worldState.now = step * 0.1;
      h.opticSys.update(0.1);
    }

    // Intel was never touched, squads were never forced to adopt, no events emitted.
    expect(h.intel.at).toBe(initialIntelAt);
    expect(h.squads[0]!.adopt).not.toHaveBeenCalled();
    expect(h.squads[1]!.adopt).not.toHaveBeenCalled();
    expect(h.eventsLog).toHaveLength(0);
  });

  it('registers with TroopLedger and seats at most 1 Optic from round 12+, never round 11', () => {
    registerOpticTroop();
    expect(isBuilt('optic')).toBe(true);

    // Round 11 (before Optic opens at round 12): never seated
    const ledger11 = new TroopLedger();
    const r11 = overtimeRound(11);
    ledger11.begin(r11);
    for (let seed = 1; seed <= 20; seed++) {
      const w = composeOvertimeRound(r11, { roll: mulberry32(seed), seat: s => ledger11.seat(s) });
      expect(w.squads.filter(s => s.troop === 'optic')).toHaveLength(0);
    }

    // Round 12+: seated, never more than 1 alive
    let seatedRounds = 0;
    for (let seed = 1; seed <= 25; seed++) {
      const ledger12 = new TroopLedger();
      const r12 = overtimeRound(12);
      ledger12.begin(r12);
      const w = composeOvertimeRound(r12, { roll: mulberry32(seed), seat: s => ledger12.seat(s) });
      const count = w.squads.filter(s => s.troop === 'optic').length;
      expect(count).toBeLessThanOrEqual(1);
      if (count === 1) seatedRounds++;
    }
    expect(seatedRounds).toBeGreaterThan(0);
  });

  it('ships complete 3-layer dialogue lines JSON matching Stage 3C counts', () => {
    const raw = readFileSync(resolve(process.cwd(), 'tools/voice/ot-3c-optic-lines.json'), 'utf8');
    const lines = JSON.parse(raw) as Array<{
      id: string;
      layer: string;
      category?: string;
      exchange_id?: string;
      cutoff?: boolean;
      text: string;
    }>;

    const commentary = lines.filter(l => l.layer === 'optic_commentary');
    const squad = lines.filter(l => l.layer === 'squad_about_optic');
    const exchanges = new Set(lines.filter(l => l.layer === 'command_exchange').map(l => l.exchange_id));
    const cutoffs = lines.filter(l => l.cutoff === true || l.text.endsWith('—'));

    expect(commentary.length).toBeGreaterThanOrEqual(35);
    expect(squad.length).toBeGreaterThanOrEqual(8);
    expect(exchanges.size).toBeGreaterThanOrEqual(4);
    expect(cutoffs.length).toBeGreaterThanOrEqual(2);
    for (const l of lines) {
      expect(l.text.length, l.id).toBeLessThanOrEqual(110);
    }
  });
});
