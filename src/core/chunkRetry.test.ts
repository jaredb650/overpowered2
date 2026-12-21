import { afterEach, describe, expect, it, vi } from 'vitest';
import { importRetry, takeReload } from './chunkRetry';
import { classifyError } from './errors';
import { report } from './report';

vi.mock('./report', () => ({ report: vi.fn() }));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
  vi.clearAllMocks();
});

const store = (initial?: string) => {
  let value = initial ?? null;
  return { getItem: () => value, setItem: (_: string, v: string) => { value = v; } };
};
const noPause = () => Promise.resolve();

describe('the reload guard', () => {
  it('allows one reload a minute and refuses blocked storage', () => {
    const s = store();
    expect(takeReload(1000, s)).toBe(true);
    expect(takeReload(30_000, s)).toBe(false);
    expect(takeReload(62_000, s)).toBe(true);
    expect(takeReload(1000, { getItem: () => { throw new Error('blocked'); }, setItem: () => {} })).toBe(false);
    expect(takeReload(1000, { getItem: () => null, setItem: () => { throw new Error('quota'); } })).toBe(false);
  });

  it('handles a browser refusing access to the sessionStorage property itself', () => {
    vi.stubGlobal('sessionStorage', undefined);
    Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, get() { throw new Error('blocked'); } });
    expect(takeReload()).toBe(false);
  });
});

describe('importRetry', () => {
  it('retries once and returns the second answer', async () => {
    const load = vi.fn().mockRejectedValueOnce(new Error('503')).mockResolvedValueOnce('chunk');
    await expect(importRetry(load, noPause)).resolves.toBe('chunk');
    expect(load).toHaveBeenCalledTimes(2);
    expect(report).not.toHaveBeenCalled();
  });

  it.each(['', '?safe=1&contract=campaign&flag&map=a%20b&map=c'])('replaces stale HTML once and restores the launch URL %s', async query => {
    const href = `https://example.test/play/${query}#join?x=1`;
    const replace = vi.fn();
    const replaceState = vi.fn();
    const state = { page: 3 };
    vi.stubGlobal('location', { href, replace });
    vi.stubGlobal('history', { state, replaceState });
    vi.stubGlobal('sessionStorage', store());
    const first = await import('./chunkRetry');
    const handoff = vi.fn();
    first.onBeforeChunkReload(handoff);
    first.installChunkRecovery(vi.fn(), new EventTarget());
    expect(replaceState).not.toHaveBeenCalled();

    const error = new TypeError('Failed to fetch dynamically imported module: /assets/Game-1.js');
    const load = vi.fn().mockRejectedValue(error);
    const settled = vi.fn();
    void first.importRetry(load, noPause).then(settled, settled);
    await new Promise(r => setTimeout(r, 0));
    expect(load).toHaveBeenCalledTimes(2);
    expect(report).toHaveBeenCalledWith('ASSET_FETCH_FAILED', { error, stage: 'chunk' });
    void first.recoverChunk(error).then(settled, settled); // another preload failed during navigation
    await Promise.resolve();
    expect(settled).not.toHaveBeenCalled();
    expect(handoff).toHaveBeenCalledOnce();
    expect(replace).toHaveBeenCalledOnce();
    const retry = new URL(replace.mock.calls[0]![0]);
    expect(retry.searchParams.get('__op2_chunk_retry')).toMatch(/^\d+$/);
    expect(retry.hash).toBe('#join?x=1');

    // Fresh document, even if the 60s guard has expired by the time the next download fails.
    vi.resetModules();
    vi.stubGlobal('location', { href: retry.href, replace });
    vi.stubGlobal('sessionStorage', store('1'));
    const second = await import('./chunkRetry');
    second.installChunkRecovery(vi.fn(), new EventTarget());
    expect(replaceState).toHaveBeenCalledWith(state, '', href);
    const failure = await second.importRetry(load, noPause).catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(second.ChunkError);
    expect(classifyError(failure)).toBe('CODE_CHUNK_FAILED');
    expect(replace).toHaveBeenCalledOnce();
  });

  it('surfaces the original failure if the browser refuses navigation', async () => {
    const { recoverChunk } = await import('./chunkRetry');
    const error = new TypeError('offline');
    await expect(recoverChunk(error, () => { throw new Error('blocked'); }, () => true))
      .rejects.toMatchObject({ name: 'ChunkError', original: error });
  });

  it('shows a persistent unwrapped preload failure even when URL cleanup is blocked', async () => {
    const { installChunkRecovery } = await import('./chunkRetry');
    const fatal = vi.fn();
    const target = new EventTarget();
    const replace = vi.fn();
    vi.stubGlobal('location', { href: 'https://example.test/play/?__op2_chunk_retry=1', replace });
    vi.stubGlobal('history', { replaceState: () => { throw new Error('blocked'); } });
    vi.stubGlobal('sessionStorage', store());
    installChunkRecovery(fatal, target);
    const payload = new TypeError('offline');
    const event = Object.assign(new Event('vite:preloadError', { cancelable: true }), { payload });
    target.dispatchEvent(event);
    await Promise.resolve();
    expect(event.defaultPrevented).toBe(true);
    expect(fatal).toHaveBeenCalledWith('CODE_CHUNK_FAILED', expect.objectContaining({ original: payload }));
    expect(replace).not.toHaveBeenCalled();
  });

  it('never reloads a running game or suppresses its unwrapped import failures', async () => {
    const { installChunkRecovery, chunkBootDone, importRetry, ChunkError } = await import('./chunkRetry');
    const target = new EventTarget();
    const replace = vi.fn();
    vi.stubGlobal('location', { href: 'https://example.test/play/', replace });
    vi.stubGlobal('sessionStorage', store());
    installChunkRecovery(vi.fn(), target);
    chunkBootDone();
    const event = new Event('vite:preloadError', { cancelable: true });
    target.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
    const load = vi.fn().mockRejectedValue(new TypeError('offline'));
    await expect(importRetry(load, noPause)).rejects.toBeInstanceOf(ChunkError);
    expect(load).toHaveBeenCalledTimes(2);
    expect(replace).not.toHaveBeenCalled();
  });
});
