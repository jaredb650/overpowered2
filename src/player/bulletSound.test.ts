import { describe, expect, it, vi } from 'vitest';
import { lookup } from '../audio/catalog';
import type { Ctx, LoopOptions, PlayOptions } from '../core/contracts';
import { BulletSound } from './bulletSound';

const cut = 0.75, contact = 1.25;

function setup(material: Parameters<BulletSound['advance']>[3], outcome: Parameters<BulletSound['advance']>[4], exitAge = 0.25) {
  const air = { alive: true, setVolume: vi.fn(), setPitch: vi.fn(), stop: vi.fn(), setPosition: vi.fn() };
  const audio = {
    startLoop: vi.fn((_id: string, _opts?: LoopOptions) => air),
    playTracked: vi.fn((_id: string, _opts?: PlayOptions) => ({ startedAt: 0, stop: vi.fn() })),
  };
  const sound = new BulletSound(audio as unknown as Ctx['audio']);
  const advance = (t: number) => sound.advance(t, cut, contact, material, outcome, exitAge);
  const ids = () => audio.playTracked.mock.calls.map(([id]) => id);
  sound.start();
  return { sound, audio, air, advance, ids };
}

describe('bullet camera sound', () => {
  it('cuts the opening whistle, builds pressure before the hit and cues each layer once', () => {
    const { audio, air, advance, ids } = setup('flesh', 'through');
    advance(cut - 0.1);
    expect(ids()).toEqual(['bullet_whizz']);
    advance(cut);
    expect(audio.playTracked.mock.results[0]!.value.stop).toHaveBeenCalledOnce();
    advance(contact - 0.21);
    advance(contact - 0.01);
    expect(ids()).toEqual(['bullet_whizz', 'bullet_flyby', 'katana_whoosh_low']);
    advance(contact);
    advance(contact);
    advance(contact - 0.05);
    advance(contact + 0.24);
    expect(ids().slice(3)).toEqual(['stomp_sub', 'flesh_bullet_impact', 'flesh_bullet_hard']);
    advance(contact + 0.25);
    expect(ids().slice(6)).toEqual(['blood_spritz', 'bullet_flyby']);
    advance(contact + 0.31);
    advance(contact + 0.37);
    const [peak, trough] = air.setVolume.mock.calls.slice(-2);
    expect(peak![0]).toBeGreaterThan(trough![0]);
    advance(contact + 1.2);
    expect(air.stop).toHaveBeenCalledOnce();
  });

  it('rings on intact plate and whistles off it only at the recorded rebound', () => {
    const { advance, ids } = setup('plate', 'rebound', 0.0625);
    advance(contact);
    advance(contact + 0.06);
    expect(ids()).toEqual(['bullet_whizz', 'stomp_sub', 'impact_metal', 'veh_hit_light']);
    advance(contact + 0.0625);
    advance(contact + 0.5);
    expect(ids().slice(4)).toEqual(['ricochet']);
  });

  it('passes from metal into tissue before even a fast exit', () => {
    const { advance, ids } = setup('armoured', 'through', 0.06);
    advance(contact);
    expect(ids()).toEqual(['bullet_whizz', 'stomp_sub', 'impact_metal', 'armour_through']);
    advance(contact + 0.04);
    expect(ids().slice(4)).toEqual(['flesh_bullet_impact', 'flesh_bullet_hard']);
    advance(contact + 0.1);
    expect(ids().slice(6)).toEqual(['blood_spritz', 'bullet_flyby']);
  });

  it('mixes one plate strike into a pellet volley and gives a soft rebound a wet release', () => {
    const { sound, ids } = setup('flesh', 'rebound');
    for (const t of [contact, contact + 0.11, contact + 0.14])
      sound.advance(t, cut, contact, 'flesh', 'rebound', 0.1, true);
    expect(ids().filter(id => id === 'impact_metal')).toHaveLength(1);
    expect(ids()).not.toContain('ricochet');
    expect(ids().slice(-2)).toEqual(['blood_spritz', 'bullet_whizz']);
  });

  it('lets a breached plate give way on embed without a departing round', () => {
    const { air, advance, ids } = setup('armoured', 'embed', 0);
    advance(contact);
    expect(air.stop).toHaveBeenCalledOnce();
    advance(contact + 0.05);
    advance(contact + 1.6);
    expect(ids().slice(4)).toEqual(['flesh_bullet_impact', 'flesh_bullet_hard']);
  });

  it('crosses a whole short breach on one frame without replaying the approach', () => {
    const { advance, ids } = setup('armoured', 'through', 0.025);
    advance(contact + 0.04);
    advance(contact + 0.08);
    expect(ids()).toEqual([
      'bullet_whizz', 'stomp_sub', 'impact_metal', 'armour_through',
      'flesh_bullet_impact', 'flesh_bullet_hard', 'blood_spritz', 'bullet_flyby',
    ]);
  });

  it('stops every owned layer on interruption and starts a fresh timeline', () => {
    const { sound, audio, air, advance, ids } = setup('plate', 'rebound');
    advance(contact);
    sound.cancel();
    sound.cancel();
    advance(contact + 0.26);
    expect(ids()).not.toContain('ricochet');
    expect(air.stop).toHaveBeenCalledOnce();
    for (const { value } of audio.playTracked.mock.results) expect(value.stop).toHaveBeenCalledOnce();
    sound.start();
    advance(cut);
    expect(ids().slice(-2)).toEqual(['bullet_whizz', 'bullet_flyby']);
  });

  it('uses real-time local effects from the catalogue without queued starts or dialogue', () => {
    for (const material of ['flesh', 'plate', 'armoured'] as const) {
      const { audio, advance } = setup(material, material === 'plate' ? 'rebound' : 'through');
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
