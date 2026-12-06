/**
 * The bone spear execution (the pull that turns him side-on, a chop that breaks his upper arm, a chop that breaks his elbow
 * the wrong way and puts the bone out, his own forearm rammed through his face, a moment held up on it): its times and
 * contract, where the hands are keyed, the curves the hook drives the arm and the spear by, the measure of his arm against
 * his trunk, and the whole scene on the real Outpost with the engine pieces (gore/breaks.ts) recorded: each called once,
 * on its frame, in order, one kill, his head left on, his arm clear of his chest and never drawn over 1.15 of its length,
 * the player never hurt and the clock never scaled.
 */
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { archetypeById, rigFor } from '../../../../characters/archetypes';
import { HumanoidAnimator } from '../../../../characters/animation/HumanoidAnimator';
import { HumanoidBone as HB, type GoreRegion } from '../../../../characters/rig';
import { ACTIVE, pickContract, type ActiveContract } from '../../../../contracts/select';
import type { CharacterInstance, Ctx } from '../../../../core/contracts';
import type { EnemyId, KillEvent } from '../../../../core/gameplay';
import { buildSpike } from '../../../../gore/breaks';
import { createGoreSystem } from '../../../../gore/index';
import { LimpArm } from '../../../../gore/limpArm';
import { TestDummy } from '../../../../gore/testDummy';
import { Physics } from '../../../../physics/Physics';
import { makeCtx } from '../../../../sandbox/harness';
import { wristFrame } from '../../../../weapons/viewmodels/execution';
import { EnemyManager } from '../../../EnemyManager';
import type { Outpost } from '../../index';
import type { Executions } from '../index';
import { isSound } from '../index';
import { allowedScenes } from '../pick';
import { SCENES } from '../registry';
import { MAX_LENGTH, MAX_LENGTH_LONG, REACH, ROOT_STILL, checkScene, maxLength, type Cue, type PickFacts } from '../scene';
import boneSpear, {
  OWN,
  OWN_LEAD,
  AIMED, CHOP1, CHOP2, DEPTH, DRAW, GRAB, HAUL, HEAD_HELD, HEAD_SPEAR, HELD, HYPER, KILL_SPEC, LENGTH, LETGO, LOAD, LOADED, LOAD_BACK,
  LOAD_STEP, LUNGE, PULLED, PULL_IN, RAM, REACH_HELD, SAG_REACH, STEP_BACK, STRETCH_MOST, TAUT, THROUGH, TOP1, TOP2, TOP_HOLD, TURN_HELD,
  TURN_SPEAR, armClearance, boneSpearMetrics, headTurn, holdDip, holdOut, holdReach, segmentGap, standoff, through,
} from './boneSpear';

const sounds = { has: isSound } as unknown as ReadonlySet<string>;
const facts: PickFacts = { body: 'stand', state: 'mortal', headWhole: true, armR: true, armL: true, lane: false, weapon: 'smg', type: 'trooper' };

describe('the bone spear scene: its numbers and contract', () => {
  it('is the registry\'s boneSpear, real, for a man on his feet or his knees', () => {
    expect(SCENES.find(s => s.id === 'boneSpear')).toBe(boneSpear);
    expect(boneSpear.placeholder).toBeFalsy();
    expect(boneSpear.bodies).toEqual(['stand', 'kneel']);
  });

  it('keeps the scene contract', () => {
    expect(checkScene(boneSpear, sounds)).toEqual([]);
  });

  it('is a long scene: 2.35 s, over the 1.6 of the other bare-hand scenes and inside the 2.4 the owner allowed', () => {
    expect(boneSpear.long).toBe(true);
    expect(LENGTH).toBeCloseTo(2.35, 6);
    expect(boneSpear.length).toBe(LENGTH);
    expect(LENGTH).toBeGreaterThan(MAX_LENGTH);
    expect(MAX_LENGTH_LONG).toBe(2.4);
    expect(maxLength(boneSpear)).toBe(2.4);
    // A scene that does not ask for it keeps its own limit.
    expect(maxLength({})).toBe(1.6);
    expect(maxLength({ blade: true })).toBe(2.1);
    expect(checkScene({ ...boneSpear, long: undefined }, sounds).some(p => p.includes('length'))).toBe(true);
  });

  it('timeline: grab 0.22, held 0.42, chop 0.65, haul 0.86, taut 1.04, chop 1.24, aimed 1.56, load 1.60 to 1.71, ram and kill 1.79, through 1.85, let go 1.96, draw 2.20', () => {
    expect([GRAB, HELD, TOP1, CHOP1, HAUL, TAUT, TOP2, CHOP2, AIMED, LOAD, LOADED, RAM, THROUGH, LETGO, DRAW, LENGTH])
      .toEqual([0.22, 0.42, 0.52, 0.65, 0.86, 1.04, 1.1, 1.24, 1.56, 1.6, 1.71, 1.79, 1.85, 1.96, 2.2, 2.35]);
    const beats = [0.2, GRAB, HELD, TOP1, CHOP1, HAUL, TAUT, TOP2, CHOP2, AIMED, LOAD, LOADED, RAM, THROUGH, LETGO, DRAW, LENGTH];
    for (let i = 1; i < beats.length; i++) expect(beats[i]!).toBeGreaterThan(beats[i - 1]!);
    // The ram is the kill: nothing holds him up after it. The hand lets go while he falls.
    expect(boneSpear.killAt).toBe(RAM);
    expect(LETGO - RAM).toBeLessThanOrEqual(0.2);
    expect(LETGO).toBeGreaterThan(THROUGH);
    expect(boneSpear.drawAt).toBe(DRAW);
    expect(boneSpear.tail ?? 0).toBe(0);
    // His arm hangs shattered for 0.2 s before it is hauled out.
    expect(HAUL - CHOP1).toBeGreaterThanOrEqual(0.2);
  });

  it('each chop starts over the player\'s head, out of the top of the screen, is held there, and comes down the whole arm in 0.07 s', () => {
    for (const [top, hit] of [[TOP1, CHOP1], [TOP2, CHOP2]] as const) {
      const keys = boneSpear.right;
      const a = keys.find(k => Math.abs(k.t - top) < 1e-9)!;
      const b = keys[keys.indexOf(a) + 1]!;
      const land = keys.find(k => Math.abs(k.t - hit) < 1e-9)!;
      if (!('view' in a.at) || !('view' in b.at) || !('view' in land.at)) throw new Error('chop keys are view keys');
      // Over the head: the palm 15 cm and more above the top edge of the screen at its depth (the field of view is 80).
      const [, y, z] = a.at.view;
      const topEdge = Math.abs(z) * Math.tan(THREE.MathUtils.degToRad((boneSpear.fov ?? 70) / 2));
      expect(y).toBeGreaterThan(topEdge + 0.15);
      // Fingers up: the hand's long axis is up out of the screen, a little back.
      expect(a.fingers[1]).toBeGreaterThan(0.8);
      // Held there: a second key `TOP_HOLD` later within 1.5 cm of the first.
      expect(b.t - a.t).toBeCloseTo(TOP_HOLD, 6);
      expect(TOP_HOLD).toBeGreaterThanOrEqual(0.05);
      expect(new THREE.Vector3(...a.at.view).distanceTo(new THREE.Vector3(...b.at.view))).toBeLessThan(0.015);
      // Down the whole arm: half a metre and more of drop, in under 0.1 s, speeding up all the way.
      expect(a.at.view[1] - land.at.view[1]).toBeGreaterThan(0.5);
      expect(hit - b.t).toBeLessThanOrEqual(0.08);
      expect(land.ease).toBe('in');
      expect(new THREE.Vector3(...b.at.view).distanceTo(new THREE.Vector3(...land.at.view)) / (hit - b.t)).toBeGreaterThan(7);
      // The view dips with the blow: the camera's pitch goes down and its eye drops right after it lands.
      const cam = boneSpear.camera;
      const atHit = cam.find(k => Math.abs(k.t - hit) < 1e-9)!;
      const after = cam[cam.indexOf(atHit) + 1]!;
      expect(after.t - hit).toBeLessThanOrEqual(0.06);
      expect((atHit.pitch ?? 0) - (after.pitch ?? 0)).toBeGreaterThanOrEqual(0.1);
      expect((after.drop ?? 0) - (atHit.drop ?? 0)).toBeGreaterThanOrEqual(0.04);
    }
    // The second is the bigger: from higher.
    const y = (t: number) => (boneSpear.right.find(k => Math.abs(k.t - t) < 1e-9)!.at as { view: readonly number[] }).view[1]!;
    expect(y(TOP2)).toBeGreaterThan(y(TOP1));
  });

  it('the left hand takes his left wrist at the grab and every keyed spot is within reach', () => {
    const grab = boneSpear.left.find(k => Math.abs(k.t - GRAB) < 1e-9)!;
    expect('on' in grab.at && grab.at.on).toBe('wristL');
    for (const keys of [boneSpear.left, boneSpear.right]) {
      for (const k of keys) {
        if (!('view' in k.at)) continue;
        const [x, yy, z] = k.at.view;
        if (yy > -0.4) expect(Math.hypot(x, yy, z)).toBeLessThanOrEqual(REACH + 1e-6);
      }
      const last = keys[keys.length - 1]!;
      expect(last.t).toBeLessThanOrEqual(DRAW);
      expect('view' in last.at && last.at.view[1]).toBeLessThanOrEqual(-0.4);
    }
    // The right hand is out of the picture for the spear: the left does it alone.
    const after = boneSpear.right.filter(k => k.t >= AIMED - 0.03);
    expect(after.length).toBeGreaterThan(0);
    for (const k of after) expect('view' in k.at && k.at.view[1]).toBeLessThanOrEqual(-0.4);
  });

  it('needs his head and the arm at the player\'s right hand; never plays with the katana out when a katana scene can', () => {
    expect(boneSpear.allowed!(facts)).toBe(true);
    expect(boneSpear.allowed!({ ...facts, headWhole: false })).toBe(false);
    expect(boneSpear.allowed!({ ...facts, armR: false })).toBe(false);
    expect(boneSpear.allowed!({ ...facts, armL: false })).toBe(true);
    expect(boneSpear.weapons).toBeUndefined();
    // In the ordinary pool for a standing and a kneeling man, and not offered for one on the floor.
    expect(allowedScenes(SCENES, facts).includes(boneSpear)).toBe(true);
    expect(allowedScenes(SCENES, { ...facts, body: 'kneel', state: 'surrendered' }).includes(boneSpear)).toBe(true);
    expect(allowedScenes(SCENES, { ...facts, body: 'floor', state: 'floor' }).includes(boneSpear)).toBe(false);
  });

  it('the pull turns him side-on and draws him half a step in; the spear turns him further', () => {
    const at = (t: number) => boneSpear.victim.find(k => Math.abs(k.t - t) < 1e-9)! as { yaw?: number; pull?: number };
    // Square on at the grab; by the hold his left shoulder is toward the player (a negative turn) by 60 degrees and more.
    expect(at(GRAB).yaw).toBe(0);
    expect(at(HELD).yaw).toBe(-TURN_HELD);
    expect(THREE.MathUtils.radToDeg(TURN_HELD)).toBeGreaterThan(60);
    expect(THREE.MathUtils.radToDeg(TURN_HELD)).toBeLessThan(80);
    expect(at(HELD).pull).toBe(PULL_IN);
    expect(PULL_IN).toBeGreaterThanOrEqual(0.15);
    // His turn leads the pull: nine tenths of it is done half way through.
    const lead = boneSpear.victim.find(k => k.t > GRAB && k.t < HELD)! as { t: number; yaw?: number };
    expect(lead.t).toBeLessThanOrEqual((GRAB + HELD) / 2 + 1e-9);
    expect(-lead.yaw! / TURN_HELD).toBeGreaterThanOrEqual(0.85);
    // Every key from the hold to the second chop keeps him turned at least that far.
    for (const k of boneSpear.victim as readonly { t: number; yaw?: number }[]) if (k.t >= HELD) expect(-(k.yaw ?? 0)).toBeGreaterThanOrEqual(TURN_HELD - 1e-9);
    expect(TURN_SPEAR).toBeGreaterThan(TURN_HELD);
    // His head comes back over his shoulder: three-quarters to the player at the ram, never square on, never further than a neck goes.
    expect(headTurn(GRAB)).toBe(0);
    expect(headTurn(HELD)).toBeCloseTo(HEAD_HELD, 6);
    expect(headTurn(RAM)).toBeCloseTo(HEAD_SPEAR, 6);
    expect(HEAD_SPEAR).toBeLessThanOrEqual(1.2);
    const facing = THREE.MathUtils.radToDeg(TURN_SPEAR - HEAD_SPEAR);
    expect(facing).toBeGreaterThan(40);
    expect(facing).toBeLessThan(75);
  });

  it('his root is still for ROOT_STILL before the ram, which is the kill, and no key sets `drop` (a kneeling man stays on his knees)', () => {
    const keys = boneSpear.victim as readonly { t: number; yaw?: number; pull?: number; lift?: number }[];
    const still = keys.filter(k => k.t >= AIMED - 0.15);
    expect(still.length).toBeGreaterThanOrEqual(3);
    for (const k of still) expect([k.yaw, k.pull, k.lift]).toEqual([still[0]!.yaw, still[0]!.pull, still[0]!.lift]);
    // The last key is `ROOT_STILL` before the ram: from the ram he is his ragdoll's, and nothing poses him after it.
    expect(keys[keys.length - 1]!.t).toBeCloseTo(RAM - ROOT_STILL, 9);
    for (const k of boneSpear.victim) expect('drop' in k.shape).toBe(false);
    // From the grab on his left arm is the scene's: every key leaves it out of his own posture.
    for (const k of boneSpear.victim) if (k.t >= GRAB) expect(k.shape.rightOnly).toBe(1);
  });

  it('the player gives ground as he is pulled in, rocks back with the load, and takes it back with the lunge', () => {
    const s = boneSpear.steps!;
    expect(Math.min(...s.map(k => k.fwd))).toBeCloseTo(-(STEP_BACK + LOAD_STEP), 6);
    expect(s[s.length - 1]!.fwd).toBeCloseTo(-(STEP_BACK + LOAD_STEP - LUNGE), 6);
    expect(s.every(k => k.right === 0)).toBe(true);
    // Back with the pull, not before the grab; back again with the load; the lunge lands with the ram.
    expect(s[0]!).toMatchObject({ t: GRAB, fwd: 0 });
    expect(s.find(k => k.fwd === -STEP_BACK)!.t).toBe(HELD);
    expect(s.find(k => Math.abs(k.fwd + STEP_BACK + LOAD_STEP) < 1e-9)!.t).toBe(LOADED);
    const lunge = s.find(k => Math.abs(k.fwd + (STEP_BACK + LOAD_STEP - LUNGE)) < 1e-9)!;
    expect(Math.abs(lunge.t - RAM)).toBeLessThanOrEqual(0.05);
    expect(LUNGE).toBeGreaterThanOrEqual(0.15);
    // He comes in about as far as the player goes back: his shoulder, turned toward the player, stays out of the lens.
    expect(Math.abs(STEP_BACK - PULL_IN)).toBeLessThanOrEqual(0.05);
  });

  it('the kill is the ram: blunt, to the head (the damage model leaves a clubbed head on), dealt by the cue, along the tunnel', () => {
    expect(boneSpear.kill).toBeNull();
    expect(boneSpear.cues.some(c => 'call' in c && c.call === 'ram' && c.t === RAM)).toBe(true);
    expect(boneSpear.cues.filter(c => 'call' in c).map(c => (c as { call: string }).call)).toEqual(['chop1', 'chop2', 'ram']);
    expect(KILL_SPEC.type).toBe('melee');
    expect(KILL_SPEC.region).toBe('head');
    expect(KILL_SPEC.gib).toBeFalsy();
    expect(KILL_SPEC.slice).toBeUndefined();
    // Straight in through his face, in his body's axes: his head is turned `HEAD_SPEAR` back over his left shoulder. The
    // blow and the throw both go that way: he carries on the way the arm was going.
    const along = new THREE.Vector3(-Math.sin(HEAD_SPEAR), 0, -Math.cos(HEAD_SPEAR));
    expect(new THREE.Vector3(...KILL_SPEC.dir).normalize().dot(along)).toBeGreaterThan(0.98);
    expect(new THREE.Vector3(...KILL_SPEC.fling!.dir).normalize().dot(along)).toBeGreaterThan(0.99);
    expect(KILL_SPEC.fling!.speed).toBeGreaterThanOrEqual(2.2);
    // And away from the player: taken back into the player's axes (he is turned `TURN_SPEAR`), it has no part toward them.
    const [x, , z] = KILL_SPEC.fling!.dir;
    expect(-x * Math.sin(-TURN_SPEAR) + z * Math.cos(-TURN_SPEAR)).toBeLessThan(0);
  });

  it('cues: each blow has its call, its own sound, a shake that grows, and his scream; the camera is level at the end', () => {
    const at = (t: number): Cue[] => boneSpear.cues.filter(c => Math.abs(c.t - t) < 1e-6);
    const snd = (t: number, id: string) => at(t).some(c => 'sound' in c && c.sound === id);
    expect(at(0.05).some(c => 'say' in c && c.say === 'victim')).toBe(true);
    expect(at(CHOP1).some(c => 'call' in c && c.call === 'chop1')).toBe(true);
    expect(snd(CHOP1, 'exec_chop_break')).toBe(true);
    expect(at(CHOP2).some(c => 'call' in c && c.call === 'chop2')).toBe(true);
    expect(snd(CHOP2, 'exec_elbow_snap')).toBe(true);
    expect(snd(RAM, 'exec_skull_through')).toBe(true);
    expect(snd(RAM, 'exec_skull_puncture')).toBe(true);
    expect(snd(RAM + 0.05, 'exec_bleed_gush')).toBe(true);
    expect(snd(CHOP1 + 0.03, 'vox_scream')).toBe(true);
    expect(snd(CHOP2 + 0.03, 'vox_scream')).toBe(true);
    const shake = (t: number) => (at(t).find(c => 'shake' in c) as { shake: number }).shake;
    expect(shake(CHOP1)).toBeLessThan(shake(CHOP2));
    expect(shake(CHOP2)).toBeLessThan(shake(RAM));
    // A whoosh before each blow, in the wind-up's fall.
    for (const hit of [CHOP1, CHOP2]) expect(boneSpear.cues.some(c => 'sound' in c && c.sound === 'knife_swing' && c.t < hit && c.t > hit - 0.12)).toBe(true);
    for (const c of boneSpear.cues) if ('sound' in c) expect(isSound(c.sound)).toBe(true);
    const cam = boneSpear.camera[boneSpear.camera.length - 1]!;
    expect([cam.yaw ?? 0, cam.pitch ?? 0, cam.drop ?? 0]).toEqual([0, 0, 0]);
    expect(cam.t).toBeLessThanOrEqual(LENGTH);
    // The owner's layers (2026-12-06) over the game's own, each with its hit on its frame: the grab's snap and the hardest
    // tug of the pull, the wooshes ending on their blows, the breaks and the ram on theirs, his screams just after.
    const own = (id: string): number => boneSpear.cues.find(c => 'sound' in c && c.sound === id)!.t;
    expect(own(OWN.grab) + OWN_LEAD.grab).toBeCloseTo(GRAB, 6);
    expect(own(OWN.pull) + OWN_LEAD.pull).toBeCloseTo(HELD, 6);
    expect(own(OWN.chop1_woosh)).toBeLessThan(CHOP1);
    expect(own(OWN.chop2_woosh) + OWN_LEAD.chop2_woosh).toBeCloseTo(CHOP2, 6);
    expect(own(OWN.elbow_break) + OWN_LEAD.elbow_break).toBeCloseTo(CHOP2, 6);
    for (const id of [OWN.chop1_impact, OWN.upper_break]) expect(own(id)).toBe(CHOP1);
    for (const id of [OWN.ram_impact, OWN.face_burst]) expect(own(id)).toBe(RAM);
    expect(own(OWN.upper_scream)).toBe(CHOP1 + 0.03);
    expect(own(OWN.elbow_scream)).toBe(CHOP2 + 0.03);
    expect(own(OWN.face_woosh)).toBe(LOAD);
    expect(own(OWN.gurgle)).toBeGreaterThan(RAM);
    // Layered, not replacing: the game's own sounds for the same blows are still there, under them.
    for (const id of Object.values(OWN)) expect(isSound(id)).toBe(true);
    // Nothing in it scales time: no cue is a slow-motion or a hit-stop (the contract has none to give).
    for (const c of boneSpear.cues) expect(Object.keys(c).some(k => /slow|stop|scale/i.test(k))).toBe(false);
  });
});

describe('the curves the hook drives', () => {
  it('the load: aimed 5 cm off his face, drawn back 20 to 25 cm in 0.10 to 0.12 s, then in, faster all the way, never in before the ram', () => {
    expect(standoff(AIMED)).toBeCloseTo(0.05, 6);
    expect(standoff(LOAD)).toBeCloseTo(0.05, 6);
    expect(standoff(LOADED)).toBeCloseTo(0.05 + LOAD_BACK, 6);
    expect(LOAD_BACK).toBeGreaterThanOrEqual(0.2);
    expect(LOAD_BACK).toBeLessThanOrEqual(0.25);
    expect(LOADED - LOAD).toBeGreaterThanOrEqual(0.1);
    expect(LOADED - LOAD).toBeLessThanOrEqual(0.12 + 1e-9);
    // It draws back all the way through the load, most of it early.
    let prev = standoff(LOAD);
    for (let t = LOAD + 1 / 120; t <= LOADED; t += 1 / 120) {
      expect(standoff(t)).toBeGreaterThanOrEqual(prev - 1e-9);
      prev = standoff(t);
    }
    expect(standoff((LOAD + LOADED) / 2) - standoff(LOAD)).toBeGreaterThan(LOAD_BACK * 0.7);
    // Then in: each step covers more than the last, and it is never at his face before the ram.
    prev = standoff(LOADED);
    let step = 0;
    for (let t = LOADED + 1 / 120; t < RAM; t += 1 / 120) {
      const s = standoff(t);
      expect(s).toBeGreaterThan(0);
      expect(s).toBeLessThanOrEqual(prev + 1e-9);
      expect(prev - s).toBeGreaterThanOrEqual(step - 1e-9);
      step = prev - s;
      prev = s;
    }
    expect(RAM - LOADED).toBeLessThanOrEqual(0.1);
    expect(standoff(RAM)).toBe(0);
    expect(standoff(RAM + 0.2)).toBe(0);
  });

  it('through his head in 0.06 s from the ram, most of it at once', () => {
    expect(through(RAM)).toBe(0);
    expect(through(RAM + 0.02)).toBeGreaterThan(0.6);
    expect(through(THROUGH)).toBe(1);
    expect(through(THROUGH + 1)).toBe(1);
    expect(THROUGH - RAM).toBeCloseTo(0.06, 6);
    // Its depth leaves the bone end well out behind him: the back of his skull is 0.22 m in, the bone end 0.13 long.
    expect(DEPTH + 0.13 - 0.22).toBeGreaterThanOrEqual(0.1);
    expect(DEPTH).toBeLessThan(0.22);
  });

  it('his arm is held straight for the first chop, hangs when it is shattered, is hauled out a little past straight for the second, and let in as the elbow goes', () => {
    const up = 0.3, fore = 0.25;
    expect(holdReach(HELD, up, fore)).toBeCloseTo(REACH_HELD * (up + fore), 6);
    expect(holdReach(CHOP1, up, fore)).toBeCloseTo(REACH_HELD * (up + fore), 6);
    // Straight, to a hair: he "pulls the arm straight".
    expect(REACH_HELD).toBeGreaterThanOrEqual(0.97);
    expect(REACH_HELD).toBeLessThan(1);
    // Shattered: within 0.07 s the wrist is let in, and it stays in until the haul; the arm is let down and further out
    // from his chest while it hangs.
    expect(holdReach(CHOP1 + 0.07, up, fore)).toBeCloseTo(SAG_REACH * (up + fore), 6);
    expect(holdReach(HAUL - 0.01, up, fore)).toBeCloseTo(SAG_REACH * (up + fore), 6);
    expect(SAG_REACH).toBeLessThan(REACH_HELD - 0.05);
    expect(holdDip(HAUL - 0.01)).toBeLessThan(holdDip(CHOP1) - 0.1);
    expect(holdOut(HAUL - 0.01)).toBeGreaterThan(holdOut(CHOP1));
    expect(holdDip(TAUT)).toBeCloseTo(holdDip(CHOP1), 6);
    expect(holdOut(TAUT)).toBeCloseTo(holdOut(CHOP1), 6);
    // Hauled out: slack most of the way (half way through the haul it has only a quarter of the way to go out), straight at the end.
    const sag = SAG_REACH * (up + fore), out = fore + up * PULLED;
    expect(holdReach((HAUL + TAUT) / 2, up, fore)).toBeCloseTo(sag + (out - sag) * 0.25, 6);
    expect(holdReach(TAUT, up, fore)).toBeCloseTo(out, 6);
    expect(holdReach(CHOP2, up, fore)).toBeGreaterThan(up + fore);
    // Never asked to be longer than the cap on its stretch.
    expect(PULLED).toBeGreaterThan(1);
    expect(PULLED).toBeLessThanOrEqual(STRETCH_MOST);
    expect(STRETCH_MOST).toBe(1.15);
    // With the elbow the wrong way the wrist is let in far enough that the upper arm is within its own length.
    const after = holdReach(CHOP2 + 0.1, up, fore);
    const upperNeeds = Math.hypot(after - fore * Math.cos(HYPER), fore * Math.sin(HYPER));
    expect(upperNeeds / up).toBeLessThanOrEqual(STRETCH_MOST);
    expect(HYPER).toBeGreaterThan(0.5);
  });

  it('measures the gap between two segments, and his arm against his trunk', () => {
    const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    // Crossing lines a metre apart; parallel ones; end to end; a point and a line.
    expect(segmentGap(v(-1, 0, 0), v(1, 0, 0), v(0, 1, -1), v(0, 1, 1))).toBeCloseTo(1, 9);
    expect(segmentGap(v(0, 0, 0), v(1, 0, 0), v(0, 0.3, 0), v(1, 0.3, 0))).toBeCloseTo(0.3, 9);
    expect(segmentGap(v(0, 0, 0), v(1, 0, 0), v(2, 0, 0), v(3, 0, 0))).toBeCloseTo(1, 9);
    expect(segmentGap(v(0.5, 2, 0), v(0.5, 2, 0), v(0, 0, 0), v(1, 0, 0))).toBeCloseTo(2, 9);
    expect(segmentGap(v(0, 0, 0), v(1, 1, 0), v(0, 1, 0), v(1, 0, 0))).toBeCloseTo(0, 9);

    // A man facing +Z. His left arm straight out in front of his shoulder is clear of his trunk; drawn across his chest
    // to his right side it is inside it; the same arm out to his left is clear by more.
    const char = rigCharacter('trooper');
    const b = char.bones;
    const shoulder = new THREE.Vector3().setFromMatrixPosition(b[HB.upperArmL]!.matrixWorld);
    const arm = (dir: THREE.Vector3) => {
      const d = dir.clone().normalize();
      return armClearance(char, shoulder, shoulder.clone().addScaledVector(d, 0.3), shoulder.clone().addScaledVector(d, 0.55));
    };
    const front = arm(v(0, 0, 1));
    const across = arm(v(-1, -0.25, 0.25));
    const side = arm(v(1, 0, 0.2));
    expect(front).toBeGreaterThan(0);
    expect(across).toBeLessThan(-0.03);
    expect(side).toBeGreaterThan(front);
  });
});

// ---------------------------------------------------------------------------------------------
// On the real Outpost and Executions (the harness of headRip.test.ts, with gore's breaks recorded)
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
    update() {}, setLod() {}, fracture: vi.fn(() => true),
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

  const cam = new THREE.PerspectiveCamera(80, 1.6);
  const viewCam = new THREE.PerspectiveCamera(80, 1.6);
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
  (ctx as unknown as { audio: unknown }).audio = { play: (id: string) => rec(id), duck() {} };
  (ctx as unknown as { fx: unknown }).fx = { bloodHit: () => rec('fx.bloodHit'), muzzleFlash: () => {}, sparks: () => {} };

  // Gore's breaks, recorded: a real arm (it is pure), the rest noted with the scene time.
  const arms: LimpArm[] = [];
  const calls: { t: number; what: string; depth?: number; dir?: THREE.Vector3; from?: THREE.Vector3; also?: number }[] = [];
  const breaks = {
    arm: vi.fn((char: CharacterInstance, side: 'L' | 'R') => {
      const a = new LimpArm().take(char, side);
      arms.push(a);
      calls.push({ t: at(), what: `arm ${side}` });
      return a;
    }),
    compound: vi.fn((_c: CharacterInstance, side: 'L' | 'R', dir: THREE.Vector3) => {
      calls.push({ t: at(), what: `compound ${side}`, dir: dir.clone() });
      return 0.13;
    }),
    tunnel: vi.fn((_c: CharacterInstance, from: THREE.Vector3, dir: THREE.Vector3, _r?: number, also?: readonly THREE.Object3D[]) => {
      calls.push({ t: at(), what: 'tunnel', from: from.clone(), dir: dir.clone(), also: also?.length ?? 0 });
      return true;
    }),
    thread: vi.fn((_c: CharacterInstance, _a: LimpArm, from: THREE.Vector3, dir: THREE.Vector3, depth: number, mouth?: boolean) => {
      calls.push({ t: at(), what: `thread${mouth === false ? '' : ' mouth'}`, from: from.clone(), dir: dir.clone(), depth });
    }),
    lay: vi.fn(),
    drop: vi.fn((a: LimpArm) => {
      calls.push({ t: at(), what: 'drop' });
      a.release();
    }),
  };
  const gore = {
    breaks,
    headshot: vi.fn(), ragdoll: vi.fn(), fling: vi.fn(), wound: vi.fn(), sever: vi.fn(), holdPart: vi.fn(),
    downed: () => null, giveBack: () => false, update: () => {}, clear: () => {},
  };
  (ctx as unknown as { gore: unknown }).gore = gore;
  (ctx as unknown as { physics: unknown }).physics = {
    ...ctx.physics,
    radialListeners: new Set(), bandListeners: new Set(), preStep: new Set(),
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
  (ctx as unknown as { weapons: unknown }).weapons = { current: 'smg', setHolstered: (on: boolean) => rec(`holster(${on})`) };
  const bone = () => ({ position: new THREE.Vector3(), quaternion: new THREE.Quaternion() });
  const hands = {
    owns: false,
    L: { position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), shown: false, pose: new Float32Array(20), trigger: 0 },
    R: { position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), shown: false, pose: new Float32Array(20), trigger: 0 },
    endL: new THREE.Vector3(0, -1, 0), endR: new THREE.Vector3(0, -1, 0),
    own(on: boolean) { this.owns = on; },
    // As the real hand layer does it: the keys' palm, facing and fingers become the wrist's place and turn, in view space.
    setHand(side: 'L' | 'R', contact: THREE.Vector3, palm: THREE.Vector3, fingers: THREE.Vector3) {
      const h = side === 'R' ? this.R : this.L;
      wristFrame(contact, palm, fingers, h.position, h.quaternion);
    },
    setProp: vi.fn(), solve: vi.fn(), propShown: () => false, prop: vi.fn(),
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

  const placed: { e: { position: THREE.Vector3; yaw: number }; char: CharacterInstance }[] = [];
  const frame = (dt = 1 / 60) => {
    ctx.time.dt = ctx.time.playerDt = dt;
    ctx.time.elapsed += dt;
    ctx.time.playerElapsed += dt;
    ctx.time.frame++;
    w.now = ctx.time.elapsed;
    (manager as unknown as { sensePlayer(): void }).sensePlayer();
    if (player.grace > 0) player.grace = Math.max(0, player.grace - dt);
    x.update();
    // His body where the scene has him and turned as it has him, as the enemy manager poses a man each frame.
    for (const body of placed) {
      body.char.root.position.copy(body.e.position);
      body.char.root.rotation.y = body.e.yaw;
      body.char.root.updateMatrixWorld(true);
    }
    // The world camera is the player's eye, as the game's camera rig has it.
    cam.position.copy(player.eye);
    cam.rotation.set(player.pitch, player.yaw, 0, 'YXZ');
    cam.updateMatrixWorld(true);
    viewCam.updateMatrixWorld(true);
    (x as unknown as { late(): void }).late();
  };
  const man = (surrendered: boolean) => {
    const pos = new THREE.Vector3(0, 0, 4);
    const squad = o.muster(1, pos.clone());
    const s = o.soldierOf(o.enlistInto(squad, 'trooper', pos.clone())!)!;
    placed.push({ e: s.e, char: s.e.char });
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
    return x.startOn(s, 'boneSpear');
  };
  return { ctx, o, x, player, hands, gore, breaks, arms, calls, log, frame, man, start, now: at };
}

describe('the bone spear scene on the real Outpost', () => {
  let saved: ActiveContract;
  beforeAll(() => {
    saved = { ...ACTIVE };
    Object.assign(ACTIVE, pickContract('outpost', null));
  });
  afterAll(() => {
    Object.assign(ACTIVE, saved);
  });

  for (const surrendered of [false, true]) {
    it(`${surrendered ? 'kneeling' : 'standing'}: takes his arm at the grab, turns him side-on, shatters the arm at 0.65 and breaks the elbow at 1.24, loads, rams it through his head at the kill, lets go as he falls (one kill, his head left on), free at 2.35`, () => {
      const g = game();
      const s = g.man(surrendered);
      for (let i = 0; i < 18; i++) g.frame();
      const kills: { t: number; k: KillEvent }[] = [];
      const ends: number[] = [];
      let hurt = 0;
      g.ctx.events.on('enemy:killed', k => kills.push({ t: g.now(), k }));
      g.ctx.events.on('execution:end', () => ends.push(g.now()));
      g.ctx.events.on('player:damaged', e => { hurt += e.amount; });
      const scale = g.ctx.time.scale;
      const health = s.e.health;
      const frameT = 1 / 60 + 1e-6;

      expect(g.start(s)).toBe(true);
      expect(g.x.metrics.id).toBe('boneSpear');
      // Fire on the player through the scene and its 0.5 s of grace: none lands, and the clock is never scaled.
      let nearestHand = Infinity;
      const hand = new THREE.Vector3();
      for (let i = 0; i < Math.round(2.75 * 60); i++) {
        g.player.takeDamage({ amount: 10 });
        g.frame();
        expect(g.ctx.time.scale).toBe(scale);
        const t = g.now();
        if (t >= GRAB + 0.05 && t < RAM) nearestHand = Math.min(nearestHand, hand.setFromMatrixPosition(s.e.char.bones[HB.handL]!.matrixWorld).distanceTo(g.player.eye));
      }
      expect(hurt).toBe(0);

      // The engine pieces, once each, in order, on their frames.
      const call = (what: string) => g.calls.filter(c => c.what === what);
      expect(g.calls.map(c => c.what)).toEqual(['arm L', 'compound L', 'tunnel', 'thread']);
      expect(call('arm L')[0]!.t).toBeGreaterThanOrEqual(GRAB - 1e-6);
      expect(call('arm L')[0]!.t).toBeLessThan(GRAB + frameT);
      expect(call('compound L')[0]!.t).toBeGreaterThanOrEqual(CHOP2 - 1e-6);
      expect(call('compound L')[0]!.t).toBeLessThan(CHOP2 + frameT);
      expect(call('tunnel')[0]!.t).toBeGreaterThanOrEqual(RAM - 1e-6);
      expect(call('tunnel')[0]!.t).toBeLessThan(RAM + frameT);
      expect(call('thread')[0]!.t).toBeGreaterThanOrEqual(THROUGH - 1e-6);
      expect(call('thread')[0]!.t).toBeLessThan(THROUGH + frameT);
      expect(call('thread')[0]!.depth).toBeCloseTo(DEPTH * (s.e.char.rig.height / 1.85), 6);
      // It is gore's from there: the scene's end does not take the arm out of the hole.
      expect(g.breaks.drop).not.toHaveBeenCalled();

      // His arm: broken in the upper arm at the first chop, at the elbow at the second.
      const arm = g.arms[0]!;
      expect(arm.shaft).toBe(true);
      expect(arm.joint).toBe(true);
      expect(arm.hyper).toBe(HYPER);
      expect((s.e.char.fracture as ReturnType<typeof vi.fn>)).toHaveBeenCalledWith(HB.upperArmL, 'limp');
      expect(boneSpearMetrics.chop1At).toBe(CHOP1);
      expect(boneSpearMetrics.chop2At).toBe(CHOP2);
      expect(boneSpearMetrics.tunnel).toBe(true);
      expect(boneSpearMetrics.spike).toBeCloseTo(0.13, 6);

      // The tunnel goes in at his face, along the line the spear came in on, within 30 degrees of straight through.
      const head = s.e.char.bones[HB.head]!;
      const tun = call('tunnel')[0]!;
      expect(tun.dir!.length()).toBeCloseTo(1, 6);
      // Straight in through the middle of his face, front to back: his head's own line.
      expect(boneSpearMetrics.lineDeg).toBeLessThan(1);
      expect(tun.from!.distanceTo(new THREE.Vector3().setFromMatrixPosition(head.matrixWorld))).toBeLessThan(0.2);

      // The hands: the left palm was on his wrist the whole time it held him; the edge of the right hand landed on his arm.
      expect(boneSpearMetrics.gripErrCm).toBeLessThan(0.1);
      expect(boneSpearMetrics.chopErrCm).toBeLessThan(0.5);
      // The bone end was never inside his face before the tunnel was there.
      // (On its way in from the load on the last frame before: it covers the rest, and his head, in the frame of the ram.)
      expect(boneSpearMetrics.tipGap).toBeGreaterThan(0);
      expect(boneSpearMetrics.tipGap).toBeLessThan(0.05 + LOAD_BACK);
      // Kept bent the wrong way after the second chop, by at least the angle asked.
      expect(boneSpearMetrics.hyperDeg).toBeGreaterThanOrEqual(THREE.MathUtils.radToDeg(HYPER) - 1);
      // The upper arm is never drawn over the cap, and was hauled out past its own length for the second chop.
      expect(boneSpearMetrics.stretchPeak).toBeLessThanOrEqual(STRETCH_MOST + 1e-9);
      expect(boneSpearMetrics.stretchPeak).toBeGreaterThan(1.02);
      expect(arm.maxStretch).toBe(STRETCH_MOST);

      // The pull turned him side-on: when the first chop landed his chest was more than 55 degrees off square to the
      // player, and his arm was held out straight for both.
      expect(boneSpearMetrics.bladedDeg).toBeGreaterThan(55);
      expect(boneSpearMetrics.straight1).toBeGreaterThan(0.95);
      expect(boneSpearMetrics.straight1).toBeLessThanOrEqual(1);
      expect(boneSpearMetrics.straight2).toBeGreaterThan(1);
      // No clipping while his arm is held out for a chop: as a tube 9 cm across, past the shoulder, it is outside his trunk.
      expect(boneSpearMetrics.clearChopCm).toBeGreaterThanOrEqual(0);
      // And from the hold to the ram. The body here has no animator: it does not lean after its arm as the game's does
      // while the arm hangs shattered, and the "kneeling" man stands at full height under hands keyed for a man on his
      // knees, so it is allowed 2.5 cm. The game's own bodies are measured by tools/scripts/bone-spear-look.mjs
      // (docs/notes/executions.md: 1.1 cm clear standing, 3.2 kneeling).
      expect(boneSpearMetrics.clearHeldCm).toBeGreaterThanOrEqual(-2.5);
      // His hand is never nearer the eye than 0.30 m while the player has his arm.
      expect(nearestHand).toBeGreaterThanOrEqual(0.3);
      // The bone end stands out of his skull well to the side of the line of sight while he is held up on it.
      expect(boneSpearMetrics.boneSideDeg).toBeGreaterThan(40);

      // The first chop left its mark and the arm went: its elbow hung 8 cm and more under the line it had been held on,
      // and moved (it swung and flopped) while it hung and was hauled out.
      expect(boneSpearMetrics.dent).toBe(true);
      expect(boneSpearMetrics.sagCm).toBeGreaterThan(8);
      expect(boneSpearMetrics.wobbleCm).toBeGreaterThan(1);
      expect(arm.damping).toBe(7);

      // One kill, at the ram, blunt to the head: no burst, no cut, one ragdoll, thrown. No pause: nothing holds him up.
      expect(kills.length).toBe(1);
      expect(boneSpearMetrics.killedAt).toBe(RAM);
      expect(kills[0]!.t).toBeGreaterThanOrEqual(RAM - 1e-6);
      expect(kills[0]!.t).toBeLessThan(RAM + frameT);
      const d = kills[0]!.k.damage;
      expect(d.source).toBe('execute_boneSpear');
      expect(d.type).toBe('melee');
      expect(d.region).toBe('head');
      expect(d.amount).toBeCloseTo(health + s.e.armor + KILL_SPEC.over, 6);
      expect(g.gore.headshot).not.toHaveBeenCalled();
      expect(g.gore.sever).not.toHaveBeenCalled();
      expect(g.gore.ragdoll).toHaveBeenCalledTimes(1);
      expect(g.gore.fling).toHaveBeenCalledTimes(1);
      expect(s.e.char.severed.has('head')).toBe(false);
      expect(g.x.metrics.kills).toBe(1);
      // His ragdoll was made after the tunnel, on the frame of the ram, and before the forearm reached its depth: the
      // arm goes on through his head while he falls.
      const madeAt = (g.gore.ragdoll as ReturnType<typeof vi.fn>).mock.invocationCallOrder[0]!;
      expect(madeAt).toBeGreaterThan((g.breaks.tunnel as ReturnType<typeof vi.fn>).mock.invocationCallOrder[0]!);
      expect(madeAt).toBeLessThan((g.breaks.thread as ReturnType<typeof vi.fn>).mock.invocationCallOrder[0]!);
      expect(call('thread')[0]!.t - kills[0]!.t).toBeGreaterThanOrEqual(0.04);
      expect((g.breaks.lay as ReturnType<typeof vi.fn>).mock.calls.length).toBeGreaterThan(0);

      // The three new sounds on their frames, and the shakes.
      const first = (what: string): number => g.log.find(l => l.what.startsWith(what))?.t ?? NaN;
      expect(Math.abs(first('exec_chop_break') - CHOP1)).toBeLessThanOrEqual(frameT);
      expect(Math.abs(first('exec_elbow_snap') - CHOP2)).toBeLessThanOrEqual(frameT);
      expect(Math.abs(first('exec_skull_through') - RAM)).toBeLessThanOrEqual(frameT);
      expect(g.log.filter(l => l.what.startsWith('camera.addTrauma')).length).toBe(3);

      // Free once, at the end, where the lunge left the player: 12 cm back from the stand spot.
      expect(ends.length).toBe(1);
      expect(Math.abs(ends[0]! - LENGTH)).toBeLessThanOrEqual(frameT);
      expect(g.player.parked).toBe(false);
    });
  }

  it('interrupted in the load: one kill, no tunnel, his arm given back to his ragdoll', () => {
    const g = game();
    const s = g.man(false);
    for (let i = 0; i < 18; i++) g.frame();
    const kills: KillEvent[] = [];
    g.ctx.events.on('enemy:killed', k => kills.push(k));
    expect(g.start(s)).toBe(true);
    for (let i = 0; i < Math.round(1.68 * 60); i++) g.frame();
    expect(kills.length).toBe(0);
    g.ctx.events.emit('execution:abort', { reason: 'test' } as never);
    for (let i = 0; i < 10; i++) g.frame();
    expect(kills.length).toBe(1);
    expect(g.breaks.tunnel).not.toHaveBeenCalled();
    expect(g.breaks.drop).toHaveBeenCalledTimes(1);
    expect(s.e.char.bones[HB.upperArmL]!.matrixAutoUpdate).toBe(true);
    expect(s.e.char.bones[HB.foreArmL]!.matrixAutoUpdate).toBe(true);
  });

  it('interrupted before the ram: one kill, his arm given back to his ragdoll, no tunnel', () => {
    const g = game();
    const s = g.man(false);
    for (let i = 0; i < 18; i++) g.frame();
    const kills: KillEvent[] = [];
    g.ctx.events.on('enemy:killed', k => kills.push(k));
    expect(g.start(s)).toBe(true);
    for (let i = 0; i < Math.round(1.3 * 60); i++) g.frame();
    expect(g.arms.length).toBe(1);
    g.ctx.events.emit('execution:abort', { reason: 'test' } as never);
    for (let i = 0; i < 10; i++) g.frame();
    expect(kills.length).toBe(1);
    expect(g.breaks.tunnel).not.toHaveBeenCalled();
    expect(g.breaks.thread).not.toHaveBeenCalled();
    expect(g.breaks.drop).toHaveBeenCalledTimes(1);
    expect(g.arms[0]!.body).toBeNull();
    expect(s.e.char.bones[HB.upperArmL]!.matrixAutoUpdate).toBe(true);
    expect(s.e.char.bones[HB.foreArmL]!.matrixAutoUpdate).toBe(true);
  });

  it('a man whose left arm is gone is never given this scene', () => {
    const g = game();
    const s = g.man(false);
    (s.e.char.severed as Set<GoreRegion>).add('armL');
    for (let i = 0; i < 18; i++) g.frame();
    g.start(s);
    expect(g.x.metrics.id).not.toBe('boneSpear');
  });
});

describe('the bone spear aftermath on real physics: standing and kneeling stay above the floor after 4 s', () => {
  let saved: ActiveContract;
  let physics: Physics;

  beforeAll(async () => {
    saved = { ...ACTIVE };
    Object.assign(ACTIVE, pickContract('outpost', null));
    physics = await Physics.create();
    physics.addStaticBox(new THREE.Vector3(0, -0.5, 0), new THREE.Vector3(40, 0.5, 40), null, 'concrete');
    physics.flushQueries();
  });

  afterAll(() => {
    Object.assign(ACTIVE, saved);
  });

  function spawnDummy(id: EnemyId, atPos: THREE.Vector3 | undefined, scene: THREE.Scene): CharacterInstance {
    const def = archetypeById(id);
    const rig = rigFor(def);
    const c = new TestDummy(rig) as unknown as CharacterInstance & {
      boreThrough: () => boolean;
      openPatch: () => boolean;
      setLookAt: () => void;
      setLook: () => void;
      setLod: () => void;
      update: (dt: number) => void;
      detachProp: () => void;
      props: unknown[];
    };
    const hidden = (c as unknown as { hidden: Uint8Array }).hidden;
    (c as unknown as { anim: HumanoidAnimator }).anim = new HumanoidAnimator(c.bones, rig, def, c.root, c.severed, b => hidden[b] === 1);
    if (atPos) c.root.position.copy(atPos);
    scene.add(c.root);
    c.boreThrough = () => true;
    c.openPatch = () => true;
    c.setLookAt = () => {};
    c.setLook = () => {};
    c.setLod = () => {};
    c.detachProp = () => {};
    c.props = [];
    c.root.updateMatrixWorld(true);
    return c;
  }

  for (const surrendered of [false, true]) {
    it(`${surrendered ? 'kneeling' : 'standing'}: every body part and the threaded forearm/hand/spike rest >= -1 cm after 4 s of settling`, () => {
      const scene = new THREE.Scene();
      const cam = new THREE.PerspectiveCamera(80, 1.6);
      const viewCam = new THREE.PerspectiveCamera(80, 1.6);
      const ctx = makeCtx({
        physics,
        render: { scene, camera: cam, viewCamera: viewCam, decals: { add() {}, splat() {}, clear() {} }, beforeDraw: new Set(), materials: { patch: <T>(m: T) => m } } as unknown as Ctx['render'],
      });
      const gore = createGoreSystem(ctx);
      (ctx as unknown as { gore: unknown }).gore = gore;
      gore.init();

      const player = {
        position: new THREE.Vector3(0, 0, 5.6),
        eye: new THREE.Vector3(0, 1.72, 5.6),
        forward: new THREE.Vector3(0, 0, -1),
        velocity: new THREE.Vector3(),
        yaw: 0, pitch: surrendered ? -0.32 : -0.12, alive: true, state: 'ground', parked: false, grace: 0,
        health: 100, maxHealth: 100, armor: 10, maxArmor: 100,
        park(p: THREE.Vector3) { this.parked = true; this.carry(p); },
        carry(p: THREE.Vector3) { this.position.copy(p); this.eye.set(p.x, p.y + 1.72, p.z); },
        unpark(g = 0) { this.parked = false; this.grace = g; },
        heal() {}, addArmor() {}, takeDamage() {},
      };
      (ctx as unknown as { player: typeof player }).player = player;
      (ctx as unknown as { camera: unknown }).camera = { addTrauma() {}, kick() {}, fovPunch() {} };
      (ctx as unknown as { audio: unknown }).audio = { play() {}, duck() {} };
      (ctx as unknown as { weapons: unknown }).weapons = { current: 'smg', setHolstered() {} };
      const bone = () => ({ position: new THREE.Vector3(), quaternion: new THREE.Quaternion() });
      const hands = {
        owns: false,
        L: { position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), shown: false, pose: new Float32Array(20), trigger: 0 },
        R: { position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), shown: false, pose: new Float32Array(20), trigger: 0 },
        endL: new THREE.Vector3(0, -1, 0), endR: new THREE.Vector3(0, -1, 0),
        own(on: boolean) { this.owns = on; },
        setHand(side: 'L' | 'R', contact: THREE.Vector3, palm: THREE.Vector3, fingers: THREE.Vector3) {
          const h = side === 'R' ? this.R : this.L;
          wristFrame(contact, palm, fingers, h.position, h.quaternion);
        },
        setProp() {}, solve() {}, propShown: () => false, prop() {},
        arm: () => ({ bones: [bone(), bone(), bone(), bone()] }),
      };
      (ctx as unknown as { viewmodel: unknown }).viewmodel = {
        execHands: hands,
        toView: (w: THREE.Vector3, out: THREE.Vector3) => out.copy(w).applyMatrix4(cam.matrixWorldInverse),
      };
      (ctx as unknown as { hud: unknown }).hud = { feed() {}, follow: () => () => {} };
      (ctx as unknown as { input: unknown }).input = { labelFor: () => 'F' };
      (ctx as unknown as { characters: unknown }).characters = {
        spawn: (id: EnemyId, atPos: THREE.Vector3) => spawnDummy(id, atPos, scene),
        despawn() {}, update() {},
      };
      (ctx as unknown as { progression: unknown }).progression = { isActive: () => false };

      const manager = new EnemyManager(ctx as unknown as Ctx);
      (ctx as unknown as { enemies: unknown }).enemies = manager;
      const o = manager.outpost as Outpost;
      o.init();
      const x = o.executions as Executions;
      const w = (manager as unknown as { w: { now: number } }).w;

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

      const step = (dt = 1 / 60) => {
        ctx.time.dt = ctx.time.playerDt = dt;
        ctx.time.elapsed += dt;
        ctx.time.playerElapsed += dt;
        ctx.time.frame++;
        w.now = ctx.time.elapsed;
        (manager as unknown as { sensePlayer(): void }).sensePlayer();
        x.update();
        if (s.e.alive) {
          s.e.char.root.position.copy(s.e.position);
          s.e.char.root.rotation.y = s.e.yaw;
          s.e.char.anim.update(dt, 0);
          s.e.char.root.updateMatrixWorld(true);
        }
        physics.step(dt);
        gore.update();
        cam.position.copy(player.eye);
        cam.rotation.set(player.pitch, player.yaw, 0, 'YXZ');
        cam.updateMatrixWorld(true);
        viewCam.updateMatrixWorld(true);
        (x as unknown as { late(): void }).late();
      };

      // Let posture settle before starting the execution (especially kneeling).
      for (let i = 0; i < 60; i++) step();
      expect(x.startOn(s, 'boneSpear')).toBe(true);

      // Step through the whole scene and 4.0 s of settling after the kill at RAM.
      const totalFrames = Math.ceil((RAM + 4.05) * 60);
      for (let i = 0; i < totalFrames; i++) step();

      expect(s.e.alive).toBe(false);
      const char = s.e.char;
      char.root.updateMatrixWorld(true);
      const p = new THREE.Vector3();
      const q = new THREE.Vector3();
      const lows: Record<string, number> = {};
      for (let i = 0; i < char.bones.length; i++) {
        const b = char.bones[i]!;
        const def = char.rig.bones[i]!;
        b.updateWorldMatrix(true, false);
        const shape = def.collider ?? def.hit;
        let lo = p.setFromMatrixPosition(b.matrixWorld).y;
        if (shape) {
          p.set(...shape.from).applyMatrix4(b.matrixWorld);
          q.set(...shape.to).applyMatrix4(b.matrixWorld);
          lo = Math.min(p.y, q.y) - shape.radius * 0.88;
        }
        lows[def.name] = lo;
      }
      // Also check full handL hit capsule and bone spike mesh vertices.
      const handDef = char.rig.bones[HB.handL]!;
      const handBone = char.bones[HB.handL]!;
      p.set(...handDef.hit!.from).applyMatrix4(handBone.matrixWorld);
      q.set(...handDef.hit!.to).applyMatrix4(handBone.matrixWorld);
      lows.handLHit = Math.min(p.y, q.y) - handDef.hit!.radius * 0.88;

      let spikeMin = Infinity;
      const fore = char.bones[HB.foreArmL]!;
      for (const ch of fore.children) {
        const m = ch as THREE.Mesh;
        if (m.isMesh && m.geometry === buildSpike()) {
          m.updateWorldMatrix(true, false);
          const pa = m.geometry.getAttribute('position') as THREE.BufferAttribute;
          for (let k = 0; k < pa.count; k++) {
            p.fromBufferAttribute(pa, k).applyMatrix4(m.matrixWorld);
            if (p.y < spikeMin) spikeMin = p.y;
          }
        }
      }
      expect(spikeMin).toBeLessThan(Infinity);
      lows.spike = spikeMin;

      for (const [name, y] of Object.entries(lows)) {
        expect(y, `${surrendered ? 'kneel' : 'stand'} ${name} min Y`).toBeGreaterThanOrEqual(-0.01);
      }

      // The forearm stays visibly in his head tunnel (elbow within 32 cm of the head bone).
      const headPos = new THREE.Vector3().setFromMatrixPosition(char.bones[HB.head]!.matrixWorld);
      const elbowPos = new THREE.Vector3().setFromMatrixPosition(fore.matrixWorld);
      expect(elbowPos.distanceTo(headPos)).toBeLessThan(0.32);

      // Lands on his back or side rather than flat face-down so the forearm-through-face reads.
      const chestFwd = new THREE.Vector3(0, 0, 1).transformDirection(char.bones[HB.chest]!.matrixWorld);
      expect(chestFwd.y, `${surrendered ? 'kneel' : 'stand'} chestFwd.y`).toBeGreaterThan(-0.25);

      gore.clear();
    });
  }
});

