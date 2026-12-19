import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { archetypeById, rigFor } from '../characters/archetypes';
import { HumanoidAnimator } from '../characters/animation/HumanoidAnimator';
import { postureShape } from '../characters/animation/postures';
import { HumanoidBone as H } from '../characters/rig';
import { CG, type Ctx } from '../core/contracts';
import { Gore4 } from '../core/gore4';
import { Gore5 } from '../core/gore5';
import { Gore6 } from '../core/gore6';
import { groups, Physics } from '../physics/Physics';
import { makeCtx } from '../sandbox/harness';
import { createGoreSystem, type Gore } from './index';
import type { Rag } from './rag';
import { HUMAN_HEIGHT } from './rigInfo';
import { TestDummy } from './testDummy';

const vec = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
let physics: Physics;
let ctx: Ctx;
let gore: Gore;
const scene = new THREE.Scene();
beforeAll(async () => {
  physics = await Physics.create();
  ctx = makeCtx({ physics, render: { scene, decals: { add() {}, splat() {}, clear() {} } } as unknown as Ctx['render'] });
  gore = createGoreSystem(ctx);
  gore.init();
  physics.addStaticBox(vec(0, -0.5, 0), vec(650, 0.5, 400), null, 'concrete');
});

interface Take {
  height?: number;
  off?: boolean;
  scripted?: boolean;
  event?: 'remove' | 'impact' | 'takeover' | 'weaken' | 'drop' | 'minor' | 'late' | 'lateWeak' | 'jump' | 'tilt' | 'strain' | 'renew' | 'vanish';
  ledgeEnd?: number;
  next?: 'step' | 'flat' | 'blocked' | 'sensor' | 'void' | 'high' | 'rail' | 'drop';
  speed?: number;
  led?: boolean;
  side?: 1 | -1;
  weak?: boolean;
  hz?: number;
  wall?: 'side' | 'front';
  distance?: number;
  wallOff?: boolean;
  sensor?: boolean;
  miss?: boolean;
  told?: boolean;
  yaw?: number;
  narrow?: number;
  motion?: 'lift' | 'turn' | 'slide';
  off6?: boolean;
  sustain?: boolean;
  friction?: number;
}

// Separate stations so each collider can be left in place while the scene is reused.
let offset = 0;
function take({ height = 1.08, off, scripted, event, ledgeEnd = 1.15, speed = 1.65, led = true, side = 1,
  weak, hz = 60, wall, next, distance = 0.74, wallOff, sensor, miss, told, yaw = 0, narrow, motion, off6, sustain, friction }: Take = {}) {
  const dt = 1 / hz;
  const front = wall === 'front';
  const origin = vec(offset, 0, 0);
  const facing = new THREE.Quaternion().setFromAxisAngle(vec(0, 1, 0), yaw);
  const toward = (front ? vec(0, 0, 1) : vec(side, 0, 0)).applyQuaternion(facing);
  if (wall) height = 2.2;
  const center = front ? vec(offset, height / 2, distance + 0.25) :
    vec(offset + side * (wall ? distance + 0.25 : narrow ?? 0.68), height / 2, ledgeEnd - 0.7);
  center.sub(origin).applyQuaternion(facing).add(origin);
  const half = vec(front ? 0.7 : narrow ? 0.055 : 0.25, height / 2, front ? 0.25 : 0.7);
  const R = physics.R;
  const mover = motion && motion !== 'turn' ? physics.world.createRigidBody(
    R.RigidBodyDesc.kinematicPositionBased().setTranslation(center.x, center.y, center.z).setRotation(facing)) : null;
  const box = mover ? physics.world.createCollider(R.ColliderDesc.cuboid(half.x, half.y, half.z)
    .setCollisionGroups(groups(CG.World, 0xffff)).setFriction(0.8), mover)
    : physics.addStaticBox(center, half, facing, 'concrete');
  if (sensor) box.setSensor(true);
  if (friction != null) box.setFriction(friction);
  if (next && next !== 'void') {
    const z = ledgeEnd + 0.055, depth = next === 'rail' ? 0.045 : 0.87;
    const at = vec(side * 0.68, height - 0.05 + (next === 'high' ? 0.165 : next === 'step' ? -0.048 : 0), z + depth/2)
      .applyQuaternion(facing).add(origin);
    const second = physics.addStaticBox(at, vec(0.25,0.05,depth/2), facing, 'metal');
    if (next === 'sensor') second.setSensor(true);
    if (next === 'blocked') physics.addStaticBox(vec(0.37*side, 1.2, z+0.2).applyQuaternion(facing).add(origin),
      vec(0.02,0.35,0.16), facing, 'metal');
  }
  physics.flushQueries();
  const def = archetypeById('trooper');
  const c = new TestDummy(rigFor(def));
  scene.add(c.root);
  c.root.position.copy(origin);
  c.root.quaternion.copy(facing);
  const anim = new HumanoidAnimator(c.bones, c.rig, def, c.root, c.severed, () => false);
  (c as { anim: unknown }).anim = anim;
  const pos = origin.clone();
  const forward = vec(wall === 'side' ? side * 0.7 : 0, 0, 1).normalize();
  const input = { speed: 0, moveX: forward.x, moveZ: forward.z, aimYaw: 0, aimPitch: 0, grounded: true };
  for (let i = 0; i < 30; i++) {
    anim.setLocomotion(input);
    anim.update(dt, 0);
  }
  c.root.updateMatrixWorld(true);
  if (scripted) anim.scriptPosture(postureShape('bound'));
  forward.applyQuaternion(facing);
  anim.stumble(forward, 0.5, H.chest);
  const prior = Gore4.balance;
  const priorWall = Gore5.support;
  const prior6 = Gore6.support;
  Gore6.support = !off6;
  Gore4.balance = !off;
  Gore5.support = !wallOff;
  try {
    expect(gore.knockdown(c, {
      velocity: forward.clone().multiplyScalar(speed), stumble: { seconds: 2.5, budget: 0.85, led, told },
      strength: weak ? { legL: 1, legR: 1, armL: 0, armR: 1, trunk: 1, neck: 1 } : undefined,
    })).toBe(true);
    const owned = (gore as unknown as { owned: Map<TestDummy, { rag: Rag }> }).owned;
    const rag = owned.get(c)!.rag;
    const drive = rag.muscle!.collapse!;
    const arm = rag.partFor(side > 0 ? H.foreArmL : H.foreArmR);
    const before = vec().copy(arm.body.invPrincipalInertia());
    const knuckle = vec(), first = vec();
    const hand = c.bones[side > 0 ? H.handL : H.handR]!;
    const hips = c.bones[H.hips]!;
    if (miss) rag.handCollider(side > 0 ? H.handL : H.handR)!.setSolverGroups(0);
    const shoulder = vec();
    let shifted = false, loadedAgain = 0, inFlight = 0, transitionSpeed = 0;
    let regained = 0, interrupted = false, maxPressure = 0;
    let acted = false, reached = false, lost = false, maxLoad = 0, impulse = 0, minGap = Infinity, low = Infinity;
    let hold = 0, jointGap = 0, maxGap = 0, slip = 0;
    let lastLift = 0, lowerSpeed = 0, carried = 0;
    const initial = vec();
    let maxPush = 0, descent = 0, peak = -Infinity, retreat = 0, withdrawal = 0;
    for (let i = 0; i < hz * 2 && gore.downed(c); i++) {
      const support = drive.handSupport;
      const ready = event === 'vanish' ? support?.transferred && support.phase === 'reach' :
        event === 'late' || event === 'lateWeak' ? support?.phase === 'release' : support?.phase === 'hold' && support.load > 0.25;
      if (event && !acted && ready) {
        acted = true;
        if (event === 'takeover') anim.scriptPosture(postureShape('bound'));
        if (event === 'remove' || event === 'vanish') physics.world.removeCollider(box, true);
        if (event === 'weaken' || event === 'lateWeak') gore.setStrength(c, { armL: 0, armR: 1, legL: 1, legR: 1, trunk: 1, neck: 1 });
        if (event === 'drop') {
          // No new impulse. The fall must start with exactly this motion.
          const v = vec().copy(arm.body.linvel());
          const w = vec().copy(arm.body.angvel());
          expect(v.length()).toBeGreaterThan(0.1);
          expect(gore.dropStanding(c)).toBe(true);
          expect(support?.phase).toBe('done');
          expect(vec().copy(arm.body.linvel())).toEqual(v);
          expect(vec().copy(arm.body.angvel())).toEqual(w);
        }
        if (event === 'strain') gore.setStrength(c, { armL: 0.52, armR: 0.52, legL: 1, legR: 1, trunk: 1, neck: 1 });
        if (event === 'minor' || event === 'renew') gore.knockdown(c, { cost: 0.1 });
        if (event === 'impact' || event === 'late') {
          const point = c.bones[H.chest]!.getWorldPosition(vec());
          gore.knockdown(c, { impulses: [{ bone: H.chest, point, impulse: vec(-110, 0, 0) }], cost: 0.95 });
        }
      }
      ctx.time.tick(dt);
      if (motion && box.isValid()) {
        const time = (i + 1) * dt;
        const jump = acted && event === 'jump' ? 0.27 : 0;
        const tilt = acted && event === 'tilt' ? 0.33 : 0;
        if (mover) {
          const at = center.clone().add(motion === 'lift' ? vec(0, time * 0.19 + jump) : vec(0, 0, time * 0.31 + jump));
          if (jump) mover.setTranslation(at, true);
          mover.setNextKinematicTranslation(at);
          if (tilt) mover.setRotation(new THREE.Quaternion().setFromAxisAngle(vec(1), tilt), true);
          if (tilt || jump) physics.world.propagateModifiedBodyPositionsToColliders();
        } else box.setRotation(new THREE.Quaternion().setFromAxisAngle(vec(0, 1), yaw - time * 0.38 - jump));
      }
      if (led) {
        if (!sustain || i * dt >= 0.7) speed *= Math.exp(-2.6 * dt);
        pos.addScaledVector(forward, speed * dt);
        if (front || (sustain && wall)) pos.addScaledVector(toward, Math.min(0, distance - 0.35 - pos.dot(toward) + origin.dot(toward)));
        input.speed = speed;
        anim.setLocomotion(input);
        gore.steer(c, pos, yaw, i * dt < (sustain ? 1.05 : 0.7));
        gore.prePhysics(dt);
      }
      physics.step(dt);
      gore.update();
      c.root.updateMatrixWorld(true);
      const plant = drive.handSupport;
      if (plant) {
        if (plant.phase === 'hold') maxPressure = Math.max(maxPressure, plant.pressure);
        else expect(plant.pressure).toBe(0);
        if (plant.loss) {
          expect(plant.spring).toBe(0);
          expect(plant.load).toBe(0);
          expect(plant.wall?.push ?? 0).toBe(0);
        }
      }
      if (plant?.transferred) {
        shifted = true;
        if (plant.phase === 'reach') {
          expect(plant.load).toBe(0);
          inFlight++;
          transitionSpeed = Math.max(transitionSpeed, plant.velocity.length());
          if (next === 'drop') {
            gore.dropStanding(c);
            expect(plant.spring).toBe(0);
          }
        } else if (plant.phase === 'hold') loadedAgain += plant.impulse;
      }
      if (plant && !initial.lengthSq()) initial.copy(plant.point);
      if (acted && event === 'renew') {
        if (plant?.loss === 'impact' && !plant.spring && !plant.load) interrupted = true;
        if (interrupted && plant?.phase === 'hold') regained += plant.impulse;
      } else if (acted && event !== 'strain') expect(plant?.spring).toBe(0);
      expect(anim.balancePlant).toBeNull();
      if (gore.downed(c)) {
        expect(owned.get(c)?.rag).toBe(rag);
        jointGap = Math.max(jointGap, rag.jointGap());
        if (!gore.downed(c)?.standing) lost = true;
      }
      const hit = c.rig.bones[side > 0 ? H.handL : H.handR]!.hit!;
      // Distal hit radius under the rendered hand, independent of the Rapier contact report.
      knuckle.set(...hit.to).applyMatrix4(hand.matrixWorld);
      const clearance = (wall ? (plant?.wall && motion ? knuckle.clone().sub(plant.point).dot(plant.wall.normal) :
        distance + origin.dot(toward) - knuckle.dot(toward)) : knuckle.y - height - (motion === 'lift' ? (i + 1) * dt * 0.19 : 0)) - hit.radius;
      const gap = Math.abs(clearance);
      const hip = hips.getWorldPosition(vec()).y;
      if (i * dt < 0.5) low = Math.min(low, hip);
      if (plant?.blend) reached = true;
      if (plant?.phase === 'reach') {
        lowerSpeed = Math.max(lowerSpeed, (lastLift - plant.lift) / dt * HUMAN_HEIGHT / rag.info.rig.height);
        lastLift = plant.lift;
      }
      if (wall) {
        c.bones[side > 0 ? H.upperArmL : H.upperArmR]!.getWorldPosition(shoulder);
        const lean = shoulder.sub(drive.ghost).dot(toward);
        if (plant?.phase === 'hold') peak = Math.max(peak, lean);
        if (plant?.wall?.push) retreat = Math.max(retreat, peak - lean);
        if (plant?.phase === 'release' && !plant.loss) withdrawal = Math.max(withdrawal, clearance);
      }
      if (plant?.phase !== 'hold') continue;
      carried = Math.max(carried, initial.distanceTo(plant.point));
      expect(vec().copy(arm.body.invPrincipalInertia()).distanceTo(before)).toBeLessThan(1e-4);
      if (!hold) first.copy(knuckle);
      slip = Math.max(slip, Math.hypot(knuckle.x - first.x, knuckle.z - first.z));
      hold += dt;
      impulse += plant.impulse;
      maxLoad = Math.max(maxLoad, plant.load);
      maxPush = Math.max(maxPush, plant.wall?.push ?? 0);
      descent = Math.max(descent, first.y - knuckle.y);
      maxGap = Math.max(maxGap, gap);
      minGap = Math.min(minGap, gap);
    }
    if (event) expect(acted).toBe(true);
    const out = { maxPressure, regained, interrupted, shifted, loadedAgain, inFlight, transitionSpeed, reached, hold, maxGap, slip, maxLoad, maxPush, descent, retreat, withdrawal, minGap, low, impulse,
      jointGap, lowerSpeed, lost, loss: drive.handSupport?.loss, back: gore.handedBack(c), carried };
    if (process.env.LOG) console.log(JSON.stringify(out));
    return out;
  } finally {
    offset += 5;
    Gore4.balance = prior;
    Gore5.support = priorWall;
    Gore6.support = prior6;
    if (mover) physics.world.removeRigidBody(mover);
    gore.clear();
    scene.remove(c.root);
  }
}

describe('a living character braces on a ledge', () => {
  it.each([30, 60, 120])('loads the near arm and recovers at %i Hz', hz => {
    const r = take({ hz });
    expect(r.impulse).toBeGreaterThan(2);
    expect(r.maxGap).toBeLessThan(0.03);
    expect(r.jointGap).toBeLessThan(0.025);
    // The position target on the way down obeys the same bound as its feed-forward velocity.
    expect(r.lowerSpeed).toBeGreaterThan(0.7);
    expect(r.lowerSpeed).toBeLessThanOrEqual(1.4);
    expect(r.hold).toBeGreaterThan(0.16);
    expect(r.hold).toBeLessThan(0.26);
    expect(r.maxLoad).toBeGreaterThan(0.9);
    expect(r.loss).toBeNull();
    expect(r.lost).toBe(false);
    expect(r.back).toBe('stand');
  });

  it('follows either side and the ordinary unled stumble', () => {
    for (const options of [{ side: -1 as const }, { led: false }, { height: 0.94 }, { height: 1.19 }]) {
      const r = take(options);
      expect(r.impulse).toBeGreaterThan(2);
      expect(r.maxGap).toBeLessThan(0.035);
      expect(r.maxLoad).toBeGreaterThan(0.9);
      expect(r.back).toBe('stand');
    }
  });

  it('the hips yield further than a stagger against the same collider with the feature off', () => {
    const baseline = take({ off: true });
    const plant = take();
    expect(baseline.reached).toBe(false);
    expect(plant.low).toBeLessThan(baseline.low - 0.02);
    expect(plant.slip).toBeGreaterThan(0.005);
    expect(plant.slip).toBeLessThan(0.12);
  });

  it('the supporting hand slides off the end of a short ledge', () => {
    const r = take({ ledgeEnd: 0.35 });
    expect(r.maxLoad).toBeGreaterThan(0.5);
    expect(r.loss).toBe('edge');
    expect(r.hold).toBeLessThan(0.20);
  });

  it('a vanishing support ends the hold on the next sample', () => {
    const r = take({ event: 'remove' });
    expect(r.loss).toBe('edge');
    expect(r.impulse).toBeGreaterThan(0);
    expect(r.hold).toBeLessThan(0.08);
    expect(r.back).toBe('stand');
  });

  it('a second impact interrupts the recovery and the same rag falls', () => {
    const r = take({ event: 'impact' });
    expect(r.loss).toBe('impact');
    expect(r.impulse).toBeGreaterThan(0);
    expect(r.hold).toBeLessThan(0.08);
    expect(r.lost).toBe(true);
    expect(r.back).toBeNull();
  });

  it('does not preempt scripted poses, and yields immediately on a takeover', () => {
    expect(take({ scripted: true }).reached).toBe(false);
    expect(take({ event: 'takeover' }).loss).toBe('pose');
  });

  it('rejects an unusable arm, a floor step, a tall wall and a stationary body', () => {
    for (const options of [{ weak: true }, { height: 0.3 }, { height: 2.2 }, { speed: 0 }]) {
      expect(take(options).reached).toBe(false);
    }
  });
});

describe('a living character braces on a wall', () => {
  it.each(['side', 'front'] as const)('slides and pushes away from a %s wall', wall => {
    const variants: Take[] = [{ hz: 30 }, { hz: 60 }, { hz: 120 }, { led: false }];
    if (wall === 'side') variants.push({ side: -1 }, { yaw: 0.85 });
    for (const variant of variants) {
      const r = take({ wall, ...variant });
      expect(r.impulse).toBeGreaterThan(2);
      expect(r.hold).toBeGreaterThan(0.25);
      expect(r.maxGap).toBeLessThan(0.035);
      expect(r.jointGap).toBeLessThan(0.03);
      expect(r.maxLoad).toBeGreaterThan(0.6);
      expect(r.descent).toBeGreaterThan(0.025);
      expect(r.maxPush).toBeGreaterThan(0.8);
      expect(r.retreat).toBeGreaterThan(0.075);
      if (variant.led !== false) expect(r.withdrawal).toBeGreaterThan(0.07);
      expect(r.loss).toBeNull();
      expect(r.back).toBe('stand');
    }
  });

  it('requires an impulse at the hand even when the forearm can touch the same wall', () => {
    const r = take({ wall: 'side', miss: true });
    expect(r.reached).toBe(true);
    expect(r.loss).toBe('miss');
    expect(r.hold).toBe(0);
    expect(r.maxPush).toBe(0);
  });

  it('loses the edge when the hand slides past the end of a short panel', () => {
    const r = take({ wall: 'side', ledgeEnd: 0.46 });
    expect(r.impulse).toBeGreaterThan(0);
    expect(r.hold).toBeLessThan(0.22);
    expect(r.loss).toBe('edge');
  });

  it('ignores sensors, distant faces, guest copies, unavailable arms and opt-outs', () => {
    for (const options of [{ sensor: true }, { distance: 1.6 }, { told: true }, { scripted: true },
      { weak: true }, { off: true }, { wallOff: true }]) expect(take({ wall: 'side', ...options }).reached).toBe(false);
    expect(take({ wallOff: true }).maxLoad).toBeGreaterThan(0.9);
  });

  it.each([['remove', 'edge'], ['takeover', 'pose'], ['weaken', 'arm'], ['minor', 'impact']] as const)(
    'releases on %s and keeps its footing without a late push', (event, loss) => {
      const r = take({ wall: 'side', event });
      expect(r.loss).toBe(loss);
      expect(r.impulse).toBeGreaterThan(0);
      expect(r.hold).toBeLessThan(0.12);
      expect(r.maxPush).toBe(0);
      expect(r.back).toBe('stand');
    },
  );

  it('stops drawing back the hand if the arm becomes unusable after pushing', () => {
    const r = take({ wall: 'side', event: 'lateWeak' });
    expect(r.maxPush).toBeGreaterThan(0.8);
    expect(r.loss).toBe('arm');
    expect(r.back).toBe('stand');
  });

  it.each(['drop', 'impact', 'late'] as const)('continues into a fall on the same body after %s', event => {
    const r = take({ wall: 'side', event });
    expect(r.loss).toBe('impact');
    expect(r.impulse).toBeGreaterThan(0);
    expect(r.maxPush).toBe(event === 'late' ? 1 : 0);
    expect(r.lost).toBe(true);
    expect(r.back).toBeNull();
  });
});

describe('furniture and moving world faces', () => {
  it('finds a narrow rail beside the elbow as well as a low desk', () => {
    for (const options of [{ height: 0.74 }, { narrow: 0.41 }, { narrow: 0.41, side: -1 as const }]) {
      const old = take({ ...options, off6: true });
      const plant = take(options);
      expect(old.hold).toBe(0);
      expect(plant.impulse).toBeGreaterThan(2);
      expect(plant.maxGap).toBeLessThan(0.035);
      expect(plant.jointGap).toBeLessThan(0.03);
      expect(plant.back).toBe('stand');
    }
  });
  it('follows the contact on a rising desk, a sliding top and a swinging panel', () => {
    for (const motion of ['lift', 'slide', 'turn'] as const) {
      const options: Take = { motion, wall: motion === 'turn' ? 'side' : undefined };
      const plant = take(options);
      expect(plant.impulse).toBeGreaterThan(2);
      expect(plant.carried).toBeGreaterThan(0.05);
      expect(plant.maxGap).toBeLessThan(0.035);
      expect(plant.jointGap).toBeLessThan(0.03);
      expect(plant.back).toBe('stand');
      expect(plant.loss).toBeNull();
    }
  });
  it('yields at once to discontinuous motion or interruption, and leaves guest copies alone', () => {
    for (const event of ['jump', 'tilt', 'remove', 'impact', 'takeover', 'drop'] as const) {
      const p = take({ motion: 'slide', event });
      expect(p.hold).toBeLessThan(0.09);
      expect(p.loss).toBe(event === 'takeover' ? 'pose' : event === 'impact' || event === 'drop' ? 'impact' : 'edge');
    }
    for (const option of [{ sensor: true }, { told: true }, { off6: true }]) expect(take({ motion: 'slide', ...option }).reached).toBe(false);
  });
  it('does not load a moving surface through the elbow or a disabled palm', () => {
    const miss = take({ motion: 'slide', miss: true });
    expect(miss.reached).toBe(true);
    expect(miss.loss).toBe('miss');
    expect(miss.impulse).toBe(0);
    expect(miss.hold).toBe(0);
    const arm = take({ motion: 'slide', event: 'weaken' });
    expect(arm.loss).toBe('arm');
    expect(arm.hold).toBeLessThan(0.09);
  });
});

describe('momentum across two successive supports', () => {
  it.each([30, 60, 120])('loads the new face at %i Hz, leaving the hand unloaded in flight', hz => {
    const r = take({ next: 'flat', ledgeEnd: 0.35, hz });
    expect(r.shifted).toBe(true);
    expect(r.inFlight).toBeGreaterThan(2);
    expect(r.loadedAgain).toBeGreaterThan(0.3);
    expect(r.jointGap).toBeLessThan(0.03);
    expect(r.back).toBe('stand');
  });

  it('can reach an offset lower tread on either side of a rotated character', () => {
    for (const side of [-1, 1] as const) {
      const r = take({ next: 'step', ledgeEnd: 0.35, side, yaw: 0.62 });
      expect(r.shifted).toBe(true);
      expect(r.loadedAgain).toBeGreaterThan(0.3);
      expect(r.jointGap).toBeLessThan(0.03);
    }
    expect(take({ next: 'step', ledgeEnd: 0.35, off6: true }).shifted).toBe(false);
  });

  it.each(['void','sensor','high','blocked','rail'] as const)('never transfers to %s', next => {
    expect(take({ next, ledgeEnd: 0.35 }).shifted).toBe(false);
  });

  it('carries no stored force across a fresh interruption', () => {
    const r = take({ next: 'drop', ledgeEnd: 0.35 });
    expect(r.shifted).toBe(true);
    expect(r.loadedAgain).toBe(0);
    expect(r.lost).toBe(true);
  });
});

describe('a sustained stumble along cover', () => {
  const moving = { sustain: true, speed: 1.2 };

  it.each([30, 60, 120])('replants on the same desk or rail at %i Hz and needs a fresh reaction', hz => {
    for (const narrow of [undefined, 0.41]) {
      const r = take({ ...moving, hz, narrow });
      expect(r.shifted).toBe(true);
      expect(r.inFlight).toBeGreaterThan(2);
      expect(r.loadedAgain).toBeGreaterThan(0.3);
      expect(r.maxPressure).toBeGreaterThan(0);
      expect(r.jointGap).toBeLessThan(0.03);
      expect(r.back).toBe('stand');
      if (!narrow) expect(r.hold).toBeGreaterThan(0.4);
    }
  });

  it('abandons the second reach if cover disappears mid-flight', () => {
    const r = take({ ...moving, event: 'vanish' });
    expect(r.shifted).toBe(true);
    expect(r.loadedAgain).toBe(0);
    expect(r.loss).toBe('edge');
    expect(r.back).toBe('stand');
  });

  it('keeps a loaded palm on the wall longer and gets less purchase on a slick face', () => {
    const wall = { ...moving, wall: 'side' as const };
    const ordinary = take({ wall: 'side' });
    const held = take(wall);
    const slick = take({ ...wall, friction: 0.01 });
    expect(held.hold).toBeGreaterThan(ordinary.hold + 0.1);
    expect(held.maxPush).toBeGreaterThan(0.8);
    expect(slick.maxPush).toBeLessThan(held.maxPush - 0.2);
    expect(slick.maxLoad).toBeLessThan(held.maxLoad);
    expect(held.back).toBe('stand');
  });

  it('can lose a loaded arm to partial injury before a push or replant', () => {
    for (const wall of [undefined, 'side'] as const) {
      const r = take({ ...moving, wall, event: 'strain' });
      expect(r.impulse).toBeGreaterThan(0);
      expect(r.loss).toBe('overload');
      expect(r.shifted).toBe(false);
      expect(r.maxPush).toBeLessThan(0.1);
      expect(r.back).toBe('stand');
    }
  });

  it('releases on a renewed hit, then catches the continuing stumble from scratch', () => {
    const r = take({ ...moving, event: 'renew' });
    expect(r.interrupted).toBe(true);
    expect(r.regained).toBeGreaterThan(1);
    expect(r.jointGap).toBeLessThan(0.03);
    expect(r.back).toBe('stand');
  });
});
