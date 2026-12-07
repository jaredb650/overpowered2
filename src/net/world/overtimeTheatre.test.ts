/**
 * Co-op Theatre Command: the host's desk draws each break, `ottheatre` carries the draw (line ids only), and a guest's desk,
 * which follows, shows the same pages and draws nothing of its own from the Overtime events replayed on a guest.
 */
import { describe, expect, it } from 'vitest';
import { EventBus } from '../../core/events';
import type { GameEvents } from '../../core/contracts';
import { AUTHORISATIONS } from '../../enemies/commander/overtimeLines';
import { TheatreDesk, type TheatreBreak } from '../../ui/commander/theatre';
import type { Page } from '../../ui/commander/pick';
import { cleanTheatre, type NetTheatre } from './overtime';

const seeded = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
};

/** What the host's team sends for one `overtime:theatre`. */
const wire = (b: TheatreBreak): NetTheatre => JSON.parse(JSON.stringify({ round: b.round, authorised: b.authorised, line: b.line, stamp: b.stamp !== null }));
const words = (pages: Page[] | null) => (pages ?? []).map(p => ({ speaker: p.speaker, parts: p.parts.map(x => [x.id, x.text, x.clip]), stamp: p.stamp }));

function pair(seed: number) {
  const hostEvents = new EventBus<GameEvents>();
  const guestEvents = new EventBus<GameEvents>();
  const host = new TheatreDesk(hostEvents, { built: () => true, roll: seeded(seed) });
  // The guest's own roll differs from the host's: if it ever drew, the lines would not match.
  const guest = new TheatreDesk(guestEvents, { built: () => true, roll: seeded(seed + 1000) });
  guest.follower = () => true;
  const sent: TheatreBreak[] = [];
  hostEvents.on('overtime:theatre', b => {
    sent.push(b);
    const clean = cleanTheatre(wire(b));
    if (clean) guest.play(clean);
  });
  // Both sides hear the same Overtime events: the guest's are the ones team.ts replays (`otenter`, `otcommit`).
  const both = <K extends keyof GameEvents>(k: K, e: GameEvents[K]) => { hostEvents.emit(k, e); guestEvents.emit(k, e); };
  return { host, guest, sent, both };
}

describe('Theatre Command on a co-op guest', () => {
  it('shows exactly the host\'s pages at every break, authorisations and stamps included, over a long run', () => {
    for (const seed of [1, 7, 42]) {
      const { host, guest, sent, both } = pair(seed);
      both('overtime:entered', { retired: [] });
      both('wave:start', { wave: 11, total: 10, boss: false } as GameEvents['wave:start']);
      expect(words(guest.take())).toEqual(words(host.take()));
      for (let round = 11; round < 60; round++) {
        both('overtime:cleared', { round, special: false, score: 0, credits: 0 });
        const a = AUTHORISATIONS[round % AUTHORISATIONS.length]!;
        if (round % 3 === 0) both('overtime:commit', { round: round + 1, what: { kind: 'troop', troop: a.troop } });
        const h = host.take();
        expect(words(guest.take())).toEqual(words(h));
        both('wave:start', { wave: round + 1, total: 10, boss: false } as GameEvents['wave:start']);
        expect(guest.take()).toBeNull();
      }
      // The guest drew nothing of its own: every page came through `play`.
      expect(sent.some(b => b.authorised.length > 0)).toBe(true);
      expect(sent.some(b => b.line === 'ot.theatre.break.closing')).toBe(true);
      expect(sent.some(b => b.stamp !== null)).toBe(true);
    }
  });

  it('a following desk ignores the replayed events (no authorisation read twice, no line of its own)', () => {
    const events = new EventBus<GameEvents>();
    const desk = new TheatreDesk(events, { built: () => true, roll: seeded(3) });
    desk.follower = () => true;
    events.emit('overtime:entered', { retired: [] });
    events.emit('overtime:cleared', { round: 11, special: false, score: 0, credits: 0 });
    events.emit('overtime:commit', { round: 12, what: { kind: 'troop', troop: 'optic' } });
    events.emit('overtime:troop', { troop: 'optic', id: 3, state: 'arrived' });
    events.emit('wave:start', { wave: 12, total: 10, boss: false } as GameEvents['wave:start']);
    expect(desk.take()).toBeNull();
  });
});

describe('the ottheatre wire format', () => {
  it('rebuilds the stamp from the round and keeps ids', () => {
    expect(cleanTheatre({ round: 14, authorised: ['optic'], line: null, stamp: true }))
      .toEqual({ round: 14, authorised: ['optic'], line: null, stamp: 'ORDERS STAND · THEATRE COMMAND · OT-14' });
    expect(cleanTheatre({ round: 11, authorised: [], line: null, stamp: false })).toEqual({ round: 11, authorised: [], line: null, stamp: null });
    expect(cleanTheatre({ round: 30, authorised: [], line: 'ot.theatre.break.closing', stamp: false })?.line).toBe('ot.theatre.break.closing');
  });

  it.each([
    null, 7, { round: 10, authorised: [], line: null, stamp: false }, { round: 12, authorised: [], line: null },
    { round: 12, authorised: ['grenadier'], line: null, stamp: false }, { round: 12, authorised: ['optic', 'optic'], line: null, stamp: false },
    { round: 12, authorised: 'optic', line: null, stamp: false }, { round: 12, authorised: [], line: 'ot.theatre.break.nope', stamp: false },
    { round: 12, authorised: [], line: 'ot.theatre.handover.dead', stamp: false }, { round: 12, authorised: [], line: 4, stamp: false },
  ])('rejects %j', value => {
    expect(cleanTheatre(value)).toBeNull();
  });
});
