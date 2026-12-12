import { describe, expect, it } from 'vitest';
import { EventBus } from '../../../core/events';
import type { GameEvents } from '../../../core/contracts';
import type { AiWorld } from '../../aiWorld';
import { Comms } from '../comms';
import type { Outpost } from '../index';
import { OutpostSquad } from '../squad';
import { Soldier } from '../soldier';
import { SPEAK_RATE } from './rules';

/** Any hit that damages a man cuts the line he is saying mid-word (it used to take 30% of his health). */
function field() {
  const events = new EventBus<GameEvents>();
  const cuts: { at: number; enemy: unknown }[] = [];
  events.on('comms:cut', c => cuts.push({ at: c.at, enemy: c.enemy }));
  const soldiers: Soldier[] = [];
  const w = {
    now: 0, player: { position: { x: 0, y: 0, z: -10 }, velocity: { x: 0, y: 0, z: 0 }, speed: 0 },
    enemies: { outpost: { doctrine: { radioSilence: false }, soldiers } },
    ctx: { events, audio: { play: () => null }, player: { health: 100, maxHealth: 100 } },
  } as unknown as AiWorld;
  const comms = new Comms(w);
  const s = new Soldier();
  new OutpostSquad(1, 'Alpha', {} as Outpost).join(s);
  s.name = 0; s.known = true; s.state = 'steady';
  s.e = { alive: true, maxHealth: 100, yaw: 0, center: { x: 0, y: 1, z: 0 }, position: { x: 0, y: 0, z: 0, distanceToSquared: () => 1 }, def: { voice: { attack: 'x' } } } as unknown as Soldier['e'];
  soldiers.push(s);
  const hit = (type: string, source: string, dealt: number, over: Record<string, unknown> = {}) =>
    events.emit('enemy:hit', { enemy: s.e, damage: { type, source, amount: dealt }, result: { dealt, killed: false, blocked: false, severed: [], ...over } } as never);
  return { w, comms, s, cuts, hit, events };
}

describe('a hit cuts a talking man mid-word', () => {
  it('any damaging round, blade, blow or blast, however small', () => {
    for (const [type, source] of [['bullet', 'smg'], ['pellet', 'shotgun'], ['slash', 'sword'], ['melee', 'kick'], ['explosive', 'grenade']]) {
      const f = field();
      f.comms.say('cutoff', f.s);
      f.w.now = 0.3;
      f.hit(type!, source!, 5);
      expect(f.cuts).toEqual([{ at: Math.floor(0.3 / SPEAK_RATE), enemy: f.s.e }]);
    }
  });

  it('not a plate that stopped it, a tick of fire or blood, or a man who has finished talking', () => {
    const f = field();
    f.comms.say('cutoff', f.s);
    f.w.now = 0.2;
    f.hit('bullet', 'smg', 8, { blocked: true });
    f.hit('fire', 'kiln', 4);
    f.hit('true', 'bleed', 2);
    f.hit('bullet', 'burn', 2);
    expect(f.cuts).toHaveLength(0);
    f.w.now = 60;
    f.hit('bullet', 'smg', 8);
    expect(f.cuts).toHaveLength(0);
  });

  it('a lost limb or a very big hit still cuts, whatever it was', () => {
    const f = field();
    f.comms.say('cutoff', f.s);
    f.w.now = 0.3;
    f.hit('fire', 'kiln', 40);
    expect(f.cuts).toHaveLength(1);
  });

  it('a wound transition alone cancels active and waiting calls, leaving room for a fresh pain line', () => {
    const { comms, w, events, s, cuts } = field();
    expect(comms.say('cutoff', s)).toBeGreaterThan(0);
    comms.say('moving', s);
    expect(comms.hasPending('moving')).toBe(true);
    w.now = 0.2;
    events.emit('enemy:condition', { enemy: s.e, condition: 'mortal' });
    expect(cuts).toHaveLength(1);
    expect(comms.hasPending('moving')).toBe(false);
    expect(comms.say('moving', s, null, { force: true })).toBe(-1);
    expect(comms.canSay('hit', s)).toBe(true);
    expect(comms.say('hit', s, null, { force: true })).toBeGreaterThan(0);
    events.emit('enemy:wounded', { enemy: s.e, zone: 'gut' } as never);
    expect(cuts).toHaveLength(1);
    events.emit('enemy:killed', { enemy: s.e } as never);
    expect(cuts).toHaveLength(2);
  });

  it('cuts a blocked head stun and keeps helmet comments out of the groan', () => {
    const { comms, w, s, cuts, hit } = field();
    comms.say('cutoff', s);
    w.now = 0.2;
    hit('bullet', 'smg', 5, { blocked: true, helmet: true, headStun: true });
    expect(cuts).toHaveLength(1);
    expect(comms.canSay('helmetHeld', s)).toBe(false);
    w.now = 3;
    expect(comms.canSay('moving', s)).toBe(true);
  });
});
