/**
 * The overhead cleave and spine-brace bisection (katanaBisect.ts), held to the owner's spec line by line, on the real hand
 * layer, arms and sword (the arm check's stand-in man, facing the player down +Z):
 *
 *   Entry          a vertical overhead slash, clean down from the top of the head to the sternum.
 *   Beat           a brief pause as the head and upper body begin to split open.
 *   The slam       the dominant hand stays on the hilt; the off hand draws back, cocked and open, and the heel of the palm
 *                  strikes down flat on the spine and slams the blade through the torso and out through the groin. (Owner,
 *                  2026-12-08: "like a palm strike on the spine of the sword that suddenly pushes, like slams the blade
 *                  through. Instead of a slow push that slowly saws through.")
 *   Finish         the body holds together while it is slammed through; once the blade is drawn out and the player steps back,
 *                  all of him peels apart. (gore/cleave.test.ts holds the halves to that on real physics.)
 */
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { HumanoidBone as HB, humanoidRig } from '../../../../characters/rig';
import { TestDummy } from '../../../../gore/testDummy';
import type { CleaveShape } from '../../../../gore/cleave';
import { palmOf } from '../../../../weapons/viewmodels/execution';
import { armCheck, realHands } from '../armCheck';
import { isSound } from '..';
import { stepsAt, victimPoint, type PickFacts, type SceneApi, type V3 } from '../scene';
import scene, {
  CALL_SOUNDS, CHOP, COCKED, CONTACT, CROWN, DRAW, EXIT, HAND_OFF, JOLT, KILL, KILL_SPEC, LENGTH, OPEN, PALM_ALONG, PALM_ALONG_END,
  PART, PRE_CUT, SHAKE_AT, SHOW, SLICE, SPINE_OFF, STEP_FROM, STEP_TO, STRIKE, WIND, WITHDRAW, cutPose, edgeHeight, joltAt, openShape,
  quiverAt,
} from './katanaBisect';
import { bladePose } from '../../../../weapons/viewmodels/katanaKit';
import type { EnemyId } from '../../../../core/gameplay';

const deg = (r: number): number => (r * 180) / Math.PI;

interface Frame {
  t: number;
  /** World. The cutting part, the guard, the blade's line, its edge; the left palm and the way it faces; the fingers. */
  mono: THREE.Vector3; guard: THREE.Vector3; tip: THREE.Vector3; dir: THREE.Vector3; edge: THREE.Vector3;
  palm: THREE.Vector3; palmN: THREE.Vector3; fingers: THREE.Vector3; rPalm: THREE.Vector3;
  rightThumb: number; leftThumb: number; wristGap: number; elbowGap: number;
  rightElbow: number; rightCurl: number; leftCurl: number;
  eye: THREE.Vector3; socket: string; shown: boolean; leftShown: boolean; curls: number;
  /** Heights on the screen, half-screens up from its middle: the left palm, the right palm, the spine under the left palm. */
  seenL: number; seenR: number; seenSpine: number;
  rightSleeveDrop: number; leftSleeveDrop: number;
  /** His points, world, read while he stands. */
  head: THREE.Vector3; sternum: THREE.Vector3; hips: THREE.Vector3; chest: THREE.Vector3;
}

/** The scene played on the arm check's stand-in, every frame of the blade and the hands kept in the world. */
function record(body: 'stand' | 'kneel' = 'stand', type: EnemyId = 'trooper'): Frame[] {
  const hands = realHands();
  const out: Frame[] = [];
  const own = scene.hooks!.frame!;
  scene.hooks!.frame = (api: SceneApi, t: number, dt: number) => {
    own(api, t, dt);
    hands.solve(t);
    const model = hands.prop('katana');
    model.root.updateMatrixWorld(true);
    const cam = api.ctx.render.camera;
    const toWorld = (p: THREE.Vector3) => p.applyMatrix4(cam.matrixWorld);
    const dirWorld = (d: THREE.Vector3) => d.transformDirection(cam.matrixWorld);
    const socket = (name: string) => toWorld(new THREE.Vector3().setFromMatrixPosition(model.sockets[name]!.matrixWorld));
    const q = model.sockets.guard!.getWorldQuaternion(new THREE.Quaternion());
    const l = hands.L, r = hands.R;
    const char = api.char;
    char.root.updateMatrixWorld(true);
    const bone = (i: number) => new THREE.Vector3().setFromMatrixPosition(char.bones[i]!.matrixWorld);
    let curls = 0;
    for (let i = 4; i < l.pose.length; i += 4) curls = Math.max(curls, Math.abs(l.pose[i]!), Math.abs(l.pose[i + 1]!), Math.abs(l.pose[i + 2]!));
    /** A world point's height on the screen, half-screens up from the middle. */
    const seen = (w: THREE.Vector3) => {
      const p = w.clone().applyMatrix4(cam.matrixWorldInverse);
      return p.y / (-p.z * Math.tan(THREE.MathUtils.degToRad(scene.fov!) / 2));
    };
    // The elbow can be behind the eye. Compare the visible middle of the sleeve with
    // its wrist in the player's view so a bend in the wrong direction fails the test.
    const sleeveDrop = (side: 'R' | 'L') => {
      const wrist = hands[side].position;
      const mid = wrist.clone().lerp(hands.arm(side).bones[1]!.position, 0.5);
      return seen(toWorld(wrist.clone())) - seen(toWorld(mid));
    };
    const palm = toWorld(palmOf(l.position, l.quaternion, new THREE.Vector3()));
    const rPalm = toWorld(palmOf(r.position, r.quaternion, new THREE.Vector3()));
    const guard = socket('guard');
    const dir = dirWorld(new THREE.Vector3(0, 0, -1).applyQuaternion(q));
    const edge = dirWorld(new THREE.Vector3(0, -1, 0).applyQuaternion(q));
    // A thumb can point at the guard even with the palm turned up. Measure every
    // knuckle-to-first-joint segment in the blade frame, independent of camera pitch.
    const curl = (side: 'R' | 'L') => {
      const joints = hands.arm(side).bones.filter(b => b.name === 'f1');
      return Math.min(...joints.map(b => {
        const finger = b.position.clone().applyQuaternion(b.parent!.quaternion).applyQuaternion(hands[side].quaternion);
        return dirWorld(finger).dot(edge);
      }));
    };
    const [upper, elbow] = hands.arm('R').bones;
    const toShoulder = new THREE.Vector3(0, 0, 1).applyQuaternion(upper!.quaternion);
    out.push({
      t,
      seenL: seen(palm), seenR: seen(rPalm), seenSpine: seen(guard.clone().addScaledVector(dir, PALM_ALONG).addScaledVector(edge, -SPINE_OFF)),
      mono: socket('mono'), guard, tip: socket('tip'),
      dir, edge,
      // The thumb side of each mirrored fist, measured along the blade.
      rightThumb: dirWorld(new THREE.Vector3(-1, 0, 0).applyQuaternion(r.quaternion)).dot(dir),
      leftThumb: dirWorld(new THREE.Vector3(1, 0, 0).applyQuaternion(l.quaternion)).dot(dir),
      wristGap: r.position.x - l.position.x,
      elbowGap: hands.arm('R').bones[1]!.position.x - hands.arm('L').bones[1]!.position.x,
      rightElbow: deg(toShoulder.angleTo(r.position.clone().sub(elbow!.position))),
      rightSleeveDrop: sleeveDrop('R'), leftSleeveDrop: sleeveDrop('L'),
      rightCurl: curl('R'), leftCurl: curl('L'),
      palm,
      palmN: dirWorld(new THREE.Vector3(0, -1, 0).applyQuaternion(l.quaternion)),
      fingers: dirWorld(new THREE.Vector3(0, 0, -1).applyQuaternion(l.quaternion)),
      rPalm,
      eye: cam.position.clone(), socket: hands.propSocket('katana'), shown: hands.propShown('katana') && r.shown, leftShown: l.shown, curls,
      head: bone(HB.head), sternum: victimPoint(char, 'sternum', undefined, new THREE.Vector3()), hips: bone(HB.hips), chest: bone(HB.chest),
    });
  };
  try {
    armCheck(scene, body, { type });
  } finally {
    scene.hooks!.frame = own;
  }
  return out;
}

const at = (frames: Frame[], t: number): Frame => frames.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a));
const between = (frames: Frame[], a: number, b: number): Frame[] => frames.filter(f => f.t >= a - 1e-6 && f.t <= b + 1e-6);

describe('katanaBisect: the entry, a vertical overhead slash from the top of the head to the sternum', () => {
  let frames: Frame[] = [];
  beforeAll(() => { frames = record(); });

  it('raises the blade overhead: both hands up at the eye and above, the point up', () => {
    const f = at(frames, CHOP - 0.01);
    expect(f.rPalm.y).toBeGreaterThan(f.eye.y);
    expect(f.guard.y).toBeGreaterThan(f.eye.y + 0.1);
    expect(f.dir.y).toBeGreaterThan(0.6);
    // Over his head, not beside it.
    expect(f.mono.y).toBeGreaterThan(f.head.y + 0.5);
  });

  it('meets the top of his head and comes down to his sternum, and stops there', () => {
    const crown = at(frames, CROWN);
    // The top of the skull is 0.2 m over the head bone: the cutting part is at it or above as it meets him.
    expect(crown.mono.y).toBeGreaterThan(crown.head.y + 0.2);
    // The first frame at or after the stop.
    const stop = frames.find(f => f.t >= KILL)!;
    expect(Math.abs(stop.mono.y - stop.sternum.y)).toBeLessThan(0.04);
    // Behind his front, in him, and no further down: the blade holds there.
    expect(stop.mono.z).toBeLessThan(stop.sternum.z - 0.06);
    expect(at(frames, KILL + 0.1).mono.distanceTo(stop.mono)).toBeLessThan(0.015);
  });

  it('takes the point behind the grip and arcs over the brow before cutting straight down the centre', () => {
    const top = at(frames, CHOP);
    const entry = at(frames, CROWN);
    expect(top.tip.z - top.guard.z).toBeGreaterThan(0.25);
    expect(THREE.MathUtils.radToDeg(top.dir.angleTo(entry.dir))).toBeGreaterThan(95);
    const cut = between(frames, CHOP, KILL - 0.004);
    const peak = cut.reduce((a, b) => a.mono.y > b.mono.y ? a : b);
    expect(peak.tip.y).toBeGreaterThan(top.tip.y + 0.02);
    expect(peak.t).toBeLessThan(CROWN - 0.04);
    for (let i = cut.indexOf(peak) + 1; i < cut.length; i++) expect(cut[i]!.mono.y).toBeLessThan(cut[i - 1]!.mono.y);
    for (const f of between(frames, CROWN, KILL)) expect(Math.abs(f.mono.x - f.chest.x)).toBeLessThan(0.025);
    expect(CROWN - CHOP).toBeGreaterThan(0.14);
    expect(KILL - CROWN).toBeLessThan(0.065);
    expect(at(frames, CROWN).mono.y - at(frames, KILL).mono.y).toBeGreaterThan(0.45);
    const r = armCheck(scene, 'stand');
    expect(r.cuts[0]!.lead).toBeLessThanOrEqual(15);
  });

  it('kills at the stop with a cut down his middle that is held, not let fall', () => {
    expect(scene.killAt).toBe(KILL);
    expect(KILL_SPEC.slice).toBe(SLICE);
    expect(SLICE.normal).toEqual([1, 0, 0]);
    expect(KILL_SPEC.cleave).toBe(true);
  });
});

/** The blade's spine as a line, and how far `p` is from it. */
const offSpine = (f: Frame, p: THREE.Vector3): number => {
  const rel = p.clone().sub(f.guard).addScaledVector(f.edge, SPINE_OFF);
  return rel.addScaledVector(f.dir, -rel.dot(f.dir)).length();
};
/** Metres a second of `of` between each frame and the one before. */
const speeds = (frames: Frame[], of: (f: Frame) => THREE.Vector3): { t: number; v: number }[] =>
  frames.slice(1).map((f, i) => ({ t: f.t, v: of(f).distanceTo(of(frames[i]!)) / (f.t - frames[i]!.t) }));

describe('katanaBisect: the beat, a brief pause as the head and upper body begin to split', () => {
  it('holds the blade dead still in him: under a centimetre from the stop of the chop to the palm landing', () => {
    expect(CONTACT - KILL).toBeGreaterThan(0.25);
    expect(CONTACT - KILL).toBeLessThan(0.55);
    for (const body of ['stand', 'kneel'] as const) {
      const frames = record(body);
      const stop = frames.find(f => f.t >= KILL)!;
      for (const f of between(frames, KILL, CONTACT)) {
        expect(f.mono.distanceTo(stop.mono), `${body} ${f.t}`).toBeLessThan(0.01);
        expect(f.guard.distanceTo(stop.guard), `${body} ${f.t}`).toBeLessThan(0.01);
      }
    }
  });

  it('opens him from nothing, widest at the crown, and only above where the blade stopped', () => {
    const s: CleaveShape = { depth: 0, slit: 0, top: 0, yaw: 0 };
    openShape(s, KILL, 1.2);
    expect(s.top).toBe(0);
    openShape(s, KILL + 0.12, 1.2);
    expect(s.top).toBeGreaterThan(0.025);
    openShape(s, KILL + 0.3, 1.2);
    // A gap of ten centimetres and more across the crown, the cut faces turned to be seen.
    expect(s.top * 2).toBeGreaterThan(0.1);
    expect(s.yaw).toBeGreaterThan(0.3);
    expect(s.slit).toBeLessThan(0.01);
    expect(s.depth).toBe(1.2);
  });
});

describe('katanaBisect: the wind-up of the strike, the open palm drawn back clear of the blade', () => {
  let frames: Frame[] = [];
  beforeAll(() => { frames = record(); });

  it('keeps the right hand high, both thumbs forward and the fingers wrapped down until release', () => {
    for (const body of ['stand', 'kneel'] as const) {
      const samples = body === 'stand' ? frames : record(body);
      for (const f of between(samples, SHOW + 0.01, HAND_OFF - 0.01)) {
        const when = `${body} at ${f.t}`;
        expect(f.leftThumb, when).toBeGreaterThan(0.85);
        expect(f.rightThumb, when).toBeGreaterThan(0.85);
        expect(f.leftCurl, when).toBeGreaterThan(0.08);
        expect(f.rightCurl, when).toBeGreaterThan(0.08);
        expect(f.rPalm.clone().sub(f.palm).dot(f.dir), when).toBeGreaterThan(0.12);
        expect(f.wristGap, when).toBeGreaterThan(0.035);
        expect(f.elbowGap, when).toBeGreaterThan(0.1);
      }
      expect(at(samples, HAND_OFF + 0.004).palm.distanceTo(at(samples, HAND_OFF - 0.007).palm)).toBeLessThan(0.02);
    }
  });

  it('keeps the right elbow clear of a tight fold or a lock through withdrawal and the flick', () => {
    for (const samples of [frames, record('kneel'), record('stand', 'brute'), record('kneel', 'brute')]) {
      for (const f of between(samples, SHOW + 0.01, SHAKE_AT + 0.4)) {
        expect(f.rightElbow, `${f.t}`).toBeGreaterThan(65);
        expect(f.rightElbow, `${f.t}`).toBeLessThan(165);
      }
    }
  });

  it('brings both forearms up to the fists at the top and at the stop, keeping the right elbow down through the slam', () => {
    for (const samples of [frames, record('kneel'), record('stand', 'brute'), record('kneel', 'brute')]) {
      for (const f of [...between(samples, WIND, CHOP + 0.025), ...between(samples, KILL, CONTACT)]) {
        expect(f.rightSleeveDrop, `right at ${f.t}`).toBeGreaterThan(0.025);
        if (f.t <= HAND_OFF) expect(f.leftSleeveDrop, `left at ${f.t}`).toBeGreaterThan(0.025);
      }
    }
  });

  it('keeps the right hand on the same forward grip through the closing flick', () => {
    for (const f of between(frames, SHOW + 0.01, SHAKE_AT + 0.36)) {
      expect(f.shown, `${f.t}`).toBe(true);
      expect(f.socket, `${f.t}`).toBe('gripRchop');
      expect(f.rightThumb, `${f.t}`).toBeGreaterThan(0.85);
      // The right palm stays on the grip, just behind the guard.
      expect(f.rPalm.distanceTo(f.guard), `${f.t}`).toBeLessThan(0.13);
    }
  });

  it('takes the left hand off the hilt only after the chop has stopped and the split begun', () => {
    for (const f of between(frames, CHOP, HAND_OFF - 0.01)) expect(f.palm.distanceTo(f.rPalm)).toBeLessThan(0.2);
    expect(HAND_OFF - KILL).toBeGreaterThan(0.15);
  });

  it('cocks it with real air under it: at least 15 cm off the spine, above it, open, and seen so on the screen', () => {
    for (const body of ['stand', 'kneel'] as const) {
      const all = body === 'stand' ? frames : record(body);
      for (const f of between(all, COCKED, STRIKE)) {
        expect(offSpine(f, f.palm), `${body} ${f.t}`).toBeGreaterThan(0.15);
        expect(f.palm.y - f.guard.y, `${body} ${f.t}`).toBeGreaterThan(0.15);
        // A fifth of the screen's height of air between the hand and the steel, the hand on the screen.
        expect(f.seenL - f.seenSpine, `${body} ${f.t}`).toBeGreaterThan(0.4);
        expect(f.seenL, `${body} ${f.t}`).toBeLessThan(0.85);
        expect(f.leftShown).toBe(true);
        expect(f.curls, `${body} ${f.t}`).toBeLessThan(0.45);
      }
    }
  });

  it('holds it there for a very short breath', () => {
    expect(STRIKE - COCKED).toBeGreaterThan(0.05);
    expect(STRIKE - COCKED).toBeLessThan(0.12);
    // Cocked, it barely moves: only the last of the draw back.
    expect(at(frames, STRIKE).palm.distanceTo(at(frames, COCKED).palm)).toBeLessThan(0.035);
  });
});

describe('katanaBisect: the strike, the heel of the palm down flat on the spine', () => {
  let frames: Frame[] = [];
  beforeAll(() => { frames = record(); });

  it('is a hit: 60 to 80 ms from cocked to contact, gathering speed all the way, fastest as it lands', () => {
    expect(CONTACT - STRIKE).toBeGreaterThanOrEqual(0.06 - 1e-9);
    expect(CONTACT - STRIKE).toBeLessThanOrEqual(0.08 + 1e-9);
    const v = speeds(frames, f => f.palm).filter(s => s.t > STRIKE + 0.009 && s.t <= CONTACT);
    for (let i = 1; i < v.length; i++) expect(v[i]!.v, `${v[i]!.t}`).toBeGreaterThan(v[i - 1]!.v);
    expect(v[v.length - 1]!.v).toBeGreaterThan(6);
    // Faster than anything the hand did on its way back.
    const cocking = Math.max(...speeds(frames, f => f.palm).filter(s => s.t > HAND_OFF + 0.02 && s.t <= STRIKE).map(s => s.v));
    expect(v[v.length - 1]!.v).toBeGreaterThan(cocking * 1.5);
    // Down at the blade, a quarter of a metre and more of it.
    expect(at(frames, STRIKE).palm.y - at(frames, CONTACT).palm.y).toBeGreaterThan(0.22);
  });

  it('lands within 2 cm of the spine, standing and kneeling', () => {
    for (const body of ['stand', 'kneel'] as const) {
      const all = body === 'stand' ? frames : record(body);
      const f = all.find(x => x.t >= CONTACT)!;
      const spot = f.guard.clone().addScaledVector(f.dir, PALM_ALONG).addScaledVector(f.edge, -SPINE_OFF);
      expect(f.palm.distanceTo(spot), body).toBeLessThan(0.02);
    }
  });

  it('lands flat, not wrapped, and stays on the back of the blade through the stroke and the hold', () => {
    for (const f of between(frames, CONTACT + 0.004, WITHDRAW - 0.01)) {
      expect(deg(f.palmN.angleTo(f.edge)), `${f.t}`).toBeLessThan(5);
      expect(deg(f.fingers.angleTo(f.dir)), `${f.t}`).toBeGreaterThan(40);
      expect(f.curls, `${f.t}`).toBeLessThan(0.15);
      const rel = f.palm.clone().sub(f.guard);
      const along = rel.dot(f.dir);
      // On the spine's side of the blade (away from the edge), sliding back a little as the arm follows through.
      expect(along, `${f.t}`).toBeLessThan(PALM_ALONG + 0.012);
      expect(along, `${f.t}`).toBeGreaterThan(PALM_ALONG_END - 0.004);
      expect(rel.dot(f.edge), `${f.t}`).toBeLessThan(-0.004);
      expect(offSpine(f, f.palm), `${f.t}`).toBeLessThan(0.02);
    }
  });
});

describe('katanaBisect: the slam, one stroke from the sternum out through the groin', () => {
  let frames: Frame[] = [];
  beforeAll(() => { frames = record(); });

  it('goes from the sternum to under the groin in 0.12 s or less, standing and kneeling', () => {
    expect(EXIT - CONTACT).toBeLessThanOrEqual(0.12);
    for (const body of ['stand', 'kneel'] as const) {
      const all = body === 'stand' ? frames : record(body);
      const stop = all.find(f => f.t >= KILL)!;
      expect(Math.abs(stop.mono.y - stop.sternum.y), body).toBeLessThan(0.04);
      // The groin is some 8 cm under the hips bone.
      const out = all.find(f => f.t > KILL && f.mono.y < stop.hips.y - (body === 'stand' ? 0.08 : 0.05))!;
      expect(out.t - CONTACT, body).toBeLessThanOrEqual(0.12);
      const f = at(all, EXIT);
      expect(f.mono.y, body).toBeLessThan(f.hips.y - (body === 'stand' ? 0.15 : 0.07));
      expect(Math.abs(f.mono.x - f.chest.x), body).toBeLessThan(0.025);
    }
  });

  it('is one stroke with one peak of speed and a hard stop: no creep, no sawing, no second shove', () => {
    const v = speeds(frames, f => f.mono).filter(s => s.t > KILL + 0.012 && s.t < WITHDRAW - 0.004);
    // Still before the hit.
    for (const s of v) if (s.t <= CONTACT) expect(s.v, `${s.t}`).toBeLessThan(0.05);
    const moving = v.filter(s => s.t > CONTACT + 0.001 && s.t <= EXIT);
    let peak = 0;
    for (let i = 1; i < moving.length; i++) if (moving[i]!.v > moving[peak]!.v) peak = i;
    for (let i = 1; i <= peak; i++) expect(moving[i]!.v, `${moving[i]!.t}`).toBeGreaterThanOrEqual(moving[i - 1]!.v - 0.05);
    for (let i = peak + 1; i < moving.length; i++) expect(moving[i]!.v, `${moving[i]!.t}`).toBeLessThanOrEqual(moving[i - 1]!.v + 0.05);
    // Gone at once, still fast at the end, and then nothing.
    expect(moving[0]!.v).toBeGreaterThan(4);
    expect(moving[moving.length - 1]!.v).toBeGreaterThan(3);
    for (const s of v) if (s.t > EXIT + 0.012) expect(s.v, `${s.t}`).toBeLessThan(0.05);
    const push = between(frames, CONTACT, EXIT);
    for (let i = 1; i < push.length; i++) expect(push[i]!.mono.y).toBeLessThanOrEqual(push[i - 1]!.mono.y + 1e-5);
    expect(push[0]!.mono.y - push[push.length - 1]!.mono.y).toBeGreaterThan(0.5);
    // And the edge leads it.
    for (const body of ['stand', 'kneel'] as const) expect(armCheck(scene, body).cuts[1]!.lead).toBeLessThanOrEqual(15);
  });

  it('carries both hands down the screen: the palm follows through on the spine, the right arm goes with the hilt', () => {
    for (const body of ['stand', 'kneel'] as const) {
      const all = body === 'stand' ? frames : record(body);
      // Half-screens: the left palm falls nearly half the screen's height from cocked, and each hand a fifth of it in the stroke.
      expect(at(all, COCKED).seenL - at(all, EXIT).seenL, body).toBeGreaterThan(0.9);
      expect(at(all, CONTACT).seenL - at(all, EXIT).seenL, body).toBeGreaterThan(0.4);
      expect(at(all, CONTACT).seenR - at(all, EXIT).seenR, body).toBeGreaterThan(0.4);
      expect(at(all, CONTACT).palm.y - at(all, EXIT).palm.y, body).toBeGreaterThan(body === 'stand' ? 0.45 : 0.35);
    }
  });

  it('holds a short while with the blade at the bottom', () => {
    expect(WITHDRAW - EXIT).toBeGreaterThan(0.12);
    expect(WITHDRAW - EXIT).toBeLessThan(0.3);
    const bottom = at(frames, EXIT + 0.01);
    for (const f of between(frames, EXIT + 0.01, WITHDRAW - 0.01)) expect(f.mono.distanceTo(bottom.mono)).toBeLessThan(0.01);
  });

  it('opens him on the same frame as the blade passes, with steel and with the energy blade', () => {
    for (const energy of [false, true]) {
      const { opens } = cued(energy);
      const stroke = opens.filter(o => o.t > CONTACT && o.t < EXIT);
      expect(stroke.length).toBeGreaterThan(8);
      const pose = bladePose();
      for (const o of stroke) expect(o.depth, `${energy} ${o.t}`).toBeCloseTo(edgeHeight(cutPose(pose, o.t)), 6);
      // And it was still at the stop until the hit.
      const before = opens.filter(o => o.t > KILL && o.t < CONTACT);
      for (const o of before) expect(o.depth).toBeCloseTo(before[0]!.depth, 6);
    }
  });
});

describe('katanaBisect: the impact, one heavy hit with a wet tear, and blood as the blade comes out', () => {
  const frameOf = (t: number) => (c: { t: number }) => c.t >= t - 1e-6 && c.t < t + 1 / 100;

  it('plays one blow on the contact frame and nothing of a push or a saw', () => {
    const { calls } = cued(false);
    const hit = calls.filter(frameOf(CONTACT)).map(c => c.name);
    for (const id of ['kick_impact', 'flesh_tear', 'stomp_sub']) expect(hit).toContain(`sound:${id}`);
    for (const id of ['katana_exec_stab_twist', 'exec_head_strain', 'katana_tap']) expect(calls.map(c => c.name)).not.toContain(`sound:${id}`);
    // Nothing else sounds through the stroke and the hold.
    expect(calls.filter(c => c.t > CONTACT + 0.01 && c.t < WITHDRAW && /^(sound|cue):/.test(c.name))).toEqual([]);
  });

  it('bursts blood as the edge comes out', () => {
    const burst = cued(false).calls.filter(frameOf(EXIT - 0.02)).map(c => c.name);
    expect(burst.filter(n => n === 'fx.bloodJet').length).toBeGreaterThanOrEqual(1);
    expect(burst.filter(n => n === 'fx.bloodHit').length).toBeGreaterThanOrEqual(6);
  });

  it('jolts the view and the body at contact, and never slows time', () => {
    for (const kind of ['kick', 'shake'] as const) expect(scene.cues.some(c => kind in c && c.t === CONTACT)).toBe(true);
    expect(joltAt(CONTACT)).toBe(0);
    expect(joltAt(CONTACT + JOLT.peak)).toBeCloseTo(1, 6);
    expect(joltAt(CONTACT + 0.3)).toBeLessThan(0.05);
    const { rocks } = cued(false);
    expect(Math.max(...rocks.filter(r => r.t <= CONTACT).map(r => r.rock))).toBe(0);
    expect(Math.max(...rocks.map(r => r.rock))).toBeGreaterThan(0.015);
  });
});

describe('katanaBisect: the finish, whole through the slam, peeled apart once the blade is out and the player back', () => {
  it('barely opens him further while the blade is slammed through', () => {
    const s: CleaveShape = { depth: 0, slit: 0, top: 0, yaw: 0 };
    for (let t = KILL; t <= WITHDRAW; t += 0.005) {
      openShape(s, t, 1);
      expect(s.top).toBeLessThanOrEqual(OPEN.slam.top + 1e-9);
      expect(s.slit).toBeLessThanOrEqual(OPEN.slam.slit + 1e-9);
    }
    expect(OPEN.slam.slit * 2).toBeLessThan(0.02);
  });

  it('never lets him stand still while he hangs: the twitch goes on from the chop to the parting', () => {
    for (let t = KILL; t < PART; t += 1 / 60) expect(quiverAt(t), `${t}`).toBeGreaterThan(0.0002);
  });

  it('lets him go only after the blade is drawn out of him and the player is stepping back', () => {
    expect(PART).toBeGreaterThan(WITHDRAW + 0.15);
    expect(STEP_FROM).toBeGreaterThanOrEqual(EXIT);
    expect(PART).toBeGreaterThan(STEP_FROM + 0.12);
    const frames = record();
    // The point is out in front of him by then.
    const f = at(frames, PART);
    expect(f.tip.z).toBeGreaterThan(f.sternum.z + 0.03);
    // A real step back: a quarter of a metre and more, most of it done as he goes.
    const back = (t: number) => stepsAt(scene, t, new THREE.Vector3()).x;
    expect(back(STEP_FROM)).toBeCloseTo(0, 3);
    expect(back(PART)).toBeLessThan(-0.2);
    expect(back(STEP_TO)).toBeCloseTo(-0.3, 3);
  });

  it('asks gore to hang the halves, works the cut out while he is frozen, and lets them go once, at PART', () => {
    const { calls } = cued(false);
    const names = calls.map(c => c.name);
    expect(names.filter(n => n === 'precut:cleave')).toHaveLength(1);
    expect(names.filter(n => n === 'part')).toHaveLength(1);
    const t = (n: string) => calls.find(c => c.name === n)!.t;
    // On the first frame at or after its time.
    expect(t('precut:cleave') - PRE_CUT).toBeGreaterThanOrEqual(0);
    expect(t('precut:cleave') - PRE_CUT).toBeLessThan(1 / 60);
    expect(PRE_CUT).toBeLessThan(CHOP);
    expect(t('part') - PART).toBeGreaterThanOrEqual(-1e-6);
    expect(t('part') - PART).toBeLessThan(1 / 60);
  });
});

/** The scene's cues run on a stand-in that writes down what is asked of gore, the effects and the sound. */
function cued(energy: boolean) {
  const char = new TestDummy(humanoidRig('test'));
  char.root.updateMatrixWorld(true);
  const calls: { t: number; name: string }[] = [];
  let now = 0;
  const note = (name: string) => { calls.push({ t: now, name }); };
  /** What the hanging halves were opened and rocked to, each frame. */
  const opens: { t: number; depth: number }[] = [];
  const rocks: { t: number; rock: number }[] = [];
  const held = {
    group: new THREE.Group(),
    open: (s: CleaveShape) => { opens.push({ t: now, depth: s.depth }); },
    quiver: (_t: number, _amount: number, rock = 0) => { rocks.push({ t: now, rock }); },
  };
  const none = () => {};
  const api = {
    char, body: 'stand', energy,
    enemy: { alive: true },
    ctx: {
      render: { camera: new THREE.PerspectiveCamera() },
      fx: new Proxy({}, { get: (_t, k: string) => () => note(`fx.${k}`) }),
      audio: { play: (id: string) => note(`sound:${id}`) },
      gore: { cleaveHold: () => held, partCleave: () => note('part') },
    },
    bodyDir: (d: V3, out: THREE.Vector3) => out.set(d[0], d[1], d[2]),
    point: (p: Parameters<typeof victimPoint>[1], out: THREE.Vector3) => victimPoint(char, p, undefined, out),
    toView: (w: THREE.Vector3, out: THREE.Vector3) => out.copy(w),
    hand: () => ({ position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), pose: new Float32Array(20) }),
    prop: () => undefined,
    precut: (_planes: unknown, o?: { cleave?: boolean }) => note(o?.cleave ? 'precut:cleave' : 'precut'),
    flick: none,
    katana: {
      pose: none, poseOn: none, clip: none, trail: none, blood: () => note('blade.blood'), beam: none, tip: (out: THREE.Vector3) => out.set(0, 0, 0),
    },
  } as unknown as SceneApi;
  scene.hooks!.begin!(api);
  const dt = 1 / 120;
  for (let t = dt, prev = 0; t <= LENGTH + 1e-9; prev = t, t += dt) {
    now = t;
    scene.hooks!.frame!(api, t, dt);
    for (const c of scene.cues) {
      if (c.t <= prev || c.t > t) continue;
      if ('call' in c) scene.hooks!.cue!(api, c.call);
      else if ('sound' in c) note(`cue:${c.sound}`);
    }
  }
  scene.hooks!.end!(api, false);
  return { calls, opens, rocks };
}

describe('katanaBisect: the rules every katana execution keeps', () => {
  it('makes no blood with the energy blade, and lets him go all the same', () => {
    const { calls } = cued(true);
    const names = calls.map(c => c.name);
    expect(names.filter(n => n.startsWith('fx.blood'))).toEqual([]);
    const wet = ['flesh_tear', 'exec_bleed_gush', 'katana_split_full', 'blood_spray_jet', 'organ_splat', 'katana_meteor_chop', 'exec_skull_through'];
    // The hit itself is still there: the heel of the hand on the back of the blade.
    expect(names).toContain('sound:kick_impact');
    for (const id of wet) expect(names).not.toContain(`sound:${id}`);
    expect(names).toContain('part');
    expect(cued(false).calls.some(c => c.name.startsWith('fx.blood'))).toBe(true);
  });

  it('plays only sounds it lists, each one in the catalog', () => {
    for (const id of CALL_SOUNDS) expect(isSound(id), id).toBe(true);
    const played = cued(false).calls.concat(cued(true).calls).filter(c => c.name.startsWith('sound:')).map(c => c.name.slice(6));
    const shake = ['gear_rustle', 'katana_exec_blood_shake', 'katana_energy_swing', 'blood_drip', 'katana_energy_off'];
    for (const id of played) expect([...CALL_SOUNDS, ...shake]).toContain(id);
  });

  it('ends with the blood shake, long and katana only, standing and kneeling, on a whole head, Brutes too', () => {
    expect(SHAKE_AT).toBe(1.65);
    expect(scene.length).toBeCloseTo(2.3, 6);
    expect(scene.long).toBe(true);
    expect(scene.drawAt).toBe(DRAW);
    expect(scene.weapons).toEqual(['sword']);
    expect(scene.bodies).toEqual(['stand', 'kneel']);
    expect(WIND).toBeLessThan(CHOP);
    const f = (o: Partial<PickFacts>) => ({ headWhole: true, type: 'trooper', ...o }) as PickFacts;
    expect(scene.allowed!(f({}))).toBe(true);
    expect(scene.allowed!(f({ headWhole: false }))).toBe(false);
    expect(scene.allowed!(f({ type: 'brute' }))).toBe(true);
  });

  it('keeps the arms within their limits on every size of man, standing and kneeling', () => {
    for (const body of ['stand', 'kneel'] as const) {
      for (const type of ['trooper', 'brute', 'warden', 'riot', 'sniper'] as const) {
        expect(armCheck(scene, body, { type }).over, `${body} ${type}`).toEqual([]);
      }
    }
  });
});
