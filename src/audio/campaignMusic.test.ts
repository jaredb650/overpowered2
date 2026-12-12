import { afterEach, describe, expect, it, vi } from 'vitest';
import { MusicPlayer } from './music';
import { mergeManifests } from './playlist';

const score = {
  outpost: [{ file: 'a.mp3' }, { file: 'b.mp3' }, { file: 'c.mp3' }],
  commander: [{ file: 'boss.mp3' }],
};

class Element extends EventTarget {
  src = '';
  loop = false;
  paused = true;
  currentTime = 0;
  duration = 300;
  async play() { this.paused = false; }
  pause() { this.paused = true; }
  load() {}
  removeAttribute() { this.src = ''; }
  getAttribute() { return this.src; }
}

function setup() {
  const decks: Element[] = [];
  vi.stubGlobal('Audio', class extends Element {
    constructor() { super(); decks.push(this); }
  });
  const ac = {
    currentTime: 0,
    createGain: () => ({ connect() {}, gain: { cancelScheduledValues() {}, setValueAtTime() {}, setTargetAtTime() {} } }),
    createMediaElementSource: () => ({ connect() {} }),
  } as unknown as AudioContext;
  const player = new MusicPlayer(ac, {} as AudioNode, './', 'all', 'https://music.example');
  player.setLists(mergeManifests(null, null));
  player.unlock();
  const active = () => decks.find(d => d.src.endsWith('/' + player.current.file))!;
  return { player, active, decks };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('campaign music', () => {
  it('shuffles only the level tracks, loops the boss on one deck, and stops even with no menu music', async () => {
    const { player, active, decks } = setup();
    const prefix = 'stream/1000000000000/' + 'a'.repeat(64) + '/';
    const get = vi.fn(async () => Response.json({ ...score, prefix }));
    vi.stubGlobal('fetch', get);
    player.setState('easy');
    expect(get).not.toHaveBeenCalled();
    player.setState('outpost');
    await vi.waitFor(() => expect(player.current.title).toBeTruthy());
    expect(active().src).toBe('https://music.example/' + prefix + player.current.file);
    const played = new Set();
    for (let i = 0; i < 3; i++) {
      played.add(player.current.file);
      const previous = player.current.file;
      player.setState('outpost');
      expect(player.current.file).toBe(previous);
      active().dispatchEvent(new Event('ended'));
      expect(player.current.file).not.toBe(previous);
    }
    expect(played).toEqual(new Set(['a.mp3', 'b.mp3', 'c.mp3']));
    player.setState('commander');
    const boss = active();
    expect(boss.loop).toBe(true);
    boss.currentTime = 299;
    player.update(1.5);
    expect(active()).toBe(boss);
    player.pause();
    player.update(1);
    expect(boss.paused).toBe(true);
    player.resume();
    expect(boss.paused).toBe(false);
    player.setState('menu');
    player.update(3);
    expect(decks.every(d => d.paused && !d.src)).toBe(true);
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('honors the latest checkpoint while loading and drops a failed boss track without looping the fallback', async () => {
    const { player, active } = setup();
    vi.stubGlobal('fetch', async () => Response.json(score));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    player.setState('outpost');
    player.setState('commander');
    await vi.waitFor(() => expect(player.current.file).toBe('boss.mp3'));
    active().dispatchEvent(new Event('error'));
    expect(player.current.file).toMatch(/^[abc]\.mp3$/);
    expect(active().loop).toBe(false);
  });

  it('renews links without interrupting a playing track or resetting its shuffle', async () => {
    const { player, active } = setup();
    const prefix = (char: string) => 'stream/1000000000000/' + char.repeat(64) + '/';
    const get = vi.fn().mockResolvedValueOnce(Response.json({ ...score, prefix: prefix('a') }))
      .mockResolvedValueOnce(Response.json({ ...score, prefix: prefix('b') }));
    vi.stubGlobal('fetch', get);
    player.setState('outpost');
    await vi.waitFor(() => expect(player.current.file).toBeTruthy());
    const first = active();
    const oldFile = player.current.file;
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 46 * 60_000);
    player.update(1);
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(active()).toBe(first);
    expect(first.src).toContain(prefix('a'));
    first.dispatchEvent(new Event('ended'));
    expect(active().src).toContain(prefix('b'));
    expect(player.current.file).not.toBe(oldFile);
  });

  it('keeps silent on a failed manifest and does not retry every frame', async () => {
    const { player } = setup();
    const get = vi.fn().mockRejectedValue(new Error('offline'));
    vi.stubGlobal('fetch', get);
    player.setState('outpost');
    await Promise.resolve();
    for (let i = 0; i < 60; i++) player.update(1 / 60);
    expect(player.current.file).toBeNull();
    expect(get).toHaveBeenCalledTimes(1);
  });
});
