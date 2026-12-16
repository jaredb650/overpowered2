/**
 * Led bodies (gore overhaul 2, stage 4a; `KnockdownOptions.stumble.led`): a living body gore has on its feet on its muscles
 * while its owner goes on running it. On real Rapier ragdolls and the real animator, on the harness `stand.test.ts` uses.
 * The owner here does what `EnemyManager` does for an enemy with `physical` set: it moves a position and a yaw, tells the
 * animator how it is moving (`setLocomotion`), tells gore where the animation stands (`steer`), and neither places the root
 * nor runs the animator. `LOG=1` prints what each test measured.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { archetypeById, rigFor } from '../characters/archetypes';
import { HumanoidAnimator } from '../characters/animation/HumanoidAnimator';
import { HumanoidBone as B } from '../characters/rig';
import { Physics } from '../physics/Physics';
import { makeCtx } from '../sandbox/harness';
import type { Ctx } from '../core/contracts';
import { createGoreSystem, GoreTuning, type Gore } from './index';
import type { Rag } from './rag';
import { mayAim, moveShare, Stand, standBudget, StandTuning } from './stand';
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

/** The owner: where the AI has the enemy, and what it is doing. */
interface Owner {
  c: TestDummy;
  at: THREE.Vector3;
  yaw: number;
  /** m/s along its facing that it means to walk at, what it is walking at now, and seconds of stagger left. */
  speed: number;
  walking: number;
  stagger: number;
  /** m/s the stagger is carrying it at, decaying as `movement.ts` decays a reel. */
  reel: THREE.Vector3;
}

function spawn(x = 0, z = 0, speed = 0, kind = 'trooper'): Owner {
  const def = archetypeById(kind);
  const rig = rigFor(def);
  const c = new TestDummy(rig);
  c.root.position.set(x, 0, z);
  scene.add(c.root);
  c.root.updateMatrixWorld(true);
  (c as { anim: unknown }).anim = new HumanoidAnimator(c.bones, rig, def, c.root, c.severed, b => hidden(c, b));
  const o: Owner = { c, at: v(x, 0, z), yaw: 0, speed, walking: speed, stagger: 0, reel: v(0, 0, 0) };
  // Up to speed on its animation first, as an enemy would be.
  for (let i = 0; i < 90; i++) step(o, 1 / 60, true);
  return o;
}

/** The owner's own frame: it moves, and animates the body itself only while gore does not have it. */
function step(o: Owner, dt: number, own: boolean): void {
  o.stagger = Math.max(0, o.stagger - dt);
  // As `movement.ts`: a reel decays at 2.6 a second, and a Trooper comes up to speed, and stops for a stagger, at 4 a second.
  o.reel.multiplyScalar(Math.exp(-2.6 * dt));
  o.walking += ((o.stagger > 0 ? 0 : o.speed) - o.walking) * (1 - Math.exp(-4 * dt));
  const walk = o.walking;
  o.at.x += (Math.sin(o.yaw) * walk + o.reel.x) * dt;
  o.at.z += (Math.cos(o.yaw) * walk + o.reel.z) * dt;
  const moving = Math.hypot(Math.sin(o.yaw) * walk + o.reel.x, Math.cos(o.yaw) * walk + o.reel.z);
  o.c.anim.setLocomotion({ speed: moving, moveX: 0, moveZ: moving > 0.1 ? 1 : 0, aimYaw: 0, aimPitch: 0, grounded: true });
  if (own) {
    o.c.root.position.copy(o.at);
    o.c.root.rotation.y = o.yaw;
    o.c.anim.update(dt, 0);
    o.c.root.updateMatrixWorld(true);
  } else gore.steer(o.c, o.at, o.yaw, o.stagger > 0);
}

/** One frame of the game: the owner, then physics, then gore. */
function frame(o: Owner): void {
  ctx.time.tick(1 / 60);
  step(o, 1 / 60, gore.downed(o.c) === null);
  physics.step(ctx.time.dt);
  gore.update();
  o.c.root.updateMatrixWorld(true);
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
  physics.flushQueries();
  (GoreTuning as unknown as Record<string, number>).maxStanding = 32;
});

const ragOf = (c: TestDummy): Rag => (gore as unknown as { owned: Map<TestDummy, { rag: Rag }> }).owned.get(c)!.rag;
const pose = (c: TestDummy) => c.bones.map((_, i) => at(c, i));

/** As `damage.ts` does it for a hard stagger: the AI reels, the animator is told to stumble, gore takes the body, led. */
function stagger(o: Owner, dir: THREE.Vector3, strength: number, reel = 2.5, keep = false): boolean {
  o.stagger = 0.45 + 0.6 * strength;
  o.reel.copy(dir).multiplyScalar(reel);
  if (reel > 0) o.c.anim.stumble!(dir, strength, B.chest);
  const walk = v(Math.sin(o.yaw) * o.walking, 0, Math.cos(o.yaw) * o.walking);
  return gore.knockdown(o.c, {
    velocity: walk.add(o.reel), stumble: { seconds: StandTuning.maxSeconds, budget: standBudget(strength), led: true, keep }, hurt: 0.6, lie: 0.6, rise: 1.6,
    wound: { bone: B.chest, point: at(o.c, B.chest) },
  });
}

/** Taken with no hit at all, at full strength: what stage 4b does to the nearest bodies. */
function take(o: Owner, keep: boolean): boolean {
  return gore.knockdown(o.c, {
    velocity: v(Math.sin(o.yaw) * o.speed, 0, Math.cos(o.yaw) * o.speed), stumble: { seconds: 1, budget: 1, led: true, keep }, hurt: 0.6, lie: 0.6, rise: 1.6,
  });
}

const round = (o: Owner, bone: number, dir: THREE.Vector3, force: number, cost: number) =>
  gore.knockdown(o.c, { impulses: [{ bone, point: at(o.c, bone), impulse: dir.clone().multiplyScalar(force) }], cost });

describe('the gates and the strength', () => {
  it('under 0.5 it may not aim, under 0.3 it does not move on purpose, and from there to 0.6 it walks slower', () => {
    expect(mayAim(1)).toBe(true);
    expect(mayAim(0.5)).toBe(true);
    expect(mayAim(0.49)).toBe(false);
    expect(moveShare(0.3)).toBe(0);
    expect(moveShare(0.2)).toBe(0);
    expect(moveShare(0.45)).toBeCloseTo(0.5, 5);
    expect(moveShare(0.6)).toBe(1);
    expect(moveShare(1)).toBe(1);
  });

  it('the 0.3 m rule: within it strength comes back, past it strength drains, and it is spent within a third of a second at 0.45 m', () => {
    const calm = new Stand(0.6);
    calm.led = true;
    calm.reel(false);
    // Hips 0.25 m off the animation's: nothing drains, and with no hit for `regainAfter` it comes back.
    for (let f = 0; f < 60; f++) calm.advance(1 / 60, 0, 0.25);
    expect(calm.budget).toBeGreaterThan(0.6 + StandTuning.regain * (1 - StandTuning.regainAfter) - 0.02);
    expect(calm.budget).toBeLessThanOrEqual(1);
    // Half way between 0.3 and 0.45 m: half the drain, and nothing comes back.
    const far = new Stand(1);
    far.led = true;
    far.reel(false);
    for (let f = 0; f < 6; f++) far.advance(1 / 60, 0, 0.375);
    expect(far.budget).toBeCloseTo(1 - StandTuning.gapDrain * 0.5 * 0.1, 3);
    // At 0.45 m and over: a whole body's strength is under `spent` in a third of a second.
    const gone = new Stand(1);
    gone.led = true;
    gone.reel(false);
    let frames = 0;
    while (gone.budget >= StandTuning.spent && frames < 600) {
      gone.advance(1 / 60, 0, 0.5);
      frames++;
    }
    expect(frames).toBeGreaterThan(6);
    expect(frames).toBeLessThanOrEqual(20);
    // A body gore does not lead (the 2.5 s stand of before) reads no gap here: its hips 0.3 m off end it outright.
    const old = new Stand(1);
    for (let f = 0; f < 60; f++) old.advance(1 / 60, 0, 0.5);
    expect(old.budget).toBe(1);
  });

  it('a stagger costs catch steps and gives nothing back; walking after it costs nothing', () => {
    const s = new Stand(0.8);
    s.led = true;
    s.footfall();
    s.footfall();
    expect(s.steps).toBe(2);
    expect(s.budget).toBeCloseTo(0.8 - 2 * StandTuning.perStep, 5);
    for (let f = 0; f < 60; f++) s.advance(1 / 60, 0, 0);
    expect(s.budget).toBeCloseTo(0.8 - 2 * StandTuning.perStep, 5);
    s.reel(false);
    expect(s.steps).toBe(0);
    for (let i = 0; i < 20; i++) s.footfall();
    expect(s.steps).toBe(0);
    expect(s.budget).toBeCloseTo(0.8 - 2 * StandTuning.perStep, 5);
  });
});

describe('led: its owner goes on running it', () => {
  for (const speed of [0, 1.5, 3, 4.5]) {
    it(`taken at full strength at ${speed} m/s and held, it walks where it is led for 8 s with its hips within 0.3 m`, () => {
      gore.clear();
      const o = spawn(0, -60, speed);
      expect(take(o, true)).toBe(true);
      const down = gore.downed(o.c)!;
      expect(down.led).toBe(true);
      expect(down.standing).toBe(true);
      const rag = ragOf(o.c);
      let gap = 0;
      let low = 1;
      const z0 = at(o.c, B.hips).z;
      for (let f = 0; f < 60 * 8; f++) {
        frame(o);
        expect(gore.downed(o.c)?.led, `frame ${f}: ${rag.muscle!.balance.lost}`).toBe(true);
        if (f > 6) {
          gap = Math.max(gap, down.gap);
          low = Math.min(low, down.strength);
        }
      }
      const went = at(o.c, B.hips).z - z0;
      log('held', speed, 'gap', gap.toFixed(3), 'least strength', low.toFixed(2), 'went', went.toFixed(2), 'of', speed * 8);
      // Past any clock: the 2.5 s of before is long gone.
      expect(rag.age).toBeGreaterThan(7.5);
      expect(gap).toBeLessThan(0.3);
      expect(low).toBeGreaterThan(StandTuning.aimFrom);
      expect(Math.abs(went - speed * 8)).toBeLessThan(0.4);
      expect(at(o.c, B.hips).y).toBeGreaterThan(0.75);
      gore.clear();
    });
  }

  it('it turns with its owner: a quarter turn a second, walking, for 6 s', () => {
    gore.clear();
    const o = spawn(20, 20, 2.5);
    expect(take(o, true)).toBe(true);
    const down = gore.downed(o.c)!;
    let gap = 0;
    for (let f = 0; f < 60 * 6; f++) {
      o.yaw += (Math.PI / 2) / 60;
      frame(o);
      expect(gore.downed(o.c)?.led, `frame ${f}`).toBe(true);
      if (f > 6) gap = Math.max(gap, down.gap);
    }
    log('turning gap', gap.toFixed(3), 'strength', down.strength.toFixed(2));
    expect(gap).toBeLessThan(0.3);
    expect(down.strength).toBeGreaterThan(0.9);
    gore.clear();
  });

  it('let go once it is calm, it is handed back mid-stride with no pop and walks on', () => {
    for (const speed of [0, 1.5, 3, 4.5]) {
      gore.clear();
      const o = spawn(-20, -40, speed);
      // What its plain animation does by itself at this speed: a foot coming down changes its movement by this much in a frame.
      let gait = 0;
      {
        let last = pose(o.c);
        let move: THREE.Vector3[] | null = null;
        for (let f = 0; f < 90; f++) {
          frame(o);
          const now = pose(o.c);
          const moved = now.map((p, i) => p.clone().sub(last[i]!));
          if (move) for (let i = 0; i < moved.length; i++) gait = Math.max(gait, moved[i]!.distanceTo(move[i]!));
          move = moved;
          last = now;
        }
      }
      expect(take(o, false)).toBe(true);
      let back = -1;
      let pop = 0;
      let first = 0;
      let popAt = '';
      let last = pose(o.c);
      let move: THREE.Vector3[] | null = null;
      for (let f = 0; f < 60 * 4 && (back < 0 || f < back + 20); f++) {
        frame(o);
        const now = pose(o.c);
        const moved = now.map((p, i) => p.clone().sub(last[i]!));
        if (back < 0 && !gore.downed(o.c)) back = f;
        // The change in every bone's movement from one frame to the next, over the hand-back and after it.
        if (move && back >= 0) for (let i = 0; i < moved.length; i++) {
          const jump = moved[i]!.distanceTo(move[i]!);
          if (jump > pop) { pop = jump; popAt = `bone ${i} ${f - back} frames after`; }
          if (f <= back + 2) first = Math.max(first, jump);
        }
        move = moved;
        last = now;
      }
      log('handed back', speed, 'frame', back, 'pop on the frame', first.toFixed(3), 'most after', pop.toFixed(3), popAt, 'its gait alone', gait.toFixed(3), 'root off owner', o.c.root.position.distanceTo(o.at).toFixed(4));
      expect(back).toBeGreaterThan(0);
      expect(back).toBeLessThan(60 * 1.5);
      expect(gore.handedBack(o.c)).toBe('stand');
      expect(gore.owns(o.c)).toBe(false);
      // No teleport: the root is where its owner has it, to the frame.
      expect(o.c.root.position.distanceTo(o.at)).toBeLessThan(0.06);
      // On the frames it is handed back, and while what it was off by fades (0.3 s), nothing moves much more abruptly than
      // its own stride does when a foot comes down (blended out of a still pose, a swinging foot stopped dead: 0.07 to 0.1 m
      // in the frame at 3 m/s; standing, it is the whole measure, 0.004 m).
      expect(first).toBeLessThan(Math.max(0.035, gait * 1.1));
      expect(pop).toBeLessThan(Math.max(0.035, gait * 1.6));
    }
    gore.clear();
  });
});

describe('led: hit', () => {
  it('a hard stagger while it walks: it reels, catches itself, walks on, and is handed back only once its strength is back', () => {
    let caught = 0;
    const headings: readonly (readonly [number, number])[] = [[0, -1], [1, 0], [-1, 0], [-0.7, -0.7], [0.7, -0.7], [0, 1]];
    for (const [x, z] of headings) {
      gore.clear();
      const o = spawn(0, 30, 2.5);
      expect(stagger(o, v(x, 0, z).normalize(), 0.6)).toBe(true);
      const down = gore.downed(o.c)!;
      const rag = ragOf(o.c);
      let back = -1;
      let lost: string | null = null;
      let low = 1;
      let aimAt = -1;
      let gap = 0;
      for (let f = 0; f < 60 * 8; f++) {
        frame(o);
        const d = gore.downed(o.c);
        if (!d) { back = f; break; }
        if (!d.led) { lost = rag.muscle!.balance.lost; break; }
        low = Math.min(low, down.strength);
        gap = Math.max(gap, down.gap);
        if (aimAt < 0 && o.stagger <= 0 && mayAim(down.strength)) aimAt = f;
      }
      log('stagger', x, z, 'back', back, 'lost', lost, 'least strength', low.toFixed(2), 'may aim from frame', aimAt, 'gap', gap.toFixed(2));
      if (back >= 0) {
        caught++;
        // It stayed on its muscles for as long as it was loosened: well past where the stagger ended.
        expect(back).toBeGreaterThan(60 * 1.2);
        expect(aimAt).toBeGreaterThan(0);
        expect(aimAt).toBeLessThan(back);
        expect(o.c.root.position.distanceTo(o.at)).toBeLessThan(0.06);
      }
    }
    log('caught', caught, 'of', headings.length);
    expect(caught).toBe(headings.length);
    gore.clear();
  });

  it('at a run: a hard stagger at 4.5 and 5.5 m/s, shot from every side', () => {
    const rows: string[] = [];
    let caught = 0;
    let n = 0;
    for (const speed of [4.5, 5.5]) {
      for (const [x, z] of [[0, -1], [1, 0], [-1, 0], [0, 1], [0.7, 0.7], [-0.7, -0.7]] as const) {
        gore.clear();
        const o = spawn(0, 30, speed);
        // The hardest stagger it may catch reels a Trooper at 3.3 m/s (`REEL_GAIN`).
        expect(stagger(o, v(x, 0, z).normalize(), 0.85, 3.3)).toBe(true);
        const rag = ragOf(o.c);
        let back = -1;
        let lost: string | null = null;
        let gap = 0;
        for (let f = 0; f < 60 * 8; f++) {
          frame(o);
          const d = gore.downed(o.c);
          if (!d) { back = f; break; }
          if (!d.led) { lost = rag.muscle!.balance.lost; break; }
          gap = Math.max(gap, d.gap);
        }
        n++;
        if (back >= 0) caught++;
        rows.push(`${speed} m/s shot ${x},${z}: ${back >= 0 ? `back at ${back}` : `lost to ${lost}`} gap ${gap.toFixed(2)}`);
      }
    }
    log('at a run', caught, 'of', n, '\n' + rows.join('\n'));
    expect(caught).toBeGreaterThanOrEqual(n - 2);
    gore.clear();
  });

  it('no time limit: under a round every half second it is still on its muscles and on its feet after 6 s, and handed back once they stop', () => {
    gore.clear();
    const o = spawn(40, 0, 0);
    expect(stagger(o, v(0, 0, -1), 0.5)).toBe(true);
    const dir = v(0, 0, -1);
    let back = -1;
    for (let f = 0; f < 60 * 12; f++) {
      // A light round in the chest (8 N·s, a fiftieth of its health) every half second for six seconds.
      if (f < 360 && f % 30 === 29) round(o, B.chest, dir, 8, 0.02);
      frame(o);
      const d = gore.downed(o.c);
      if (f < 360) expect(d?.led, `frame ${f}: ${ragOf(o.c).muscle!.balance.lost}`).toBe(true);
      else if (!d) { back = f; break; }
    }
    log('rounds stop at 360, handed back at', back);
    expect(back).toBeGreaterThan(360 + 60 * StandTuning.regainAfter);
    expect(back).toBeLessThan(360 + 60 * 3.5);
    gore.clear();
  });

  it('every round still lands: held under hard fire its strength goes and it falls, on the same ragdoll', () => {
    gore.clear();
    const o = spawn(60, 0, 0);
    expect(stagger(o, v(0, 0, -1), 0.5)).toBe(true);
    const rag = ragOf(o.c);
    const dir = v(0, 0, -1);
    let lost = -1;
    let low = 1;
    for (let f = 0; f < 60 * 4 && (lost < 0 || f < lost + 40); f++) {
      if (f % 6 === 5 && gore.downed(o.c)?.led) round(o, B.chest, dir, 20, 0.1);
      frame(o);
      const d = gore.downed(o.c);
      expect(d).not.toBeNull();
      if (d!.led) low = Math.min(low, d!.strength);
      else if (lost < 0) lost = f;
    }
    log('under fire: off its feet at frame', lost, rag.muscle!.balance.lost, 'least strength', low.toFixed(2));
    expect(lost).toBeGreaterThan(0);
    expect(lost).toBeLessThan(60 * 2);
    expect(ragOf(o.c)).toBe(rag);
    expect(gore.downed(o.c)!.strength).toBe(0);
    expect(at(o.c, B.hips).y).toBeLessThan(0.6);
    gore.clear();
  });

  it('the 0.3 m rule on a body: its owner walks on where the body cannot follow, its strength drains past 0.3 m and the body becomes the truth', () => {
    gore.clear();
    // Two posts across its way with a hand's width between them: the AI's place goes on through the gap (as it would round
    // a door frame the body has caught on), and the body stays on this side.
    physics.addStaticBox(v(80.4, 1, 3), v(0.3, 1, 0.15), null, 'concrete');
    physics.addStaticBox(v(79.6, 1, 3), v(0.3, 1, 0.15), null, 'concrete');
    physics.flushQueries();
    const o = spawn(80, 0, 1.5);
    expect(take(o, true)).toBe(true);
    const rag = ragOf(o.c);
    let lost = -1;
    let past = -1;
    let gapAtLoss = 0;
    let before = 1;
    const strengths: string[] = [];
    for (let f = 0; f < 60 * 6; f++) {
      const d = gore.downed(o.c)!;
      if (d.led) {
        before = d.strength;
        if (past < 0 && d.gap > StandTuning.knockOut) past = f;
        if (past >= 0) strengths.push(d.strength.toFixed(2));
      }
      frame(o);
      if (!gore.downed(o.c)!.led) { lost = f; gapAtLoss = rag.muscle!.balance.gap; break; }
    }
    log('walked on through a wall: hips past 0.3 m at frame', past, 'lost at', lost, rag.muscle!.balance.lost, 'gap', gapAtLoss.toFixed(2), 'strength before', before.toFixed(2), strengths.join(' '));
    expect(past).toBeGreaterThan(0);
    expect(lost).toBeGreaterThan(past);
    expect(gapAtLoss).toBeGreaterThan(StandTuning.knockOut);
    // Until its hips were 0.3 m off, the AI's place was the truth and it had its strength.
    expect(Number(strengths[0])).toBeGreaterThan(0.5);
    // From there the body is the truth: it is down where it is, not where its owner went.
    for (let f = 0; f < 60; f++) frame(o);
    expect(at(o.c, B.hips).z).toBeLessThan(3);
    expect(o.at.z).toBeGreaterThan(3.5);
    gore.clear();
  });

  it('knocked off its feet while led (a kick, a blast, a body check): the same ragdoll falls as a fresh knockdown does and gets up', () => {
    gore.clear();
    const o = spawn(100, 0, 0);
    expect(stagger(o, v(0, 0, -1), 0.5)).toBe(true);
    const rag = ragOf(o.c);
    for (let f = 0; f < 20; f++) frame(o);
    expect(gore.downed(o.c)!.led).toBe(true);
    const dir = v(0, 0, -1);
    expect(gore.knockdown(o.c, { topple: dir.clone().multiplyScalar(2.4), impact: { dir, strength: 0.4 }, hurt: 0.6, lie: 0.5, rise: 1.4, wound: { bone: B.chest, point: at(o.c, B.chest) } })).toBe(true);
    expect(gore.downed(o.c)!.led).toBe(false);
    expect(gore.downed(o.c)!.standing).toBe(false);
    expect(ragOf(o.c)).toBe(rag);
    let floor = -1;
    let back = -1;
    for (let f = 0; f < 60 * 9; f++) {
      frame(o);
      if (floor < 0 && at(o.c, B.chest).y < 0.45) floor = f;
      if (!gore.downed(o.c)) { back = f; break; }
    }
    log('knocked down: chest on the floor at frame', floor, 'handed back at', back, gore.handedBack(o.c));
    expect(floor).toBeGreaterThan(0);
    expect(floor).toBeLessThan(60);
    expect(back).toBeGreaterThan(floor);
    expect(gore.handedBack(o.c)).toBe('clip');
    gore.clear();
  });

  it('a fall it will not catch: the stand becomes a stumble that ends on the floor', () => {
    gore.clear();
    const o = spawn(120, 0, 0);
    expect(stagger(o, v(0, 0, -1), 0.5)).toBe(true);
    for (let f = 0; f < 15; f++) frame(o);
    expect(gore.knockdown(o.c, { stumble: { seconds: 0.6 }, hurt: 0.6, lie: 0.5, rise: 1.4, wound: { bone: B.chest, point: at(o.c, B.chest) } })).toBe(true);
    const d = gore.downed(o.c)!;
    expect(d.led).toBe(false);
    let lost = -1;
    for (let f = 0; f < 90; f++) {
      frame(o);
      if (lost < 0 && !gore.downed(o.c)!.standing) lost = f;
    }
    log('fall: off its feet at frame', lost, ragOf(o.c).muscle!.balance.lost);
    expect(lost).toBeGreaterThanOrEqual(0);
    expect(lost).toBeLessThanOrEqual(0.6 * 60 + 2);
    expect(at(o.c, B.hips).y).toBeLessThan(0.6);
    gore.clear();
  });

  it('reads the weight moving between the physical ankles, then dies mid-step on the same rag', () => {
    gore.clear();
    const o = spawn(130, 0, 1.55);
    expect(take(o, true)).toBe(true);
    for (let f = 0; f < 12; f++) frame(o);
    const rag = ragOf(o.c), anim = o.c.anim as HumanoidAnimator;
    const share = vi.spyOn(anim, 'weightOnLeft');
    for (let f = 0; f < 39; f++) {
      if (f === 0 || f === 24) {
        const bone = f ? B.upperArmR : B.thighL, point = at(o.c, bone);
        expect(gore.knockdown(o.c, {
          cost: 0.1, impulses: [{ bone, point, impulse: v(0, 0, -6) }],
          react: { bone, point, dir: v(0, 0, -1), kind: 'bullet', flinch: 0.85, hold: 0, guard: 0 },
        })).toBe(true);
        expect(anim.loadLegs(0.55, 0, 0.45)).toBe(true);
      }
      frame(o);
      expect(gore.downed(o.c)?.led).toBe(true);
      expect(rag.jointGap()).toBeLessThan(0.03);
    }
    const shares = share.mock.calls.map(([s]) => s);
    share.mockRestore();
    expect(Math.min(...shares)).toBeLessThan(0.25);
    expect(Math.max(...shares)).toBeGreaterThan(0.75);
    const before = pose(o.c);
    expect(anim.adjustingFooting).toBe(true);
    gore.collapse(o.c, { duration: 1.1, velocity: v(0, 0, 1.55), hit: { bone: B.chest, point: at(o.c, B.chest), dir: v(0, 0, -1), force: 12 } });
    expect(ragOf(o.c)).toBe(rag);
    o.c.root.updateMatrixWorld(true);
    pose(o.c).forEach((p, i) => expect(p.distanceTo(before[i]!)).toBeLessThan(0.001));
    for (let f = 0; f < 120; f++) {
      ctx.time.tick(1 / 60);
      physics.step(ctx.time.dt);
      gore.update();
    }
    o.c.root.updateMatrixWorld(true);
    expect(at(o.c, B.hips).y).toBeLessThan(0.5);
    gore.clear();
  });

  it('killed while led, it dies on its feet from the motion it was in', () => {
    gore.clear();
    const o = spawn(140, 0, 2.5);
    expect(stagger(o, v(0, 0, -1), 0.5)).toBe(true);
    const rag = ragOf(o.c);
    for (let f = 0; f < 20; f++) frame(o);
    gore.collapse(o.c, { duration: 1.1, velocity: v(0, 0, 1), hit: { bone: B.chest, point: at(o.c, B.chest), dir: v(0, 0, -1), force: 20 } });
    expect(gore.downed(o.c)).toBeNull();
    expect(gore.owns(o.c)).toBe(true);
    expect(ragOf(o.c)).toBe(rag);
    expect(rag.muscle!.collapse).not.toBeNull();
    for (let f = 0; f < 150; f++) {
      ctx.time.tick(1 / 60);
      physics.step(ctx.time.dt);
      gore.update();
    }
    o.c.root.updateMatrixWorld(true);
    expect(at(o.c, B.hips).y).toBeLessThan(0.5);
    gore.clear();
  });

  it('a co-op guest\'s copy (told) keeps its feet under the same fire, until the host\'s word drops it', () => {
    gore.clear();
    const o = spawn(160, 0, 0);
    o.stagger = 0.75;
    o.c.anim.stumble!(v(0, 0, -1), 0.5, B.chest);
    expect(gore.knockdown(o.c, {
      velocity: v(0, 0, -2.5), stumble: { seconds: 2.5, budget: standBudget(0.5), led: true, told: true }, hurt: 0.6, lie: 0.6, rise: 1.6,
      wound: { bone: B.chest, point: at(o.c, B.chest) },
    })).toBe(true);
    const dir = v(0, 0, -1);
    for (let f = 0; f < 60 * 3; f++) {
      if (f % 6 === 5) round(o, B.chest, dir, 20, 0.1);
      frame(o);
      expect(gore.downed(o.c)?.led, `frame ${f}`).toBe(true);
    }
    expect(gore.downed(o.c)!.strength).toBeGreaterThanOrEqual(StandTuning.toldFloor - 0.05);
    expect(gore.dropStanding(o.c)).toBe(true);
    expect(gore.downed(o.c)!.led).toBe(false);
    for (let f = 0; f < 60; f++) frame(o);
    expect(at(o.c, B.hips).y).toBeLessThan(0.6);
    gore.clear();
  });

  it('given back at once when its owner asks (a leap, a freeze), with the root where the owner has it', () => {
    gore.clear();
    const o = spawn(180, 0, 3);
    expect(stagger(o, v(0, 0, -1), 0.5)).toBe(true);
    for (let f = 0; f < 40; f++) frame(o);
    expect(gore.downed(o.c)!.led).toBe(true);
    expect(gore.giveBack(o.c)).toBe(true);
    expect(gore.downed(o.c)).toBeNull();
    expect(gore.handedBack(o.c)).toBe('stand');
    // The owner steered it this frame before gore ran; the root is where it was led to at gore's last look.
    expect(o.c.root.position.distanceTo(o.at)).toBeLessThan(0.08);
    expect(gore.giveBack(o.c)).toBe(false);
    gore.clear();
  });
});
