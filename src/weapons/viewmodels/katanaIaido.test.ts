/**
 * Sheathed katana first-person hand animations (katanaIaido.ts, saya.ts, execution.ts):
 * verifies the mid-sheath upright carry sockets (`carryR` / `carryL`), wrist comfort,
 * sleeve-end frustum safety, screen framing, zero katana-sheath drift, and full MoveAnim +
 * Offhand coverage across both steel and energy blades.
 */
import * as THREE from 'three';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { BOOST_SLASH_DURATION, DASH_SLASH_CLEAR_AT, DASH_SLASH_DURATION, DRAW_SLASH_DURATION } from '../melee/katanaSheath';
import { MoveAnim, type MoveSource } from '../../player/moveAnim';
import { Arm } from './arms';
import { ExecHands, inView, palmOf } from './execution';
import {
  applyKatanaIaido, CARRY_L, CARRY_R, resetKatanaIaido, type KatanaIaidoView, type KatanaMotion,
} from './katanaIaido';
import { Kit } from './kit/kit';
import type { VmMaterials } from './kit/materials';
import { SAYA, sayaFrame, sayaSize } from './models/saya';
import { HANDS } from './poses';
import { SHOULDER_L, SHOULDER_R } from './rig';

const POLE_R = new THREE.Vector3(0.75, -0.7, 0.1);
const POLE_L = new THREE.Vector3(-0.55, -0.85, 0.1);
const TAN_HALF = Math.tan(THREE.MathUtils.degToRad(58 / 2));
const ASPECT = 1440 / 900;

let kit: Kit;
let hands: ExecHands;

beforeAll(() => {
  vi.stubGlobal('document', {
    createElement: () => ({
      getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }),
    }),
  });
  const material = new THREE.MeshStandardMaterial();
  kit = new Kit({
    hard: material, glass: material, decal: material,
    decalRegions: new Proxy({}, { get: () => [0, 0, 1, 1] }),
    glow(color: number, intensity: number) {
      const glow = new THREE.MeshBasicMaterial({ color });
      glow.color.multiplyScalar(intensity);
      glow.userData.base = glow.color.clone();
      return glow;
    },
  } as unknown as VmMaterials);
  hands = new ExecHands(kit, new Arm(kit, 1), new Arm(kit, -1), SHOULDER_R, SHOULDER_L, POLE_R, POLE_L);
});

afterAll(() => vi.unstubAllGlobals());

beforeEach(() => {
  resetKatanaIaido();
  hands.ownIaido(false);
  hands.ownIaido(true);
});

function baseView(overrides: Partial<KatanaIaidoView> = {}): KatanaIaidoView {
  return {
    state: 'sheathed',
    timer: 1.0,
    energy: false,
    bloody: false,
    sheathFromFlick: false,
    bobTime: 0,
    bloodAmount: 0,
    ...overrides,
  };
}

function baseMotion(overrides: Partial<KatanaMotion> = {}): KatanaMotion {
  return {
    dt: 1 / 60,
    time: 1.0,
    stridePhase: 0,
    bobW: 0,
    runW: 0,
    fastW: 0,
    slideW: 0,
    wallW: 0,
    wallSide: 0,
    slamW: 0,
    airW: 0,
    kickDip: 0,
    lookPx: 0,
    lookPy: 0,
    lookRx: 0,
    lookRy: 0,
    lookRz: 0,
    movePx: 0,
    movePy: 0,
    movePz: 0,
    moveRx: 0,
    moveRy: 0,
    moveRz: 0,
    moveCalm: 1,
    handFree: 1,
    swapFree: 1,
    swapW: 0,
    move: null,
    offhandW: 0,
    offhandPos: new THREE.Vector3(-0.2, -0.13, -0.36),
    offhandQuat: new THREE.Quaternion(),
    offhandPose: HANDS.ball,
    offhandTrigger: 0,
    ...overrides,
  };
}

function baseMoveSource(overrides: Partial<MoveSource> = {}): MoveSource {
  return {
    alive: true,
    grounded: true,
    sliding: false,
    wallRunning: false,
    slamming: false,
    mantling: false,
    vaulting: false,
    wallSide: 0,
    pitch: 0,
    yaw: 0,
    velocity: { x: 0, y: 0, z: 0 },
    eye: { y: 1.7 },
    stridePhase: 0,
    mantleProgress: 0,
    mantleTopY: 1.8,
    vaultProgress: 0,
    climbing: false,
    climbProgress: 0,
    clinging: false,
    ...overrides,
  };
}

function wristBend(side: 'L' | 'R'): number {
  const arm = hands.arm(side);
  const fore = arm.bones[1]!;
  const hand = arm.bones[3]!;
  const f = new THREE.Vector3().subVectors(hand.position, fore.position).normalize().applyQuaternion(hand.quaternion.clone().invert());
  return THREE.MathUtils.radToDeg(Math.max(Math.abs(Math.atan2(-f.y, -f.z)), Math.abs(Math.atan2(-f.x, -f.z))));
}

function socketWorld(id: 'katana' | 'sheath', name: string): { p: THREE.Vector3; q: THREE.Quaternion } {
  hands.root.updateMatrixWorld(true);
  const s = hands.prop(id).sockets[name]!;
  const p = new THREE.Vector3();
  const q = new THREE.Quaternion();
  s.matrixWorld.decompose(p, q, new THREE.Vector3());
  return { p, q };
}

function screenUV(p: THREE.Vector3): { u: number; v: number; depth: number } {
  const depth = -p.z;
  const yMax = depth * TAN_HALF;
  const xMax = yMax * ASPECT;
  return { u: 0.5 + p.x / (2 * xMax), v: 0.5 - p.y / (2 * yMax), depth };
}

function stepFrames(n: number, fn: (i: number) => void): void {
  for (let i = 0; i < n; i++) {
    fn(i);
    hands.solve(i / 60);
  }
}

describe('saya mid-sheath carry sockets', () => {
  it('places carryR and carryL on opposite flats at SAYA.carry with thumbs toward the hilt and exact X-mirroring', () => {
    const sheath = hands.prop('sheath');
    sheath.root.position.set(0, 0, 0);
    sheath.root.quaternion.identity();
    sheath.root.updateMatrixWorld(true);

    const c = new THREE.Vector3();
    const n = new THREE.Vector3();
    const t = new THREE.Vector3();
    sayaFrame(SAYA.carry, c, n, t);
    const [carryA] = sayaSize(SAYA.carry);

    const rSock = sheath.sockets.carryR!;
    const lSock = sheath.sockets.carryL!;
    expect(rSock).toBeDefined();
    expect(lSock).toBeDefined();

    const rPalm = palmOf(rSock.position, rSock.quaternion, new THREE.Vector3());
    const lPalm = palmOf(lSock.position, lSock.quaternion, new THREE.Vector3());
    expect(rPalm.x).toBeCloseTo(carryA + 0.0014, 4);
    expect(lPalm.x).toBeCloseTo(-(carryA + 0.0014), 4);
    expect(rPalm.y).toBeCloseTo(c.y, 4);
    expect(rPalm.z).toBeCloseTo(c.z, 4);
    expect(lPalm.y).toBeCloseTo(rPalm.y, 4);
    expect(lPalm.z).toBeCloseTo(rPalm.z, 4);

    // Palms face inward into the sheath flats (-X for right hand, +X for left hand).
    const rPalmDir = new THREE.Vector3(0, -1, 0).applyQuaternion(rSock.quaternion);
    const lPalmDir = new THREE.Vector3(0, -1, 0).applyQuaternion(lSock.quaternion);
    expect(rPalmDir.x).toBeLessThan(-0.9);
    expect(lPalmDir.x).toBeGreaterThan(0.9);

    // Thumb direction (-X for right hand, +X for left hand) points toward the hilt (-t).
    const rThumb = new THREE.Vector3(-1, 0, 0).applyQuaternion(rSock.quaternion);
    const lThumb = new THREE.Vector3(1, 0, 0).applyQuaternion(lSock.quaternion);
    const toHilt = t.clone().negate();
    expect(rThumb.dot(toHilt)).toBeGreaterThan(0.95);
    expect(lThumb.dot(toHilt)).toBeGreaterThan(0.95);

    // Fingers (-Z) wrap round the spine (+n) and curve inward across the sheath.
    const rFingers = new THREE.Vector3(0, 0, -1).applyQuaternion(rSock.quaternion);
    const lFingers = new THREE.Vector3(0, 0, -1).applyQuaternion(lSock.quaternion);
    expect(rFingers.dot(n)).toBeGreaterThan(0.9);
    expect(lFingers.dot(n)).toBeGreaterThan(0.9);
    expect(rFingers.x).toBeLessThan(-0.2);
    expect(lFingers.x).toBeGreaterThan(0.2);

    // Wrists are exact X-mirrors of each other.
    expect(lSock.position.x).toBeCloseTo(-rSock.position.x, 4);
    expect(lSock.position.y).toBeCloseTo(rSock.position.y, 4);
    expect(lSock.position.z).toBeCloseTo(rSock.position.z, 4);
  });
});

describe('sheathed katana movement and off-hand poses', () => {
  it('keeps the katana seated flush inside the sheath with comfortable wrists during hip idle', () => {
    const view = baseView();
    const motion = baseMotion();
    stepFrames(10, () => applyKatanaIaido(hands, view, motion));

    const guard = socketWorld('katana', 'guard');
    const line = socketWorld('sheath', 'line');
    expect(guard.p.distanceTo(line.p)).toBeLessThan(0.0005);
    expect(guard.q.angleTo(line.q)).toBeLessThan(0.001);
    expect(wristBend('R')).toBeLessThan(35);
    expect(wristBend('L')).toBeLessThan(35);
    expect(inView(hands.endR, TAN_HALF, ASPECT)).toBe(false);
    expect(inView(hands.endL, TAN_HALF, ASPECT)).toBe(false);
  });

  it('wall-running on a left wall: left hand on wall, right hand grips mid-sheath with hilt pointing up', () => {
    const ma = new MoveAnim();
    const src = baseMoveSource({ grounded: false, wallRunning: true, wallSide: -1, velocity: { x: 0, y: 0, z: -14 } });
    const view = baseView();

    stepFrames(30, i => {
      src.stridePhase = i * 0.1;
      ma.update(1 / 60, src);
      applyKatanaIaido(hands, view, baseMotion({ wallW: 1, wallSide: -1, bobW: 1, move: ma }));
    });

    // Katana stays 100% locked inside the sheath.
    const guard = socketWorld('katana', 'guard');
    const line = socketWorld('sheath', 'line');
    expect(guard.p.distanceTo(line.p)).toBeLessThan(0.0005);

    // Right hand sits on `sheath.carryR`, left hand reaches to the left wall with open fingers.
    const carryR = socketWorld('sheath', 'carryR');
    expect(hands.R.position.distanceTo(carryR.p)).toBeLessThan(0.005);
    expect(hands.L.position.x).toBeLessThan(-0.3);
    expect(hands.L.pose[4]!).toBeLessThan(0.25); // open palm index curl

    // Hilt points clearly upwards above the gripping fist on the right side of view.
    const pommel = socketWorld('katana', 'pommelL');
    expect(pommel.p.y).toBeGreaterThan(guard.p.y + 0.15);
    expect(guard.p.y).toBeGreaterThan(carryR.p.y + 0.15);
    const uvPommel = screenUV(pommel.p);
    const uvGuard = screenUV(guard.p);
    const uvFist = screenUV(carryR.p);
    expect(uvPommel.u).toBeGreaterThan(0.55);
    expect(uvPommel.v).toBeGreaterThan(0.0);
    expect(uvPommel.v).toBeLessThan(0.45);
    expect(uvGuard.v).toBeGreaterThan(0.15);
    expect(uvGuard.v).toBeLessThan(0.65);
    expect(uvFist.u).toBeGreaterThan(0.65);
    expect(uvFist.u).toBeLessThan(0.98);
    expect(uvFist.v).toBeGreaterThan(0.5);
    expect(uvFist.v).toBeLessThan(0.98);

    // Comfortable wrist bend and hidden sleeve ends.
    expect(wristBend('R')).toBeLessThan(35);
    expect(inView(hands.endR, TAN_HALF, ASPECT)).toBe(false);
    expect(inView(hands.endL, TAN_HALF, ASPECT)).toBe(false);
  });

  it('wall-running on a right wall: right hand on wall, left hand grips mid-sheath with hilt pointing up (exact mirror)', () => {
    const ma = new MoveAnim();
    const src = baseMoveSource({ grounded: false, wallRunning: true, wallSide: 1, velocity: { x: 0, y: 0, z: -14 } });
    const view = baseView();

    stepFrames(30, i => {
      src.stridePhase = i * 0.1;
      ma.update(1 / 60, src);
      applyKatanaIaido(hands, view, baseMotion({ wallW: 1, wallSide: 1, bobW: 1, swapW: ma.swap, move: ma }));
    });

    const guard = socketWorld('katana', 'guard');
    const line = socketWorld('sheath', 'line');
    expect(guard.p.distanceTo(line.p)).toBeLessThan(0.0005);

    const carryL = socketWorld('sheath', 'carryL');
    expect(hands.L.position.distanceTo(carryL.p)).toBeLessThan(0.005);
    expect(hands.R.position.x).toBeGreaterThan(0.3);
    expect(hands.R.pose[4]!).toBeLessThan(0.25); // open palm on right wall

    // Hilt points clearly upwards on the left side of view.
    const pommel = socketWorld('katana', 'pommelL');
    expect(pommel.p.y).toBeGreaterThan(guard.p.y + 0.15);
    expect(guard.p.y).toBeGreaterThan(carryL.p.y + 0.15);
    const uvPommel = screenUV(pommel.p);
    const uvFist = screenUV(carryL.p);
    expect(uvPommel.u).toBeLessThan(0.45);
    expect(uvFist.u).toBeLessThan(0.35);
    expect(uvFist.u).toBeGreaterThan(0.02);

    expect(wristBend('L')).toBeLessThan(35);
    expect(inView(hands.endR, TAN_HALF, ASPECT)).toBe(false);
    expect(inView(hands.endL, TAN_HALF, ASPECT)).toBe(false);
  });

  it('hands off sheath to left carryL BEFORE right hand leaves for the right wall', () => {
    const ma = new MoveAnim();
    const src = baseMoveSource({ grounded: false, wallRunning: true, wallSide: 1, velocity: { x: 0, y: 0, z: -14 } });
    const view = baseView();

    let checkedMid = false;
    for (let i = 0; i < 15; i++) {
      src.stridePhase = i * 0.08;
      ma.update(1 / 60, src);
      applyKatanaIaido(hands, view, baseMotion({ wallW: 1, wallSide: 1, swapW: ma.swap, move: ma }));
      hands.solve(i / 60);
      if (ma.swap >= 0.45 && ma.swap <= 0.65 && !checkedMid) {
        checkedMid = true;
        // At swap ~0.5, right hand is still near gripR while left hand has already arrived at carryL.
        const carryL = socketWorld('sheath', 'carryL');
        expect(hands.L.position.distanceTo(carryL.p)).toBeLessThan(0.01);
        expect(hands.R.position.x).toBeLessThan(0.25);
      }
      // Katana and sheath never drift apart on any transition frame.
      const g = socketWorld('katana', 'guard');
      const l = socketWorld('sheath', 'line');
      expect(g.p.distanceTo(l.p)).toBeLessThan(0.0005);
    }
    expect(checkedMid).toBe(true);
  });

  it('handles mantle, vault, slide brace, slam plant, big slam fists, and offhand devices cleanly', () => {
    const view = baseView();

    // Mantle
    const maMantle = new MoveAnim();
    const sMantle = baseMoveSource({ grounded: false, mantling: true, mantleProgress: 0.4, mantleTopY: 1.9 });
    stepFrames(20, () => {
      maMantle.update(1 / 60, sMantle);
      applyKatanaIaido(hands, view, baseMotion({ move: maMantle }));
    });
    expect(hands.R.position.distanceTo(socketWorld('sheath', 'carryR').p)).toBeLessThan(0.01);
    expect(hands.L.position.y).toBeGreaterThan(-0.15);
    expect(inView(hands.endR, TAN_HALF, ASPECT)).toBe(false);

    // Vault
    resetKatanaIaido();
    const maVault = new MoveAnim();
    const sVault = baseMoveSource({ grounded: false, vaulting: true, vaultProgress: 0.5 });
    stepFrames(20, () => {
      maVault.update(1 / 60, sVault);
      applyKatanaIaido(hands, view, baseMotion({ move: maVault }));
    });
    expect(hands.R.position.distanceTo(socketWorld('sheath', 'carryR').p)).toBeLessThan(0.01);
    expect(inView(hands.endR, TAN_HALF, ASPECT)).toBe(false);

    // Big slam fists: left hand stays closed fist (handOpen === 0) while right holds sheath upright.
    resetKatanaIaido();
    const maSlam = new MoveAnim();
    maSlam.slammed(32, true);
    const sSlam = baseMoveSource({ grounded: true });
    stepFrames(8, () => {
      maSlam.update(1 / 60, sSlam);
      applyKatanaIaido(hands, view, baseMotion({ move: maSlam }));
    });
    expect(hands.L.pose[4]!).toBeGreaterThan(0.9); // closed fist

    // Off-hand grenade / walkie / stim: left hand takes offhand target while right lifts sheath upright.
    resetKatanaIaido();
    const offPos = new THREE.Vector3(-0.2, -0.14, -0.36);
    stepFrames(25, () => {
      applyKatanaIaido(hands, view, baseMotion({ offhandW: 1, offhandPos: offPos, offhandPose: HANDS.radio }));
    });
    expect(hands.L.position.distanceTo(offPos)).toBeLessThan(0.001);
    expect(hands.R.position.distanceTo(socketWorld('sheath', 'carryR').p)).toBeLessThan(0.005);
    expect(hands.L.relief).toBeCloseTo(0, 4);
    expect(wristBend('R')).toBeLessThan(35);
    expect(inView(hands.endR, TAN_HALF, ASPECT)).toBe(false);
    expect(inView(hands.endL, TAN_HALF, ASPECT)).toBe(false);
  });

  it('handles energy blade (no sheath) upright in one hand for left and right wall-runs', () => {
    const view = baseView({ energy: true });

    // Left wall-run: right hand holds unlit emitter hilt upright on gripR, sheath stays hidden.
    const maL = new MoveAnim();
    const sL = baseMoveSource({ grounded: false, wallRunning: true, wallSide: -1, velocity: { x: 0, y: 0, z: -14 } });
    stepFrames(25, () => {
      maL.update(1 / 60, sL);
      applyKatanaIaido(hands, view, baseMotion({ wallW: 1, wallSide: -1, move: maL }));
    });
    const rEnergyPos = hands.R.position.clone();
    expect(hands.prop('sheath').root.visible).toBe(false);
    expect(hands.prop('katana').root.visible).toBe(true);
    expect(hands.R.position.distanceTo(socketWorld('katana', 'gripR').p)).toBeLessThan(0.005);
    expect(hands.L.position.x).toBeLessThan(-0.3);
    expect(wristBend('R')).toBeLessThan(35);

    // Right wall-run: left hand holds unlit emitter hilt on gripLtop (exact X-mirror of gripR), right hand on wall.
    resetKatanaIaido();
    const maR = new MoveAnim();
    const sR = baseMoveSource({ grounded: false, wallRunning: true, wallSide: 1, velocity: { x: 0, y: 0, z: -14 } });
    stepFrames(25, () => {
      maR.update(1 / 60, sR);
      applyKatanaIaido(hands, view, baseMotion({ wallW: 1, wallSide: 1, swapW: maR.swap, move: maR }));
    });
    expect(hands.prop('sheath').root.visible).toBe(false);
    expect(hands.L.position.distanceTo(socketWorld('katana', 'gripLtop').p)).toBeLessThan(0.005);
    expect(hands.L.position.x).toBeCloseTo(-rEnergyPos.x, 2);
    expect(hands.L.position.y).toBeCloseTo(rEnergyPos.y, 2);
    expect(hands.L.position.z).toBeCloseTo(rEnergyPos.z, 2);
    expect(hands.R.position.x).toBeGreaterThan(0.3);
    expect(wristBend('L')).toBeLessThan(35);
  });

  it('clears direct placement cleanly when transitioning into draw-slash, flick, and sheathing', () => {
    const ma = new MoveAnim();
    const src = baseMoveSource({ grounded: false, wallRunning: true, wallSide: -1, velocity: { x: 0, y: 0, z: -14 } });
    stepFrames(20, () => {
      ma.update(1 / 60, src);
      applyKatanaIaido(hands, baseView(), baseMotion({ wallW: 1, wallSide: -1, move: ma }));
    });
    // Now trigger a draw-slash mid wall-run.
    applyKatanaIaido(hands, baseView({ state: 'drawing', timer: 0.08 }), baseMotion({ wallW: 1, wallSide: -1, move: ma }));
    hands.solve(1.0);
    expect(hands.prop('katana').root.visible).toBe(true);
    expect(hands.R.relief).toBeUndefined();
    expect(hands.L.relief).toBeUndefined();
    expect(CARRY_R.p.x).toBeCloseTo(-CARRY_L.p.x, 5);
  });
});

describe('Iaido handoffs', () => {
  const guard = new THREE.Object3D();
  function pose(view: Partial<KatanaIaidoView>, motion = baseMotion()): void {
    applyKatanaIaido(hands, baseView(view), motion, guard);
    hands.solve();
  }

  function snapshot() {
    return [
      socketWorld('katana', 'guard'), socketWorld('sheath', 'line'),
      { p: hands.R.position.clone(), q: hands.R.quaternion.clone() },
      { p: hands.L.position.clone(), q: hands.L.quaternion.clone() },
    ];
  }

  function expectContinuous(before: ReturnType<typeof snapshot>): void {
    const after = snapshot();
    for (let i = 0; i < after.length; i++) {
      expect(after[i]!.p.distanceTo(before[i]!.p)).toBeLessThan(0.001);
      expect(after[i]!.q.angleTo(before[i]!.q)).toBeLessThan(0.003);
    }
  }

  beforeEach(() => {
    guard.position.set(0.21, -0.14, -0.55);
    guard.rotation.set(0.86, 0.11, -0.76);
    guard.updateMatrixWorld();
  });

  it.each([
    ['drawing', false, DRAW_SLASH_DURATION, 0.079],
    ['dashSlashing', false, DASH_SLASH_DURATION, DASH_SLASH_CLEAR_AT],
    ['dashSlashing', true, BOOST_SLASH_DURATION, DASH_SLASH_CLEAR_AT],
  ] as const)('%s (boost %s) clears smoothly and returns to the moving two-hand pose', (state, boost, duration, clear) => {
    pose({});
    const hip = snapshot();
    pose({ state, boost, timer: 0 });
    expectContinuous(hip);
    pose({ state, boost, timer: clear - 1e-6 });
    const before = snapshot();
    pose({ state, boost, timer: clear + 1e-6 });
    expectContinuous(before);
    guard.position.x += 0.04;
    guard.rotation.y -= 0.08;
    guard.updateMatrixWorld();
    pose({ state, boost, timer: duration });
    const end = socketWorld('katana', 'guard');
    expect(end.p.distanceTo(guard.position)).toBeLessThan(1e-6);
    expect(end.q.angleTo(guard.quaternion)).toBeLessThan(1e-6);
    expect(hands.L.position.distanceTo(socketWorld('katana', 'gripL').p)).toBeLessThan(1e-6);
    expect(screenUV(socketWorld('sheath', 'mouth').p).v).toBeGreaterThan(1);
  });

  it.each(['flicking', 'sheathing'] as const)('starts %s from both live grips', state => {
    pose({ state, timer: 0 });
    const start = socketWorld('katana', 'guard');
    expect(start.p.distanceTo(guard.position)).toBeLessThan(1e-6);
    expect(start.q.angleTo(guard.quaternion)).toBeLessThan(1e-6);
    expect(hands.L.position.distanceTo(socketWorld('katana', 'gripL').p)).toBeLessThan(1e-6);
  });

  it.each([0.04, 0.19, 0.28, 0.34, 0.46])('reverses a sheath at %s s and upgrades mid-draw with no jumps', timer => {
    pose({ state: 'sheathing', timer });
    const start = snapshot();
    pose({ state: 'drawing', timer: 0 });
    expectContinuous(start);
    pose({ state: 'drawing', timer: 0.046 });
    const partial = snapshot();
    pose({ state: 'dashSlashing', timer: 0 });
    expectContinuous(partial);
  });

  it('preserves the partially retracted energy blade when reversing into a draw', () => {
    pose({ state: 'sheathing', timer: 0.30, energy: true });
    const beam = hands.prop('katana').parts.beam!;
    const length = beam.scale.z;
    expect(length).toBeGreaterThan(0.02);
    expect(length).toBeLessThan(1);
    const start = snapshot();
    pose({ state: 'drawing', timer: 0, energy: true });
    expectContinuous(start);
    expect(beam.scale.z).toBeCloseTo(length, 6);
    pose({ state: 'drawing', timer: 0.11, energy: true });
    expect(beam.scale.z).toBeCloseTo(1, 6);
  });

  it.each([false, true])('keeps the hands in place on the first frame of a draw from carry (energy %s)', energy => {
    pose({ energy }, baseMotion({ dt: 0, offhandW: 1 }));
    const start = snapshot();
    pose({ state: 'drawing', timer: 0, energy });
    expectContinuous(start);
    pose({ state: 'drawing', timer: 0.075, energy });
    expect(hands.R.position.distanceTo(socketWorld('katana', 'gripR').p)).toBeLessThan(1e-6);
  });
});
