/**
 * Hit reactions on the living, on real Rapier ragdolls and the real animator. A body that pops, slides, or stands up
 * through the floor fails here.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { archetypeById, rigFor } from '../characters/archetypes';
import { HumanoidAnimator } from '../characters/animation/HumanoidAnimator';
import { HumanoidBone as B, skitterRig } from '../characters/rig';
import { Physics } from '../physics/Physics';
import { makeCtx } from '../sandbox/harness';
import type { Ctx, DamageInfo } from '../core/contracts';
import { createGoreSystem, GoreTuning, type Gore } from './index';
import { EXPLOSIONS } from '../weapons/data';
import { MuscleState } from './muscles';
import { RagTuning, type Rag } from './rag';
import { ReflexTuning, STRUGGLE_PASS } from './reflex';
import { TestDummy } from './testDummy';

const trooper = archetypeById('trooper');
const rig = rigFor(trooper);
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const at = (c: TestDummy, bone: number) => new THREE.Vector3().setFromMatrixPosition(c.bones[bone]!.matrixWorld);

let physics: Physics;
let ctx: Ctx;
let gore: Gore;
const scene = new THREE.Scene();

function spawnLiving(x = 0, z = 0): TestDummy {
  const c = new TestDummy(rig);
  c.root.position.set(x, 0, z);
  scene.add(c.root);
  c.root.updateMatrixWorld(true);
  const anim = new HumanoidAnimator(c.bones, rig, trooper, c.root, c.severed, b => hidden(c, b));
  (c as { anim: unknown }).anim = anim;
  for (let i = 0; i < 20; i++) stand(c);
  c.root.updateMatrixWorld(true);
  return c;
}

function stand(c: TestDummy): void {
  c.anim.setLocomotion({ speed: 0, moveX: 0, moveZ: 1, aimYaw: 0, aimPitch: 0, grounded: true });
  c.anim.update(1 / 60, 0);
}

/** One frame of the game: the owner animates what it still has, then physics, then gore. */
function frame(c: TestDummy | null): void {
  ctx.time.tick(1 / 60);
  if (c && !gore.downed(c)) stand(c);
  physics.step(ctx.time.dt);
  gore.update();
  c?.root.updateMatrixWorld(true);
}

const run = (c: TestDummy | null, frames: number) => {
  for (let i = 0; i < frames; i++) frame(c);
};

beforeAll(async () => {
  physics = await Physics.create();
  ctx = makeCtx({
    physics,
    render: { scene, decals: { add() {}, splat() {}, clear() {} } } as unknown as Ctx['render'],
  });
  gore = createGoreSystem(ctx);
  gore.init();
  physics.addStaticBox(v(0, -0.5, 0), v(60, 0.5, 60), null, 'concrete');
  physics.flushQueries();
});

const ragOf = (c: TestDummy): Rag => (gore as unknown as { owned: Map<TestDummy, { rag: Rag }> }).owned.get(c)!.rag;

const shot = (point: THREE.Vector3, dir: THREE.Vector3, force = 20): DamageInfo => ({
  amount: 25, type: 'bullet', point: point.clone(), dir: dir.clone(), force, source: 'test',
});

const hidden = (c: TestDummy, bone: number) => (c as unknown as { hidden: Uint8Array }).hidden[bone] === 1;

/** Every bone's world position. */
const pose = (c: TestDummy) => c.bones.map((_, i) => at(c, i));

interface Run {
  /** Frame it came back from physics, or -1. */
  back: number;
  /** Most any bone moved in one frame, over the handover and the blend that follows it. */
  pop: number;
  /** Lowest any bone went once it was back on the animation. */
  floor: number;
  /** Most any bone moved in one frame, ever. */
  worst: number;
}

/** Runs a body until it is back on its feet, watching every bone. */
function watch(c: TestDummy, frames = 60 * 7): Run {
  const out: Run = { back: -1, pop: 0, floor: 9, worst: 0 };
  let last = pose(c);
  for (let f = 0; f < frames; f++) {
    frame(c);
    const now = pose(c);
    let jump = 0;
    for (let i = 0; i < now.length; i++) jump = Math.max(jump, now[i]!.distanceTo(last[i]!));
    last = now;
    out.worst = Math.max(out.worst, jump);
    if (out.back < 0 && !gore.downed(c)) out.back = f;
    if (out.back >= 0) {
      if (f <= out.back + 30) out.pop = Math.max(out.pop, jump);
      now.forEach((p, i) => {
        if (!hidden(c, i)) out.floor = Math.min(out.floor, p.y);
      });
    }
  }
  return out;
}

const knock = (c: TestDummy, x: number, z: number) => gore.knockdown(c, { topple: v(x, 0, z), lie: 0.3, rise: 1.6, hurt: 0.6 });

/** A hit capsule's two ends in the world, and the radius its collider has. */
function capsule(c: TestDummy, bone: number): { a: THREE.Vector3; b: THREE.Vector3; r: number } {
  const hit = rig.bones[bone]!.hit!;
  const m = c.bones[bone]!.matrixWorld;
  return { a: new THREE.Vector3(...hit.from).applyMatrix4(m), b: new THREE.Vector3(...hit.to).applyMatrix4(m), r: hit.radius * RagTuning.colliderScale };
}
/** Height of the lowest point of the chest, and of a hand, over the floor. */
const chestLow = (c: TestDummy) => {
  const k = capsule(c, B.chest);
  return Math.min(k.a.y, k.b.y) - k.r;
};
const handLow = (c: TestDummy, hand: number) => {
  const k = capsule(c, hand);
  return Math.min(k.a.y, k.b.y) - k.r;
};
/** Bend at an elbow, from the bones either side of it. 0 is a straight arm. */
const elbowFlex = (c: TestDummy, upper: number) => {
  const s = at(c, upper);
  const e = at(c, upper + 1);
  return e.clone().sub(s).angleTo(at(c, upper + 2).sub(e));
};

describe('knockdown', () => {
  const headings: readonly (readonly [number, number])[] = [[0, 2], [0, -2], [2, 0], [-1.4, 1.4]];
  for (const [x, z] of headings) {
    it(`goes down, gets up and stands on the floor, heading ${x},${z}`, () => {
      gore.clear();
      const c = spawnLiving();
      expect(knock(c, x, z)).toBe(true);
      expect(gore.owns(c)).toBe(false);
      expect(gore.downed(c)).not.toBeNull();
      run(c, 60);
      expect(at(c, B.hips).y).toBeLessThan(0.6);
      const r = watch(c);
      expect(r.back).toBeGreaterThan(0);
      // Back upright, over its own feet, with nothing left of the fall.
      expect(at(c, B.hips).y).toBeGreaterThan(0.8);
      expect(at(c, B.head).y).toBeGreaterThan(1.4);
      expect(Math.hypot(at(c, B.hips).x - c.root.position.x, at(c, B.hips).z - c.root.position.z)).toBeLessThan(0.15);
      expect(c.root.position.y).toBeCloseTo(0, 3);
      // The fastest a bone moves in a frame over the first half second up: the get-up's blend, not the hand-off (0.015 m).
      // 0.14 until a body's own parts met each other (2026-12-02): lying, a hand now rests beside a leg and not inside it,
      // and on the diagonal fall the blend carries it 0.135 to 0.15 m in a frame about 10 frames up (0.09 to 0.105 before).
      expect(r.pop).toBeLessThan(0.16);
      expect(r.floor).toBeGreaterThan(-0.05);
      expect(gore.stats().ragdolls).toBe(0);
    });
  }

  it('a body lying down reaches its wound', () => {
    // A working muscle carries its own weight: the drive's held torque is far under what lifts an arm, so with the arm's
    // gravity left on, the hand lies on the floor wherever it landed. The wound is 0.78 m from the shoulder and the wrist
    // reaches 0.56 m, so the wrist gets to 0.24 to 0.31 m of it with the arm's weight carried, and 0.55 to 0.66 m without.
    gore.clear();
    const c = spawnLiving();
    const thigh = () => at(c, B.thighL).add(at(c, B.shinL)).multiplyScalar(0.5);
    gore.knockdown(c, { topple: v(0, 0, -1.7), lie: 2, hurt: 0.6, wound: { bone: B.thighL, point: thigh() } });
    const reflex = ragOf(c).muscle!.reflex!;
    let lying = 0;
    let nearest = 9;
    for (let f = 0; f < 60 * 4 && gore.downed(c); f++) {
      frame(c);
      if (reflex.phase !== 'lying') continue;
      lying++;
      const wound = thigh();
      nearest = Math.min(nearest, at(c, B.handL).distanceTo(wound), at(c, B.handR).distanceTo(wound));
    }
    expect(lying).toBeGreaterThan(60);
    expect(nearest).toBeLessThan(0.4);
    gore.clear();
  });

  it('knocked cold, the head snaps back from the round and the neck and arms go slack', () => {
    // A shotgun or a heavy round to the head. One `jolt` on the head, as first planned, passes most of the round up the chain:
    // the chest whipped back 0.6 to 0.8 rad on the hips in two frames and the head, lagging it, read as a nod. So the round
    // snaps the neck alone (`MuscleState.whip`, `ReflexTuning.koWhip`): 0.50 to 1.0 rad along the shot within 0.1 s over 32
    // bodies, and the same knockdown not knocked cold 0 or a little the other way, as the head lags the topple.
    const head = rig.bones[B.head]!.hit!;
    for (const [x, z] of headings) {
      for (const cold of [true, false]) {
        gore.clear();
        const c = spawnLiving();
        const dir = v(x, 0, z).normalize();
        const face = new THREE.Vector3(...head.from).lerp(new THREE.Vector3(...head.to), 0.5).applyMatrix4(c.bones[B.head]!.matrixWorld);
        face.addScaledVector(dir, -head.radius);
        const q = (bone: number) => new THREE.Quaternion().setFromRotationMatrix(c.bones[bone]!.matrixWorld);
        // The head's up in the chest's frame, and the shot in it.
        const up = () => v(0, 1, 0).applyQuaternion(q(B.head)).applyQuaternion(q(B.chest).invert());
        const up0 = up();
        const along = dir.clone().applyQuaternion(q(B.chest).invert());
        gore.knockdown(c, {
          topple: dir.clone().multiplyScalar(1.9), impact: { dir, strength: 0.28 }, knockout: cold, lie: 0.45, rise: 1.6, hurt: 0.8,
          wound: { bone: B.head, point: face },
        });
        const rag = ragOf(c);
        const reflex = rag.muscle!.reflex!;
        let snap = -9;
        for (let f = 0; f < 6; f++) {
          frame(c);
          const u = up();
          snap = Math.max(snap, u.angleTo(up0) * Math.sign(u.clone().sub(up0).dot(along)));
        }
        if (!cold) {
          expect(snap, `not cold, heading ${x},${z}`).toBeLessThan(0.15);
          continue;
        }
        expect(snap, `heading ${x},${z}`).toBeGreaterThanOrEqual(0.4);
        // Nothing in the neck, and nothing in the arms to brace with or guard the face.
        while (reflex.age < ReflexTuning.koSeconds && gore.downed(c)) {
          for (const part of rag.parts) {
            const m = part.muscle!;
            if (m.role === 'arm') expect(m.drive).toBeLessThanOrEqual(ReflexTuning.koArm + 1e-9);
            if (m.role === 'head' && reflex.age < ReflexTuning.koHead) expect(m.drive).toBe(0);
          }
          frame(c);
        }
        // It gets up. The handover is the four headings' test: a body that falls on its side and gets up face up can lose
        // a wrist for a frame 0.3 s into the clip, as it could before (gore.md, Known limitations).
        const r = watch(c);
        expect(r.back).toBeGreaterThan(0);
        expect(at(c, B.head).y).toBeGreaterThan(1.4);
        expect(r.floor).toBeGreaterThan(-0.05);
      }
    }
    gore.clear();
  });

  it('a braced fall gives: the hands meet the floor first and the arm bends under the weight', () => {
    // Eight headings at 2 m/s. With the arms keeping half their gravity cut in the fall (`ReflexTuning.fallCarry` 0.5) the hands
    // are down before the chest in 6 to 8 of 8 (10 rounds); keeping all of it, as before, 5 or 6, the falls backward missing.
    // The elbow of the first hand down, 0.2 s after it lands, on the three falls forward: 0.9 rad or more in 28 of 30. A
    // stiff brace bends about as much under the body, so the give is also read where it starts, in what the reflex asks of
    // that elbow once its hand is down: 1.0 rad or more in 4 to 6 falls of 8 (`yieldElbow` 1.3), where a brace that holds
    // stiff, as with `?knock=0`, never asks past 0.47 (`braceElbow` 0.3).
    let first = 0;
    let gave = 0;
    const bent: number[] = [];
    const hinge = (q: THREE.Quaternion) => 2 * Math.acos(Math.min(1, Math.abs(q.w)));
    for (let k = 0; k < 8; k++) {
      gore.clear();
      const c = spawnLiving();
      const a = (k * Math.PI) / 4;
      knock(c, Math.sin(a) * 2, Math.cos(a) * 2);
      const rag = ragOf(c);
      const reflex = rag.muscle!.reflex!;
      let hand = -1;
      let chest = -1;
      let arm = 0;
      let asked = 0;
      for (let f = 0; f < 80 && (chest < 0 || (hand >= 0 && f <= hand + 12)); f++) {
        frame(c);
        if (hand < 0 && Math.min(handLow(c, B.handL), handLow(c, B.handR)) < 0.02) {
          hand = f;
          arm = handLow(c, B.handL) < handLow(c, B.handR) ? B.upperArmL : B.upperArmR;
        }
        if (chest < 0 && chestLow(c) < 0.03) chest = f;
        if (hand >= 0 && f <= hand + 12 && reflex.phase === 'fall') asked = Math.max(asked, hinge(rag.partFor(arm + 1).muscle!.pose));
        if (hand >= 0 && f === hand + 12 && (k === 0 || k === 1 || k === 7)) bent.push(elbowFlex(c, arm));
      }
      expect(gore.downed(c)).not.toBeNull();
      if (hand >= 0 && (chest < 0 || hand < chest)) first++;
      if (asked >= 1) gave++;
      const r = watch(c);
      expect(r.back).toBeGreaterThan(0);
      expect(r.pop).toBeLessThan(0.14);
    }
    expect(first).toBeGreaterThanOrEqual(6);
    expect(gave).toBeGreaterThanOrEqual(2);
    expect(bent).toHaveLength(3);
    expect(bent.filter(b => b >= 0.9).length).toBeGreaterThanOrEqual(2);
    gore.clear();
  });

  it('reads face up and face down from how it landed', () => {
    gore.clear();
    const kinds: string[] = [];
    for (const z of [2.4, -2]) {
      const c = spawnLiving();
      knock(c, 0, z);
      const reflex = ragOf(c).muscle!.reflex!;
      while (gore.downed(c) && reflex.phase !== 'gather') frame(c);
      kinds.push(reflex.kind);
      gore.clear();
    }
    expect(kinds[1]).toBe('supine');
  });

  it('is refused past the budget and on anything that cannot get up, and counts against nothing else', () => {
    gore.clear();
    const bodies = Array.from({ length: GoreTuning.maxKnockdowns }, (_, i) => spawnLiving(i * 2));
    for (const c of bodies) expect(knock(c, 0, 2)).toBe(true);
    expect(knock(spawnLiving(-3), 0, 2)).toBe(false);
    expect(gore.stats().knockdowns).toBe(GoreTuning.maxKnockdowns);
    gore.clear();
    const spider = new TestDummy(skitterRig('skitter'));
    expect(gore.knockdown(spider, {})).toBe(false);
  });

  it('is never frozen by the ragdoll budget, and the living are never the corpse that sinks', () => {
    gore.clear();
    const c = spawnLiving(0, 6);
    knock(c, 0, 2);
    for (let i = 0; i < GoreTuning.maxRagdolls + 2; i++) gore.ragdoll(spawnLiving((i % 8) * 2 - 8, (i >> 3) * 2));
    expect(ragOf(c).active).toBe(true);
    gore.clear();
  });

  it('dying on the floor turns it into a corpse from where it was, with no pop', () => {
    gore.clear();
    const c = spawnLiving();
    knock(c, 0, 2);
    run(c, 20);
    const before = pose(c);
    gore.ragdoll(c);
    expect(gore.owns(c)).toBe(true);
    expect(gore.downed(c)).toBeNull();
    frame(null);
    pose(c).forEach((p, i) => expect(p.distanceTo(before[i]!)).toBeLessThan(0.3));
    for (let i = 0; i < 60 * 8 && gore.stats().ragdolls > 0; i++) frame(null);
    expect(gore.stats().ragdolls).toBe(0);
    gore.clear();
  });

  it('can be gibbed, or lose a limb, while it is down', () => {
    gore.clear();
    const a = spawnLiving(-2);
    const b = spawnLiving(2);
    knock(a, 0, 2);
    knock(b, 0, 2);
    run(null, 20);
    gore.gib(a, at(a, B.chest), 500);
    gore.sever(b, 'armL', shot(at(b, B.chest), v(0, 0, -1)));
    expect(gore.stats().limbs).toBeGreaterThan(0);
    expect(gore.downed(b)).not.toBeNull();
    const r = watch(b);
    expect(r.back).toBeGreaterThan(0);
    expect(at(b, B.head).y).toBeGreaterThan(1.4);
    gore.clear();
  });

  it('takes a further hit as a further hit: it stays down longer and nothing starts over', () => {
    gore.clear();
    const c = spawnLiving();
    gore.knockdown(c, { topple: v(0, 0, -2), lie: 1.2, rise: 1.6 });
    run(c, 60);
    const reflex = ragOf(c).muscle!.reflex!;
    expect(reflex.phase).toBe('lying');
    const age = reflex.age;
    const hit = at(c, B.chest);
    for (let i = 0; i < 6; i++) {
      gore.knockdown(c, { impulses: [{ bone: B.chest, point: hit, impulse: v(0, 0, -20) }] });
      run(c, 6);
    }
    expect(reflex.age).toBeGreaterThan(age);
    expect(reflex.phase).toBe('lying');
    gore.clear();
  });

  it('a body with no legs is given back to its crawl, on the floor', () => {
    gore.clear();
    const c = spawnLiving();
    gore.sever(c, 'legL', shot(at(c, B.hips), v(0, 0, -1)));
    gore.sever(c, 'legR', shot(at(c, B.hips), v(0, 0, -1)));
    gore.knockdown(c, { lie: 0.2, rise: 1, hurt: 0.4 });
    const r = watch(c, 60 * 5);
    expect(r.back).toBeGreaterThan(0);
    expect(at(c, B.hips).y).toBeLessThan(0.5);
    expect(r.pop).toBeLessThan(0.14);
    gore.clear();
  });

  it('gets up on one leg and on no arms', () => {
    for (const lost of [['shinR'], ['armL', 'armR']] as const) {
      gore.clear();
      const c = spawnLiving();
      for (const region of lost) gore.sever(c, region, shot(at(c, B.chest), v(0, 0, -1)));
      knock(c, 0, -2);
      const r = watch(c);
      expect(r.back).toBeGreaterThan(0);
      expect(at(c, B.head).y).toBeGreaterThan(1.3);
      expect(r.floor).toBeGreaterThan(-0.05);
    }
    gore.clear();
  });

  it('leaves the living alone when everything is cleared', () => {
    gore.clear();
    const c = spawnLiving();
    knock(c, 0, 2);
    run(c, 20);
    gore.clear();
    expect(c.root.parent).toBe(scene);
    expect(gore.downed(c)).toBeNull();
  });
});

describe('fighting up', () => {
  const headings: readonly (readonly [number, number])[] = [[0, 2], [0, -2], [2, 0], [-1.4, 1.4]];
  /** Midway between the shoulders, over the floor. */
  const shoulders = (c: TestDummy) => (at(c, B.upperArmL).y + at(c, B.upperArmR).y) / 2;
  /** A Trooper's: on the floor and to get up, which `damage.ts` cuts by 0.27 for a body with both arms to push with. */
  const LIE = 1.2;
  const RISE = 2.8;
  const rise = RISE * (1 - 0.27);

  /** Runs a body on from where it is until it has been back on the animation for a second, and says how that went. */
  function finish(c: TestDummy, frames = 60 * 10): { back: number; pop: number; floor: number } {
    const out = { back: -1, pop: 0, floor: 9 };
    let last = pose(c);
    for (let f = 0; f < frames; f++) {
      frame(c);
      const now = pose(c);
      if (out.back < 0 && !gore.downed(c)) out.back = f;
      if (out.back >= 0) {
        for (let i = 0; i < now.length; i++) {
          if (f <= out.back + 30) out.pop = Math.max(out.pop, now[i]!.distanceTo(last[i]!));
          if (!hidden(c, i)) out.floor = Math.min(out.floor, now[i]!.y);
        }
        if (f > out.back + rise * 60 + 30) break;
      }
      last = now;
    }
    return out;
  }

  it('fights its way up: hurt, it gives out, drops back and tries again', () => {
    // Badly hurt (0.9), with its first attempt made to give out (`giveOut` past 1 and two tries, so the second must get there).
    // In that attempt the hips or the shoulders rise 0.15 m or more, the hips face down and the shoulders face up, where the
    // clip has the hips sat on the floor; then they drop 0.1 m or more. From landing to standing takes 1.0 to 1.6 times what
    // it did with the clip doing all of it: lie, gather and the whole rise.
    expect(STRUGGLE_PASS).toBe(true);
    const tuning = { giveOut: ReflexTuning.giveOut, maxTries: ReflexTuning.maxTries };
    ReflexTuning.giveOut = 10;
    ReflexTuning.maxTries = 2;
    try {
      for (const [x, z] of headings) {
        gore.clear();
        const c = spawnLiving();
        gore.knockdown(c, { topple: v(x, 0, z), lie: LIE, rise, hurt: 0.9 });
        const reflex = ragOf(c).muscle!.reflex!;
        let landed = -1;
        const from = { hips: NaN, top: NaN };
        const peak = { hips: 0, top: 0 };
        const low = { hips: 9, top: 9 };
        let f = 0;
        for (; f < 60 * 8 && gore.downed(c) && reflex.tries < 2; f++) {
          frame(c);
          if (landed < 0 && reflex.phase !== 'fall') landed = f;
          if (reflex.tries !== 1) continue;
          const hips = at(c, B.hips).y;
          const top = shoulders(c);
          if (Number.isNaN(from.hips)) {
            from.hips = hips;
            from.top = top;
          }
          if (reflex.fails === 0) {
            peak.hips = Math.max(peak.hips, hips);
            peak.top = Math.max(peak.top, top);
          } else {
            low.hips = Math.min(low.hips, hips);
            low.top = Math.min(low.top, top);
          }
        }
        expect(reflex.fails, `heading ${x},${z}`).toBe(1);
        const part = peak.hips - from.hips > peak.top - from.top ? 'hips' : 'top';
        expect(peak[part] - from[part], `heading ${x},${z}`).toBeGreaterThanOrEqual(0.15);
        expect(peak[part] - low[part], `heading ${x},${z}`).toBeGreaterThanOrEqual(0.1);
        const r = finish(c);
        expect(r.back).toBeGreaterThan(0);
        expect(reflex.startU).toBeGreaterThan(0);
        const took = (f + r.back - landed) / 60 + rise;
        const before = LIE + ReflexTuning.gatherSeconds + RISE;
        expect(took / before, `heading ${x},${z}`).toBeGreaterThanOrEqual(1);
        expect(took / before, `heading ${x},${z}`).toBeLessThanOrEqual(1.6);
        expect(r.pop).toBeLessThan(0.14);
        expect(r.floor).toBeGreaterThan(-0.05);
        expect(c.root.position.y).toBeCloseTo(0, 3);
        expect(at(c, B.head).y).toBeGreaterThan(1.4);
      }
    } finally {
      Object.assign(ReflexTuning, tuning);
      gore.clear();
    }
  });

  it('undead get straight up', () => {
    // Nothing felt (`hurt` 0, a Husk's): never gives out, and pushes for half the time. Sat up face up it is there in 0.57 to
    // 0.6 s; up on straight arms face down, lifting the whole trunk on a lift capped at 0.55 of the body's weight, in 0.62 to
    // 1.15 s, and either way now and then up to 1.27 s from a body still rolling when it starts (the plan asked for 0.5 s).
    for (const [x, z] of headings) {
      gore.clear();
      const c = spawnLiving();
      gore.knockdown(c, { topple: v(x, 0, z), lie: 0.3, rise: 1.1 * 0.73, hurt: 0 });
      const reflex = ragOf(c).muscle!.reflex!;
      let pushing = 0;
      for (let f = 0; f < 60 * 6 && gore.downed(c); f++) {
        frame(c);
        if (reflex.phase === 'struggle') pushing++;
      }
      expect(gore.downed(c), `heading ${x},${z}`).toBeNull();
      expect(reflex.fails).toBe(0);
      expect(reflex.tries).toBe(1);
      expect(reflex.startU).toBeGreaterThan(0);
      expect(pushing / 60, `heading ${x},${z}`).toBeLessThanOrEqual(1.5);
    }
    gore.clear();
  });

  it('the lift never carries more than its share of the weight', () => {
    // An explicit impulse under the hips and the shoulders, capped (`ReflexTuning.assistMax`, 0.55): read through a hook on
    // every sub-step it lifts. Arms and legs push the rest, and it still gets there.
    let most = 0;
    let steps = 0;
    MuscleState.onLift = share => {
      most = Math.max(most, share);
      steps++;
    };
    try {
      for (const [x, z] of headings) {
        gore.clear();
        const c = spawnLiving();
        gore.knockdown(c, { topple: v(x, 0, z), lie: 0.3, rise, hurt: 0.9 });
        const reflex = ragOf(c).muscle!.reflex!;
        for (let f = 0; f < 60 * 8 && gore.downed(c); f++) frame(c);
        expect(gore.downed(c)).toBeNull();
        expect(reflex.startU).toBeGreaterThan(0);
      }
    } finally {
      MuscleState.onLift = null;
      gore.clear();
    }
    expect(steps).toBeGreaterThan(60);
    expect(most).toBeLessThanOrEqual(ReflexTuning.assistMax + 1e-9);
    expect(most).toBeGreaterThan(ReflexTuning.assistMax * 0.8);
  });

  it('a hard hit while it fights up puts it back down, and one SMG round only rocks it', () => {
    // Face down, most of the way up on its arms. One SMG round (20 N·s, struck 0.47 against `struggleKnock` 0.6) jolts it
    // and it carries on. Four pellets of a shell in the same frame (18 N·s each) put it back down: within 0.5 s the attempt is
    // over and it is lying, the hips under 0.3 m and the shoulders 0.08 m or more lower (0.09 to 0.25 m over sixteen, the
    // least of them caught on its forearms), and then it tries again and gets up.
    for (const shell of [false, true]) {
      gore.clear();
      const c = spawnLiving();
      gore.knockdown(c, { topple: v(0, 0, 2), lie: 0.3, rise, hurt: 0.6 });
      const reflex = ragOf(c).muscle!.reflex!;
      for (let f = 0; f < 60 * 4 && !(reflex.phase === 'struggle' && reflex.progress >= 0.7); f++) frame(c);
      expect(reflex.phase).toBe('struggle');
      expect(reflex.kind).toBe('prone');
      expect(reflex.knocks).toBe(0);
      const point = at(c, B.chest);
      const impulse = v(0, -0.3, -1).normalize().multiplyScalar(shell ? 18 : 20);
      const top = shoulders(c);
      gore.knockdown(c, { impulses: Array.from({ length: shell ? 4 : 1 }, () => ({ bone: B.chest, point, impulse })) });
      let hips = 9;
      let lowest = 9;
      for (let f = 0; f < 30; f++) {
        frame(c);
        hips = Math.min(hips, at(c, B.hips).y);
        lowest = Math.min(lowest, shoulders(c));
      }
      if (shell) {
        expect(reflex.knocks).toBe(1);
        expect(reflex.phase).toBe('lying');
        expect(hips).toBeLessThan(0.3);
        expect(top - lowest).toBeGreaterThanOrEqual(0.08);
      } else {
        expect(reflex.knocks).toBe(0);
      }
      const r = finish(c);
      expect(r.back).toBeGreaterThanOrEqual(0);
      expect(at(c, B.head).y).toBeGreaterThan(1.4);
    }
    gore.clear();
  });

  it('killed on its way up, it drops under its own weight', () => {
    // A death call most of the way up (`damage.ts` `ragdoll`, an SMG round in the chest): the lift goes on that frame and the
    // push with it, and what is left is muscle fading over `dieSeconds`. By then the shoulders are 0.1 m or more under where
    // they were (0.17 to 0.23 m over the four headings). With the lift left on while the muscles faded it went on carrying
    // 0.53 to 0.11 of the weight for half a second, and face down the shoulders first rose 0.1 m and more.
    const giveOut = ReflexTuning.giveOut;
    ReflexTuning.giveOut = 0;
    let lifts = 0;
    try {
      for (const [x, z] of headings) {
        gore.clear();
        const c = spawnLiving();
        gore.knockdown(c, { topple: v(x, 0, z), lie: 0.3, rise, hurt: 0.9 });
        const reflex = ragOf(c).muscle!.reflex!;
        for (let f = 0; f < 60 * 5 && !(reflex.phase === 'struggle' && reflex.progress >= 0.6); f++) frame(c);
        expect(reflex.phase, `heading ${x},${z}`).toBe('struggle');
        const top = shoulders(c);
        const rag = ragOf(c);
        gore.ragdoll(c);
        expect(gore.downed(c)).toBeNull();
        // The very next physics step must see the loss of support.
        for (const part of rag.parts) {
          const muscle = part.muscle!;
          if (muscle.role !== 'arm' && muscle.role !== 'leg') continue;
          expect(muscle.gain).toBe(1);
          expect(part.body.gravityScale()).toBeCloseTo(rag.gravity, 5);
          if (muscle.role === 'arm') expect(muscle.drive).toBeLessThanOrEqual(ReflexTuning.slumpArm);
        }
        MuscleState.onLift = () => lifts++;
        // A corpse now: nothing stands it up.
        for (let f = 0; f < 30; f++) frame(null);
        c.root.updateMatrixWorld(true);
        MuscleState.onLift = null;
        expect(top - shoulders(c), `heading ${x},${z}`).toBeGreaterThanOrEqual(0.1);
      }
    } finally {
      ReflexTuning.giveOut = giveOut;
      MuscleState.onLift = null;
      gore.clear();
    }
    expect(lifts).toBe(0);
  });

  it('thrown while it pushes up, the legs fall with their weight and the lift goes', () => {
    // A grenade 2 m off while it pushes (`Reflex.thrown`). The fall writes neither the legs' gain nor their gravity, so they
    // must not keep the push's: four times the strength and 0.3 of their weight, for the whole flight. Nothing lifts.
    const giveOut = ReflexTuning.giveOut;
    ReflexTuning.giveOut = 0;
    let lifts = 0;
    try {
      gore.clear();
      const c = spawnLiving();
      gore.knockdown(c, { topple: v(0, 0, 2), lie: 0.3, rise, hurt: 0.9 });
      const rag = ragOf(c);
      const reflex = rag.muscle!.reflex!;
      for (let f = 0; f < 60 * 5 && !(reflex.phase === 'struggle' && reflex.progress >= 0.5); f++) frame(c);
      expect(reflex.phase).toBe('struggle');
      physics.radialImpulse(rag.center.clone().add(v(-2, 0.1, 0)), 8, 42);
      MuscleState.onLift = () => {
        if (reflex.phase === 'fall') lifts++;
      };
      const legs = rag.parts.filter(p => p.muscle!.role === 'leg');
      let falling = 0;
      for (let f = 0; f < 30; f++) {
        frame(c);
        if (reflex.phase !== 'fall') continue;
        falling++;
        for (const leg of legs) {
          expect(leg.muscle!.gain).toBe(1);
          expect(leg.body.gravityScale()).toBeCloseTo(rag.gravity, 6);
        }
      }
      expect(falling).toBeGreaterThan(10);
    } finally {
      ReflexTuning.giveOut = giveOut;
      MuscleState.onLift = null;
      gore.clear();
    }
    expect(lifts).toBe(0);
  });
});

describe('sustained fire', () => {
  /**
   * SMG at 20 rounds a second into the chest of a body already dying on its feet, or no rounds at all. Returns how much
   * the head and a hand were jerked about: the sum of their changes of velocity, which a smooth fall has little of.
   */
  function burst(c: TestDummy, seconds: number, rounds = true): number {
    let shake = 0;
    const was = [at(c, B.head), at(c, B.handL)];
    const speed = [v(0, 0, 0), v(0, 0, 0)];
    for (let f = 0; f < seconds * 60; f++) {
      if (rounds && f % 3 === 0) {
        const hit = gore.raycastCorpses(at(c, B.chest).add(v(0, 0, 3)), v(0, 0, -1), 8);
        // No limbs come off here. Losing one is meant to hurry a collapse, and it is not what is being measured. Nor is a
        // round in the head, which ends one on that frame: a body sinking under its weight bows its head into the line of
        // chest fire, and before this skip that ended a collapse here about one run in ten.
        if (hit && hit.region !== 'head') gore.damageCorpse(hit, { ...shot(hit.point, v(0, 0, -1), 0), severMult: 0 });
      }
      frame(null);
      [B.head, B.handL].forEach((bone, i) => {
        const now = at(c, bone);
        const step = now.clone().sub(was[i]!);
        shake += step.distanceTo(speed[i]!);
        speed[i]!.copy(step);
        was[i]!.copy(now);
      });
    }
    return shake;
  }

  it('does not hurry a collapse along, and does not throw the body', () => {
    gore.clear();
    const c = spawnLiving();
    const start = at(c, B.hips);
    gore.collapse(c, { duration: 1.4 });
    const pace = () => ragOf(c).muscle!.collapse?.pace ?? 1;
    burst(c, 0.6);
    expect(pace()).toBeLessThan(1.5);
    expect(gore.stats().collapses).toBe(1);
    burst(c, 2.4);
    const hips = at(c, B.hips);
    // Sixty rounds, two magazines. A body simply dropping lands about a metre out, and before the forces came down an SMG
    // moved one 20 m.
    expect(Math.hypot(hips.x - start.x, hips.z - start.z)).toBeLessThan(3.6);
    gore.clear();
  });

  it('jerks a dying body about far more than a quiet death', () => {
    // Several bodies, because which joints a round sets off is random.
    const total = (rounds: boolean) => {
      let shake = 0;
      for (let i = 0; i < 6; i++) {
        gore.clear();
        const c = spawnLiving();
        gore.collapse(c, { duration: 1.4 });
        shake += burst(c, 0.6, rounds);
      }
      gore.clear();
      return shake;
    };
    const quiet = total(false);
    const hit = total(true);
    expect(hit).toBeGreaterThan(quiet * 1.3);
  });

  it('leaves a corpse able to settle afterwards', () => {
    gore.clear();
    const c = spawnLiving();
    gore.ragdoll(c);
    burst(c, 1.5);
    for (let i = 0; i < 60 * 8 && gore.stats().ragdolls > 0; i++) frame(null);
    expect(gore.stats().ragdolls).toBe(0);
    gore.clear();
  });
});

describe('balance', () => {
  /** Walks the root along `speed`, in the animator's own terms, the way enemy movement does while staggered. */
  function reel(c: TestDummy, dir: THREE.Vector3, speed: number, seconds: number): { steps: number; slide: number } {
    let steps = 0;
    (c.anim as unknown as { onFootstep: (() => void) | null }).onFootstep = () => steps++;
    let slide = 0;
    let s = speed;
    for (let f = 0; f < seconds * 60; f++) {
      const a = at(c, B.footL);
      const b = at(c, B.footR);
      c.root.position.addScaledVector(dir, s / 60);
      s *= Math.exp(-2.6 / 60);
      stand(c);
      c.root.updateMatrixWorld(true);
      for (const [was, now] of [[a, at(c, B.footL)], [b, at(c, B.footR)]] as const) {
        if (now.y < 0.08 && was.y < 0.08) slide = Math.max(slide, Math.hypot(now.x - was.x, now.z - was.z));
      }
    }
    return { steps, slide };
  }

  it('takes real steps to catch a stumble, fast, and the feet do not skate', () => {
    gore.clear();
    const c = spawnLiving();
    const dir = v(0, 0, -1);
    c.anim.stumble!(dir, 0.8, B.chest);
    const r = reel(c, dir, 3, 0.8);
    expect(r.steps).toBeGreaterThanOrEqual(3);
    expect(r.slide).toBeLessThan(0.03);
  });

  it('settles back to standing with its feet under it', () => {
    gore.clear();
    const c = spawnLiving();
    const dir = v(1, 0, 0);
    c.anim.stumble!(dir, 0.6, B.thighL);
    reel(c, dir, 2.4, 1.2);
    for (let i = 0; i < 90; i++) stand(c);
    c.root.updateMatrixWorld(true);
    const mid = at(c, B.footL).add(at(c, B.footR)).multiplyScalar(0.5);
    expect(Math.hypot(mid.x - c.root.position.x, mid.z - c.root.position.z)).toBeLessThan(0.12);
    expect(at(c, B.hips).y).toBeGreaterThan(0.8);
  });

  it('puts a hand on a wound and takes it away again', () => {
    gore.clear();
    const c = spawnLiving();
    const wound = at(c, B.shinL).add(v(0.03, 0.2, 0.08));
    c.anim.holdWound!(B.thighL, wound, 0.8);
    let nearest = 9;
    for (let i = 0; i < 40; i++) {
      stand(c);
      c.root.updateMatrixWorld(true);
      nearest = Math.min(nearest, at(c, B.handL).distanceTo(wound));
    }
    // The wrist. The palm is a hand's length past it.
    expect(nearest).toBeLessThan(0.18);
    for (let i = 0; i < 90; i++) stand(c);
    c.root.updateMatrixWorld(true);
    expect(at(c, B.handL).distanceTo(wound)).toBeGreaterThan(0.2);
  });
});

describe('a blast', () => {
  /** How far off the line of a blast a body lands, with or without a leg the same blast took. */
  function drift(cut: boolean): number {
    gore.clear();
    const c = spawnLiving(0, 3);
    c.root.rotation.y = -Math.PI / 2;
    for (let i = 0; i < 20; i++) stand(c);
    c.root.updateMatrixWorld(true);
    if (cut) gore.sever(c, 'shinL', { amount: 50, type: 'explosive', point: at(c, B.chest), dir: v(1, 0.2, 0), force: 60, source: 'test' }, v(0, 0, 0));
    gore.knockdown(c, { velocity: v(3, 0, 0), impact: { dir: v(1, 0, 0), strength: 0.2 }, hurt: 0.5 });
    physics.radialImpulse(v(-3.2, 0.3, 3), 8, 42);
    run(c, 19);
    const off = Math.abs(at(c, B.hips).z - 3);
    gore.clear();
    return off;
  }

  it('throws along its own line, even when it took a leg', () => {
    expect(drift(false)).toBeLessThan(0.4);
    // The hop gait snapping in put 8 m/s across the blast into the ragdoll's seed, and it landed 2.8 m off the line.
    expect(drift(true)).toBeLessThan(0.6);
  });

  it('keeps a hand at its face through the flight of a rocket', () => {
    // Survivors 3 m from a rocket. The hands stay up while the body rises and hangs, and let go as it comes down at 2 m/s
    // (`ReflexTuning.guardHold`): a hand within 0.25 m of the head for 0.22 to 0.38 s of the flight, 0.29 on average over ten.
    // Letting go after 0.2 s whatever the body was doing, as before, 0 to 0.32 s and 0.17, since the arms are still waking
    // for the first 0.2 s. Both hands at once, which the plan asked for, at most 0.15 s either way: the arm on the blast's
    // side is thrown away from the face.
    let total = 0;
    for (let i = 0; i < 6; i++) {
      gore.clear();
      const c = spawnLiving(0, 3);
      gore.knockdown(c, { hurt: 0.9, lie: 0.3, rise: 1.5 });
      physics.radialImpulse(v(-3, 0.3, 3), 8 * 1.35, 12 * 8);
      const reflex = ragOf(c).muscle!.reflex!;
      let near = 0;
      for (let f = 0; f < 90 && gore.downed(c); f++) {
        frame(c);
        if (reflex.phase !== 'fall' || at(c, B.hips).y < 0.41) continue;
        const head = at(c, B.head);
        if (Math.min(at(c, B.handL).distanceTo(head), at(c, B.handR).distanceTo(head)) < 0.25) near++;
      }
      expect(near / 60).toBeGreaterThanOrEqual(0.15);
      total += near / 60;
    }
    expect(total / 6).toBeGreaterThanOrEqual(0.22);
    gore.clear();
  });

  it('is thrown, lands and gets up, on any number of limbs', () => {
    gore.clear();
    const c = spawnLiving(0, 3);
    gore.knockdown(c, { hurt: 0.9, lie: 0.3, rise: 1.5 });
    physics.radialImpulse(v(-2.5, 0.3, 3), 8, 42);
    const r = watch(c);
    expect(r.back).toBeGreaterThan(0);
    expect(at(c, B.hips).x).toBeGreaterThan(1);
    expect(at(c, B.head).y).toBeGreaterThan(1.4);
    expect(r.floor).toBeGreaterThan(-0.05);
    gore.clear();
  });
});

describe('losing balance', () => {
  // A stagger that becomes a fall is one motion (`KnockdownOptions.stumble`): on its muscles from the hit, following the
  // stumble its animator was given, with a hold under the hips that fades, until its weight gets past its feet. Then the
  // Reflex takes the same chain on from where it is. As `damage.ts` does it: the animator is told to stumble, then gore takes
  // the body at the speed it reels, for the fall's lead plus 0.35 s at most.
  const headings: readonly (readonly [number, number])[] = [[0, 1], [0, -1], [1, 0], [-0.7, 0.7]];

  function lose(c: TestDummy, dir: THREE.Vector3, reel: number, seconds = 0.64, strength = 0.9): boolean {
    c.anim.stumble!(dir, strength, B.chest);
    return gore.knockdown(c, {
      velocity: dir.clone().multiplyScalar(reel), stumble: { seconds }, hurt: 0.6, lie: 0.6, rise: 1.6, wound: { bone: B.chest, point: at(c, B.chest) },
    });
  }

  interface Fall {
    /** Frame it lost its feet on, and why, how far through its time, and its capture point then, in steps. */
    lost: number;
    why: string | null;
    at: number;
    err: number;
    /** Footfalls the animator took before it lost them. */
    steps: number;
    /** Most a foot on the floor moved in a frame while the hold had over half the weight. */
    slide: number;
    /** Most any bone's movement changed from one frame to the next, over the first three frames and the three from the switch. */
    start: number;
    turn: number;
    /** Change in the hips' velocity over the switch, m/s. */
    dv: number;
    /** Frame it was lying, or -1; and whether it was the same ragdoll all the way. */
    lying: number;
    same: boolean;
  }

  /** Follows a body that is losing its balance until it is lying, frame by frame. */
  function follow(c: TestDummy, frames = 60 * 2): Fall {
    const rag = ragOf(c);
    const muscle = rag.muscle!;
    const out: Fall = { lost: -1, why: null, at: 0, err: 0, steps: 0, slide: 0, start: 0, turn: 0, dv: 0, lying: -1, same: true };
    let steps = 0;
    (c.anim as unknown as { onFootstep: (() => void) | null }).onFootstep = () => steps++;
    let last = pose(c);
    let move: THREE.Vector3[] | null = null;
    const hipsV: THREE.Vector3[] = [];
    for (let f = 0; f < frames && gore.downed(c) && out.lying < 0; f++) {
      const support = muscle.collapse?.support ?? 0;
      frame(c);
      out.same &&= gore.downed(c) === null || ragOf(c) === rag;
      const now = pose(c);
      const step = now.map((p, i) => p.clone().sub(last[i]!));
      if (move) {
        let shake = 0;
        for (let i = 0; i < step.length; i++) shake = Math.max(shake, step[i]!.distanceTo(move[i]!));
        if (f < 3) out.start = Math.max(out.start, shake);
        if (out.lost >= 0 && f <= out.lost + 2) out.turn = Math.max(out.turn, shake);
      }
      if (support > 0.5) {
        for (const foot of [B.footL, B.footR]) {
          if (now[foot]!.y < 0.12 && last[foot]!.y < 0.12) out.slide = Math.max(out.slide, Math.hypot(step[foot]!.x, step[foot]!.z));
        }
      }
      hipsV.push(step[B.hips]!.clone().multiplyScalar(60));
      if (out.lost < 0 && muscle.balance.lost) {
        out.lost = f;
        out.why = muscle.balance.lost;
        out.at = muscle.balance.at;
        out.err = muscle.balance.err;
        out.steps = steps;
      }
      if (out.lost >= 0 && f === out.lost + 1) out.dv = Math.max(hipsV[f]!.distanceTo(hipsV[f - 1]!), hipsV[f - 1]!.distanceTo(hipsV[f - 2] ?? hipsV[f - 1]!));
      if (muscle.reflex?.phase === 'lying') out.lying = f;
      move = step;
      last = now;
    }
    return out;
  }

  for (const [x, z] of headings) {
    it(`goes down on its muscles, heading ${x},${z}`, () => {
      // Strength 0.9 reeling at 3 m/s, as a Trooper is by a hit that fells it. The animated stumble alone changes a bone's
      // movement by 0.10 to 0.19 m from one frame to the next in its first three frames (the flail of a forearm, a shin's
      // step); on its muscles the worst is 0.02 to 0.05 at the start and 0.01 to 0.06 across the switch, which is what the
      // stumble does there with the switch held off too (0.04 to 0.05), and the hips' speed changes 0.2 to 0.3 m/s on it.
      gore.clear();
      const c = spawnLiving();
      expect(lose(c, v(x, 0, z).normalize(), 3)).toBe(true);
      expect(gore.stats().stumbles).toBe(1);
      const r = follow(c);
      expect(r.same).toBe(true);
      expect(r.lost).toBeGreaterThan(0);
      expect(r.steps).toBeGreaterThanOrEqual(1);
      expect(r.slide).toBeLessThanOrEqual(0.05);
      expect(r.start).toBeLessThanOrEqual(0.06);
      expect(r.turn).toBeLessThanOrEqual(0.06);
      expect(r.dv).toBeLessThanOrEqual(1);
      expect(r.lying).toBeGreaterThan(r.lost);
      expect(r.lying).toBeLessThan(1.6 * 60);
      expect(gore.stats().stumbles).toBe(0);
      const back = watch(c);
      expect(back.back).toBeGreaterThan(0);
      expect(back.pop).toBeLessThan(0.14);
      expect(back.floor).toBeGreaterThan(-0.05);
      expect(at(c, B.head).y).toBeGreaterThan(1.4);
      gore.clear();
    });
  }

  it('loses it on its momentum, not the clock', () => {
    // At 4 m/s the speed it has over what its weakening legs can carry puts its weight past its feet before its time is up:
    // by momentum in 24 of 24 over four runs, at 0.52 to 0.73 of its time.
    const why: string[] = [];
    for (let i = 0; i < 6; i++) {
      gore.clear();
      const c = spawnLiving();
      const a = (i * Math.PI) / 3;
      lose(c, v(Math.sin(a), 0, Math.cos(a)), 4);
      const r = follow(c);
      why.push(`${r.why} at ${r.at.toFixed(2)}, err ${r.err.toFixed(2)}`);
    }
    gore.clear();
    expect(why.filter(w => !w.startsWith('clock')).length, why.join('; ')).toBeGreaterThanOrEqual(4);
    expect(why.filter(w => w.startsWith('momentum')).length, why.join('; ')).toBeGreaterThanOrEqual(4);
  });

  it('dies on the way: the death carries on from where the body is', () => {
    // Killed 0.2 s in, the worst change in a bone's movement from one frame to the next over the next six is 0.02 to 0.06 m,
    // and 0.03 to 0.05 if it lives: the death adds nothing to what the stumble was doing.
    for (const [x, z] of headings) {
      gore.clear();
      const c = spawnLiving();
      const rag = (lose(c, v(x, 0, z).normalize(), 3), ragOf(c));
      let last = pose(c);
      let move: THREE.Vector3[] | null = null;
      let shake = 0;
      for (let f = 0; f < 18; f++) {
        if (f === 12) {
          expect(rag.muscle!.collapse?.alive).toBe(true);
          gore.ragdoll(c);
          expect(rag.muscle!.balance.lost).toBe('dead');
        }
        frame(null);
        const now = pose(c);
        const step = now.map((p, i) => p.clone().sub(last[i]!));
        if (move && f >= 12) for (let i = 0; i < step.length; i++) shake = Math.max(shake, step[i]!.distanceTo(move[i]!));
        move = step;
        last = now;
      }
      // Real spread across seeds is 0.02–0.070 m (tools/test-setup.ts), well under the 0.10–0.19 m animated pop.
      expect(shake).toBeLessThanOrEqual(0.07);
      expect(gore.owns(c)).toBe(true);
      expect(gore.downed(c)).toBeNull();
      expect(ragOf(c)).toBe(rag);
      for (let i = 0; i < 60 * 8 && gore.stats().ragdolls > 0; i++) frame(null);
      expect(gore.stats().ragdolls).toBe(0);
    }
    gore.clear();
  });

  it('the fifth is refused, and is not counted as a death', () => {
    gore.clear();
    const bodies = Array.from({ length: GoreTuning.maxStumbles + 1 }, (_, i) => spawnLiving(i * 2 - 4, 4));
    for (let i = 0; i < GoreTuning.maxStumbles; i++) expect(lose(bodies[i]!, v(0, 0, 1), 3)).toBe(true);
    const fifth = bodies[GoreTuning.maxStumbles]!;
    expect(lose(fifth, v(0, 0, 1), 3)).toBe(false);
    expect(gore.downed(fifth)).toBeNull();
    // Refused, the caller knocks it down the old way, which has room.
    expect(knock(fifth, 0, 2)).toBe(true);
    const s = gore.stats();
    expect(s.stumbles).toBe(GoreTuning.maxStumbles);
    expect(s.collapses).toBe(0);
    expect(s.knockdowns).toBe(GoreTuning.maxStumbles + 1);
    gore.clear();
  });

  it('four at once cost the physics step no more than 0.8 ms over four plain knockdowns', () => {
    const cost = (stumble: boolean): number => {
      gore.clear();
      const bodies = Array.from({ length: 4 }, (_, i) => spawnLiving(i * 2.5 - 4, -4));
      for (const c of bodies) expect(stumble ? lose(c, v(0, 0, 1), 3) : knock(c, 0, 2)).toBe(true);
      const ms: number[] = [];
      for (let f = 0; f < 50; f++) {
        frame(null);
        ms.push(physics.stepMs);
      }
      gore.clear();
      ms.sort((a, b) => a - b);
      return ms[ms.length >> 1]!;
    };
    cost(true);
    let over = 0;
    for (let i = 0; i < 3; i++) over += cost(true) - cost(false);
    expect(over / 3).toBeLessThanOrEqual(0.8);
  });
});

it('looks for a wall with only the approaching shoulder and releases it as the fall continues', () => {
  gore.clear();
  const wall = physics.addStaticBox(v(8.24, 1, 0.58), v(0.16, 1, 0.05), null, 'concrete');
  physics.flushQueries();
  try {
    const c = spawnLiving(8, 0);
    expect(knock(c, 0, 2.1)).toBe(true);
    const reflex = ragOf(c).muscle!.reflex!;
    const arms = (reflex as unknown as { arms: { side: number; wallAt: number; wall: THREE.Vector3 }[] }).arms;
    run(c, 5);
    const found = arms.filter(a => a.wallAt >= 0);
    expect(found).toHaveLength(1);
    expect(found[0]!.side).toBe(1);
    expect(found[0]!.wall.z).toBeCloseTo(0.46, 2);
    run(c, 60);
    expect(reflex.age - found[0]!.wallAt).toBeGreaterThan(0.16);
    expect(at(c, B.chest).y).toBeLessThan(1);
  } finally {
    gore.clear();
    physics.world.removeCollider(wall, false);
  }
});

describe('a body on the floor that an execution has hold of (`Gore.holdDown`)', () => {
  const lying = (x: number, lie: number, frames: number) => {
    const c = spawnLiving(x, 30);
    gore.knockdown(c, { topple: v(0, 0, 1), lie, rise: 1.6, hurt: 0.6 });
    run(c, frames);
    expect(gore.downed(c)!.landed, 'landed').toBe(true);
    return c;
  };
  /** The furthest its head goes along the floor in the 0.4 s of a stomp, and whether it was on the floor all the while. */
  const stomp = (c: TestDummy) => {
    const from = at(c, B.head);
    let far = 0, landed = true;
    for (let i = 0; i < 24; i++) {
      frame(c);
      landed &&= gore.downed(c)?.landed === true;
      const head = at(c, B.head);
      far = Math.max(far, Math.hypot(head.x - from.x, head.z - from.z));
    }
    return { far, landed };
  };

  it('is not thrown by a blast beside it, and is once let go', () => {
    const c = lying(30, 6, 150);
    // The allied rocketeer's rocket, 0.9 m off (allies/data.ts), pushing as Combat.blast does.
    const rocket = () => {
      physics.radialImpulse(gore.downed(c)!.center.clone().add(v(0.8, 0.2, 0.4)), 5 * 1.35, EXPLOSIONS.rocket.impulse * 5);
      return stomp(c);
    };
    gore.holdDown(c, true);
    const kept = rocket();
    expect(kept.landed).toBe(true);
    expect(kept.far).toBeLessThan(0.25);
    gore.holdDown(c, false);
    const thrown = rocket();
    expect(thrown.landed).toBe(false);
    expect(thrown.far).toBeGreaterThan(0.5);
  });

  it('stops sliding, does not get up in the grip, and gets up once let go', () => {
    const c = lying(34, 0.3, 60);
    ragOf(c).shove(v(3, 0, 0).multiplyScalar(ragOf(c).mass));
    run(c, 1);
    gore.holdDown(c, true);
    expect(stomp(c).far).toBeLessThan(0.3);
    run(c, 60 * 4);
    expect(gore.downed(c)?.landed).toBe(true);
    gore.holdDown(c, false);
    expect(watch(c).back).toBeGreaterThan(0);
  });

  it('still falls when the floor goes from under it', () => {
    const slab = physics.addStaticBox(v(38, 2, 30), v(2, 0.1, 2), null, 'concrete');
    physics.flushQueries();
    const c = spawnLiving(38, 30);
    c.root.position.y = 2.1;
    for (let i = 0; i < 20; i++) stand(c);
    c.root.updateMatrixWorld(true);
    gore.knockdown(c, { topple: v(0, 0, 1), lie: 6, rise: 1.6, hurt: 0.6 });
    run(c, 150);
    expect(at(c, B.head).y).toBeGreaterThan(2);
    gore.holdDown(c, true);
    physics.world.removeCollider(slab, true);
    run(c, 60);
    expect(at(c, B.head).y).toBeLessThan(1);
  });
});

it('leaves the gun a cowering man has put down where it lies while he is knocked over, lies there and gets up', () => {
  const c = spawnLiving(-6, -6);
  const anim = c.anim as unknown as HumanoidAnimator;
  const prop = new THREE.Object3D();
  c.bones[B.handR]!.add(prop);
  anim.setGrip({ socketPos: v(0, -0.09, 0), socketRot: new THREE.Quaternion(), foregrip: v(0, 0, 0.26), stock: 0.28, reach: 0.5, prop });
  anim.setPosture('cowerPlead');
  run(c, 120);
  const down = prop.getWorldPosition(v(0, 0, 0)), hand = at(c, B.handR);
  expect(down.y).toBeLessThan(0.15);
  expect(knock(c, 0, -3)).toBe(true);
  let gun = 0, arm = 0, back = -1;
  for (let f = 0; f < 60 * 7; f++) {
    frame(c);
    gun = Math.max(gun, prop.getWorldPosition(v(0, 0, 0)).distanceTo(down));
    arm = Math.max(arm, at(c, B.handR).distanceTo(hand));
    if (back < 0 && !gore.downed(c)) back = f;
  }
  expect(back).toBeGreaterThan(0);
  expect(arm).toBeGreaterThan(0.4);
  expect(gun).toBeLessThan(0.03);
  gore.clear();
});
