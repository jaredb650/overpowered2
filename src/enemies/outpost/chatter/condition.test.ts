/**
 * Squad chatter 2 (docs/proposals/squad-chatter-2.md), stage 1: "Could he say that?" The condition gate, a man's personality from
 * his voice, and helmet lines apart from plate lines.
 */
import { describe, expect, it, vi } from 'vitest';
import type { CommsKind } from '../events';
import { RULES } from './lines';
import { ChatterMemory, type Tier } from './rules';
import { ALLOW, BIT, CONDITIONS, conditionOf, type SpeakerCondition } from './condition';
import { listenForWounds } from './reactions';
import { PERSONALITY_OF_SUFFIX, personalityOf } from './personality';
import { lone } from './testKit';

vi.mock('../../attacks', async original => ({ ...(await original<object>()), say: vi.fn(), shout: vi.fn() }));

const TIERS: readonly Tier[] = ['high', 'medium', 'low', 'desperate'];

describe('could he say that? (the condition gate)', () => {
  it('never lets a cocky line out of a man who is not fine, nor a defiant one but the acts the game announces', () => {
    // What a defiant row may still be said in: the last stand's pin, the fake surrender's grenade, refusing to break, and a
    // bravado man's taunt while his nerve goes (chatter/condition.ts `ACT`).
    const act: Partial<Record<CommsKind, number>> = {
      lastStand: BIT.fine | BIT.hurt | BIT.armless | BIT.down | BIT.dying,
      fakeOut: BIT.fine | BIT.captive,
      holdout: BIT.fine | BIT.hurt | BIT.armless | BIT.broken,
      taunt: BIT.fine | BIT.hurt | BIT.broken,
      // The end of a wave (outpost/lastMen.ts): the last men stand, charge or call it in, whatever shape they are in.
      ...Object.fromEntries((['lastGroup', 'lastGroupReply', 'lastCharge', 'lastRadio', 'giveUpAll'] as CommsKind[]).map(k => [k, BIT.fine | BIT.hurt | BIT.armless | BIT.dazed | BIT.broken])),
    };
    let cocky = 0;
    RULES.forEach((r, i) => {
      if (r.faction === 'elite') return;
      if (r.emotion === 'cocky') {
        cocky++;
        expect(ALLOW[i]! & ~BIT.fine, r.id).toBe(0);
      }
      if (r.emotion === 'defiant') expect(ALLOW[i]! & ~(act[r.concept] ?? BIT.fine), r.id).toBe(0);
    });
    expect(cocky).toBeGreaterThan(30);
    // And through the picker: no tier, no concept, gives a dazed, hurt, down, dying or captive man a cocky line.
    for (const cond of ['dazed', 'hurt', 'down', 'dying', 'captive', 'armless', 'broken'] as SpeakerCondition[]) {
      const m = new ChatterMemory();
      for (const concept of new Set(RULES.map(r => r.concept))) {
        for (const tier of TIERS) {
          for (let k = 0; k < 4; k++) {
            const row = m.pick(concept, { faction: 'garrison', tier, role: 'rifle', flags: {}, cond }, k * 100, () => 0.5);
            if (row >= 0) expect(RULES[row]!.emotion, `${RULES[row]!.id} ${cond}`).not.toBe('cocky');
          }
        }
      }
    }
  });

  it('keeps a dazed man off orders and callouts, an armless one off reloads, and a burnt or mute one off everything', () => {
    const open = (concept: CommsKind, cond: SpeakerCondition): boolean => RULES.some((r, i) => r.concept === concept && (ALLOW[i]! & BIT[cond]) !== 0);
    for (const k of ['contact', 'flanking', 'regroup', 'takingCommand', 'contactReport', 'taunt', 'reloading'] as CommsKind[]) expect(open(k, 'dazed'), k).toBe(false);
    // A grenade he really throws is called, dazed or shaken: never a live frag in silence.
    for (const k of ['frag', 'flash'] as CommsKind[]) for (const c of ['dazed', 'broken', 'fine', 'hurt', 'armless'] as SpeakerCondition[]) expect(open(k, c), `${k} ${c}`).toBe(true);
    expect(open('helmetHeld', 'dazed')).toBe(true);
    expect(open('dazed', 'dazed')).toBe(true);
    // He answers a call in his condition: "What? Say that again?"
    expect(open('ack', 'dazed')).toBe(true);
    for (const k of ['flanking', 'moving', 'breach'] as CommsKind[]) expect(open(k, 'armless'), k).toBe(false);
    // Reload, frag and covering are his own one-handed variants only.
    for (const k of ['reloading', 'frag', 'covering'] as CommsKind[]) {
      RULES.forEach((r, i) => {
        if (r.concept === k && (ALLOW[i]! & BIT.armless)) expect(r.criteria.armless, r.id).toBe(true);
      });
    }
    for (const k of ['medic', 'downed', 'beg'] as CommsKind[]) expect(open(k, 'down'), k).toBe(true);
    for (const k of ['contact', 'reloading', 'taunt', 'flanking'] as CommsKind[]) expect(open(k, 'down'), k).toBe(false);
    for (const k of ['captiveTell', 'cuffed', 'lifted', 'surrender', 'beg', 'fakeOut'] as CommsKind[]) expect(open(k, 'captive'), k).toBe(true);
    for (const k of ['contact', 'reloading', 'manDown'] as CommsKind[]) expect(open(k, 'captive'), k).toBe(false);
    RULES.forEach((r, i) => expect(ALLOW[i]! & (BIT.burnt | BIT.mute), r.id).toBe(0));
    expect(CONDITIONS).toHaveLength(10);
  });

  it('gives every new row a delivery note, and the conversation and condition lines stay short', () => {
    // Up to the Overtime rows, which keep the approved script's own lengths (tools/voice/overtime-rows.py).
    const ot = RULES.findIndex(r => r.id.startsWith('ch.garrison.ot'));
    const fresh = RULES.slice(RULES.findIndex(r => r.concept === 'helmetHeld'), ot < 0 ? undefined : ot);
    expect(fresh.length).toBeGreaterThan(80);
    for (const r of fresh) {
      expect(r.direction, r.id).toBeTruthy();
      const words = r.text.replace(/\{\w+\}/g, 'X').split(/\s+/).length;
      expect(words, r.id).toBeLessThanOrEqual(r.radio ? 8 : 10);
    }
  });

  it('reads his condition from his body: rung bell, knocked flat, hurt, no arm, down, captive', () => {
    const { s } = lone();
    expect(conditionOf(s, 0)).toBe('fine');
    s.injuries.ringingUntil = 2.4;
    expect(conditionOf(s, 1)).toBe('dazed');
    expect(conditionOf(s, 3)).toBe('fine');
    s.e.rising = 0.5;
    expect(conditionOf(s, 3)).toBe('dazed');
    s.e.rising = 0;
    s.dazedUntil = 5;
    expect(conditionOf(s, 4)).toBe('dazed');
    s.dazedUntil = 0;
    s.injuries.limp = 1;
    expect(conditionOf(s, 6)).toBe('hurt');
    s.e.maim.gunArm = false;
    expect(conditionOf(s, 6)).toBe('armless');
    s.downed = true;
    expect(conditionOf(s, 6)).toBe('down');
    s.injuries.condition = 'mortal';
    expect(conditionOf(s, 6)).toBe('dying');
    s.surrendered = true;
    expect(conditionOf(s, 6)).toBe('captive');
    s.injuries.mute = true;
    expect(conditionOf(s, 6)).toBe('mute');
  });

  it('deals a personality with the voice, for life, from the mapping the voices job writes (provisional until then)', () => {
    expect(personalityOf(0)).toBe(PERSONALITY_OF_SUFFIX.t2 ?? null);
    expect(personalityOf(1)).toBe(PERSONALITY_OF_SUFFIX.t3 ?? null);
    expect(personalityOf(-1)).toBeNull();
    // A personality row is said only by its own personality.
    const m = new ChatterMemory();
    const vet = RULES.findIndex(r => r.personality === 'veteran' && r.concept === 'cleared');
    expect(vet).toBeGreaterThan(0);
    for (let k = 0; k < 20; k++) {
      const row = m.pick('cleared', { faction: 'garrison', tier: 'high', role: 'rifle', flags: {}, personality: 'wiseguy' }, k * 100);
      expect(row).not.toBe(vet);
    }
  });
});

describe('helmet lines apart from plate lines', () => {
  it('says a dazed helmet line for a helmet stop, plate lines for a chest plate, and never cocky while rung', () => {
    const { w, events, heard, s, comms } = lone();
    listenForWounds(w, comms);
    const hit = (armour: string, helmet: boolean) =>
      events.emit('enemy:hit', { enemy: s.e, damage: { source: 'smg', region: helmet ? 'head' : 'chest' }, result: { killed: false, dealt: 5, severed: [], armour, helmet } } as never);
    // The helmet stop rings his bell first (wounds/index.ts onPlate), then the hit is told.
    s.injuries.ringingUntil = w.now + 2.4;
    hit('stopped', true);
    expect(heard.at(-1)!.kind).toBe('helmetHeld');
    expect(RULES[heard.at(-1)!.row!]!.emotion).not.toBe('cocky');
    w.now = 40;
    s.injuries.ringingUntil = w.now + 2.4;
    hit('broken', true);
    expect(heard.at(-1)!.kind).toBe('helmetGone');
    // A chest plate on a fine man: plate lines, cocky ones allowed.
    w.now = 80;
    s.injuries.ringingUntil = 0;
    hit('stopped', false);
    expect(heard.at(-1)!.kind).toBe('plateHeld');
    // The same on a wounded man: his own plate lines, never the cocky ones.
    // 16 tries: plateHeld now has an answer (CHAIN: "You good?"), whose roll takes a number from the seeded sequence.
    let said = 0;
    for (let k = 0; k < 16; k++) {
      w.now = 200 + k * 60;
      s.injuries.limp = 1;
      const before = heard.length;
      hit('stopped', false);
      // plateHeld is sometimes left unsaid (lines.ts NOTHING).
      if (heard.length === before) continue;
      said++;
      const r = RULES[heard.at(-1)!.row!]!;
      expect(r.concept).toBe('plateHeld');
      expect(r.emotion).not.toBe('cocky');
      expect(r.criteria.hurt).toBe(true);
    }
    expect(said).toBeGreaterThan(2);
  });
});

