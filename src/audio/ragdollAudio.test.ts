import { Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { AudioSystem, Ctx, PlayOptions, RagdollSlide } from '../core/contracts';
import { Gore6 } from '../core/gore6';
import { makeCtx } from '../sandbox/harness';
import { AudioEngine } from './AudioEngine';
import type { Sound } from './bank';
import { lookup, type SoundDef } from './catalog';
import { RagdollAudio } from './ragdollAudio';

const position = new Vector3(0, 0, 2);

describe('ragdoll variation', () => {
  it('keeps the same mix and pitch ranges across restarts, with a different draw per accent', () => {
    const calls: (PlayOptions & { id: string })[] = [];
    const audio = { play(id: string, o: PlayOptions) { calls.push({ id, ...o }); } } as AudioSystem;
    const rag = new RagdollAudio(makeCtx(), audio);
    const sequence = () => {
      calls.length = 0;
      for (const kind of ['body', 'body', 'limb'] as const) rag.onImpact({ position, kind, strength: 0.1 });
      for (const kind of ['gear', 'joint', 'rustle'] as const) rag.onRustle({ position, kind, strength: 0.6, material: 'armored' });
      rag.onImpact({ position, kind: 'body', material: 'armored', surface: 'metal', strength: 0.65, wet: true });
      rag.onImpact({ position, kind: 'organ', surface: 'dirt', strength: 0.1, wet: true });
      return calls.slice();
    };
    const first = sequence();
    expect(first.every(c => c.localVariation)).toBe(true);
    expect(first.map(c => c.id)).toEqual([
      'ragdoll_bump', 'ragdoll_bump', 'ragdoll_bump', 'ragdoll_gear_rattle', 'ragdoll_joint_crack', 'ragdoll_rustle',
      'body_fall_metal', 'ragdoll_armor_thud', 'ragdoll_gear_rattle', 'flesh_slosh', 'gib_pat',
    ]);
    expect(first[0]!.pitch).not.toBe(first[1]!.pitch);
    const bounds = [[0.9, 1], [0.9, 1], [1.05, 1.2], [0.92, 1.1], [0.88, 1.14], [0.9, 1.12]] as const;
    bounds.forEach(([lo, hi], i) => {
      expect(first[i]!.pitch).toBeGreaterThanOrEqual(lo);
      expect(first[i]!.pitch).toBeLessThan(hi);
    });
    expect(first[7]!.delay).toBe(0.008);
    expect(first[8]!.delay).toBe(0.055);
    expect(first[9]!.delay).toBe(0.03);
    rag.reset();
    expect(sequence()).toEqual(first);
  });

  it.each(['loading', 'loaded'])('restarts sample picks and jitter for a bump and a slide while %s', state => {
    const slides: RagdollSlide[] = [{ id: 1, position, material: 'flesh', speed: 4, wet: false }];
    const ctx = makeCtx({ physics: undefined, gore: { slidingRagdolls: () => slides } as unknown as Ctx['gore'] });
    const engine = new AudioEngine(ctx);
    const rag = new RagdollAudio(ctx, engine);
    const { sounds } = engine as unknown as { sounds: Map<string, Sound> };
    const wanted = vi.fn();
    const starts: { id: string; take: number; pitch: number }[] = [];
    // Keep real lookup, fallbacks, take exclusion and jitter. Stop at Web Audio's voice boundary.
    Object.assign(engine, {
      ac: { state: 'running', currentTime: 1 },
      bank: { want: wanted },
      claim: () => ({
        begin(def: SoundDef, buffer: AudioBuffer, _gain: number, pitch: number) {
          starts.push({ id: def.id, take: sounds.get(def.id)!.buffers!.indexOf(buffer), pitch });
        },
        place() {}, anchor() {}, applyDistance() {}, stop() {},
      }),
    });
    const bump = 'ragdoll_bump', loop = 'ragdoll_scrape_concrete_loop';
    for (const id of [bump, loop, 'body_thud', 'slide_loop_synth', 'ragdoll_rustle']) {
      const def = lookup(id)!;
      const missing = state === 'loading' && (id === bump || id === loop);
      const buffers = missing ? null : Array.from({ length: def.files?.length ?? def.recipe!.n }, () => ({} as AudioBuffer));
      sounds.set(id, { def, buffers, trim: 1, loudSum: 0, lastPick: -1, lastFrame: -1, frameCount: 0, wanted: false });
    }
    const play = () => {
      starts.length = 0;
      ctx.time.tick(1 / 60);
      rag.onImpact({ position, kind: 'body', strength: 0.1 });
      rag.update(0.1);
      return starts.slice();
    };
    const first = play();
    expect(first.map(s => s.id)).toEqual(state === 'loading' ? ['body_thud', 'slide_loop_synth'] : [bump, loop]);
    expect(wanted).toHaveBeenCalledTimes(state === 'loading' ? 2 : 0);
    const pack = sounds.get(first[0]!.id)!;
    expect(pack.lastPickLocal).toBe(true);
    if (state === 'loaded') expect(sounds.get(loop)!.lastPickLocal).toBe(true);
    engine.play('ragdoll_rustle', { variant: 2, localVariation: true, pitchJitter: 0 });
    rag.reset();
    engine.reset();
    expect(sounds.get('ragdoll_rustle')!.lastPick).toBe(2);
    expect(play()).toEqual(first);
    ctx.time.tick(1 / 60);
    rag.onImpact({ position, kind: 'body', strength: 0.1 });
    expect(starts.at(-1)!.take).not.toBe(first[0]!.take);
    expect(starts.at(-1)!.pitch).not.toBe(first[0]!.pitch);
    // If another caller has since picked the same pack, keep that caller's history.
    ctx.time.tick(1 / 60);
    engine.play(pack.def.id, { variant: 1, pitchJitter: 0 });
    engine.reset();
    expect(pack.lastPick).toBe(1);
  });

  it('can restore the original sound source for comparison without skipping the impact', () => {
    const previous = Gore6.foley;
    const play = vi.fn();
    const rag = new RagdollAudio(makeCtx(), { play } as unknown as AudioSystem);
    try {
      Gore6.foley = false;
      rag.onImpact({ position, kind: 'body', strength: 0.1 });
      expect(play).toHaveBeenCalledWith('ragdoll_bump', expect.objectContaining({ position, localVariation: false }));
    } finally { Gore6.foley = previous; }
  });
});
