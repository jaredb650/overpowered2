/**
 * A cavitating round that bursts a head (gore/index.ts `burstHead`, gore/cavitation.ts `headBeat`): the head stays on
 * and balloons for a beat of world time, then bursts once. Sounds are on the hit frame; slow motion stretches the beat;
 * a second round meanwhile neither bursts it again nor cuts it off; the slider at 0 bursts it at once, as it always did.
 */
import * as THREE from 'three';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { HumanoidBone as H, humanoidRig } from '../characters/rig';
import type { AudioSystem, Ctx, DamageInfo, PlayOptions } from '../core/contracts';
import { Physics } from '../physics/Physics';
import { makeCtx } from '../sandbox/harness';
import { CAVITY, CavitationTuning, cavityOf, headBurstCavity, headBurstSwell } from './cavitation';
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

  it('bursts at once with the slider off, and for a body that cannot swell', () => {
    CavitationTuning.strength = 0;
    const a = body();
    gore.headshot(a, awl(a), undefined, 'burst');
    expect(bursts).toHaveLength(1);
    expect(a.severed.has('head')).toBe(true);
    CavitationTuning.strength = 1;
    const plain = new TestDummy(humanoidRig('human'));
    plain.root.position.set(4, 0, 0);
    scene.add(plain.root);
    plain.root.updateMatrixWorld(true);
    gore.headshot(plain, awl(plain), undefined, 'burst');
    expect(bursts).toHaveLength(2);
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

/** A head burst by `type`/`source` with no cavity of its own; `dir` as the hit gives it. */
const hit = (c: TestDummy, type: DamageInfo['type'], source: string, dir = new THREE.Vector3(0, 0, -1)): DamageInfo => ({
  amount: 200, type, point: c.root.position.clone().setY(1.2), dir, force: 40, source, bone: H.head, region: 'head',
});

describe('every head burst swells, whatever burst it (owner, 2026-12-03)', () => {
  const cases: [string, DamageInfo['type'], string][] = [
    ['a stake', 'bullet', 'stake'],
    ['the gaff', 'bullet', 'gaff'],
    ['a shotgun volley', 'pellet', 'shotgun'],
    ['a machete', 'melee', 'machete'],
    ['a kick', 'melee', 'kick'],
    ['a frag grenade', 'explosive', 'frag'],
    ['an airstrike', 'explosive', 'airstrike'],
    ['a stomp', 'crush', 'stomp'],
    ['fire', 'fire', 'molotov'],
  ];
  for (const [name, type, source] of cases) {
    it(`${name}: the head balloons as the Awl's does, torn open, then bursts once`, () => {
      CavitationTuning.strength = 10;
      const c = body();
      const torn: THREE.Vector3[] = [];
      (c as unknown as { tearHead: (b: number, p: THREE.Vector3) => boolean }).tearHead = (_b, p) => { torn.push(p.clone()); return true; };
      gore.headshot(c, hit(c, type, source), undefined, 'burst');
      expect(gore.headGoing?.(c)).toBe(true);
      expect(c.severed.has('head')).toBe(false);
      expect(bursts).toHaveLength(0);
      expect(c.pulses).toHaveLength(1);
      expect(c.pulses[0]!.height).toBeCloseTo(headBurstSwell(CavitationTuning.headBurstK, 1, 0.11, { height: 0, width: 0, girth: 0, reach: 0 })!.height, 2);
      expect(torn).toHaveLength(1);
      run(CavitationTuning.headBeat + 0.1);
      expect(bursts).toHaveLength(1);
      expect(c.severed.has('head')).toBe(true);
      expect(gore.headGoing?.(c)).toBe(false);
    });
  }

  it('a round with its own cavity keeps its own size; one without gets the Awl\'s', () => {
    expect(headBurstCavity('bullet', 'awl')).toBe(CAVITY.awl);
    expect(headBurstCavity('bullet', 'harrow')).toBe(CAVITY.harrow);
    expect(headBurstCavity('bullet', 'stake')).toBe(CAVITY.awl);
    expect(headBurstCavity('melee', 'machete')).toBe(CAVITY.awl);
    expect(headBurstCavity('explosive', 'frag')).toBe(CavitationTuning.headBurstK);
    expect(CavitationTuning.headBurstK).toBe(CAVITY.awl);
    // Bodies keep to fast rounds that pierce skin.
    expect(cavityOf('bullet', 'stake')).toBe(0);
    expect(cavityOf('melee', 'machete')).toBe(0);
  });

  it('a blast tears the head on the blast\'s side; a hit with no direction uses where it came from, else the view', () => {
    CavitationTuning.strength = 10;
    const at = (c: Swelling, d: DamageInfo): THREE.Vector3 => {
      let p = new THREE.Vector3();
      (c as unknown as { tearHead: (b: number, q: THREE.Vector3) => boolean }).tearHead = (_b, q) => { p = q.clone(); return true; };
      gore.headshot(c, d, undefined, 'burst');
      return p;
    };
    // A blast to the body's +x: the hole is on the +x side of the head.
    const a = body();
    const p = at(a, hit(a, 'explosive', 'frag', new THREE.Vector3(-1, 0.3, 0).normalize()));
    expect(p.x).toBeGreaterThan(a.root.position.x + 0.05);
    // No direction, from behind (-z): the hole is on the -z side.
    const b = body(3);
    const db = hit(b, 'explosive', 'frag', new THREE.Vector3());
    db.from = new THREE.Vector3(3, 1.7, -5);
    expect(at(b, db).z).toBeLessThan(-0.05);
    // No direction and no source: the view's forward (the camera looks down -z from +z: the hole is on +z).
    const cam = new THREE.PerspectiveCamera();
    cam.position.set(6, 1.7, 5);
    cam.lookAt(6, 1.7, 0);
    cam.updateMatrixWorld(true);
    const render = ctx.render as unknown as { camera?: THREE.Camera };
    render.camera = cam;
    const c = body(6);
    expect(at(c, hit(c, 'melee', 'machete', new THREE.Vector3(NaN, 0, 0))).z).toBeGreaterThan(0.05);
    delete render.camera;
  });

  it('a body sliced mid-swell bursts its head first, once; one given back meanwhile never bursts', () => {
    CavitationTuning.strength = 10;
    const c = body();
    gore.headshot(c, hit(c, 'melee', 'machete'), undefined, 'burst');
    expect(gore.headGoing?.(c)).toBe(true);
    gore.slice(c, c.root.position.clone().setY(1), new THREE.Vector3(0, 1, 0), hit(c, 'slash', 'katana'));
    expect(bursts).toHaveLength(1);
    expect(gore.headGoing?.(c)).toBe(false);
    run(CavitationTuning.headBeat + 0.1);
    expect(bursts).toHaveLength(1);
    const d = body(2);
    gore.headshot(d, hit(d, 'explosive', 'frag'), undefined, 'burst');
    gore.releaseChar(d);
    run(CavitationTuning.headBeat + 0.1);
    expect(bursts).toHaveLength(1);
  });

  it.each([
    ['harrow', 'bullet', 'rifle'], ['shotgun', 'pellet', 'buck'], ['mattock', 'bullet', 'slug'],
  ] as const)('keeps the %s fragment pattern through the swelling beat', (source, type, profile) => {
    const c = body();
    const burst = vi.spyOn(gore.chunks, 'burstHead');
    try {
      gore.headshot(c, { ...awl(c, source), type }, undefined, 'burst');
      expect(gore.headGoing(c)).toBe(true);
      runUntil(ctx.time.elapsed + CavitationTuning.headBeat + 0.03);
      expect(burst).toHaveBeenCalledTimes(1);
      expect(burst.mock.calls[0]![4]).toBe(profile);
    } finally {
      burst.mockRestore();
    }
  });

  it('does not reroll an attached head when trailing pellets hit the same frame', () => {
    const c = body();
    const pellet = { ...hit(c, 'pellet', 'shotgun'), amount: 12 };
    for (let i = 0; i < 4; i++) gore.headPellets(c, pellet);
    gore.headshot(c, pellet, undefined, 'hole');
    const from = c.bones[H.head]!.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 0.14, 3));
    const random = Math.random;
    try {
      Math.random = () => 0.99;
      for (let i = 0; i < 8; i++) {
        const h = gore.raycastCorpses(from, new THREE.Vector3(0, 0, -1), 6);
        expect(h?.region).toBe('head');
        gore.damageCorpse(h!, { ...pellet, point: h!.point.clone() });
      }
    } finally {
      Math.random = random;
    }
    expect(gore.headGoing(c)).toBe(false);
    expect(c.severed.has('head')).toBe(false);
  });

  it.each([[0.01, false], [0.14, true]] as const)('limits corpse volley bursts to skull contacts (height %s)', (height, burst) => {
    CavitationTuning.strength = 10;
    const c = body();
    gore.headshot(c, hit(c, 'bullet', 'smg'), undefined, 'hole');
    const head = c.bones[H.head]!.getWorldPosition(new THREE.Vector3());
    const from = head.clone().add(new THREE.Vector3(0, height, 3));
    const into = new THREE.Vector3(0, 0, -1);
    // The volley rolls a partial head against a full burst: this test wants the burst.
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.99);
    try {
      for (let i = 0; i < 8 && !gore.headGoing(c) && !c.severed.has('head'); i++) {
        const h = gore.raycastCorpses(from, into, 6);
        expect(h?.region).toBe('head');
        gore.damageCorpse(h!, { ...hit(c, 'pellet', 'shotgun'), amount: 12, point: h!.point.clone() });
      }
    } finally {
      random.mockRestore();
    }
    expect(gore.headGoing(c)).toBe(burst);
    expect(bursts).toHaveLength(0);
    run(CavitationTuning.headBeat + 0.1);
    expect(bursts).toHaveLength(burst ? 1 : 0);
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
