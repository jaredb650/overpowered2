import { afterEach, describe, expect, it, vi } from 'vitest';
import { Vector3 } from 'three';
import { lookup } from '../audio/catalog';
import type { Ctx, LoopOptions, PlayOptions } from '../core/contracts';
import { BulletImpact } from './bulletImpact';
import { BulletSound } from './bulletSound';

const cut = 0.75, contact = 1.25;

function setup(material: BulletImpact['material'], outcome: BulletImpact['outcome'], exitAge = 0.25) {
  const air = { alive: true, setVolume: vi.fn(), setPitch: vi.fn(), stop: vi.fn(), setPosition: vi.fn() };
  const voice = () => ({ startedAt: 0, stop: vi.fn() });
  const audio = {
    startLoop: vi.fn((_id: string, _opts?: LoopOptions) => air),
    playTracked: vi.fn((_id: string, _opts?: PlayOptions): ReturnType<typeof voice> | null => voice()),
  };
  const sound = new BulletSound(audio as unknown as Ctx['audio']);
  const hit = new BulletImpact(new Vector3(), new Vector3(0, 0, 1));
  Object.assign(hit, { material, outcome, exitAge });
  const advance = (t: number, mixedPlate = false) => sound.advance(t, cut, contact, hit, mixedPlate);
  const edit = (id: string) => audio.playTracked.mock.calls.find(([key]) => key === id)![1]!;
  const ids = () => audio.playTracked.mock.calls.map(([id]) => id);
  sound.start();
  return { sound, audio, air, advance, ids, hit, edit };
}

function seedBanks(seed: number) {
  const getRandomValues = vi.fn((values: Uint32Array) => values.fill(seed++));
  vi.stubGlobal('crypto', { getRandomValues });
  return getRandomValues;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('bullet camera sound', () => {
  it('cuts the opening whistle and plays the full recording once, with a quiet flyby at the measured exit', () => {
    const { audio, air, advance, ids, edit } = setup('flesh', 'through');
    advance(cut - 0.1);
    expect(ids()).toEqual(['bullet_whizz']);
    advance(cut);
    expect(audio.playTracked.mock.results[0].value!.stop).toHaveBeenCalledOnce();
    advance(contact - 0.21);
    advance(contact - 0.01);
    expect(ids()).toEqual(['bullet_whizz', 'bullet_flyby', 'katana_whoosh_low']);
    advance(contact);
    advance(contact);
    advance(contact - 0.05);
    advance(contact + 0.249);
    expect(ids().slice(3)).toEqual(['cam_wound']);
    expect(edit('cam_wound')).toMatchObject({ dry: true, volume: 1, pitchJitter: 0 });
    expect(edit('cam_wound')).not.toHaveProperty('duration');
    expect(edit('cam_wound')).not.toHaveProperty('offset');
    advance(contact + 0.25);
    expect(ids().slice(4)).toEqual(['bullet_flyby']);
    const exit = audio.playTracked.mock.calls.at(-1)![1]!;
    expect(exit.volume).toBeLessThan(edit('bullet_flyby').volume!);
    expect(exit.duration! / exit.pitch!).toBeLessThan(0.3);
    advance(contact + 0.31);
    advance(contact + 0.37);
    const [peak, trough] = air.setVolume.mock.calls.slice(-2);
    expect(peak[0]).toBeGreaterThan(trough[0]);
    advance(contact + 1.2);
    expect(air.stop).toHaveBeenCalledOnce();
    expect(ids().slice(3)).toEqual(['cam_wound', 'bullet_flyby']);
  });

  it('keeps intact plate metallic even on a headshot, with a short ping at rebound', () => {
    const { advance, ids, hit } = setup('plate', 'rebound', 0.0625);
    hit.record({ dealt: 0, killed: false, blocked: true, armour: 'stopped', headshot: true, severed: [] });
    advance(contact);
    advance(contact + 0.06);
    expect(ids()).toEqual(['bullet_whizz', 'impact_metal', 'veh_hit_light']);
    advance(contact + 0.0625);
    expect(ids().slice(3)).toEqual(['impact_decal_ping']);
    advance(contact + 1.2);
    expect(ids()).toHaveLength(4);
  });

  it('passes from metal to tissue halfway to a fast exit', () => {
    const { advance, ids } = setup('armoured', 'through', 0.06);
    advance(contact);
    advance(contact + 0.029);
    expect(ids()).toEqual(['bullet_whizz', 'impact_metal', 'armour_through']);
    advance(contact + 0.031);
    expect(ids().slice(3)).toEqual(['cam_wound']);
    advance(contact + 0.06);
    expect(ids().slice(4)).toEqual(['bullet_flyby']);
  });

  it('mixes one plate strike into a pellet volley and gives a soft rebound only a puff of air', () => {
    const { advance, ids, edit } = setup('flesh', 'rebound', 0.1);
    advance(contact, true);
    advance(contact + 0.099, true);
    expect(ids()).toEqual(['bullet_whizz', 'impact_metal', 'cam_wound']);
    advance(contact + 0.1, true);
    expect(ids().slice(3)).toEqual(['slide_stop']);
    expect(edit('slide_stop').volume).toBeLessThan(0.2);
    expect(edit('slide_stop').duration! / edit('slide_stop').pitch!).toBeLessThan(0.25);
    for (const t of [0.14, 0.4, 0.7, 1.2]) advance(contact + t, true);
    expect(ids()).toHaveLength(4);
  });

  it('delays tissue by 45 ms on a breached plate and stops wind on embed', () => {
    const { air, advance, ids } = setup('armoured', 'embed', 0);
    advance(contact);
    expect(air.stop).toHaveBeenCalledOnce();
    advance(contact + 0.044);
    expect(ids()).toEqual(['bullet_whizz', 'impact_metal', 'armour_through']);
    advance(contact + 0.045);
    advance(contact + 1.6);
    expect(ids().slice(3)).toEqual(['cam_wound']);
    expect(air.stop).toHaveBeenCalledOnce();
  });

  it('crosses a whole short breach on one frame without replaying the approach', () => {
    const { advance, ids } = setup('armoured', 'through', 0.025);
    advance(contact + 0.04);
    advance(contact + 0.08);
    expect(ids()).toEqual(['bullet_whizz', 'impact_metal', 'armour_through', 'cam_wound', 'bullet_flyby']);
  });

  it('selects one complete fracture recording for either a headshot or a severed limb', () => {
    const head = setup('armoured', 'through'), limb = setup('flesh', 'embed');
    head.hit.record({ dealt: 80, killed: true, blocked: false, armour: 'broken', headshot: true, severed: [] });
    limb.hit.record({ dealt: 80, killed: true, blocked: false, headshot: false, severed: ['armL'] });
    for (const replay of [head, limb]) {
      for (const t of [0, 0.05, 0.16, 0.23, 0.4, 0.7, 1.6]) replay.advance(contact + t);
      expect(replay.edit('cam_fracture')).toMatchObject({ dry: true, volume: 1, pitchJitter: 0 });
      expect(replay.edit('cam_fracture')).not.toHaveProperty('duration');
      expect(replay.edit('cam_fracture')).not.toHaveProperty('offset');
    }
    expect(head.ids()).toEqual(['bullet_whizz', 'impact_metal', 'armour_through', 'cam_fracture', 'bullet_flyby']);
    expect(limb.ids()).toEqual(['bullet_whizz', 'cam_fracture']);
  });

  it('shuffles all six takes independently per bank without repeating across refills or drawing game randomness', () => {
    seedBanks(42);
    const { advance, audio, sound, hit } = setup('flesh', 'embed');
    const random = vi.spyOn(Math, 'random');
    for (let i = 0; i < 120; i++) {
      sound.start();
      hit.headshot = i % 2 === 0;
      advance(contact);
      advance(contact + 1);
      sound.cancel();
    }
    expect(random).not.toHaveBeenCalled();
    for (const id of ['cam_wound', 'cam_fracture']) {
      const edits = audio.playTracked.mock.calls.filter(([key]) => key === id).map(([, opts]) => opts!);
      expect(edits).toHaveLength(60);
      const variants = edits.map(o => o.variant);
      for (let i = 0; i < variants.length; i += 6) {
        expect(variants.slice(i, i + 6).sort()).toEqual([0, 1, 2, 3, 4, 5]);
        if (i) expect(variants[i]).not.toBe(variants[i - 1]);
      }
      expect(variants.slice(0, 6)).not.toEqual(variants.slice(6, 12));
      expect(edits.every(o => o.pitch! >= 0.96 && o.pitch! <= 1.04)).toBe(true);
      expect(new Set(edits.map(o => o.pitch)).size).toBeGreaterThan(1);
    }
    for (const { value } of audio.playTracked.mock.results) expect(value!.stop).toHaveBeenCalledOnce();
  });

  it('keeps a dropped take for the next strike without queuing a retry on the same replay', () => {
    const { sound, audio, advance, ids } = setup('flesh', 'embed');
    audio.playTracked.mockReturnValueOnce(null);
    advance(contact);
    advance(contact + 1);
    expect(ids()).toEqual(['bullet_whizz', 'cam_wound']);
    sound.start();
    advance(contact);
    expect(ids().slice(2)).toEqual(['bullet_whizz', 'cam_wound']);
    expect(audio.playTracked.mock.calls[3]).toEqual(audio.playTracked.mock.calls[1]);
  });

  it('varies the starting draw across seeds and leaves both bags untouched by plate or interrupted approaches', () => {
    function sequence(seed: number, interrupt: boolean) {
      const draws = seedBanks(seed);
      const { hit, sound, advance, audio } = setup('flesh', 'embed');
      for (let i = 0; i < 12; i++) {
        if (interrupt) {
          hit.material = 'plate';
          hit.outcome = 'rebound';
          sound.start();
          advance(contact + 1);
          hit.material = 'armoured';
          sound.start();
          advance(contact + 0.02);
          sound.cancel();
          advance(contact + 1);
          if (!i) expect(draws).not.toHaveBeenCalled();
        }
        hit.material = 'flesh';
        hit.outcome = 'embed';
        sound.start();
        advance(contact);
      }
      expect(draws).toHaveBeenCalledOnce();
      return audio.playTracked.mock.calls.filter(([id]) => id === 'cam_wound').map(([, options]) => options!);
    }
    const reference = sequence(1, false);
    expect(sequence(1, true)).toEqual(reference);
    expect(sequence(7, false)[0].variant).not.toBe(reference[0].variant);
  });

  it('varies the air and approach across replays while keeping the opening quiet', () => {
    const { advance, sound, audio } = setup('flesh', 'through');
    for (let i = 0; i < 6; i++) {
      sound.start();
      advance(cut);
      advance(contact - 0.21);
      advance(contact + 0.25);
    }
    for (const id of ['bullet_whizz', 'katana_whoosh_low', 'bullet_flyby']) {
      const cues = audio.playTracked.mock.calls.filter(([key]) => key === id).map(([, opts]) => opts!);
      expect(cues.every(o => o.volume! < 0.4)).toBe(true);
      expect(new Set(cues.map(o => o.pitch)).size).toBeGreaterThan(1);
    }
    expect(new Set(audio.startLoop.mock.calls.map(([, opts]) => opts!.pitch)).size).toBeGreaterThan(1);
  });

  it('stops every owned layer on interruption and starts a fresh timeline', () => {
    const { sound, audio, air, advance, ids } = setup('flesh', 'rebound');
    advance(contact);
    sound.cancel();
    sound.cancel();
    advance(contact + 0.26);
    expect(ids()).toEqual(['bullet_whizz', 'cam_wound']);
    expect(air.stop).toHaveBeenCalledOnce();
    for (const { value } of audio.playTracked.mock.results) expect(value!.stop).toHaveBeenCalledOnce();
    sound.start();
    advance(cut);
    expect(ids().slice(-2)).toEqual(['bullet_whizz', 'bullet_flyby']);
  });

  it('uses real-time local effects from the catalogue without queued starts or dialogue', () => {
    for (const bank of ['cam_wound', 'cam_fracture']) {
      expect(lookup(bank)?.kind).toBe('sample');
      expect(lookup(bank)?.files).toHaveLength(6);
    }
    for (const material of ['flesh', 'plate', 'armoured'] as const) {
      const { audio, advance, hit } = setup(material, material === 'armoured' ? 'through' : 'rebound');
      hit.headshot = material !== 'flesh';
      for (let frame = 1; frame <= 90; frame++) advance(frame / 30);
      for (const [id, opts] of [...audio.startLoop.mock.calls, ...audio.playTracked.mock.calls]) {
        const def = lookup(id)!;
        expect(['sample', 'synth']).toContain(def.kind);
        expect(id).not.toMatch(/vox|grunt|voice/);
        expect(opts).toMatchObject({ unaffectedByTime: true, localVariation: true });
        expect(opts).not.toHaveProperty('delay');
      }
    }
  });
});

describe('a wall on the way', () => {
  const wall = { enter: 0.3, through: 0.5, burst: 0.6 };
  const surfaces = ['concrete', 'metal', 'grate', 'dirt', 'glass', 'wood', 'drywall', 'stone', 'plaster', 'carpet', 'sheet', 'electronics', 'paper', 'upholstery', 'car'] as const;

  it.each(surfaces)('plays %s going in and coming out, once each, from sounds that exist', surface => {
    const { sound, ids, hit } = setup('flesh', 'through');
    const to = (t: number) => sound.advance(t, cut, contact, hit, false, wall, surface);
    to(0.29);
    expect(ids()).toEqual(['bullet_whizz']);
    to(0.31);
    const into = ids().slice(1);
    expect(into.length).toBeGreaterThan(0);
    to(0.45);
    to(0.59);
    expect(ids()).toHaveLength(1 + into.length);
    to(0.61);
    expect(ids()).toContain(into[0]);
    expect(ids().length).toBeGreaterThan(1 + into.length);
    const count = ids().length;
    to(0.7);
    expect(ids()).toHaveLength(count);
    for (const id of ids()) expect(lookup(id), id).toBeTruthy();
  });

  it('hears a charge go off as the shell comes out', () => {
    const { sound, ids, hit } = setup('flesh', 'through');
    sound.advance(0.59, cut, contact, hit, false, wall, 'concrete', 0.9);
    expect(ids()).not.toContain('auger_impact_concrete');
    sound.advance(0.61, cut, contact, hit, false, wall, 'concrete', 0.9);
    expect(ids()).toContain('auger_impact_concrete');
    expect(lookup('auger_impact_concrete')).toBeTruthy();
  });

  it('says nothing of the wall when a press jumps past it', () => {
    const { sound, ids, hit } = setup('flesh', 'through');
    sound.advance(0.1, cut, contact, hit, false, wall, 'concrete');
    sound.advance(cut, cut, contact, hit, false, wall, 'concrete');
    expect(ids().filter(id => id.startsWith('impact_'))).toEqual([]);
  });
});

