import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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

function stalledBody(signal: AbortSignal, trickle = false) {
  return new Response(new ReadableStream({
    start(controller) {
      const send = () => controller.enqueue(new Uint8Array([1]));
      send();
      const interval = trickle ? setInterval(send, 5000) : undefined;
      signal.addEventListener('abort', () => {
        clearInterval(interval);
        controller.error(new Error('stall'));
      });
    },
  }));
}

it.each([
  { stage: 'headers', limit: 15000 },
  { stage: 'body', limit: 15000 },
  { stage: 'deadline', limit: 120000 },
])('retries with a fresh signal after a stalled first attempt ($stage)', async ({ stage, limit }) => {
  vi.useFakeTimers();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const signals: AbortSignal[] = [];
  vi.stubGlobal('fetch', async (url: string, options: RequestInit) => {
    if (url.includes('packs.json')) return manifest('a', 'b');
    if (url.endsWith('b.bin')) return new Response('bbb');
    if (!url.endsWith('a.bin')) return new Response('original');
    const signal = options.signal!;
    signals.push(signal);
    signal.throwIfAborted();
    if (signals.length > 1) return new Response('aaa');
    if (stage === 'headers') return new Promise((_, reject) =>
      signal.addEventListener('abort', () => reject(signal.reason)));
    return stalledBody(signal, stage === 'deadline');
  });
  const read = sampleReader('./', 'build');
  const loads = Promise.all(['a', 'b'].map(read));
  await vi.advanceTimersByTimeAsync(limit - 1);
  expect(signals).toHaveLength(1);
  expect(signals[0].aborted).toBe(false);
  await vi.advanceTimersByTimeAsync(501);
  expect(signals.map(s => s.aborted)).toEqual([true, false]);
  expect((await loads).map(decode)).toEqual(['aaa', 'bbb']);
  expect(vi.getTimerCount()).toBe(0);
});

it('keeps a cold pack that is making progress past a minute', async () => {
  vi.useFakeTimers();
  const fetch = vi.fn(async (url: string, options: RequestInit) => {
    if (url.includes('packs.json')) return Response.json([{ name: 'slow.bin', size: 6, files: { cue: [1, 3] } }]);
    return new Response(new ReadableStream({
      start(controller) {
        options.signal!.addEventListener('abort', () => controller.error(new Error('timeout')));
        for (let i = 1; i <= 6; i++) setTimeout(() => {
          controller.enqueue(new TextEncoder().encode(String(i)));
          if (i === 6) controller.close();
        }, i * 12000);
      },
    }));
  });
  vi.stubGlobal('fetch', fetch);
  const load = sampleReader('./', 'build')('cue');
  await vi.advanceTimersByTimeAsync(72000);
  expect(decode(await load)).toBe('234');
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(vi.getTimerCount()).toBe(0);
});

it('bounds repeated stalls and releases the rest of the queue to individual files', async () => {
  vi.useFakeTimers();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const started: string[] = [];
  vi.stubGlobal('fetch', async (url: string, options: RequestInit) => {
    if (url.includes('packs.json')) return manifest('a', 'b', 'c', 'd');
    if (!url.endsWith('.bin')) return new Response(url.split('/').pop());
    started.push(url.split('/').pop()!);
    return stalledBody(options.signal!);
  });
  const read = sampleReader('./', 'build');
  const loads = Promise.all(['a', 'b', 'c', 'd'].map(read));
  await vi.advanceTimersByTimeAsync(61000);
  expect(started).toEqual(['a.bin', 'a.bin', 'b.bin', 'b.bin']);
  expect((await loads).map(decode)).toEqual(['a', 'b', 'c', 'd']);
  expect(vi.getTimerCount()).toBe(0);
});

it('refreshes stale hashes once and reroutes waiting decoders with the new byte ranges', async () => {
  const started: string[] = [];
  const fetch = vi.fn(async (url: string, options: RequestInit) => {
    const name = url.split('/').pop()!;
    started.push(name);
    if (name === 'packs.json?v=old') return Response.json([
      { name: 'same.bin', size: 3, files: { a: [0, 3] } },
      { name: 'old1.bin', size: 6, files: { b: [0, 3], gone: [3, 3] } },
      { name: 'old2.bin', size: 3, files: { c: [0, 3] } },
    ]);
    if (name === 'packs.json') return Response.json([
      { name: 'same.bin', size: 3, files: { a: [0, 3] } },
      { name: 'new.bin', size: 6, files: { c: [0, 3], b: [3, 3] } },
    ]);
    if (name === 'same.bin') return new Response('aaa');
    if (name === 'new.bin') return new Response('cccbbb');
    if (name.endsWith('.bin')) return new Response(null, { status: 404 });
    return new Response('original');
  });
  vi.stubGlobal('fetch', fetch);
  const read = sampleReader('./', 'old');
  const loads = await Promise.all(['a', 'b', 'c', 'gone', 'b'].map(read));
  expect(loads.map(decode)).toEqual(['aaa', 'bbb', 'ccc', 'original', 'bbb']);
  expect(loads[1]).not.toBe(loads[4]);
  expect(decode(await read('a'))).toBe('aaa');
  expect(started.filter(name => name !== 'gone')).toEqual([
    'packs.json?v=old', 'same.bin', 'old1.bin', 'packs.json', 'new.bin',
  ]);
  expect(fetch.mock.calls[3][1].cache).toBe('no-store');
});

it('retries a transient pack error once, skips a missing pack and keeps later packs usable', async () => {
  vi.useFakeTimers();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const started: string[] = [];
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.includes('packs.json')) return manifest('a', 'b', 'c', 'd');
    const name = url.split('/').pop()!;
    started.push(name);
    if (started.length === 1) return new Response(null, { status: 503 });
    if (name === 'b.bin' || name === 'd.bin') return new Response(null, { status: 404 });
    return new Response(name.endsWith('.bin') ? name[0].repeat(3) : 'original');
  });
  const read = sampleReader('./', 'build');
  const loads = Promise.all(['a', 'b', 'c', 'd'].map(read));
  await vi.advanceTimersByTimeAsync(500);
  expect((await loads).map(decode)).toEqual(['aaa', 'original', 'ccc', 'original']);
  expect(started.filter(name => name.endsWith('.bin'))).toEqual(['a.bin', 'a.bin', 'b.bin', 'c.bin', 'd.bin']);
  expect(started.filter(name => !name.endsWith('.bin'))).toEqual(['b', 'd']);
});

it('keeps the old queue after a failed refresh and surfaces missing original files', async () => {
  const fetch = vi.fn(async (url: string) => {
    if (url.endsWith('packs.json?v=old')) return manifest('a', 'b', 'c');
    if (url.endsWith('packs.json')) return new Response(null, { status: 503 });
    if (url.endsWith('b.bin')) return new Response('bbb');
    if (url.endsWith('/c')) return new Response('original');
    return new Response(null, { status: 404 });
  });
  vi.stubGlobal('fetch', fetch);
  const read = sampleReader('./', 'old');
  const missing = expect(read('a')).rejects.toMatchObject({ url: './audio/sfx/a', reason: 'HTTP 404' });
  expect((await Promise.all(['b', 'c'].map(read))).map(decode)).toEqual(['bbb', 'original']);
  await missing;
  expect(fetch.mock.calls.filter(([url]) => url.endsWith('packs.json'))).toHaveLength(1);
});

it('rejects malformed byte ranges without losing valid cues in the same pack', async () => {
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.includes('packs.json')) return Response.json([{
      name: 'a.bin', size: 3, files: { a: [0, 3], b: [-1, 2], c: [1, 3], d: [0.5, 1], e: [0, 0] },
    }]);
    return new Response(url.endsWith('a.bin') ? 'abc' : 'original');
  });
  const read = sampleReader('./', 'build');
  expect((await Promise.all(['a', 'b', 'c', 'd', 'e'].map(read))).map(decode))
    .toEqual(['abc', 'original', 'original', 'original', 'original']);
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
  vi.useFakeTimers();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const fetch = vi.fn(async (url: string) => new Response(url.includes('packs.json') ? 'missing' : 'clip'));
  vi.stubGlobal('fetch', fetch);
  const read = sampleReader('./', 'abc1234');
  const load = read('a.mp3');
  await vi.advanceTimersByTimeAsync(500);
  expect(decode(await load)).toBe('clip');
  expect(fetch).toHaveBeenCalledTimes(3);
});

it.each([true, false])('retries a stalled index and unblocks every decoder (recovered: %s)', async recovered => {
  vi.useFakeTimers();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(AbortSignal, 'timeout').mockImplementation(ms => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(), ms);
    return controller.signal;
  });
  let attempts = 0;
  const fetch = vi.fn((url: string, options: RequestInit): Promise<Response> => {
    if (!url.includes('packs.json')) return Promise.resolve(new Response(url.endsWith('.bin') ? 'abc' : 'original'));
    if (++attempts === 2 && recovered) return Promise.resolve(manifest('a', 'b'));
    return new Promise((_, reject) => options.signal!.addEventListener('abort', () => reject(new Error('timeout'))));
  });
  vi.stubGlobal('fetch', fetch);
  const read = sampleReader('./', 'abc1234');
  const loads = Promise.all(['a', 'b'].map(read));
  await vi.advanceTimersByTimeAsync(10500);
  expect(attempts).toBe(2);
  expect((await loads).map(decode)).toEqual(recovered ? ['abc', 'abc'] : ['original', 'original']);
  expect(fetch).toHaveBeenCalledTimes(4);
});

it('gives the Sump creatures their own pack and downloads packs in the order the page wants', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'op2-sounds-'));
  try {
    mkdirSync(join(dir, 'sump'));
    const files = ['a', 'b', 'sump/x', 'sump/y', 'c'];
    for (const name of files) writeFileSync(join(dir, name), name);
    packSounds(dir, [{ ...sampleDefs()[0]!, files }]);
    const packs: SoundPack[] = JSON.parse(readFileSync(join(dir, 'packs.json'), 'utf8'));
    expect(packs.map(p => Object.keys(p.files))).toEqual([['a', 'b'], ['sump/x', 'sump/y'], ['c']]);
    const started: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      const name = url.split('?')[0]!.split('/').pop()!;
      if (name.endsWith('.bin')) started.push(name);
      return new Response(readFileSync(join(dir, name)));
    });
    const read = sampleReader('./', 'build', ['a', 'c', 'b', 'sump/x', 'sump/y']);
    expect(decode(await read('sump/y'))).toBe('sump/y');
    expect(decode(await read('c'))).toBe('c');
    expect(started[0]).toBe(packs[0]!.name);
    const later = sampleReader('./', 'build', ['a', 'c', 'sump/x']);
    started.length = 0;
    await later('a');
    await later('sump/x');
    expect(started).toEqual([packs[0]!.name, packs[2]!.name, packs[1]!.name]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
