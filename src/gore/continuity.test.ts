import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Ctx, MaterialLibrary, PlayOptions, RayHit } from '../core/contracts';
import { Gore6 } from '../core/gore6';
import { mulberry32 } from '../core/math';
import type { FxCore } from '../fx/core';
import { BloodLayer } from '../fx/layers/blood';
import { makeUniforms } from '../fx/layers/shared';
import { bloodDrip, bloodSpray } from '../fx/recipes/blood';
import { StainQueue } from '../fx/stains';
import { Decals } from '../render/Decals';
import { decalSound } from '../render/decalSound';
import type { MaterialPatcher } from '../render/materials/patch';
import type { BakedSet } from '../render/materials/TextureBaker';
import { makeCtx } from '../sandbox/harness';
import { BloodTuning } from './blood';
import { Gore } from './index';
import type { Rag, RagPart } from './rag';

const saved = Gore6.continuity;
afterEach(() => {
  Gore6.continuity = saved;
  vi.restoreAllMocks();
});

const v = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const up = v(0, 1);
function fixture() {
  const scene = new THREE.Scene();
  const decals = new Decals({ apply() {} } as unknown as MaterialPatcher, {} as BakedSet);
  const core = {
    blood: new BloodLayer(scene, makeUniforms(), { patch() {} } as unknown as MaterialLibrary),
    bloodNow: 0, floorAt: () => 0, wallAlong: () => null, stains: new StainQueue(),
  } as unknown as FxCore;
  const play = vi.fn((_id: string, _options?: PlayOptions) => {});
  const ctx = makeCtx({
    render: { scene, decals } as unknown as Ctx['render'],
    audio: { play } as unknown as Ctx['audio'],
    physics: {
      raycastInto(p: THREE.Vector3, dir: THREE.Vector3, max: number, _mask: number, hit: RayHit) {
        if (dir.y >= 0 || p.y < 0 || -p.y / dir.y > max) return false;
        hit.point.copy(p).addScaledVector(dir, -p.y / dir.y);
        hit.normal.copy(up);
        return true;
      },
    } as Ctx['physics'],
    fx: {
      bloodSpray: (...args) => bloodSpray(core, ...args),
      bloodDrip: (...args) => bloodDrip(core, ...args),
    } as Ctx['fx'],
  });
  decals.onSpawn = decalSound(ctx);
  const gore = new Gore(ctx);
  const ring = core.blood.ring;
  const records = () => ring.data.slice(0, ring.highCount * ring.stride);
  return { core, gore, decals, play, ring, records };
}

describe('late contact variation', () => {
  it('keeps the floor fan, wet pickup, cues and cooldown while leaving shared draws alone', () => {
    const { gore, decals, play, core, ring, records } = fixture();
    const part = { p: v(0, 0.17), v: v(2.8, 0.1, 0.2), dv: 5.55, dvDir: up } as RagPart;
    const rng = vi.spyOn(Math, 'random').mockImplementation(mulberry32(52));
    const land = (local: boolean) => {
      Gore6.continuity = local;
      gore.clear();
      decals.clear();
      core.stains.clear();
      ring.clear();
      play.mockClear();
      rng.mockClear();
      // Compare the same ink and spray with the same rolls on either source.
      if (!local) rng.mockImplementation(gore['slamPaint']);
      const rag = { slamSplatsLeft: 4 } as Rag;
      gore['splatImpact'](rag, part, 5.55, false, up, 1);
      expect(rag.slamSplatsLeft).toBe(3);
      expect(rag.nextSlamSplatAt).toBeCloseTo(1.18);
      expect(gore.blood.wetAt(0, 0, 0)).toBe(true);
      expect(decals.live('big')).toBe(2);
      expect(decals.live('blood')).toBe(5);
      expect(ring.highCount).toBe(8);
      expect(play).toHaveBeenCalledTimes(7);
      expect(play.mock.calls.every(([, options]) => options?.localVariation === local)).toBe(true);
      if (local) expect(rng).not.toHaveBeenCalled();
      else expect(rng).toHaveBeenCalledTimes(89);
      const start = decals.base('blood') * 16;
      return { spray: records(), placement: decals.mesh.instanceMatrix.array.slice(start, start + 5 * 16) };
    };
    const first = land(true), earlier = land(false);
    expect(land(true)).toEqual(first);
    expect(earlier).toEqual(first);
  });

  it('keeps all spray vertices and landing times for identical rolls, including ordinary blasts', () => {
    const { core, ring, records } = fixture();
    const rng = vi.spyOn(Math, 'random'), book = vi.spyOn(core.stains, 'book');
    for (const radial of [false, true]) for (const weight of [0.38, 0.83]) {
      const run = (local: boolean) => {
        ring.clear();
        core.stains.clear();
        book.mockClear();
        rng.mockClear().mockImplementation(mulberry32(91));
        bloodSpray(core, v(0, 0.4), v(1), weight, radial, local ? mulberry32(91) : undefined);
        if (local) expect(rng).not.toHaveBeenCalled();
        else expect(rng.mock.calls.length).toBeGreaterThan(32);
        expect(book.mock.calls.length).toBeGreaterThan(4);
        return { vertices: records(), marks: book.mock.calls.map(([at, , size]) => [at, size]) };
      };
      expect(run(true)).toEqual(run(false));
    }
  });

  it('uses the existing seam phase on a visible drop and keeps the overflow and ordinary drip paths', () => {
    const { gore, ring, records } = fixture();
    const seam = gore.sliced.seamBleed, overflow = vi.spyOn(gore.blood, 'droplet');
    const mesh = new THREE.Group();
    mesh.position.y = 1;
    const rng = vi.spyOn(Math, 'random').mockImplementation(mulberry32(11));
    const emit = (local: boolean) => {
      Gore6.continuity = local;
      const roll = vi.fn(mulberry32(27));
      const track = { group: { rng: roll }, half: { mesh } } as unknown as Parameters<typeof seam['emitWorldDrop']>[0];
      seam['emitWorldDrop'](track, false, 0, 0, 0, 0, 0.9, 0.14);
      expect(roll).toHaveBeenCalledTimes(4);
      return roll.mock.results[3]!.value;
    };
    const first = emit(true), bead = records();
    expect(ring.highCount).toBe(1);
    for (let i = 1; i <= BloodTuning.dripsPerFrame; i++) emit(true);
    expect(overflow).toHaveBeenCalledOnce();
    expect(overflow.mock.calls[0]![7]).toBe(first);
    expect(rng).not.toHaveBeenCalled();
    gore.blood.clear();
    ring.clear();
    emit(true);
    expect(records()).toEqual(bead);
    emit(false);
    expect(rng).toHaveBeenCalledTimes(3);
    gore.blood.drip(v(0, 1));
    expect(rng).toHaveBeenCalledTimes(6);
  });
});
