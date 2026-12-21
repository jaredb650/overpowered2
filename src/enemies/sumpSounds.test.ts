import { describe, expect, it, vi } from 'vitest';
import { lookup } from '../audio/catalog';
import { sumpSounds } from '../audio/sump';
import type { CharacterInstance, Ctx } from '../core/contracts';
import { makeCtx } from '../sandbox/harness';
import { PlayerSense, type AiWorld } from './aiWorld';
import { finishAttack, startAttack, tickAttack } from './brain';
import { ENEMIES } from './data';
import { Director } from './director';
import { Enemy } from './Enemy';
import { EnemyManager } from './EnemyManager';

const roster = ['hound', 'spitter', 'butcher', 'bloater', 'clone_haywire', 'howler', 'lurker'] as const;

function encounter(id: typeof roster[number]) {
  const play = vi.fn();
  const player = new PlayerSense();
  player.position.z = 10;
  const e = new Enemy();
  e.id = id;
  e.alive = e.inView = true;
  e.def = ENEMIES[id];
  e.char = { anim: { play: vi.fn() }, bones: [] } as unknown as CharacterInstance;
  const w = {
    player, director: { release: vi.fn() }, telegraphs: { glint: vi.fn() },
    ctx: { audio: { play }, combat: { spawnProjectile: vi.fn() }, fx: { smoke: vi.fn() }, world: { nav: { nearest: () => true } } },
  } as unknown as AiWorld;
  return { e, w, play };
}

describe('Sump threat sounds', () => {
  it('gives each creature distinct positional calls and keeps warnings above incidental voices', () => {
    const ids = roster.flatMap(id => {
      const v = ENEMIES[id].voice;
      return [v.bark, v.sight!, v.attack, v.pain, v.die];
    });
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(lookup(id)?.hrtf, id).toBe(true);
    const files = sumpSounds.flatMap(cue => cue.files!);
    expect(new Set(files).size).toBe(files.length);
    for (const cue of sumpSounds.filter(c => c.family === 'sumpTell')) {
      expect(cue.priority).toBeGreaterThan(lookup('sump_hound_hurt')!.priority);
      expect(cue.airDelay).toBe(false);
    }
  });

  it.each([
    ['hound', 'maul', 'hound_maul'], ['hound', 'pounce', 'hound_leap'],
    ['butcher', 'cleave', 'butcher_cleave'], ['butcher', 'hookDrag', 'butcher_hook'],
    ['spitter', 'bileLob', 'spitter_fill'], ['bloater', 'bellySlam', 'bloater_slam'],
    ['clone_haywire', 'haywireBurst', 'clone_lock'], ['howler', 'shriekClaw', 'howler_claw'],
    ['lurker', 'snareSlash', 'lurker_slash'], ['lurker', 'pounce', 'lurker_leap'],
  ] as const)('%s signals %s once before damage and cancels the release on interrupt', (id, name, cue) => {
    const { e, w, play } = encounter(id);
    const move = e.def.attacks.find(a => a.name === name)!;
    startAttack(e, w, move);
    expect(play).toHaveBeenCalledExactlyOnceWith('sump_' + cue, expect.objectContaining({ position: e.center }));
    tickAttack(e, w, move.windup - 0.01);
    finishAttack(e, w, true);
    tickAttack(e, w, 1);
    expect(play).toHaveBeenCalledOnce();
  });

  it('spaces hunts across the crowd without extending the soldier cooldown', () => {
    const { w } = encounter('hound');
    const director = new Director(w);
    w.now = 0;
    expect(director.spendBark(true)).toBe(true);
    w.now = 0.6;
    expect(director.spendBark(true)).toBe(false);
    expect(director.spendBark()).toBe(true);
    w.now = 3.26;
    expect(director.spendBark(true)).toBe(true);
    director.reset();
    w.now = 0;
    expect(director.spendBark(true)).toBe(true);
  });

  it.each([
    ['hound', 'pounce', 'hound_push'], ['butcher', 'cleave', 'butcher_blade'],
    ['howler', 'shriekClaw', 'howler_rake'], ['lurker', 'snareSlash', 'lurker_rake'],
    ['lurker', 'pounce', 'lurker_drop'],
  ] as const)('%s plays the %s release at the end of its windup', (id, name, cue) => {
    const { e, w, play } = encounter(id);
    const move = e.def.attacks.find(a => a.name === name)!;
    startAttack(e, w, move);
    tickAttack(e, w, move.windup - 0.01);
    expect(play).toHaveBeenCalledOnce();
    tickAttack(e, w, 0.02);
    tickAttack(e, w, 1 / 60); // Melee strikes fire on the first active frame.
    expect(play).toHaveBeenCalledTimes(2);
    expect(play).toHaveBeenLastCalledWith('sump_' + cue, expect.objectContaining({ position: e.center }));
  });

  it('spits only when the projectile leaves the mouth', () => {
    const { e, w, play } = encounter('spitter');
    startAttack(e, w, e.def.attacks[0]!);
    tickAttack(e, w, 0.65);
    expect(play).toHaveBeenCalledOnce();
    tickAttack(e, w, 0.01);
    expect(w.ctx.combat.spawnProjectile).toHaveBeenCalledOnce();
    expect(play.mock.calls.map(call => call[0])).toEqual(['sump_spitter_fill', 'sump_spitter_spit']);
  });

  it('sounds one Howler pulse for several new shields, none for maintaining them', () => {
    const { e, play } = encounter('howler');
    const manager = new EnemyManager(makeCtx({ audio: { play } as unknown as Ctx['audio'] }));
    Object.assign(manager, { telegraphs: { acquireWard: () => 0 } });
    const allies = [encounter('hound').e, encounter('bloater').e];
    manager.alive.push(e, ...allies);
    manager.wardNearby(e, 16, 40, 4);
    manager.wardNearby(e, 16, 40, 4);
    expect(allies.map(a => a.ward)).toEqual([40, 40]);
    expect(play).toHaveBeenCalledExactlyOnceWith('sump_howler_ward', expect.objectContaining({ position: e.center }));
  });
});
