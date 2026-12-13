/**
 * The blood shake (scenes/katanaShake.ts, katana plan section 7.0, finish-line row K15): its times, its cues, the pose it
 * gives each frame from whatever pose a scene's last cut stopped in, the right wrist on the real arms the whole way, and
 * what its call cues do with steel and with the energy blade.
 */
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { Arm } from '../../../../weapons/viewmodels/arms';
import { ExecHands, inView } from '../../../../weapons/viewmodels/execution';
import { bladePose, poseKatana, type BladePose } from '../../../../weapons/viewmodels/katanaKit';
import { Kit } from '../../../../weapons/viewmodels/kit/kit';
import type { VmMaterials } from '../../../../weapons/viewmodels/kit/materials';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import { SHOULDER_L, SHOULDER_R } from '../../../../weapons/viewmodels/rig';
import { isSound } from '../index';
import { REACH, type Cue, type SceneApi } from '../scene';
import {
  END_DIR, END_EDGE, END_EDGE_TURNED, END_GUARD, LOW_GUARD, OUT_L, OUT_R, ROLL, SHAKE, SHAKE_CALL, SHAKE_SOUNDS, SNAP_ARC, WIND_DIR, WIND_EDGE,
  WIND_EDGE_TURNED, WIND_GUARD, shakeCue, shakeCues, shakeDrawAt, shakeFrame, shakeHide, shakeLeft, shakeLength, shakePose, shakeRightOut, shakeTurn,
} from './katanaShake';

const deg = THREE.MathUtils.radToDeg;
const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
/** The katana's point from its guard (models/sword.ts; katanaRise.test.ts holds the number to the model). */
const TIP = 0.8687;
const tipOf = (p: BladePose): THREE.Vector3 => p.guard.clone().addScaledVector(p.dir, TIP);

/** Three poses a scene's last cut can stop in: high on the left edge up (the rising split), low right, and out in front. */
const FROM: readonly BladePose[] = [
  { guard: V(-0.2, 0.14, -0.42), dir: V(-0.42, 0.71, -0.56).normalize(), edge: V(-0.44, 0.38, 0.81).normalize() },
  { guard: V(0.2, -0.22, -0.4), dir: V(0.3, -0.6, -0.74).normalize(), edge: V(-0.9, -0.3, -0.12).normalize() },
  { guard: V(0.05, -0.1, -0.46), dir: V(-0.1, 0.2, -0.97).normalize(), edge: V(-0.95, 0.2, 0.14).normalize() },
].map(p => ({ ...p, edge: p.edge.addScaledVector(p.dir, -p.edge.dot(p.dir)).normalize() }));

describe('the blood shake: its times and tracks', () => {
  it('is the table\'s: wind-up by 0.08, still to 0.10, a snap of 0.067 s, settle to 0.27, gone by 0.42, draw at 0.50, free at 0.65', () => {
    expect(SHAKE.wind).toBe(0.08);
    expect(SHAKE.snap).toBe(0.1);
    expect(SHAKE.snapSecs).toBeLessThanOrEqual(0.08);
    expect(SHAKE.snap + SHAKE.snapSecs).toBeLessThanOrEqual(SHAKE.cast);
    expect(SHAKE.cast).toBe(0.17);
    expect(SHAKE.drip).toBe(0.22);
    expect(SHAKE.lower - (SHAKE.snap + SHAKE.snapSecs)).toBeGreaterThanOrEqual(0.08);
    expect(SHAKE.hide).toBe(0.42);
    expect(shakeDrawAt(0.85)).toBeCloseTo(1.35, 9);
    expect(shakeLength(0.85)).toBeCloseTo(1.5, 9);
    expect(SHAKE.line).toBeGreaterThanOrEqual(1.0);
    expect(SHAKE.line).toBeLessThanOrEqual(1.6);
  });

  it('its cues are in time order, inside the shake, and every sound it can play is a catalog id (K21)', () => {
    const S = 0.85;
    const cues = shakeCues(S);
    for (let i = 1; i < cues.length; i++) expect(cues[i]!.t).toBeGreaterThanOrEqual(cues[i - 1]!.t);
    for (const c of cues) {
      expect(c.t).toBeGreaterThanOrEqual(S);
      expect(c.t).toBeLessThanOrEqual(S + SHAKE.hide);
    }
    for (const c of cues) if ('sound' in c) expect(isSound(c.sound), c.sound).toBe(true);
    for (const id of SHAKE_SOUNDS) expect(isSound(id), id).toBe(true);
    const at = (pick: (c: Cue) => boolean): number => cues.find(pick)?.t ?? NaN;
    expect(at(c => 'sound' in c && c.sound === 'gear_rustle')).toBeCloseTo(S, 9);
    expect(at(c => 'call' in c && c.call === SHAKE_CALL.whoosh)).toBeCloseTo(S + 0.15, 9);
    expect(at(c => 'call' in c && c.call === SHAKE_CALL.cast)).toBeCloseTo(S + 0.17, 9);
    expect(at(c => 'kick' in c)).toBeCloseTo(S + 0.17, 9);
    expect(at(c => 'shake' in c)).toBeCloseTo(S + 0.17, 9);
    expect(at(c => 'call' in c && c.call === SHAKE_CALL.drip)).toBeCloseTo(S + 0.22, 9);
    expect(at(c => 'call' in c && c.call === SHAKE_CALL.off)).toBeCloseTo(S + 0.27, 9);
    // A soft kick and a small shake: the flick is the hand's, not the body's.
    const kick = cues.find(c => 'kick' in c) as { kick: readonly [number, number] };
    expect(kick.kick).toEqual([0.008, 0.006]);
    expect((cues.find(c => 'shake' in c) as { shake: number }).shake).toBe(0.04);
  });

  it('gives a scene the keys it needs: the katana hidden, the right hand under the screen, the left hand off the hilt, the turn', () => {
    const S = 1.1;
    expect(shakeHide(S)).toEqual({ t: S + 0.42, prop: 'katana', hand: 'R', show: false });
    const r = shakeRightOut(S);
    expect(r.t).toBeCloseTo(S + 0.42, 9);
    expect('view' in r.at && r.at.view).toEqual(OUT_R);
    expect(r.pose).toBe(HANDS.hilt);
    // The left hand: held on the hilt by the core right up to S (the way round the scene had it), then only waiting
    // under the screen while `shakeFrame` takes it off the hilt; open by 0.05, gone by 0.10.
    const l = shakeLeft(S);
    expect(l).toHaveLength(4);
    expect(l[0]!.t).toBeLessThan(S);
    expect(l[0]!.t).toBeGreaterThan(S - 0.01);
    expect(l[0]!.at).toEqual({ grip: 'katana', socket: 'gripL' });
    expect(shakeLeft(S, true)[0]!.at).toEqual({ grip: 'katana', socket: 'gripLturn' });
    expect(l[1]!.t).toBe(S);
    expect(l[1]!.ease).toBe('snap');
    expect(l[1]!.pose).toBe(HANDS.hilt);
    for (const k of l.slice(1)) expect('view' in k.at && k.at.view).toEqual(OUT_L);
    expect(l[2]!.pose).toBe(HANDS.open);
    expect(l[3]!.t).toBeCloseTo(S + 0.1, 9);
    expect(l[3]!.pose).toBe(HANDS.open);
    for (let i = 1; i < l.length; i++) expect(l[i]!.t).toBeGreaterThan(l[i - 1]!.t);
    // Both under the bottom of the screen, as the contract check asks of a hand's last key.
    expect(OUT_R[1]).toBeLessThanOrEqual(-0.4);
    expect(OUT_L[1]).toBeLessThanOrEqual(-0.4);
    const turn = shakeTurn(S);
    expect(turn.from).toBe(S);
    expect(turn.to).toBeGreaterThanOrEqual(S + SHAKE.wind);
    expect(turn.to).toBeLessThan(S + SHAKE.snap);
  });
});

describe('the blood shake: the pose each frame', () => {
  it('starts in the pose it is given and is at the wind-up, still, from 0.08 to 0.10 (law 2)', () => {
    const out = bladePose();
    for (const from of FROM) {
      shakePose(out, 0, from);
      expect(out.guard.distanceTo(from.guard)).toBeLessThan(1e-9);
      expect(out.dir.angleTo(from.dir)).toBeLessThan(1e-6);
      // No jump as it begins.
      shakePose(out, 0.001, from);
      expect(out.guard.distanceTo(from.guard)).toBeLessThan(0.002);
      expect(deg(out.dir.angleTo(from.dir))).toBeLessThan(1);
      for (const s of [SHAKE.wind, 0.09, SHAKE.snap - 1e-6]) {
        shakePose(out, s, from);
        expect(out.guard.distanceTo(WIND_GUARD)).toBeLessThan(1e-9);
        expect(out.dir.angleTo(WIND_DIR)).toBeLessThan(1e-6);
        expect(out.edge.angleTo(WIND_EDGE)).toBeLessThan(1e-6);
        shakePose(out, s, from, true);
        expect(out.guard.distanceTo(WIND_GUARD)).toBeLessThan(1e-9);
        expect(out.dir.angleTo(WIND_DIR)).toBeLessThan(1e-6);
        expect(out.edge.angleTo(WIND_EDGE_TURNED)).toBeLessThan(1e-6);
      }
    }
    // Up and to the left, leaning away; on the screen and in reach.
    expect(WIND_DIR.y).toBeGreaterThan(0.7);
    expect(WIND_DIR.x).toBeLessThan(0);
    expect(WIND_DIR.z).toBeLessThan(0);
    expect(WIND_GUARD.length()).toBeLessThan(REACH);
  });

  it('the snap: 0.08 s or less, the hand 0.3 m and more down and right, the point 1.2 m and more, speeding up (K15)', () => {
    const out = bladePose();
    const from = FROM[0]!;
    expect(SHAKE.snapSecs).toBeLessThanOrEqual(0.08);
    expect(END_GUARD.distanceTo(WIND_GUARD)).toBeGreaterThan(0.3);
    expect(END_GUARD.x).toBeGreaterThan(WIND_GUARD.x);
    expect(END_GUARD.y).toBeLessThan(WIND_GUARD.y);
    // About 100 degrees.
    expect(deg(SNAP_ARC)).toBeGreaterThan(85);
    expect(deg(SNAP_ARC)).toBeLessThan(125);
    let path = 0;
    let last = tipOf(shakePose(out, SHAKE.snap, from));
    let lastStep = 0;
    const n = 40;
    for (let i = 1; i <= n; i++) {
      const tip = tipOf(shakePose(out, SHAKE.snap + (SHAKE.snapSecs * i) / n, from));
      const step = tip.distanceTo(last);
      // It speeds up into the stop.
      expect(step).toBeGreaterThan(lastStep - 1e-9);
      lastStep = step;
      path += step;
      last = tip;
    }
    expect(path).toBeGreaterThanOrEqual(1.2);
    // The point ends ahead of the hand, coming down: the line of drops is cast forward of the player, not under the feet.
    const a = tipOf(shakePose(out, SHAKE.snap + SHAKE.snapSecs * 0.9, from));
    const b = tipOf(shakePose(out, SHAKE.snap + SHAKE.snapSecs, from));
    expect(b.y - a.y).toBeLessThan(0);
    expect(b.z).toBeLessThan(END_GUARD.z - 0.5);
  });

  it('absorbs the snap by 0.27, then is lowered out of the bottom of the screen with no turn', () => {
    const out = bladePose();
    const from = FROM[1]!;
    shakePose(out, 0.2, from);
    expect(out.guard.y).toBeLessThan(END_GUARD.y - 0.02);
    expect(out.guard.distanceTo(END_GUARD)).toBeLessThan(0.04);
    for (const s of [SHAKE.snap + SHAKE.snapSecs, SHAKE.lower]) {
      shakePose(out, s, from);
      expect(out.guard.distanceTo(END_GUARD)).toBeLessThan(1e-9);
      expect(out.dir.angleTo(END_DIR)).toBeLessThan(1e-6);
      expect(out.edge.angleTo(END_EDGE)).toBeLessThan(1e-6);
    }
    // Forward and down, across the view: the whole blade is on the screen, so the eye can see it is clean.
    expect(END_DIR.z).toBeLessThan(0);
    expect(END_DIR.y).toBeLessThan(0);
    expect(inView(END_GUARD.clone().addScaledVector(END_DIR, TIP), Math.tan(THREE.MathUtils.degToRad(38)), 1.6)).toBe(true);
    // Not end-on to the eye: 30 degrees and more between the blade and the line from the eye to the hand.
    expect(deg(END_DIR.angleTo(END_GUARD))).toBeGreaterThan(30);
    // The hand is on the screen when it stops (it never leaves the screen during the flick).
    const tan = Math.tan(THREE.MathUtils.degToRad(38));
    expect(inView(END_GUARD.clone(), tan, 1.6)).toBe(true);
    for (const s of [0.3, 0.36, SHAKE.hide]) {
      shakePose(out, s, from);
      expect(out.dir.angleTo(END_DIR)).toBeLessThan(1e-6);
      expect(out.edge.angleTo(END_EDGE)).toBeLessThan(1e-6);
    }
    shakePose(out, SHAKE.hide, from);
    expect(out.guard.distanceTo(LOW_GUARD)).toBeLessThan(1e-9);
    // Under the screen when the prop is hidden: the guard, and the whole blade.
    expect(inView(out.guard.clone(), tan, 1.6)).toBe(false);
    expect(inView(tipOf(out), tan, 1.6)).toBe(false);
    expect(inView(out.guard.clone().addScaledVector(out.dir, TIP / 2), tan, 1.6)).toBe(false);
  });

  it('does not roll during the snap or the lowering (law 8): the blade turns about its own length only in the carry', () => {
    const out = bladePose();
    const from = FROM[0]!;
    const twist = (a: BladePose, b: BladePose): number => {
      // The edge of `a` carried by the smallest turn that takes `a.dir` to `b.dir`, against `b.edge`.
      const q = new THREE.Quaternion().setFromUnitVectors(a.dir, b.dir);
      const carried = a.edge.clone().applyQuaternion(q);
      return deg(carried.angleTo(b.edge));
    };
    const copy = (p: BladePose) => ({ guard: p.guard.clone(), dir: p.dir.clone(), edge: p.edge.clone() });
    for (const turned of [false, true]) {
      let sum = 0;
      let prev = copy(shakePose(out, SHAKE.wind, from, turned));
      for (let s = SHAKE.wind + 0.002; s <= SHAKE.hide + 1e-9; s += 0.002) {
        const now = copy(shakePose(out, s, from, turned));
        sum += twist(prev, now);
        prev = now;
      }
      expect(sum).toBeLessThan(1);
      // The edge is square to the blade at every moment.
      for (let s = 0; s <= SHAKE.hide; s += 0.01) {
        shakePose(out, s, from, turned);
        expect(Math.abs(out.dir.dot(out.edge))).toBeLessThan(1e-6);
        expect(out.dir.length()).toBeCloseTo(1, 6);
      }
    }
    // What leads, half way through the snap: a flat, for either hand (the header says why): the edge is a quarter turn
    // from the way the point travels, to the left for a plain right hand and to the right for a turned one.
    expect(deg(ROLL)).toBe(90);
    const mid = SHAKE.snap + SHAKE.snapSecs / 2;
    for (const turned of [false, true]) {
      const a = copy(shakePose(out, mid - 0.001, from, turned));
      const b = copy(shakePose(out, mid + 0.001, from, turned));
      const travel = b.guard.clone().addScaledVector(b.dir, TIP).sub(a.guard.clone().addScaledVector(a.dir, TIP)).normalize();
      expect(deg(travel.angleTo(b.edge))).toBeGreaterThan(75);
      expect(deg(travel.angleTo(b.edge))).toBeLessThan(105);
    }
    // Stopped on its side: the edge to the player's left for a plain hand, to the right for a turned one.
    expect(END_EDGE.x).toBeLessThan(-0.8);
    expect(END_EDGE_TURNED.x).toBeGreaterThan(0.8);
    expect(END_EDGE.angleTo(END_EDGE_TURNED)).toBeCloseTo(Math.PI, 6);
  });
});

describe('the blood shake on the real arms (K9)', () => {
  let hands: ExecHands;
  beforeAll(() => {
    vi.stubGlobal('document', {
      createElement: () => ({ getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }) }),
    });
    const material = new THREE.MeshStandardMaterial();
    const kit = new Kit({
      hard: material, glass: material, decal: material, decalRegions: new Proxy({}, { get: () => [0, 0, 1, 1] }),
      glow(color: number, intensity: number) {
        const glow = new THREE.MeshBasicMaterial({ color });
        glow.color.multiplyScalar(intensity);
        glow.userData.base = glow.color.clone();
        return glow;
      },
    } as unknown as VmMaterials);
    // rig.ts's elbow poles (not exported there).
    hands = new ExecHands(kit, new Arm(kit, 1), new Arm(kit, -1), SHOULDER_R, SHOULDER_L, V(0.75, -0.7, 0.1), V(-0.55, -0.85, 0.1));
  });
  afterAll(() => vi.unstubAllGlobals());

  /** The wrist's bend, degrees, as executions/index.ts `wristBend` reads it. */
  const wrist = (): number => {
    const arm = hands.arm('R');
    const f = new THREE.Vector3().subVectors(arm.bones[3]!.position, arm.bones[1]!.position).normalize().applyQuaternion(arm.bones[3]!.quaternion.clone().invert());
    return deg(Math.max(Math.abs(Math.atan2(-f.y, -f.z)), Math.abs(Math.atan2(-f.x, -f.z))));
  };

  for (const turned of [false, true]) {
    it(`a right hand ${turned ? 'turned on the hilt' : 'the plain way round'}: the wrist bends 40 degrees or less from the wind-up to the end, 25 or less where the blade rests, no sleeve end shows`, () => {
      const out = bladePose();
      const tan = Math.tan(THREE.MathUtils.degToRad(38));
      let worst = 0;
      for (let s = SHAKE.wind; s <= SHAKE.hide; s += 0.004) {
        shakePose(out, s, FROM[0]!, turned);
        hands.own(true);
        hands.setProp('katana', 'R', true);
        poseKatana(hands, out.guard, out.dir, out.edge, 'one', { R: turned });
        hands.solve(0);
        const w = wrist();
        worst = Math.max(worst, w);
        expect(inView(hands.endR.clone(), tan, 1.6), `sleeve end on screen at ${s.toFixed(3)}`).toBe(false);
        // Stopped after the snap: the pose that is held.
        if (s > SHAKE.snap + SHAKE.snapSecs && s <= SHAKE.lower) expect(w, `held at ${s.toFixed(3)}`).toBeLessThanOrEqual(25);
      }
      expect(worst).toBeLessThanOrEqual(40);
    });
  }

  it('why the roll follows the hand, and why the edge does not lead: the other hand\'s flick, or an edge-led one, breaks the wrist', () => {
    const out = bladePose();
    for (const turned of [false, true]) {
      // The flick as the other hand would have it, held this way round.
      shakePose(out, SHAKE.lower, FROM[0]!, !turned);
      hands.own(true);
      hands.setProp('katana', 'R', true);
      poseKatana(hands, out.guard, out.dir, out.edge, 'one', { R: turned });
      hands.solve(0);
      expect(wrist()).toBeGreaterThan(60);
      // The plan's edge-leading flick, either way round: broken somewhere between its wind-up and its stop.
      let worst = 0;
      for (let t = SHAKE.wind; t <= SHAKE.lower; t += 0.004) {
        shakePose(out, t, FROM[0]!, turned);
        const led = out.edge.clone().applyAxisAngle(out.dir, turned ? ROLL : -ROLL);
        hands.own(true);
        hands.setProp('katana', 'R', true);
        poseKatana(hands, out.guard, out.dir, led, 'one', { R: turned });
        hands.solve(0);
        worst = Math.max(worst, wrist());
      }
      expect(worst).toBeGreaterThan(60);
    }
  });
});

describe('the blood shake: the hooks', () => {
  function fake(energy: boolean) {
    const calls: string[] = [];
    const poses: { guard: THREE.Vector3; grip: string; turn?: { R?: boolean } }[] = [];
    const R = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
    const L = { position: new THREE.Vector3(OUT_L[0], OUT_L[1], OUT_L[2]), quaternion: new THREE.Quaternion() };
    // A katana with its two grips 15 cm apart along the hilt (the right hand's frame is the stand-in's guard).
    const at = (z: number): THREE.Object3D => {
      const o = new THREE.Object3D();
      o.position.set(0, 0, z);
      return o;
    };
    const sockets = { gripR: at(0), gripRturn: at(0), gripL: at(0.15), gripLturn: at(0.15) };
    const api = {
      energy,
      hand: (side: 'L' | 'R') => (side === 'R' ? R : L),
      prop: () => ({ sockets }),
      ctx: {
        audio: { play: (id: string) => calls.push(`sound:${id}`) },
        fx: { sparks: (_p: unknown, _d: unknown, n: number) => calls.push(`sparks:${n}`), bloodHit: () => calls.push('bloodHit') },
      },
      katana: {
        pose: (guard: THREE.Vector3, _d: unknown, _e: unknown, grip: string, turn?: { R?: boolean }) => {
          poses.push({ guard: guard.clone(), grip, turn });
          R.position.copy(guard);
        },
        tip: (out: THREE.Vector3) => out.set(0.5, 0.4, 5),
        blood: (a: number) => calls.push(`blood:${a}`),
        beam: (a: number) => calls.push(`beam:${a}`),
      },
      flick: (m: number) => calls.push(`flick:${m}`),
    } as unknown as SceneApi;
    return { api, calls, poses, L, R };
  }

  it('shakeFrame: nothing before S, the katana in one hand from S until it is hidden, and it keeps the blade after', () => {
    const f = fake(false);
    const S = 0.85;
    expect(shakeFrame(f.api, S - 0.01, S, FROM[0]!)).toBe(false);
    expect(f.poses).toHaveLength(0);
    expect(shakeFrame(f.api, S, S, FROM[0]!)).toBe(true);
    expect(f.poses[0]!.grip).toBe('one');
    // The right hand locked the plain way round unless the scene says it was turned: it never flips mid-move.
    expect(f.poses[0]!.turn).toEqual({ R: false });
    const g = fake(false);
    shakeFrame(g.api, S + 0.12, S, FROM[1]!, { R: true });
    expect(g.poses[0]!.turn).toEqual({ R: true });
    expect(g.poses).toHaveLength(1);
    expect(f.poses[0]!.guard.distanceTo(FROM[0]!.guard)).toBeLessThan(1e-9);
    expect(shakeFrame(f.api, S + SHAKE.lower, S, FROM[0]!)).toBe(true);
    expect(f.poses[1]!.guard.distanceTo(END_GUARD)).toBeLessThan(1e-9);
    // Hidden: the scene's own posing still stays out of it, and no pose is given.
    expect(shakeFrame(f.api, S + SHAKE.hide, S, FROM[0]!)).toBe(true);
    expect(f.poses).toHaveLength(2);
  });

  it('a two-handed scene: the left hand leaves the hilt from where it was, not from the turning blade, and is gone by 0.10 s', () => {
    const S = 0.85;
    const from = FROM[0]!;
    const f = fake(false);
    const wait = new THREE.Vector3(OUT_L[0], OUT_L[1], OUT_L[2]);
    // On the hilt as the shake starts: 15 cm behind the right hand as it was in the scene's last pose.
    shakeFrame(f.api, S, S, from, { L: true });
    const onHilt = f.L.position.clone();
    expect(onHilt.distanceTo(from.guard)).toBeCloseTo(0.15, 6);
    // Half way out: half way between there and its wait under the screen, though the right hand has moved on.
    f.L.position.copy(wait);
    shakeFrame(f.api, S + SHAKE.leftOut / 2, S, from, { L: true });
    expect(f.R.position.distanceTo(from.guard)).toBeGreaterThan(0.05);
    expect(f.L.position.distanceTo(onHilt.clone().lerp(wait, 0.5))).toBeLessThan(1e-6);
    f.L.position.copy(wait);
    shakeFrame(f.api, S + SHAKE.leftOut, S, from, { L: true });
    expect(f.L.position.distanceTo(wait)).toBeLessThan(1e-9);
    // A one-handed scene: the left hand is not touched, and the katana is posed once a frame.
    const g = fake(false);
    g.L.position.set(1, 2, 3);
    shakeFrame(g.api, S + 0.01, S, from);
    expect(g.L.position.distanceTo(new THREE.Vector3(1, 2, 3))).toBe(0);
    expect(g.poses).toHaveLength(1);
    // A hand layer with no katana (a stand-in): nothing thrown, the left hand left alone.
    const h = fake(false);
    (h.api as unknown as { prop: () => undefined }).prop = () => undefined;
    h.L.position.set(1, 2, 3);
    expect(() => shakeFrame(h.api, S + 0.01, S, from, { L: false })).not.toThrow();
    expect(h.L.position.distanceTo(new THREE.Vector3(1, 2, 3))).toBe(0);
  });

  it('steel: the whoosh, a 1.2 m line of drops and a clean blade, one last drop; no sparks, the beam untouched', () => {
    const f = fake(false);
    for (const name of [SHAKE_CALL.whoosh, SHAKE_CALL.cast, SHAKE_CALL.drip, SHAKE_CALL.off]) expect(shakeCue(f.api, name)).toBe(true);
    expect(f.calls).toEqual(['sound:katana_exec_blood_shake', 'flick:1.2', 'blood:0', 'bloodHit', 'sound:blood_drip']);
  });

  it('the energy blade draws no blood: sparks off the point, a scorch line (the core\'s), and the beam snaps off', () => {
    const f = fake(true);
    for (const name of [SHAKE_CALL.whoosh, SHAKE_CALL.cast, SHAKE_CALL.drip, SHAKE_CALL.off]) expect(shakeCue(f.api, name)).toBe(true);
    expect(f.calls).toEqual(['sound:katana_energy_swing', 'flick:1.2', 'sparks:10', 'blood:0', 'beam:0', 'sound:katana_energy_off']);
    expect(f.calls.some(c => c === 'bloodHit' || c === 'sound:blood_drip' || c === 'sound:katana_exec_blood_shake')).toBe(false);
  });

  it('leaves a scene\'s own call cues alone', () => {
    const f = fake(false);
    expect(shakeCue(f.api, 'rise:slice')).toBe(false);
    expect(f.calls).toHaveLength(0);
  });
});
