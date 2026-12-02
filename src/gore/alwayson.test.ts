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
import { createGoreSystem, GoreTuning, type Gore } from './index';
import type { Rag } from './rag';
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
