import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { sampleDefs } from '../../src/audio/catalog';
import { sampleReader, type SoundPack } from '../../src/audio/sampleData';
import { packSounds } from './soundPacks';

afterEach(() => vi.unstubAllGlobals());

it('packs the public cues once, with separate decodable buffers and a fallback for a truncated pack', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'op2-sounds-'));
  try {
    const def = sampleDefs()[0]!;
    const files = ['a', 'b', 'c', 'a'];
    for (const name of files) writeFileSync(join(dir, name), name.repeat(3));
    packSounds(dir, [{ ...def, files }], 6);
    const packs: SoundPack[] = JSON.parse(readFileSync(join(dir, 'packs.json'), 'utf8'));
    expect(packs.map(p => p.size)).toEqual([6, 3]);
    expect(packs.map(p => Object.keys(p.files))).toEqual([['a', 'b'], ['c']]);
    const fetch = vi.fn(async (url: string) => {
      const name = url.split('?')[0]!.split('/').pop()!;
      return new Response(name === packs[1]!.name ? 'x' : readFileSync(join(dir, name)));
    });
    vi.stubGlobal('fetch', fetch);
    const read = sampleReader('./', 'abc1234');
    const data = await Promise.all(files.map(read));
    expect(data.map(b => new TextDecoder().decode(b))).toEqual(['aaa', 'bbb', 'ccc', 'aaa']);
    expect(data[0]).not.toBe(data[3]);
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([
      './audio/sfx/packs.json?v=abc1234', ...packs.map(p => './audio/sfx/' + p.name), './audio/sfx/c',
    ]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it('keeps original files usable without a pack index', async () => {
  const fetch = vi.fn(async (url: string) => new Response(url.includes('packs.json') ? 'missing' : 'clip'));
  vi.stubGlobal('fetch', fetch);
  const read = sampleReader('./', 'abc1234');
  expect(new TextDecoder().decode(await read('a.mp3'))).toBe('clip');
  expect(fetch).toHaveBeenCalledTimes(2);
});

it('unblocks every decoder when the index request stalls', async () => {
  const controller = new AbortController();
  const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(controller.signal);
  try {
    const fetch = vi.fn((url: string, options?: RequestInit): Promise<Response> => {
      if (!url.includes('packs.json')) return Promise.resolve(new Response(url.split('/').pop()));
      return new Promise((_, reject) => options!.signal!.addEventListener('abort', () => reject(new Error('timeout'))));
    });
    vi.stubGlobal('fetch', fetch);
    const read = sampleReader('./', 'abc1234');
    const loads = Promise.all(['a.mp3', 'b.mp3'].map(read));
    expect(timeout).toHaveBeenCalledWith(2500);
    controller.abort();
    expect((await loads).map(b => new TextDecoder().decode(b))).toEqual(['a.mp3', 'b.mp3']);
    expect(fetch).toHaveBeenCalledTimes(3);
  } finally {
    timeout.mockRestore();
  }
});
