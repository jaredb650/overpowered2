import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { sampleDefs } from '../../src/audio/catalog';
import { sampleReader, type SoundPack } from '../../src/audio/sampleData';
import { packSounds } from './soundPacks';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

function manifest(...names: string[]): Response {
  return Response.json(names.map(name => ({
    name: name + '.bin', size: 3, files: { [name]: [0, 3] },
  } satisfies SoundPack)));
}

const decode = (data: ArrayBuffer) => new TextDecoder().decode(data);

it('streams one pack at a time on a slow link, prioritizing waiting decoders after the opening kit', async () => {
  vi.useFakeTimers();
  const started: string[] = [];
  let active = 0, peak = 0;
  vi.stubGlobal('fetch', async (url: string, options: RequestInit) => {
    if (url.includes('packs.json')) return manifest('a', 'b', 'c', 'd');
    const name = url.split('/').pop()!;
    started.push(name);
    peak = Math.max(peak, ++active);
    // Headers arrive immediately. The body occupies the connection for 18 seconds.
    return new Response(new ReadableStream({
      start(controller) {
        options.signal!.addEventListener('abort', () => controller.error(new Error('timeout')));
        for (let i = 1; i <= 3; i++) setTimeout(() => {
          controller.enqueue(new TextEncoder().encode(name[0]));
          if (i === 3) {
            controller.close();
            active--;
          }
        }, i * 6000);
      },
    }));
  });
  const read = sampleReader('./', 'build');
  const urgent = read('d');
  const opening = Promise.all([read('a'), read('a')]);
  await vi.advanceTimersByTimeAsync(18000);
  expect(started).toEqual(['a.bin', 'd.bin']);
  const [one, two] = await opening;
  expect(one).not.toBe(two);
  expect([one, two].map(decode)).toEqual(['aaa', 'aaa']);
  await vi.advanceTimersByTimeAsync(54000);
  expect(started).toEqual(['a.bin', 'd.bin', 'b.bin', 'c.bin']);
  expect(peak).toBe(1);
  expect((await Promise.all([urgent, read('b'), read('c')])).map(decode)).toEqual(['ddd', 'bbb', 'ccc']);
  expect(vi.getTimerCount()).toBe(0);
});

it.each([
  { stalled: true, limit: 8000 },
  { stalled: false, limit: 60000 },
])('moves past an unfinished pack without retrying after $limit ms', async ({ stalled, limit }) => {
  vi.useFakeTimers();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const fetch = vi.fn(async (url: string, options?: RequestInit) => {
    if (url.includes('packs.json')) return manifest('a', 'b');
    if (url.endsWith('a.bin')) return new Response(new ReadableStream({
      start(controller) {
        const send = () => controller.enqueue(new Uint8Array([1]));
        send();
        const interval = stalled ? undefined : setInterval(send, 5000);
        options!.signal!.addEventListener('abort', () => {
          clearInterval(interval);
          controller.error(new Error('stall'));
        });
      },
    }));
    return new Response(url.endsWith('b.bin') ? 'bbb' : 'original');
  });
  vi.stubGlobal('fetch', fetch);
  const read = sampleReader('./', 'build');
  const loads = Promise.all(['a', 'b'].map(read));
  expect(decode(await read('absent'))).toBe('original');
  await vi.advanceTimersByTimeAsync(limit - 1);
  expect(fetch.mock.calls.some(([url]) => url.endsWith('b.bin'))).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  expect((await loads).map(decode)).toEqual(['original', 'bbb']);
  expect(fetch.mock.calls.filter(([url]) => url.endsWith('.bin')).map(([url]) => url))
    .toEqual(['./audio/sfx/a.bin', './audio/sfx/b.bin']);
});

it('retries a transient pack error once, skips a missing pack and keeps later packs usable', async () => {
  vi.useFakeTimers();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const started: string[] = [];
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.includes('packs.json')) return manifest('a', 'b', 'c');
    const name = url.split('/').pop()!;
    started.push(name);
    if (started.length === 1) return new Response(null, { status: 503 });
    if (name === 'b.bin') return new Response(null, { status: 404 });
    return new Response(name.endsWith('.bin') ? name[0].repeat(3) : 'original');
  });
  const read = sampleReader('./', 'build');
  const loads = Promise.all(['a', 'b', 'c'].map(read));
  await vi.advanceTimersByTimeAsync(500);
  expect((await loads).map(decode)).toEqual(['aaa', 'original', 'ccc']);
  expect(started.filter(name => name.endsWith('.bin'))).toEqual(['a.bin', 'a.bin', 'b.bin', 'c.bin']);
  expect(started.filter(name => !name.endsWith('.bin'))).toEqual(['b']);
});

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
