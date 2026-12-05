/**
 * The headRip execution (side-of-head clamp -> 180-degree neck snap -> fake-out -> head ripped off and carried high ->
 * brought down into frame -> tossed aside): its times, allowed rule (`headWhole`), where the palms sit on him (the sides
 * of his skull, never in front of his face), the physical 180-degree neck+head twist in `hooks.frame`, voice cut at
 * `SNAP`, real held severed head `LooseLimb` (`holdErrCm < 2 cm`, `>= 0.22 m` from camera, `looseLive` sweep guard),
 * how high it is lifted and how far it comes back down, lethal melee-head kill at `RIP` keeping the severed head intact
 * while headless torso ragdolls, clean toss at `THROW`, and full Outpost integration.
 */
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { deathFlags, type DeathFacts } from '../../chatter/kit';
import { archetypeById, rigFor } from '../../../../characters/archetypes';
import { HumanoidBone as HB, type GoreRegion } from '../../../../characters/rig';
import { ACTIVE, pickContract, type ActiveContract } from '../../../../contracts/select';
import type { CharacterInstance, Ctx } from '../../../../core/contracts';
import type { EnemyId, KillEvent } from '../../../../core/gameplay';
import { makeCtx } from '../../../../sandbox/harness';
import { palmOf, wristFrame } from '../../../../weapons/viewmodels/execution';
import { EnemyManager } from '../../../EnemyManager';
import type { Outpost } from '../../index';
import type { Executions } from '../index';
import { isSound } from '../index';
import { SCENES } from '../registry';
import { REACH, ROOT_STILL, checkScene, type Cue, type HandKey, type PickFacts, type SceneApi, type V3 } from '../scene';
import headRip, {
  APEX,
  DRAW,
  FAKEOUT,
  GRAB,
  GRIP_CHIN,
  HEAD_MIN_CAM,
  HOLD,
  KILL_SPEC,
  LEFT_OFF,
  LENGTH,
  LOAD,
  RIP,
  SNAP,
  STRAIN,
  THROW,
  WIND,
  headRipMetrics,
  neckStrain,
  neckTwistRad,
} from './headRip';

const sounds = { has: isSound } as unknown as ReadonlySet<string>;
const v = (a: V3): THREE.Vector3 => new THREE.Vector3(a[0], a[1], a[2]);

function wristOf(k: HandKey): { p: THREE.Vector3; q: THREE.Quaternion } {
  const p = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const at = 'view' in k.at ? v(k.at.view) : new THREE.Vector3(0.11, 0.02, -0.45);
  wristFrame(at, v(k.palm), v(k.fingers), p, q);
  return { p, q };
}

describe('the headRip scene: its numbers and contract', () => {
  it('is the registry\'s headRip, real, for stand and kneel (plus cower/panic via body)', () => {
    expect(SCENES.find(s => s.id === 'headRip')).toBe(headRip);
    expect(headRip.placeholder).toBeFalsy();
    expect(headRip.bodies).toEqual(['stand', 'kneel']);
  });

  it('keeps the scene contract (S20)', () => {
    expect(checkScene(headRip, sounds)).toEqual([]);
  });

  it('timeline: grab 0.22, snap 0.43, chin 0.61, rip/kill 0.82, apex 0.96, down in frame 1.12, throw 1.30, draw 1.45, length 1.60', () => {
    expect(GRAB).toBeCloseTo(0.22, 6);
    expect(LOAD).toBeCloseTo(0.32, 6);
    expect(SNAP).toBeCloseTo(0.43, 6);
    expect(FAKEOUT).toBeCloseTo(0.51, 6);
    expect(GRIP_CHIN).toBeCloseTo(0.61, 6);
    expect(STRAIN).toBeCloseTo(0.74, 6);
    expect(RIP).toBeCloseTo(0.82, 6);
    expect(headRip.killAt).toBeCloseTo(RIP, 6);
    expect(LEFT_OFF).toBeCloseTo(0.89, 6);
    expect(APEX).toBeCloseTo(0.96, 6);
    expect(HOLD).toBeCloseTo(1.12, 6);
    expect(WIND).toBeCloseTo(1.21, 6);
    expect(THROW).toBeCloseTo(1.3, 6);
    expect(headRip.drawAt).toBeCloseTo(DRAW, 6);
    expect(DRAW).toBeCloseTo(1.45, 6);
    expect(headRip.length).toBeCloseTo(LENGTH, 6);
    expect(LENGTH).toBeCloseTo(1.6, 6);
    expect(headRip.tail ?? 0).toBe(0);
    // The hands are on him no sooner than the glide ends, and each beat follows the last.
    const beats = [0.2, GRAB, LOAD, SNAP, FAKEOUT, GRIP_CHIN, STRAIN, RIP, LEFT_OFF, APEX, HOLD, WIND, THROW, DRAW, LENGTH];
    for (let i = 1; i < beats.length; i++) expect(beats[i]!).toBeGreaterThan(beats[i - 1]!);
  });

  it('his root is keyed no later than ROOT_STILL before the rip (a calm body for the ragdoll handoff)', () => {
    const last = headRip.victim[headRip.victim.length - 1]!;
    expect(last.t).toBeLessThanOrEqual(RIP - ROOT_STILL + 1e-9);
    expect(ROOT_STILL).toBeCloseTo(0.1, 6);
  });

  it('allowed only when headWhole is true (cannot rip a head that is already gone)', () => {
    const base: PickFacts = { body: 'stand', state: 'mortal', headWhole: true, armR: false, armL: false, lane: false, weapon: 'smg', type: 'trooper' };
    expect(headRip.allowed!(base)).toBe(true);
    expect(headRip.allowed!({ ...base, headWhole: false })).toBe(false);
  });

  it('cues match the beat table: victim line, grab rustle, snap + shake 0.25, strain, rip + head pop/rip/bleed + shake 0.45, throw', () => {
    const at = (t: number): Cue[] => headRip.cues.filter(c => Math.abs(c.t - t) < 1e-6);
    expect(at(0.05).some(c => 'say' in c && c.say === 'victim')).toBe(true);
    expect(at(GRAB).some(c => 'sound' in c && c.sound === 'gear_rustle')).toBe(true);
    expect(at(GRIP_CHIN).some(c => 'sound' in c && c.sound === 'exec_head_strain')).toBe(true);
    expect(at(STRAIN).some(c => 'shake' in c && c.shake === 0.12)).toBe(true);
    expect(at(SNAP).some(c => 'call' in c && c.call === 'snap')).toBe(true);
    expect(at(SNAP).some(c => 'sound' in c && c.sound === 'exec_neck_snap')).toBe(true);
    expect(at(SNAP).some(c => 'shake' in c && c.shake === 0.25)).toBe(true);
    expect(at(SNAP).some(c => 'kick' in c)).toBe(true);
    expect(at(RIP).some(c => 'call' in c && c.call === 'rip')).toBe(true);
    expect(at(RIP).some(c => 'sound' in c && c.sound === 'exec_head_pop')).toBe(true);
    expect(at(RIP + 0.008).some(c => 'sound' in c && c.sound === 'exec_head_rip')).toBe(true);
    expect(at(RIP + 0.01).some(c => 'sound' in c && c.sound === 'blood_spray_short')).toBe(true);
    expect(at(RIP + 0.02).some(c => 'sound' in c && c.sound === 'exec_bleed_gush')).toBe(true);
    expect(at(RIP).some(c => 'blood' in c)).toBe(true);
    expect(at(RIP).some(c => 'shake' in c && c.shake === 0.45)).toBe(true);
    expect(at(RIP).some(c => 'kick' in c)).toBe(true);
    expect(at(THROW).some(c => 'call' in c && c.call === 'throw')).toBe(true);
  });

  it('kill spec is melee to head without gib (keeps severed head intact while headless body collapses)', () => {
    expect(KILL_SPEC.type).toBe('melee');
    expect(KILL_SPEC.region).toBe('head');
    expect(KILL_SPEC.gib).toBeFalsy();
    expect(headRip.kill).toBe(KILL_SPEC);
  });

  it('both hands start and end low out of shot before drawAt', () => {
    for (const track of [headRip.left, headRip.right]) {
      expect((track[0]!.at as { view: V3 }).view[1]).toBeLessThan(-0.4);
      expect((track[track.length - 1]!.at as { view: V3 }).view[1]).toBeLessThan(-0.4);
      expect(track[track.length - 1]!.t).toBeLessThanOrEqual(headRip.drawAt);
    }
  });

  // The middle of his skull from `collar` on the rig (chest -> neck [0, 0.28, 0.01] -> head [0, 0.09, 0.01] -> skull
  // centre [0, 0.09, 0.015], less collar [0, 0.24, 0.12]); the helmet is 9.4 cm from the centre line to each side.
  const SKULL: V3 = [0, 0.22, -0.085];
  const keyAt = (keys: readonly HandKey[], t: number): HandKey => keys.find(k => Math.abs(k.t - t) < 1e-6)!;
  const fromSkull = (k: HandKey): V3 => {
    const at = k.at as { on: string; off: V3 };
    expect(at.on).toBe('collar');
    return [at.off[0] - SKULL[0], at.off[1] - SKULL[1], at.off[2] - SKULL[2]];
  };

  it('GRAB and LOAD: both palms flat on the SIDES of his skull (ear line, below the middle), never in front of his face', () => {
    for (const t of [GRAB, LOAD]) {
      const l = fromSkull(keyAt(headRip.left, t));
      const r = fromSkull(keyAt(headRip.right, t));
      // On the helmet's sides: 9.4 cm out, within a centimetre.
      expect(l[0]).toBeLessThan(-0.088);
      expect(l[0]).toBeGreaterThan(-0.106);
      expect(r[0]).toBeGreaterThan(0.088);
      expect(r[0]).toBeLessThan(0.106);
      for (const p of [l, r]) {
        // Ear and jaw height: under the middle of the skull (the visor and brow are over it), over the rim of the jaw.
        expect(p[1]).toBeLessThan(-0.02);
        expect(p[1]).toBeGreaterThan(-0.09);
        // On the ear line, give or take the 15-degree wind-up: nowhere near his face 9 cm ahead.
        expect(Math.abs(p[2])).toBeLessThan(0.035);
      }
    }
    // The palms face each other through his head, and the fingers run back round it.
    const gl = keyAt(headRip.left, GRAB), gr = keyAt(headRip.right, GRAB);
    expect(v(gl.palm).normalize().x).toBeGreaterThan(0.9);
    expect(v(gr.palm).normalize().x).toBeLessThan(-0.9);
    expect(v(gl.fingers).normalize().z).toBeLessThan(-0.9);
    expect(v(gr.fingers).normalize().z).toBeLessThan(-0.9);
  });

  it('every key on him up to RIP is on his collar (which does not turn with his head) and within reach of his skull', () => {
    for (const keys of [headRip.left, headRip.right]) {
      for (const k of keys) {
        if (k.t < GRAB - 1e-6 || k.t > RIP + 1e-6) continue;
        const p = fromSkull(k);
        // Within the helmet's reach of the middle of his skull: a palm on his head, not floating off it.
        expect(Math.hypot(p[0], p[1], p[2])).toBeLessThan(0.15);
        expect(Math.hypot(p[0], p[1], p[2])).toBeGreaterThan(0.07);
      }
    }
    // Hooked under the jaw: under the rim (9 cm below the middle), palms turned up.
    for (const keys of [headRip.left, headRip.right]) {
      const chin = keyAt(keys, GRIP_CHIN);
      expect(fromSkull(chin)[1]).toBeLessThan(-0.09);
      expect(v(chin.palm).normalize().y).toBeGreaterThan(0.7);
      // The hooked palms rise with the stretched neck: higher at STRAIN, highest at RIP.
      expect(fromSkull(keyAt(keys, STRAIN))[1]).toBeGreaterThan(fromSkull(chin)[1] + 0.015);
      expect(fromSkull(keyAt(keys, RIP))[1]).toBeGreaterThan(fromSkull(keyAt(keys, STRAIN))[1] + 0.01);
    }
  });

  it('after the rip the right hand carries the head HIGH, brings it DOWN into frame, then flicks it aside', () => {
    const view = (t: number): V3 => (keyAt(headRip.right, t).at as { view: V3 }).view;
    const apex = view(APEX), hold = view(HOLD), wind = view(WIND), toss = view(THROW);
    // High: well into the upper half of the frame (the top edge is 0.44 m up at this depth and 80 degrees).
    expect(apex[1]).toBeGreaterThanOrEqual(0.2);
    expect(apex[1] / (-apex[2] * Math.tan(THREE.MathUtils.degToRad(40)))).toBeGreaterThan(0.45);
    // The highest the right hand is ever keyed.
    for (const k of headRip.right) if ('view' in k.at) expect(k.at.view[1]).toBeLessThanOrEqual(apex[1] + 1e-9);
    // Down into frame: a quarter of a metre lower, near eye line, centre right.
    expect(apex[1] - hold[1]).toBeGreaterThan(0.24);
    expect(Math.abs(hold[1])).toBeLessThan(0.08);
    expect(hold[0]).toBeGreaterThan(0.08);
    expect(hold[0]).toBeLessThan(0.22);
    // Held a beat (the hand barely moves from HOLD to WIND), then thrown well to the right.
    expect(Math.hypot(wind[0] - hold[0], wind[1] - hold[1], wind[2] - hold[2])).toBeLessThan(0.04);
    expect(WIND - HOLD).toBeGreaterThanOrEqual(0.08);
    expect(toss[0] - wind[0]).toBeGreaterThan(0.15);
    // Every spot on the screen within the arm's reach.
    for (const p of [apex, hold, wind, toss]) expect(Math.hypot(p[0], p[1], p[2])).toBeLessThanOrEqual(REACH);
    // The left hand goes up with it, then lets go before the apex.
    const off = (keyAt(headRip.left, LEFT_OFF).at as { view: V3 }).view;
    expect(off[1]).toBeGreaterThan(0.1);
    expect(LEFT_OFF).toBeLessThan(APEX);
    // The camera follows the head up, then looks down past it at his body for the trophy beat.
    const cam = (t: number) => headRip.camera.find(k => Math.abs(k.t - t) < 1e-6)!;
    expect(cam(APEX).pitch!).toBeGreaterThan(0.15);
    expect(cam(HOLD).pitch!).toBeLessThan(0);
    expect(cam(GRAB).pitch ?? 0).toBe(0);
    expect(headRip.camera[headRip.camera.length - 1]!.pitch ?? 0).toBe(0);
  });

  it('neckStrain: slack until the hands hook under, 60% taken up by STRAIN, hauled tight into RIP, never easing back', () => {
    expect(neckStrain(0)).toBe(0);
    expect(neckStrain(GRIP_CHIN)).toBe(0);
    expect(neckStrain(STRAIN)).toBeCloseTo(0.6, 6);
    expect(neckStrain(RIP)).toBeCloseTo(1, 6);
    let last = 0;
    for (let t = GRIP_CHIN; t <= RIP + 1e-9; t += 0.005) {
      const s = neckStrain(t);
      expect(s).toBeGreaterThanOrEqual(last - 1e-9);
      last = s;
    }
  });

  it('neckTwistRad ramps from 0 through brief preload to a full -180 deg at SNAP and holds to RIP', () => {
    expect(neckTwistRad(0)).toBe(0);
    expect(neckTwistRad(GRAB)).toBe(0);
    expect(neckTwistRad(LOAD)).toBeGreaterThan(0.2);
    expect(THREE.MathUtils.radToDeg(neckTwistRad(SNAP))).toBeCloseTo(-180, 4);
    expect(THREE.MathUtils.radToDeg(neckTwistRad(GRIP_CHIN))).toBeCloseTo(-180, 4);
    expect(THREE.MathUtils.radToDeg(neckTwistRad(RIP - 0.01))).toBeCloseTo(-180, 4);
  });
});

/** Stand-in API with a synthetic single-body LooseLimb head rig matching `src/gore/rag.ts`. */
function fakeApi() {
  const rig = rigFor(archetypeById('trooper'));
  const root = new THREE.Group();
  const bones = rig.bones.map(() => new THREE.Bone());
  rig.bones.forEach((def, i) => {
    bones[i]!.position.set(...def.offset);
    (def.parent >= 0 ? bones[def.parent]! : root).add(bones[i]!);
  });
  root.position.set(0, 0, -0.6);
  root.updateMatrixWorld(true);

  const camera = new THREE.PerspectiveCamera(80, 1.6);
  camera.position.set(0, 1.7, 0);
  camera.updateMatrixWorld(true);
  camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
  const viewCamera = new THREE.PerspectiveCamera(80, 1.6);
  viewCamera.updateMatrixWorld(true);

  const L = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
  const R = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
  const heldTargets: (THREE.Vector3 | null)[] = [];
  const releaseVels: THREE.Vector3[] = [];
  const severedCalls: GoreRegion[] = [];
  let silencedCount = 0;

  const makeLooseHead = () => {
    const pieceRoot = new THREE.Group();
    const pieceBones = rig.bones.map(() => new THREE.Bone());
    rig.bones.forEach((def, i) => {
      pieceBones[i]!.position.set(...def.offset);
      (def.parent >= 0 ? pieceBones[def.parent]! : pieceRoot).add(pieceBones[i]!);
    });
    const pos = new THREE.Vector3();
    const rot = new THREE.Quaternion();
    const lv = new THREE.Vector3();
    const av = new THREE.Vector3();
    const body = {
      pos, rot, lv, av,
      translation: () => pos,
      setTranslation: (v3: { x: number; y: number; z: number }) => pos.set(v3.x, v3.y, v3.z),
      setRotation: (q: { x: number; y: number; z: number; w: number }) => rot.set(q.x, q.y, q.z, q.w),
      setLinvel: (v3: { x: number; y: number; z: number }) => lv.set(v3.x, v3.y, v3.z),
      setAngvel: (v3: { x: number; y: number; z: number }) => av.set(v3.x, v3.y, v3.z),
    };
    const headPart = { bone: HB.head, body };
    const rag = {
      active: true as boolean | undefined,
      parts: [headPart],
      poseFresh: false,
      partFor: () => headPart,
      drive() {
        pieceRoot.position.set(0, 0, 0);
        pieceRoot.quaternion.identity();
        pieceRoot.updateMatrixWorld(true);
        const headDef = rig.bones[HB.head]!;
        const headOff = new THREE.Vector3(...headDef.offset).applyQuaternion(rot);
        const neckPos = pos.clone().sub(headOff);
        const parent = pieceBones[HB.neck]!.parent!;
        const parentPos = new THREE.Vector3().setFromMatrixPosition(parent.matrixWorld);
        pieceRoot.position.copy(neckPos).sub(parentPos);
        pieceBones[HB.neck]!.position.set(0, 0, 0);
        pieceBones[HB.neck]!.quaternion.copy(rot);
        pieceBones[HB.head]!.quaternion.identity();
        pieceRoot.updateMatrixWorld(true);
      },
    };
    return { sinking: -1 as number, piece: { root: pieceRoot, bones: pieceBones }, rag, headPart };
  };

  const severedSet = new Set<GoreRegion>();
  const char = {
    rig, root, bones, severed: severedSet,
    anim: { scriptPosture: vi.fn() },
  } as unknown as CharacterInstance;

  let activeLimb: { kind: 'limb'; bone: number; handle: unknown } | null = null;
  let lastLoose: ReturnType<typeof makeLooseHead> | null = null;

  const api = {
    ctx: { render: { camera, viewCamera } },
    enemy: { alive: true, yaw: 0 },
    char,
    body: 'stand',
    get limb() {
      return activeLimb;
    },
    toView: (w: THREE.Vector3, out: THREE.Vector3) => out.copy(w).applyMatrix4(camera.matrixWorldInverse),
    point: (name: string, out: THREE.Vector3) => {
      const b = name === 'head' ? HB.head : HB.chest;
      return out.setFromMatrixPosition(bones[b]!.matrixWorld);
    },
    hand: (s: 'L' | 'R') => (s === 'L' ? L : R),
    sever: (region: GoreRegion) => {
      severedCalls.push(region);
      severedSet.add(region);
      lastLoose = makeLooseHead();
      activeLimb = { kind: 'limb', bone: HB.neck, handle: lastLoose };
    },
    silence: () => {
      silencedCount++;
    },
    holdLimb: (at: THREE.Vector3 | null, releaseVelocity?: THREE.Vector3) => {
      heldTargets.push(at ? at.clone() : null);
      if (!at && releaseVelocity) releaseVels.push(releaseVelocity.clone());
    },
    killNow: () => {
      (api.enemy as { alive: boolean }).alive = false;
    },
  } as unknown as SceneApi;

  const setKeys = (t: number): void => {
    const sample = (keys: readonly HandKey[], out: { position: THREE.Vector3; quaternion: THREE.Quaternion }) => {
      let i = keys.length - 1;
      while (i > 0 && keys[i]!.t > t) i--;
      const w = wristOf(keys[i]!);
      out.position.copy(w.p);
      out.quaternion.copy(w.q);
    };
    sample(headRip.left, L);
    sample(headRip.right, R);
  };

  return {
    api, L, R, bones, camera, heldTargets, releaseVels, severedCalls,
    getSilencedCount: () => silencedCount, setKeys, getLoose: () => lastLoose,
  };
}

describe('the headRip scene: hooks, 180-deg twist, held severed head, and sweep guard', () => {
  it('twists HB.neck + HB.head a full 180 deg at SNAP, silences voice, holds severed head cleanly, and tosses at THROW', () => {
    const m = fakeApi();
    const baseHeadY = m.bones[HB.head]!.position.y;
    headRip.hooks!.begin!(m.api);

    const dt = 1 / 60;
    const fwd = new THREE.Vector3();
    const qHeadW = new THREE.Quaternion();
    let headFacingAtSnapZ = 1;

    for (let t = 0; t <= LENGTH + 1e-4; t += dt) {
      m.setKeys(t);
      if (t >= SNAP && t - dt < SNAP) headRip.hooks!.cue!(m.api, 'snap');
      if (t >= RIP && t - dt < RIP) headRip.hooks!.cue!(m.api, 'rip');
      if (t >= THROW && t - dt < THROW) headRip.hooks!.cue!(m.api, 'throw');
      headRip.hooks!.frame!(m.api, t, dt);

      if (Math.abs(t - SNAP) < dt * 0.6) {
        m.bones[HB.head]!.getWorldQuaternion(qHeadW);
        fwd.set(0, 0, 1).applyQuaternion(qHeadW);
        headFacingAtSnapZ = fwd.z;
      }
    }
    headRip.hooks!.end!(m.api, false);

    // Full 180-degree head twist: local +Z face vector points straight backward (-Z)!
    expect(headRipMetrics.peakTwistDeg).toBeGreaterThanOrEqual(179.9);
    expect(headFacingAtSnapZ).toBeLessThan(-0.95);
    // Voice cut exactly once at SNAP.
    expect(m.getSilencedCount()).toBe(1);
    expect(headRipMetrics.snappedAt).toBeCloseTo(SNAP, 6);
    // Severed 'head' once, head position offset cleanly restored.
    expect(m.severedCalls).toEqual(['head']);
    expect(m.bones[HB.head]!.position.y).toBeCloseTo(baseHeadY, 6);
    // Severed head held cleanly within 2 cm of right palm and >= 0.22 m from camera.
    expect(headRipMetrics.severed).toBe(true);
    expect(headRipMetrics.heldFrames).toBeGreaterThanOrEqual(15);
    expect(headRipMetrics.holdErrCm).toBeLessThan(2);
    expect(headRipMetrics.headCamNearest).toBeGreaterThanOrEqual(HEAD_MIN_CAM - 0.02);
    // Carried high off his neck, then brought well back down before the toss (a fixed camera here: the game's own
    // follows the head up and adds to both).
    expect(headRipMetrics.liftPeak).toBeGreaterThan(0.15);
    expect(headRipMetrics.lowered).toBeGreaterThan(0.2);
    // Released at THROW with brisk linear & angular velocity.
    expect(headRipMetrics.released).toBe(true);
    expect(headRipMetrics.releaseSpeed).toBeGreaterThanOrEqual(2.8);
    expect(m.releaseVels.length).toBe(1);
    const loose = m.getLoose()!;
    expect(loose.headPart.body.lv.length()).toBeGreaterThanOrEqual(2.8);
    expect(loose.headPart.body.av.length()).toBeGreaterThan(2);
    // Thrown to the player's right (+X with this camera) and a little ahead (-Z) and up: to the side, not back at his face.
    expect(m.releaseVels[0]!.x).toBeGreaterThan(2);
    expect(m.releaseVels[0]!.z).toBeLessThan(-1);
    expect(m.releaseVels[0]!.y).toBeGreaterThan(0.5);
    expect(m.releaseVels[0]!.x).toBeGreaterThan(-m.releaseVels[0]!.z);
  });

  it('the severed head leaves his neck exactly where it was drawn: it goes with the hand on the rip frame, rigid in the fist after', () => {
    const m = fakeApi();
    headRip.hooks!.begin!(m.api);
    const dt = 1 / 60;
    const before = new THREE.Vector3();
    const beforeQ = new THREE.Quaternion();
    const palmBefore = new THREE.Vector3();
    const moved = new THREE.Vector3();
    let jump = NaN, turn = NaN, rose = NaN;
    const held: { p: THREE.Vector3; q: THREE.Quaternion; palm: THREE.Vector3; hq: THREE.Quaternion }[] = [];
    for (let t = 0; t < THROW - 1e-6; t += dt) {
      m.setKeys(t);
      const ripNow = t >= RIP && t - dt < RIP;
      if (ripNow) {
        // His twisted head as last drawn on his shoulders.
        m.bones[HB.head]!.getWorldPosition(before);
        m.bones[HB.head]!.getWorldQuaternion(beforeQ);
        headRip.hooks!.cue!(m.api, 'rip');
      }
      headRip.hooks!.frame!(m.api, t, dt);
      const loose = m.getLoose();
      if (ripNow && loose) {
        // The hands are already on their way up (an explosive start): the head has moved exactly as far as the palm has.
        moved.copy(palmOf(m.R.position, m.R.quaternion, new THREE.Vector3())).sub(palmBefore);
        rose = moved.y;
        jump = loose.headPart.body.pos.clone().sub(before).sub(moved).length();
        turn = loose.headPart.body.rot.angleTo(beforeQ);
      }
      palmOf(m.R.position, m.R.quaternion, palmBefore);
      if (loose && t >= APEX) {
        held.push({
          p: loose.headPart.body.pos.clone(), q: loose.headPart.body.rot.clone(),
          palm: palmOf(m.R.position, m.R.quaternion, new THREE.Vector3()), hq: m.R.quaternion.clone(),
        });
      }
    }
    expect(rose).toBeGreaterThan(0.02);
    expect(jump).toBeLessThan(0.015);
    expect(turn).toBeLessThan(0.2);
    // From the apex on the head is fixed in the hand: the same turn against the wrist, the same spot against the palm.
    expect(held.length).toBeGreaterThan(10);
    const rel0 = held[0]!.hq.clone().invert().multiply(held[0]!.q);
    const at0 = held[0]!.p.clone().sub(new THREE.Vector3(0, 1.7, 0).add(held[0]!.palm)).applyQuaternion(held[0]!.q.clone().invert());
    for (const h of held) {
      expect(h.hq.clone().invert().multiply(h.q).angleTo(rel0)).toBeLessThan(1e-3);
      const at = h.p.clone().sub(new THREE.Vector3(0, 1.7, 0).add(h.palm)).applyQuaternion(h.q.clone().invert());
      expect(at.distanceTo(at0)).toBeLessThan(1e-3);
    }
  });

  it('clamped over his ears, the fingers run round behind his head along the line of sight; the palms stay on their anchors', () => {
    const m = fakeApi();
    headRip.hooks!.begin!(m.api);
    const t = (GRAB + LOAD) / 2;
    m.setKeys(t);
    const palmL = palmOf(m.L.position, m.L.quaternion, new THREE.Vector3());
    const palmR = palmOf(m.R.position, m.R.quaternion, new THREE.Vector3());
    headRip.hooks!.frame!(m.api, t, 1 / 60);
    for (const [h, palm] of [[m.L, palmL], [m.R, palmR]] as const) {
      const now = palmOf(h.position, h.quaternion, new THREE.Vector3());
      expect(now.distanceTo(palm)).toBeLessThan(1e-6);
      const fingers = new THREE.Vector3(0, 0, -1).applyQuaternion(h.quaternion);
      expect(fingers.dot(now.clone().normalize())).toBeGreaterThan(0.995);
    }
    // Not once the wrench has begun.
    const later = (LOAD + SNAP) / 2 + 0.03;
    m.setKeys(later);
    const q = m.L.quaternion.clone();
    headRip.hooks!.frame!(m.api, later, 1 / 60);
    expect(m.L.quaternion.angleTo(q)).toBeLessThan(1e-6);
  });

  it('does not touch freed Rapier bodies if Gore.sweep freezes/sinks the held severed head before THROW', () => {
    const m = fakeApi();
    headRip.hooks!.begin!(m.api);
    let frozen = false;
    const assertNotFrozen = () => {
      if (frozen) throw new Error('wrote to freed Rapier body');
    };
    const dt = 1 / 60;
    for (let t = 0; t <= LENGTH + 1e-4; t += dt) {
      m.setKeys(t);
      if (t >= SNAP && t - dt < SNAP) headRip.hooks!.cue!(m.api, 'snap');
      if (t >= RIP && t - dt < RIP) {
        headRip.hooks!.cue!(m.api, 'rip');
        const loose = m.getLoose()!;
        const b = loose.headPart.body;
        const origT = b.setTranslation;
        const origR = b.setRotation;
        const origL = b.setLinvel;
        const origA = b.setAngvel;
        b.setTranslation = v3 => { assertNotFrozen(); return origT(v3); };
        b.setRotation = q => { assertNotFrozen(); return origR(q); };
        b.setLinvel = v3 => { assertNotFrozen(); return origL(v3); };
        b.setAngvel = v3 => { assertNotFrozen(); return origA(v3); };
        const origDrive = loose.rag.drive;
        loose.rag.drive = () => { assertNotFrozen(); origDrive(); };
      }
      if (t >= HOLD && t - dt < HOLD) {
        const loose = m.getLoose()!;
        frozen = true;
        loose.rag.active = false;
        loose.sinking = t;
      }
      if (t >= THROW && t - dt < THROW) headRip.hooks!.cue!(m.api, 'throw');
      headRip.hooks!.frame!(m.api, t, dt);
    }
    headRip.hooks!.end!(m.api, false);
    expect(frozen).toBe(true);
    expect(headRipMetrics.released).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------
// Integration on the real Outpost + Executions
// ---------------------------------------------------------------------------------------------

function rigCharacter(id: EnemyId, at?: THREE.Vector3): CharacterInstance {
  const rig = rigFor(archetypeById(id));
  const root = new THREE.Group();
  if (at) root.position.copy(at);
  const bones = rig.bones.map(() => new THREE.Bone());
  rig.bones.forEach((def, i) => {
    bones[i]!.position.set(...def.offset);
    (def.parent >= 0 ? bones[def.parent]! : root).add(bones[i]!);
  });
  root.updateMatrixWorld(true);
  return {
    root, bones, rig, archetype: id,
    severed: new Set<GoreRegion>(), props: [],
    anim: { update() {}, trigger() {}, blendFrom() {}, scriptPosture() {} },
    update() {}, setLod() {},
    setLookAt() {}, setLook() {}, attachProp() {}, detachProp() {}, addWound() {}, hideLimb() {},
  } as unknown as CharacterInstance;
}

function game() {
  const ctx = makeCtx();
  const log: { t: number; what: string }[] = [];
  let started = 0;
  const at = () => ctx.time.playerElapsed - started;
  const rec = (what: string) => log.push({ t: at(), what });

  const player = {
    position: new THREE.Vector3(0, 0, 5.6),
    eye: new THREE.Vector3(0, 1.72, 5.6),
    forward: new THREE.Vector3(0, 0, -1),
    velocity: new THREE.Vector3(),
    yaw: 0, pitch: 0, alive: true, state: 'ground', parked: false, grace: 0,
    health: 60, maxHealth: 100, armor: 10, maxArmor: 100,
    park(p: THREE.Vector3) { this.parked = true; this.carry(p); },
    carry(p: THREE.Vector3) { this.position.copy(p); this.eye.set(p.x, p.y + 1.72, p.z); },
    unpark(g = 0) { this.parked = false; this.grace = g; },
    heal(n: number) { this.health = Math.min(this.maxHealth, this.health + n); },
    addArmor(n: number) { this.armor = Math.min(this.maxArmor, this.armor + n); },
    takeDamage(d: { amount: number }) {
      if (this.parked || this.grace > 0) return;
      this.health = Math.max(0, this.health - d.amount);
      ctx.events.emit('player:damaged', { amount: d.amount, from: new THREE.Vector3() } as never);
    },
  };
  (ctx as unknown as { player: typeof player }).player = player;

  const cam = new THREE.PerspectiveCamera(90, 1.6);
  const viewCam = new THREE.PerspectiveCamera(75, 1.6);
  const beforeDraw = new Set<() => void>();
  (ctx as unknown as { render: unknown }).render = {
    ...ctx.render, scene: new THREE.Scene(), camera: cam, viewCamera: viewCam, beforeDraw,
    materials: { patch: <T>(m: T) => m },
  };
  (ctx as unknown as { camera: unknown }).camera = {
    addTrauma: (n: number) => rec(`camera.addTrauma(${n})`),
    kick: (a: number, b: number) => rec(`camera.kick(${a},${b})`),
    fovPunch: (a: number, b: number) => rec(`camera.fovPunch(${a},${b})`),
  };
  (ctx as unknown as { audio: unknown }).audio = {
    play: (id: string) => rec(id),
    duck() {},
  };
  (ctx as unknown as { fx: unknown }).fx = {
    bloodHit: () => rec('fx.bloodHit'),
    muzzleFlash: () => rec('fx.muzzleFlash'),
    sparks: () => {},
  };
  const severedRegions: { t: number; region: GoreRegion }[] = [];
  const holdCalls: { t: number; target: THREE.Vector3 | null; vel?: THREE.Vector3 }[] = [];
  const gore = {
    headshot: vi.fn(),
    ragdoll: vi.fn(),
    fling: vi.fn(),
    wound: vi.fn(),
    sever: vi.fn((char: CharacterInstance, region: GoreRegion) => {
      severedRegions.push({ t: at(), region });
      (char.severed as Set<GoreRegion>).add(region);
      return { regions: [region], stump: new THREE.Vector3(), limb: { distance: 0, point: new THREE.Vector3(), normal: new THREE.Vector3(0, 1, 0), handle: {}, bone: HB.neck, region } };
    }),
    holdPart: vi.fn((_hit: unknown, target: THREE.Vector3 | null, vel?: THREE.Vector3) => {
      holdCalls.push({ t: at(), target: target ? target.clone() : null, vel: vel?.clone() });
      return target !== null;
    }),
    downed: () => null,
    giveBack: () => false,
    update: () => {},
    clear: () => {},
  };
  (ctx as unknown as { gore: unknown }).gore = gore;
  (ctx as unknown as { physics: unknown }).physics = {
    ...ctx.physics,
    radialListeners: new Set(),
    bandListeners: new Set(),
    preStep: new Set(),
    raycast: (o: THREE.Vector3, d: THREE.Vector3) => (d.y < -0.5 ? { distance: o.y, point: new THREE.Vector3(o.x, 0, o.z), normal: new THREE.Vector3(0, 1, 0) } : null),
    raycastInto: (o: THREE.Vector3, d: THREE.Vector3, max: number, _mask: number, out: { distance: number; point: THREE.Vector3 }) => {
      if (d.y >= 0) return false;
      const t = o.y / -d.y;
      if (t > max) return false;
      out.distance = t;
      out.point.set(o.x + d.x * t, 0, o.z + d.z * t);
      return true;
    },
    overlapCapsule: () => false,
    sweepCapsule: () => null,
  };
  (ctx as unknown as { weapons: unknown }).weapons = {
    current: 'crowbar',
    setHolstered: (on: boolean) => rec(`holster(${on})`),
  };
  const bone = () => ({ position: new THREE.Vector3(), quaternion: new THREE.Quaternion() });
  const hands = {
    owns: false,
    L: { position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), shown: false, pose: new Float32Array(20), trigger: 0 },
    R: { position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), shown: false, pose: new Float32Array(20), trigger: 0 },
    endL: new THREE.Vector3(0, -1, 0), endR: new THREE.Vector3(0, -1, 0),
    own(on: boolean) { this.owns = on; },
    setProp: vi.fn(), setHand: vi.fn(), solve: vi.fn(), propShown: () => false, prop: vi.fn(),
    arm: () => ({ bones: [bone(), bone(), bone(), bone()] }),
  };
  (ctx as unknown as { viewmodel: unknown }).viewmodel = {
    execHands: hands,
    toView: (w: THREE.Vector3, out: THREE.Vector3) => out.copy(w).applyMatrix4(cam.matrixWorldInverse),
  };
  (ctx as unknown as { hud: unknown }).hud = { feed: () => {}, follow: () => () => {} };
  (ctx as unknown as { input: unknown }).input = { labelFor: () => 'F' };
  (ctx as unknown as { characters: unknown }).characters = {
    spawn: (id: EnemyId, atPos: THREE.Vector3) => rigCharacter(id, atPos),
    despawn: () => {},
    update: () => {},
  };
  (ctx as unknown as { progression: unknown }).progression = { isActive: () => false };
  const manager = new EnemyManager(ctx as unknown as Ctx);
  (ctx as unknown as { enemies: unknown }).enemies = manager;
  const o = manager.outpost as Outpost;
  o.init();
  const x = o.executions as Executions;
  const w = (manager as unknown as { w: { now: number } }).w;
  const origSilence = o.comms.silence.bind(o.comms);
  const silences: number[] = [];
  o.comms.silence = (e: unknown) => {
    silences.push(at());
    return origSilence(e);
  };

  const frame = (dt = 1 / 60) => {
    ctx.time.dt = ctx.time.playerDt = dt;
    ctx.time.elapsed += dt;
    ctx.time.playerElapsed += dt;
    ctx.time.frame++;
    w.now = ctx.time.elapsed;
    (manager as unknown as { sensePlayer(): void }).sensePlayer();
    if (player.grace > 0) player.grace = Math.max(0, player.grace - dt);
    x.update();
    (x as unknown as { late(): void }).late();
  };
  const run = (seconds: number) => { for (let t = 0; t < seconds; t += 1 / 60) frame(); };
  const man = (surrendered: boolean) => {
    const pos = new THREE.Vector3(0, 0, 4);
    const squad = o.muster(1, pos.clone());
    const s = o.soldierOf(o.enlistInto(squad, 'trooper', pos.clone())!)!;
    if (surrendered) {
      s.squad.leave(s);
      s.fate = 'surrender';
      o.onSurrender(s);
    } else {
      s.injuries.condition = 'mortal';
      s.injuries.mortalUntil = Infinity;
    }
    return s;
  };
  const start = (s: ReturnType<typeof man>) => {
    started = ctx.time.playerElapsed;
    return x.startOn(s, 'headRip');
  };
  return { ctx, o, x, player, hands, gore, log, silences, severedRegions, holdCalls, frame, run, man, start, now: () => ctx.time.playerElapsed - started };
}

describe('the headRip scene on the real Outpost', () => {
  let saved: ActiveContract;
  beforeAll(() => {
    saved = { ...ACTIVE };
    Object.assign(ACTIVE, pickContract('outpost', null));
  });
  afterAll(() => {
    Object.assign(ACTIVE, saved);
  });

  for (const surrendered of [false, true]) {
    it(`${surrendered ? 'kneeling' : 'standing'}: snaps neck & silences voice at 0.43 s, severs head & kills by execute_headRip (melee/head, no burst) at 0.82 s, tosses at 1.30 s, free at 1.60 s`, () => {
      const g = game();
      const s = g.man(surrendered);
      g.run(0.3);
      const kills: { t: number; k: KillEvent }[] = [];
      const ends: number[] = [];
      let hurt = 0;
      g.ctx.events.on('enemy:killed', k => kills.push({ t: g.now(), k }));
      g.ctx.events.on('execution:end', () => ends.push(g.now()));
      g.ctx.events.on('player:damaged', e => { hurt += e.amount; });
      const scale = g.ctx.time.scale;
      const health = s.e.health;

      expect(g.start(s)).toBe(true);
      expect(g.x.metrics.id).toBe('headRip');
      // Incoming fire throughout the scene and 0.5 s grace deals zero damage, time.scale never changes.
      for (let i = 0; i < Math.round(2.05 * 60); i++) {
        g.player.takeDamage({ amount: 10 });
        g.frame();
        expect(g.ctx.time.scale).toBe(scale);
      }
      expect(hurt).toBe(0);

      // Voice silenced at SNAP (0.43 s).
      expect(g.silences.some(st => Math.abs(st - SNAP) <= 1 / 60 + 1e-6)).toBe(true);

      // Head severed at RIP (0.82 s).
      expect(g.severedRegions.length).toBe(1);
      expect(g.severedRegions[0]!.region).toBe('head');
      expect(g.severedRegions[0]!.t).toBeGreaterThanOrEqual(RIP - 1e-6);
      expect(g.severedRegions[0]!.t).toBeLessThan(RIP + 1 / 60 + 1e-6);

      // Held every frame between RIP and THROW, released at THROW with velocity.
      expect(g.holdCalls.filter(h => h.target !== null).length).toBeGreaterThanOrEqual(25);
      const rel = g.holdCalls.find(h => h.target === null);
      expect(rel).toBeDefined();
      expect(rel!.t).toBeGreaterThanOrEqual(THROW - 1e-6);
      expect(rel!.t).toBeLessThan(THROW + 1 / 60 + 1e-6);
      expect(rel!.vel?.length()).toBeGreaterThanOrEqual(2.8);

      // One lethal kill at RIP via execute_headRip, melee/head, keeping severed head intact (never headshot burst!).
      expect(kills.length).toBe(1);
      expect(kills[0]!.t).toBeGreaterThanOrEqual(RIP - 1e-6);
      expect(kills[0]!.t).toBeLessThan(RIP + 1 / 60 + 1e-6);
      const d = kills[0]!.k.damage;
      expect(d.source).toBe('execute_headRip');
      expect(d.type).toBe('melee');
      expect(d.region).toBe('head');
      expect(d.amount).toBeCloseTo(health + s.e.armor + 80, 6);
      expect(g.gore.headshot).not.toHaveBeenCalled();
      expect(g.gore.ragdoll).toHaveBeenCalledTimes(1);
      expect(g.gore.fling).toHaveBeenCalledTimes(1);
      expect(g.x.metrics.kills).toBe(1);

      // Key sounds & camera trauma on their exact frames.
      const at = (what: string): number => g.log.find(l => l.what.startsWith(what))?.t ?? NaN;
      expect(Math.abs(at('exec_neck_snap') - SNAP)).toBeLessThanOrEqual(1 / 60 + 1e-6);
      expect(Math.abs(at('camera.addTrauma(0.25)') - SNAP)).toBeLessThanOrEqual(1 / 60 + 1e-6);
      expect(Math.abs(at('exec_head_strain') - GRIP_CHIN)).toBeLessThanOrEqual(1 / 60 + 1e-6);
      expect(Math.abs(at('exec_head_pop') - RIP)).toBeLessThanOrEqual(1 / 60 + 1e-6);
      expect(Math.abs(at('exec_head_rip') - (RIP + 0.008))).toBeLessThanOrEqual(1 / 60 + 1e-6);
      expect(Math.abs(at('exec_bleed_gush') - (RIP + 0.02))).toBeLessThanOrEqual(1 / 60 + 1e-6);
      expect(Math.abs(at('camera.addTrauma(0.45)') - RIP)).toBeLessThanOrEqual(1 / 60 + 1e-6);

      // Free at 1.60 s.
      expect(ends.length).toBe(1);
      expect(ends[0]!).toBeGreaterThanOrEqual(LENGTH - 1e-6);
      expect(ends[0]!).toBeLessThan(LENGTH + 1 / 60 + 1e-6);
      expect(g.player.parked).toBe(false);
      expect(g.hands.owns).toBe(false);
    });
  }

  it('aborting after SNAP and before RIP restores neck & head rotations before ragdoll handoff and leaves intact-head kill un-beheaded', () => {
    const g = game();
    const s = g.man(false);
    const neck = s.e.char.bones[HB.neck]!;
    const head = s.e.char.bones[HB.head]!;
    const origNeckQ = neck.quaternion.clone();
    const origHeadQ = head.quaternion.clone();
    const origHeadY = head.position.y;

    let neckAtRagdoll = new THREE.Quaternion();
    let headAtRagdoll = new THREE.Quaternion();
    let headYAtRagdoll = NaN;
    g.gore.ragdoll.mockImplementation(() => {
      neckAtRagdoll = neck.quaternion.clone();
      headAtRagdoll = head.quaternion.clone();
      headYAtRagdoll = head.position.y;
    });

    const kills: KillEvent[] = [];
    g.ctx.events.on('enemy:killed', (k: KillEvent) => kills.push(k));

    expect(g.start(s)).toBe(true);
    // Advance past SNAP (0.43 s) and into the pre-rip chin pull (0.72 s < RIP 0.82 s).
    for (let i = 0; i < Math.round(0.72 * 60); i++) g.frame();
    expect(s.e.alive).toBe(true);
    expect(s.e.char.severed.has('head')).toBe(false);
    // Confirm the neck & head are genuinely twisted before abort.
    expect(Math.abs(neck.quaternion.dot(origNeckQ))).toBeLessThan(0.95);
    expect(Math.abs(head.quaternion.dot(origHeadQ))).toBeLessThan(0.95);

    // Cutscene interrupts before RIP: intact-head kill must restore BOTH bone rotations & head Y BEFORE gore.ragdoll runs.
    g.x.abort('cutscene');

    expect(s.e.alive).toBe(false);
    expect(s.e.char.severed.has('head')).toBe(false);
    expect(g.severedRegions).toHaveLength(0);
    expect(g.gore.ragdoll).toHaveBeenCalledTimes(1);
    expect(Math.abs(neckAtRagdoll.dot(origNeckQ))).toBeGreaterThan(0.9999);
    expect(Math.abs(headAtRagdoll.dot(origHeadQ))).toBeGreaterThan(0.9999);
    expect(headYAtRagdoll).toBeCloseTo(origHeadY, 5);
    expect(kills).toHaveLength(1);
    const flags = {} as DeathFacts;
    expect(deathFlags(kills[0]!, s.e.char.severed.has('head'), flags)).toBe(false);
    expect(flags.beheaded).toBe(false);
  });
});
