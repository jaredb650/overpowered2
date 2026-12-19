import { readFileSync } from 'node:fs';
import { MeshBasicMaterial, Scene, Texture } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Ctx } from '../core/contracts';
import { DevFlags } from '../core/devflags';
import { EventBus } from '../core/events';
import * as fit from './anatomy/organVolume';
import { Gore8 } from '../core/gore8';
import { Gore6 } from '../core/gore6';
import { mulberry32 } from '../core/math';
import type { Character } from './Character';
import { CharacterLibraryImpl } from './CharacterLibrary';
import { insideBodies } from './insideCap';
import { parseModel } from './model';

const raw = readFileSync('public/assets/characters/husk.bin');
const original = { organs: Gore8.organs, opening: Gore6.opening, warm: DevFlags.warmContacts, precise: DevFlags.preciseHits, count: insideBodies.length };
afterEach(() => {
  vi.restoreAllMocks();
  Gore8.organs = original.organs;
  Gore6.opening = original.opening;
  DevFlags.warmContacts = original.warm;
  DevFlags.preciseHits = original.precise;
  insideBodies.length = original.count;
});

async function boot(enabled: boolean, displayFirst = false) {
  Gore6.opening = enabled;
  const scene = new Scene(), events = new EventBus();
  const ctx = { render: { scene }, game: { state: 'boot' }, time: { elapsed: 0 }, events } as unknown as Ctx;
  const library = new CharacterLibraryImpl(ctx);
  const model = parseModel(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
  const material = new MeshBasicMaterial();
  const detail = new Texture();
  library['detail'] = detail;
  library['loadModel'] = async () => ({
    model, material, woundMaterial: material, woundDiscardMaterial: material, farMaterial: material, plain: null,
    surface: { detail, atlasA: null, atlasB: null, extraBase: model.meta.skeleton.length * 4 },
  });
  const spawn = vi.spyOn(library, 'spawn');
  const emit = vi.spyOn(events, 'emit');
  const random = vi.spyOn(Math, 'random').mockImplementation(mulberry32(19));
  if (displayFirst) {
    await library.load(['husk'], 'display');
    expect(library['entries'].get('husk')?.warmedAnatomy).toBe(false);
    expect(spawn).not.toHaveBeenCalled();
  }
  await library.load(['husk']);
  expect(library['entries'].get('husk')?.warmedAnatomy).toBe(true);
  const body = spawn.mock.results[0]!.value as Character;
  const measured = body.woundCells[0]?.surface;
  expect(body.inside?.visible).toBe(true);
  expect(body.tissueAge).toBeUndefined();
  expect(body.woundCells).toHaveLength(1);
  expect(scene.children).toHaveLength(1);
  const draws = random.mock.calls.length;
  body.skeleton.update();
  (body.inside!.onAfterRender as () => void)();
  await Promise.resolve();
  expect(scene.children).toHaveLength(0);
  expect(body.woundCells).toHaveLength(0);
  expect(body.tissueAge).toBeUndefined();
  expect(body.inside?.visible).toBe(false);
  expect(library.bloodPool.activeCount).toBe(0);
  expect(emit).not.toHaveBeenCalled();
  body.root.updateMatrixWorld(true);
  body.skeleton.update();
  const result = {
    measured, draws, total: random.mock.calls.length, bodies: spawn.mock.calls.length,
    afterRelease: body.skeleton.boneMatrices!.slice(),
  };
  random.mockRestore();
  return result;
}

describe('initial skin query', () => {
  it('prepares hits on a cached display model when gameplay actually needs it', async () => {
    expect(await boot(true, true)).toEqual(await boot(true));
  });

  it('uses the same spare and the same random stream, then clears the sample', async () => {
    const old = await boot(false);
    expect(old.measured).toBe(false);
    expect(await boot(true)).toEqual({ ...old, measured: true });
  });

  it('prepares both opening-wave fits once without adding actors or rolling random IDs', async () => {
    const volumes = vi.spyOn(fit, 'organVolumes');
    Gore8.organs = false;
    const control = await boot(true);
    expect(volumes).not.toHaveBeenCalled();
    Gore8.organs = true;
    expect(await boot(true)).toEqual(control);
    expect(volumes).toHaveBeenCalledTimes(2);
    const [near, coarse] = volumes.mock.results.map(r => r.value as fit.OrganVolume[]);
    expect(near).toHaveLength(5);
    expect(coarse).toHaveLength(5);
    expect(near[0].points.length).toBeGreaterThan(coarse[0].points.length);
    const bytes = (s: fit.OrganVolume) => s.points.byteLength + s.faces.byteLength + s.tets.byteLength + s.grain.byteLength;
    expect([...near, ...coarse].reduce((n, s) => n + bytes(s), 0)).toBeLessThan(512 * 1024);
  });

  it('leaves the original shader sample alone when contact preparation or precise hits are off', async () => {
    DevFlags.warmContacts = false;
    expect((await boot(true)).measured).toBe(false);
    DevFlags.warmContacts = true;
    DevFlags.preciseHits = false;
    expect((await boot(true)).measured).toBe(false);
  });
});
