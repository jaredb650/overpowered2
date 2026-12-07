/**
 * Squad chatter 2 (docs/proposals/squad-chatter-2.md), stage 2: the conversations. Every step has a line for every man who can be
 * cast for it, the rescue with its turns, own goals and friendly fire, where is he, "Again?", urgent cuts, and the limits.
 */
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { mulberry32 } from '../../../core/math';
import type { CommsKind } from '../events';
import { OutpostSquad } from '../squad';
import { RULES } from './lines';
import { ChatterMemory, type Tier } from './rules';
import { PER_MINUTE, STEP_REACH } from './conversations';
import { ALLOW, BIT } from './condition';
import { kinds, makeWorld, man, squadOf } from './testKit';

vi.mock('../../attacks', async original => ({ ...(await original<object>()), say: vi.fn(), shout: vi.fn() }));

const TIERS: readonly Tier[] = ['high', 'medium', 'low', 'desperate'];

describe('every conversation step has a line', () => {
  it('lets a man on the floor answer his rescuer and warn him off, and nothing more', () => {
    const open = (concept: CommsKind, cond: 'down' | 'dying'): boolean => RULES.some((r, i) => r.concept === concept && (ALLOW[i]! & BIT[cond]) !== 0);
    for (const k of ['rescueReply', 'rescueBait', 'dragYelp', 'dontLie', 'rescuerKilled'] as CommsKind[]) expect(open(k, 'down'), k).toBe(true);
    for (const k of ['rescueReply', 'rescueBait', 'dragYelp', 'rescuerKilled'] as CommsKind[]) expect(open(k, 'dying'), k).toBe(true);
    for (const k of ['ownGoalReport', 'pushback', 'youGood', 'hereHeIs'] as CommsKind[]) expect(open(k, 'down'), k).toBe(false);
  });

  it('for every condition that can reach it, in every tier, on its channels', () => {
    const src = readFileSync('src/enemies/outpost/chatter/conversations.ts', 'utf8');
    const used = new Set<string>();
    for (const m of src.matchAll(/\.step\('[abc]', '(\w+)'/g)) used.add(m[1]!);
    for (const m of src.matchAll(/\? '(\w+)' : '(\w+)'\)\)/g)) used.add(m[1]!).add(m[2]!);
    expect(used.size).toBeGreaterThan(35);
    for (const k of used) expect(STEP_REACH[k as CommsKind], `${k} has no STEP_REACH entry`).toBeTruthy();
    for (const [concept, reach] of Object.entries(STEP_REACH)) {
      for (const cond of reach!.conds) {
        for (const channel of reach!.channels) {
          for (const tier of TIERS) {
            const row = new ChatterMemory().pick(concept as CommsKind, { faction: 'garrison', tier, role: 'rifle', flags: {}, cond, channel, personality: null }, 0, () => 0.5);
            expect(row, `${concept} ${cond} ${channel} ${tier}`).toBeGreaterThanOrEqual(0);
          }
        }
      }
    }
  });
});

describe('the rescue, with every turn it can take', () => {
  it('a helper is sent: he calls, the wounded man answers, the escort covers', () => {
    const { w, heard, rescuer, patient, escort, comms, run } = squadOf();
    expect(comms.talk.rescue('go', rescuer, patient, escort)).toBe(true);
    run(8);
    expect(kinds(heard)).toEqual(['rescue', 'rescueReply', 'escortGo']);
    expect(heard[0]!.enemy).toBe(rescuer.e);
    expect(heard[1]!.enemy).toBe(patient.e);
    // The player close by: the wounded man knows he is bait.
    heard.length = 0;
    w.now = 100;
    w.player.position.copy(patient.e.position).add(new THREE.Vector3(5, 0, 0));
    comms.talk.rescue('go', rescuer, patient, null);
    run(8, 100);
    // With no escort a squadmate may cover him (now and then when the wounded man has answered).
    expect(kinds(heard).slice(0, 2)).toEqual(['rescue', 'rescueBait']);
    for (const l of heard.slice(2)) {
      expect(l.kind).toBe('covering');
      expect([rescuer.e, patient.e]).not.toContain(l.enemy);
    }
  });

  it('a wounded man who cannot answer: a squadmate covers the rescuer instead, in another voice', () => {
    const { heard, rescuer, patient, comms, run } = squadOf();
    patient.injuries.mute = true;
    expect(comms.talk.rescue('go', rescuer, patient, null)).toBe(true);
    run(8);
    expect(kinds(heard)).toEqual(['rescue', 'covering']);
    expect(heard[1]!.enemy).not.toBe(rescuer.e);
    expect(heard[1]!.enemy).not.toBe(patient.e);
    expect(heard[1]!.voice).not.toBe(heard[0]!.voice);
  });

  it('drag, treatment, back on his feet (and remembered), or patched but unable to stand', () => {
    const { w, heard, rescuer, patient, comms, run } = squadOf();
    comms.talk.rescue('drag', rescuer, patient);
    run(6);
    expect(kinds(heard)).toEqual(['dragStart', 'dragYelp']);
    heard.length = 0;
    w.now = 50;
    patient.downed = false;
    comms.talk.rescue('up', rescuer, patient);
    run(6, 50);
    expect(kinds(heard)).toEqual(['revived', 'thanks']);
    expect(comms.talk.saved.get(patient.e.uid)).toBe(rescuer.e.uid);
    heard.length = 0;
    w.now = 100;
    patient.downed = true;
    comms.talk.rescue('stable', rescuer, patient);
    run(6, 100);
    expect(kinds(heard)).toEqual(['cantStandLie', 'dontLie']);
  });

  it('the rescuer killed mid-drag: the wounded man says so; the wounded man dying: the rescuer says so', () => {
    const a = squadOf();
    a.rescuer.patient = a.patient;
    a.patient.rescuer = a.rescuer;
    a.rescuer.e.health = 0;
    a.rescuer.e.alive = false;
    a.comms.talk.detached(a.rescuer);
    a.run(4);
    expect(kinds(a.heard)).toEqual(['rescuerKilled']);
    expect(a.heard[0]!.enemy).toBe(a.patient.e);

    const b = squadOf();
    b.rescuer.patient = b.patient;
    b.patient.rescuer = b.rescuer;
    b.patient.e.health = 0;
    b.patient.e.alive = false;
    b.comms.talk.detached(b.patient);
    b.run(4);
    expect(kinds(b.heard)).toEqual(['patientDied']);
    expect(b.heard[0]!.enemy).toBe(b.rescuer.e);
  });

  it('later in the match: the saved man grieves his savior, and the rescuer the man he saved', () => {
    const a = squadOf();
    a.patient.downed = false;
    a.comms.talk.rescue('up', a.rescuer, a.patient);
    a.run(6);
    a.heard.length = 0;
    a.w.now = 300;
    a.rescuer.e.health = 0;
    a.rescuer.e.alive = false;
    a.comms.talk.detached(a.rescuer);
    a.run(4, 300);
    expect(kinds(a.heard)).toEqual(['saviorDied']);

    const b = squadOf();
    b.patient.downed = false;
    b.comms.talk.rescue('up', b.rescuer, b.patient);
    b.run(6);
    b.heard.length = 0;
    b.w.now = 300;
    b.patient.e.health = 0;
    b.patient.e.alive = false;
    b.comms.talk.detached(b.patient);
    b.run(4, 300);
    expect(kinds(b.heard)).toEqual(['savedDied']);
  });
});

describe('own goals and friendly fire', () => {
  it('his own frag kills him: two witnesses settle the report', () => {
    const { w, events, heard, rescuer: thrower, patient, escort, comms, run } = squadOf();
    patient.downed = false;
    const tag = comms.talk.thrown(thrower, thrower.e.position, 1, false);
    w.now = 1;
    thrower.e.alive = false;
    events.emit('enemy:killed', { enemy: thrower.e, damage: { source: 'frag', type: 'explosive', throwTag: tag } } as never);
    run(12, 1);
    // The friend at his feet may have shouted before the blast ("Watch your throw!"): the report is what follows it.
    expect(kinds(heard).filter(k => k !== 'watchThrow' && k !== 'thenMove')).toEqual(['ownGoalReport', 'ownGoalObject', 'ownGoalInsist']);
    expect(new Set(heard.map(l => l.enemy))).toEqual(new Set([patient.e, escort.e].filter(e => heard.some(l => l.enemy === e))));
  });

  it('his frag kills a friend: "You killed him!" -> the thrower; a frag at a friend\'s feet; a dropped last-stand grenade is no joke', () => {
    const { w, events, heard, rescuer: thrower, patient: victim, comms, run } = squadOf();
    victim.downed = false;
    const spot = victim.e.position.clone();
    const tag = comms.talk.thrown(thrower, spot, 1, false);
    w.now = 1;
    victim.e.alive = false;
    events.emit('enemy:killed', { enemy: victim.e, damage: { source: 'frag', type: 'explosive', throwTag: tag } } as never);
    run(10, 1);
    const said = kinds(heard).filter(k => k !== 'watchThrow' && k !== 'thenMove');
    expect(said).toEqual(['fragKilled', 'fragKilledReply']);
    expect(heard.find(l => l.kind === 'fragKilledReply')!.enemy).toBe(thrower.e);

    const d = squadOf();
    const dropped = d.comms.talk.thrown(d.rescuer, d.rescuer.e.position, 1, false, true);
    d.w.now = 1;
    d.rescuer.e.alive = false;
    d.events.emit('enemy:killed', { enemy: d.rescuer.e, damage: { source: 'frag', type: 'explosive', throwTag: dropped } } as never);
    d.run(10, 1);
    expect(kinds(d.heard)).not.toContain('ownGoalReport');
  });

  it('a friend\'s flash dazes him: "Whose flash was that?" in his dazed voice, then the thrower blames the enemy', () => {
    const roll = vi.spyOn(Math, 'random').mockReturnValue(0.1);
    try {
      const { w, heard, rescuer: thrower, patient: dazed, comms, run } = squadOf();
      dazed.downed = false;
      dazed.injuries.concussedUntil = w.now + 1.5;
      comms.talk.flashed(thrower, dazed);
      run(8);
      // ...and the man he dazed is not done with him (grenade etiquette, 2026-12-04).
      expect(kinds(heard)).toEqual(['whoThrew', 'blameEnemy', 'throwAngry']);
      expect(heard[0]!.enemy).toBe(dazed.e);
      expect(heard[2]!.enemy).toBe(dazed.e);
    } finally {
      roll.mockRestore();
    }
  });

  it('or the thrower owns up ("Sorry! That was me!"), and the dazed man is angry or lets it go', () => {
    for (const [r, want] of [[0.5, ['whoThrew', 'throwSorry', 'throwAngry']], [0.65, ['whoThrew', 'throwSorry']]] as const) {
      const roll = vi.spyOn(Math, 'random').mockReturnValue(r);
      try {
        const { w, heard, rescuer: thrower, patient: dazed, comms, run } = squadOf();
        dazed.downed = false;
        dazed.injuries.concussedUntil = w.now + 1.5;
        comms.talk.flashed(thrower, dazed);
        run(8);
        expect(kinds(heard), String(r)).toEqual(want);
        expect(heard[1]!.enemy).toBe(thrower.e);
      } finally {
        roll.mockRestore();
      }
    }
  });
});

describe('the other conversations', () => {
  it('"Where is he?" is answered with where he really is, as the asker sees him: on the roof, behind him, on the radio when far', () => {
    const { w, heard, squads, soldiers, o, comms, run } = makeWorld();
    const alpha = new OutpostSquad(1, 'Alpha', o);
    const bravo = new OutpostSquad(2, 'Bravo', o);
    squads.push(alpha, bravo);
    const asker = man(alpha, soldiers, 0, 0);
    const other = man(alpha, soldiers, 1, 3);
    // The Stickler asks before the Veteran (t3 is the Stickler): make the asker the one.
    asker.voice = 1;
    other.voice = 0;
    const seer = man(bravo, soldiers, 2, 8);
    man(bravo, soldiers, 3, 10);
    seer.sees = true;
    alpha.knownAt = 0;
    alpha.seenAt = -20;
    // He is up on a roof straight ahead of the asker (who faces +z).
    w.player.position.set(0, 9, 30);
    run(3);
    expect(kinds(heard).slice(0, 2)).toEqual(['whereIsHe', 'hereHeIs']);
    expect(heard[0]!.enemy).toBe(asker.e);
    const answer = RULES[heard[1]!.row!]!;
    expect(answer.criteria.roof).toBe(true);
    expect(heard[1]!.text).toContain("12 o'clock");
    expect(answer.radio).toBe(false);
    // Far apart, the same question goes over the radio, and the answer gives the compass.
    const far = makeWorld();
    const a2 = new OutpostSquad(1, 'Alpha', far.o);
    const b2 = new OutpostSquad(2, 'Bravo', far.o);
    far.squads.push(a2, b2);
    man(a2, far.soldiers, 0, 0);
    const seer2 = man(b2, far.soldiers, 1, 60);
    seer2.sees = true;
    a2.knownAt = 0;
    a2.seenAt = -20;
    far.w.player.position.set(0, 0, -40);
    far.run(4);
    const ans = far.heard.find(l => l.kind === 'hereHeIs')!;
    expect(RULES[ans.row!]!.radio).toBe(true);
    expect(ans.text).toMatch(/north/i);
  });

  it('"Reloading!" three times in a minute brings "Again?" in place of the usual "Covering!"', () => {
    const roll = vi.spyOn(Math, 'random').mockReturnValue(0.1);
    try {
      const { w, heard, rescuer, patient, comms, run } = squadOf();
      patient.downed = false;
      for (const t of [0, 10, 20]) {
        w.now = t;
        comms.say('reloading', rescuer);
        run(6, t);
      }
      const after = kinds(heard).slice(kinds(heard).lastIndexOf('reloading'));
      expect(after).toEqual(['reloading', 'reloadAgain', 'reloadAgainReply']);
      expect(kinds(heard).filter(k => k === 'covering')).toHaveLength(2);
    } finally {
      roll.mockRestore();
    }
  });

  it('anything urgent in the squad cuts a conversation: the helmet check stops at a frag', () => {
    const roll = vi.spyOn(Math, 'random').mockReturnValue(0.1);
    try {
      const { w, heard, rescuer: hit, escort, extra, comms, run } = squadOf();
      hit.injuries.ringingUntil = 2.4;
      comms.say('helmetHeld', hit);
      // The check starts...
      run(4.2, 0);
      expect(kinds(heard)).toContain('youGood');
      roll.mockReturnValue(0.99);
      // ...and a frag goes out before the answer.
      w.now = 4.25;
      comms.say('frag', extra[1]!);
      run(8, 4.3);
      expect(kinds(heard)).not.toContain('hesGood');
      expect(escort).toBeTruthy();
    } finally {
      roll.mockRestore();
    }
  });
});

describe('the limits', () => {
  it('keeps a 10-minute fight under the lines-a-minute caps: conversations under PER_MINUTE, everything under 55', () => {
    const { w, heard, rescuer, patient, escort, extra, comms, events } = squadOf();
    patient.downed = false;
    const men = [rescuer, patient, escort, ...extra];
    const random = mulberry32(5);
    const calls: CommsKind[] = ['contact', 'reloading', 'reloading', 'covering', 'frag', 'flanking', 'moving', 'hit', 'manDown', 'fear', 'helmetHeld', 'revenge', 'breach'];
    const convoKinds = new Set(Object.keys(STEP_REACH));
    const perMinute = new Array(10).fill(0);
    const convoPerMinute = new Array(10).fill(0);
    events.on('comms:line', l => {
      const minute = Math.min(9, Math.floor(w.now / 60));
      perMinute[minute]++;
      if (convoKinds.has(l.kind) && l.kind !== 'rescue') convoPerMinute[minute]++;
    });
    for (let t = 0; t < 600; t += 0.1) {
      w.now = t;
      if (random() < 0.25) {
        const s = men[Math.floor(random() * men.length)]!;
        comms.say(calls[Math.floor(random() * calls.length)]!, s, s === rescuer ? patient : null);
      }
      if (random() < 0.004) comms.talk.thrown(men[0]!, men[1]!.e.position, 1.2, false);
      if (random() < 0.003) comms.talk.flashed(men[2]!, men[3]!);
      if (random() < 0.003) comms.talk.rescue('up', men[0]!, men[1]!);
      comms.update();
    }
    expect(heard.length).toBeGreaterThan(200);
    for (const n of perMinute) expect(n).toBeLessThanOrEqual(55);
    for (const n of convoPerMinute) expect(n).toBeLessThanOrEqual(PER_MINUTE);
    expect(convoPerMinute.reduce((a, b) => a + b, 0)).toBeGreaterThan(5);
  });
});

