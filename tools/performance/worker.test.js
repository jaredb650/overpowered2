import { expect, it, vi } from 'vitest';
import worker, { valid } from './worker.js';
import { summarize, systems } from './report.mjs';
import { gpuModel, platform } from '../../src/core/perfDevice.ts';
import { FrameWindow, ping } from '../../src/core/performanceReports.ts';

const ready = {
  session: crypto.randomUUID(), build: 'abcdef1', kind: 'ready', browser: 'Chrome', major: 143, os: 'Windows',
  gpu: 'RTX 3060', cores: 12, ram: 8, screenW: 2560, screenH: 1440, width: 1280, height: 720, quality: 2,
  role: 'solo', map: 'outpost', contract: 'campaign',
};
const play = { ...ready, kind: 'play', frames: 300, durationMs: 10000, fps: 30, low: 20, worstMs: 60,
  spikes: 3, cpuMs: 18.6, draws: 800, enemies: 20, ping: -1 };
const origin = 'https://overpowered2.com';
function sample(row, country = 'US', site = origin, allow = true) {
  const body = JSON.stringify(row);
  const req = new Request('https://example.org/sample', {
    method: 'POST', body, headers: { Origin: site, 'Content-Length': String(Buffer.byteLength(body)), 'CF-IPCountry': 'US', 'CF-Connecting-IP': '192.0.2.2' },
  });
  req.cf = { country };
  const put = vi.fn();
  const limit = vi.fn(async () => ({ success: allow }));
  return { result: worker.fetch(req, { REPORTS: { put }, WRITES: { limit } }), put, limit };
}

it('accepts Puerto Rico and all other regions without storing location', async () => {
  for (const country of ['PR','US','','XX','T1']) {
    const { result, put } = sample(play, country);
    expect((await result).status).toBe(204);
    expect(put).toHaveBeenCalledWith(expect.any(String), '', {customMetadata:{row:JSON.stringify(play)}});
  }
});
it('stores only validated JSON metadata and returns no data to the game', async () => {
  for (const row of [ready, play]) {
    const { result, put, limit } = sample(row);
    const response = await result;
    expect(response.status).toBe(204);
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe(origin);
    expect(put).toHaveBeenCalledWith(expect.stringMatching(/^v1\//), '', { customMetadata: { row: JSON.stringify(row) } });
    expect(limit.mock.calls[0][0].key).not.toContain('192.0.2.2');
  }
});
it('rejects extra fields, free text, bad numbers, large bodies, wrong origin and excess writes', async () => {
  for (const row of [{...ready, name: 'test'}, {...ready, gpu: 'Player'}, {...ready, contract: 'xxx'}, {...play, fps: 999}, {...play, low: -3}, {...ready, map: null}]) {
    const { result, put } = sample(row);
    expect((await result).status).toBe(400);
    expect(put).not.toHaveBeenCalled();
  }
  expect((await sample('a'.repeat(1025)).result).status).toBe(413);
  expect((await sample(play, 'US', 'https://bad.example').result).status).toBe(403);
  expect((await sample(play, 'US', origin, false).result).status).toBe(429);
  expect((await worker.fetch(new Request('https://example.org/reports'), {})).status).toBe(401);
});
it('drops driver data and keeps recognized models, including software fallback', () => {
  for (const [input, gpu] of [
    ['ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 (0x0000) Direct3D11)', 'RTX 3060'],
    ['ANGLE (Apple, ANGLE Metal Renderer: Apple M2 Pro, Unspecified Version)', 'Apple M2 Pro'],
    ['AMD Radeon RX 6700 XT (0x00)', 'Radeon RX 6700 XT'], ['ANGLE (Intel(R) UHD Graphics 620)', 'Intel UHD Graphics 620'],
    ['ANGLE SwiftShader Device', 'Software'], ['someone@example.org', 'Unknown'],
  ]) {
    expect(gpuModel(input)).toBe(gpu);
    expect(valid({ ...ready, gpu })).toBe(true);
  }
  expect(platform('Windows Chrome/143.0 Edg/143.0')).toEqual({ browser: 'Edge', major: 143, os: 'Windows' });
});
it('measures true frame intervals and the mean of the slowest 1%, then resets', () => {
  const w = new FrameWindow();
  for (let i = 0; i < 198; i++) w.add(10, 6, 200, 2);
  w.add(60, 6, 200, 10);
  w.add(100, 6, 200, 3);
  expect(w.due(2)).toBe(true);
  expect(w.take()).toEqual({ p50Ms:10, p95Ms:10, p99Ms:10, peakCpuMs:6, triangles:0, minScalePct:100, frames: 200, durationMs: 2140, fps: 93.5, low: 12.5, worstMs: 100, spikes: 2, cpuMs: 6, draws: 200, enemies: 10 });
  expect(w.due(2)).toBe(false);
});
it('uses the local guest, worst connected guest for hosts, or the PvP client', () => {
  const lobby = { me: { ping: 40 }, players: [{ping: 20}, {ping: 40}, {ping: 80, away: true}] };
  expect(ping({})).toBe(-1);
  expect(ping({ coop: { hosting: true, lobby } })).toBe(40);
  expect(ping({ coop: { hosting: false, lobby } })).toBe(40);
  expect(ping({ pvp: { active: true, session: { pingMs: 35.8 } } })).toBe(36);
});
it('weights a visit by time and keeps the slow window settings together', () => {
  const rows = [ready, play, { ...play, durationMs: 30000, frames: 1800, fps: 60, quality: 1 }, { ...ready, session: crypto.randomUUID() }];
  const result = summarize(rows.map(row => ({ ...row, at: Date.now() })));
  expect(result).toHaveLength(2);
  expect(result[0]).toMatchObject({ quality: 'High', avgFPS: 52.5, slowFPS: 30, seconds: 40 });
  expect(result[1].avgFPS).toBe('-');
});

it('compares systems by build, map and quality using total frames over elapsed play', () => {
  const more = { ...play, frames:1800, durationMs:30000, fps:60, session:crypto.randomUUID() };
  const groups = systems([ready, play, more, {...play,quality:1}, {...play,build:'abcdef2'}, {...play,gpu:'AMD'}]);
  expect(groups).toHaveLength(4);
  expect(groups.at(-1)).toMatchObject({ visits:2, fps:52.5, seconds:40, hitchesPerMin:9 });
});
it('accepts both generations of play windows and validates the detailed counters', async () => {
  const extended = { ...play, sample:1, beat:'intro', p50Ms:20, p95Ms:40, p99Ms:55, peakCpuMs:30,
    minScalePct:78, triangles:800000, drs:1, geometries:400, textures:120 };
  expect((await sample(extended, 'PR').result).status).toBe(204);
  for (const invalid of [{beat:'https://example.com'}, {sample:0}, {p99Ms:35}, {peakCpuMs:1}, {drs:0.2},
    {triangles:-1},{p95Ms:undefined},{textures:0.5},{country:'PR'}]) expect(valid({...extended,...invalid})).toBe(false);
});
