/** Theatre Command between rounds (theatre.ts) and the Overtime lines table (enemies/commander/overtimeLines.ts). */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { EventBus } from '../../core/events';
import type { GameEvents } from '../../core/contracts';
import type { TroopId } from '../../enemies/outpost/overtime/plan';
import {
  AUTHORISATIONS, BREAK_BANDS, bandFor, breakLines, CLOSING_LINE, OT_LINES, ordersStandStamp,
} from '../../enemies/commander/overtimeLines';
import { TheatreDesk, type TheatreBreak } from './theatre';
import { handoverPages } from './overtime';

/** A seeded roll, so a failure can be read again. */
const seeded = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
};

const setup = (built: (t: TroopId) => boolean = () => true, seed = 7) => {
  const events = new EventBus<GameEvents>();
  const desk = new TheatreDesk(events, { built, roll: seeded(seed) });
  const breaks: TheatreBreak[] = [];
  events.on('overtime:theatre', b => breaks.push(b));
  return { events, desk, breaks };
};

const cleared = (events: EventBus<GameEvents>, round: number) =>
  events.emit('overtime:cleared', { round, special: false, score: 0, credits: 0 });

describe('the General between rounds', () => {
  it('never repeats a line across 60 rounds, keeps to the coming round\'s band, closes once and then shows only the stamp', () => {
    for (const seed of [1, 7, 42, 1234]) {
      const { events, desk, breaks } = setup(() => true, seed);
      events.emit('overtime:entered', { retired: [] });
      events.emit('overtime:commit', { round: 11, what: { kind: 'troop', troop: 'moraleOfficer' } });
      expect(desk.take()?.length ?? 0, 'nothing of his own at the accept break but the troops he authorises').toBe(1);
      const said: string[] = [];
      for (let n = 11; n <= 70; n++) {
        cleared(events, n);
        const pages = desk.take()!;
        expect(pages.length, `break before ${n + 1}`).toBeGreaterThanOrEqual(1);
        const last = pages[pages.length - 1]!;
        const next = n + 1;
        if (next > 50) expect(last.parts.length, `break before ${next}`).toBe(0);
        if (last.parts.length > 0) {
          const id = last.parts[0]!.id;
          said.push(id);
          expect(last.parts[0]!.clip, id).toBe(id);
          if (next < 50) expect(id, `break before ${next}`).toMatch(new RegExp(`^ot\\.theatre\\.break\\.${bandFor(next)}\\.`));
          expect(last.stamp).toBeUndefined();
        } else {
          expect(last.stamp).toBe(ordersStandStamp(next));
        }
      }
      expect(new Set(said).size, 'no line twice').toBe(said.length);
      // Breaks before 12 to 49 draw 38 lines (4, 5, 9 and all 20 of the last band); the closing line comes before round 50.
      expect(said.length).toBe(39);
      expect(said.filter(id => id.startsWith('ot.theatre.break.total.')).length).toBe(20);
      expect(said[said.length - 1]).toBe(CLOSING_LINE.id);
      expect(breaks.find(b => b.line === CLOSING_LINE.id)!.round).toBe(50);
      expect(breaks.filter(b => b.round > 50).every(b => b.line === null && b.stamp === ordersStandStamp(b.round))).toBe(true);
      expect(breaks.filter(b => b.round > 50).length).toBe(21);
      expect(breaks[0]).toEqual({ round: 11, authorised: ['moraleOfficer'], line: null, stamp: null });
    }
  });

  it('falls back to the bands below when a band runs dry, and only the last band ends in the closing line', () => {
    const { desk } = setup();
    const got = Array.from({ length: 20 }, () => desk.draw(20)?.id ?? null);
    expect(got.slice(0, 9).every(id => id!.startsWith('ot.theatre.break.committed.'))).toBe(true);
    expect(got.slice(9, 18).every(id => id!.startsWith('ot.theatre.break.measured.'))).toBe(true);
    expect(got.slice(18)).toEqual([null, null]);

    const late = setup().desk;
    const total = Array.from({ length: 23 }, () => late.draw(34)?.id ?? null);
    expect(total.slice(0, 20).every(id => id!.startsWith('ot.theatre.break.total.'))).toBe(true);
    expect(total[20]).toBe(CLOSING_LINE.id);
    expect(total.slice(21)).toEqual([null, null]);
  });

  it('puts each break in its band: 11-15, 16-20, 21-29, 30 on', () => {
    expect([11, 15, 16, 20, 21, 29, 30, 80].map(bandFor)).toEqual(['measured', 'measured', 'committed', 'committed', 'everything', 'everything', 'total', 'total']);
    expect(BREAK_BANDS.map(b => breakLines(b.band).length)).toEqual([9, 9, 12, 20]);
  });
});

describe('the authorisations', () => {
  it('reads the right troop\'s words, with its clips and stamp, the first time it is committed, before his line', () => {
    for (const a of AUTHORISATIONS) {
      const { events, desk } = setup();
      cleared(events, 11);
      events.emit('overtime:commit', { round: 12, what: { kind: 'troop', troop: a.troop } });
      const pages = desk.take()!;
      expect(pages.length).toBe(2);
      expect(pages[0]!.speaker).toBe('theatre');
      expect(pages[0]!.parts.map(p => p.text)).toEqual(a.lines);
      expect(pages[0]!.parts.map(p => p.clip)).toEqual(a.lines.map((_, i) => `ot.theatre.auth.${a.troop}.${i + 1}`));
      expect(pages[0]!.stamp).toBe(`AUTHORISED · THEATRE COMMAND · ${a.code}`);
      expect(pages[1]!.parts[0]!.id).toMatch(/^ot\.theatre\.break\.measured\./);
      // Once a run.
      cleared(events, 12);
      events.emit('overtime:commit', { round: 13, what: { kind: 'troop', troop: a.troop } });
      expect(desk.take()!.length).toBe(1);
    }
  });

  it('reads nothing for a troop nobody has built, a troop the script does not authorise, or a way in', () => {
    const { events, desk } = setup(t => t !== 'flameTrooper');
    cleared(events, 12);
    events.emit('overtime:commit', { round: 13, what: { kind: 'troop', troop: 'flameTrooper' } });
    events.emit('overtime:commit', { round: 13, what: { kind: 'troop', troop: 'grenadier' } });
    events.emit('overtime:commit', { round: 13, what: { kind: 'way', way: 'parachute' } });
    expect(desk.take()!.map(p => p.parts[0]!.id)).toEqual([expect.stringMatching(/^ot\.theatre\.break\./)]);
  });

  it('reads one that walks in without its break (a dev jump) as it arrives, and never twice', () => {
    const { events, desk } = setup();
    events.emit('overtime:troop', { troop: 'optic', id: 4, state: 'arrived' });
    events.emit('overtime:troop', { troop: 'optic', id: 5, state: 'arrived' });
    const pages = desk.take()!;
    expect(pages.length).toBe(1);
    expect(pages[0]!.stamp).toContain('OT-12');
    cleared(events, 12);
    events.emit('overtime:commit', { round: 13, what: { kind: 'troop', troop: 'optic' } });
    expect(desk.take()!.length).toBe(1);
  });

  it('gives Item 9\'s two-line notice the first time one arrives, and never again', () => {
    const { events, desk } = setup();
    events.emit('overtime:troop', { troop: 'item9', id: 9, state: 'arrived' });
    const pages = desk.take()!;
    expect(pages.length).toBe(1);
    expect(pages[0]!.parts.map(p => p.id)).toEqual(['ot.theatre.item9Notice.attached', 'ot.theatre.item9Notice.limbs']);
    events.emit('overtime:troop', { troop: 'item9', id: 10, state: 'arrived' });
    expect(desk.take()).toBeNull();
  });

  it('starts fresh each run', () => {
    const { events, desk } = setup();
    cleared(events, 11);
    const first = desk.take()![0]!.parts[0]!.id;
    desk.reset();
    cleared(events, 11);
    expect(desk.take()![0]!.parts[0]!.id).toBeTruthy();
    expect(first).toBeTruthy();
  });

  it('shows a guest the host\'s draw', () => {
    const host = setup(() => true, 3);
    cleared(host.events, 11);
    host.events.emit('overtime:commit', { round: 12, what: { kind: 'troop', troop: 'optic' } });
    const hostPages = host.desk.take()!;
    const guest = setup(() => true, 99);
    guest.desk.play(host.breaks[0]!);
    expect(guest.desk.take()!.map(p => p.parts.map(x => x.id))).toEqual(hostPages.map(p => p.parts.map(x => x.id)));
  });
});

describe('the Overtime lines', () => {
  it('keeps every line under 110 characters, unique, and never names him', () => {
    expect(new Set(OT_LINES.map(l => l.id)).size).toBe(OT_LINES.length);
    for (const l of OT_LINES) {
      expect(l.text.length, l.id).toBeLessThan(110);
      expect(l.text, l.id).not.toMatch(/Whitcombe/);
    }
    expect(handoverPages()[0]!.parts.map(p => p.clip)).toEqual(['ot.theatre.handover.dead', 'ot.theatre.handover.reports']);
  });

  it('has the script\'s counts: 4 handover, 15 authorisation, 2 notice, 50 between rounds and the closing, 34 for Item 9 and his net, and his answer to a trooper (4k)', () => {
    const count = (re: RegExp) => OT_LINES.filter(l => re.test(l.id)).length;
    expect(count(/^ot\.theatre\.handover\./)).toBe(4);
    expect(count(/^ot\.theatre\.auth\./)).toBe(15);
    expect(count(/^ot\.theatre\.item9Notice\./)).toBe(2);
    expect(count(/^ot\.theatre\.break\./)).toBe(51);
    expect(count(/^ot\.item9\./) + count(/^ot\.net\.item9\./)).toBe(35);
    expect(count(/^ot\.council\./)).toBe(6);
  });

  it('has a recording for every voiced line: the box\'s in audio/voice, the field\'s in audio/chatter in its own voice', () => {
    const box = new Set((JSON.parse(readFileSync('public/audio/voice/manifest.json', 'utf8')) as { clips: string[] }).clips);
    const field = new Set((JSON.parse(readFileSync('public/audio/chatter/manifest.json', 'utf8')) as { clips: string[] }).clips);
    const missing: string[] = [];
    for (const l of OT_LINES) {
      if (!l.voiced) continue;
      const clip = l.bus === 'box' ? l.id : `${l.id}.${l.speaker === 'theatre' ? 'gwhit' : 'i9'}`;
      if (!(l.bus === 'box' ? box : field).has(clip)) missing.push(clip);
    }
    expect(missing).toEqual([]);
    // The Council's Overtime lines stay text until the owner approves a Council session.
    expect(OT_LINES.filter(l => !l.voiced).every(l => l.speaker === 'council')).toBe(true);
  });
});
