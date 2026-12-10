/**
 * Scottish Highland Claymore greatsword (`WeaponId: 'greatsword'`): weapon table, slot 5 family, shop unlock,
 * heavier/slower/wider katana-family combat moveset, shield rule, audio cues, and instant chop-apart bisection on contact
 * (without disturbing the Katana's delayed anime slide-apart).
 */
import * as THREE from 'three';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { isClaymoreSource, isInstantChopSlice, severSound } from '../audio/severSound';
import { humanoidRig, HumanoidBone as B } from '../characters/rig';
import { WEAPON_WARES } from '../contracts/shop/data';
import type { Ctx, DamageInfo } from '../core/contracts';
import { resolveShieldHit } from '../enemies/shieldRules';
import { createGoreSystem, type Gore } from '../gore/index';
import { SliceTuning, type Half } from '../gore/sliced';
import { TestDummy } from '../gore/testDummy';
import { Physics } from '../physics/Physics';
import { makeCtx } from '../sandbox/harness';
import { WEAPONS } from './data';
import { familyOfSlot, inPlay } from './families';
import { CLAYMORE, GUARD_HOLD_THRESHOLD, KATANA, MELEE } from './melee/data';
import { makeRange, type Range } from './testkit';

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

describe('Claymore weapon data, family & shop', () => {
  it('hits harder, swings slower, reaches further, and cleaves wider than the Katana', () => {
    const gs = WEAPONS.greatsword;
    const sw = WEAPONS.sword;
    expect(gs.name).toBe('CLAYMORE');
    expect(gs.slot).toBe(5);
    expect(gs.base).toBe('sword');
    expect(gs.damage).toBeGreaterThan(sw.damage);
    expect(gs.interval).toBeGreaterThan(sw.interval);
    expect(gs.severMult).toBeGreaterThan(sw.severMult);
    expect(gs.force).toBeGreaterThan(sw.force);
    expect(gs.drawTime).toBeGreaterThan(sw.drawTime);
    expect(gs.drawSound).toBe('claymore_draw');

    const cGs = MELEE.greatsword.chain[0]!;
    const cSw = MELEE.sword.chain[0]!;
    expect(cGs.reach).toBeGreaterThan(cSw.reach);
    expect(cGs.arc).toBeGreaterThan(cSw.arc);
    expect(cGs.seconds).toBeGreaterThan(cSw.seconds);
    expect(gs.damage * cGs.mult).toBeGreaterThan(sw.damage * cSw.mult);
    expect(gs.damage * CLAYMORE.heavies.overhead.mult).toBeGreaterThan(sw.damage * KATANA.heavies.overhead.mult);
    expect(CLAYMORE.heavies.overhead.arc).toBeGreaterThan(KATANA.heavies.overhead.arc);
    expect(CLAYMORE.heavies.overhead.reach).toBeGreaterThan(KATANA.heavies.overhead.reach);
  });

  it('lives on key 5 beside the Katana and unlocks in the Crucible shop', () => {
    expect(inPlay('greatsword')).toBe(true);
    expect(familyOfSlot(5)).toEqual(['sword', 'greatsword']);
    const ware = WEAPON_WARES.greatsword;
    expect(ware).toBeDefined();
    expect(ware!.price).toBeGreaterThan(0);
    expect(ware!.wave).toBeDefined();
    expect(ware!.wave!).toBeLessThan(10);
  });

  it('uses greatsword_* sources (never colliding with enemy claymore mines) and routes sever/shield rules cleanly', () => {
    expect(/claymore/i.test('greatsword')).toBe(false);
    expect(isClaymoreSource('greatsword')).toBe(true);
    expect(isClaymoreSource('greatsword_heavy')).toBe(true);
    expect(isClaymoreSource('greatsword_cleave')).toBe(true);
    expect(isClaymoreSource('sword')).toBe(false);

    expect(isInstantChopSlice({ source: 'greatsword' })).toBe(true);
    expect(isInstantChopSlice({ source: 'greatsword_heavy' })).toBe(true);
    expect(isInstantChopSlice({ source: 'sword' })).toBe(false);
    expect(isInstantChopSlice({ source: 'sword', sliceOpts: { instant: true } })).toBe(true);

    expect(severSound('head', { type: 'slash', source: 'greatsword' })).toBe('claymore_chop_bisect');
    expect(severSound('armL', { type: 'slash', source: 'greatsword_heavy' })).toBe('claymore_chop_bisect');
    expect(severSound('head', { type: 'slash', source: 'sword' })).toBe('katana_behead');

    const hit = (source: string): DamageInfo => ({
      amount: 140, type: 'slash', point: v(0, 1, 0), dir: v(0, 0, -1), force: 20, source,
    });
    expect(resolveShieldHit(hit('greatsword'), null)).toEqual({ kind: 'swordSwing' });
    expect(resolveShieldHit(hit('greatsword_heavy'), null)).toEqual({ kind: 'swordSwing' });
  });
});

describe('Claymore combat moveset in hand', () => {
  let r: Range;
  beforeEach(async () => {
    r = await makeRange();
    r.reset();
    r.weapons.give('greatsword');
    r.weapons.switchTo('greatsword');
    r.run(0.5);
  });

  it('draws with claymore_draw and chains heavy wide light chops with greatsword damage & SFX', () => {
    r.record.sounds.length = 0;
    r.weapons.switchTo('sword');
    r.run(0.4);
    r.record.sounds.length = 0;
    r.weapons.switchTo('greatsword');
    expect(r.record.sounds).toContain('claymore_draw');
    r.run(0.5);

    const enemy = r.enemies.add(0, -2.4);
    r.record.sounds.length = 0;
    r.tap('fire');
    r.run(0.45);
    expect(r.record.sounds).toContain('claymore_swing_light');
    expect(enemy.hits.length).toBeGreaterThanOrEqual(1);
    expect(enemy.hits[0]!.source).toBe('greatsword');
    expect(enemy.hits[0]!.amount).toBeCloseTo(WEAPONS.greatsword.damage * MELEE.greatsword.chain[0]!.mult, 4);
    expect(r.record.sounds).toContain('claymore_flesh_hit');
  });

  it('charges a directional heavy chop with the slash indicator and unleashes greatsword_heavy', () => {
    const enemy = r.enemies.add(0, -2.8);
    r.record.sounds.length = 0;
    r.input.simulate('fire', true);
    r.run(0.45);
    expect(r.weapons.katanaSlashIndicator).not.toBeNull();
    r.input.simulate('fire', false);
    r.run(0.55);
    expect(r.record.sounds).toContain('claymore_swing_heavy');
    const heavyHit = enemy.hits.find(h => h.source === 'greatsword_heavy');
    expect(heavyHit).toBeDefined();
    expect(heavyHit!.amount).toBeGreaterThanOrEqual(200);
  });

  it('raises the two-handed broadside guard with claymore_guard_raise', () => {
    r.record.sounds.length = 0;
    r.input.simulate('aim', true);
    r.run(GUARD_HOLD_THRESHOLD + 0.08);
    expect(r.weapons.guarding).toBe(true);
    expect(r.record.sounds).toContain('claymore_guard_raise');
    r.input.simulate('aim', false);
    r.run(0.1);
    expect(r.weapons.guarding).toBe(false);
  });
});

describe('Claymore instant chop-apart bisection vs Katana delayed slide-apart', () => {
  const rig = humanoidRig('claymore_gore');
  let physics: Physics;
  let ctx: Ctx;
  let gore: Gore;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  const sounds: string[] = [];

  function spawn(x = 0, z = 0): TestDummy {
    const char = new TestDummy(rig);
    char.root.position.set(x, 0, z);
    scene.add(char.root);
    char.root.updateMatrixWorld(true);
    return char;
  }

  function step(n: number): void {
    for (let i = 0; i < n; i++) {
      ctx.time.tick(1 / 60);
      physics.step(ctx.time.dt);
      gore.update();
    }
  }

  const halves = (): Half[] => (gore.sliced as unknown as { halves: Half[] }).halves;
  const heldCount = (): number => (gore.sliced as unknown as { held: unknown[] }).held.length;

  beforeAll(async () => {
    physics = await Physics.create();
    physics.addStaticBox(v(0, -0.5, 0), v(60, 0.5, 60), null, 'concrete');
    physics.flushQueries();
    camera.position.set(0, 1.6, 4);
    const fx = new Proxy({}, { get: () => () => null });
    ctx = makeCtx({
      physics,
      render: {
        scene, camera, lights: { flash() {} },
        decals: { add() {}, clear() {}, splat() {} },
      } as unknown as Ctx['render'],
      fx: fx as unknown as Ctx['fx'],
    });
    const record = (id: string) => { sounds.push(id); return null; };
    (ctx as { audio: unknown }).audio = new Proxy(ctx.audio as object, {
      get: (t, k) => (k === 'play' ? record : Reflect.get(t, k)),
    });
    gore = createGoreSystem(ctx);
    gore.init();
  });

  beforeEach(() => {
    gore.clear();
    sounds.length = 0;
  });

  afterAll(() => {
    gore?.clear();
  });

  it('Claymore chops apart immediately on frame 0 with dynamic velocity and zero hold delay', () => {
    const c = spawn(0, 0);
    const point = v(0, 1.05, 0);
    const normal = v(0.2, 1, 0).normalize();
    const dmg: DamageInfo = {
      amount: 240,
      type: 'slash',
      point: point.clone(),
      dir: v(1, 0, 0),
      force: 45,
      source: 'greatsword_heavy',
      bone: B.spine,
      slicePlaneNormal: normal,
    };
    gore.slice(c, point, normal, dmg);
    const made = halves();
    expect(made.length).toBeGreaterThanOrEqual(2);
    expect(sounds).toContain('claymore_chop_bisect');
    expect(sounds).not.toContain('katana_slice_half');

    // Zero delayed hold, zero kinematic freeze, immediate dynamic halves!
    expect(heldCount()).toBe(0);
    const initialPos = made.map(h => h.mesh.position.clone());
    for (const h of made) {
      expect(h.releaseAt).toBe(0);
      expect(h.still).toBe(false);
      expect(h.splitAt).toBeLessThanOrEqual(ctx.time.elapsed + 1e-6);
      expect(h.body).not.toBeNull();
      const lv = h.body!.linvel();
      const av = h.body!.angvel();
      expect(Math.hypot(lv.x, lv.y, lv.z)).toBeGreaterThan(0.5);
      expect(Math.hypot(av.x, av.y, av.z)).toBeGreaterThan(0.5);
    }

    // After just 4 frames (~67 ms), the chopped pieces have already separated well past Katana's frozen hold window.
    step(4);
    const maxMoved = Math.max(...made.map((h, i) => h.mesh.position.distanceTo(initialPos[i]!)));
    expect(maxMoved).toBeGreaterThan(0.08);
  });

  it('Katana keeps its anime delayed hold & slide-apart untouched', () => {
    const c = spawn(0, 0);
    const point = v(0, 1.05, 0);
    const normal = v(0.2, 1, 0).normalize();
    const dmg: DamageInfo = {
      amount: 160,
      type: 'slash',
      point: point.clone(),
      dir: v(1, 0, 0),
      force: 18,
      source: 'sword',
      bone: B.spine,
      slicePlaneNormal: normal,
    };
    gore.slice(c, point, normal, dmg);
    const made = halves();
    expect(made.length).toBeGreaterThanOrEqual(2);
    expect(sounds).toContain('katana_slice_half');
    expect(sounds).not.toContain('claymore_chop_bisect');

    // Held intact until SliceTuning.holdSeconds elapses.
    expect(heldCount()).toBeGreaterThan(0);
    expect(made.some(h => h.releaseAt > ctx.time.elapsed + SliceTuning.holdSeconds * 0.5)).toBe(true);
  });
});
