import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AudioEngine } from '../audio/AudioEngine';
import type { Sound } from '../audio/bank';
import { lookup, type SoundDef } from '../audio/catalog';
import type { CharacterInstance, Ctx, MaterialLibrary, RayHit } from '../core/contracts';
import { Gore6 } from '../core/gore6';
import { mulberry32, SeededRandom } from '../core/math';
import type { FxCore } from '../fx/core';
import { BloodLayer } from '../fx/layers/blood';
import { makeUniforms } from '../fx/layers/shared';
import { bloodPourSplash } from '../fx/recipes/blood';
import { StainQueue } from '../fx/stains';
import { Decals } from '../render/Decals';
import { decalSound } from '../render/decalSound';
import type { MaterialPatcher } from '../render/materials/patch';
import type { BakedSet } from '../render/materials/TextureBaker';
import { makeCtx } from '../sandbox/harness';
import { BloodField } from './blood';
import { PourField } from './pour';

const saved = Gore6.streams;
afterEach(() => {
  vi.restoreAllMocks();
  Gore6.streams = saved;
});

const v = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const up = v(0, 1);
function renderer() {
  return new Decals({ apply() {} } as unknown as MaterialPatcher, { albedo: null, surface: null } as unknown as BakedSet);
}

// Real bank selection, frame limits, fallback, pitch and culling. Only
// replace the WebAudio endpoint and decoded samples.
function mixer(ctx: Ctx) {
  const audio = new AudioEngine(ctx);
  const played: { id: string; index: number; pitch: number }[] = [];
  const sounds = new Map<string, Sound>();
  for (const id of ['impact_decal_drop_small', 'impact_decal_drop_medium', 'impact_decal_drop_large',
    'impact_decal_drop_synth', 'blood_splash', 'impact_decal_wet']) {
    const def = lookup(id)!;
    const buffers = Array.from({ length: def.files?.length ?? (id === 'blood_splash' ? 1 : 3) }, () => ({} as AudioBuffer));
    sounds.set(id, { def, buffers, trim: 1, loudSum: 0, lastPick: -1, lastFrame: -1, frameCount: 0, wanted: false });
  }
  const voice = {
    begin(def: SoundDef, buffer: AudioBuffer, _gain: number, pitch: number) {
      played.push({ id: def.id, index: sounds.get(def.id)!.buffers!.indexOf(buffer), pitch });
    },
    place() {}, anchor() {}, applyDistance() {},
  };
  Object.assign(audio, { sounds, ac: { state: 'running', currentTime: 1 }, claim: () => voice });
  return { audio, played, sounds };
}

function stage() {
  const scene = new THREE.Scene(), root = new THREE.Group(), decals = renderer();
  scene.add(root);
  const char = { root, bones: [root] } as unknown as CharacterInstance;
  const core = { bloodNow: 0, crowns: new SeededRandom(),
    blood: new BloodLayer(scene, makeUniforms(), { patch() {} } as unknown as MaterialLibrary) } as FxCore;
  const ctx = makeCtx({
    render: { decals } as unknown as Ctx['render'],
    player: { position: v(0, 1.6) } as Ctx['player'],
    physics: {
      raycastInto(p: THREE.Vector3, d: THREE.Vector3, max: number, _mask: number, hit: RayHit) {
        if (d.y >= 0 || p.y < 0 || -p.y / d.y > max) return false;
        hit.distance = -p.y / d.y;
        hit.point.copy(p).addScaledVector(d, hit.distance);
        hit.normal.copy(up);
        return true;
      },
    } as Ctx['physics'],
    fx: { bloodPourSplash: (p: THREE.Vector3, stream: boolean) => bloodPourSplash(core, p, stream) } as Ctx['fx'],
  });
  const { audio, played, sounds } = mixer(ctx);
  ctx.audio = audio;
  decals.onSpawn = decalSound(ctx);
  return { ctx, char, root, core, decals, pour: new PourField(ctx), blood: new BloodField(ctx), audio, played, sounds };
}

describe('late liquid and slide variation', () => {
  it('keeps the moving stream, dry drop, pool promotion and reissued death mark without drawing from play', () => {
    const run = (enabled: boolean) => {
      Gore6.streams = enabled;
      const { ctx, char, root, core, decals, pour, played } = stage();
      const rng = vi.spyOn(Math, 'random').mockImplementation(mulberry32(13));
      try {
        root.position.set(-1, 0.33, 1);
        root.updateMatrixWorld();
        for (let j = 0; j < 2; j++) pour.feed(char, root, 0, 0, 0, 0, 0.8, 2);
        pour.feed(char, root, 0, 0.5, 0.27, 0.8, 0.27, 1);
        pour.startDeathPool(root, v(2, 0.3), 0, 1, 'torso');
        const record = [];
        for (let i = 0; i < 125; i++) {
          if (i < 36) root.position.x += 0.023;
          root.updateMatrixWorld();
          if (i === 67) decals.clear(); // Simulate a pool whose slot has been recycled.
          ctx.time.tick(1 / 60);
          core.bloodNow = ctx.time.elapsed;
          pour.update(1 / 60);
          record.push([pour.dryDropsDropped, pour.dropsLanded, pour.splashesEmitted, pour.poolJoins, decals.live('blood')]);
        }
        const draws = rng.mock.calls.length;
        expect(pour.dryDropsDropped).toBeGreaterThan(3);
        expect(pour.dropsLanded).toBeGreaterThan(0);
        expect(pour.poolsCreated).toBeGreaterThanOrEqual(2);
        expect(pour.poolJoins).toBeGreaterThan(0);
        expect(core.blood.ring.highCount).toBeGreaterThan(10);
        expect(played.some(p => p.id === 'blood_splash')).toBe(true);
        expect(played.filter(p => p.id === 'impact_decal_drop_large').length).toBeGreaterThan(2);
        return { record, pools: pour.inspectPools(), cues: played.map(p => p.id), draws };
      } finally { rng.mockRestore(); }
    };
    const { draws, ...active } = run(true);
    const { draws: earlierDraws, ...earlier } = run(false);
    expect(draws).toBe(0);
    expect(earlierDraws).toBeGreaterThan(100);
    expect(active).toEqual(earlier);
  });

  it('keeps the old draw order for a body, a crawling piece, a missed cast, a fading slide and a queued drag', () => {
    const { blood, decals, ctx, played } = stage();
    const rng = vi.spyOn(Math, 'random').mockImplementation(mulberry32(99));
    for (const enabled of [false, true]) {
      Gore6.streams = enabled;
      ctx.time.tick(1 / 60);
      rng.mockClear();
      blood.bodySmear(v(0, 0.1), 1, 0, {});
      blood.bodySmear(v(1, 0.1), -1, 0, {}, true);
      blood.bodySmear(v(1, 4), 0, 1, {});
      blood.smear(v(2, 0.1), 1, 0, 0.6, 0.45);
      blood.drag(v(3, 0.1), 0, 1, 1.4);
      blood.update(1 / 60);
      // 3 size rolls, 4+4+3+4 for the marks and a buffer + jitter
      // for each of the four sounds (unless collapsed by the frame cap).
      const jitter = Math.min(4, lookup('impact_decal_wet')!.perFrame);
      expect(rng.mock.calls.length).toBe(enabled ? 0 : 22 + jitter);
      expect(decals.live('blood')).toBe(enabled ? 6 : 3);
      expect(decals.live('big')).toBe(enabled ? 2 : 1);
      expect(blood.wetAt(3, 0, 0.5)).toBe(true);
    }
    expect(played.every(p => p.id === 'impact_decal_wet')).toBe(true);
    // Ordinary damage still owns its old random numbers.
    ctx.time.tick(1 / 60);
    decals.splat(v(2), up, 0.12, v(0, -4));
    expect(rng).toHaveBeenCalledTimes(7);
  });

  it('lets queued landings and walking trails move across frames without shifting the next shared draw', () => {
    const { blood, decals, ctx, played } = stage();
    const stains = new StainQueue(), respond = vi.fn();
    const drop = { time: 0, x: 1, y: 0, z: 0, vx: 1, vy: -1, vz: 0, nx: 0, ny: 1, nz: 0 };
    const rng = vi.spyOn(Math, 'random').mockImplementation(mulberry32(99));
    for (const enabled of [false, true]) {
      Gore6.streams = enabled;
      stains.clear();
      ctx.time.tick(1 / 60);
      rng.mockClear();
      respond.mockClear();
      stains.book(0.5, drop, 0.1);
      stains.run(0.49, decals, respond);
      expect(respond).not.toHaveBeenCalled();
      expect(rng).not.toHaveBeenCalled();
      stains.run(0.51, decals, respond);
      stains.run(0.64, decals, respond);
      expect(respond).toHaveBeenCalledOnce();
      expect(rng).toHaveBeenCalledTimes(enabled ? 0 : 6);
      blood.bigRay('trail', v(1, 0.3), v(0, -1), 1, 0.8, v(1));
      blood.update(1 / 60);
      expect(rng).toHaveBeenCalledTimes(enabled ? 0 : 12);
    }
    expect(played).toHaveLength(4);
    expect(decals.live('blood')).toBe(4);
    // A cast from a swing still uses its own original draws.
    ctx.time.tick(1 / 60);
    blood.bigRay('cast', v(1, 0.3), v(0, -1), 1, 0.8, v(1));
    blood.update(1 / 60);
    expect(rng).toHaveBeenCalledTimes(6);
  });

  it('keeps body contact width independent of intervening boot wipes and resets it on clear', () => {
    const { blood } = stage();
    const marks = vi.spyOn(blood, 'smear');
    const press = () => {
      blood.bodySmear(v(0, 0.1), 1, 0, {});
      return marks.mock.calls.at(-1)![3];
    };
    const first = press(), second = press();
    expect(first).not.toBe(second);
    blood.clear();
    expect(press()).toBe(first);
    blood.smear(v(1, 0.1), 1, 0, 0.7, 0.25);
    expect(press()).toBe(second);
  });

  it('keeps the full variation, tilted and wall shapes, mirrored cells and pool links for identical draws', () => {
    const stamp = (local: boolean) => {
      const d = renderer(), seeded = mulberry32(94);
      const rng = vi.spyOn(Math, 'random').mockImplementation(seeded);
      const random = local ? seeded : undefined;
      try {
        d.splat(v(-1), up, 0.1, v(0, -4), 'drop', undefined, random);
        d.splat(v(-2), v(0.3, 1).normalize(), 0.11, v(4, -2, 1), 'drop', undefined, random);
        d.splat(v(0, 2), v(1), 1.6, v(-3), 'drop', undefined, random);
        d.add('bloodSmear', v(1), up, 0.73, undefined, random);
        d.wipe(v(2), up, 0.5, 1.7, 0.69, random);
        d.big('drag', v(3), up, 1.5, v(0, 0, 1), false, random);
        d.big('drag', v(4), up, 1, up, false, random);
        for (const x of [5, 5.5]) d.placePool(v(x), up, 0.55, 0, 1, 'pour', undefined, random);
        const first = d.base('blood'), end = first + d.live('blood');
        const matrices = d.mesh.instanceMatrix.array;
        expect(matrices[(end - 1) * 16 + 11]).toBeGreaterThan(0);
        if (local) expect(rng).not.toHaveBeenCalled();
        return ['blood', 'big'].map(name => {
          const type = name as 'blood' | 'big', start = d.base(type), end = start + d.live(type);
          return [matrices.slice(start * 16, end * 16), d.mesh.geometry.getAttribute('aDecal').array.slice(start * 4, end * 4)];
        });
      } finally { rng.mockRestore(); }
    };
    expect(stamp(true)).toEqual(stamp(false));
  });

  it('preserves the crown particle and shader distributions, including both drop counts', () => {
    const { core } = stage();
    const ring = core.blood.ring, counts = new Set<number>();
    const rng = vi.spyOn(Math, 'random');
    for (let seed = 0; seed < 8; seed++) {
      for (const stream of [false, true]) {
        ring.clear();
        Gore6.streams = false;
        rng.mockClear().mockImplementation(mulberry32(seed));
        bloodPourSplash(core, v(), stream);
        const n = ring.highCount, data = ring.data.slice(0, n * ring.stride);
        counts.add(n);
        expect(rng).toHaveBeenCalledTimes((stream ? 1 : 2) + 7 * n);
        ring.clear();
        Gore6.streams = true;
        core.crowns.seed(seed);
        rng.mockClear();
        bloodPourSplash(core, v(), stream);
        expect(rng).not.toHaveBeenCalled();
        expect(ring.highCount).toBe(n);
        expect(ring.data.slice(0, n * ring.stride)).toEqual(data);
      }
    }
    expect([...counts].sort()).toEqual([2, 4, 5]);
  });

  it('keeps take rotation, pitch spread and missing-sample fallback independent of decal shape', () => {
    const { ctx, pour, played, sounds } = stage();
    const rng = vi.spyOn(Math, 'random');
    for (let i = 0; i < 8; i++) {
      ctx.time.tick(1 / 60);
      pour.feedFloorAt(v(i * 0.45), up, 0.1);
    }
    expect(played).toHaveLength(8);
    expect(played.every((p, i) => p.id === 'impact_decal_drop_small' && p.index !== played[i - 1]?.index)).toBe(true);
    expect(new Set(played.map(p => p.pitch)).size).toBe(8);
    sounds.get('impact_decal_drop_small')!.buffers = null;
    ctx.time.tick(1 / 60);
    pour.feedFloorAt(v(-1), up, 0.1);
    expect(played.at(-1)?.id).toBe('impact_decal_drop_synth');
    expect(rng).not.toHaveBeenCalled();
  });
});
