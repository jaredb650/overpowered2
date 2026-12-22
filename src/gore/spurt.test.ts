import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { RayHit } from '../core/contracts';
import { BLOOD_STRIDE, bloodHoseWidth } from '../fx/layers/hose';
import { DECAL_RINGS, Decals, RING_CAPACITY } from '../render/Decals';
import type { MaterialPatcher } from '../render/materials/patch';
import type { BakedSet } from '../render/materials/TextureBaker';
import { makeCtx } from '../sandbox/harness';
import { BloodField } from './blood';
import { heartbeat, SpurtField, SpurtTuning } from './spurt';

interface StrokeCall {
  from: THREE.Vector3;
  to: THREE.Vector3;
  normal: THREE.Vector3;
  width: number;
  how: string;
}

function makeHarness(opts?: {
  raycast?: (o: THREE.Vector3, d: THREE.Vector3, max: number, mask: number, out: RayHit) => boolean;
  isPouring?: (root: THREE.Object3D) => boolean;
  tail2?: {
    readonly points: number;
    append(chain: Float32Array, count: number): number;
    feedFloorAt?(point: THREE.Vector3, normal: THREE.Vector3, volume: number, joinRadius?: number): boolean;
  } | null;
}) {
  let elapsed = 0;
  const hoseFrames: { chain: Float32Array; count: number }[] = [];
  const dropsPerFrame: number[] = [];
  let curFrameDrops = 0;
  const mists: { at: THREE.Vector3; strength: number }[] = [];
  const strokes: StrokeCall[] = [];
  const pools: { at: THREE.Vector3; size: number; seconds: number }[] = [];

  const ctx = makeCtx({
    time: {
      get elapsed() { return elapsed; },
      dt: 1 / 60,
      scale: 1,
      paused: false,
      setScale() {},
      pause() {},
      resume() {},
    } as unknown as ReturnType<typeof makeCtx>['time'],
    physics: {
      raycastInto: (o: THREE.Vector3, d: THREE.Vector3, max: number, mask: number, out: RayHit) => {
        if (opts?.raycast) return opts.raycast(o, d, max, mask, out);
        // Flat floor at y = 0.
        if (d.y < -1e-4 && o.y >= 0) {
          const dist = o.y / -d.y;
          if (dist <= max) {
            out.point.set(o.x + d.x * dist, 0, o.z + d.z * dist);
            out.normal.set(0, 1, 0);
            out.distance = dist;
            out.surface = 'concrete';
            out.collider = null;
            return true;
          }
        }
        return false;
      },
    } as unknown as ReturnType<typeof makeCtx>['physics'],
    fx: {
      bloodHose: (chain: Float32Array, count: number) => {
        hoseFrames.push({ chain: chain.slice(0, count * BLOOD_STRIDE), count });
      },
      bloodJetDrop: () => { curFrameDrops++; },
      bloodJetMist: (at: THREE.Vector3, _dir: THREE.Vector3, strength = 1) => {
        mists.push({ at: at.clone(), strength });
      },
    } as unknown as ReturnType<typeof makeCtx>['fx'],
    render: {
      camera: { position: new THREE.Vector3(0, 1.6, 3) },
      decals: { add() {}, splat() {}, clear() {} },
    } as unknown as ReturnType<typeof makeCtx>['render'],
  });

  const blood = {
    bleedAt(p: THREE.Vector3, n: THREE.Vector3, amount: number) {
      strokes.push({ from: p.clone(), to: p.clone(), normal: n.clone(), width: amount, how: 'point' });
    },
    bleedStroke(from: THREE.Vector3, to: THREE.Vector3, normal: THREE.Vector3, width: number, _vel?: THREE.Vector3, how = 'arc') {
      strokes.push({ from: from.clone(), to: to.clone(), normal: normal.clone(), width, how });
    },
    pool(point: THREE.Vector3, size: number, seconds: number) {
      pools.push({ at: point.clone(), size, seconds });
    },
    droplet() {},
    isPouring: opts?.isPouring,
  } as unknown as BloodField;

  const spurt = new SpurtField(ctx, blood, null, opts?.tail2 ?? null);
  const root = new THREE.Group();
  new THREE.Scene().add(root);
  const bone = new THREE.Object3D();
  bone.position.set(0, 1.35, 0);
  root.add(bone);

  const step = (dt: number) => {
    curFrameDrops = 0;
    elapsed += dt;
    spurt.update(dt);
    dropsPerFrame.push(curFrameDrops);
  };

  return { spurt, ctx, root, bone, step, hoseFrames, dropsPerFrame, mists, strokes, pools, getTime: () => elapsed };
}

describe('SpurtField pulse slugs, drops, mist, and floor strokes', () => {
  it('samples the rotating cut through long frames and resets its cadence on reuse', () => {
    const flight = (hz: number) => {
      const h = makeHarness();
      const axis = new THREE.Vector3(0, -1, 0);
      h.spurt.start(h.bone, new THREE.Vector3(), axis, h.root, 0.78, 0.76, 0, 2.15, 'tumble');
      h.step(0);
      for (let i = 1; i <= hz / 5; i++) {
        h.bone.rotation.z = 24 * i / hz;
        h.bone.position.x = 7 * i / hz;
        h.step(1 / hz);
      }
      const arc = h.hoseFrames.at(-1)!;
      h.spurt.clear();
      h.spurt.start(h.bone, new THREE.Vector3(), axis, h.root, 1);
      h.step(0.05);
      expect(h.hoseFrames.at(-1)!.count).toBe(2 + Math.floor(0.05 * SpurtTuning.rate));
      return arc;
    };
    const slow = flight(20), fast = flight(120);
    expect(slow.count).toBeGreaterThan(15);
    expect(slow.count).toBe(fast.count);
    // The leading points should follow the same curve even with four releases in one frame.
    for (let i = 0; i < slow.count - 1; i++) {
      const o = i * BLOOD_STRIDE;
      const a = new THREE.Vector3().fromArray(slow.chain, o);
      const b = new THREE.Vector3().fromArray(fast.chain, o);
      expect(a.distanceTo(b)).toBeLessThan(0.065);
    }
  });

  it('gives a wide vessel a cohesive pulse without accelerating the globs, and resets bore on reuse', () => {
    const h = makeHarness();
    const start = (bore?: number) => h.spurt.start(h.bone, new THREE.Vector3(), new THREE.Vector3(1, 0, 0), h.root, 2.45, 1.32, 0.095, bore);
    start(1.94);
    h.step(1 / 60);
    const width = -h.hoseFrames.at(-1)!.chain[6]!;
    expect(width).toBeGreaterThan(0.075);
    for (let i = 0; i < 9; i++) h.step(1 / 60);
    const { chain, count } = h.hoseFrames.at(-1)!;
    expect(count).toBeGreaterThan(4);
    for (let i = 1; i < count; i++) expect(chain[i * BLOOD_STRIDE + 5]).toBe(0);
    expect(-chain[6]!).toBeLessThan(width * 0.7);
    h.spurt.clear();
    start();
    h.step(1 / 60);
    expect(h.hoseFrames.at(-1)!.chain[6]).toBeGreaterThan(0);
  });

  it('keeps neck wound slug <= 5 cm, slug/neck >= 1.8, >= 70% slug width at mid-life, and ~40% near the end', () => {
    const h = makeHarness();
    const duration = 4.0;
    h.spurt.start(h.bone, new THREE.Vector3(), new THREE.Vector3(1, 0.35, 0), h.root, duration, 1.35, 0.1);
    const earlyPushes: number[] = [];
    const midPushes: number[] = [];
    const latePushes: number[] = [];

    // Step across the full 4 s pumping life and inspect fresh nozzle globs (index 0, age === 0).
    for (let i = 0; i < 245; i++) {
      h.step(1 / 60);
      const t = h.getTime();
      const last = h.hoseFrames[h.hoseFrames.length - 1];
      if (!last || last.count === 0) continue;
      if (last.chain[3]! > 0.001) continue; // only nozzle point (age === 0)
      const push = last.chain[6]!;
      if (t <= 0.8) earlyPushes.push(push);
      else if (t >= 1.7 && t <= 2.65) midPushes.push(push);
      else if (t >= 3.3 && t <= 3.98) latePushes.push(push);
    }

    const startSlug = bloodHoseWidth(0, Math.max(...earlyPushes));
    const startNeck = bloodHoseWidth(0, Math.min(...earlyPushes));
    const midSlug = bloodHoseWidth(0, Math.max(...midPushes));
    const lateSlug = bloodHoseWidth(0, Math.max(...latePushes));

    expect(startSlug).toBeLessThanOrEqual(0.05);
    expect(startSlug / startNeck).toBeGreaterThanOrEqual(1.8);
    expect(midSlug / startSlug).toBeGreaterThanOrEqual(0.7);
    expect(lateSlug / startSlug).toBeGreaterThanOrEqual(0.32);
    expect(lateSlug / startSlug).toBeLessThanOrEqual(0.55);
    expect(heartbeat(0) / heartbeat(0.95)).toBeGreaterThan(1.7);
  });

  it('emits one wound mist per strong beat scaled by pressure', () => {
    const h = makeHarness();
    h.spurt.start(h.bone, new THREE.Vector3(), new THREE.Vector3(1, 0.2, 0), h.root, 4, 1.1, 0.1);
    for (let i = 0; i < 120; i++) h.step(1 / 60); // 2.0 s -> ~3 beats
    expect(h.mists.length).toBeGreaterThanOrEqual(2);
    expect(h.mists.length).toBeLessThanOrEqual(4);
    expect(h.spurt.mists).toBe(h.mists.length);
    // Later beat has lower pressure than first beat.
    expect(h.mists[h.mists.length - 1]!.strength).toBeLessThan(h.mists[0]!.strength);
  });

  it('sheds 8 to 20 real drops/s per full-pressure jet and enforces hard per-frame cap across 8 jets', () => {
    const single = makeHarness();
    single.spurt.start(single.bone, new THREE.Vector3(), new THREE.Vector3(1, 0.45, 0), single.root, 6, 1.0, 0.2);
    const secs = 1.5;
    const frames = Math.round(secs * 60);
    for (let i = 0; i < frames; i++) single.step(1 / 60);
    const rate = single.spurt.shedDrops / secs;
    expect(rate).toBeGreaterThanOrEqual(8);
    expect(rate).toBeLessThanOrEqual(20);

    // 8 concurrent full-pressure jets must never exceed maxDropsPerFrame in any single frame.
    const crowd = makeHarness();
    for (let j = 0; j < 8; j++) {
      const b = new THREE.Object3D();
      b.position.set(j * 0.5, 1.4, 0);
      crowd.root.add(b);
      crowd.spurt.start(b, new THREE.Vector3(), new THREE.Vector3(0, 0.5, 1), crowd.root, 6, 1.2, 0.2);
    }
    for (let i = 0; i < 90; i++) crowd.step(1 / 60);
    const peakFrame = Math.max(...crowd.dropsPerFrame);
    expect(peakFrame).toBeGreaterThan(0);
    expect(peakFrame).toBeLessThanOrEqual(SpurtTuning.maxDropsPerFrame);
  });

  it('joins two landings 0.5 m apart within 0.2 s into ONE stretched mark and never drops an isolated landing', () => {
    // Feed two exact landings via controlled raycast hits at t=0.05 (x=0) and t=0.18 (x=0.5), then stop.
    let landingIdx = 0;
    const landingTimes = [0.05, 0.18];
    const landingPts = [new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.5, 0, 0)];
    let nowRef = 0;

    const h = makeHarness({
      raycast: (o, d, _max, _mask, out) => {
        // Ignore downward ground probes (start above floor and point straight down).
        if (d.y < -0.99 && Math.abs(d.x) < 1e-4 && Math.abs(d.z) < 1e-4) {
          out.point.set(o.x, -50, o.z);
          out.normal.set(0, 1, 0);
          out.distance = 50;
          return true;
        }
        if (landingIdx < landingTimes.length && nowRef >= landingTimes[landingIdx]!) {
          out.point.copy(landingPts[landingIdx]!);
          out.normal.set(0, 1, 0);
          out.distance = 0.05;
          landingIdx++;
          return true;
        }
        return false;
      },
    });

    const id = h.spurt.start(h.bone, new THREE.Vector3(), new THREE.Vector3(1, 0, 0), h.root, 0.22, 1.0, 0);
    for (let i = 0; i < 35; i++) {
      nowRef = h.getTime() + 1 / 60;
      h.step(1 / 60);
      if (i === 12) h.spurt.stop(id);
    }
    expect(landingIdx).toBe(2);
    expect(h.strokes.length).toBe(1);
    const joined = h.strokes[0]!;
    expect(joined.from.distanceTo(joined.to)).toBeCloseTo(0.5, 2);

    // Isolated single landing also never vanishes unmarked.
    let singleFired = false;
    const h2 = makeHarness({
      raycast: (o, d, _max, _mask, out) => {
        if (d.y < -0.99 && Math.abs(d.x) < 1e-4 && Math.abs(d.z) < 1e-4) {
          out.point.set(o.x, -50, o.z);
          out.normal.set(0, 1, 0);
          out.distance = 50;
          return true;
        }
        if (!singleFired) {
          singleFired = true;
          out.point.set(1.2, 0, 0.4);
          out.normal.set(0, 1, 0);
          out.distance = 0.05;
          return true;
        }
        return false;
      },
    });
    const id2 = h2.spurt.start(h2.bone, new THREE.Vector3(), new THREE.Vector3(1, 0, 0), h2.root, 0.05, 1.0, 0);
    for (let i = 0; i < 30; i++) {
      h2.step(1 / 60);
      if (i === 3) h2.spurt.stop(id2);
    }
    expect(singleFired).toBe(true);
    expect(h2.strokes.length).toBe(1);
  });

  it('stains floor crossings even without glob raycasts and stays <= 15 marks/s while sweeping', () => {
    // Only ground probe hits y = 0; glob raycasts always miss so every landing uses the floor-crossing path.
    const h = makeHarness({
      raycast: (o, d, max, _mask, out) => {
        if (d.y < -0.99 && Math.abs(d.x) < 1e-4 && Math.abs(d.z) < 1e-4 && o.y >= 0 && o.y <= max) {
          out.point.set(o.x, 0, o.z);
          out.normal.set(0, 1, 0);
          out.distance = o.y;
          return true;
        }
        return false;
      },
    });
    h.spurt.start(h.bone, new THREE.Vector3(), new THREE.Vector3(1, 0.15, 0), h.root, 5, 1.2, 0.4);
    const secs = 2.0;
    const frames = Math.round(secs * 60);
    for (let i = 0; i < frames; i++) {
      // Sweep the wound across the floor.
      h.bone.rotation.y = (i / frames) * 1.6;
      h.step(1 / 60);
    }
    expect(h.strokes.length).toBeGreaterThan(8);
    expect(h.strokes.length / secs).toBeLessThanOrEqual(15);
    // Joined strokes actually stretch across the floor (not all zero-length points).
    const stretched = h.strokes.filter(s => s.from.distanceTo(s.to) > 0.1);
    expect(stretched.length).toBeGreaterThan(4);
  });

  it('leaves one continuous floor line (max gap <= 10 cm between joined marks) along a 3 s sweeping jet at <= 15 marks/s', () => {
    const h = makeHarness();
    const secs = 3.0;
    h.spurt.start(h.bone, new THREE.Vector3(), new THREE.Vector3(0.92, 0.38, 0).normalize(), h.root, secs, 1.25, 0.08);
    // Run the full 3 s sweep (matching View D) plus a brief tail so airborne globs land and flush.
    for (let f = 0; f < 195; f++) {
      const sweepT = Math.max(0, (f - 33) / 147);
      h.bone.rotation.y = (sweepT - 0.45) * 1.15;
      h.step(1 / 60);
    }
    expect(h.strokes.length).toBeGreaterThan(10);
    expect(h.strokes.length / secs).toBeLessThanOrEqual(15);
    let maxGap = 0;
    for (let i = 1; i < h.strokes.length; i++) {
      const prev = h.strokes[i - 1]!;
      const next = h.strokes[i]!;
      const gap = prev.to.distanceTo(next.from);
      if (gap > maxGap) maxGap = gap;
    }
    expect(maxGap).toBeLessThanOrEqual(0.1);
    // Every pumping stroke uses continuous arterial arc strokes rather than dotted walking trails.
    expect(h.strokes.every(s => s.how === 'arc')).toBe(true);
  });

  it('starts a growing floor pool when landings linger within 15 cm for > 0.4 s', () => {
    // Straight downward jet with leanScale 0 so all globs hit the same ~10 cm floor spot.
    const h = makeHarness();
    h.bone.position.set(0, 0.65, 0);
    h.spurt.start(h.bone, new THREE.Vector3(), new THREE.Vector3(0, -1, 0), h.root, 3, 0.8, 0);
    for (let i = 0; i < 65; i++) h.step(1 / 60); // ~1.08 s
    expect(h.pools.length).toBeGreaterThanOrEqual(1);
    expect(h.spurt.poolsStarted).toBe(h.pools.length);
  });

  it('keeps floor-landing arterial spurts as directional streaks rather than routing them into round pour pools', () => {
    const floorFeeds: { x: number; z: number; vol: number; join: number }[] = [];
    const h = makeHarness({
      isPouring: () => true,
      tail2: {
        points: 0,
        append: (_chain, count) => count,
        feedFloorAt: (pt, _n, vol, join = 0.24) => {
          floorFeeds.push({ x: pt.x, z: pt.z, vol, join });
          return true;
        },
      },
    });
    // Low sweeping spurt from a wounded/lying body paints arterial streaks on the floor, never pour pool discs.
    h.bone.position.set(0, 0.35, 0);
    h.spurt.start(h.bone, new THREE.Vector3(), new THREE.Vector3(0.85, -0.35, 0).normalize(), h.root, 1.5, 0.95, 0.25);
    for (let i = 0; i < 90; i++) {
      h.bone.rotation.y = (i / 90) * 1.1;
      h.step(1 / 60);
    }
    expect(h.strokes.length).toBeGreaterThan(2);
    expect(floorFeeds.length).toBe(0);

    // Standing body (1.35 m high) sweeping out to the floor also lays arterial arc strokes.
    const standFeeds: number[] = [];
    const hStand = makeHarness({
      isPouring: () => true,
      tail2: {
        points: 0,
        append: (_chain, count) => count,
        feedFloorAt: (_pt, _n, vol) => { standFeeds.push(vol); return true; },
      },
    });
    hStand.bone.position.set(0, 1.35, 0);
    hStand.spurt.start(hStand.bone, new THREE.Vector3(), new THREE.Vector3(0.92, 0.38, 0).normalize(), hStand.root, 1.2, 1.15, 0.08);
    for (let i = 0; i < 90; i++) hStand.step(1 / 60);
    expect(hStand.strokes.length).toBeGreaterThan(0);
    expect(standFeeds.length).toBe(0);
  });
});

describe('Decals re-wetting on fresh blood over dried stains', () => {
  it('freshens nearby blood decals older than 15 s in the same cell when fresh blood lands', () => {
    const patcher = { apply: (m: THREE.MeshStandardMaterial) => m } as unknown as MaterialPatcher;
    const atlas = { albedo: null, surface: null } as unknown as BakedSet;
    const decals = new Decals(patcher, atlas);
    const cam = new THREE.PerspectiveCamera();
    const p = new THREE.Vector3(2, 0, 2);
    const n = new THREE.Vector3(0, 1, 0);
    const vel = new THREE.Vector3(1, -1, 0);

    decals.update(1, null as unknown as THREE.Texture, cam);
    decals.splat(p, n, 0.4, vel, 'arc', 0.25);
    let bloodBase = 0;
    for (const r of DECAL_RINGS) {
      if (r === 'blood') break;
      bloodBase += RING_CAPACITY[r];
    }
    const decalAttr = decals.mesh.geometry.getAttribute('aDecal') as THREE.InstancedBufferAttribute;
    expect(decalAttr.getY(bloodBase)).toBeCloseTo(1, 3);

    // 20 seconds later (> 15 s dried), fresh blood lands in the same cell and re-wets the dried slot.
    decals.update(20, null as unknown as THREE.Texture, cam);
    decals.splat(new THREE.Vector3(2.1, 0, 2.05), n, 0.4, vel, 'arc', 0.25);
    expect(decalAttr.getY(bloodBase)).toBeGreaterThan(10);
    expect(decalAttr.getY(bloodBase)).toBeLessThan(21);
  });
});

describe('jet sampling under load', () => {
  it('gives each glob a distinct time and position on a long first frame', () => {
    const h = makeHarness();
    h.spurt.start(h.bone, new THREE.Vector3(), new THREE.Vector3(1, 0, 0), h.root, 3, 1, 0);
    h.step(0.08);
    const { chain, count } = h.hoseFrames[0]!;
    expect(count).toBeGreaterThanOrEqual(4);
    const ages = Array.from({ length: count }, (_, i) => chain[i * BLOOD_STRIDE + 3]!);
    expect(ages[0]).toBe(0);
    expect(ages[1]).toBeGreaterThan(0);
    expect(ages[2]! - ages[1]!).toBeCloseTo(1 / SpurtTuning.rate);
    expect(ages[count - 1]).toBeCloseTo(0.08);
    expect(new Set(Array.from({ length: count }, (_, i) => chain[i * BLOOD_STRIDE])).size).toBe(count);
    h.spurt.forget(h.root, true);
    expect(h.spurt.live).toBe(0);
  });

  it('sweeps deferred travel through a thin wall and shares the cap with floor probes', () => {
    let rays = 0;
    const h = makeHarness({ raycast(o, d, max, _mask, out) {
      rays++;
      if (d.x <= 0 || o.x > 0.3 || o.x + d.x * max < 0.3) return false;
      out.distance = (0.3 - o.x) / d.x;
      out.point.copy(o).addScaledVector(d, out.distance);
      out.normal.set(-1, 0, 0);
      return true;
    } });
    for (let i = 0; i < SpurtTuning.max; i++) {
      h.spurt.start(h.bone, new THREE.Vector3(0, 0, i), new THREE.Vector3(1, 0, 0), h.root, 1, 1, 0);
    }
    for (let f = 0; f < 90; f++) {
      rays = 0;
      h.step(1 / 60);
      expect(rays).toBeLessThanOrEqual(SpurtTuning.raysPerFrame);
    }
    const hits = new Set(h.strokes.map(s => Math.round(s.from.z)));
    for (let i = 0; i < SpurtTuning.max; i++) expect(hits.has(i)).toBe(true);
  });
});
