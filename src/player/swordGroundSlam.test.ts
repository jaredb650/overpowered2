/**
 * Shockwave sword ground-slam (Katana & Claymore):
 *  - Both Katana (`swordClip`) and Claymore (`greatswordClip`) animate a vertical `groundSlam` sink + hold + pull-out.
 *  - Landing with a shockwave (`player:slam`) while holding Katana or Claymore triggers `triggerGroundSlam` and chops
 *    enemies standing in the forward path of the blade (`slash` + vertical `slicePlaneNormal`, instant bisect for Claymore),
 *    while enemies outside the blade path receive radial shockwave crush damage instead.
 *  - Non-sword weapons do not trigger sword ground-slam or blade-path chopping.
 */
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { Ctx, DamageInfo, GameEvents } from '../core/contracts';
import type { EnemyInstance } from '../core/gameplay';
import { EventBus } from '../core/events';
import { MovementFeedback } from './feedback';
import { Anim } from '../weapons/viewmodels/def';
import { clip as katanaClip, clipPose, resetClip as resetKatanaClip } from '../weapons/viewmodels/models/swordClip';
import { claymoreClip, claymorePose, resetClaymoreClip } from '../weapons/viewmodels/models/greatswordClip';
import type { SwordSmear } from '../weapons/viewmodels/models/swordSmear';

function makeEnemy(uid: number, x: number, z: number): EnemyInstance {
  return {
    uid,
    id: 'trooper',
    alive: true,
    isBoss: false,
    health: 100,
    maxHealth: 100,
    armor: 0,
    position: new THREE.Vector3(x, 0, z),
    center: new THREE.Vector3(x, 1, z),
    yaw: 0,
  } as unknown as EnemyInstance;
}

describe('Katana & Claymore shockwave ground-slam', () => {
  it('Katana swordClip and Claymore greatswordClip animate groundSlam drive, sink, and recovery', () => {
    const fakeSmear = { follow: vi.fn(), fan: vi.fn(), glint: vi.fn() } as unknown as SwordSmear;
    const clock = { t: 0 };

    const sample = (label: 'katana' | 'claymore', p: number, dur: number, time: number) => {
      const a = new Anim();
      a.dt = 1 / 60;
      a.time = time;
      a.draw = 1;
      a.swing = 'groundSlam';
      a.swingP = p;
      a.swingSeconds = dur;
      a.impact = 0.14;
      a.recover = 0.22;
      if (label === 'katana') {
        katanaClip(a);
        return { y: clipPose()[1]!, pitch: clipPose()[3]!, sink: a.sink };
      }
      claymoreClip(a, fakeSmear, clock);
      return { y: claymorePose()[1]!, pitch: claymorePose()[3]!, sink: a.sink };
    };

    resetKatanaClip();
    const kWind = sample('katana', 0.04, 0.56, 1.0);
    const kHold = sample('katana', 0.45, 0.56, 1.25);
    const kEnd = sample('katana', 0.95, 0.56, 1.55);
    expect(kHold.y, 'katana drives downward into floor').toBeLessThan(kWind.y);
    expect(kHold.sink, 'katana sinks tip into floor during hold').toBeGreaterThan(0.1);
    expect(kEnd.sink, 'katana pulls tip back out before recovery').toBe(0);

    resetClaymoreClip();
    const cWind = sample('claymore', 0.04, 0.68, 2.0);
    const cHold = sample('claymore', 0.45, 0.68, 2.30);
    const cEnd = sample('claymore', 0.95, 0.68, 2.65);
    expect(cHold.y, 'claymore drives downward into floor').toBeLessThan(cWind.y);
    expect(cHold.sink, 'claymore sinks tip deeper into floor during hold').toBeGreaterThan(0.15);
    expect(cEnd.sink, 'claymore pulls tip back out before recovery').toBe(0);
  });

  it('Katana shockwave landing chops enemies in front along the blade path and crushes bystanders radially', () => {
    const events = new EventBus<GameEvents>();
    const hits: { uid: number; type: string; source: string; hasSlice: boolean; instant?: boolean; vaporize?: boolean }[] = [];
    const inFront = makeEnemy(1, 0, -2.0);
    const toSide = makeEnemy(2, 3.0, 0);
    const behind = makeEnemy(3, 0, 2.0);
    const list = [inFront, toSide, behind];
    const decalAdd = vi.fn();
    const markBloody = vi.fn();

    const ctx = {
      events,
      audio: { play: vi.fn(), playOneOf: vi.fn() },
      fx: {
        slam: vi.fn(),
        dust: vi.fn(),
        chips: vi.fn(),
        sparks: vi.fn(),
        ring: vi.fn(),
        slash: vi.fn(),
      },
      render: {
        post: { radialBlur: vi.fn(), chromatic: vi.fn() },
        decals: { add: decalAdd },
      },
      physics: { radialImpulse: vi.fn() },
      time: { elapsed: 1 },
      weapons: {
        current: 'sword',
        fitted: new Set<string>(),
        katanaSheath: { markBloody },
      },
      enemies: {
        query(center: THREE.Vector3, radius: number, out: EnemyInstance[]) {
          out.length = 0;
          for (const e of list) if (e.alive && e.position.distanceTo(center) <= radius) out.push(e);
          return out.length;
        },
        applyDamage(e: EnemyInstance, d: DamageInfo) {
          hits.push({
            uid: e.uid,
            type: d.type,
            source: d.source,
            hasSlice: d.slicePlaneNormal !== undefined,
            instant: d.sliceOpts?.instant,
            vaporize: d.vaporize,
          });
        },
      },
    } as unknown as Ctx;

    const player = {
      yaw: 0, // forward is -Z
      position: new THREE.Vector3(0, 0, 0),
      velocity: new THREE.Vector3(),
      grounded: true,
      sliding: false,
      wallRunning: false,
      crouched: false,
      speed: 0,
      stridePhase: 0,
      groundSurface: 'concrete',
      alive: true,
      mantling: false,
      vaulting: false,
      dashing: false,
      hanging: false,
      pipeClimbing: false,
      hangShimmy: 0,
      pipeVy: 0,
      dropAssassinating: false,
    };

    const fb = new MovementFeedback(ctx, player as never);
    fb.init();

    events.emit('player:slam', { impact: 8, position: new THREE.Vector3(0, 0, 0), radius: 5, big: true });

    const frontHit = hits.find(h => h.uid === 1);
    const sideHit = hits.find(h => h.uid === 2);
    const behindHit = hits.find(h => h.uid === 3);

    expect(frontHit).toBeDefined();
    expect(frontHit!.type).toBe('slash');
    expect(frontHit!.source).toBe('sword_slam');
    expect(frontHit!.hasSlice).toBe(true);
    // In-front enemy is NOT double-hit by radial crush
    expect(hits.filter(h => h.uid === 1)).toHaveLength(1);
    // Blade leaves a slash scar on the floor and coats the katana in blood
    expect(decalAdd.mock.calls.some(c => c[0] === 'slash')).toBe(true);
    expect(markBloody).toHaveBeenCalledWith(false);

    // Side and behind enemies receive standard radial slam crush damage
    expect(sideHit?.type).toBe('crush');
    expect(behindHit?.type).toBe('crush');
  });

  it('Claymore shockwave landing chops enemies in front with instant bisect and wider reach', () => {
    const events = new EventBus<GameEvents>();
    const hits: { uid: number; type: string; source: string; instant?: boolean }[] = [];
    const inFrontFar = makeEnemy(10, 0, -4.0); // beyond Katana big reach (3.5), within Claymore big reach (4.4)
    const decalAdd = vi.fn();

    const ctx = {
      events,
      audio: { play: vi.fn(), playOneOf: vi.fn() },
      fx: { slam: vi.fn(), dust: vi.fn(), chips: vi.fn(), sparks: vi.fn(), ring: vi.fn(), slash: vi.fn() },
      render: { post: { radialBlur: vi.fn(), chromatic: vi.fn() }, decals: { add: decalAdd } },
      physics: { radialImpulse: vi.fn() },
      time: { elapsed: 1 },
      weapons: {
        current: 'greatsword',
        fitted: new Set<string>(),
      },
      enemies: {
        query(_center: THREE.Vector3, _radius: number, out: EnemyInstance[]) {
          out.length = 0;
          out.push(inFrontFar);
          return 1;
        },
        applyDamage(e: EnemyInstance, d: DamageInfo) {
          hits.push({ uid: e.uid, type: d.type, source: d.source, instant: d.sliceOpts?.instant });
        },
      },
    } as unknown as Ctx;

    const player = {
      yaw: 0,
      position: new THREE.Vector3(0, 0, 0),
      velocity: new THREE.Vector3(),
      grounded: true,
      sliding: false,
      wallRunning: false,
      crouched: false,
      speed: 0,
      stridePhase: 0,
      groundSurface: 'concrete',
      alive: true,
      mantling: false,
      vaulting: false,
      dashing: false,
      hanging: false,
      pipeClimbing: false,
      hangShimmy: 0,
      pipeVy: 0,
      dropAssassinating: false,
    };

    const fb = new MovementFeedback(ctx, player as never);
    fb.init();

    events.emit('player:slam', { impact: 10, position: new THREE.Vector3(0, 0, 0), radius: 5, big: true });

    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({ uid: 10, type: 'slash', source: 'greatsword_slam', instant: true });
    expect(decalAdd.mock.calls.some(c => c[0] === 'slash')).toBe(true);
  });

  it('non-sword weapon shockwave landing does not chop or leave a floor slash decal', () => {
    const events = new EventBus<GameEvents>();
    const hits: { uid: number; type: string; source: string }[] = [];
    const inFront = makeEnemy(20, 0, -2.0);
    const decalAdd = vi.fn();

    const ctx = {
      events,
      audio: { play: vi.fn(), playOneOf: vi.fn() },
      fx: { slam: vi.fn(), dust: vi.fn(), chips: vi.fn(), sparks: vi.fn(), ring: vi.fn(), slash: vi.fn() },
      render: { post: { radialBlur: vi.fn(), chromatic: vi.fn() }, decals: { add: decalAdd } },
      physics: { radialImpulse: vi.fn() },
      time: { elapsed: 1 },
      weapons: {
        current: 'smg',
        fitted: new Set<string>(),
      },
      enemies: {
        query(_center: THREE.Vector3, _radius: number, out: EnemyInstance[]) {
          out.length = 0;
          out.push(inFront);
          return 1;
        },
        applyDamage(e: EnemyInstance, d: DamageInfo) {
          hits.push({ uid: e.uid, type: d.type, source: d.source });
        },
      },
    } as unknown as Ctx;

    const player = {
      yaw: 0,
      position: new THREE.Vector3(0, 0, 0),
      velocity: new THREE.Vector3(),
      grounded: true,
      sliding: false,
      wallRunning: false,
      crouched: false,
      speed: 0,
      stridePhase: 0,
      groundSurface: 'concrete',
      alive: true,
      mantling: false,
      vaulting: false,
      dashing: false,
      hanging: false,
      pipeClimbing: false,
      hangShimmy: 0,
      pipeVy: 0,
      dropAssassinating: false,
    };

    const fb = new MovementFeedback(ctx, player as never);
    fb.init();

    events.emit('player:slam', { impact: 9, position: new THREE.Vector3(0, 0, 0), radius: 5, big: true });

    expect(decalAdd.mock.calls.some(c => c[0] === 'slash')).toBe(false);
    expect(hits).toHaveLength(1);
    expect(hits[0]!.type).toBe('crush');
  });
});
