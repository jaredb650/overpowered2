/**
 * A cavitating round that bursts a head (gore/index.ts `burstHead`, gore/cavitation.ts `headBeat`): the head stays on
 * and balloons for a beat of world time, then bursts once. Sounds are on the hit frame; slow motion stretches the beat;
 * a second round meanwhile neither bursts it again nor cuts it off; the slider at 0 bursts it at once, as it always did.
 */
import * as THREE from 'three';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { HumanoidBone as H, humanoidRig } from '../characters/rig';
import type { AudioSystem, Ctx, DamageInfo, PlayOptions } from '../core/contracts';
import { Physics } from '../physics/Physics';
import { makeCtx } from '../sandbox/harness';
import { CavitationTuning, headBurstSwell } from './cavitation';
import { createGoreSystem, type Gore } from './index';
import { TestDummy } from './testDummy';

let ctx: Ctx;
let gore: Gore;
const scene = new THREE.Scene();
const bursts: number[] = [];
const sounds: string[] = [];
const strength = CavitationTuning.strength;

/** A body that takes cavity pulses as a real one does (`Character.cavitate`), recording them. */
type Swelling = TestDummy & { pulses: { bone: number; height: number; girth: number; hold: string }[] };

function body(x = 0): Swelling {
  const c = new TestDummy(humanoidRig('human')) as Swelling;
  c.root.position.set(x, 0, 0);
  scene.add(c.root);
  c.root.updateMatrixWorld(true);
  c.pulses = [];
  (c as unknown as { cavitate: (...a: unknown[]) => boolean }).cavitate = (bone, _p, _d, _s, height, _r, _reach, girth, hold) => {
    c.pulses.push({ bone: bone as number, height: height as number, girth: girth as number, hold: hold as string });
    return true;
  };
  return c;
}

const awl = (c: TestDummy, source = 'awl'): DamageInfo => ({
  amount: 200, type: 'bullet', point: c.root.position.clone().setY(1.65), dir: new THREE.Vector3(0, 0, -1), force: 40,
  source, bone: H.head, region: 'head',
});

/** Frames pass until the world clock reads `at` (the hit-stop and slow motion slow it), gore updating as the game does. */
function runUntil(at: number, frame = 1 / 120): void {
  for (let i = 0; i < 100000 && ctx.time.elapsed < at - 1e-9; i++) {
    ctx.time.tick(frame);
    gore.update();
  }
}

/** Real seconds pass, a frame at a time, gore updating as the game does. */
function run(seconds: number, frame = 1 / 120): void {
  for (let t = 0; t < seconds - 1e-9; t += frame) {
    ctx.time.tick(frame);
    gore.update();
  }
}

beforeAll(async () => {
  const physics = await Physics.create();
  ctx = makeCtx({
    physics,
    render: { scene, decals: { add() {}, splat() {}, clear() {} } } as unknown as Ctx['render'],
    fx: new Proxy({}, {
      get: (_, name) => name === 'headBurst' ? () => { bursts.push(ctx.time.elapsed); } : () => null,
    }) as unknown as Ctx['fx'],
    audio: { play: (id: string, _o: PlayOptions = {}) => { sounds.push(id); }, playOneOf: () => {} } as unknown as AudioSystem,
  });
  gore = createGoreSystem(ctx);
  gore.init();
});

beforeEach(() => {
  gore.clear();
  bursts.length = 0;
  sounds.length = 0;
  CavitationTuning.strength = 1;
  ctx.time.tick(1 / 60);
});

afterEach(() => {
  CavitationTuning.strength = strength;
  gore.clear();
});

describe('a head a cavitating round bursts', () => {
  it('stays on and balloons for the beat, sounds on the hit frame, then bursts once at the peak', () => {
    const c = body();
    const hitAt = ctx.time.elapsed;
    gore.headshot(c, awl(c), undefined, 'burst');
    // The hit frame: the burst's sounds, the head still on and swelling, nothing burst yet.
    expect(sounds).toContain('head_burst');
    expect(c.severed.has('head')).toBe(false);
    expect(gore.headGoing?.(c)).toBe(true);
    expect(bursts).toHaveLength(0);
    expect(c.pulses).toHaveLength(1);
    expect(c.pulses[0]!.bone).toBe(H.head);
    expect(c.pulses[0]!.hold).toBe('body');
    // Not before the beat is over (world time: the hit-stop holds it a little longer at full speed)...
    runUntil(hitAt + CavitationTuning.headBeat - 0.01);
    expect(bursts).toHaveLength(0);
    expect(c.severed.has('head')).toBe(false);
    // ...and at it: the head bursts, once, and is gone.
    runUntil(hitAt + CavitationTuning.headBeat + 0.01);
    expect(bursts).toHaveLength(1);
    expect(bursts[0]! - hitAt).toBeGreaterThanOrEqual(CavitationTuning.headBeat - 1e-6);
    expect(bursts[0]! - hitAt).toBeLessThan(CavitationTuning.headBeat + 0.01);
    expect(c.severed.has('head')).toBe(true);
    expect(gore.headGoing?.(c)).toBe(false);
    run(0.2);
    expect(bursts).toHaveLength(1);
  });

  it('is short: the beat is a few hundredths of a second of world time, at the swell\'s peak', () => {
    expect(CavitationTuning.headBeat).toBeGreaterThanOrEqual(0.03);
    expect(CavitationTuning.headBeat).toBeLessThanOrEqual(0.06);
    expect(CavitationTuning.headBeat).toBeGreaterThanOrEqual(CavitationTuning.rise * 0.75);
  });

  it('runs on the world clock: slow motion stretches it', () => {
    const c = body();
    ctx.time.pushScale('test-slow', 0.1, 0, 0);
    run(0.05); // let the slow motion take hold
    gore.headshot(c, awl(c), undefined, 'burst');
    // A tenth speed: twice the beat in real seconds passes and the head is still on.
    run(CavitationTuning.headBeat * 2 + 0.03);
    expect(bursts).toHaveLength(0);
    ctx.time.popScale('test-slow');
    run(1);
    expect(bursts).toHaveLength(1);
  });

  it('a second round meanwhile neither bursts it again nor cuts it off', () => {
    const c = body();
    gore.headshot(c, awl(c), undefined, 'burst');
    gore.headshot(c, awl(c), undefined, 'burst');
    expect(c.pulses).toHaveLength(1);
    expect(gore.sever(c, 'head', awl(c))).toBeNull();
    expect(c.severed.has('head')).toBe(false);
    // Rounds into the corpse's head meanwhile (gore's own corpse hits, aimed at the head bone) are let be.
    const head = c.bones[H.head]!.getWorldPosition(new THREE.Vector3());
    const from = head.clone().add(new THREE.Vector3(0, 0, 3));
    const into = new THREE.Vector3(0, 0, -1);
    let struck = 0;
    for (let i = 0; i < 6; i++) {
      const hit = gore.raycastCorpses(from, into, 6);
      if (!hit || hit.region !== 'head') continue;
      struck++;
      gore.damageCorpse(hit, { ...awl(c), amount: 400, point: hit.point.clone() });
    }
    expect(struck).toBeGreaterThan(0);
    expect(c.severed.has('head')).toBe(false);
    run(CavitationTuning.headBeat + 0.1);
    expect(bursts).toHaveLength(1);
    gore.headshot(c, awl(c), undefined, 'burst');
    run(0.1);
    expect(bursts).toHaveLength(1);
  });

  it('bursts at once with the slider off, for a round that does not cavitate, and for a body that cannot swell', () => {
    CavitationTuning.strength = 0;
    const a = body();
    gore.headshot(a, awl(a), undefined, 'burst');
    expect(bursts).toHaveLength(1);
    expect(a.severed.has('head')).toBe(true);
    CavitationTuning.strength = 1;
    const b = body(2);
    gore.headshot(b, { ...awl(b, 'shotgun'), type: 'pellet' }, undefined, 'burst');
    expect(bursts).toHaveLength(2);
    const plain = new TestDummy(humanoidRig('human'));
    plain.root.position.set(4, 0, 0);
    scene.add(plain.root);
    plain.root.updateMatrixWorld(true);
    gore.headshot(plain, awl(plain), undefined, 'burst');
    expect(bursts).toHaveLength(3);
  });

  it('bursts at once when the round was stopped by a fitted plate on the head (it stays on and does not swell)', () => {
    const c = body();
    const d = awl(c);
    d.surface = { point: d.point.clone(), normal: new THREE.Vector3(0, 0, 1), part: 0, mask: 0 };
    gore.headshot(c, d, undefined, 'burst');
    expect(bursts).toHaveLength(1);
    expect(c.pulses).toHaveLength(0);
  });

  it('drops a head whose body is gibbed meanwhile: it goes with the rest, no second burst', () => {
    const c = body();
    gore.headshot(c, awl(c), undefined, 'burst');
    gore.gib(c, c.root.position.clone().setY(1), 30, awl(c));
    expect(gore.headGoing?.(c)).toBe(false);
    const before = bursts.length;
    run(CavitationTuning.headBeat + 0.1);
    expect(bursts.length).toBe(before);
  });
});

describe('how big a head swells', () => {
  it('about 1.45 times for the Awl at 1x, more with the slider, held under the fold cap; a pistol not at all', () => {
    const out = { height: 0, width: 0, girth: 0, reach: 0 };
    const r = 0.11;
    CavitationTuning.strength = 1;
    const one = headBurstSwell(1.6, 1, r, out)!.height;
    // The balloon's push at the skull's edge is about 0.9 of its height: a 20 cm head grows about 4 to 5 cm a side.
    expect(one).toBeGreaterThan(0.04);
    expect(one).toBeLessThan(0.06);
    CavitationTuning.strength = 10;
    expect(headBurstSwell(1.6, 1, r, out)!.height).toBeCloseTo(CavitationTuning.foldCap * r * CavitationTuning.headGirth, 6);
    CavitationTuning.strength = 1;
    expect(headBurstSwell(0.2, 1, r, out)).toBeNull();
    CavitationTuning.strength = 0;
    expect(headBurstSwell(1.6, 1, r, out)).toBeNull();
  });
});
