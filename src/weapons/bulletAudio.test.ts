import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { lookup } from '../audio/catalog';
import { attenuation } from '../audio/voices';
import type { Finish, ImpactSurface } from '../core/contracts';
import type { ModId, ShotSpec, WeaponId } from '../core/gameplay';
import { FINISH } from './data';
import { moddedDef } from './mods';
import { fillShot } from './shot';
import { makeRange } from './testkit';

const forward = new Vector3(0, 0, -1);

describe('bullet strikes on cover', () => {
  it('uses the fitted round even when a reused shot changes caliber', async () => {
    const r = await makeRange();
    r.wall(-10, 5, 'metal');
    const shot: ShotSpec = { source: '', team: 'player', damage: 0 };
    const cases: [WeaponId, ModId[], string][] = [
      ['smg', [], 'light'], ['awl', [], 'rifle'], ['awl', ['awl50'], 'heavy'],
      ['ultramag', [], 'rifle'], ['ultramag', ['ultramagHyper'], 'heavy'],
      ['buzzsaw', [], 'rifle'], ['buzzsaw', ['trommel12'], 'heavy'],
      ['billhook', [], 'buck'], ['billhook', ['billhookSlug'], 'heavy'],
      ['mattock', ['mattockSlug'], 'heavy'], ['deuce', [], 'buck'],
    ];
    for (const [weapon, mods, size] of cases) {
      const def = moddedDef(weapon, new Set(mods));
      fillShot(shot, def, def.damage, r.weapons.modifiers, r.player.eye);
      r.record.sounds.length = 0;
      r.combat.fireRay(r.player.eye, forward, shot);
      expect(r.record.sounds, weapon + mods.join()).toContain(`impact_${size}_metal`);
      expect(r.record.sounds).not.toContain('impact_metal');
    }
  });

  it('plays the incoming round at the struck material for enemy rays and flying bullets', async () => {
    const r = await makeRange();
    r.wall(-6, 1, 'glass');
    const origin = new Vector3(3, 1, 0);
    r.combat.fireRay(origin, forward, { team: 'enemy', source: 'sniper', tracer: 'snipe', damage: 30 });
    r.combat.spawnProjectile({ origin, velocity: new Vector3(0, 0, -80), kind: 'bullet', team: 'enemy', damage: 5, source: 'gunner' });
    r.run(0.2);
    expect(r.record.sounds).toContain('impact_heavy_glass');
    expect(r.record.sounds).toContain('impact_buck_glass');
  });

  it('resolves timber over dirt and leaves the generic surface response for fragments', async () => {
    const r = await makeRange();
    r.wall(-8, 1, 'dirt');
    r.ctx.world = { objects: { isWoodenStructure: () => true, damageExplosive: () => false } } as unknown as typeof r.ctx.world;
    r.combat.fireRay(r.player.eye, forward, { team: 'player', source: 'gimlet', damage: 40 });
    r.combat.fireRay(r.player.eye, forward, { team: 'player', source: 'auger', type: 'pellet', damage: 5 });
    expect(r.record.sounds.filter(id => id.startsWith('impact_'))).toEqual(['impact_rifle_wood', 'impact_dirt']);
  });

  it('keeps every material audible at range and limits simultaneous pellet strikes', () => {
    for (const material of ['concrete', 'metal', 'grate', 'glass', 'wood', 'dirt', 'armor']) {
      for (const size of ['light', 'rifle', 'heavy', 'buck']) {
        const cue = lookup(`impact_${size}_${material}`)!;
        expect(cue.kind).toBe('sample');
        expect(cue.files).toEqual([1, 2, 3, 4].map(i => `impacts/impact_${size}_${material}_${i}.mp3`));
        expect(cue.keepStart).toBe(true);
        expect(cue.family).toBe('bulletImpact');
        if (size === 'buck') expect(cue.perFrame).toBe(1);
        const old = lookup('impact_concrete')!;
        const gain = cue.volume * attenuation(20, cue.near, cue.far);
        expect(gain).toBeGreaterThan(3 * old.volume * attenuation(20, old.near, old.far));
      }
    }
  });

  it('gives every finish a recorded material, and electronics a crackle over it', async () => {
    const r = await makeRange();
    r.wall(-8, 1, 'concrete');
    let finish: ImpactSurface = 'stone';
    r.ctx.world = { objects: { finishAt: () => finish, damageExplosive: () => false } } as unknown as typeof r.ctx.world;
    const drawn: unknown[] = [];
    r.ctx.fx = new Proxy({}, { get: (_, k) => (...a: unknown[]) => { if (k === 'impact') drawn.push(a[2]); } }) as never;
    for (finish of Object.keys(FINISH) as Finish[]) {
      r.record.sounds.length = drawn.length = 0;
      r.combat.fireRay(r.player.eye, forward, { team: 'player', source: 'gimlet', damage: 40 });
      const f = FINISH[finish as Finish];
      expect(drawn[0], finish).toBe(finish);
      expect(r.record.sounds, finish).toContain(`impact_rifle_${f.pack ?? f.as}`);
      expect(r.record.sounds.includes('electric_zap')).toBe(finish === 'electronics');
    }
  });
});
