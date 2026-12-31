import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { Ctx, GlobBurst } from '../core/contracts';
import { Gout, lobe, type GlobLanding } from '../fx/layers/globs';
import type { FallTip } from '../fx/layers/falls';
import { BloodFlow } from '../core/gore14';
import { Spills, SpillTuning } from './spill';

const landing = (): GlobLanding => ({ time: 0, radius: 0, wall: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 });

function gout(): Gout {
  const g = new Gout();
  g.at.set(0, 1.3, 0);
  g.front.set(2, 1, 0.5);
  g.back.set(1, 0.4, 0.2);
  g.lobes = 4;
  g.radius = 0.03;
  g.seed = 0.37;
  return g;
}

describe('a gout', () => {
  it('lands each lobe on its own place on the floor, the faster front further out', () => {
    const g = gout(), a = lobe(g, 0, landing()), b = lobe(g, 3, landing());
    for (const l of [a, b]) {
      expect(l.y).toBeCloseTo(l.radius * 0.35, 5);
      expect(l.time).toBeGreaterThan(0.3);
      expect(l.wall).toBe(false);
    }
    expect(a.x).toBeGreaterThan(b.x + 0.2);
    expect(a.radius).toBeGreaterThan(b.radius);
  });

  it('stops at a wall in its way and not at one behind it', () => {
    const g = gout();
    g.plane = { x: 0.5, y: 0, z: 0, nx: -1, ny: 0, nz: 0 };
    const hit = lobe(g, 0, landing());
    expect(hit.wall).toBe(true);
    expect(hit.x).toBeCloseTo(0.5 - g.radius * 0.35, 4);
    g.plane = { x: -0.5, y: 0, z: 0, nx: 1, ny: 0, nz: 0 };
    expect(lobe(g, 0, landing()).wall).toBe(false);
  });
});

function world() {
  const out: { at: THREE.Vector3; dir: THREE.Vector3; b: GlobBurst }[] = [];
  const time = { elapsed: 0 };
  const ctx = {
    time, render: { camera: new THREE.PerspectiveCamera() },
    fx: { globBurst: (at: THREE.Vector3, dir: THREE.Vector3, b: GlobBurst) => { out.push({ at: at.clone(), dir: dir.clone(), b: { ...b, carry: b.carry?.clone() } }); } },
  } as unknown as Ctx;
  const root = new THREE.Group(), bone = new THREE.Object3D();
  new THREE.Scene().add(root);
  root.add(bone);
  bone.position.y = 1.3;
  const spills = new Spills(ctx);
  const run = (seconds: number, move?: () => void) => {
    for (let i = 0; i < Math.round(seconds * 60); i++) { time.elapsed += 1 / 60; move?.(); spills.update(1 / 60); }
  };
  return { out, root, bone, spills, run };
}

describe('an opened body', () => {
  it('spills over the low edge of the hole, hard at first and less and less, and stops', () => {
    const w = world();
    w.spills.open(w.bone, w.root, new THREE.Vector3(0, 1.3, 0.1), new THREE.Vector3(0, 0, 1), 0.09, 1, 4);
    w.run(1);
    const first = w.out.reduce((n, x) => n + x.b.count, 0);
    expect(first).toBeGreaterThan(18);
    for (const x of w.out) { expect(x.at.y).toBeLessThan(1.3); expect(x.dir.z).toBeGreaterThan(0.5); }
    w.out.length = 0;
    w.run(2);
    w.out.length = 0;
    w.run(1);
    expect(w.out.length).toBeLessThan(first / 3);
    w.run(1);
    expect(w.spills.live).toBe(0);
  });

  it('goes where the body goes, and slops when it hits the ground', () => {
    const w = world();
    w.spills.open(w.bone, w.root, new THREE.Vector3(0, 1.3, 0.1), new THREE.Vector3(0, 0, 1), 0.09, 1, 4);
    w.run(0.4, () => { w.root.position.x -= 5 / 60; });
    expect(w.out.at(-1)!.at.x).toBeLessThan(-1.8);
    expect(w.out.at(-1)!.b.carry!.x).toBeLessThan(-1);
    w.out.length = 0;
    w.run(0.2);
    expect(w.out.some(x => x.b.count >= 3)).toBe(true);
  });

  it('is one hole when it is shot again, stops with the body, and never holds more than its cap', () => {
    const w = world();
    const at = new THREE.Vector3(0, 1.3, 0.1), out = new THREE.Vector3(0, 0, 1);
    w.spills.open(w.bone, w.root, at, out, 0.09, 1, 4);
    w.spills.open(w.bone, w.root, at.clone().setX(0.04), out, 0.09, 1, 4);
    expect(w.spills.live).toBe(1);
    w.spills.close(w.root);
    expect(w.spills.live).toBe(0);
    for (let i = 0; i < 60; i++) w.spills.open(w.bone, w.root, new THREE.Vector3(i, 1.3, 0), out, 0.09, 1, 4);
    expect(w.spills.live).toBe(SpillTuning.max);
  });
});

describe('the streams of a big hole', () => {
  function pouring() {
    const w = world(), widths: number[] = [], tips = new Set<FallTip>(), pools: number[] = [], marks: number[] = [];
    const ctx = (w.spills as unknown as { ctx: Ctx }).ctx as unknown as Record<string, unknown>;
    (ctx.fx as Record<string, unknown>).bloodFall = (tip: FallTip, at: THREE.Vector3, v: THREE.Vector3, _a: THREE.Vector3, width: number) => {
      tips.add(tip); widths.push(width);
      tip.width = width; tip.born = 1; tip.time = 0.45; tip.lands = true;
      tip.land.set(at.x + v.x * 0.45, 0, at.z + v.z * 0.45);
    };
    Object.assign(ctx.render as object, { decals: {
      placePool: () => 7, updatePool: (_h: number, d: number) => { pools.push(d); return true; }, splat: (_p: unknown, _n: unknown, size: number) => { marks.push(size); },
    } });
    ctx.physics = { raycastInto: () => true };
    return { ...w, widths, tips, pools, marks };
  }
  const open = (w: ReturnType<typeof pouring>, r: number) => w.spills.open(w.bone, w.root, new THREE.Vector3(0, 1.3, 0.1), new THREE.Vector3(0, 0, 1), r, 1, 3);

  it('are a sheet and ropes beside it for a chest, one for a small stump, and feed a pool that only grows', () => {
    const chest = pouring(), stump = pouring();
    open(chest, 0.09); open(stump, 0.03);
    chest.run(3); stump.run(3);
    expect(chest.tips.size).toBe(4);
    expect(stump.tips.size).toBe(1);
    expect(Math.max(...chest.widths)).toBeGreaterThan(Math.max(...stump.widths) * 2);
    expect(chest.pools.length).toBeGreaterThan(10);
    for (let i = 1; i < chest.pools.length; i++) expect(chest.pools[i]).toBeGreaterThanOrEqual(chest.pools[i - 1]!);
    expect(chest.pools.at(-1)!).toBeLessThanOrEqual(SpillTuning.poolMost);
    expect(chest.marks.length).toBeGreaterThan(3);
    expect(chest.marks.length).toBeLessThanOrEqual(SpillTuning.marks);
  });

  it('run over both sides of a man on his back, and stop when they are turned off or a small hole faces the sky', () => {
    const w = pouring();
    BloodFlow.streams = 0;
    try {
      open(w, 0.09);
      w.run(1);
      expect(w.widths.length).toBe(0);
    } finally {
      BloodFlow.streams = 1;
    }
    // On his back at once: what faced forward faces up.
    const lying = pouring(), small = pouring();
    for (const [x, r] of [[lying, 0.09], [small, 0.03]] as const) {
      open(x, r);
      x.root.rotation.x = -Math.PI / 2;
      x.root.position.y = 0.2;
      x.run(1);
    }
    const sides = [...lying.tips].map(tip => Math.sign(tip.land.x));
    expect(sides).toContain(1);
    expect(sides).toContain(-1);
    expect(small.widths.length).toBe(0);
  });
});
