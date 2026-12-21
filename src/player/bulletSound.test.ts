import { describe, expect, it, vi } from 'vitest';
import { Vector3 } from 'three';
import { lookup } from '../audio/catalog';
import type { Ctx, LoopOptions, PlayOptions } from '../core/contracts';
import { BulletImpact } from './bulletImpact';
import { BulletSound } from './bulletSound';

const cut = 0.75, contact = 1.25;

function setup(material: BulletImpact['material'], outcome: BulletImpact['outcome'], exitAge = 0.25) {
  const air = { alive: true, setVolume: vi.fn(), setPitch: vi.fn(), stop: vi.fn(), setPosition: vi.fn() };
  const audio = {
    startLoop: vi.fn((_id: string, _opts?: LoopOptions) => air),
    playTracked: vi.fn((_id: string, _opts?: PlayOptions) => ({ startedAt: 0, stop: vi.fn() })),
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
    advance(contact + 0.09);
    expect(ids().slice(3)).toEqual(['stomp_sub', 'flesh_bullet_impact', 'blood_squish']);
    advance(contact + 0.24);
    expect(ids().slice(6)).toEqual(['bone_snap']);
    advance(contact + 0.25);
    expect(ids().slice(7)).toEqual(['stomp_snap', 'blood_spritz', 'bullet_flyby']);
    advance(contact + 0.31);
    advance(contact + 0.37);
    const [peak, trough] = air.setVolume.mock.calls.slice(-2);
    expect(peak![0]).toBeGreaterThan(trough![0]);
    advance(contact + 1.2);
    expect(air.stop).toHaveBeenCalledOnce();
  });

  it('rings on intact plate and whistles off it only at the recorded rebound', () => {
    const { advance, ids, hit } = setup('plate', 'rebound', 0.0625);
    hit.record({ dealt: 0, killed: false, blocked: true, armour: 'stopped', headshot: true, severed: [] });
    advance(contact);
    advance(contact + 0.06);
    expect(ids()).toEqual(['bullet_whizz', 'stomp_sub', 'impact_metal', 'veh_hit_light']);
    advance(contact + 0.0625);
    advance(contact + 1.2);
    expect(ids().slice(4)).toEqual(['ricochet']);
  });

  it('passes from metal into tissue before even a fast exit', () => {
    const { advance, ids } = setup('armoured', 'through', 0.06);
    advance(contact);
    expect(ids()).toEqual(['bullet_whizz', 'stomp_sub', 'impact_metal', 'armour_through']);
    advance(contact + 0.04);
    expect(ids().slice(4)).toEqual(['flesh_bullet_impact', 'blood_squish']);
    advance(contact + 0.1);
    expect(ids().slice(6)).toEqual(['blood_spritz', 'bullet_flyby']);
  });

  it('mixes one plate strike into a pellet volley and gives a soft rebound a wet release', () => {
    const { advance, ids } = setup('flesh', 'rebound', 0.1);
    for (const t of [contact, contact + 0.11, contact + 0.14]) advance(t, true);
    expect(ids().filter(id => id === 'impact_metal')).toHaveLength(1);
    expect(ids()).not.toContain('ricochet');
    expect(ids().slice(-2)).toEqual(['blood_spritz', 'bullet_whizz']);
    for (const t of [0.4, 0.41, 0.7, 1.2]) advance(contact + t, true);
    expect(ids().slice(5)).toEqual(['bone_snap', 'blood_spritz', 'bullet_whizz', 'stomp_snap', 'gib_slosh', 'wet_squelch']);
  });

  it('lets a breached plate give way on embed without a departing round', () => {
    const { air, advance, ids } = setup('armoured', 'embed', 0);
    advance(contact);
    expect(air.stop).toHaveBeenCalledOnce();
    advance(contact + 0.05);
    advance(contact + 0.13);
    expect(ids().slice(4)).toEqual(['flesh_bullet_impact', 'blood_squish']);
    advance(contact + 0.15);
    expect(ids().at(-1)).toBe('bone_snap');
    advance(contact + 1.6);
    expect(ids().slice(7)).toEqual(['stomp_snap', 'gib_slosh', 'wet_squelch']);
  });

  it('crosses a whole short breach on one frame without replaying the approach', () => {
    const { advance, ids } = setup('armoured', 'through', 0.025);
    advance(contact + 0.04);
    advance(contact + 0.08);
    expect(ids()).toEqual([
      'bullet_whizz', 'stomp_sub', 'impact_metal', 'armour_through',
      'flesh_bullet_impact', 'blood_squish', 'blood_spritz', 'bullet_flyby',
    ]);
  });

  it('stretches the two wet peaks past the lower fracture even when the round stays embedded', () => {
    const { advance, edit, ids } = setup('flesh', 'embed');
    advance(contact);
    expect(edit('blood_squish')).toMatchObject({ offset: 0.026, pitch: 0.55 });
    advance(contact + 0.34);
    expect(ids().slice(4)).toEqual(['bone_snap', 'stomp_snap']);
    expect(edit('stomp_snap').pitch!).toBeLessThan(edit('bone_snap').pitch!);
    advance(contact + 0.58);
    expect(ids().slice(6)).toEqual(['gib_slosh']);
    advance(contact + 0.6);
    advance(contact + 1.5);
    expect(ids().slice(7)).toEqual(['wet_squelch']);
    const wet = edit('wet_squelch');
    expect(wet.duration! / wet.pitch! + 0.6).toBeGreaterThan(1);
  });

  it('takes the extra crunch from the recorded headshot and weights severed hits', () => {
    const body = setup('flesh', 'through'), head = setup('armoured', 'through'), limb = setup('flesh', 'embed');
    head.hit.record({ dealt: 80, killed: true, blocked: false, armour: 'broken', headshot: true, severed: [] });
    limb.hit.record({ dealt: 80, killed: true, blocked: false, headshot: false, severed: ['armL'] });
    for (const replay of [body, head, limb]) {
      replay.advance(contact + 0.16);
      expect(replay.ids()).not.toContain('exec_skull_puncture');
      replay.advance(contact + 0.23);
      replay.advance(contact + 1);
    }
    expect(head.ids().filter(id => id === 'exec_skull_puncture')).toHaveLength(1);
    expect(head.edit('exec_skull_puncture').variant).toBe(1);
    expect(body.ids()).not.toContain('exec_skull_puncture');
    expect(limb.ids()).not.toContain('exec_skull_puncture');
    expect(limb.edit('stomp_snap').volume!).toBeGreaterThan(body.edit('stomp_snap').volume!);
    expect(head.edit('bone_snap').volume!).toBeGreaterThan(body.edit('bone_snap').volume!);
  });

  it('varies the takes across replays and leaves no wet tail queued after cancellation', () => {
    const { advance, audio, sound, ids } = setup('flesh', 'embed');
    advance(contact + 0.3);
    sound.cancel();
    advance(contact + 1);
    expect(ids()).not.toContain('gib_slosh');
    expect(ids()).not.toContain('wet_squelch');
    for (let i = 0; i < 3; i++) {
      sound.start();
      advance(contact + 0.7);
      sound.cancel();
    }
    const takes = (key: string) => audio.playTracked.mock.calls.filter(([id]) => id === key).map(([, opts]) => opts!.variant);
    expect(takes('bone_snap')).toEqual([0, 1, 2, 0]);
    expect(takes('wet_squelch')).toEqual([3, 1, 3]);
    for (const { value } of audio.playTracked.mock.results) expect(value.stop).toHaveBeenCalledOnce();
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
      const { audio, advance, hit } = setup(material, material === 'plate' ? 'rebound' : 'through');
      hit.headshot = true;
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
