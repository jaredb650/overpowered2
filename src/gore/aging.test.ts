import { afterEach, describe, expect, it, vi } from 'vitest';
import { Mesh, MeshBasicMaterial, Scene, Vector3 } from 'three';
import { reopen, saveReopened } from '../characters/anatomy/aging';
import { EXTRA_ALL, EXTRA_FIRE, EXTRA_PARAMS, EXTRA_REOPEN } from '../characters/anatomy/glsl';
import { WoundKind, WoundRegion, newWoundSpec } from '../characters/anatomy/wounds';
import { HumanoidBone as B, humanoidRig } from '../characters/rig';
import type { CorpseHit, Ctx } from '../core/contracts';
import { Gore4 } from '../core/gore4';
import { dryStep, filmHasSet, LooseFilm } from './aging';
import { FarBatch, type FarBuffers } from './far';
import { TestDummy } from './testDummy';

const wasEnabled = Gore4.aging;
afterEach(() => { Gore4.aging = wasEnabled; });

describe('material time', () => {
  it('uses a monotonic six-step clock with the last two steps too dry for broad drags', () => {
    const steps = Array.from({ length: 301 }, (_, i) => dryStep(3 + i, 3));
    expect([...new Set(steps)]).toEqual([0, 1/6, 2/6, 3/6, 4/6, 5/6, 1]);
    expect(steps[89]).toBe(1);
    expect(steps[300]).toBe(1);
    expect(filmHasSet(steps[63]!)).toBe(false);
    expect(filmHasSet(steps[64]!)).toBe(true);
    Gore4.aging = false;
    expect(filmHasSet(1)).toBe(false);
  });

  it('leaves wet surfaces, heat, paint, dents and soot alone', () => {
    const d = new Float32Array(EXTRA_ALL * 4);
    const w = newWoundSpec();
    reopen(d, 0, w, 0);
    d[EXTRA_FIRE * 4 + 7] = 1;
    for (const kind of [WoundKind.sear, WoundKind.graze, WoundKind.dent, WoundKind.burn]) {
      reopen(d, 0, { ...w, kind }, 0);
    }
    d[EXTRA_PARAMS * 4 + 2] = 0.55;
    reopen(d, 0, w, 0);
    expect(saveReopened(d, 0, 0)).toBeUndefined();
    expect(d[EXTRA_FIRE * 4 + 7]).toBe(1);
  });

  it('refreshes only the same side and limb, saves four sites and ages through a snapshot', () => {
    const extras = 46 * 16;
    const d = new Float32Array(extras + EXTRA_ALL * 4);
    d[extras + EXTRA_FIRE * 4 + 7] = 1;
    const w = { ...newWoundSpec(), regions:WoundRegion.armR };
    reopen(d, extras, w, 300);
    reopen(d, extras, { ...w, cx:0.005 }, 301);
    reopen(d, extras, { ...w, nz:-1 }, 302);
    reopen(d, extras, { ...w, regions:WoundRegion.trunk }, 303);
    const copy = saveReopened(d, extras, 303)!;
    expect(copy.byteLength).toBe(144);
    expect(Array.from(copy.slice(0,4))).toEqual([335,336,337,0]);
    reopen(d, extras, { ...w, cx:0.1 }, 304);
    reopen(d, extras, { ...w, cx:0.2 }, 305);
    expect(Array.from(saveReopened(d, extras, 305)!.slice(0,4))).toEqual([339,336,337,338]);
    d.fill(0);
    expect(saveReopened(d, extras, 305)).toBeUndefined();
    d.set(copy, extras + EXTRA_REOPEN * 4);
    expect(saveReopened(d, extras, 336)).toEqual(copy);
    expect(saveReopened(d, extras, 337)).toBeUndefined();
  });
});

describe('distant stains in a shared draw', () => {
  it('affects only the stained vertices of its own slot across growth, reuse and skipped steps', () => {
    const ctx = { render:{ scene:new Scene() } } as unknown as Ctx;
    const batch = new FarBatch(ctx, 2, { slotVerts:3, slotIndices:3, step:1 });
    const source = {
      farMaterial:new MeshBasicMaterial(),
      bakeFar(out:FarBuffers, v:number, i:number) {
        out.index.set([v,v+1,v+2],i);
        for (let j = 0; j < 3; j++) {
          const at = (v+j) * 4;
          out.color.set([104,7,9,255],at);
          out.mat.set([70,0,0,0],at);
          out.normal.set([0,127,0,[127,43,0][j]!],at);
        }
        return { verts:3, indices:3 };
      },
    };
    const a = batch.add(source), b = batch.add(source);
    const geo = (batch.object as Mesh).geometry;
    const read = (key:string, slot:number) => Array.from(geo.getAttribute(key).array.slice(slot * 12,slot * 12 + 12));
    const fresh = read('aColor',a);
    for (let i = 1; i <= 6; i++) batch.dry(a,(i-1)/6,i/6);
    expect(read('aColor',a).slice(0,4)).toEqual([68,10,9,255]);
    expect(read('aMat',a)[0]).toBe(158);
    expect(read('aColor',a).slice(8)).toEqual(fresh.slice(8));
    expect(read('aColor',b)).toEqual(fresh);
    batch.dry(b,0,1);
    expect(read('aColor',b)).toEqual(read('aColor',a));
    expect(read('aMat',b)).toEqual(read('aMat',a));
    batch.remove(a);
    expect(batch.add(source)).toBe(a);
    expect(read('aColor',a)).toEqual(fresh);
    expect(read('aColor',b)).not.toEqual(fresh);
    batch.clear();
  });
});

describe('a moving reopened patch', () => {
  it('sheds from its bone after a wake, respects the shared budget and can spend only two drops', () => {
    const char = new TestDummy(humanoidRig('test'));
    char.root.updateMatrixWorld(true);
    const bone = B.foreArmR, joint = char.bones[bone]!;
    const local = new Vector3(0.01,0.025,0);
    const hit = { bone, point:local.clone().applyMatrix4(joint.matrixWorld) } as CorpseHit;
    const load = new LooseFilm(), skip = new Uint8Array(char.bones.length);
    const shed = vi.fn((_p:Vector3, _v:Vector3, _s:number) => true).mockReturnValueOnce(false);
    const step = (now:number, dx:number) => {
      char.root.position.x += dx;
      char.root.updateMatrixWorld(true);
      return load.move(char, skip, { shed }, now, 1/60);
    };
    load.open(char, hit, 300);
    step(300.2,0);
    step(300.3,3);
    expect(shed).not.toHaveBeenCalled();
    step(300.4,0.03);
    step(300.5,0.03);
    expect(shed.mock.calls.at(-1)![0].distanceTo(local.clone().applyMatrix4(joint.matrixWorld))).toBeLessThan(1e-5);
    expect(shed.mock.calls.at(-1)![1].x).toBeCloseTo(0.99);
    step(300.6,0.04);
    expect(step(300.8,0.04)).toBe(false);
    step(301,0.04);
    expect(shed.mock.calls.map(c => c[2])).toEqual([1.7,1.7,1.15]);
    load.open(char, hit, 301);
    expect(step(309,0.04)).toBe(false);
    load.open(char, hit, 309);
    skip[bone] = 1;
    expect(step(309.2,0.04)).toBe(false);
    expect(shed).toHaveBeenCalledTimes(3);
  });
});
