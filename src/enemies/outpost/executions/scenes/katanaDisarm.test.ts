/**
 * Disarm and cut (scenes/katanaDisarm.ts, katana plan section 7.7; the owner's original design, rebuilt 2026-12-06): its
 * times and tracks against the contract; the rise into the bat as one motion (no hold) and the coil that never stops; the
 * flat of the blade on his rifle at 0.44, where the rifle is knocked away and his hands stay on; the hand leading and
 * travelling in both swings, the blade seen from the side at both hits; the tip-only throat cut on `throat` at 0.74 with
 * the gash, one spurt to the screen's left, then the artery at the camera and the kill on its frame, thrown straight back;
 * the swings heard ahead of their hits; `cutMetrics` at 60 fps; `armCheck` across Trooper / Warden / Sniper; and the full
 * scene on the real Outpost and damage model (steel and energy blade). The fall itself, on real physics, is in
 * katanaDisarm.fall.test.ts.
 */
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { archetypeById, rigFor } from '../../../../characters/archetypes';
import { HumanoidAnimator } from '../../../../characters/animation/HumanoidAnimator';
import { postureShape } from '../../../../characters/animation/postures';
import { HumanoidBone as HB } from '../../../../characters/rig';
import { ACTIVE, pickContract, type ActiveContract } from '../../../../contracts/select';
import type { CharacterInstance, Ctx, DamageInfo } from '../../../../core/contracts';
import type { EnemyId, KillEvent } from '../../../../core/gameplay';
import { makeCtx } from '../../../../sandbox/harness';
import { rigInfo } from '../../../../gore/rigInfo';
import { armCheck, realHands, stageStandIn } from '../armCheck';
import { cutMetrics, HIST_STRIDE, writeRow } from '../cutMetrics';
import { EnemyManager } from '../../../EnemyManager';
import type { Outpost } from '../../index';
import type { Executions } from '../index';
import { isSound } from '../index';
import { SCENES } from '../registry';
import { checkScene, sampleCamera, victimPoint, type PickFacts, type V3 } from '../scene';
import { bladePose, poseKatana } from '../../../../weapons/viewmodels/katanaKit';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import disarm, {
  ARTERY, BAT, BAT_DIR, BLEED, BLEED_SOUNDS, BRIGHT, CALL_SOUNDS, CLANG_LEAD, CUT1, CUT2, DEATH_SEIZE, DRAW, END1, END2, GUN_DIR, GUN_SPEED, H, HIT_DIR,
  ENERGY_KILL, ENERGY_SPRAY_DIR, FALL_SEIZE, HIT_DROPS, HIT_JET, HOLD, KILL, KILL_FORCE, KNEES, KNEES_GIVE, LENGTH, MONO_ALONG, MONO_EDGE,
  MUSIC_BACK, MUSIC_DUCK, NECK_LEAD, NECK_PLANE, RAGDOLL, SETTLE, STAGGER, STEP_BACK, TAIL,
  SETTLE_AFTER, SHAKE_AT, SHOW, SPRAY_DIR, SWING_LEAD, THROAT, THROAT_TILT, THROW, TIP_ALONG, TOP, TRAIL_LIFE, TRAIL_OFF,
  TUNE, TURN, TURN_WINDOW, WIND2, CUT_GUARD_Y, CUT_TILT_MAX, CUT_TILT_MIN, batTh, coilMix, cutTilt, disarmFrame, disarmPose, lastTilt,
  neckPlane, settlePose, throatTh,
} from './katanaDisarm';
import { OUT_L, SHAKE, SHAKE_CALL, SWING_PEAK, shakeDrawAt, shakeLength } from './katanaShake';

const sounds = { has: isSound } as unknown as ReadonlySet<string>;
const deg = THREE.MathUtils.radToDeg;

function facts(over: Partial<PickFacts> = {}): PickFacts {
  return {
    body: 'stand', state: 'panic', headWhole: true, armR: true, armL: true,
    lane: true, weapon: 'sword', type: 'trooper', armed: true, energy: false,
    ...over,
  };
}

/** The view-space frame the pure pose tests use: his hands 1.08 m ahead and 32 cm under the eye, his throat 1.32 m ahead. */
function testFrame() {
  const f = disarmFrame();
  f.G.set(0, -0.32, -1.08);
  f.T.set(0, -0.05, -1.32);
  f.R.set(1, 0, 0);
  f.U.set(0, 1, 0);
  f.F.set(0, 0, 1);
  return f;
}

const monoOf = (p: ReturnType<typeof bladePose>, out = new THREE.Vector3()) =>
  out.copy(p.guard).addScaledVector(p.dir, MONO_ALONG).addScaledVector(p.edge, MONO_EDGE);
const tipOf = (p: ReturnType<typeof bladePose>, out = new THREE.Vector3()) => out.copy(p.guard).addScaledVector(p.dir, TIP_ALONG);
/** The blade at `t` as the scene's frame hook has it: the swings to `END2`, then the settle. */
function poseAt(p: ReturnType<typeof bladePose>, t: number, f: ReturnType<typeof testFrame>, stop = bladePose()) {
  if (t <= END2) return disarmPose(p, t, f);
  disarmPose(stop, END2, f);
  return settlePose(p, stop, t);
}

// ---------------------------------------------------------------------------------------------
// The numbers & contract
// ---------------------------------------------------------------------------------------------

describe('katanaDisarm: its numbers', () => {
  it('is the registry\'s katanaDisarm, real, stand-only, sword-only, keepsGun, armed-only, panic weight 3', () => {
    expect(SCENES.find(s => s.id === 'katanaDisarm')).toBe(disarm);
    expect(disarm.placeholder).toBeFalsy();
    expect(disarm.bodies).toEqual(['stand']);
    expect(disarm.weapons).toEqual(['sword']);
    expect(disarm.blade).toBe(true);
    expect(disarm.keepsGun).toBe(true);
    expect(disarm.fov).toBe(78);
    expect(disarm.framing.stand).toEqual({ dist: 1.35, aim: 'collar', drop: 0 });
    expect(disarm.allowed!(facts({ armed: true }))).toBe(true);
    expect(disarm.allowed!(facts({ armed: false }))).toBe(false);
    expect(disarm.allowed!(facts({ armed: undefined }))).toBe(false);
    expect(disarm.weight!(facts({ state: 'panic' }))).toBe(3);
    expect(disarm.weight!(facts({ state: 'mortal' }))).toBe(1);
  });

  it('keeps the scene contract (K22)', () => {
    expect(checkScene(disarm, sounds)).toEqual([]);
  });

  it('its times: the bat at 0.44, the throat at 0.74, the artery and the kill a tenth later, within 2.1 s', () => {
    expect(SHOW).toBe(0.18);
    expect(TOP).toBe(0.34);
    expect(CUT1).toBe(0.42);
    expect(BAT).toBe(0.44);
    expect(END1).toBe(0.51);
    expect(WIND2).toBe(0.66);
    expect(CUT2).toBe(0.72);
    expect(THROAT).toBe(0.74);
    expect(END2).toBe(0.8);
    expect(ARTERY).toBe(0.84);
    // A short beat with his throat open, then the artery: the fatal blow on its frame (the reward), the death later.
    expect(KILL).toBe(ARTERY);
    expect(KILL - THROAT).toBeCloseTo(0.1, 9);
    // The player's lock is what it was (owner, 2026-12-06: only what he does changes): the shake, the draw, the release.
    // The swings a third of a second apart: a one-two, with time to see the rifle go.
    expect(THROAT - BAT).toBeCloseTo(0.3, 9);
    expect(SHAKE_AT).toBe(1.36);
    expect(DRAW).toBeCloseTo(1.86, 9);
    expect(LENGTH).toBeCloseTo(2.01, 9);
    expect(disarm.killAt).toBe(KILL);
    // He falls a second after the player is let go, in the scene's tail.
    expect(BLEED).toBe(1);
    expect(RAGDOLL).toBeCloseTo(LENGTH + BLEED, 9);
    expect(disarm.ragdollAt).toBe(RAGDOLL);
    expect(disarm.tail).toBe(TAIL);
    expect(LENGTH + TAIL).toBeGreaterThan(RAGDOLL);
    expect(LENGTH + TAIL - RAGDOLL).toBeLessThanOrEqual(0.15);
    // The stagger, then the knees, all before the release.
    expect(KNEES_GIVE).toBeGreaterThan(ARTERY + 0.3);
    expect(KNEES).toBeGreaterThan(KNEES_GIVE);
    expect(KNEES).toBeLessThan(LENGTH - 0.3);
    expect(STEP_BACK).toBeGreaterThanOrEqual(0.25);
    expect(STEP_BACK).toBeLessThanOrEqual(0.6);
    expect(STAGGER).toBeGreaterThan(0);
    expect(disarm.drawAt).toBe(shakeDrawAt(SHAKE_AT));
    expect(disarm.length).toBe(shakeLength(SHAKE_AT));
    expect(disarm.length).toBeLessThanOrEqual(2.1);

    // The bat is flat first, has no wind-up hold to measure (it runs from the first frame) and runs on into the coil.
    expect(disarm.cuts).toEqual([
      { from: CUT1, to: END1, flat: true, tip: 0.8, noWind: true, noStop: true },
      { from: CUT2, to: END2, tip: 0.9 },
    ]);
    for (const c of disarm.cuts!) expect(c.from).toBeLessThan(c === disarm.cuts![0] ? BAT : THROAT);
    // The quarter turn in the coil and the shake's turn; nothing else turns the blade.
    expect(disarm.turns).toEqual([TURN_WINDOW, expect.anything()]);
    expect(TURN_WINDOW.from).toBe(END1);
    expect(TURN_WINDOW.to).toBeGreaterThanOrEqual(WIND2);
    expect(TURN_WINDOW.to).toBeLessThan(CUT2);
    expect(disarm.turns![1]!.from).toBe(SHAKE_AT);

    const k = disarm.kill!;
    expect(k.type).toBe('slash');
    expect(k.region).toBe('chest');
    expect(k.at).toBe('collar');
    expect(k.slice).toBeUndefined();
    expect(k.gib).toBeUndefined();
    // The fall: limp, a nudge forward (his front, toward the player) and to his left, no throw, twitching once down.
    expect(k.fling).toBeUndefined();
    expect(k.force).toBe(KILL_FORCE);
    expect(KILL_FORCE).toBeLessThanOrEqual(10);
    expect(k.dir[2]).toBeGreaterThan(0);
    expect(k.seize).toBe(FALL_SEIZE);
    expect(FALL_SEIZE.skipTonic).toBe(true);
    // The energy blade keeps its ending: straight back, thrown, seizing, on the artery's frame.
    expect(ENERGY_KILL.dir).toEqual([0, 0, -1]);
    expect(ENERGY_KILL.fling).toEqual({ speed: THROW.speed, dir: [0, 0, -1], up: THROW.up });
    expect(ENERGY_KILL.seize).toBe(DEATH_SEIZE);
    expect(disarm.contact).toEqual({ t: THROAT, at: 'throat', prop: 'katana', socket: 'tip' });
    expect(disarm.cues.some(c => 'fov' in c)).toBe(false);
  });

  it('the grip: the plain one-handed grip from the first frame through the shake, never changed', () => {
    expect(TURN).toEqual({ R: false });
    expect(HOLD).toEqual({ R: false });
    expect(disarm.props[0]).toEqual({ t: SHOW, prop: 'katana', hand: 'R', show: true, socket: 'gripR' });
  });

  it('every sound is a catalog id; each swing is heard ahead of its hit, with a bright layer over it; no yell between them', () => {
    for (const c of disarm.cues) if ('sound' in c) expect(isSound(c.sound), c.sound).toBe(true);
    for (const id of CALL_SOUNDS) expect(isSound(id), id).toBe(true);
    for (const b of Object.values(BRIGHT)) expect(isSound(b.id), b.id).toBe(true);
    expect(CALL_SOUNDS).toEqual(expect.arrayContaining(['katana_deflect_block', 'katana_flesh_hit', 'katana_stab_rip', 'katana_throat']));
    const call = (name: string) => (disarm.cues.find(c => 'call' in c && c.call === name) as { t: number } | undefined)?.t ?? NaN;
    const sound = (id: string) => disarm.cues.filter(c => 'sound' in c && c.sound === id).map(c => c.t);
    expect(call('disarm:bat')).toBe(BAT);
    expect(call('disarm:throat')).toBe(THROAT);
    expect(call('disarm:artery')).toBe(ARTERY);
    expect(call('disarm:hands')).toBeNaN();
    // The clang and the blade-in-neck sounds start a little before their contacts (their files are loudest up to 0.14 and
    // 0.19 s in): on the contact, some takes trailed the sparks and the cut.
    expect(call('disarm:clang')).toBe(+(BAT - CLANG_LEAD).toFixed(3));
    expect(call('disarm:neck')).toBe(+(THROAT - NECK_LEAD).toFixed(3));
    for (const lead of [CLANG_LEAD, NECK_LEAD]) {
      expect(lead).toBeGreaterThanOrEqual(0.03);
      expect(lead).toBeLessThanOrEqual(0.06);
    }
    // The swing stacks: their loudest moment `SWING_LEAD` before the hit (the game's own swings peak on the hit, where
    // here the clang and the blade in his neck would cover them).
    expect(SWING_LEAD).toBeGreaterThanOrEqual(0.04);
    expect(SWING_LEAD).toBeLessThanOrEqual(0.1);
    expect(sound('katana_swing_heavy')).toEqual([+(BAT - SWING_LEAD - SWING_PEAK.katana_swing_heavy).toFixed(3)]);
    expect(sound('katana_swing_light')).toEqual([+(THROAT - SWING_LEAD - SWING_PEAK.katana_swing_light).toFixed(3)]);
    for (const t of [...sound('katana_swing_heavy'), ...sound('katana_swing_light')]) {
      expect(disarm.cues.some(c => 'call' in c && c.call === SHAKE_CALL.energySwing && c.t === t)).toBe(true);
    }
    // A bright layer over each (the stacks are low whooshes): it starts after the hit before and well before its own.
    const bat = sound(BRIGHT.bat.id), cut = sound(BRIGHT.throat.id), ring = sound(BRIGHT.ring.id);
    expect(bat).toHaveLength(1);
    expect(cut).toHaveLength(1);
    expect(ring).toHaveLength(1);
    expect(bat[0]!).toBeLessThanOrEqual(BAT - 0.08);
    for (const t of [cut[0]!, ring[0]!]) {
      expect(t).toBeGreaterThan(BAT + 0.1);
      expect(t).toBeLessThanOrEqual(THROAT - 0.08);
    }
    for (const b of Object.values(BRIGHT)) expect(b.volume).toBeGreaterThan(1);
    // Nothing of his voice between the clang and the cut: the second swing has that stretch to itself.
    expect(disarm.cues.some(c => 'sound' in c && c.sound.startsWith('vox_') && c.t > BAT && c.t < THROAT)).toBe(false);
    expect(sound('vox_choke').every(t => t > THROAT)).toBe(true);
    // The ribbon: on before each swing's window, off again after it.
    const on = disarm.cues.filter(c => 'call' in c && c.call === 'disarm:trailOn').map(c => c.t);
    const off = disarm.cues.filter(c => 'call' in c && c.call === 'disarm:trailOff').map(c => c.t);
    expect(on).toHaveLength(2);
    expect(on[0]!).toBeLessThan(CUT1);
    expect(on[1]!).toBeLessThan(CUT2);
    expect(on[1]!).toBeGreaterThan(END1);
    expect(off).toHaveLength(2);
    expect(off[0]!).toBeGreaterThanOrEqual(END1);
    expect(off[1]!).toBe(TRAIL_OFF);
    expect(TRAIL_OFF).toBeGreaterThanOrEqual(END2);
    expect(TRAIL_OFF).toBeLessThanOrEqual(ARTERY);
    // Short enough not to lie over him as a veil at the cut (the core's own is 0.18 s).
    expect(TRAIL_LIFE).toBeLessThanOrEqual(0.1);
    expect(call(SHAKE_CALL.cast)).toBeCloseTo(SHAKE_AT + SHAKE.cast, 9);
    // His sounds from the artery to the fall: each a call (silent for the energy blade's dead man), in time order, a squirt
    // on each heartbeat weaker each time, the knees' thud as they land, choking and gurgling on his knees.
    const bleed = disarm.cues.filter(c => 'call' in c && c.call.startsWith('disarm:bleed:'));
    expect(bleed).toHaveLength(BLEED_SOUNDS.length);
    for (const b of BLEED_SOUNDS) expect(isSound(b.id), b.id).toBe(true);
    for (let i = 1; i < BLEED_SOUNDS.length; i++) expect(BLEED_SOUNDS[i]!.t).toBeGreaterThanOrEqual(BLEED_SOUNDS[i - 1]!.t);
    const squirts = BLEED_SOUNDS.filter(b => b.id === 'blood_spritz');
    expect(squirts.length).toBeGreaterThanOrEqual(3);
    for (let i = 1; i < squirts.length; i++) expect(squirts[i]!.volume).toBeLessThan(squirts[i - 1]!.volume);
    for (const q of squirts) expect(q.volume).toBeLessThanOrEqual(0.7);
    expect(BLEED_SOUNDS.some(b => b.id === 'ragdoll_impact_soft' && Math.abs(b.t - KNEES) <= 0.05)).toBe(true);
    const throat = BLEED_SOUNDS.filter(b => /choke|gurgle|gasp/.test(b.id));
    expect(throat.filter(b => b.t >= KNEES).length).toBeGreaterThanOrEqual(2);
    for (const b of BLEED_SOUNDS) {
      expect(b.t).toBeGreaterThanOrEqual(ARTERY);
      expect(b.t).toBeLessThan(RAGDOLL);
    }
    // The music is held down from the first frame until after the kill.
    expect(MUSIC_DUCK).toBeGreaterThanOrEqual(0.5);
    expect(MUSIC_BACK).toBeGreaterThan(0);
  });

  it('victim keys: holds the rifle to the bat, then empty hands; square again before the cut; staggers back, then kneels into the tail', () => {
    for (const k of disarm.victim) {
      expect(k.shape.flare).toBe(0);
      // His keys run on into the tail, to his fall: none after it.
      expect(k.t).toBeLessThan(RAGDOLL);
      expect(k.shape.claw ?? 0).toBe(0);
      // Never toward the player, and never turned.
      expect(k.pull ?? 0).toBeLessThanOrEqual(0);
      expect(k.yaw ?? 0).toBe(0);
    }
    for (let i = 1; i < disarm.victim.length; i++) expect(disarm.victim[i]!.pull ?? 0).toBeLessThanOrEqual(disarm.victim[i - 1]!.pull ?? 0);
    const before = disarm.victim.filter(k => k.t < BAT);
    expect(before.length).toBeGreaterThan(0);
    for (const k of before) {
      expect(k.shape.hands).toBe(0);
      // His trunk is alive while he waits (shaking, breathing hard), not a frozen man with trembling hands.
      expect(k.shape.quake!).toBeGreaterThan(0);
      expect(k.shape.breath!).toBeGreaterThan(0);
    }
    const after = disarm.victim.filter(k => k.t >= BAT);
    expect(after.length).toBeGreaterThanOrEqual(3);
    for (const k of after) expect(k.shape.hands).toBe(1);
    // Rocked the blade's way by the bat, then upright again well before the cut.
    expect(after[0]!.shape.roll!).not.toBe(0);
    const square = disarm.victim.filter(k => k.t >= THROAT - 0.2 && k.t <= THROAT);
    expect(square.length).toBeGreaterThanOrEqual(2);
    expect(square[0]!.t).toBeLessThanOrEqual(THROAT - 0.15);
    for (const k of square) expect(k.shape.roll).toBe(0);
    // His root stands still from the back of the coil to the artery (the cut is aimed at where his throat was then).
    const held = disarm.victim.filter(k => k.t >= WIND2 - 0.1 && k.t <= ARTERY);
    for (const k of held) expect(k.pull).toBe(held[0]!.pull);
    // The cut throws his head back.
    const cut = disarm.victim.find(k => k.t > THROAT && k.t < ARTERY)!;
    expect(cut.shape.head!).toBeLessThan(square[0]!.shape.head!);
    // On his feet to the knees: no kneel before `KNEES_GIVE`.
    for (const k of disarm.victim.filter(v => v.t < KNEES_GIVE)) {
      expect(k.shape.kneel ?? 0).toBe(0);
      expect(k.shape.drop ?? 0).toBe(0);
    }
    // The stagger: `STEP_BACK` from the artery to the knees.
    const art = disarm.victim.find(k => k.t === ARTERY)!;
    const knees = disarm.victim.find(k => k.t === KNEES_GIVE)!;
    expect((art.pull ?? 0) - (knees.pull ?? 0)).toBeCloseTo(STEP_BACK, 9);
    // On his knees from there to the fall, alive (breathing, shaking), hands down out of the way of his chest.
    const kneeling = disarm.victim.filter(k => k.t >= KNEES_GIVE);
    expect(kneeling.length).toBeGreaterThanOrEqual(3);
    expect(kneeling[kneeling.length - 1]!.t).toBeGreaterThan(LENGTH);
    for (const k of kneeling) {
      expect(k.shape.kneel).toBe(1);
      expect(k.shape.drop!).toBeGreaterThanOrEqual(0.2);
      expect(k.shape.y!).toBeLessThan(-0.5);
      expect(k.shape.breath!).toBeGreaterThan(0);
      expect(k.pull).toBe(knees.pull);
    }
  });

  it('camera: zero at the glide\'s end, goes with each swing, tips down with him after the kill, level again at the end', () => {
    const c = new THREE.Vector3();
    expect(sampleCamera(disarm.camera, 0.2, c).length()).toBe(0);
    expect(sampleCamera(disarm.camera, TOP, c).x).toBeGreaterThan(0);
    expect(sampleCamera(disarm.camera, WIND2, c).x).toBeLessThan(0);
    expect(sampleCamera(disarm.camera, END2, c).x).toBeGreaterThan(0);
    expect(sampleCamera(disarm.camera, KILL, c).y).toBe(0);
    // A little under his collar (which the look follows while he lives) as he goes to his knees: his chest in the picture.
    expect(sampleCamera(disarm.camera, KILL + 0.4, c).y).toBeLessThanOrEqual(-0.03);
    expect(sampleCamera(disarm.camera, SHAKE_AT, c).y).toBeLessThanOrEqual(-0.03);
    expect(sampleCamera(disarm.camera, LENGTH, c).length()).toBe(0);
    // Small turns only: nothing over 3 degrees to a side, 8 down.
    for (const k of disarm.camera) {
      expect(Math.abs(k.yaw ?? 0)).toBeLessThanOrEqual(0.05);
      expect(Math.abs(k.pitch ?? 0)).toBeLessThanOrEqual(0.14);
    }
  });

  it('the left hand stays out of the picture', () => {
    expect(disarm.left).toHaveLength(1);
    expect(disarm.left[0]!.pose).toBe(HANDS.open);
    expect((disarm.left[0]!.at as { view: V3 }).view).toBe(OUT_L);
    expect(OUT_L[1]).toBeLessThanOrEqual(-0.4);
  });

  it('sword socket constants match the real katana model', () => {
    const hands = realHands();
    const model = hands.prop('katana');
    model.root.updateMatrixWorld(true);
    const inv = model.sockets.guard!.matrixWorld.clone().invert();
    const mono = new THREE.Vector3().setFromMatrixPosition(model.sockets.mono!.matrixWorld).applyMatrix4(inv);
    const tip = new THREE.Vector3().setFromMatrixPosition(model.sockets.tip!.matrixWorld).applyMatrix4(inv);
    expect(-mono.z).toBeCloseTo(MONO_ALONG, 3);
    expect(-mono.y).toBeCloseTo(MONO_EDGE, 3);
    expect(-tip.z).toBeCloseTo(TIP_ALONG, 3);
  });

  it('the directions in his body axes: the rifle and the sparks to his left (screen right), the spurt to his right, the artery at his front', () => {
    // He faces the player: his left (+X) is the screen's right, his front (+Z) is toward the camera.
    expect(new THREE.Vector3(...GUN_DIR).normalize().x).toBeGreaterThan(0.9);
    expect(GUN_SPEED).toBeGreaterThanOrEqual(6);
    expect(new THREE.Vector3(...BAT_DIR).normalize().x).toBeGreaterThan(0.9);
    expect(new THREE.Vector3(...HIT_DIR).normalize().x).toBeLessThan(-0.9);
    expect(deg(new THREE.Vector3(...SPRAY_DIR).angleTo(new THREE.Vector3(0, 0, 1)))).toBeLessThan(15);
    expect(new THREE.Vector3(...SPRAY_DIR).y).toBeGreaterThan(0);
    expect(deg(new THREE.Vector3(...ENERGY_SPRAY_DIR).angleTo(new THREE.Vector3(0, 0, 1)))).toBeLessThan(10);
    expect(HIT_JET).toBeLessThan(0.5);
    // The gash lies in the cut's own plane: through his throat, level across, tilted as the blade climbs to it.
    expect(NECK_PLANE.at).toBe('throat');
    const n = new THREE.Vector3(...NECK_PLANE.normal);
    expect(n.length()).toBeCloseTo(1, 9);
    expect(n.x).toBe(0);
    expect(deg(n.angleTo(new THREE.Vector3(0, 1, 0)))).toBeCloseTo(deg(Math.abs(THROAT_TILT)), 6);
    expect(neckPlane(THROAT_TILT)).toEqual(NECK_PLANE);
    expect(neckPlane(-0.3).normal[2]).toBeGreaterThan(0);
    expect(HIT_DROPS).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------------------------
// Geometry, the one motion, cutMetrics (at 60 fps) & armCheck across archetypes
// ---------------------------------------------------------------------------------------------

describe('katanaDisarm: blade geometry, the motion, cutMetrics & armCheck', () => {
  it('H is a cubic through its ends at the speeds given, held outside them', () => {
    expect(H(0, 1, 2, 5, 9, 3, -2)).toBe(5);
    expect(H(3, 1, 2, 5, 9, 3, -2)).toBe(9);
    expect(H(1, 1, 2, 5, 9, 3, -2)).toBe(5);
    const e = 1e-5;
    expect((H(1 + e, 1, 2, 5, 9, 3, -2) - 5) / e).toBeCloseTo(3, 2);
    expect((9 - H(2 - e, 1, 2, 5, 9, 3, -2)) / e).toBeCloseTo(-2, 2);
  });

  it('the blade\'s angle: back to the top and on without stopping, fastest through each hit, dead at the stop', () => {
    const rate = (fn: (t: number) => number, t: number) => (fn(t + 1e-5) - fn(t - 1e-5)) / 2e-5;
    expect(batTh(BAT)).toBeCloseTo(TUNE.batTh, 9);
    expect(throatTh(THROAT)).toBeCloseTo(TUNE.throatTh, 9);
    expect(throatTh(END2)).toBeCloseTo(TUNE.end2Th, 9);
    // Already turning back at the top (no hold), and the same speed either side of every join.
    expect(rate(batTh, TOP)).toBeCloseTo(-TUNE.topRate, 1);
    expect(rate(batTh, BAT)).toBeCloseTo(-TUNE.batRate, 1);
    expect(rate(batTh, END1)).toBeCloseTo(-TUNE.end1Rate, 1);
    expect(rate(throatTh, THROAT)).toBeCloseTo(TUNE.throatRate, 1);
    // Falling all the way from just after the top to the end of the bat, rising all the way through the cut.
    for (let t = TOP + 0.005; t < END1; t += 0.002) expect(batTh(t + 0.002)).toBeLessThan(batTh(t));
    for (let t = WIND2 + 0.002; t < END2 - 0.002; t += 0.002) expect(throatTh(t + 0.002)).toBeGreaterThan(throatTh(t));
    // Fastest at the hits (within a tenth), never faster after them.
    for (let t = TOP; t <= END1; t += 0.002) expect(Math.abs(rate(batTh, t))).toBeLessThanOrEqual(TUNE.batRate * 1.1);
    for (let t = WIND2; t <= END2; t += 0.002) expect(Math.abs(rate(throatTh, t))).toBeLessThanOrEqual(TUNE.throatRate * 1.1);
    expect(Math.abs(rate(throatTh, END2 - 1e-4))).toBeLessThan(TUNE.throatRate * 0.02);
    // The coil's mix: none of the cut's curve at the end of the bat, all of it at the back of the coil, no speed at either.
    expect(coilMix(END1)).toBe(0);
    expect(coilMix(WIND2)).toBe(1);
    expect(coilMix(END1 + 1e-4)).toBeLessThan(1e-6);
    expect(1 - coilMix(WIND2 - 1e-4)).toBeLessThan(1e-6);
  });

  it('hits his rifle with the cutting part at 0.44 (the flat, edge up) and his throat with the tip at 0.74 (< 1 cm)', () => {
    const f = testFrame();
    const p = bladePose();
    disarmPose(p, BAT, f);
    // The cutting part sits `MONO_EDGE` off the blade's line toward the edge, which is up off the bat's plane.
    expect(monoOf(p).distanceTo(f.G)).toBeLessThan(MONO_EDGE + 0.002);
    expect(p.edge.y).toBeGreaterThan(0.95);
    disarmPose(p, THROAT, f);
    expect(tipOf(p).distanceTo(f.T)).toBeLessThan(0.01);
    // Edge first there: the edge faces the way the point is going (to the screen's left).
    expect(p.edge.x).toBeLessThan(-0.5);
  });

  it('the hand leads and the blade is seen from the side at both hits (never hilt-on)', () => {
    const f = testFrame();
    const p = bladePose();
    const side = () => deg(p.guard.clone().normalize().angleTo(p.dir));
    disarmPose(p, BAT, f);
    // The backhand goes left to right: the guard is already right of his rifle, the blade trailing back to the left.
    expect(p.guard.x - f.G.x).toBeGreaterThan(0.15);
    expect(p.dir.x).toBeLessThan(-0.25);
    expect(side(), 'bat: blade to the line of sight').toBeGreaterThanOrEqual(35);
    disarmPose(p, THROAT, f);
    // The forehand goes right to left: the guard is already left of his throat, the blade trailing back to the right.
    expect(f.T.x - p.guard.x).toBeGreaterThan(0.1);
    expect(p.dir.x).toBeGreaterThan(0.15);
    expect(side(), 'cut: blade to the line of sight').toBeGreaterThanOrEqual(35);
    // The hand is under each target and the blade climbs to it, so the hilt is never across him: the guard at least
    // 15 cm under his hands' height at the bat... and under his throat at the cut.
    expect(f.T.y - p.guard.y).toBeGreaterThan(0.1);
    // The stop: low on the left, the blade pointing up and away, clear of him.
    disarmPose(p, END2, f);
    expect(p.guard.x).toBeLessThan(-0.25);
    expect(tipOf(p).x).toBeLessThan(-0.5);
  });

  it('the cut\'s plane steepens for a taller man, so the hand is at the same height on the screen at the contact', () => {
    const p = bladePose();
    const tilts: number[] = [];
    for (const up of [-0.05, 0.08, 0.2]) {
      // His throat this high over the eye's line of sight (a Trooper's is about 5 cm under it; a Warden's well over).
      const f = testFrame();
      f.T.y = up;
      f.tilt = cutTilt(f);
      tilts.push(f.tilt);
      expect(f.tilt).toBeGreaterThanOrEqual(CUT_TILT_MIN);
      expect(f.tilt).toBeLessThanOrEqual(CUT_TILT_MAX);
      disarmPose(p, THROAT, f);
      expect(p.guard.y).toBeCloseTo(CUT_GUARD_Y, 2);
      // The point is still exact on his throat.
      expect(tipOf(p).distanceTo(f.T)).toBeLessThan(0.01);
    }
    expect(tilts[1]!).toBeLessThan(tilts[0]!);
    expect(tilts[2]!).toBeLessThan(tilts[1]!);
    // Out of range either way it holds at the limits.
    const f = testFrame();
    f.T.y = 0.9;
    expect(cutTilt(f)).toBe(CUT_TILT_MIN);
    f.T.y = -0.6;
    expect(cutTilt(f)).toBe(CUT_TILT_MAX);
  });

  it('the hand travels: over 0.45 m in each swing, and the blade\'s point never stands still from the rise to the stop', () => {
    const f = testFrame();
    const p = bladePose();
    const dt = 1 / 240;
    const walk = (from: number, to: number) => {
      let d = 0;
      const prev = disarmPose(p, from, f).guard.clone();
      for (let t = from + dt; t <= to + 1e-9; t += dt) {
        d += disarmPose(p, t, f).guard.distanceTo(prev);
        prev.copy(p.guard);
      }
      return d;
    };
    expect(walk(TOP, END1)).toBeGreaterThanOrEqual(0.45);
    expect(walk(WIND2, END2)).toBeGreaterThanOrEqual(0.45);
    // The point's speed, 240 times a second. It is slow only where it turns round (the top of the rise, the back of the
    // coil), each for under 0.05 s; nowhere a hold.
    let slow = 0, worst = 0;
    const prev = tipOf(disarmPose(p, SHOW + 0.02, f)).clone();
    const tip = new THREE.Vector3();
    for (let t = SHOW + 0.02 + dt; t <= END2 - 0.01; t += dt) {
      const v = tipOf(disarmPose(p, t, f), tip).distanceTo(prev) / dt;
      prev.copy(tip);
      if (v < 1) slow += dt;
      else {
        worst = Math.max(worst, slow);
        slow = 0;
      }
    }
    worst = Math.max(worst, slow);
    expect(worst, `the point under 1 m/s for ${worst.toFixed(3)} s`).toBeLessThanOrEqual(0.05);
  });

  it('no hold from the rise to the bat on the real hands: the right hand never under 25% of its top speed, the blade fastest at contact', () => {
    // The real hands (the game's arms and katana), the scene's own grip each frame, 120 frames a second, from the frame
    // the hand is well on its way up to the contact.
    const f = testFrame();
    const hands = realHands();
    hands.own(true);
    hands.setProp('katana', 'R', true, 'gripR');
    const p = bladePose();
    const dt = 1 / 120;
    const hand: number[] = [], blade: number[] = [];
    let prevH: THREE.Vector3 | null = null;
    let prevM: THREE.Vector3 | null = null;
    const n = Math.round((BAT - SHOW) / dt);
    for (let i = 0; i <= n; i++) {
      const t = SHOW + i * dt;
      disarmPose(p, t, f);
      poseKatana(hands, p.guard, p.dir, p.edge, 'one', TURN);
      const h = hands.R.position.clone();
      const m = monoOf(p);
      if (prevH) {
        hand.push(h.distanceTo(prevH) / dt);
        blade.push(m.distanceTo(prevM!) / dt);
      }
      prevH = h;
      prevM = m;
    }
    const peak = Math.max(...hand);
    const low = Math.min(...hand);
    expect(peak).toBeGreaterThan(2);
    expect(low / peak, `right hand ${low.toFixed(2)} of ${peak.toFixed(2)} m/s`).toBeGreaterThanOrEqual(0.25);
    // The cutting part on the last frame into the rifle is within a tenth of its fastest.
    const bladePeak = Math.max(...blade);
    expect(blade[blade.length - 1]! / bladePeak).toBeGreaterThanOrEqual(0.9);
    expect(bladePeak).toBeGreaterThan(10);
  });

  it('the stop and the settle: dead still for a moment, then a finger\'s width down with the point dipping, no roll', () => {
    const f = testFrame();
    const stop = disarmPose(bladePose(), END2, f);
    const p = bladePose();
    settlePose(p, stop, END2 + SETTLE_AFTER);
    expect(p.guard.distanceTo(stop.guard)).toBe(0);
    expect(p.dir.distanceTo(stop.dir)).toBe(0);
    settlePose(p, stop, END2 + SETTLE_AFTER + SETTLE);
    expect(stop.guard.y - p.guard.y).toBeCloseTo(TUNE.settleDrop, 9);
    expect(deg(p.dir.angleTo(stop.dir))).toBeCloseTo(deg(TUNE.settleDip), 6);
    expect(p.dir.y).toBeLessThan(stop.dir.y);
    expect(Math.abs(p.dir.dot(p.edge))).toBeLessThan(1e-9);
    // Slow: the point under 0.2 m/s all the way (it reads as held, not as a move).
    const dt = 1 / 120;
    const prev = tipOf(stop).clone();
    const tip = new THREE.Vector3();
    for (let t = END2 + dt; t <= SHAKE_AT; t += dt) {
      const v = tipOf(settlePose(p, stop, t), tip).distanceTo(prev) / dt;
      prev.copy(tip);
      expect(v).toBeLessThan(0.2);
    }
    // Settled before the shake takes the blade from there.
    expect(END2 + SETTLE_AFTER + SETTLE).toBeLessThan(SHAKE_AT);
  });

  it('passes every cutMetrics row at 60 fps: the flat leads the bat, the edge the cut, the cut winds up and stops dead', () => {
    const f = testFrame();
    const dt = 0.016;
    const steps = Math.ceil((SHAKE_AT - SHOW) / dt) + 1;
    const hist = new Float64Array(steps * HIST_STRIDE);
    const p = bladePose();
    const stop = bladePose();
    const tip = new THREE.Vector3(), mono = new THREE.Vector3(), flat = new THREE.Vector3();
    let n = 0;
    for (let i = 0; i < steps; i++) {
      const t = SHOW + i * dt;
      if (t >= SHAKE_AT) break;
      poseAt(p, t, f, stop);
      tipOf(p, tip);
      monoOf(p, mono);
      flat.crossVectors(p.edge, p.dir).normalize();
      writeRow(hist, n++, t, tip, mono, p.edge, flat, p.dir, tip);
    }
    const m = cutMetrics(hist, n, disarm.cuts!);
    expect(m.leads[0]!).toBeLessThanOrEqual(15);
    expect(m.cutTip[0]!.metres).toBeGreaterThanOrEqual(0.8);
    expect(m.leads[1]!).toBeLessThanOrEqual(15);
    // The coil carries on from the bat's follow-through, which has already taken the point out to the right: the point
    // moves this much further from where the cut will end (0.63 m in the game; the old held wind-up read 0.70).
    expect(m.windup[1]!.dist).toBeGreaterThanOrEqual(0.35);
    expect(m.cutTip[1]!.metres).toBeGreaterThanOrEqual(0.9);
    expect(m.stop[1]!.secs).toBeLessThanOrEqual(0.05 + 1e-6);
    expect(m.stop[1]!.still).toBeGreaterThanOrEqual(0.3);
  });

  for (const type of ['trooper', 'warden', 'sniper'] as const) {
    it(`armCheck: nothing over the limits on ${type} (wrists, sleeves, reach, what leads, roll outside the turns)`, () => {
      const r = armCheck(disarm, 'stand', { type });
      expect(r.notes).toEqual([]);
      expect(r.over, r.over.join('; ')).toEqual([]);
      expect(r.roll).toBeLessThanOrEqual(5);
      expect(r.cuts[0]!.lead).toBeLessThanOrEqual(15);
      expect(r.cuts[1]!.lead).toBeLessThanOrEqual(15);
      expect(r.rows.some(row => row.sleeve)).toBe(false);
      // The right wrist through the scene's own part (to the shake): where a held grip may be.
      for (const row of r.rows) if (row.t >= SHOW + 0.05 && row.t <= SHAKE_AT && row.R.shown) expect(row.R.wrist, `${row.t}`).toBeLessThanOrEqual(26);
      // The hand really crosses the screen in each swing's window (the old pivot swings moved it 0.25 and 0.33 m in
      // windows half again as long), and the guard is off to the side at each hit.
      expect(r.cuts[0]!.hands).toBeGreaterThanOrEqual(0.25);
      expect(r.cuts[1]!.hands).toBeGreaterThanOrEqual(0.25);
      const at = (t: number) => r.rows.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a));
      // In half-screens: the hand in the lower part of the picture at both hits (not across his chest; a taller man's
      // rifle is higher, and the hand with it; the cut's plane steepens for him, `cutTilt`), right of the middle at the
      // bat and left of it at the cut.
      expect(at(BAT).R.x).toBeGreaterThan(0.2);
      expect(at(BAT).R.y).toBeLessThan(-0.3);
      expect(at(THROAT).R.x).toBeLessThan(-0.15);
      expect(at(THROAT).R.y).toBeLessThan(-0.35);
      // And at the stop the whole katana is left of him: its base and its point both in the left third.
      const stop = at(END2 + 0.02).prop!;
      expect(stop.base[0]).toBeLessThan(-0.3);
      expect(stop.tip[0]).toBeLessThan(-0.3);
    });
  }

  it('he is square to the player and upright again at the kill (the real animator, his own posture keys)', () => {
    for (const type of ['trooper', 'warden', 'sniper'] as const) {
      const stage = stageStandIn('stand', 1.35, { type });
      const char = stage.char;
      const anim = new HumanoidAnimator(char.bones, char.rig, archetypeById(type), char.root, new Set(), () => false);
      const dt = 1 / 120;
      let key = -2;
      const up0 = new THREE.Vector3(), up = new THREE.Vector3();
      let rocked = 0;
      for (let t = 0; t <= KILL; t += dt) {
        let ki = -1;
        for (let j = 0; j < disarm.victim.length; j++) if (disarm.victim[j]!.t <= t) ki = j;
        if (ki !== key) {
          key = ki;
          const k = ki >= 0 ? disarm.victim[ki]! : null;
          anim.scriptPosture({ ...postureShape('stand'), ...k?.shape }, k?.rate);
        }
        anim.update(dt, 0);
        char.root.updateMatrixWorld(true);
        up.set(0, 1, 0).transformDirection(char.bones[HB.chest]!.matrixWorld);
        if (Math.abs(t - (BAT - 0.02)) < dt / 2) up0.copy(up);
        // How far his chest leans to a side of where it was before the bat (about the line to the player).
        const lean = Math.abs(up.x - up0.x);
        if (t > BAT && t < BAT + 0.12) rocked = Math.max(rocked, lean);
        if (t > KILL - dt) expect(lean, `${type}: leaning ${lean.toFixed(3)} to a side at the kill`).toBeLessThanOrEqual(0.03);
      }
      // The bat did rock him.
      expect(rocked, `${type}: rocked ${rocked.toFixed(3)}`).toBeGreaterThan(0.03);
    }
  });
});

// ---------------------------------------------------------------------------------------------
// The whole scene on the real EnemyManager, Outpost and damage model
// ---------------------------------------------------------------------------------------------

function character(id: EnemyId): CharacterInstance {
  const rig = rigFor(archetypeById(id));
  const root = new THREE.Group();
  new THREE.Scene().add(root);
  const bones = rig.bones.map(() => new THREE.Bone());
  rig.bones.forEach((def, i) => {
    bones[i]!.position.set(...def.offset);
    (def.parent >= 0 ? bones[def.parent]! : root).add(bones[i]!);
  });
  // Attach a fake primary weapon mesh to handR so DroppedWeapons.drop + fling can throw it.
  const gunMesh = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.6), new THREE.MeshBasicMaterial());
  bones[HB.handR]!.add(gunMesh);
  root.updateMatrixWorld(true);
  const anim = {
    flinch: vi.fn(), stumble: vi.fn(), play: vi.fn(), daze: vi.fn(), guard: vi.fn(), holdWound: vi.fn(),
    getUp: vi.fn(), setLocomotion: vi.fn(), update: vi.fn(), setPosture: vi.fn(), scriptPosture: vi.fn(), blendFrom: vi.fn(),
  };
  return {
    archetype: id, rig, root, bones, severed: new Set(), anim, hitFlash: vi.fn(), setBloodiness: vi.fn(),
    setBurn: vi.fn(), setFrost: vi.fn(), isFractured: () => false,
    props: [{ bone: HB.handR, object: gunMesh }],
    attachProp: (bone: number, prop: THREE.Object3D) => bones[bone]!.add(prop),
    release: vi.fn(), setLod: vi.fn(), hideLimb: vi.fn(), addWound: vi.fn(),
  } as unknown as CharacterInstance;
}

function game(energy: boolean) {
  const sprays: { dir: THREE.Vector3; opts: { vaporize?: boolean; pulse?: boolean }; t: number; eye: THREE.Vector3; throat: THREE.Vector3 }[] = [];
  const severs: { region: string; t: number; vaporize: boolean }[] = [];
  const ragdolls: { t: number; seize: unknown; limp?: boolean; impulse?: THREE.Vector3 }[] = [];
  const flung: THREE.Vector3[] = [];
  const jets: { what: string; dir: THREE.Vector3; t: number }[] = [];
  const ducks: { amount: number; seconds: number; t: number }[] = [];
  const gore = {
    wound: vi.fn(() => false), headPellets: vi.fn(() => 1), sever: vi.fn(() => null),
    knockdown: vi.fn(() => false), downed: vi.fn(() => null), handedBack: vi.fn(() => null),
    rouse: vi.fn(), collapse: vi.fn(),
    // The options object is the damage model's own, reused: what it held at the call is copied.
    ragdoll: vi.fn((_c: unknown, o?: { seize?: unknown; limp?: boolean; impulses?: { impulse: THREE.Vector3 }[] }) => {
      ragdolls.push({ t: ctx.time.playerElapsed - started, seize: o?.seize, limp: o?.limp, impulse: o?.impulses?.[0]?.impulse.clone() });
    }), headshot: vi.fn(), gib: vi.fn(), blowOut: vi.fn(),
    slice: vi.fn(), vaporize: vi.fn(), owns: () => false,
    // The callers pass shared scratch vectors: what each call threw is copied as it was.
    fling: vi.fn((_c: unknown, imp: THREE.Vector3) => { flung.push(imp.clone()); return true; }), giveBack: vi.fn(() => true),
    flickLine: vi.fn(), clutchWound: vi.fn(), cutLine: vi.fn(),
    throatSpray: vi.fn((c: CharacterInstance, dir: THREE.Vector3, opts: { vaporize?: boolean; pulse?: boolean }) => {
      sprays.push({ dir: dir.clone(), opts: { ...opts }, t: ctx.time.playerElapsed - started, eye: player.eye.clone(), throat: victimPoint(c, 'throat', undefined, new THREE.Vector3()) });
    }),
  };
  gore.sever = vi.fn((_c: unknown, region: string, d: DamageInfo) => {
    severs.push({ region, t: ctx.time.playerElapsed - started, vaporize: d.vaporize === true });
    return null;
  }) as unknown as typeof gore.sever;
  const physics = {
    raycast: (o: THREE.Vector3, d: THREE.Vector3) => (d.y < -0.5 ? { distance: o.y, point: new THREE.Vector3(o.x, 0, o.z), normal: new THREE.Vector3(0, 1, 0) } : null),
    raycastInto: (o: THREE.Vector3, d: THREE.Vector3, max: number, _mask: number, out: { distance: number; point: THREE.Vector3 }) => {
      if (d.y >= 0) return false;
      const t = o.y / -d.y;
      if (t > max) return false;
      out.distance = t;
      out.point.set(o.x + d.x * t, 0, o.z + d.z * t);
      return true;
    },
    overlapCapsule: () => false, sweepCapsule: () => null, radialListeners: new Set(), bandListeners: new Set(), preStep: new Set(),
  };
  const log: { what: string; t: number }[] = [];
  let started = -1;
  const ctx = makeCtx({
    gore: gore as unknown as Ctx['gore'],
    characters: { spawn: (id: EnemyId) => character(id) } as unknown as Ctx['characters'],
    audio: {
      play: (id: string) => { log.push({ what: id, t: ctx.time.playerElapsed - started }); }, playOneOf: () => {}, startLoop: () => null,
      duck: (amount: number, seconds: number) => { ducks.push({ amount, seconds, t: ctx.time.playerElapsed - started }); },
    } as unknown as Ctx['audio'],
    physics: physics as unknown as Ctx['physics'],
    world: { nav: { groundHeight: () => 0, nearest: () => false } } as unknown as Ctx['world'],
  });
  const record = (name: string) => new Proxy({}, {
    get: (_t, call) => (...a: unknown[]) => {
      const t = ctx.time.playerElapsed - started;
      log.push({ what: `${name}.${String(call)}(${a.filter(x => typeof x !== 'object').join(',')})`, t });
      // The blood effects' directions (a drop's velocity), kept for the spray-direction checks.
      if (name === 'fx' && (call === 'bloodJet' || call === 'bloodSpray' || call === 'bloodDrip') && a[1] instanceof THREE.Vector3) {
        jets.push({ what: String(call), dir: (a[1] as THREE.Vector3).clone(), t });
      }
    },
  });
  (ctx as { fx: unknown }).fx = record('fx');
  (ctx as { camera: unknown }).camera = record('camera');
  (ctx.render as unknown as { lights?: unknown }).lights = { flash: vi.fn() };
  const player = {
    position: new THREE.Vector3(0, 0, 5.4), eye: new THREE.Vector3(0, 1.62, 5.4), velocity: new THREE.Vector3(), forward: new THREE.Vector3(0, 0, -1),
    yaw: 0, pitch: 0, health: 40, maxHealth: 100, armor: 20, armorCap: 200, alive: true, state: 'ground', parked: false, grace: 0,
    grounded: true, sliding: false, wallRunning: false, speed: 0, crouched: false, interceptor: null as unknown,
    park(feet: THREE.Vector3) { player.parked = true; player.position.copy(feet); },
    unpark(g: number) { player.parked = false; player.grace = g; },
    carry(feet: THREE.Vector3) { if (!player.parked) return; player.position.copy(feet); player.eye.copy(feet); player.eye.y += 1.62; },
    teleport(at: THREE.Vector3) { player.position.copy(at); },
    heal(n: number) { player.health = Math.min(player.maxHealth, player.health + n); },
    addArmor(n: number) { player.armor = Math.min(player.armorCap, player.armor + n); },
    takeDamage(d: { amount: number }) {
      if (player.parked || player.grace > 0) return;
      player.health -= d.amount;
      ctx.events.emit('player:damaged', { amount: d.amount, type: 'bullet' });
    },
  };
  (ctx as { player: unknown }).player = player;
  const side = () => ({ position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), pose: new Float32Array(20), trigger: 0, shown: false });
  const bone = () => ({ position: new THREE.Vector3(), quaternion: new THREE.Quaternion() });
  const katana: string[] = [];
  let shown = false;
  const socketStub = new THREE.Object3D();
  const model = { root: new THREE.Group(), sockets: { tip: socketStub, mono: socketStub, guard: socketStub, gripR: socketStub }, parts: {} };
  const hands = {
    owns: false, L: side(), R: side(), endL: new THREE.Vector3(0, -2, 0), endR: new THREE.Vector3(0, -2, 0), root: new THREE.Group(),
    own(on: boolean) { this.owns = on; },
    setProp: (id: string, _hand: string, show: boolean) => { if (id === 'katana') shown = show; },
    placeProp: vi.fn(), slideGrip: vi.fn(), gripTarget: vi.fn(), setHand: vi.fn(), solve: vi.fn(),
    propShown: (id: string) => id === 'katana' && shown,
    prop: (id: string) => (id === 'katana' ? model : undefined),
    setKatana: (o: { energy: boolean }) => katana.push(`energy:${o.energy}`),
    clipBlade: vi.fn(),
    trail: (on: boolean, life?: number) => katana.push(`trail:${on}:${life}`),
    bladeBlood: (a: number) => katana.push(`blood:${a}`),
    beam: (a: number) => katana.push(`beam:${a}`),
    arm: () => ({ bones: [bone(), bone(), bone(), bone()] }),
  };
  (ctx as { weapons: unknown }).weapons = { current: 'sword', fitted: new Set(energy ? ['swordEnergy'] : []), setHolstered: vi.fn(), meleeHold: null as unknown };
  (ctx as { viewmodel: unknown }).viewmodel = { execHands: hands, toView: (w: THREE.Vector3, o: THREE.Vector3) => o.copy(w) };
  (ctx as { progression: unknown }).progression = { isActive: () => false };
  (ctx as { hud: unknown }).hud = { follow: vi.fn(() => () => {}), feed: vi.fn(), hold: vi.fn(), marker: vi.fn(() => () => {}), callout: vi.fn(), seat: vi.fn() };
  const manager = new EnemyManager(ctx);
  const o = manager.outpost as Outpost;
  o.init();
  const x = o.executions as Executions;
  // The game offers the katana's scenes only with registry KATANA_EXECUTIONS on; this test plays its own scene either way.
  x.scenes = SCENES;
  const w = (manager as unknown as { w: { now: number } }).w;
  const frame = (dt = 1 / 60) => {
    ctx.time.dt = ctx.time.playerDt = dt;
    ctx.time.elapsed += dt;
    ctx.time.playerElapsed += dt;
    ctx.time.frame++;
    w.now = ctx.time.elapsed;
    (manager as unknown as { sensePlayer(): void }).sensePlayer();
    if (player.grace > 0) player.grace = Math.max(0, player.grace - dt);
    x.update();
    (o as unknown as { dropped: { update(dt: number): void } }).dropped.update(dt);
    (x as unknown as { late(): void }).late();
  };
  const run = (seconds: number) => { for (let t = 0; t < seconds; t += 1 / 60) frame(); };
  const man = () => {
    const at = new THREE.Vector3(0, 0, 4);
    const squad = o.muster(1, at.clone());
    const s = o.soldierOf(o.enlistInto(squad, 'trooper', at.clone())!)!;
    s.morale = 20;
    s.state = 'panicked';
    s.weapon = 'primary';
    return s;
  };
  const start = (s: ReturnType<typeof man>) => {
    started = ctx.time.playerElapsed;
    return x.startOn(s, 'katanaDisarm');
  };
  return { ctx, o, x, manager, player, hands, katana, log, sprays, severs, jets, ducks, ragdolls, flung, gore, frame, run, man, start, now: () => ctx.time.playerElapsed - started };
}

describe('katanaDisarm on the real Outpost', () => {
  let saved: ActiveContract;
  beforeAll(() => {
    saved = { ...ACTIVE };
    Object.assign(ACTIVE, pickContract('outpost', null));
  });
  afterAll(() => {
    Object.assign(ACTIVE, saved);
  });

  for (const energy of [false, true]) {
    it(`${energy ? 'energy blade: rifle knocked away at 0.44, seam at 0.74, artery and kill at 0.84, burnt away' : 'steel: rifle knocked away at 0.44, gash at 0.74, artery at 0.84, kneeling past the release, falls limp a second after it'}`, () => {
      const g = game(energy);
      const s = g.man();
      const startPos = s.e.position.clone();
      g.run(0.2);

      const kills: { t: number; k: KillEvent }[] = [];
      const ends: number[] = [];
      let hurt = 0;
      g.ctx.events.on('enemy:killed', k => kills.push({ t: g.now(), k }));
      g.ctx.events.on('execution:end', () => ends.push(g.now()));
      g.ctx.events.on('player:damaged', e => { hurt += e.amount; });

      const scale = g.ctx.time.scale;
      expect(g.start(s)).toBe(true);
      expect(g.x.metrics.id).toBe('katanaDisarm');

      let weaponBefore: string | null = null;
      let weaponAfter: string | null = null;
      let aliveAtCut: boolean | null = null;
      let aliveBefore: boolean | null = null;
      let aliveAfter: boolean | null = null;
      // Steel: what he is from the artery to his fall (the player free from `LENGTH`).
      const at: Record<string, { alive: boolean; kneel: number; executing: boolean; fighting: boolean; doomed: boolean; standing: number; parked: boolean; again: boolean; hurtBy: boolean } | null> = {
        release: null, half: null, late: null,
      };
      const kneelOf = () => {
        const calls = (s.e.char.anim as unknown as { scriptPosture: { mock: { calls: [{ kneel?: number }][] } } }).scriptPosture.mock.calls;
        return calls.length ? (calls[calls.length - 1]![0].kneel ?? 0) : 0;
      };
      const look = () => ({
        alive: s.e.alive, kneel: kneelOf(), executing: s.executing !== null, fighting: s.fighting, doomed: (s.e as unknown as { doomed: boolean }).doomed,
        standing: g.manager.standing, parked: g.player.parked,
        // Nothing else can take him: another execution, a round of the player's.
        again: g.x.startOn(s, 'katanaDisarm'),
        hurtBy: s.e.damageFilter ? s.e.damageFilter({ amount: 10, type: 'bullet', point: new THREE.Vector3(), dir: new THREE.Vector3(), force: 1, source: 'rifle' } as DamageInfo) : true,
      });
      for (let i = 0; i < Math.round((RAGDOLL + 0.7) * 60); i++) {
        if (g.player.parked) g.player.takeDamage({ amount: 10 });
        g.frame();
        const t = g.now();
        if (weaponBefore === null && t >= BAT - 0.02) weaponBefore = s.weapon;
        if (weaponAfter === null && t >= BAT + 0.02) weaponAfter = s.weapon;
        if (aliveAtCut === null && t >= THROAT + 0.03) aliveAtCut = s.e.alive;
        if (aliveBefore === null && t >= KILL - 0.02) aliveBefore = s.e.alive;
        if (aliveAfter === null && t >= KILL + 0.02) aliveAfter = s.e.alive;
        if (at.release === null && t >= LENGTH + 0.02) at.release = look();
        if (at.half === null && t >= LENGTH + 0.5) at.half = look();
        if (at.late === null && t >= LENGTH + 1.5) at.late = look();
        expect(g.ctx.time.scale).toBe(scale);
      }

      expect(hurt).toBe(0);
      expect(weaponBefore).toBe('primary');
      expect(weaponAfter).toBe('none');
      // Alive through the cut and the beat after it. The energy blade kills him on the artery's frame; steel leaves him
      // alive on his knees past the player's release, and he falls a second after it.
      expect(aliveAtCut).toBe(true);
      expect(aliveBefore).toBe(true);
      expect(aliveAfter).toBe(energy ? false : true);
      if (!energy) {
        for (const [name, l] of [['release', at.release], ['release + 0.5 s', at.half]] as const) {
          expect(l, name).not.toBeNull();
          expect(l!.parked, `${name}: the player is free`).toBe(false);
          expect(l!.alive, `${name}: alive`).toBe(true);
          expect(l!.kneel, `${name}: on his knees`).toBe(1);
          expect(l!.executing, `${name}: still the scene's`).toBe(true);
          expect(l!.fighting, `${name}: out of the fight`).toBe(false);
          expect(l!.doomed, `${name}: doomed`).toBe(true);
          expect(l!.standing, `${name}: the wave does not wait on him`).toBe(0);
          expect(l!.again, `${name}: cannot be executed again`).toBe(false);
          expect(l!.hurtBy, `${name}: a round does nothing`).toBe(false);
          expect(s.e.scriptedNpc).toBe(true);
          expect(s.e.attack ?? null).toBeNull();
        }
        expect(at.late!.alive, 'dead by release + 1.5 s').toBe(false);
        expect(at.late!.executing).toBe(false);
      }

      // His hands stay on: nothing is cut off him, before the kill or by it.
      expect(g.severs).toEqual([]);
      for (const region of ['handR', 'handL', 'head'] as const) expect(s.e.char.severed.has(region)).toBe(false);
      // The rifle is knocked well away from him.
      expect(s.droppedAt).not.toBeNull();
      // No clutch at the throat, ever: he goes from standing to a ragdoll.
      expect(g.gore.clutchWound).not.toHaveBeenCalled();
      expect(g.gore.collapse).not.toHaveBeenCalled();

      // The music held down from the first frame until after the kill.
      expect(g.ducks).toHaveLength(1);
      expect(g.ducks[0]!.amount).toBe(MUSIC_DUCK);
      expect(g.ducks[0]!.seconds).toBeCloseTo(KILL + MUSIC_BACK, 9);
      expect(g.ducks[0]!.t).toBeLessThan(0.05);

      // The artery once, on its frame, at the camera (within 20 degrees of the line from his throat to the eye): steel's a
      // heartbeat (`pulse`), the energy blade's its sparks as before.
      expect(g.sprays).toHaveLength(1);
      const sp = g.sprays[0]!;
      expect(sp.opts.vaporize).toBe(energy);
      expect(sp.opts.pulse === true).toBe(!energy);
      expect(sp.t).toBeGreaterThanOrEqual(ARTERY - 1e-6);
      expect(sp.t).toBeLessThan(ARTERY + 1 / 60 + 1e-6);
      const toEye = sp.eye.clone().sub(sp.throat).normalize();
      expect(deg(sp.dir.angleTo(toEye)), 'artery off the camera line').toBeLessThanOrEqual(20);

      // The kill, once, the player's (the execution's source): chest region, no slice, head stays on. The energy blade's on the
      // artery's frame as it always was; steel's a second after the release, a limp fall forward that twitches once down.
      expect(kills).toHaveLength(1);
      const killAt = energy ? KILL : RAGDOLL;
      expect(kills[0]!.t).toBeGreaterThanOrEqual(killAt - 1e-6);
      expect(kills[0]!.t).toBeLessThan(killAt + 1 / 60 + 1e-6);
      expect(kills[0]!.k.damage.source).toBe('execute_katanaDisarm');
      expect(kills[0]!.k.damage.region).toBe('chest');
      expect(kills[0]!.k.damage.vaporize === true).toBe(energy);
      expect(g.gore.slice).not.toHaveBeenCalled();
      expect(kills[0]!.k.damage.deathSeize).toBe(energy ? DEATH_SEIZE : FALL_SEIZE);
      // The reward once, at the artery (the fatal blow), not at the fall.
      const feed = (g.ctx.hud as unknown as { feed: { mock: { calls: [string][] } } }).feed.mock.calls.filter(c => c[0].startsWith('EXECUTED'));
      expect(feed).toHaveLength(1);
      if (!energy) {
        expect(g.ragdolls).toHaveLength(1);
        expect(g.ragdolls[0]!.t).toBeCloseTo(kills[0]!.t, 6);
        expect(g.ragdolls[0]!.seize).toBe(FALL_SEIZE);
        expect(g.ragdolls[0]!.limp).toBe(true);
        // A nudge toward the player (his front: +Z here) and to his left, small: no throw.
        expect(g.ragdolls[0]!.impulse!.z).toBeGreaterThan(0);
        expect(g.ragdolls[0]!.impulse!.length()).toBeLessThanOrEqual(KILL_FORCE * 1.2);
        expect(g.flung).toHaveLength(0);
        // He staggered (the animator's catch steps) on the artery's frame, straight back.
        const stumble = (s.e.char.anim as unknown as { stumble: { mock: { calls: [THREE.Vector3, number, number][] } } }).stumble.mock.calls;
        expect(stumble.length).toBeGreaterThanOrEqual(1);
        expect(stumble[stumble.length - 1]![1]).toBe(STAGGER);
        // His sounds: every one he makes from the artery to the fall, while he lives.
        for (const b of BLEED_SOUNDS) expect(g.log.some(l => l.what === b.id && Math.abs(l.t - b.t) < 1 / 60 + 1e-6), b.id).toBe(true);
      } else {
        // The energy blade burns him away where he stands: the throw at the kill, nothing after, and none of steel's sounds.
        expect(g.flung.length).toBeLessThanOrEqual(1);
        expect(g.log.some(l => l.what === 'exec_takedown_gurgle' || l.what === 'ragdoll_impact_soft')).toBe(false);
      }

      // The swings: the heavy one before the bat, the light one before the cut, each peaking `SWING_LEAD` ahead of its hit,
      // each with its bright layer; the clang on the bat's frame.
      const times = (id: string) => g.log.filter(l => l.what === id).map(l => l.t);
      const frameOf = 1 / 60 + 1e-6;
      expect(times('katana_swing_heavy')).toHaveLength(1);
      expect(times('katana_swing_light')).toHaveLength(1);
      expect(Math.abs(times('katana_swing_heavy')[0]! - (BAT - SWING_LEAD - SWING_PEAK.katana_swing_heavy))).toBeLessThan(frameOf);
      expect(Math.abs(times('katana_swing_light')[0]! - (THROAT - SWING_LEAD - SWING_PEAK.katana_swing_light))).toBeLessThan(frameOf);
      for (const b of Object.values(BRIGHT)) expect(times(b.id), b.id).toHaveLength(1);
      expect(times(BRIGHT.bat.id)[0]!).toBeLessThan(BAT - 0.05);
      expect(times(BRIGHT.throat.id)[0]!).toBeLessThan(THROAT - 0.05);
      expect(times('katana_deflect_block')).toHaveLength(1);
      expect(Math.abs(times('katana_deflect_block')[0]! - (BAT - CLANG_LEAD))).toBeLessThan(frameOf);
      expect(times('vox_pain')).toEqual([]);
      expect(g.log.some(l => l.what.startsWith('fx.sparks') && Math.abs(l.t - BAT) < frameOf)).toBe(true);
      // The ribbon is the short one.
      expect(g.katana).toContain(`trail:true:${TRAIL_LIFE}`);

      const right = new THREE.Vector3(1, 0, 0);   // the player's right: yaw 0 looks down -Z
      if (energy) {
        expect(g.gore.wound).not.toHaveBeenCalled();
        expect(g.gore.cutLine).toHaveBeenCalledTimes(1);
        expect(g.katana).not.toContain('blood:1');
        expect(g.jets).toHaveLength(0);
        expect(g.log.some(l => l.what.startsWith('fx.lensBlood') || l.what === 'katana_flesh_hit' || l.what === 'katana_stab_rip' || l.what === 'katana_throat')).toBe(false);
        expect(g.log.some(l => l.what === 'katana_energy_sear' && Math.abs(l.t - THROAT) < frameOf)).toBe(true);
        expect(times('katana_energy_swing').length).toBeGreaterThanOrEqual(2);
      } else {
        // The gash: one katana wound on his neck along the throat cut's plane (level across, tilted as the blade climbs).
        expect(g.gore.wound).toHaveBeenCalledTimes(1);
        const d = (g.gore.wound as unknown as { mock: { calls: [unknown, DamageInfo, number][] } }).mock.calls[0]![1];
        expect(d.source).toBe('sword');
        expect(d.type).toBe('slash');
        expect(d.bone).toBe(HB.neck);
        expect(d.slicePlaneNormal!.length()).toBeCloseTo(1, 6);
        expect(d.slicePlaneNormal!.y).toBeCloseTo(Math.cos(lastTilt()), 5);
        expect(Math.abs(d.slicePlaneNormal!.x)).toBeLessThan(1e-6);
        // The hit spurt at the throat cut: every jet and drop goes to the screen's left (within 45 degrees of it).
        const atThroat = g.jets.filter(j => Math.abs(j.t - THROAT) < frameOf);
        expect(atThroat.length).toBe(1 + HIT_DROPS);
        // A soft jet and no spray burst at the cut.
        expect(atThroat.filter(j => j.what === 'bloodSpray')).toHaveLength(0);
        for (const j of atThroat) expect(j.dir.clone().normalize().dot(right), j.what).toBeLessThan(-Math.SQRT1_2);
        expect(g.katana.indexOf('blood:1')).toBeGreaterThan(-1);
        expect(g.katana.indexOf('blood:0')).toBeGreaterThan(g.katana.indexOf('blood:1'));
        expect(g.log.some(l => l.what.startsWith('fx.lensBlood'))).toBe(true);
        const near = (id: string, t: number) => g.log.some(l => l.what === id && Math.abs(l.t - t) < frameOf);
        expect(near('katana_flesh_hit', THROAT - NECK_LEAD)).toBe(true);
        expect(near('katana_stab_rip', THROAT - NECK_LEAD)).toBe(true);
        expect(near('katana_throat', THROAT)).toBe(true);
        // The blade in his neck has its own tenth of a second before the artery.
        expect(times('katana_flesh_hit')[0]!).toBeLessThan(ARTERY - 0.05);
        // The cut throat's sounds go before the spurt's jet on that frame (the jet would take its `blood_spray_jet` layer).
        const iThroat = g.log.findIndex(l => l.what === 'katana_throat');
        const iJet = g.log.findIndex(l => l.what.startsWith('fx.bloodJet') && Math.abs(l.t - THROAT) < frameOf);
        expect(iThroat).toBeGreaterThan(-1);
        expect(iThroat).toBeLessThan(iJet);
        expect(g.log.some(l => l.what === 'katana_energy_swing')).toBe(false);
      }

      expect(g.gore.flickLine).toHaveBeenCalledTimes(1);
      const flick = (g.gore.flickLine as unknown as { mock: { calls: [unknown, unknown, number, string][] } }).mock.calls[0]!;
      expect(flick[3]).toBe(energy ? 'scorch' : 'blood');

      expect(ends).toHaveLength(1);
      expect(ends[0]!).toBeGreaterThanOrEqual(LENGTH - 1e-6);
      // The player's lock is exactly as long as it was: let go on the scene's own `LENGTH` (2.01 s), whatever he does after.
      expect(ends[0]!).toBeLessThan(LENGTH + 1 / 60 + 1e-6);
      expect(g.player.parked).toBe(false);
      expect(g.hands.owns).toBe(false);
      void startPos;
    });
  }
});
