import { describe, expect, it, vi } from 'vitest';
import { ENEMIES } from './data';
import { EventBus } from '../core/events';
import type { GameEvents } from '../core/contracts';
import type { AiWorld } from './aiWorld';
import { say, shout } from './attacks';
import { BURNT_COOKED, BURNT_SECONDS, HUMAN_VOICES, burnHuman, burnMuted, burnVoiceState, markBurnt, type BurnFacts } from './burnt';
import type { Enemy } from './Enemy';
import { isEliteId } from './outpost/elite/plan';
import { BURN_LINES_HOOK, Comms } from './outpost/comms';
import type { CommsLine } from './outpost/events';
import type { Outpost } from './outpost/index';
import { Soldier } from './outpost/soldier';
import { OutpostSquad } from './outpost/squad';

const man = (over: Partial<BurnFacts> = {}): BurnFacts => ({ id: 'trooper', isBoss: false, machine: false, alive: true, burning: 0, ...over });

describe('burnt men: who is human, and the mark', () => {
  it('lists every kind that dies with a man\'s voice, and no other', () => {
    // Elite Troops die with a man's voice but burn by their own rules (outpost/elite/survival.ts), so they are not listed.
    const human = Object.values(ENEMIES).filter(d => ['vox_dying_human', 'sump_clone_die'].includes(d.voice.die) && !isEliteId(d.id)).map(d => d.id).sort();
    expect([...HUMAN_VOICES].sort()).toEqual(human);
  });

  it('counts men, not zombies, machines or bosses', () => {
    for (const id of ['trooper', 'gunner', 'rocketeer', 'sniper', 'riot'] as const) expect(burnHuman(man({ id })), id).toBe(true);
    for (const id of ['husk', 'stalker', 'leaper', 'bomber', 'burner', 'juggernaut', 'skitter', 'drone', 'titan'] as const) {
      expect(burnHuman(man({ id })), id).toBe(false);
    }
    expect(burnHuman(man({ isBoss: true }))).toBe(false);
    expect(burnHuman(man({ machine: true }))).toBe(false);
  });

  it('marks a man burnt for good past half burnt through, on the host by what burnt and on a guest by time on fire', () => {
    const host = man({ burning: 3 });
    markBurnt(host, BURNT_COOKED - 0.01, 99);
    expect(host.burnt).toBeUndefined();
    markBurnt(host, BURNT_COOKED, 0);
    expect(host.burnt).toBe(true);
    // The fire goes out: still burnt, still silent.
    host.burning = 0;
    expect(burnMuted(host)).toBe(true);

    const guest = man({ burning: 3 });
    markBurnt(guest, null, BURNT_SECONDS - 0.01);
    expect(guest.burnt).toBeUndefined();
    markBurnt(guest, null, BURNT_SECONDS);
    expect(guest.burnt).toBe(true);

    const zombie = man({ id: 'husk', burning: 3 });
    markBurnt(zombie, 1, 99);
    expect(zombie.burnt).toBeUndefined();
  });

  it('mutes a man while he is on fire, and after only if the burn was serious', () => {
    const singed = man({ burning: 1 });
    expect(burnMuted(singed)).toBe(true);
    singed.burning = 0;
    expect(burnMuted(singed)).toBe(false);
    expect(burnMuted(man({ id: 'husk', burning: 5 }))).toBe(false);
  });

  it('screams on fire, sobs burnt and out of the fight, and is silent burnt and still fighting', () => {
    expect(burnVoiceState(man({ burning: 2 }), false)).toBe('scream');
    expect(burnVoiceState(man({ burning: 2, burnt: true }), true)).toBe('scream');
    expect(burnVoiceState(man({ burnt: true }), true)).toBe('sob');
    expect(burnVoiceState(man({ burnt: true }), false)).toBe(null);
    expect(burnVoiceState(man({}), true)).toBe(null);
    expect(burnVoiceState(man({ burning: 2, alive: false }), false)).toBe(null);
    expect(burnVoiceState(man({ id: 'husk', burning: 2 }), false)).toBe(null);
    expect(burnVoiceState(man({ id: 'drone', burning: 2 }), false)).toBe(null);
  });
});

describe('a burnt man says nothing of his own', () => {
  function world() {
    const events = new EventBus<GameEvents>();
    const heard: CommsLine[] = [];
    events.on('comms:line', l => heard.push({ ...l }));
    const soldiers: Soldier[] = [];
    const w = {
      now: 0, player: { position: { x: 0, y: 0, z: -10 }, velocity: { x: 0, y: 0, z: 0 }, speed: 0 },
      enemies: { outpost: { doctrine: { radioSilence: false }, soldiers } },
      ctx: { events, player: { health: 100, maxHealth: 100 }, audio: { play: () => {} } },
    } as unknown as AiWorld;
    return { w, heard, soldiers, comms: new Comms(w) };
  }
  function soldier(squad: OutpostSquad, soldiers: Soldier[], name: number, over: Partial<BurnFacts> = {}): Soldier {
    const s = new Soldier();
    squad.join(s);
    s.name = name;
    s.known = true;
    s.state = 'steady';
    s.e = {
      ...man(over), uid: name, maxHealth: 100, yaw: 0, center: { x: 0, y: 1, z: 0 }, position: { x: 0, y: 0, z: 0, distanceToSquared: () => 1 },
      def: { voice: { attack: 'x' } },
    } as unknown as Soldier['e'];
    soldiers.push(s);
    return s;
  }

  it('no reload calls, callouts, radio reports, screams of his own or relayed words; others still talk about him', () => {
    expect([...BURN_LINES_HOOK].sort()).toEqual(['burnDown', 'burnFire', 'burnLast', 'burnWP']);
    const { w, heard, soldiers, comms } = world();
    const squad = new OutpostSquad(1, 'Alpha', {} as Outpost);
    const burning = soldier(squad, soldiers, 0, { burning: 4 });
    const burnt = soldier(new OutpostSquad(2, 'Bravo', {} as Outpost), soldiers, 1, { burnt: true });
    const mate = soldier(new OutpostSquad(3, 'Charlie', {} as Outpost), soldiers, 2);
    const kinds = ['reloading', 'contact', 'covering', 'taunt', 'contactReport', 'status', 'downed', 'scream', 'hit', 'dying', 'surrender'] as const;
    let t = 0;
    for (const s of [burning, burnt]) {
      for (const kind of kinds) {
        w.now = t += 30;
        comms.say(kind, s);
      }
      w.now = t += 30;
      comms.relay('I don\'t know anything! I swear!', s, null);
    }
    expect(heard).toEqual([]);
    // His mate calls him down; the burnt man is the subject, not the speaker.
    w.now = t += 30;
    comms.say('manDown', mate, burning);
    w.now = t += 30;
    comms.say('reloading', mate);
    expect(heard.length).toBe(2);
    expect(heard.every(l => l.enemy === mate.e)).toBe(true);
  });

  it('switches off his barks, attack calls and pain cries, but not a choke', () => {
    const play = vi.fn();
    const said = vi.fn();
    const w = { cosmetic: false, ctx: { audio: { play }, coop: { world: { attacks: { said } } } } } as unknown as AiWorld;
    const e = { ...man({ burnt: true }), center: { x: 0, y: 1, z: 0 }, def: { voice: { pitch: 1 } } } as unknown as Enemy;
    for (const line of ['vox_radio', 'vox_alert', 'vox_pain', 'vox_scream', 'vox_dying_human']) {
      say(e, w, line);
      shout(e, w, line);
    }
    expect(play).not.toHaveBeenCalled();
    expect(said).not.toHaveBeenCalled();
    say(e, w, 'vox_choke');
    expect(play).toHaveBeenCalledTimes(1);
    (e as unknown as BurnFacts).burnt = false;
    say(e, w, 'vox_radio');
    expect(play).toHaveBeenCalledTimes(2);
  });
});
