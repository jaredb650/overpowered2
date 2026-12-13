/**
 * The sheathed hilt bash and draw cut (katanaBash.ts), held to the owner's spec line by line:
 *   "Setup: Sword begins sheathed. Impact: Sharp hilt bash straight to the opponent's face; the enemy staggers back.
 *    Finish: Clean draw cut straight through the staggered enemy for the kill."
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { HumanoidBone as HB, humanoidRig } from '../../../../characters/rig';
import { TestDummy } from '../../../../gore/testDummy';
import { bladePose, type BladePose } from '../../../../weapons/viewmodels/katanaKit';
import { armCheck, realHands } from '../armCheck';
import { roomBehind, type PlaceWorld } from '../place';
import { lookup } from '../../../../audio/catalog';
import { checkScene, victimPoint, type PickFacts, type SceneApi, type V3 } from '../scene';
import { CLEAR_DRAWN, HIP, LOW, line, onLine } from './katanaDraw';
import { SHAKE_CALL } from './katanaShake';
import scene, {
  BASH, BASH_CALL, BUTT_BACK, CALL_SOUNDS, BUTT_SPINE, CLEAR, CONTACT_OFF, DIST, DRAW_GO, FACE, HIT, KILL, PRECUT_AT, SHAKE_AT,
  SLICE, STAGGER, STOP, STRIKE, THUMB, buttOf, drawnAt, katanaBashMetrics, sheathFor,
} from './katanaBash';

const deg = (r: number): number => (r * 180) / Math.PI;
const EYE = 1.62;

interface Frame { t: number; pose: BladePose; left: THREE.Vector3 }

/**
 * The scene played on a stand-in man at the origin facing +Z, the eye still at `z` metres off him looking -Z (so view space
 * is the world less the eye), keeping what the scene asked of the blade, the gore and the viewmodel.
 */
function play(opts: { until?: number; z?: number; drawn?: boolean; energy?: boolean; dent?: boolean } = {}) {
  const { until = scene.length, z = 1.1, drawn = false, energy = false } = opts;
  const char = new TestDummy(humanoidRig('test'));
  char.root.updateMatrixWorld(true);
  const eye = new THREE.Vector3(0, EYE, z);
  const log: string[] = [];
  const holsters: number[] = [];
  const wounds: { type: string; bone?: number }[] = [];
  const blade = bladePose();
  const left = new THREE.Vector3();
  const none = () => {};
  const api = {
    burstPlatesAlong: () => { log.push('plates'); },
    char, body: 'stand', energy,
    enemy: { alive: true },
    ctx: {
      fx: new Proxy({}, { get: () => none }),
      audio: { play: (id: string) => { log.push(`sound:${id}`); } },
      gore: {
        dentFace: () => { log.push('dent'); return opts.dent ? {} : null; },
        shedShotGear: () => { log.push('gear'); },
        wound: (_c: unknown, d: { type: string; bone?: number }) => { wounds.push(d); },
      },
      weapons: { katanaDrawn: drawn },
      viewmodel: { holster: (s: number) => { holsters.push(s); } },
      player: { eye },
    },
    bodyDir: (d: V3, out: THREE.Vector3) => out.set(d[0], d[1], d[2]),
    toView: (w: THREE.Vector3, out: THREE.Vector3) => out.copy(w).sub(eye),
    hand: (side: 'L' | 'R') => ({ position: side === 'L' ? left : new THREE.Vector3(), quaternion: new THREE.Quaternion() }),
    prop: (id: string) => (id === 'sheath' ? realHands().prop('sheath') : undefined),
    silence: none, precut: () => { log.push('precut'); }, flick: none, crescent: () => { log.push('crescent'); },
    katana: {
      pose: (g: THREE.Vector3, d: THREE.Vector3, e: THREE.Vector3) => { blade.guard.copy(g); blade.dir.copy(d); blade.edge.copy(e); },
      clip: none, trail: none, blood: none, beam: none, tip: (out: THREE.Vector3) => out.set(0, 0, 0),
    },
  } as unknown as SceneApi;
  scene.hooks!.begin!(api);
  const frames: Frame[] = [];
  const dt = 1 / 240;
  for (let i = 1, prev = 0; i * dt <= until + 1e-9; i++) {
    const t = i * dt;
    for (const c of scene.cues) if ('call' in c && c.t > prev && c.t <= t) scene.hooks!.cue!(api, c.call);
    if (t >= KILL) (api.enemy as { alive: boolean }).alive = false;
    scene.hooks!.frame!(api, t, dt);
    frames.push({ t, pose: { guard: blade.guard.clone(), dir: blade.dir.clone(), edge: blade.edge.clone() }, left: left.clone() });
    prev = t;
  }
  const at = (t: number): Frame => frames.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a));
  /** A point on him in view space. */
  const onHim = (p: Parameters<typeof victimPoint>[1], off: V3) => victimPoint(char, p, off, new THREE.Vector3()).sub(eye);
  return { api, char, log, wounds, holsters, frames, at, onHim, eye };
}

const butt = (f: Frame): THREE.Vector3 => buttOf(f.pose, new THREE.Vector3());

describe('katanaBash: the sword begins sheathed', () => {
  it('knows the hilt it strikes with: the pommel cap is where `buttOf` says, behind the guard', () => {
    const sword = realHands().prop('katana');
    sword.root.updateMatrixWorld(true);
    const guard = sword.sockets.guard!;
    // The pommel's own socket is a hand laid on the cap: the cap's end is the model's origin line at `pommelEnd`.
    const end = new THREE.Vector3(0, 0, 0.165).applyMatrix4(sword.root.matrixWorld);
    const local = guard.worldToLocal(end.clone());
    expect(local.z).toBeCloseTo(BUTT_BACK, 3);
    expect(local.y).toBeCloseTo(BUTT_SPINE, 3);
  });

  it('starts from the game\'s own sheathed carry and puts no drawn blade away', () => {
    const { at, holsters } = play({ until: 0.02 });
    expect(holsters).toEqual([0]);
    expect(katanaBashMetrics.sheathed).toBe(true);
    const carry = onLine(bladePose(), HIP, 0);
    expect(at(0.004).pose.guard.distanceTo(carry.guard)).toBeLessThan(0.003);
    expect(at(0.004).pose.dir.angleTo(carry.dir)).toBeLessThan(0.02);
    expect(scene.sheathed).toBe(true);
  });

  it('lets the player\'s own sheathed sword rise back from below when it is over, not appear in place', () => {
    const { api } = play({ until: 0.01 });
    const sheath = { state: 'sheathed', timer: 5 };
    (api.ctx as unknown as { weapons: { katanaSheath: typeof sheath } }).weapons.katanaSheath = sheath;
    scene.hooks!.end!(api, false);
    expect(sheath.timer).toBe(0);
  });

  it('from a drawn sword, brings the sheathed one up from under the screen instead', () => {
    const { at, holsters } = play({ until: 0.1, drawn: true });
    expect(holsters).toEqual([]);
    expect(at(0.05).pose.guard.y).toBeCloseTo(LOW.p.y, 2);
  });

  it('shows the sheath and keeps the blade seated in it until the thumb, right through the bash', () => {
    expect(scene.props.filter(p => p.show).map(p => p.prop).sort()).toEqual(['katana', 'sheath']);
    for (let t = 0; t < THUMB; t += 0.01) expect(drawnAt(t)).toBe(0);
    const { frames } = play({ until: BASH });
    // Seated: the left hand keeps its place on the sheath's mouth, a fixed way from the guard, through the whole thrust.
    const gaps = frames.filter(f => f.t > 0.05).map(f => f.left.distanceTo(f.pose.guard));
    expect(Math.max(...gaps) - Math.min(...gaps)).toBeLessThan(0.002);
  });
});

describe('katanaBash: a sharp hilt bash straight to the face', () => {
  it('lands the END OF THE HILT on his face', () => {
    const { at, onHim } = play({ until: BASH, z: 0.9 });
    expect(butt(at(BASH)).distanceTo(onHim('head', FACE))).toBeLessThan(0.015);
    // The end of the hilt is the nearest part of the sword to him: the blade points back the way it came.
    expect(at(BASH).pose.dir.z).toBeGreaterThan(0.85);
    expect(butt(at(BASH)).z).toBeLessThan(at(BASH).pose.guard.z - 0.2);
  });

  it('goes straight: one line, led by the end of the hilt, no turn and no side swing', () => {
    const { frames } = play({ until: BASH, z: 0.9 });
    const thrust = frames.filter(f => f.t >= STRIKE && f.t <= BASH + 1e-6);
    const a = butt(thrust[0]!), b = butt(thrust[thrust.length - 1]!);
    const chord = b.clone().sub(a);
    expect(chord.length()).toBeGreaterThan(0.28);
    const along = chord.clone().normalize();
    for (const f of thrust) {
      const p = butt(f).sub(a);
      expect(p.addScaledVector(along, -p.dot(along)).length()).toBeLessThan(0.008);
      // The hilt points the way it goes.
      expect(deg(f.pose.dir.clone().negate().angleTo(along))).toBeLessThan(5);
    }
    // Forward into him (rising to his face from under the test's eye), and hardly to either side.
    expect(-along.z).toBeGreaterThan(0.85);
    expect(Math.abs(along.x)).toBeLessThan(0.12);
  });

  it('is sharp: under a tenth of a second, faster than 4 m/s, still building as it lands, and stopped there', () => {
    expect(BASH - STRIKE).toBeLessThanOrEqual(0.1);
    const { frames } = play({ until: BASH + 0.02, z: 0.9 });
    const speed = (t: number) => {
      const i = frames.findIndex(f => f.t >= t - 1e-6);
      return butt(frames[i]!).distanceTo(butt(frames[i - 1]!)) * 240;
    };
    expect(Math.max(speed(STRIKE + 0.03), speed(STRIKE + 0.05), speed(STRIKE + 0.065))).toBeGreaterThan(4);
    expect(speed(STRIKE + 0.04)).toBeGreaterThan(speed(STRIKE + 0.01));
    expect(speed(BASH + 0.012)).toBeLessThan(0.3);
  });

  it('is felt: a crunch, a jolt of the look, and his face broken and bleeding (no blood with the energy blade)', () => {
    const at = (t: number) => scene.cues.filter(c => Math.abs(c.t - t) < 1e-6);
    expect(at(BASH).some(c => 'sound' in c && c.sound === 'bone_crack')).toBe(true);
    expect(at(BASH).some(c => 'shake' in c)).toBe(true);
    const hit = play({ until: BASH + 0.05, dent: true });
    expect(hit.log.filter(x => x === 'plates' || x === 'dent')).toEqual(['plates', 'dent']);
    expect(hit.wounds).toEqual([]);
    const steel = play({ until: BASH + 0.05 });
    expect(steel.wounds).toEqual([expect.objectContaining({ type: 'melee', bone: HB.head })]);
    const energy = play({ until: BASH + 0.05, energy: true });
    expect(energy.wounds).toEqual([]);
    expect(energy.log).toContain('gear');
    expect(energy.log).not.toContain('dent');
  });
});

describe('katanaBash: the enemy staggers back', () => {
  it('does not move until struck, then goes back, away from the player, and stays there', () => {
    for (const k of scene.victim) {
      if (k.t <= BASH) expect(k.pull ?? 0).toBe(0);
      expect(k.yaw ?? 0).toBe(0);
    }
    const after = scene.victim.filter(k => k.t > BASH).map(k => k.pull ?? 0);
    expect(after[after.length - 1]).toBeCloseTo(-STAGGER, 6);
    for (let i = 1; i < after.length; i++) expect(after[i]!).toBeLessThanOrEqual(after[i - 1]! + 1e-9);
    expect(STAGGER).toBeGreaterThanOrEqual(0.4);
    // His head goes back with the blow, and he catches himself (the animator's steps).
    expect(scene.victim.find(k => k.t === BASH)!.shape.head).toBeLessThan(-0.6);
    expect(scene.cues.some(c => 'call' in c && c.call === BASH_CALL.stagger && c.t > BASH && c.t < BASH + 0.06)).toBe(true);
  });

  it('is only sent back as far as there is room: a wall behind him shortens it', () => {
    expect(scene.roomBehind).toBe(true);
    const wall = (face: number): PlaceWorld => ({
      overlapCapsule: (c, r) => c.z - r < face,
      raycastInto: (o, d, max, _m, hit) => {
        if (d.y > -0.5 || o.y > max) return false;
        hit.point.set(o.x, 0, o.z);
        return true;
      },
      sweepCapsule: () => null,
    });
    const back = new THREE.Vector3(0, 0, -1);
    expect(roomBehind(wall(-10), new THREE.Vector3(), back, STAGGER)).toBeCloseTo(STAGGER, 6);
    // A wall 0.6 m behind his middle, his 0.35 m of body: about a quarter metre.
    const room = roomBehind(wall(-0.6), new THREE.Vector3(), back, STAGGER);
    expect(room).toBeGreaterThanOrEqual(0.2);
    expect(room).toBeLessThanOrEqual(0.25 + 1e-9);
    expect(roomBehind(wall(-0.3), new THREE.Vector3(), back, STAGGER)).toBe(0);
  });
});

describe('katanaBash: a clean draw cut straight through him', () => {
  const mono = (f: Frame): THREE.Vector3 => f.pose.guard.clone().addScaledVector(f.pose.dir, 0.668).addScaledVector(f.pose.edge, 0.0131);

  it('draws from the sheath: the blade comes all the way out, and the sheath goes where it holds the blade', () => {
    expect(drawnAt(DRAW_GO - 0.01)).toBeLessThan(0.03);
    expect(drawnAt(CLEAR)).toBeCloseTo(CLEAR_DRAWN, 3);
    for (let t = DRAW_GO; t < CLEAR; t += 0.005) expect(drawnAt(t + 0.005)).toBeGreaterThanOrEqual(drawnAt(t));
    const p = bladePose();
    p.guard.set(0.05, -0.2, -0.45);
    p.dir.set(-0.7, 0.1, -0.7).normalize();
    p.edge.set(0.7, 0, -0.7).normalize();
    p.edge.addScaledVector(p.dir, -p.dir.dot(p.edge)).normalize();
    for (const drawn of [0, 0.2, 0.5, CLEAR_DRAWN]) {
      const back = onLine(bladePose(), sheathFor(line(), p, drawn), drawn);
      expect(back.guard.distanceTo(p.guard)).toBeLessThan(1e-4);
      expect(back.dir.angleTo(p.dir)).toBeLessThan(1e-3);
      expect(back.edge.angleTo(p.edge)).toBeLessThan(1e-3);
    }
  });

  it('is one motion: one build of speed and one run down, through him with no check, the hands going with it', () => {
    const { frames } = play({ until: STOP, z: 1.25 });
    const swing = frames.filter(f => f.t >= DRAW_GO - 1e-6 && f.t <= STOP + 1e-6);
    for (const part of [(f: Frame) => f.pose.guard, mono]) {
      const speed = swing.slice(1).map((f, i) => part(f).distanceTo(part(swing[i]!)) * 240);
      const peak = Math.max(...speed);
      // No valley: nowhere does it slow by more than a tenth of its top speed and then pick up again.
      let top = 0;
      for (let i = 0; i < speed.length; i++) {
        top = Math.max(top, speed[i]!);
        const later = Math.max(...speed.slice(i));
        expect(Math.min(top, later) - speed[i]!).toBeLessThan(0.1 * peak);
      }
      expect(speed[speed.length - 1]!).toBeLessThan(0.1 * peak);
    }
    // The right hand travels, not only the point.
    expect(swing[0]!.pose.guard.distanceTo(swing[swing.length - 1]!.pose.guard)).toBeGreaterThan(0.5);
    // And the whole of draw and cut is quick.
    expect(STOP - DRAW_GO).toBeLessThanOrEqual(0.25);
  });

  it('goes through him: on one side before, the cutting part on his chest at the cut, out the other side after', () => {
    const { frames, at, onHim } = play({ until: STOP, z: 1.25 });
    const chest = onHim(SLICE.at, CONTACT_OFF);
    // Between the frames either side of the moment (the point is going 20 m/s and more there).
    const i = frames.findIndex(f => f.t >= HIT);
    const u = (HIT - frames[i - 1]!.t) / (frames[i]!.t - frames[i - 1]!.t);
    expect(mono(frames[i - 1]!).lerp(mono(frames[i]!), u).distanceTo(chest)).toBeLessThan(0.025);
    // The line of the cut across him (rising to his left): the cutting part crosses it from well one side to well the other.
    const rise = new THREE.Vector3(Math.hypot(SLICE.normal[1], SLICE.normal[2]), Math.abs(SLICE.normal[0]), 0).normalize();
    const side = (f: Frame) => mono(f).sub(chest).dot(rise);
    expect(side(at(CLEAR))).toBeLessThan(-0.25);
    expect(side(frames[frames.length - 1]!)).toBeGreaterThan(0.18);
  });

  it('kills with one cut that takes him in two, a frame after the blade is on him', () => {
    expect(scene.killAt).toBe(KILL);
    expect(KILL - HIT).toBeLessThanOrEqual(1 / 60 + 1e-9);
    expect(scene.kill!.type).toBe('slash');
    expect(scene.kill!.slice).toBe(SLICE);
    expect(scene.kill!.more).toBeUndefined();
    expect(scene.kill!.hold!).toBeLessThanOrEqual(0.06);
  });

  it('keeps the animator in control throughout the stagger and prepares the cut late', () => {
    expect(PRECUT_AT).toBeGreaterThan(DRAW_GO);
    expect(PRECUT_AT).toBeLessThan(HIT);
    expect(scene.cues.some(c => 'call' in c && c.call === BASH_CALL.precut && c.t === PRECUT_AT)).toBe(true);
    const late = scene.victim.filter(k => k.t > 0.68 && k.t < HIT);
    expect(late.length).toBeGreaterThanOrEqual(3);
    expect(new Set(late.map(k => k.shape.turn)).size).toBe(late.length);
    const { api, char } = play({ until: BASH + 0.02 });
    const spine = char.bones[HB.spine]!;
    for (let i = 1; BASH + 0.02 + i / 60 < KILL; i++) {
      const angle = Math.sin(i * 0.2) * 0.15;
      spine.rotation.x = angle;
      char.root.updateMatrixWorld(true);
      scene.hooks!.frame!(api, BASH + 0.02 + i / 60, 1 / 60);
      expect(spine.rotation.x).toBeCloseTo(angle, 5);
    }
    scene.hooks!.end!(api, false);
  });
});

describe('katanaBash: the standing rules', () => {
  it('ends with the blood shake, and is offered with the katana on a whole head, Brutes too', () => {
    expect(scene.cues.some(c => 'call' in c && c.call === SHAKE_CALL.cast && c.t > SHAKE_AT)).toBe(true);
    expect(scene.weapons).toEqual(['sword']);
    expect(scene.bodies).toEqual(['stand', 'kneel']);
    const f = (o: Partial<PickFacts>) => ({ headWhole: true, type: 'trooper', ...o }) as PickFacts;
    expect(scene.allowed!(f({}))).toBe(true);
    expect(scene.allowed!(f({ headWhole: false }))).toBe(false);
    expect(scene.allowed!(f({ type: 'brute' }))).toBe(true);
  });

  it('stands within the framing, with room for the steps, and one scene fits both bodies', () => {
    expect(scene.framing.stand!.dist).toBe(DIST.stand);
    expect(scene.framing.kneel!.dist).toBe(DIST.kneel);
    expect(scene.length).toBeLessThanOrEqual(2.1);
    // The player only steps forward and back, never aside.
    for (const k of scene.steps!) expect(k.right).toBe(0);
  });

  it('plays only sounds the catalog has, and passes the scene contract', () => {
    for (const id of CALL_SOUNDS) expect(lookup(id), id).toBeDefined();
    const ids = new Set(scene.cues.flatMap(c => ('sound' in c ? [c.sound] : [])));
    for (const id of ids) expect(lookup(id), id).toBeDefined();
    expect(checkScene(scene, ids)).toEqual([]);
  });

  it('keeps the arms within their limits, the edge leading the cut, standing and kneeling', () => {
    for (const body of ['stand', 'kneel'] as const) {
      const r = armCheck(scene, body);
      expect(r.over, body).toEqual([]);
      expect(r.cuts[0]!.lead).toBeLessThanOrEqual(15);
    }
  });
});
