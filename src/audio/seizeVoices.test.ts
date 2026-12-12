import { describe, expect, it, vi } from 'vitest';
import { Vector3 } from 'three';
import type { Ctx, GameEvents } from '../core/contracts';
import type { Enemy } from '../enemies/Enemy';
import { discharge, enlist, Soldier } from '../enemies/outpost/soldier';
import { SeizeState } from '../gore/seize';
import { makeCtx } from '../sandbox/harness';
import { GROAN_VOICES, lookup } from './catalog';
import { killSounds } from './reactions';
import { SeizeVoices } from './seizeVoices';

function rig(voice: number, living = false, id = 'trooper') {
  const char = { severed: new Set<string>() };
  const enemy = { uid: 17, alive: living, id, char, center: new Vector3(4, 0, 0), burning: 0 } as unknown as Enemy;
  const soldier = new Soldier();
  soldier.voice = voice;
  enlist(enemy, soldier);
  const stop = vi.fn();
  const setPosition = vi.fn();
  const playTracked = vi.fn(() => ({ startedAt: 0, stop, setPosition }));
  const state = new SeizeState({ kind: 'shock' }, living, () => 0.5);
  const ctx = makeCtx({
    audio: { playTracked } as unknown as Ctx['audio'],
    gore: { seizure: () => state } as unknown as Ctx['gore'],
    player: { position: new Vector3() } as Ctx['player'],
    enemies: { alive: living ? [enemy] : [] } as unknown as Ctx['enemies'],
  });
  const voices = new SeizeVoices(ctx, ctx.audio);
  const cue: GameEvents['gore:seize'] = { char: enemy.char, position: new Vector3(4, 0, 0), state };
  function death() {
    ctx.events.emit('enemy:deathVoice', enemy);
    discharge(enemy);
    soldier.voice = -1;
  }
  return { ctx, char, enemy, soldier, stop, setPosition, playTracked, state, voices, cue, death, groan: () => ctx.events.emit('gore:seize', cue) };
}

describe('seizure voices', () => {
  it('plays one matching groan for a living stun without a posture and stops it if a follow-up kills', () => {
    for (const elite of [false, true]) {
      const r = elite ? rig(18, true, 'elite_gunner') : rig(3, true);
      r.ctx.gore.seizure = () => null;
      const stun = () => r.ctx.events.emit('enemy:pained', { enemy: r.enemy, result: { blocked: true, headStun: true } } as never);
      stun();
      stun();
      expect(r.playTracked).toHaveBeenCalledExactlyOnceWith(elite ? 'agonal_el3' : 'agonal_t5',
        expect.objectContaining({ position: r.enemy.center, volume: 0.8 }));
      expect(r.voices.busy(r.enemy)).toBe(true);
      r.death();
      expect(r.stop).toHaveBeenCalledOnce();
      expect(r.voices.busy(r.enemy)).toBe(false);
    }
  });

  it('leaves a posturing KO to the actual lock, and keeps the impact without the gurgle on a seizing kill', () => {
    const r = rig(1, true);
    r.ctx.events.emit('enemy:pained', { enemy: r.enemy, result: { headStun: true } } as never);
    expect(r.playTracked).not.toHaveBeenCalled();
    r.groan();
    expect(r.playTracked).toHaveBeenCalledOnce();
    const play = vi.fn();
    const audio = { play } as unknown as Ctx['audio'];
    killSounds(audio, r.enemy.center, false, true);
    expect(play.mock.calls.map(c => c[0])).toEqual(['head_pop']);
    play.mockClear();
    killSounds(audio, r.enemy.center, false);
    expect(play.mock.calls.map(c => c[0])).toEqual(['head_pop', 'vox_gurgle']);
  });

  it('keeps the actual voice after recycling, including an Elite leader, and plays only once', () => {
    for (const [i, suffix] of GROAN_VOICES.entries()) {
      const r = i < 4 ? rig(i) : rig(i + 12, false, 'elite_gunner');
      r.death();
      r.groan();
      r.groan();
      expect(r.playTracked).toHaveBeenCalledTimes(1);
      expect(r.playTracked).toHaveBeenCalledWith(`agonal_${suffix}`, expect.objectContaining({ position: r.cue.position }));
      const def = lookup(`agonal_${suffix}`)!;
      expect(def.files).toHaveLength(3);
      expect(def.familyMax).toBe(2);
    }
  });

  it('stops on cancellation, a lost head, or reset', () => {
    for (const end of ['cancel', 'head', 'reset']) {
      const r = rig(1);
      r.death();
      r.groan();
      r.cue.position.x += 5;
      r.voices.update();
      expect(r.setPosition).toHaveBeenCalledWith(r.cue.position);
      expect(r.stop).not.toHaveBeenCalled();
      if (end === 'cancel') r.state.cancel();
      else if (end === 'head') r.char.severed.add('head');
      else r.voices.reset();
      r.voices.update();
      r.voices.update();
      expect(r.stop).toHaveBeenCalledTimes(1);
    }
  });

  it('uses a quieter groan on living KOs, leaving burning, mute and distant men alone', () => {
    const r = rig(2, true);
    r.groan();
    expect(r.playTracked).toHaveBeenCalledWith('agonal_t4', expect.objectContaining({ volume: 0.8 }));
    r.enemy.burning = 1;
    r.groan();
    r.enemy.burning = 0;
    r.soldier.injuries.mute = true;
    r.groan();
    r.soldier.injuries.mute = false;
    r.cue.position.x = 50;
    r.groan();
    expect(r.playTracked).toHaveBeenCalledTimes(1);
  });

  it('never carries a dead voice across a respawn or gives a husk a human voice', () => {
    const r = rig(3);
    r.death();
    r.ctx.events.emit('enemy:spawned', { enemy: r.enemy });
    r.groan();
    expect(r.playTracked).not.toHaveBeenCalled();
    const husk = rig(-1, true, 'husk');
    husk.groan();
    expect(husk.playTracked).not.toHaveBeenCalled();
  });
});
