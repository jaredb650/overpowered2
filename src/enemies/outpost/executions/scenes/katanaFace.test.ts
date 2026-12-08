/**
 * The face thrust and half-decapitation (katanaFace.ts), held to the owner's spec line by line: in through the face with
 * the edge down and a third of the blade out the back; a twist sideways that wrenches the head; a slash out through the
 * side of the neck that leaves the head half on.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { HumanoidBone as HB, humanoidRig } from '../../../../characters/rig';
import { TestDummy } from '../../../../gore/testDummy';
import { armCheck, realHands } from '../armCheck';
import { victimPoint, type PickFacts, type SceneApi, type V3 } from '../scene';
import scene, {
  BLADE, CUT, DEEP, ENTRY, GO, HEAD_THROUGH, IN, NECK, OUT, TWIST, TWISTED, depth, katanaFaceMetrics,
} from './katanaFace';

const deg = (r: number): number => (r * 180) / Math.PI;

/** The scene played on a stand-in man facing +Z (his left +X), keeping what it asked for. */
function play(until: number = scene.length) {
  const char = new TestDummy(humanoidRig('test'));
  char.root.updateMatrixWorld(true);
  const log: string[] = [];
  const blade = { guard: new THREE.Vector3(), dir: new THREE.Vector3(), edge: new THREE.Vector3(), world: false };
  const frames: { t: number; guard: THREE.Vector3; dir: THREE.Vector3; edge: THREE.Vector3; entry: THREE.Vector3; head: THREE.Quaternion }[] = [];
  const kept: { intact?: V3 } = {};
  const none = () => {};
  const api = {
    char, body: 'stand', energy: false,
    enemy: { alive: true },
    ctx: {
      fx: new Proxy({}, { get: () => none }),
      audio: { play: none },
      gore: { wound: (_c: unknown, d: { stab?: { through?: boolean } }) => { log.push(d.stab?.through ? 'through' : 'slot'); } },
    },
    bodyDir: (d: V3, out: THREE.Vector3) => out.set(d[0], d[1], d[2]),
    point: (p: Parameters<typeof victimPoint>[1], out: THREE.Vector3) => victimPoint(char, p, undefined, out),
    toView: (w: THREE.Vector3, out: THREE.Vector3) => out.copy(w),
    hand: () => ({ position: new THREE.Vector3(), quaternion: new THREE.Quaternion() }),
    prop: () => undefined,
    holdLimb: none, silence: none, throatSpray: none, flick: none,
    halfSever: (intact: V3) => { kept.intact = intact; log.push('halfSever'); },
    katana: {
      pose: (g: THREE.Vector3, d: THREE.Vector3, e: THREE.Vector3) => { blade.guard.copy(g); blade.dir.copy(d); blade.edge.copy(e); blade.world = false; },
      poseOn: (g: THREE.Vector3, d: THREE.Vector3, e: THREE.Vector3) => { blade.guard.copy(g); blade.dir.copy(d); blade.edge.copy(e); blade.world = true; },
      clip: none, trail: none, blood: none, beam: none, tip: (out: THREE.Vector3) => out.set(0, 0, 0),
    },
  } as unknown as SceneApi;
  scene.hooks!.begin!(api);
  const dt = 1 / 120;
  for (let t = dt, prev = 0; t <= until + 1e-9; prev = t, t += dt) {
    for (const c of scene.cues) if ('call' in c && c.t > prev && c.t <= t) scene.hooks!.cue!(api, c.call);
    scene.hooks!.frame!(api, t, dt);
    frames.push({
      t, guard: blade.guard.clone(), dir: blade.dir.clone(), edge: blade.edge.clone(),
      entry: victimPoint(char, 'chin', ENTRY, new THREE.Vector3()),
      head: char.bones[HB.head]!.getWorldQuaternion(new THREE.Quaternion()),
    });
  }
  const at = (t: number) => frames.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a));
  return { api, char, log, kept, at, frames };
}
/** Metres from `p` to the blade's own line. */
const off = (f: { guard: THREE.Vector3; dir: THREE.Vector3 }, p: THREE.Vector3): number =>
  new THREE.Vector3().subVectors(p, f.guard).cross(f.dir).length();

describe('katanaFace', () => {
  it('meets the face at the fatal moment and leaves about a third of the blade out the back of his head', () => {
    expect(Math.abs(depth(IN))).toBeLessThan(0.03);
    const past = depth(DEEP) - HEAD_THROUGH;
    expect(past / BLADE).toBeGreaterThan(0.31);
    expect(past / BLADE).toBeLessThan(0.4);
  });

  it('knows the blade it is placing: guard to point as the model has them', () => {
    const sword = realHands().prop('katana');
    sword.root.updateMatrixWorld(true);
    const guard = new THREE.Vector3().setFromMatrixPosition(sword.sockets.guard!.matrixWorld);
    const tip = new THREE.Vector3().setFromMatrixPosition(sword.sockets.tip!.matrixWorld);
    expect(Math.abs(guard.distanceTo(tip) - BLADE)).toBeLessThan(0.006);
  });

  it('goes straight in, edge down, and stays through the one point of his face', () => {
    const { at, log } = play(TWIST - 0.01);
    for (const t of [GO + 0.02, IN, DEEP, DEEP + 0.15]) {
      const f = at(t);
      // Into the face (-Z of a man facing +Z), rising a little.
      expect(f.dir.z).toBeLessThan(-0.95);
      // The edge as near straight down as a rising blade has it.
      expect(deg(f.edge.angleTo(new THREE.Vector3(0, -1, 0)))).toBeLessThan(13);
    }
    for (const t of [DEEP + 0.12, TWIST - 0.02]) expect(off(at(t), at(t).entry)).toBeLessThan(0.005);
    expect(log).toContain('through');
  });

  it('twists the edge out sideways toward his right, and his head goes with it, round the blade', () => {
    const { at } = play(CUT - 0.005);
    const before = at(TWIST - 0.01);
    const after = at(CUT - 0.01);
    // His right is -X: the edge has rolled from down to nearly square out that way.
    expect(after.edge.x).toBeLessThan(-0.93);
    expect(deg(before.edge.angleTo(after.edge))).toBeGreaterThan(70);
    // The head has turned hard, tipping its crown toward his left.
    expect(deg(before.head.angleTo(after.head))).toBeGreaterThan(30);
    const crown = (q: THREE.Quaternion) => new THREE.Vector3(0, 1, 0).applyQuaternion(q);
    expect(crown(after.head).x - crown(before.head).x).toBeGreaterThan(0.3);
    // Wrenched about the steel: the entry has not been carried off it, and the blade has hardly moved.
    expect(off(after, after.entry)).toBeLessThan(0.005);
    expect(after.entry.distanceTo(before.entry)).toBeLessThan(0.025);
    expect(at(TWISTED).guard.distanceTo(before.guard)).toBeLessThan(0.025);
  });

  it('slashes out low through the right side of his neck, and the head is left on by the left', () => {
    const { log, kept, at } = play(OUT + 0.05);
    expect(katanaFaceMetrics.outRight).toBeGreaterThan(0.12);
    expect(katanaFaceMetrics.outDown).toBeGreaterThan(0.14);
    // No jump where the cut leaves the twist.
    expect(at(CUT - 0.004).guard.distanceTo(at(CUT + 0.006).guard)).toBeLessThan(0.02);
    expect(deg(at(CUT - 0.004).edge.angleTo(at(CUT + 0.006).edge))).toBeLessThan(6);
    // The slots down the side of his face are made before the head leaves, so they go with it.
    expect(log.filter(l => l === 'slot').length).toBeGreaterThanOrEqual(3);
    expect(log.indexOf('halfSever')).toBeGreaterThan(log.lastIndexOf('slot'));
    // Held on by his left (+X).
    expect(kept.intact![0]).toBeGreaterThan(0.5);
    const cut = scene.cues.find(c => 'call' in c && c.call === 'face:cut')!;
    expect(cut.t).toBeCloseTo(NECK, 3);
  });

  it('leaves the rig as it found it: the head bone back on its neck (characters are pooled)', () => {
    const { api, char } = play(CUT - 0.02);
    const rest = char.rig.bones[HB.head]!.offset;
    expect(char.bones[HB.head]!.position.distanceTo(new THREE.Vector3(...rest))).toBeGreaterThan(0.005);
    scene.hooks!.end!(api, true);
    expect(char.bones[HB.head]!.position.distanceTo(new THREE.Vector3(...rest))).toBeLessThan(1e-6);
  });

  it('keeps the arms within their limits, the point leading the thrust and the edge the slash', () => {
    for (const body of ['stand', 'kneel'] as const) {
      const r = armCheck(scene, body) as unknown as { over: string[] };
      expect(r.over, body).toEqual([]);
    }
  });

  it('is offered with the katana, on a whole head', () => {
    expect(scene.weapons).toEqual(['sword']);
    expect(scene.bodies).toEqual(['stand', 'kneel']);
    const f = (o: Partial<PickFacts>) => ({ headWhole: true, type: 'trooper', ...o }) as PickFacts;
    expect(scene.allowed!(f({}))).toBe(true);
    expect(scene.allowed!(f({ headWhole: false }))).toBe(false);
    expect(scene.allowed!(f({ type: 'brute' }))).toBe(true);
  });
});
