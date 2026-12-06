import { afterEach, describe, expect, it, vi } from 'vitest';

const fetched: string[] = [];
vi.mock('../core/fetchAsset', () => ({
  fetchAsset: (url: string) => {
    fetched.push(url);
    return Promise.resolve(new ArrayBuffer(8));
  },
}));

import { SoundBank, type Sound } from './bank';
import { sampleDefs } from './catalog';
import type { Mixer } from './mixer';

const sound = (def: Sound['def']): Sound => ({ def, buffers: null, trim: 1, loudSum: 0, lastPick: -1, lastFrame: -1, frameCount: 0, wanted: false });

/** A bank over every sample in the catalogue whose files never decode, so only the order they are fetched in is seen. */
function bank() {
  fetched.length = 0;
  const sounds = new Map(sampleDefs().map(d => [d.id, sound(d)]));
  const ac = { decodeAudioData: () => Promise.reject(new Error('not in a test')) } as unknown as AudioContext;
  const mixer = { buildRoom: () => {} } as unknown as Mixer;
  return { bank: new SoundBank(ac, mixer, sounds, '/'), sounds };
}

const settle = async () => {
  for (let i = 0; i < 2000; i++) await Promise.resolve();
};

describe('SoundBank: a sample asked for before it loaded', () => {
  afterEach(() => vi.restoreAllMocks());

  it('is fetched next, with the rest of its weapon right behind it', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { bank: b, sounds } = bank();
    void b.start();
    const inFlight = fetched.length;
    // The katana drawn on the range a moment after the page started: its first sound misses, every katana sound jumps the queue.
    b.want(sounds.get('katana_flesh_hit')!);
    await settle();
    // The ids in the order their first file was fetched, after the ones already in flight.
    const owner = new Map<string, string>(sampleDefs().flatMap(d => (d.files ?? [d.file!]).map(f => [`/audio/sfx/${f}`, d.id] as [string, string])));
    const started = [...new Set(fetched.map(u => owner.get(u)!))].slice(inFlight);
    const katana = sampleDefs().filter(d => d.id.startsWith('katana_')).map(d => d.id);
    expect(katana.length).toBeGreaterThan(25);
    expect(started[0]).toBe('katana_flesh_hit');
    expect(new Set(started.slice(0, katana.length))).toEqual(new Set(katana));
  });

  it('without a want, the catalogue order (the katana late in it) is kept', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { bank: b } = bank();
    void b.start();
    await settle();
    const firstKatana = fetched.findIndex(u => u.includes('/katana/'));
    expect(fetched.length).toBeGreaterThan(300);
    expect(firstKatana).toBeGreaterThan(100);
  });
});
