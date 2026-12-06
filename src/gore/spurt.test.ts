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
  } as unknown as BloodField;

  const spurt = new SpurtField(ctx, blood);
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
  it('encodes heartbeat push per glob so pulse slugs are >= 1.8x wider than thin necks', () => {
    const h = makeHarness();
    h.spurt.start(h.bone, new THREE.Vector3(), new THREE.Vector3(1, 0.35, 0), h.root, 5, 1.2, 0.1);
    // Run one full beat (~0.62s) so both systolic peak and diastolic trough globs coexist in the chain.
    for (let i = 0; i < 42; i++) h.step(1 / 60);

    let minPush = Infinity;
    let maxPush = 0;
    for (const f of h.hoseFrames) {
      for (let i = 0; i < f.count; i++) {
        const push = f.chain[i * BLOOD_STRIDE + 6]!;
        if (push > 0) {
          if (push < minPush) minPush = push;
          if (push > maxPush) maxPush = push;
        }
      }
    }
    expect(maxPush).toBeGreaterThan(minPush);
    expect(bloodHoseWidth(0.15, maxPush) / bloodHoseWidth(0.15, minPush)).toBeGreaterThanOrEqual(1.8);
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

  it('starts a growing floor pool when landings linger within 15 cm for > 0.4 s', () => {
    // Straight downward jet with leanScale 0 so all globs hit the same ~10 cm floor spot.
    const h = makeHarness();
    h.bone.position.set(0, 0.65, 0);
    h.spurt.start(h.bone, new THREE.Vector3(), new THREE.Vector3(0, -1, 0), h.root, 3, 0.8, 0);
    for (let i = 0; i < 65; i++) h.step(1 / 60); // ~1.08 s
    expect(h.pools.length).toBeGreaterThanOrEqual(1);
    expect(h.spurt.poolsStarted).toBe(h.pools.length);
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
