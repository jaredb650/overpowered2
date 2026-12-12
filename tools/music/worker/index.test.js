import { afterEach, expect, it, vi } from 'vitest';
import worker from './index.js';

const origin = 'https://game.example';
const file = 'a'.repeat(64) + '.mp3';
const env = {
  GAME_ORIGINS: origin + ',https://alt.example',
  SIGNING_KEY: 'test-key',
  MUSIC: {
    get: vi.fn(async (key, options) => {
      if (key === 'manifest.json') return Response.json({ outpost: [{ file }], commander: [] });
      if (key !== 'tracks/' + file) return null;
      if (options.range.has('Range')) return { range: { offset: 1, length: 2 }, body: 'bc', size: 4 };
      return { body: 'abcd', size: 4 };
    }),
    head: async () => ({ size: 4 }),
  },
};
const request = (path, headers = {}, method = 'GET') => worker.fetch(new Request('https://music.example/' + path, {
  method, headers: { Origin: origin, ...headers },
}), env);

afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

it('blocks direct links, invalid signatures, expired sessions and requests from other sites', async () => {
  const { prefix } = await (await request('manifest.json')).json();
  env.MUSIC.get.mockClear();
  expect((await request('manifest.json', { Origin: '' })).status).toBe(403);
  expect((await request('manifest.json', { Origin: 'https://other.example' })).status).toBe(403);
  expect((await request('tracks/' + file)).status).toBe(404);
  expect((await request(prefix + 'manifest.json')).status).toBe(404);
  expect((await request(prefix + file, { Origin: 'https://alt.example' })).status).toBe(403);
  expect((await request(prefix.replace(/[a-f0-9]{64}/, '0'.repeat(64)) + file)).status).toBe(403);
  vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 61 * 60_000);
  expect((await request(prefix + file)).status).toBe(403);
  expect(env.MUSIC.get).not.toHaveBeenCalled();
});

it('serves full tracks, metadata and byte-range requests for the signed origin', async () => {
  const { prefix, outpost } = await (await request('manifest.json')).json();
  const path = prefix + outpost[0].file;
  const full = await request(path);
  expect(full.status).toBe(200);
  expect(await full.text()).toBe('abcd');
  expect((await request(path, {}, 'HEAD')).headers.get('content-length')).toBe('4');
  const partial = await request(path, { Range: 'bytes=1-2' });
  expect(partial.status).toBe(206);
  expect(partial.headers.get('access-control-allow-origin')).toBe(origin);
  expect(partial.headers.get('content-range')).toBe('bytes 1-2/4');
  expect(await partial.text()).toBe('bc');
});
