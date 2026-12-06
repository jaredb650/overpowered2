/**
 * Disarm and cut (scenes/katanaDisarm.ts, katana plan section 7.7, the owner's second design of 2026-12-06): its times and
 * tracks against the contract; cut 1 as one motion from the first frame (no hold: the right hand never under 30% of its
 * own top speed before the contact) on the turned grip, edge first through both wrists at 0.42, where both hands come off;
 * the one smooth regrip to the plain grip in the recovery and nowhere else; the tip-only throat cut on `throat` at 0.67
 * with the gash, one spurt to the screen's left and the artery at the camera; his arms hanging clear of his neck and chest
 * after the cut; `cutMetrics` at 60 fps; `armCheck` across Trooper / Warden / Sniper; and the full scene on the real
 * Outpost and damage model (steel and energy blade).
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
  ARTERY, CALL_SOUNDS, DEATH_SEIZE, KILL_FORCE, PUSH, CUT1, CUT2, DRAW, END1, END2, GUN_DIR, GUN_SPEED, HIT_DIR, HIT_DROPS, HOLD, KILL, LENGTH, MONO_ALONG,
  MONO_EDGE, NECK_PLANE, REGRIP_FROM, REGRIP_TO, SHAKE_AT, SHOW, SPRAY_DIR, THROAT, TIP_ALONG, TOP, TRAIL_OFF, TUNE, TURN,
  TURN_CUT1, TURN_WINDOW, WIND2, WRISTS, cut2Smooth, disarmFrame, disarmPose, gripAt, strikeTh, strikeUp,
} from './katanaDisarm';
import { SHAKE, SHAKE_CALL, SWING_PEAK, shakeDrawAt, shakeLength } from './katanaShake';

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

  it('its times: one motion to the wrists at 0.42, the regrip in the recovery, the throat at 0.67, within 2.1 s', () => {
    expect(SHOW).toBe(0.18);
    expect(TOP).toBe(0.32);
    expect(CUT1).toBe(0.39);
    expect(WRISTS).toBe(0.42);
    expect(END1).toBe(0.45);
    expect(REGRIP_FROM).toBeGreaterThan(END1);
    expect(REGRIP_TO - REGRIP_FROM).toBeGreaterThanOrEqual(0.12);
    expect(REGRIP_TO - REGRIP_FROM).toBeLessThanOrEqual(0.15);
    expect(REGRIP_TO).toBeLessThanOrEqual(CUT2);
    expect(WIND2).toBe(0.6);
    expect(CUT2).toBe(0.64);
    expect(THROAT).toBe(0.67);
    expect(END2).toBe(0.71);
    expect(ARTERY).toBeGreaterThan(THROAT);
    // Dead on the throat cut's own frame: no dying on his feet. The shake once he is going over.
    expect(KILL).toBe(THROAT);
    expect(SHAKE_AT).toBe(0.92);
    expect(DRAW).toBeCloseTo(1.42, 9);
    expect(LENGTH).toBeCloseTo(1.57, 9);
    expect(disarm.killAt).toBe(KILL);
    expect(disarm.drawAt).toBe(shakeDrawAt(SHAKE_AT));
    expect(disarm.length).toBe(shakeLength(SHAKE_AT));
    expect(disarm.length).toBeLessThanOrEqual(2.1);

    // Cut 1 has no wind-up to measure (it runs from the first frame) and runs on into the recovery.
    expect(disarm.cuts).toEqual([
      { from: CUT1, to: END1, tip: 0.8, noWind: true, noStop: true },
      { from: CUT2, to: END2, tip: 0.9 },
    ]);
    // The half turn between the cuts (holding the regrip) and the shake's turn; nothing else turns the blade.
    expect(disarm.turns).toEqual([TURN_WINDOW, expect.anything()]);
    expect(TURN_WINDOW.from).toBe(END1);
    expect(TURN_WINDOW.from).toBeLessThanOrEqual(REGRIP_FROM);
    expect(TURN_WINDOW.to).toBeGreaterThanOrEqual(REGRIP_TO);
    expect(TURN_WINDOW.to).toBeLessThan(CUT2);
    expect(disarm.turns![1]!.from).toBe(SHAKE_AT);

    const k = disarm.kill!;
    expect(k.type).toBe('slash');
    expect(k.region).toBe('chest');
    expect(k.at).toBe('collar');
    expect(k.slice).toBeUndefined();
    expect(k.gib).toBeUndefined();
    expect(disarm.contact).toEqual({ t: THROAT, at: 'throat', prop: 'katana', socket: 'tip' });
    expect(disarm.cues.some(c => 'fov' in c)).toBe(false);
  });

  it('the grip: turned through cut 1, one smooth slide to plain inside its window, plain for the throat cut and the shake', () => {
    expect(TURN_CUT1).toEqual({ R: true });
    expect(TURN).toEqual({ R: false });
    expect(HOLD).toEqual({ R: false });
    let prev = 1;
    for (let t = 0; t <= LENGTH + 1e-9; t += 1 / 240) {
      const g = gripAt(t);
      if (t < REGRIP_FROM) expect(g).toBe(TURN_CUT1);
      else if (t >= REGRIP_TO) expect(g).toBe(TURN);
      else {
        // Part way round the hilt, never back: from turned (1) down to plain (0).
        expect(typeof g.R).toBe('number');
        const r = g.R as number;
        expect(r).toBeGreaterThanOrEqual(0);
        expect(r).toBeLessThanOrEqual(1);
        expect(r).toBeLessThanOrEqual(prev + 1e-9);
        prev = r;
      }
    }
  });

  it('every sound is a catalog id, cues on their hits; the hands cut sounds the blade in flesh and a limb coming off', () => {
    for (const c of disarm.cues) if ('sound' in c) expect(isSound(c.sound), c.sound).toBe(true);
    for (const id of CALL_SOUNDS) expect(isSound(id), id).toBe(true);
    expect(CALL_SOUNDS).toEqual(expect.arrayContaining(['katana_flesh_hit', 'katana_slice_kill']));
    const call = (name: string) => (disarm.cues.find(c => 'call' in c && c.call === name) as { t: number } | undefined)?.t ?? NaN;
    expect(call('disarm:hands')).toBe(WRISTS);
    expect(call('disarm:throat')).toBe(THROAT);
    expect(call('disarm:artery')).toBe(ARTERY);
    expect(call('disarm:bat')).toBeNaN();
    const swings = disarm.cues.filter(c => 'sound' in c && c.sound === 'katana_swing_light').map(c => c.t);
    expect(swings).toEqual([WRISTS - SWING_PEAK.katana_swing_light, THROAT - SWING_PEAK.katana_swing_light].map(t => +t.toFixed(3)));
    for (const t of swings) expect(disarm.cues.some(c => 'call' in c && c.call === SHAKE_CALL.energySwing && c.t === t)).toBe(true);
    expect(call('disarm:trailOn')).toBe(CUT1);
    expect(disarm.cues.some(c => 'call' in c && c.call === 'disarm:trailOn' && c.t === CUT2)).toBe(true);
    expect(disarm.cues.some(c => 'call' in c && c.call === 'disarm:trailOff' && c.t === TRAIL_OFF)).toBe(true);
    expect(call(SHAKE_CALL.cast)).toBeCloseTo(SHAKE_AT + SHAKE.cast, 9);
  });

  it('victim keys: holds the rifle to the wrists cut, then arms hanging at his sides on every key (no clutch), to the kill', () => {
    for (const k of disarm.victim) {
      expect(k.shape.flare).toBe(0);
      // He is a ragdoll from the throat cut: no posture key after it.
      expect(k.t).toBeLessThan(KILL);
    }
    const before = disarm.victim.filter(k => k.t < WRISTS);
    expect(before.length).toBeGreaterThan(0);
    for (const k of before) expect(k.shape.hands).toBe(0);
    const after = disarm.victim.filter(k => k.t >= WRISTS);
    expect(after.length).toBeGreaterThanOrEqual(2);
    for (const k of after) {
      // Straight down from each shoulder, a little out and forward: never across his chest, never up at his neck.
      expect(k.shape.hands).toBe(1);
      expect(k.shape.y!).toBeLessThanOrEqual(-0.85);
      expect(k.shape.x!).toBeGreaterThan(0.1);
      expect(Math.abs(k.shape.z!)).toBeLessThanOrEqual(0.1);
      expect(k.shape.claw ?? 0).toBe(0);
    }
    expect(disarm.victim.some(k => (k.shape.drop ?? 0) > 0)).toBe(false);
  });

  it('camera is zero at glide end (0.2) and level again well before scene end (K2, K10)', () => {
    const c = new THREE.Vector3();
    expect(sampleCamera(disarm.camera, 0.2, c).length()).toBe(0);
    expect(sampleCamera(disarm.camera, TOP, c).x).toBeGreaterThan(0);
    expect(sampleCamera(disarm.camera, WIND2, c).x).toBeLessThan(0);
    expect(sampleCamera(disarm.camera, LENGTH, c).length()).toBe(0);
  });

  it('left hand is open on the left during the cuts and off-screen by drawAt', () => {
    expect(disarm.left.every(k => k.pose === HANDS.open)).toBe(true);
    const last = disarm.left[disarm.left.length - 1]!;
    expect(last.t).toBeLessThanOrEqual(DRAW);
    expect((last.at as { view: V3 }).view[1]).toBeLessThanOrEqual(-0.4);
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
});

// ---------------------------------------------------------------------------------------------
// Geometry, the one motion, the regrip, cutMetrics (at 60 fps) & armCheck across archetypes
// ---------------------------------------------------------------------------------------------

describe('katanaDisarm: blade geometry, the one motion, the regrip, cutMetrics & armCheck', () => {
  it('cut 1\'s turn and lift: the turn still only at the top and falling after it, the lift 0 at the wrists', () => {
    expect(strikeTh(TOP)).toBeCloseTo(TUNE.wind1Th, 9);
    expect(strikeTh(WRISTS)).toBeCloseTo(TUNE.batTh, 9);
    expect(strikeTh(END1)).toBeCloseTo(TUNE.end1Th, 9);
    let prev = strikeTh(TOP);
    for (let t = TOP + 0.001; t <= END1 + 1e-9; t += 0.001) {
      const v = strikeTh(t);
      expect(v).toBeLessThan(prev);
      prev = v;
    }
    expect(strikeUp(TOP)).toBeCloseTo(TUNE.upTop, 9);
    expect(strikeUp(WRISTS)).toBe(0);
    // Still climbing at the top of the rise: the blade never stands still there.
    expect(strikeUp(TOP + 0.005)).toBeGreaterThan(strikeUp(TOP));
  });

  it('hits the middle of his hands with the cutting part at 0.42 and his throat with the tip at 0.67 (< 1 cm)', () => {
    const f = testFrame();
    const p = bladePose();
    disarmPose(p, WRISTS, f);
    expect(monoOf(p).distanceTo(f.G)).toBeLessThan(0.01);
    disarmPose(p, THROAT, f);
    expect(p.guard.clone().addScaledVector(p.dir, TIP_ALONG).distanceTo(f.T)).toBeLessThan(0.01);
  });

  it('cut2Smooth hits all 3 keys monotonically and keeps the 60 fps interpolated tip within 1.5 cm of his throat', () => {
    const { wind2Th, throatTh, end2Th, throatRate } = TUNE;
    expect(cut2Smooth(THROAT, CUT2, THROAT, END2, wind2Th, throatTh, end2Th, throatRate)).toBeCloseTo(throatTh, 9);
    let prev = wind2Th;
    for (let t = CUT2; t <= END2 + 1e-9; t += 0.0005) {
      const v = cut2Smooth(t, CUT2, THROAT, END2, wind2Th, throatTh, end2Th, throatRate);
      expect(v).toBeGreaterThanOrEqual(prev - 1e-9);
      prev = v;
    }
    const f = testFrame();
    const pa = bladePose(), pb = bladePose();
    disarmPose(pa, THROAT - 0.006, f);
    disarmPose(pb, THROAT + 0.010, f);
    const tipA = pa.guard.clone().addScaledVector(pa.dir, TIP_ALONG);
    const tipB = pb.guard.clone().addScaledVector(pb.dir, TIP_ALONG);
    expect(tipA.lerp(tipB, 0.006 / 0.016).distanceTo(f.T)).toBeLessThan(0.015);
  });

  it('no hold from the rise to the wrists: the right hand never under 30% of its top speed, the blade fastest at contact', () => {
    // The real hands (the game's arms and katana), the scene's own grip each frame, 120 frames a second.
    const f = testFrame();
    const hands = realHands();
    hands.own(true);
    hands.setProp('katana', 'R', true, 'gripR');
    const p = bladePose();
    const dt = 1 / 120;
    const hand: number[] = [], blade: number[] = [];
    let prevH: THREE.Vector3 | null = null;
    let prevM: THREE.Vector3 | null = null;
    const n = Math.round((WRISTS - SHOW) / dt);
    for (let i = 0; i <= n; i++) {
      const t = SHOW + i * dt;
      disarmPose(p, t, f);
      poseKatana(hands, p.guard, p.dir, p.edge, 'one', gripAt(t));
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
    expect(low / peak, `right hand ${low.toFixed(2)} of ${peak.toFixed(2)} m/s`).toBeGreaterThanOrEqual(0.3);
    // The cutting part on the last frame into the wrists is within a tenth of its fastest, and far faster than the rise.
    const bladePeak = Math.max(...blade);
    expect(blade[blade.length - 1]! / bladePeak).toBeGreaterThanOrEqual(0.9);
    expect(bladePeak).toBeGreaterThan(12);
  });

  it('the regrip slides the hand round the hilt: the grip socket changes only inside its window, the hand never jumps', () => {
    const f = testFrame();
    const hands = realHands();
    hands.own(true);
    hands.setProp('katana', 'R', true, 'gripR');
    const p = bladePose();
    const dt = 1 / 120;
    let prevQ: THREE.Quaternion | null = null;
    let worst = 0;
    const sockets = new Set<string>();
    for (let t = SHOW; t < SHAKE_AT; t += dt) {
      disarmPose(p, Math.min(t, END2), f);
      poseKatana(hands, p.guard, p.dir, p.edge, 'one', gripAt(t));
      const socket = hands.propSocket('katana');
      if (t < REGRIP_FROM) expect(socket).toBe('gripRturn');
      else if (t >= REGRIP_TO) expect(socket).toBe('gripR');
      else expect(socket).toBe('gripR>gripRturn');
      sockets.add(socket);
      const q = hands.R.quaternion.clone();
      if (prevQ && t > REGRIP_FROM - 0.02 && t < REGRIP_TO + 0.02) worst = Math.max(worst, deg(prevQ.angleTo(q)));
      prevQ = q;
    }
    expect([...sockets]).toEqual(['gripRturn', 'gripR>gripRturn', 'gripR']);
    // A one-frame regrip turns the hand half a turn (180 degrees) in a frame; the slide never more than 12.
    expect(worst).toBeLessThan(12);
  });

  it('passes every cutMetrics row at 60 fps: both edges lead, cut 2 winds up and stops dead', () => {
    const f = testFrame();
    const dt = 0.016;
    const steps = Math.ceil((SHAKE_AT - SHOW) / dt) + 1;
    const hist = new Float64Array(steps * HIST_STRIDE);
    const p = bladePose();
    const tip = new THREE.Vector3(), mono = new THREE.Vector3(), flat = new THREE.Vector3();
    let n = 0;
    for (let i = 0; i < steps; i++) {
      const t = SHOW + i * dt;
      if (t >= SHAKE_AT) break;
      disarmPose(p, Math.min(t, END2), f);
      tip.copy(p.guard).addScaledVector(p.dir, TIP_ALONG);
      monoOf(p, mono);
      flat.crossVectors(p.edge, p.dir).normalize();
      writeRow(hist, n++, t, tip, mono, p.edge, flat, p.dir, tip);
    }
    const m = cutMetrics(hist, n, disarm.cuts!);
    expect(m.leads[0]!).toBeLessThanOrEqual(15);
    expect(m.cutTip[0]!.metres).toBeGreaterThanOrEqual(0.8);
    expect(m.leads[1]!).toBeLessThanOrEqual(15);
    expect(m.windup[1]!.dist).toBeGreaterThanOrEqual(0.5);
    expect(m.windup[1]!.still).toBeGreaterThanOrEqual(0.03);
    expect(m.cutTip[1]!.secs).toBeLessThanOrEqual(0.10 + 1e-6);
    expect(m.cutTip[1]!.metres).toBeGreaterThanOrEqual(0.9);
    expect(m.stop[1]!.secs).toBeLessThanOrEqual(0.05 + 1e-6);
    expect(m.stop[1]!.still).toBeGreaterThanOrEqual(0.08);
  });

  for (const type of ['trooper', 'warden', 'sniper'] as const) {
    it(`armCheck: nothing over the limits on ${type} (wrists, sleeves, reach, edge leads, roll outside the turns)`, () => {
      const r = armCheck(disarm, 'stand', { type });
      expect(r.over, r.over.join('; ')).toEqual([]);
      expect(r.roll).toBeLessThanOrEqual(5);
      expect(r.cuts[0]!.lead).toBeLessThanOrEqual(15);
      expect(r.cuts[1]!.lead).toBeLessThanOrEqual(15);
      // Through the regrip the right wrist stays where a held grip may be (25 degrees), never the 150+ of a wrong grip.
      for (const row of r.rows) if (row.t >= REGRIP_FROM && row.t <= REGRIP_TO && row.R.shown) expect(row.R.wrist, `${row.t}`).toBeLessThanOrEqual(25);
    });
  }

  it('his arms hang clear of his neck and chest from the wrists cut on (the real animator, his own posture keys)', () => {
    for (const type of ['trooper', 'warden', 'sniper'] as const) {
      const stage = stageStandIn('stand', 1.35, { type });
      const char = stage.char;
      const anim = new HumanoidAnimator(char.bones, char.rig, archetypeById(type), char.root, new Set(), () => false);
      const dt = 1 / 120;
      let key = -2;
      let nearest = Infinity;
      const a = new THREE.Vector3(), b = new THREE.Vector3(), h = new THREE.Vector3(), q = new THREE.Vector3();
      const gap = (bone: number, hand: THREE.Vector3): number => {
        const hit = char.rig.bones[bone]!.hit!;
        const m = char.bones[bone]!.matrixWorld;
        a.set(...hit.from).applyMatrix4(m);
        b.set(...hit.to).applyMatrix4(m);
        const ab = b.clone().sub(a);
        const u = THREE.MathUtils.clamp(hand.clone().sub(a).dot(ab) / Math.max(1e-9, ab.lengthSq()), 0, 1);
        q.copy(a).addScaledVector(ab, u);
        return hand.distanceTo(q) - hit.radius;
      };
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
        // From a beat after the wrists cut (the arms start where the rifle was, in front of his belly) to the kill.
        if (t < WRISTS + 0.06) continue;
        for (const bone of [HB.handL, HB.handR]) {
          h.setFromMatrixPosition(char.bones[bone]!.matrixWorld);
          nearest = Math.min(nearest, gap(HB.neck, h), gap(HB.chest, h));
        }
      }
      expect(nearest, `${type}: a wrist ${(nearest * 100).toFixed(1)} cm from his neck or chest`).toBeGreaterThanOrEqual(0.1);
    }
  });

  it('the sprays\' directions in his body axes: the hit to his right (screen left), the artery at his front', () => {
    // He faces the player: his right (-X) is the screen's left, his front (+Z) is toward the camera.
    const hit = new THREE.Vector3(...HIT_DIR).normalize();
    expect(hit.x).toBeLessThan(-0.9);
    const artery = new THREE.Vector3(...SPRAY_DIR).normalize();
    expect(deg(artery.angleTo(new THREE.Vector3(0, 0, 1)))).toBeLessThan(10);
    expect(NECK_PLANE).toEqual({ at: 'throat', normal: [0, 1, 0] });
    expect(HIT_DROPS).toBeGreaterThan(0);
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
  const sprays: { dir: THREE.Vector3; opts: { vaporize?: boolean }; t: number; eye: THREE.Vector3; throat: THREE.Vector3 }[] = [];
  const severs: { region: string; t: number; vaporize: boolean }[] = [];
  const ragdolls: { t: number; seize: unknown; limp?: boolean; impulse?: THREE.Vector3 }[] = [];
  const flung: THREE.Vector3[] = [];
  const jets: { what: string; dir: THREE.Vector3; t: number }[] = [];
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
    throatSpray: vi.fn((c: CharacterInstance, dir: THREE.Vector3, opts: { vaporize?: boolean }) => {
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
    audio: { play: (id: string) => { log.push({ what: id, t: ctx.time.playerElapsed - started }); }, playOneOf: () => {}, startLoop: () => null } as unknown as Ctx['audio'],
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
    trail: (on: boolean) => katana.push(`trail:${on}`),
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
  // The katana's scenes are switched off in the game (registry KATANA_EXECUTIONS); this test plays its own scene.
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
  return { ctx, o, x, player, hands, katana, log, sprays, severs, jets, ragdolls, flung, gore, frame, run, man, start, now: () => ctx.time.playerElapsed - started };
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
    it(`${energy ? 'energy blade' : 'steel'}: rifle to 0.42, both hands off at 0.42, gash and sprays at the throat, dead on its frame`, () => {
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

      let weaponAt040: string | null = null;
      let weaponAt044: string | null = null;
      let aliveBefore: boolean | null = null;
      let aliveAfter: boolean | null = null;
      for (let i = 0; i < Math.round((LENGTH + 0.5) * 60); i++) {
        g.player.takeDamage({ amount: 10 });
        g.frame();
        const t = g.now();
        if (weaponAt040 === null && t >= 0.40) weaponAt040 = s.weapon;
        if (weaponAt044 === null && t >= 0.44) weaponAt044 = s.weapon;
        if (aliveBefore === null && t >= THROAT - 0.02) aliveBefore = s.e.alive;
        if (aliveAfter === null && t >= THROAT + 0.02) aliveAfter = s.e.alive;
        expect(g.ctx.time.scale).toBe(scale);
      }

      expect(hurt).toBe(0);
      expect(weaponAt040).toBe('primary');
      expect(weaponAt044).toBe('none');
      expect(aliveBefore).toBe(true);
      expect(aliveAfter).toBe(false);

      // Both hands off at the wrist on the contact's frame (his right first, the blade's way), cauterized with the energy blade.
      expect(g.severs.map(x => x.region)).toEqual(['handR', 'handL']);
      for (const x of g.severs) {
        expect(x.t).toBeGreaterThanOrEqual(WRISTS - 1e-6);
        expect(x.t).toBeLessThan(WRISTS + 1 / 60 + 1e-6);
        expect(x.vaporize).toBe(energy);
      }
      // The rifle falls with them, at his feet (not flung away).
      expect(s.droppedAt).not.toBeNull();
      expect(Math.hypot(s.droppedAt!.x - startPos.x, s.droppedAt!.z - startPos.z)).toBeLessThan(1.5);
      expect(GUN_SPEED).toBeLessThan(2);
      expect(GUN_DIR[1]).toBeLessThan(0);
      // No clutch at the throat, ever.
      expect(g.gore.clutchWound).not.toHaveBeenCalled();

      // The artery once, after the hit, straight at the camera (within 20 degrees of the line from his throat to the eye).
      expect(g.sprays).toHaveLength(1);
      const sp = g.sprays[0]!;
      expect(sp.opts.vaporize).toBe(energy);
      expect(sp.t).toBeGreaterThanOrEqual(ARTERY - 1e-6);
      const toEye = sp.eye.clone().sub(sp.throat).normalize();
      expect(deg(sp.dir.angleTo(toEye)), 'artery off the camera line').toBeLessThanOrEqual(20);

      // Kill on the throat cut's frame: chest region, no slice, head stays on; straight to a seizing ragdoll (never dying on
      // his feet), thrown back away from the player at his collar, then shoved back on each beat of the artery.
      expect(kills).toHaveLength(1);
      expect(kills[0]!.t).toBeGreaterThanOrEqual(KILL - 1e-6);
      expect(kills[0]!.t).toBeLessThan(KILL + 1 / 60 + 1e-6);
      expect(kills[0]!.k.damage.source).toBe('execute_katanaDisarm');
      expect(kills[0]!.k.damage.region).toBe('chest');
      expect(kills[0]!.k.damage.vaporize === true).toBe(energy);
      expect(g.gore.slice).not.toHaveBeenCalled();
      expect(s.e.char.severed.has('head')).toBe(false);
      expect(kills[0]!.k.damage.deathSeize).toBe(DEATH_SEIZE);
      if (!energy) {
        expect(g.gore.collapse).not.toHaveBeenCalled();
        expect(g.ragdolls).toHaveLength(1);
        expect(g.ragdolls[0]!.t).toBeCloseTo(kills[0]!.t, 6);
        expect(g.ragdolls[0]!.seize).toBe(DEATH_SEIZE);
        expect(g.ragdolls[0]!.limp).toBe(true);
        // Back, away from the player (who looks down -Z: back for him is -Z).
        expect(g.ragdolls[0]!.impulse!.z).toBeLessThan(-KILL_FORCE * 0.9);
        // The core's fling at the kill, then one shove a beat (three).
        expect(g.flung).toHaveLength(1 + PUSH.length);
        for (const imp of g.flung) expect(imp.z).toBeLessThan(0);
      }
      // The swings: each strike's whoosh, peaking on its hit.
      const swings = g.log.filter(l => l.what === 'katana_swing_light').map(l => l.t);
      expect(swings).toHaveLength(2);
      expect(Math.abs(swings[0]! - (WRISTS - SWING_PEAK.katana_swing_light))).toBeLessThan(1 / 60 + 1e-6);
      expect(Math.abs(swings[1]! - (THROAT - SWING_PEAK.katana_swing_light))).toBeLessThan(1 / 60 + 1e-6);

      const right = new THREE.Vector3(1, 0, 0);   // the player's right: yaw 0 looks down -Z
      if (energy) {
        expect(g.gore.wound).not.toHaveBeenCalled();
        expect(g.gore.cutLine).toHaveBeenCalledTimes(1);
        expect(g.katana).not.toContain('blood:1');
        expect(g.jets).toHaveLength(0);
        expect(g.log.some(l => l.what.startsWith('fx.lensBlood') || l.what === 'katana_flesh_hit' || l.what === 'katana_throat')).toBe(false);
        expect(g.log.some(l => l.what === 'katana_energy_sear' && Math.abs(l.t - WRISTS) < 1 / 60 + 1e-6)).toBe(true);
        expect(g.log.some(l => l.what.startsWith('fx.sparks'))).toBe(true);
      } else {
        // The gash: one katana wound on his neck along the throat cut's level plane.
        expect(g.gore.wound).toHaveBeenCalledTimes(1);
        const d = (g.gore.wound as unknown as { mock: { calls: [unknown, DamageInfo, number][] } }).mock.calls[0]![1];
        expect(d.source).toBe('sword');
        expect(d.type).toBe('slash');
        expect(d.bone).toBe(HB.neck);
        expect(d.slicePlaneNormal!.y).toBeCloseTo(1, 5);
        // The hit spurt at the throat cut: every jet and drop goes to the screen's left (within 45 degrees of it).
        const atThroat = g.jets.filter(j => Math.abs(j.t - THROAT) < 1 / 60 + 1e-6);
        expect(atThroat.length).toBe(2 + HIT_DROPS);
        for (const j of atThroat) expect(j.dir.clone().normalize().dot(right), j.what).toBeLessThan(-Math.SQRT1_2);
        expect(g.katana.indexOf('blood:1')).toBeGreaterThan(-1);
        expect(g.katana.indexOf('blood:0')).toBeGreaterThan(g.katana.indexOf('blood:1'));
        expect(g.log.some(l => l.what.startsWith('fx.lensBlood'))).toBe(true);
        const near = (id: string, t: number) => g.log.some(l => l.what === id && Math.abs(l.t - t) < 1 / 60 + 1e-6);
        expect(near('katana_flesh_hit', WRISTS)).toBe(true);
        expect(near('katana_slice_kill', WRISTS)).toBe(true);
        expect(near('katana_flesh_hit', THROAT)).toBe(true);
        expect(near('katana_throat', THROAT)).toBe(true);
        // The cut throat's sounds go before the spurt's jet on that frame (the jet would take its `blood_spray_jet` layer).
        const iThroat = g.log.findIndex(l => l.what === 'katana_throat');
        const iJet = g.log.findIndex(l => l.what.startsWith('fx.bloodJet') && Math.abs(l.t - THROAT) < 1 / 60 + 1e-6);
        expect(iThroat).toBeGreaterThan(-1);
        expect(iThroat).toBeLessThan(iJet);
        expect(g.log.some(l => l.what === 'katana_energy_swing')).toBe(false);
      }

      expect(g.gore.flickLine).toHaveBeenCalledTimes(1);
      const flick = (g.gore.flickLine as unknown as { mock: { calls: [unknown, unknown, number, string][] } }).mock.calls[0]!;
      expect(flick[3]).toBe(energy ? 'scorch' : 'blood');

      expect(ends).toHaveLength(1);
      expect(ends[0]!).toBeGreaterThanOrEqual(LENGTH - 1e-6);
      expect(g.player.parked).toBe(false);
      expect(g.hands.owns).toBe(false);
    });
  }
});
