/**
 * The overhead cleave and spine-brace bisection (katanaBisect.ts), held to the owner's spec line by line, on the real hand
 * layer, arms and sword (the arm check's stand-in man, facing the player down +Z):
 *
 *   Entry          a vertical overhead slash, clean down from the top of the head to the sternum.
 *   Beat           a brief pause as the head and upper body begin to split open.
 *   Follow-through the dominant hand stays on the hilt; the off hand's palm flat on the spine of the blade pushes down hard,
 *                  through the torso and out through the groin.
 *   Finish         the body holds together during the push; once the blade is drawn out and the player steps back, all of him
 *                  peels apart. (gore/cleave.test.ts holds the halves to that on real physics.)
 */
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { HumanoidBone as HB, humanoidRig } from '../../../../characters/rig';
import { TestDummy } from '../../../../gore/testDummy';
import type { CleaveShape } from '../../../../gore/cleave';
import { palmOf } from '../../../../weapons/viewmodels/execution';
import { armCheck, realHands } from '../armCheck';
import { stepsAt, victimPoint, type PickFacts, type SceneApi, type V3 } from '../scene';
import scene, {
  CALL_SOUNDS, CHOP, CROWN, DRAW, EXIT, HAND_OFF, KILL, KILL_SPEC, LENGTH, OPEN, PALM_ALONG, PALM_ON, PART, PRE_CUT, PUSH, SHAKE_AT,
  SHOW, SLICE, STEP_FROM, STEP_TO, WIND, WITHDRAW, openShape,
} from './katanaBisect';
import type { EnemyId } from '../../../../core/gameplay';

const deg = (r: number): number => (r * 180) / Math.PI;

interface Frame {
  t: number;
  /** World. The cutting part, the guard, the blade's line, its edge; the left palm and the way it faces; the fingers. */
  mono: THREE.Vector3; guard: THREE.Vector3; tip: THREE.Vector3; dir: THREE.Vector3; edge: THREE.Vector3;
  palm: THREE.Vector3; palmN: THREE.Vector3; fingers: THREE.Vector3; rPalm: THREE.Vector3;
  eye: THREE.Vector3; socket: string; shown: boolean; leftShown: boolean; curls: number;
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
    out.push({
      t,
      mono: socket('mono'), guard: socket('guard'), tip: socket('tip'),
      dir: dirWorld(new THREE.Vector3(0, 0, -1).applyQuaternion(q)), edge: dirWorld(new THREE.Vector3(0, -1, 0).applyQuaternion(q)),
      palm: toWorld(palmOf(l.position, l.quaternion, new THREE.Vector3())),
      palmN: dirWorld(new THREE.Vector3(0, -1, 0).applyQuaternion(l.quaternion)),
      fingers: dirWorld(new THREE.Vector3(0, 0, -1).applyQuaternion(l.quaternion)),
      rPalm: toWorld(palmOf(r.position, r.quaternion, new THREE.Vector3())),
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

  it('is one vertical downward cut: down every frame, within a few centimetres of his middle, the edge leading', () => {
    const cut = between(frames, CHOP + 0.012, KILL - 0.004);
    for (let i = 1; i < cut.length; i++) expect(cut[i]!.mono.y).toBeLessThan(cut[i - 1]!.mono.y);
    for (const f of between(frames, CROWN, KILL)) expect(Math.abs(f.mono.x - f.chest.x)).toBeLessThan(0.025);
    // Swift: from the top of the wind-up to the stop in under 0.14 s, over half a metre of it below the top of his head.
    expect(KILL - CHOP).toBeLessThan(0.14);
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

describe('katanaBisect: the beat, a brief pause as the head and upper body begin to split', () => {
  it('holds the blade in him for a short beat', () => {
    expect(PUSH - KILL).toBeGreaterThan(0.25);
    expect(PUSH - KILL).toBeLessThan(0.5);
    const frames = record();
    const stop = frames.find(f => f.t >= KILL)!;
    for (const f of between(frames, KILL, PUSH)) expect(f.mono.distanceTo(stop.mono)).toBeLessThan(0.015);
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

describe('katanaBisect: the follow-through, the off palm flat on the spine pushing the cut out through the groin', () => {
  let frames: Frame[] = [];
  beforeAll(() => { frames = record(); });

  it('keeps the right hand on the hilt from the chop to the end of the withdraw', () => {
    for (const f of between(frames, SHOW + 0.01, SHAKE_AT)) {
      expect(f.shown, `${f.t}`).toBe(true);
      expect(f.socket, `${f.t}`).toBe('gripRturn');
      // The right palm stays on the grip, just behind the guard.
      expect(f.rPalm.distanceTo(f.guard), `${f.t}`).toBeLessThan(0.13);
    }
  });

  it('takes the left hand off the hilt and onto the back of the blade, past the guard', () => {
    // On the hilt with the right through the chop and into the beat.
    for (const f of between(frames, CHOP, HAND_OFF - 0.01)) expect(f.palm.distanceTo(f.rPalm)).toBeLessThan(0.2);
    expect(PALM_ALONG).toBeGreaterThan(0.2);
    for (const f of between(frames, PALM_ON, WITHDRAW - 0.01)) {
      const rel = f.palm.clone().sub(f.guard);
      const along = rel.dot(f.dir), edgeward = rel.dot(f.edge);
      const side = rel.clone().addScaledVector(f.dir, -along).addScaledVector(f.edge, -edgeward).length();
      expect(along, `${f.t}`).toBeCloseTo(PALM_ALONG, 2);
      // On the spine's side of the blade (away from the edge), on its middle line.
      expect(edgeward, `${f.t}`).toBeLessThan(-0.004);
      expect(edgeward, `${f.t}`).toBeGreaterThan(-0.016);
      expect(side, `${f.t}`).toBeLessThan(0.006);
      expect(f.leftShown).toBe(true);
    }
  });

  it('lays it flat, not wrapped: the palm facing down into the back of the blade, fingers straight across it', () => {
    for (const f of between(frames, PALM_ON, WITHDRAW - 0.01)) {
      expect(deg(f.palmN.angleTo(f.edge)), `${f.t}`).toBeLessThan(5);
      expect(deg(f.fingers.angleTo(f.dir)), `${f.t}`).toBeGreaterThan(40);
      expect(f.curls, `${f.t}`).toBeLessThan(0.15);
    }
  });

  it('pushes down hard: every frame lower, building speed, the palm going down with the blade, the arm travelling', () => {
    const push = between(frames, PUSH, EXIT);
    for (let i = 1; i < push.length; i++) expect(push[i]!.mono.y).toBeLessThanOrEqual(push[i - 1]!.mono.y + 1e-5);
    const first = push[0]!, last = push[push.length - 1]!;
    expect(first.mono.y - last.mono.y).toBeGreaterThan(0.5);
    expect(first.palm.y - last.palm.y).toBeGreaterThan(0.45);
    const drop = (a: number, b: number) => (at(frames, a).mono.y - at(frames, b).mono.y) / (b - a);
    // Faster at the end than at the start.
    expect(drop(EXIT - 0.1, EXIT)).toBeGreaterThan(drop(PUSH, PUSH + 0.1) * 2);
    // And the edge leads it.
    expect(armCheck(scene, 'stand').cuts[1]!.lead).toBeLessThanOrEqual(15);
  });

  it('comes out under his groin, standing and kneeling', () => {
    for (const body of ['stand', 'kneel'] as const) {
      const f = at(body === 'stand' ? frames : record(body), EXIT);
      // The groin is some 8 cm under the hips bone.
      expect(f.mono.y, body).toBeLessThan(f.hips.y - (body === 'stand' ? 0.15 : 0.07));
      expect(Math.abs(f.mono.x - f.chest.x), body).toBeLessThan(0.025);
    }
  });
});

describe('katanaBisect: the finish, whole through the push, peeled apart once the blade is out and the player back', () => {
  it('barely opens him further during the push', () => {
    const s: CleaveShape = { depth: 0, slit: 0, top: 0, yaw: 0 };
    for (let t = PUSH; t <= WITHDRAW; t += 0.02) {
      openShape(s, t, 1);
      expect(s.top).toBeLessThanOrEqual(OPEN.push.top + 1e-9);
      expect(s.slit).toBeLessThanOrEqual(OPEN.push.slit + 1e-9);
    }
    expect(OPEN.push.slit * 2).toBeLessThan(0.02);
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
  const none = () => {};
  const api = {
    char, body: 'stand', energy,
    enemy: { alive: true },
    ctx: {
      render: { camera: new THREE.PerspectiveCamera() },
      fx: new Proxy({}, { get: (_t, k: string) => () => note(`fx.${k}`) }),
      audio: { play: (id: string) => note(`sound:${id}`) },
      gore: { cleaveHold: () => null, partCleave: () => note('part') },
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
  return { calls };
}

describe('katanaBisect: the rules every katana execution keeps', () => {
  it('makes no blood with the energy blade, and lets him go all the same', () => {
    const { calls } = cued(true);
    const names = calls.map(c => c.name);
    expect(names.filter(n => n.startsWith('fx.blood'))).toEqual([]);
    const wet = ['flesh_tear', 'exec_bleed_gush', 'katana_split_full', 'blood_spray_jet', 'organ_splat', 'katana_meteor_chop', 'exec_skull_through'];
    for (const id of wet) expect(names).not.toContain(`sound:${id}`);
    expect(names).toContain('part');
    expect(cued(false).calls.some(c => c.name.startsWith('fx.blood'))).toBe(true);
  });

  it('plays only sounds it lists', () => {
    const played = cued(false).calls.concat(cued(true).calls).filter(c => c.name.startsWith('sound:')).map(c => c.name.slice(6));
    const shake = ['gear_rustle', 'katana_exec_blood_shake', 'katana_energy_swing', 'blood_drip', 'katana_energy_off'];
    for (const id of played) expect([...CALL_SOUNDS, ...shake]).toContain(id);
  });

  it('ends with the blood shake, long and katana only, standing and kneeling, on a whole head, Brutes too', () => {
    expect(SHAKE_AT).toBe(1.75);
    expect(scene.length).toBeCloseTo(2.4, 6);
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
