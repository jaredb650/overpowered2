/**
 * Always on its muscles (gore overhaul 2, stage 4b): the nearest bodies are on their physical body for good, at full
 * strength, with nothing to show for the change either way; one dial (rest, shake, a round's slack) loosens them; their feet
 * stand on the real floor; and a crowd of them brushing through each other keeps its feet. Real Rapier ragdolls and the real
 * animator, on the harness `led.test.ts` uses; the owner does what `EnemyManager` does for an enemy with `physical` set.
 * The picker (which bodies) is in `src/enemies/physical.test.ts`. `LOG=1` prints what each test measured.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { archetypeById, rigFor } from '../characters/archetypes';
import { HumanoidAnimator } from '../characters/animation/HumanoidAnimator';
import { HumanoidBone as B } from '../characters/rig';
import { Physics } from '../physics/Physics';
import { makeCtx } from '../sandbox/harness';
import type { Ctx } from '../core/contracts';
import { groups } from '../physics/Physics';
import { createGoreSystem, GoreTuning, type Gore } from './index';
import { splitSwing, swingReach, swingTwist } from './muscles';
import { BodyFilter, pairKey, segmentDistSq, type Rag } from './rag';
import { StandTuning } from './stand';
import { TestDummy } from './testDummy';

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const at = (c: TestDummy, bone: number) => new THREE.Vector3().setFromMatrixPosition(c.bones[bone]!.matrixWorld);
const log = (...a: unknown[]) => {
  if (process.env.LOG) console.log(...a);
};

let physics: Physics;
let ctx: Ctx;
let gore: Gore;
const scene = new THREE.Scene();
const hidden = (c: TestDummy, bone: number) => (c as unknown as { hidden: Uint8Array }).hidden[bone] === 1;

/** A step `STEP` m high for every z past `STEP_Z`, in the strip x in [STEP_X0, STEP_X1]. */
const STEP = 0.2;
const STEP_Z = 3;
const STEP_X0 = 30;
const STEP_X1 = 34;
const groundAt = (x: number, z: number) => (x > STEP_X0 && x < STEP_X1 && z > STEP_Z ? STEP : 0);

interface Owner {
  c: TestDummy;
  at: THREE.Vector3;
  yaw: number;
  speed: number;
  walking: number;
}

function spawn(x = 0, z = 0, speed = 0, yaw = 0): Owner {
  const def = archetypeById('trooper');
  const rig = rigFor(def);
  const c = new TestDummy(rig);
  c.root.position.set(x, groundAt(x, z), z);
  scene.add(c.root);
  c.root.updateMatrixWorld(true);
  (c as { anim: unknown }).anim = new HumanoidAnimator(c.bones, rig, def, c.root, c.severed, b => hidden(c, b));
  const o: Owner = { c, at: v(x, groundAt(x, z), z), yaw, speed, walking: speed };
  for (let i = 0; i < 90; i++) step(o, 1 / 60, true);
  return o;
}

/** As `movement.ts`: it walks along its facing, and its height eases to the ground under it at 22 a second. */
function step(o: Owner, dt: number, own: boolean): void {
  o.walking += (o.speed - o.walking) * (1 - Math.exp(-4 * dt));
  o.at.x += Math.sin(o.yaw) * o.walking * dt;
  o.at.z += Math.cos(o.yaw) * o.walking * dt;
  o.at.y += (groundAt(o.at.x, o.at.z) - o.at.y) * (1 - Math.exp(-22 * dt));
  o.c.anim.setLocomotion({ speed: o.walking, moveX: 0, moveZ: o.walking > 0.1 ? 1 : 0, aimYaw: 0, aimPitch: 0, grounded: true });
  if (own) {
    o.c.root.position.copy(o.at);
    o.c.root.rotation.y = o.yaw;
    o.c.anim.update(dt, 0);
    o.c.root.updateMatrixWorld(true);
  } else gore.steer(o.c, o.at, o.yaw, false);
}

function frame(...os: Owner[]): void {
  ctx.time.tick(1 / 60);
  for (const o of os) step(o, 1 / 60, gore.downed(o.c) === null);
  physics.step(ctx.time.dt);
  gore.update();
  for (const o of os) o.c.root.updateMatrixWorld(true);
}

beforeAll(async () => {
  physics = await Physics.create();
  ctx = makeCtx({
    physics,
    render: { scene, decals: { add() {}, splat() {}, clear() {} } } as unknown as Ctx['render'],
  });
  gore = createGoreSystem(ctx);
  gore.init();
  physics.addStaticBox(v(0, -0.5, 0), v(400, 0.5, 400), null, 'concrete');
  // The step: its top at STEP, from STEP_Z on.
  physics.addStaticBox(v((STEP_X0 + STEP_X1) / 2, STEP / 2, STEP_Z + 20), v((STEP_X1 - STEP_X0) / 2, STEP / 2, 20), null, 'concrete');
  physics.flushQueries();
  (GoreTuning as unknown as Record<string, number>).maxStanding = 32;
});

const ragOf = (c: TestDummy): Rag => (gore as unknown as { owned: Map<TestDummy, { rag: Rag }> }).owned.get(c)!.rag;
const pose = (c: TestDummy) => c.bones.map((_, i) => at(c, i));

/** As `AlwaysOn.take`: with no hit at all, at full strength, kept. */
function take(o: Owner): boolean {
  return gore.knockdown(o.c, {
    velocity: v(Math.sin(o.yaw) * o.walking, 0, Math.cos(o.yaw) * o.walking), stumble: { seconds: 1, budget: 1, led: true, keep: true }, hurt: 0.4, lie: 0.8, rise: 1.6,
  });
}

/** The most any bone's movement changes from one frame to the next over `n` frames, from `last` and `move` on. */
function jerk(o: Owner, n: number, each?: (f: number) => void): number {
  let worst = 0;
  let last = pose(o.c);
  let move: THREE.Vector3[] | null = null;
  for (let f = 0; f < n; f++) {
    each?.(f);
    frame(o);
    const now = pose(o.c);
    const moved = now.map((p, i) => p.clone().sub(last[i]!));
    if (move) for (let i = 0; i < moved.length; i++) {
      const d = moved[i]!.distanceTo(move[i]!);
      worst = Math.max(worst, d);
    }
    move = moved;
    last = now;
  }
  return worst;
}

describe('always on: taken and given back at full strength, where nothing shows', () => {
  for (const speed of [0, 1.5, 3, 4.5]) {
    it(`at ${speed} m/s: no pop on the frame it is taken, full strength while held, no pop on the frame it is given back`, () => {
      gore.clear();
      const o = spawn(-30, -60, speed);
      // Its own stride: a foot coming down changes its movement by this much in a frame.
      const gait = jerk(o, 90);
      // Taken between two frames, as `EnemyManager` does before the enemies run.
      let took = 0;
      const into = jerk(o, 4, f => { if (f === 1) expect(take(o)).toBe(true); });
      took = into;
      const down = gore.downed(o.c)!;
      expect(down.led).toBe(true);
      let low = 1;
      for (let f = 0; f < 60 * 4; f++) {
        frame(o);
        expect(gore.downed(o.c)?.led, `frame ${f}`).toBe(true);
        low = Math.min(low, down.strength);
      }
      const out = jerk(o, 20, f => { if (f === 1) expect(gore.giveBack(o.c)).toBe(true); });
      log('always on', speed, 'gait', gait.toFixed(3), 'taken', took.toFixed(3), 'given back', out.toFixed(3), 'least strength', low.toFixed(3));
      expect(low).toBeGreaterThanOrEqual(StandTuning.calmStrength);
      // Nothing shows at any pace: under its own stride (0.017 / 0.019 / 0.074 m against 0.117 / 0.076 / 0.096). Until the
      // animator's probe put its gait back (the wobble fix), the foot in the air jumped 0.138 m on the frame at a run.
      expect(took).toBeLessThan(Math.max(0.035, gait * 0.9));
      expect(out).toBeLessThan(Math.max(0.035, gait * 1.6));
      expect(gore.handedBack(o.c)).toBe('stand');
      gore.clear();
    });
  }

  it('kept, it is never handed back for being calm, and takes none of the stagger places or the ragdoll budget', () => {
    gore.clear();
    const os = [0, 1, 2, 3].map(i => spawn(-10 + i * 2, -80, 1.5));
    for (const o of os) expect(take(o)).toBe(true);
    for (let f = 0; f < 60 * 5; f++) frame(...os);
    expect(os.every(o => gore.downed(o.c)?.led)).toBe(true);
    const g = gore as unknown as { standing(): number; knockedDown(): number };
    expect(g.standing()).toBe(0);
    expect(g.knockedDown()).toBe(0);
    gore.clear();
  });
});

describe('one dial', () => {
  it('a resting strength (on fire, dazed) sinks it there and holds it on its feet; back to 1, the strength comes back', () => {
    gore.clear();
    const o = spawn(-30, -20, 1.5);
    expect(take(o)).toBe(true);
    const down = gore.downed(o.c)!;
    gore.loosen!(o.c, 0.6, 0);
    for (let f = 0; f < 60; f++) frame(o);
    log('rest 0.6: strength after 1 s', down.strength.toFixed(3));
    expect(down.strength).toBeGreaterThan(0.55);
    expect(down.strength).toBeLessThan(0.66);
    gore.loosen!(o.c, 1, 0);
    let back = -1;
    for (let f = 0; f < 120; f++) {
      frame(o);
      if (back < 0 && down.strength >= StandTuning.calmStrength) back = f;
    }
    log('rest 1 again: full strength after', back, 'frames');
    expect(down.led).toBe(true);
    expect(back).toBeGreaterThan(0);
    expect(back).toBeLessThan(90);
    gore.clear();
  });

  it('shaking (a burning man) at a resting strength of 0.62 for 6 s: it shakes, and keeps its feet', () => {
    gore.clear();
    const o = spawn(-20, -20, 2.5);
    expect(take(o)).toBe(true);
    const down = gore.downed(o.c)!;
    const rag = ragOf(o.c);
    const head = rag.parts.find(p => p.muscle?.role === 'head')!;
    // How much the head turns a frame, walking at full strength, and shaking.
    const spin = (n: number) => {
      let sum = 0;
      for (let f = 0; f < n; f++) {
        frame(o);
        sum += head.w.length();
        expect(gore.downed(o.c)?.led, `frame ${f}`).toBe(true);
      }
      return sum / n;
    };
    const calm = spin(120);
    gore.loosen!(o.c, 0.62, 1);
    const shaking = spin(60 * 6);
    log('head spin calm', calm.toFixed(2), 'shaking', shaking.toFixed(2), 'strength', down.strength.toFixed(2));
    expect(shaking).toBeGreaterThan(calm * 1.3);
    expect(down.strength).toBeGreaterThan(0.55);
    gore.clear();
  });

  it('a round loosens the part it struck for a moment (and not the legs), and the animation it follows takes no flinch', () => {
    gore.clear();
    const o = spawn(-10, -20, 0);
    expect(take(o)).toBe(true);
    for (let f = 0; f < 30; f++) frame(o);
    const rag = ragOf(o.c);
    const arm = rag.partFor(B.foreArmR);
    let flinched = 0;
    const anim = o.c.anim as HumanoidAnimator;
    const real = anim.flinch.bind(anim);
    anim.flinch = (...a: Parameters<HumanoidAnimator['flinch']>) => { flinched++; real(...a); };
    gore.knockdown(o.c, {
      impulses: [{ bone: B.foreArmR, point: at(o.c, B.foreArmR), impulse: v(1, 0, 0).multiplyScalar(14) }], cost: 0.05,
      react: { bone: B.foreArmR, dir: v(1, 0, 0), point: at(o.c, B.foreArmR), flinch: 0.8, hold: 0, guard: 0 },
    });
    const slack = arm.muscle!.slack;
    expect(slack).toBeGreaterThan(StandTuning.limbSlack * 0.9);
    expect(arm.parent!.muscle!.slack).toBeGreaterThan(0);
    for (const p of rag.parts) if (p.muscle?.role === 'leg') expect(p.muscle.slack).toBe(0);
    for (let f = 0; f < 60; f++) frame(o);
    log('arm slack at the hit', slack.toFixed(2), 'a second later', arm.muscle!.slack.toFixed(3), 'flinches given', flinched);
    expect(arm.muscle!.slack).toBe(0);
    expect(flinched).toBe(0);
    expect(gore.downed(o.c)?.led).toBe(true);
    gore.clear();
  });
});

describe('impacts on the nearest bodies', () => {
  it('spends the balance cost once per hit, independent of how many bones took the impulse', () => {
    gore.clear();
    const o = spawn(-10, -20);
    expect(take(o)).toBe(true);
    const stand = ragOf(o.c).muscle!.collapse!.stand!;
    const before = stand.budget;
    const impulses = [B.chest, B.foreArmL, B.foreArmR].map(bone => ({ bone, point: at(o.c, bone), impulse: v(0, 0, -1) }));
    gore.knockdown(o.c, { impulses, cost: 0.1 });
    expect(stand.budget).toBeCloseTo(before - StandTuning.hitCost * 0.1, 6);
    gore.knockdown(o.c, { cost: 0.05 });
    expect(stand.budget).toBeCloseTo(before - StandTuning.hitCost * 0.15, 6);
    gore.clear();
  });

  function advance(o: Owner) {
    ctx.time.tick(1 / 60);
    step(o, ctx.time.dt, false);
    gore.prePhysics(ctx.time.dt);
    physics.step(ctx.time.dt);
    gore.update();
    o.c.root.updateMatrixWorld(true);
  }

  function hit(o: Owner, bone: number, offset = 0, hold = 0) {
    const dir = v(0, 0, -1);
    const point = at(o.c, bone).add(v(offset, 0, 0.08));
    gore.knockdown(o.c, {
      impulses: [{ bone, point, impulse: dir.clone().multiplyScalar(14) }], cost: 0.06,
      react: { bone, dir, point, flinch: 1.05, hold, guard: 0 },
    });
  }

  it('accepts a follow-up before the first physics step and anchors the hand to the visible bone', () => {
    gore.clear();
    const o = spawn(-10, -20);
    expect(take(o)).toBe(true);
    const anim = o.c.anim as HumanoidAnimator;
    const original = anim.holdWound.bind(anim);
    const anchors: THREE.Vector3[] = [];
    anim.holdWound = (bone, point, seconds, delay) => {
      anchors.push(o.c.bones[bone]!.worldToLocal(point.clone()));
      original(bone, point, seconds, delay);
    };
    hit(o, B.chest, 0.12, 1);
    expect(anchors).toHaveLength(1);
    for (let i = 0; i < 5; i++) advance(o);
    const arm = o.c.bones[B.foreArmL]!;
    const local = arm.worldToLocal(at(o.c, B.foreArmL).add(v(0, 0, 0.08)));
    const before = pose(o.c);
    hit(o, B.foreArmL, 0, 1);
    expect(anchors[1]!.distanceTo(local)).toBeLessThan(1e-5);
    expect(pose(o.c)).toEqual(before);
    gore.clear();
  });

  it('gives at the struck knee, folds over a belly hit and recovers without a second knockdown', () => {
    for (const bone of [B.footL, B.shinR, B.spine]) {
      gore.clear();
      const o = spawn(-10, -20);
      expect(take(o)).toBe(true);
      for (let i = 0; i < 30; i++) advance(o);
      const hips = at(o.c, B.hips), head = at(o.c, B.head);
      hit(o, bone);
      let dip = 0, lean = 0, fold = 0;
      for (let i = 0; i < 24; i++) {
        advance(o);
        dip = Math.max(dip, hips.y - at(o.c, B.hips).y);
        lean = Math.max(lean, (at(o.c, B.head).x - head.x) * (bone === B.footL ? 1 : -1));
        fold = Math.max(fold, at(o.c, B.head).z - head.z);
      }
      log('impact', bone, { dip, lean, fold });
      if (bone === B.spine) expect(fold).toBeGreaterThan(0.045);
      else {
        expect(dip).toBeGreaterThan(0.025);
        expect(lean).toBeGreaterThan(0.04);
      }
      for (let i = 0; i < 96; i++) advance(o);
      expect(gore.downed(o.c)?.led).toBe(true);
      expect(at(o.c, B.hips).distanceTo(hips)).toBeLessThan(0.025);
    }
    gore.clear();
  });
});

describe('feet on the real floor', () => {
  it('walking up a 0.2 m step it keeps its feet and its muscles, and each foot stands on the step', () => {
    gore.clear();
    const o = spawn(32, 0.5, 1.4);
    // Flat: where the animation puts an ankle when that foot is down (its lowest), over the floor.
    let flat = Infinity;
    for (let f = 0; f < 30; f++) {
      frame(o);
      flat = Math.min(flat, at(o.c, B.footL).y, at(o.c, B.footR).y);
    }
    expect(take(o)).toBe(true);
    const down = gore.downed(o.c)!;
    let lowOn = Infinity;
    for (let f = 0; f < 60 * 4; f++) {
      frame(o);
      expect(gore.downed(o.c)?.led, `frame ${f}: ${ragOf(o.c).muscle!.balance.lost}`).toBe(true);
      // Both feet past the edge: each foot's lowest is on the step.
      const zl = at(o.c, B.footL).z;
      const zr = at(o.c, B.footR).z;
      if (Math.min(zl, zr) > STEP_Z + 0.3) lowOn = Math.min(lowOn, at(o.c, B.footL).y, at(o.c, B.footR).y);
    }
    log('step: ankle on the flat', flat.toFixed(3), 'lowest on the step', lowOn.toFixed(3), 'strength', down.strength.toFixed(2), 'hips', at(o.c, B.hips).y.toFixed(2));
    expect(Number.isFinite(lowOn)).toBe(true);
    // On the step, not sunk into it, and not floating: within 4 cm of the step's top plus the flat ankle height.
    expect(lowOn).toBeGreaterThan(STEP + flat - 0.04);
    expect(lowOn).toBeLessThan(STEP + flat + 0.06);
    expect(down.strength).toBeGreaterThan(0.9);
    gore.clear();
  });
});

describe('a crowd', () => {
  it('eight walking through each other at close quarters, legs crossing, for 8 s: none trips', () => {
    gore.clear();
    // Two files of four, 0.55 m apart, walking at each other on lines 0.3 m apart: every pair passes leg through leg.
    const os: Owner[] = [];
    for (let i = 0; i < 4; i++) {
      os.push(spawn(60 + i * 0.55, 40, 1.6, 0));
      os.push(spawn(60 + i * 0.55 + 0.3, 48, 1.6, Math.PI));
    }
    for (const o of os) expect(take(o)).toBe(true);
    if (process.env.LEGS_MEET) for (const o of os) ragOf(o.c).living(false);
    let fell = 0;
    for (let f = 0; f < 60 * 8; f++) {
      // A little weave, so they rub past each other and not only along one line.
      for (let i = 0; i < os.length; i++) os[i]!.yaw += Math.sin(f * 0.05 + i) * 0.004;
      frame(...os);
      for (const o of os) {
        if (!gore.downed(o.c)?.led) {
          if (fell === 0) log('crowd: first off its feet at frame', f, os.indexOf(o), (gore as unknown as { owned: Map<TestDummy, { rag: Rag }> }).owned.get(o.c)?.rag?.muscle?.balance.lost);
          fell++;
        }
      }
    }
    const standing = os.filter(o => gore.downed(o.c)?.led).length;
    log('crowd: on their feet', standing, 'of', os.length, 'body-frames off their feet', fell);
    expect(standing).toBe(os.length);
    gore.clear();
  });
});

/**
 * How far past its limits the body's worst joint is, in radians: a knee or elbow past its hinge, a shoulder, hip or neck
 * swung past its reach; with `sum`, the total over every joint. A corpse whose ligaments are gone folds its limbs through its
 * trunk and lies as a shapeless heap.
 */
function pastLimits(rag: Rag, sum = false): number {
  let worst = 0;
  let total = 0;
  const q = new THREE.Quaternion();
  const pq = new THREE.Quaternion();
  for (const c of rag.parts) {
    const p = c.parent;
    const m = c.muscle;
    if (!p || !m || m.broken || c.fixed) continue;
    const a = c.body.rotation();
    const b = p.body.rotation();
    pq.set(b.x, b.y, b.z, b.w);
    q.set(a.x, a.y, a.z, a.w).premultiply(pq.conjugate());
    if (c.hinge) {
      const h = m.hingeAxis;
      let angle = 2 * Math.atan2(q.x * h.x + q.y * h.y + q.z * h.z, q.w);
      if (angle > Math.PI) angle -= Math.PI * 2;
      else if (angle < -Math.PI) angle += Math.PI * 2;
      const e = Math.max(m.lo - angle, angle - m.hi);
      if (e > 0) total += e;
      worst = Math.max(worst, e);
    } else {
      splitSwing(q, c.axis);
      const e = swingTwist.hasSwing ? swingTwist.angle - swingReach(c, swingTwist.x, swingTwist.z) : 0;
      if (e > 0) total += e;
      worst = Math.max(worst, e);
    }
  }
  return sum ? total : worst;
}

const DEAD_GROUPS = groups(BodyFilter.membership, BodyFilter.collidesWith);

describe('dead, it keeps its shape (the owner\'s "abstract pile")', () => {
  // Held on its feet at full strength every joint is `firm` 1, and a joint held in full skips its ligaments (the hold has
  // it). Every way off its feet must let that go, or the corpse lies with no joint limits at all.
  const ways: [string, (o: Owner) => void][] = [
    ['knocked off its feet by a hit, then killed on the floor', o => {
      expect(gore.knockdown(o.c, { impulses: [{ bone: B.chest, point: at(o.c, B.chest), impulse: v(0, 0, -1).multiplyScalar(90) }] })).toBe(true);
      expect(gore.downed(o.c)?.led).toBe(false);
      for (let f = 0; f < 20; f++) frame(o);
      gore.collapse(o.c);
    }],
    ['killed on its feet with no room left to die standing', o => {
      const t = GoreTuning as unknown as Record<string, number>;
      const room = [t.maxCollapses, t.maxCollapsesBefore];
      t.maxCollapses = t.maxCollapsesBefore = 0;
      gore.collapse(o.c);
      [t.maxCollapses, t.maxCollapsesBefore] = room;
    }],
    ['killed outright by a ragdoll death (a burst head)', o => gore.ragdoll(o.c, { limp: true })],
    ['killed on its feet, dying there', o => gore.collapse(o.c)],
  ];
  for (const [name, kill] of ways) {
    it(name, () => {
      gore.clear();
      const o = spawn(-40, 30, 1.5);
      expect(take(o)).toBe(true);
      for (let f = 0; f < 60; f++) frame(o);
      const rag = ragOf(o.c);
      expect(rag.parts.some(p => (p.muscle?.firm ?? 0) >= 1)).toBe(true);
      kill(o);
      let worst = 0;
      let held = 0;
      let simulated = 0;
      let last = 0;
      let living = 0;
      for (let f = 0; f < 60 * 4 && rag.active; f++) {
        // Dead: nothing animates it any more (`frame` would, and a corpse's moved skeleton reads as reclaimed).
        ctx.time.tick(1 / 60);
        physics.step(ctx.time.dt);
        gore.update();
        if (!rag.active) break;
        simulated++;
        // A joint marked held while nothing holds it (no drive running) has no ligament: the hold skips them.
        if (!rag.muscle?.collapse) for (const p of rag.parts) held = Math.max(held, p.parent ? p.muscle?.firm ?? 0 : 0);
        worst = Math.max(worst, pastLimits(rag));
        last = pastLimits(rag, true);
        // Off its feet it is a body among bodies again: none of its colliders is left in the living groups.
        if (!rag.livingLegs) for (const p of rag.parts) for (let i = 0; i < p.body.numColliders(); i++) if (p.body.collider(i).collisionGroups() !== DEAD_GROUPS) living++;
      }
      expect(simulated).toBeGreaterThan(60);
      log('dead:', name, 'still held', held.toFixed(2), 'worst joint past its limit', worst.toFixed(2), 'rad; lying, all joints', last.toFixed(2), 'rad past');
      // Held, its joints had no ligaments: lying still, its joints were 5.2 and 6.5 rad past their limits in all (knocked
      // over, and dropped with no room to die standing), a thigh folded 2.4 to 2.75 rad up through the trunk. This measure
      // is coarse (a body never held lies 0.6 to 4 rad past), so the test holds the cause: nothing left held.
      expect(held).toBe(0);
      expect(rag.livingLegs).toBe(false);
      expect(living).toBe(0);
      gore.clear();
    });
  }
});

/** How deep two parts are inside each other, in metres (0 when apart). */
function overlap(a: Rag['parts'][number], b: Rag['parts'][number]): number {
  let deep = 0;
  const segs = (p: Rag['parts'][number], other: Rag['parts'][number]) => {
    const out: { a: THREE.Vector3; b: THREE.Vector3; r: number }[] = [];
    const bt = p.body.translation();
    const br = p.body.rotation();
    const bq = new THREE.Quaternion(br.x, br.y, br.z, br.w);
    for (let i = 0; i < p.body.numColliders(); i++) {
      const c = p.body.collider(i);
      if (c.shapeType() === physics.R.ShapeType.RoundCuboid) {
        // The shoulder surface has curved corners. Test the complete shape
        // against every opposing collider, including other shoulder surfaces.
        for (let j = 0; j < other.body.numColliders(); j++) {
          const hit = c.contactCollider(other.body.collider(j), 0);
          if (hit) deep = Math.max(deep, -hit.distance);
        }
        continue;
      }
      const lt = c.translationWrtParent()!;
      const lr = c.rotationWrtParent()!;
      const q = new THREE.Quaternion(lr.x, lr.y, lr.z, lr.w).premultiply(bq);
      const mid = new THREE.Vector3(lt.x, lt.y, lt.z).applyQuaternion(bq).add(new THREE.Vector3(bt.x, bt.y, bt.z));
      const half = c.shapeType() === physics.R.ShapeType.Capsule ? c.halfHeight() : 0;
      const d = new THREE.Vector3(0, half, 0).applyQuaternion(q);
      out.push({ a: mid.clone().add(d), b: mid.clone().sub(d), r: c.radius() });
    }
    return out;
  };
  const left = segs(a, b), right = segs(b, a);
  for (const x of left) for (const y of right) deep = Math.max(deep, x.r + y.r - Math.sqrt(segmentDistSq(x.a, x.b, y.a, y.b)));
  return deep;
}

describe('a ragdoll meets itself (the owner: "torsos spin into their own bodies")', () => {
  // With its chest's joint broken (no limit, no ligament), the chest is spun hard over toward the legs: only the body's own
  // parts meeting can stop it. Dead, and knocked down alive (stage 4a/4b and every knockdown run on the same chain).
  const ways: [string, (o: Owner) => void][] = [
    ['dead, in the air', o => {
      o.c.root.position.y = 2.5;
      o.c.root.updateMatrixWorld(true);
      gore.ragdoll(o.c, { limp: true });
    }],
    ['knocked down, alive', o => {
      expect(take(o)).toBe(true);
      for (let f = 0; f < 30; f++) frame(o);
      expect(gore.knockdown(o.c, { impulses: [{ bone: B.chest, point: at(o.c, B.chest), impulse: v(0, 0, -1).multiplyScalar(90) }] })).toBe(true);
      expect(gore.downed(o.c)?.led).toBe(false);
    }],
  ];
  for (const [name, start] of ways) {
    it(`${name}: a chest spun over with its joint broken stops on the legs`, () => {
      // Each way about the hips' side-to-side axis, from a fresh body: one way is forward, into the thighs.
      let deepest = 0;
      for (const sign of [1, -1]) {
        gore.clear();
        const o = spawn(-60, 60, 0);
        start(o);
        const rag = ragOf(o.c);
        // Living, it only goes through the knockdown's own frames: the owner animates nothing on it.
        const living = !!gore.downed(o.c);
        if (living) {
          // Off its feet, it is out of the living groups (which never meet each other) on the first frame.
          frame(o);
          expect(rag.livingLegs).toBe(false);
          for (const p of rag.parts) for (let i = 0; i < p.body.numColliders(); i++) expect(p.body.collider(i).collisionGroups()).toBe(DEAD_GROUPS);
        }
        rag.breakJoint(B.chest);
        const chest = rag.partFor(B.chest);
        const hips = rag.partFor(B.hips);
        const legs = rag.parts.filter(p => rag.source.rig.bones[p.bone]!.joint?.role === 'leg');
        expect(legs.length).toBe(4);
        expect(rag.ignored.has(pairKey(chest.bone, legs[0]!.bone))).toBe(false);
        for (let f = 0; f < 90 && rag.active; f++) {
          if (f < 30) {
            // 20 rad/s, every frame for half a second.
            const r = hips.body.rotation();
            const axis = new THREE.Vector3(sign, 0, 0).applyQuaternion(new THREE.Quaternion(r.x, r.y, r.z, r.w));
            chest.body.setAngvel({ x: axis.x * 20, y: axis.y * 20, z: axis.z * 20 }, true);
          }
          if (living) frame(o);
          else {
            ctx.time.tick(1 / 60);
            physics.step(ctx.time.dt);
            gore.update();
          }
          if (!rag.active) break;
          for (const l of legs) deepest = Math.max(deepest, overlap(chest, l));
        }
      }
      log('meets itself:', name, 'chest deepest in a leg', deepest.toFixed(3), 'm');
      // A contact gives a little under a hard spin (up to 0.032 m); passing through, a dead chest went 0.04 to 0.16 m into a
      // thigh. Knocked down alive the spin cannot tell the two apart (its muscles fight it): the groups check above does.
      expect(deepest).toBeLessThan(0.05);
      gore.clear();
    });
  }

  it('a body dropped on another lands on it, not in it, and a standing body passes only the pairs that always pass', () => {
    gore.clear();
    // Both lying on their backs along z, one 0.45 m over the other.
    const lower = spawn(-80, 60, 0);
    const upper = spawn(-80, 60, 0);
    for (const [o, y] of [[lower, 0.16], [upper, 0.62]] as const) {
      o.c.root.rotation.set(-Math.PI / 2, 0, 0);
      o.c.root.position.set(-80, y, 59.1);
      o.c.root.updateMatrixWorld(true);
    }
    gore.ragdoll(lower.c, { limp: true });
    gore.ragdoll(upper.c, { limp: true });
    // Standing, not one pair of a body's parts touches beyond those that always pass (`Rag.passes`).
    const fresh = spawn(-84, 60, 0);
    gore.ragdoll(fresh.c, { limp: true });
    const passing = ragOf(fresh.c).ignored.size;
    const ra = ragOf(lower.c);
    const rb = ragOf(upper.c);
    let deepest = 0;
    for (let f = 0; f < 60 * 3 && ra.active && rb.active; f++) {
      ctx.time.tick(1 / 60);
      physics.step(ctx.time.dt);
      gore.update();
      if (ra.active && rb.active) for (const x of ra.parts) for (const y of rb.parts) deepest = Math.max(deepest, overlap(x, y));
    }
    log('stacked: deepest one body in the other', deepest.toFixed(3), 'm; pairs passing on a standing body', passing);
    // Landing, the two give 0.05 to 0.065 m into each other for a moment (as before); passing through would be the
    // width of a body.
    expect(deepest).toBeLessThan(0.1);
    // Per side: hips-head, hips-shin x2, and each arm (upper and fore) against the hips, chest (fore only) and head.
    expect(passing).toBeLessThanOrEqual(13);
    gore.clear();
  });
});

it('steps on the contacted side without spending a second balance cost, then settles on two feet', () => {
  gore.clear();
  const o = spawn(-10, -20);
  expect(take(o)).toBe(true);
  const advance = () => {
    ctx.time.tick(1 / 60);
    step(o, ctx.time.dt, false);
    gore.prePhysics(ctx.time.dt);
    physics.step(ctx.time.dt);
    gore.update();
    o.c.root.updateMatrixWorld(true);
  };
  for (let i = 0; i < 30; i++) advance();
  const rag = ragOf(o.c);
  const stand = rag.muscle!.collapse!.stand!;
  const dir = v(0, 0, -1), point = at(o.c, B.chest).add(v(0, 0.08, 0.12));
  const keep = at(o.c, B.footR), stepper = at(o.c, B.footL);
  gore.knockdown(o.c, {
    impulses: [{ bone: B.chest, point, impulse: dir.clone().multiplyScalar(14) }], cost: 0.06,
    react: { bone: B.chest, dir, point, flinch: 1.05, hold: 0, guard: 0, kind: 'bullet', lateral: 0.09 },
  });
  const budget = stand.budget;
  let raised = 0, support = 0;
  for (let i = 0; i < 110; i++) {
    advance();
    raised = Math.max(raised, at(o.c, B.footL).y - stepper.y);
    support = Math.max(support, at(o.c, B.footR).y - keep.y);
    expect(stand.budget).toBeGreaterThanOrEqual(budget - 1e-6);
  }
  expect(raised).toBeGreaterThan(0.04);
  expect(support).toBeLessThan(0.025);
  expect(at(o.c, B.footL).distanceTo(stepper)).toBeLessThan(0.035);
  expect(gore.downed(o.c)?.led).toBe(true);
  gore.clear();
});

describe('adaptive stance with the owner moving over the floor', () => {
  function chestHit(force: number, hz: number, adaptive = true, withPush = true) {
    gore.clear();
    const o = spawn(-10, -20);
    const c = o.c;
    expect(take(o)).toBe(true);
    const drive = ragOf(c).muscle!.collapse!;
    expect(drive.stance).toBeDefined();
    if (!adaptive) drive.stance = undefined;
    const dt = 1 / hz;
    const travel = v(0, 0, 0);
    let push = 0;
    const advance = () => {
      ctx.time.tick(dt);
      push *= Math.exp(-7 * dt);
      travel.set(0, 0, -push * dt);
      gore.stanceTravel(c, dt, 0, -push, travel);
      o.at.add(travel);
      step(o, dt, false);
      gore.prePhysics(dt);
      physics.step(dt);
      gore.update();
      c.root.updateMatrixWorld(true);
    };
    for (let f = 0; f < hz / 2; f++) advance();
    const base = pose(c);
    const dir = v(0, 0, -1), point = at(c, B.chest).add(v(0, 0.08, 0.12));
    // Same ground shove as an ordinary non-boss, 70 HP Trooper. No AI reel.
    if (withPush) push = force * 1.35 / 70;
    gore.knockdown(c, {
      impulses: [{ bone: B.chest, point, impulse: dir.clone().multiplyScalar(force) }], cost: 0.06,
      react: { bone: B.chest, dir, point, flinch: force >= 30 ? 1.3 : 1.05, hold: 0, guard: 0, kind: 'bullet', lateral: 0.09 },
    });
    let reach = 0, dip = 0, peak = 0;
    for (let i = 0; i < 2 * hz; i++) {
      advance();
      expect(gore.downed(c)?.led, 'frame ' + i).toBe(true);
      const p = at(c, B.hips);
      dip = Math.max(dip, base[B.hips]!.y - p.y);
      peak = Math.max(peak, base[B.hips]!.z - p.z);
      for (const b of [B.footL, B.footR]) reach = Math.max(reach, base[b]!.z - at(c, b).z);
    }
    const end = base[B.hips]!.z - at(c, B.hips).z;
    const result = { peak, reach, dip, end };
    log('standing hit', hz, force, adaptive, withPush, JSON.stringify(result));
    gore.clear();
    return result;
  }

  for (const hz of [30, 60]) it('settles over a new stance without losing a recoverable hit at ' + hz + ' Hz', () => {
    const mild = chestHit(14, hz), heavy = chestHit(60, hz);
    expect(heavy.reach).toBeGreaterThan(mild.reach + 0.08);
    expect(heavy.end).toBeGreaterThan(mild.end + 0.1);
    expect(heavy.end).toBeLessThan(0.4);
    expect(heavy.peak - heavy.end).toBeLessThan(0.12);
  });

  it('keeps displacement without a scripted shove and adds only the missing travel with it', () => {
    const old = chestHit(60, 60, false);
    const unassisted = chestHit(60, 60, true, false);
    const assisted = chestHit(60, 60);
    expect(unassisted.end).toBeGreaterThan(0.1);
    expect(assisted.end).toBeGreaterThan(old.end);
    expect(assisted.end).toBeLessThan(old.end + unassisted.end);
  });
});
