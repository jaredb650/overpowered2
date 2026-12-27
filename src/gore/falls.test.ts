import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { archetypeById, rigFor } from '../characters/archetypes';
import { HumanoidAnimator } from '../characters/animation/HumanoidAnimator';
import { HumanoidBone as B } from '../characters/rig';
import type { Ctx } from '../core/contracts';
import { DevFlags } from '../core/devflags';
import { Physics } from '../physics/Physics';
import { makeCtx } from '../sandbox/harness';
import { chooseFall, FALLS, fallOdds, forgetFalls, Tumble, type FallCause, type FallStyle } from './falls';
import { createGoreSystem, type Gore } from './index';
import type { Reflex } from './reflex';
import { TestDummy } from './testDummy';
import { Throes, throesOf, ThroesTuning, type ThroesKind } from './throes';

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const cause = (c: Partial<FallCause>): FallCause => ({ region: 'chest', x: 0, z: -1, speed: 0.4, across: 0, hurt: 0.5, dead: true, ...c });
const seeded = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

describe('which way he goes over', () => {
  beforeEach(forgetFalls);

  it('follows from where he was hit and the way he is going', () => {
    const likeliest = (c: Partial<FallCause>) => {
      const odds = Object.entries(fallOdds(cause(c))) as [FallStyle, number][];
      return odds.sort((a, b) => b[1] - a[1])[0]![0];
    };
    expect(likeliest({ region: 'armL' })).toBe('spin');
    expect(likeliest({ region: 'legR' })).toBe('leg');
    expect(likeliest({ region: 'abdomen' })).toBe('fold');
    expect(likeliest({ z: 1 })).toBe('pitch');
    expect(likeliest({ x: 1, z: 0 })).toBe('reel');
    expect(likeliest({ z: 1, speed: 4.5, region: '' })).toBe('trip');
    expect(fallOdds(cause({ z: 1, speed: 4.5 })).roll).toBeGreaterThan(1);
    // Nobody rolls or trips forward standing still, or sits down going forward.
    for (const s of ['roll', 'trip'] as const) expect(fallOdds(cause({}))[s] ?? 0).toBe(0);
    expect(fallOdds(cause({ z: 1 })).sit ?? 0).toBe(0);
  });

  it('is hardly ever the same twice running, however alike the shots', () => {
    const rng = seeded(4);
    const seen = Array.from({ length: 120 }, () => chooseFall(cause({}), rng));
    expect(new Set(seen).size).toBeGreaterThanOrEqual(5);
    expect(seen.filter((s, i) => s === seen[i - 1]).length).toBeLessThan(12);
  });

  it('is told in shapes that only ever go down, and end on the floor', () => {
    for (const [name, plan] of Object.entries(FALLS)) {
      const { keys } = plan;
      expect(keys.at(-1)!.t, name).toBe(1);
      expect(keys.at(-1)!.hips, name).toBeLessThan(0.2);
      expect(keys.at(-1)!.lean, name).toBeGreaterThan(1.35);
      for (let i = 1; i < keys.length; i++) {
        expect(keys[i]!.t, name).toBeGreaterThan(keys[i - 1]!.t);
        expect(keys[i]!.hips, name).toBeLessThanOrEqual(keys[i - 1]!.hips);
      }
    }
  });

  it('starts part way through for a man who is part way down, and never jumps', () => {
    for (const style of Object.keys(FALLS) as FallStyle[]) for (const low of [1, 0.7, 0.45]) {
      const t = new Tumble(style, 1, 0.4, v(0, 0, -1), 1, low, 0, seeded(9));
      expect(t.hips).toBeGreaterThan(low - 0.35);
      let hips = t.hips, weight = 0;
      for (let f = 0; f < 240 && !t.done; f++) {
        t.advance(1 / 60);
        expect(Math.abs(t.hips - hips)).toBeLessThan(0.06);
        expect(Math.abs(t.weight - weight)).toBeLessThan(0.25);
        hips = t.hips;
        weight = t.weight;
      }
      expect(t.done).toBe(true);
    }
  });
});

describe('the last seconds, in numbers', () => {
  it('follow from the wound, and a heart leaves none', () => {
    const rng = seeded(3);
    expect(throesOf('gut', 1, rng)).toBe('gut');
    expect(throesOf('carotid', 1, rng)).toBe('neck');
    expect(throesOf('lung', 1, rng)).toBe('chest');
    expect(throesOf('innerThigh', 1, rng)).toBe('leg');
    expect(throesOf('heart', 1, rng)).toBeNull();
  });

  it('get weaker, run out, wait for him to land and are cut short by another round', () => {
    for (const kind of Object.keys(ThroesTuning.seconds) as ThroesKind[]) {
      const t = new Throes(kind, seeded(5));
      for (let i = 0; i < 120; i++) t.advance(1 / 60, false);
      expect(t.time).toBe(0);
      let arm = 0, late = 0;
      while (!t.done) {
        t.advance(1 / 60, true);
        if (t.time < t.seconds * 0.4) arm = Math.max(arm, t.now.arm, t.now.leg);
        else if (t.time > t.seconds * 0.9) late = Math.max(late, t.now.arm, t.now.leg);
      }
      expect(t.time).toBeLessThan(ThroesTuning.maxSimTime - 3);
      expect(late).toBeLessThan(arm * 0.6);
      const shot = new Throes(kind, seeded(5));
      shot.hit(1);
      expect(shot.time).toBeGreaterThan(1);
    }
  });
});

describe('on a real body', () => {
  let physics: Physics;
  let ctx: Ctx;
  let gore: Gore;
  const scene = new THREE.Scene();
  beforeAll(async () => {
    physics = await Physics.create();
    ctx = makeCtx({ physics, render: { scene, decals: { add() {}, splat() {}, clear() {} } } as unknown as Ctx['render'] });
    gore = createGoreSystem(ctx);
    gore.init();
    physics.addStaticBox(v(0, -0.5, 0), v(400, 0.5, 400), null, 'concrete');
    physics.flushQueries();
  });
  beforeEach(() => {
    gore.clear();
    forgetFalls();
    DevFlags.recovery = 'between';
  });

  const man = (x = 0) => {
    const def = archetypeById('trooper'), rig = rigFor(def), c = new TestDummy(rig);
    scene.add(c.root);
    c.root.position.x = x;
    c.root.updateMatrixWorld(true);
    (c as { anim: unknown }).anim = new HumanoidAnimator(c.bones, rig, def, c.root, c.severed, () => false);
    for (let i = 0; i < 20; i++) c.anim.update(1 / 60, 0);
    c.root.updateMatrixWorld(true);
    return c;
  };
  const at = (c: TestDummy, b: number) => new THREE.Vector3().setFromMatrixPosition(c.bones[b]!.matrixWorld);
  const body = (c: TestDummy) => (gore as unknown as { owned: Map<unknown, { rag: { active: boolean; muscle: { reflex: Reflex | null } } }> }).owned.get(c)!.rag;
  const kill = (c: TestDummy, kind: ThroesKind | null, bone: number, style?: FallStyle) => {
    const dir = v(0.1, 0, -1).normalize(), point = at(c, bone).add(v(0, 0, 0.1));
    gore.ragdoll(c, { velocity: v(0, 0, 0), impulses: [{ bone, point, impulse: dir.clone().multiplyScalar(20) }], twitch: 1, dying: { kind, bone, point, dir } });
    if (style) body(c).muscle.reflex!.nextFall = style;
  };
  const step = () => {
    ctx.time.tick(1 / 60);
    gore.prePhysics(ctx.time.dt);
    physics.step(ctx.time.dt);
    gore.update();
  };

  it('goes over in every way there is, slower than a dropped body, and lies there in the end', () => {
    vi.spyOn(Math, 'random').mockImplementation(seeded(21));
    const ways = Object.keys(FALLS) as FallStyle[];
    const men = ways.map((s, i) => {
      const c = man(i * 4);
      kill(c, 'slump', B.chest, s);
      return c;
    });
    const plain = man(-6);
    gore.ragdoll(plain, { velocity: v(0, 0, 0), impulses: [{ bone: B.chest, point: at(plain, B.chest), impulse: v(0, 0, -20) }] });
    const down = new Map<TestDummy, number>();
    for (let f = 0; f < 200; f++) {
      step();
      for (const c of [...men, plain]) if (!down.has(c) && at(c, B.head).y < 0.5) down.set(c, f);
    }
    const dropped = down.get(plain)!;
    for (const [i, c] of men.entries()) {
      expect(body(c).muscle.reflex?.falling ?? ways[i], ways[i]).toBe(ways[i]);
      expect(at(c, B.head).y, ways[i]).toBeLessThan(0.5);
      expect(down.get(c)!, ways[i]).toBeGreaterThan(dropped * 1.15);
      // Nobody is thrown across the room by it.
      expect(Math.hypot(at(c, B.hips).x - i * 4, at(c, B.hips).z), ways[i]).toBeLessThan(3.5);
    }
  });

  it('keeps his head down while he dies, comes to rest, and is a corpse like any other', () => {
    vi.spyOn(Math, 'random').mockImplementation(seeded(33));
    const kinds = ['gut', 'chest', 'neck', 'leg'] as const;
    const bones = [B.spine, B.chest, B.neck, B.thighL];
    const men = kinds.map((k, i) => {
      const c = man(i * 4);
      kill(c, k, bones[i]!);
      return c;
    });
    let moved = 0;
    const last = men.map(c => at(c, B.footL));
    for (let f = 0; f < 60 * 16; f++) {
      step();
      for (const [i, c] of men.entries()) {
        if (f > 240) expect(at(c, B.head).y, kinds[i]).toBeLessThan(0.65);
        if (f > 200 && f < 320) moved += at(c, B.footL).distanceTo(last[i]!);
        last[i]!.copy(at(c, B.footL));
        expect(gore.downed(c)).toBeNull();
      }
    }
    expect(moved).toBeGreaterThan(0.5);
    for (const c of men) expect(body(c).active).toBe(false);
  });

  it('is at once an ordinary limp body when his head is shot, and nobody dies slowly past the nearest few', () => {
    vi.spyOn(Math, 'random').mockImplementation(seeded(5));
    const c = man();
    kill(c, 'gut', B.spine);
    for (let f = 0; f < 30; f++) step();
    expect(body(c).muscle.reflex?.throes).toBeTruthy();
    gore.ragdoll(c, { limp: true });
    expect(body(c).muscle.reflex).toBeNull();
    gore.clear();
    const crowd = Array.from({ length: 11 }, (_, i) => {
      const m = man(i * 3);
      kill(m, 'gut', B.spine);
      return m;
    });
    for (let f = 0; f < 170; f++) step();
    expect(crowd.filter(m => body(m).muscle.reflex?.throes).length).toBeLessThanOrEqual(ThroesTuning.most);
  });

  it('leaves the living to get up again, whichever way they went over', () => {
    vi.spyOn(Math, 'random').mockImplementation(seeded(8));
    for (const s of ['spin', 'knees', 'roll', 'fold'] as const) {
      const c = man();
      gore.knockdown(c, { velocity: v(0, 0, 0), topple: v(0, 0, -1.5), hurt: 0.5, lie: 0.4, rise: 1 });
      gore.goOver(c);
      gore.feel(c, { hurt: 0.3, woozy: 0 }, 0.5, 1);
      body(c).muscle.reflex!.nextFall = s;
      let f = 0;
      while (gore.downed(c) && f < 900) {
        step();
        f++;
      }
      expect(f, s).toBeLessThan(900);
    }
  });
});
