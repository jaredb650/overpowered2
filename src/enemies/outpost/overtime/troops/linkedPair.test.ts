import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CharacterInstance, Ctx, DamageInfo, GameEvents } from '../../../../core/contracts';
import { EventBus } from '../../../../core/events';
import { mulberry32 } from '../../../../core/math';
import type { Enemy } from '../../../Enemy';
import { Soldier } from '../../soldier';
import type { CommsLine } from '../../events';
import { composeOvertimeRound } from '../compose';
import { overtimeRound, TROOPS } from '../plan';
import { TroopLedger, isBuilt } from '../troops';
import {
  CLEAN_DISCONNECT_LABEL,
  CLEAN_DISCONNECT_SCORE,
  LINKED_COLLAPSE_SOURCE,
  LINKED_SPLIT_CALLOUTS,
  LinkedPairSystem,
  registerLinkedPairTroop,
  setActiveLinkedPairSystem,
  type LinkedPairHost,
} from './linkedPair';

interface MockChar {
  char: CharacterInstance;
  props: { bone: number; prop: THREE.Object3D; untilReset: boolean }[];
  reset(): void;
}

function makeMockChar(): MockChar {
  const props: { bone: number; prop: THREE.Object3D; untilReset: boolean }[] = [];
  const root = new THREE.Group();
  const char = {
    root,
    attachProp(bone: number, prop: THREE.Object3D, untilReset = false) {
      props.push({ bone, prop, untilReset });
      root.add(prop);
    },
  } as unknown as CharacterInstance;
  return {
    char,
    props,
    reset() {
      for (let i = props.length - 1; i >= 0; i--) {
        if (props[i]!.untilReset) {
          props[i]!.prop.removeFromParent();
          props.splice(i, 1);
        }
      }
    },
  };
}

function makeEnemy(uid: number, x = 0): { enemy: Enemy; mockChar: MockChar } {
  const mockChar = makeMockChar();
  const enemy = {
    uid,
    id: 'trooper',
    alive: true,
    health: 100,
    maxHealth: 100,
    speedMul: 1,
    stagger: 0,
    dummy: false,
    position: new THREE.Vector3(x, 0, 0),
    center: new THREE.Vector3(x, 1.1, 0),
    char: mockChar.char,
  } as unknown as Enemy;
  return { enemy, mockChar };
}

function makeSoldier(enemy: Enemy, squad: object, seat: number, voice = 0): Soldier {
  const s = new Soldier();
  s.e = enemy;
  s.squad = squad as Soldier['squad'];
  s.seat = seat;
  s.voice = voice;
  s.baseSpeed = 1;
  s.morale = 100;
  s.baseMorale = 100;
  s.state = 'steady';
  s.holdout = false;
  s.fate = 'none';
  return s;
}

function makeHarness() {
  const events = new EventBus<GameEvents>();
  const awards: { points: number; reason: string }[] = [];
  const feeds: string[] = [];
  const floats: string[] = [];
  const lines: { at: number; enemy: unknown; speaker: string; text: string; why: string }[] = [];
  const facts: { fact: string; on: boolean }[] = [];
  const troopEvents: { troop: string; id: number; state: string }[] = [];
  const disconnects: { id: number; clean: boolean }[] = [];
  const staggers: { uid: number; at: number; seconds: number }[] = [];
  const kills: { uid: number; source: string }[] = [];

  let clock = 0;

  events.on('comms:line', l => {
    const c = l as CommsLine;
    lines.push({ at: clock, enemy: c.enemy, speaker: c.speaker ?? '', text: c.text, why: c.why ?? '' });
  });
  events.on('overtime:fact', f => facts.push({ fact: f.fact, on: f.on }));
  events.on('overtime:troop', t => troopEvents.push({ troop: t.troop, id: t.id, state: t.state }));
  events.on('overtime:disconnect', d => disconnects.push({ id: d.id, clean: d.clean }));

  const ctx = {
    events,
    progression: {
      award: (points: number, reason: string) => awards.push({ points, reason }),
    },
    hud: {
      feed: (text: string) => feeds.push(text),
      floatText: (_pos: THREE.Vector3, text: string) => floats.push(text),
    },
    audio: { play: vi.fn() },
    fx: { sparks: vi.fn() },
  } as unknown as Ctx;

  const damageInfo = (amount: number, source = 'rifle'): DamageInfo => ({
    amount,
    type: 'bullet',
    point: new THREE.Vector3(),
    dir: new THREE.Vector3(0, 0, 1),
    force: 10,
    source,
  });

  const killEnemy = (e: Enemy, source = 'rifle') => {
    if (!e.alive) return;
    e.alive = false;
    e.health = 0;
    const dmg = damageInfo(200, source);
    kills.push({ uid: e.uid, source });
    events.emit('enemy:killed', {
      enemy: e,
      damage: dmg,
      headshot: false,
      distance: 10,
      playerSpeed: 0,
      playerAirborne: false,
      playerSliding: false,
      playerWallRunning: false,
      sliced: false,
      gibbed: false,
      severedCount: 0,
      explosionId: null,
    });
  };

  const hitEnemy = (e: Enemy, amount = 25, source = 'rifle') => {
    const dmg = damageInfo(amount, source);
    e.health = Math.max(1, e.health - amount);
    events.emit('enemy:hit', {
      enemy: e,
      damage: dmg,
      result: { dealt: amount, killed: false, headshot: false, severed: [], blocked: false },
    });
  };

  const host: LinkedPairHost = {
    stagger(e, seconds) {
      e.stagger = Math.max(e.stagger, seconds);
      staggers.push({ uid: e.uid, at: clock, seconds });
    },
    applyDamage(e, d) {
      killEnemy(e, d.source);
      return { applied: d.amount, killed: true };
    },
  };

  const sys = new LinkedPairSystem(ctx, host, () => 0.1);
  setActiveLinkedPairSystem(sys);

  const step = (seconds: number, dt = 0.02) => {
    let left = seconds;
    while (left > 1e-9) {
      const h = Math.min(dt, left);
      clock += h;
      sys.update(h);
      left -= h;
    }
  };

  return {
    sys,
    ctx,
    events,
    awards,
    feeds,
    floats,
    lines,
    facts,
    troopEvents,
    disconnects,
    staggers,
    kills,
    hitEnemy,
    killEnemy,
    step,
    now: () => clock,
  };
}

afterEach(() => {
  setActiveLinkedPairSystem(null);
  registerLinkedPairTroop();
});

describe('Stage 3D: Linked Pair', () => {
  it('staggers twin B within 0.2 s when twin A is hit, and twin A within 0.2 s when twin B is hit', () => {
    const h = makeHarness();
    const { enemy: a } = makeEnemy(10, -1);
    const { enemy: b } = makeEnemy(11, 1);
    h.sys.linkEnemies(a, b);

    // Hit twin A -> twin B staggers within 0.2 s (`staggerWithin`), A does not ping-pong stagger
    const tHitA = h.now();
    h.hitEnemy(a, 20);
    h.step(TROOPS.linkedPair.numbers.staggerWithin);
    const bStag = h.staggers.find(s => s.uid === b.uid);
    expect(bStag).toBeDefined();
    expect(bStag!.at - tHitA).toBeLessThanOrEqual(TROOPS.linkedPair.numbers.staggerWithin);
    expect(b.stagger).toBeGreaterThan(0);
    expect(h.staggers.filter(s => s.uid === a.uid)).toHaveLength(0);

    // Wait cooldown and test reverse: hit twin B -> twin A staggers within 0.2 s
    h.step(0.5);
    a.stagger = 0;
    const tHitB = h.now();
    h.hitEnemy(b, 20);
    h.step(TROOPS.linkedPair.numbers.staggerWithin);
    const aStag = h.staggers.find(s => s.uid === a.uid);
    expect(aStag).toBeDefined();
    expect(aStag!.at - tHitB).toBeLessThanOrEqual(TROOPS.linkedPair.numbers.staggerWithin);
    expect(a.stagger).toBeGreaterThan(0);
  });

  it('pulses both neck light strips in exact sync while linked, turns red on berserk, and dark on death', () => {
    const h = makeHarness();
    const { enemy: a } = makeEnemy(20, -1);
    const { enemy: b } = makeEnemy(21, 1);
    h.sys.linkEnemies(a, b);

    for (let i = 0; i < 10; i++) {
      h.step(0.08);
      const pa = h.sys.pulseOf(a)!;
      const pb = h.sys.pulseOf(b)!;
      expect(pa.mode).toBe('linked');
      expect(pb.mode).toBe('linked');
      expect(pa.phase).toBeCloseTo(pb.phase, 10);
      expect(pa.intensity).toBeCloseTo(pb.intensity, 10);
    }

    h.killEnemy(a);
    h.step(0.05);
    expect(h.sys.pulseOf(a)!.mode).toBe('dead');
    expect(h.sys.pulseOf(a)!.intensity).toBe(0);
    expect(h.sys.pulseOf(b)!.mode).toBe('berserk');
    expect(h.sys.pulseOf(b)!.intensity).toBeGreaterThan(1);
  });

  it('makes the survivor fearless and 1.4x faster for 10 s on partner death, then automatically collapses them', () => {
    const h = makeHarness();
    const squad = { name: 'Alpha' };
    const { enemy: a } = makeEnemy(30, -1);
    const { enemy: b } = makeEnemy(31, 1);
    const sa = makeSoldier(a, squad, 1, 0);
    const sb = makeSoldier(b, squad, 2, 1);
    h.sys.enlistSoldier(sa);
    h.sys.enlistSoldier(sb);

    expect(h.facts[h.facts.length - 1]).toEqual({ fact: 'twinsUp', on: true });
    expect(sb.holdout).toBe(false);
    expect(b.speedMul).toBe(1);
    expect(sb.baseSpeed).toBe(1);

    // Kill twin A -> twin B goes fearless + 1.4x speed
    h.killEnemy(a);
    expect(sb.holdout).toBe(true);
    expect(b.speedMul).toBeCloseTo(TROOPS.linkedPair.numbers.berserkSpeed, 5);
    expect(sb.baseSpeed).toBeCloseTo(TROOPS.linkedPair.numbers.berserkSpeed, 5);
    expect(h.disconnects).toEqual([{ id: a.uid, clean: false }]);

    // Even if morale is attacked during the 10 s window, survivor stays fearless and steady
    sb.morale = 0;
    sb.state = 'broken';
    sb.fate = 'flee';
    h.step(9.5);
    expect(b.alive).toBe(true);
    expect(sb.holdout).toBe(true);
    expect(sb.morale).toBe(sb.baseMorale);
    expect(sb.state).toBe('steady');
    expect(sb.fate).toBe('none');

    // Cross the 10 s berserk duration -> automatic collapse / death
    h.step(0.6);
    expect(b.alive).toBe(false);
    expect(h.kills.some(k => k.uid === b.uid && k.source === LINKED_COLLAPSE_SOURCE)).toBe(true);
    expect(h.awards).toHaveLength(0); // auto-collapse at 10 s is never a Clean Disconnect
    expect(h.facts[h.facts.length - 1]).toEqual({ fact: 'twinsUp', on: false });
  });

  it('awards CLEAN DISCONNECT when both are killed within 3 s, and does NOT when killed > 3 s apart', () => {
    // Case 1: within 3 s (2.2 s apart) -> CLEAN DISCONNECT
    const hClean = makeHarness();
    const { enemy: a1 } = makeEnemy(40, -1);
    const { enemy: b1 } = makeEnemy(41, 1);
    hClean.sys.linkEnemies(a1, b1);

    hClean.killEnemy(a1);
    hClean.step(2.2);
    hClean.killEnemy(b1);

    expect(hClean.awards).toEqual([{ points: CLEAN_DISCONNECT_SCORE, reason: CLEAN_DISCONNECT_LABEL }]);
    expect(hClean.feeds.some(f => f.includes(CLEAN_DISCONNECT_LABEL))).toBe(true);
    expect(hClean.disconnects.some(d => d.clean === true)).toBe(true);

    // Case 2: > 3 s apart (3.4 s) -> NO CLEAN DISCONNECT
    const hLate = makeHarness();
    const { enemy: a2 } = makeEnemy(42, -1);
    const { enemy: b2 } = makeEnemy(43, 1);
    hLate.sys.linkEnemies(a2, b2);

    hLate.killEnemy(a2);
    hLate.step(3.4);
    hLate.killEnemy(b2);

    expect(hLate.awards).toHaveLength(0);
    expect(hLate.feeds.some(f => f.includes(CLEAN_DISCONNECT_LABEL))).toBe(false);
    expect(hLate.disconnects.some(d => d.clean === true)).toBe(false);
  });

  it('alternates split-sentence callouts across >= 3 speakers while both live, and finishes slowly alone on death', () => {
    const h = makeHarness();
    const { enemy: a } = makeEnemy(50, -1);
    const { enemy: b } = makeEnemy(51, 1);
    const pair = h.sys.linkEnemies(a, b);

    // Trigger split-sentence callout #1 (3 segments: A -> B -> A)
    expect(h.sys.triggerCallout(pair, LINKED_SPLIT_CALLOUTS[0]!)).toBe(true);
    h.step(5);

    const splitLines = h.lines.filter(l => l.why === 'linkedPair:split');
    expect(splitLines.length).toBeGreaterThanOrEqual(TROOPS.linkedPair.numbers.splitTurnsMin);
    for (let i = 1; i < splitLines.length; i++) {
      expect(splitLines[i]!.enemy).not.toBe(splitLines[i - 1]!.enemy);
    }
    const splitGaps = splitLines.slice(1).map((l, i) => l.at - splitLines[i]!.at);
    const avgSplitGap = splitGaps.reduce((s, x) => s + x, 0) / splitGaps.length;

    // Now start a 4-segment sentence and kill twin A after segment 0 -> twin B finishes remaining segments slowly alone
    h.lines.length = 0;
    expect(h.sys.triggerCallout(pair, LINKED_SPLIT_CALLOUTS[1]!)).toBe(true);
    expect(h.lines).toHaveLength(1);
    const firstSpeaker = h.lines[0]!.enemy as Enemy;
    const survivor = firstSpeaker === a ? b : a;
    h.killEnemy(firstSpeaker);
    h.step(8);

    const soloLines = h.lines.filter(l => l.why === 'linkedPair:soloFinish');
    expect(soloLines.length).toBeGreaterThanOrEqual(2);
    for (const l of soloLines) expect(l.enemy).toBe(survivor);
    const soloGap = soloLines[1]!.at - soloLines[0]!.at;
    expect(soloGap).toBeGreaterThan(avgSplitGap);
  });

  it('leaves rounds 1-10 untouched, seats pairs from round 16+ under caps, and stays clean across pool reuse', () => {
    expect(isBuilt('linkedPair')).toBe(true);

    // Overtime rounds 11-15 never open linkedPair (and rounds 1-10 never run OvertimeLoop)
    for (const roundNum of [11, 12, 13, 14, 15]) {
      const r = overtimeRound(roundNum);
      expect(r.troops.some(t => t.troop === 'linkedPair')).toBe(false);
    }

    // Round 16 opens linkedPair (1 alive), round 20 allows 2 alive
    const r16 = overtimeRound(16);
    const open16 = r16.troops.find(t => t.troop === 'linkedPair');
    expect(open16?.alive).toBe(1);
    const r20 = overtimeRound(20);
    const open20 = r20.troops.find(t => t.troop === 'linkedPair');
    expect(open20?.alive).toBe(2);

    const ledger = new TroopLedger();
    ledger.begin(r16);
    const wave16 = composeOvertimeRound(r16, { roll: mulberry32(16), seat: sq => ledger.seat(sq) });
    const seated16 = wave16.squads.filter(s => s.troop === 'linkedPair');
    expect(seated16.length).toBe(1);
    expect(seated16[0]!.seats.filter(s => s === 'troop')).toHaveLength(2);

    // Pool reuse safety: props attach with untilReset=true and recycled Enemy objects with new uids do not trigger old links
    const h = makeHarness();
    const { enemy: a, mockChar: charA } = makeEnemy(60, -1);
    const { enemy: b, mockChar: charB } = makeEnemy(61, 1);
    h.sys.linkEnemies(a, b);
    expect(charA.props.length).toBe(3);
    expect(charA.props.every(p => p.untilReset)).toBe(true);
    expect(charB.props.length).toBe(3);
    expect(charB.props.every(p => p.untilReset)).toBe(true);

    // Kill both, recycle both bodies with fresh uids & Character.reset()
    h.killEnemy(a);
    h.killEnemy(b);
    h.step(0.1);
    charA.reset();
    charB.reset();
    expect(charA.props).toHaveLength(0);
    expect(charB.props).toHaveLength(0);

    a.uid = 600;
    a.alive = true;
    a.health = 100;
    a.stagger = 0;
    b.uid = 601;
    b.alive = true;
    b.health = 100;
    b.stagger = 0;

    h.staggers.length = 0;
    h.awards.length = 0;
    h.hitEnemy(a, 20);
    h.step(0.5);
    expect(h.staggers).toHaveLength(0);
    expect(h.sys.pairOf(a)).toBeNull();
    expect(h.sys.pairOf(b)).toBeNull();
  });

  it('ships complete Stage 3W dialogue staging file covering all three talk layers', () => {
    const raw = JSON.parse(readFileSync('tools/voice/ot-3d-linked-lines.json', 'utf8')) as {
      splitCallouts: { segments: { speaker: string; text: string }[]; soloFinish: string }[];
      squadAbout: { text: string }[];
      netExchanges: { turns: { speaker: string; text: string }[] }[];
      cutOffLines: { text: string }[];
    };
    expect(raw.splitCallouts.length).toBeGreaterThanOrEqual(12);
    for (const c of raw.splitCallouts) {
      expect(c.segments.length).toBeGreaterThanOrEqual(3);
      for (let i = 1; i < c.segments.length; i++) {
        expect(c.segments[i]!.speaker).not.toBe(c.segments[i - 1]!.speaker);
      }
      expect(c.soloFinish.length).toBeGreaterThan(3);
    }
    expect(raw.squadAbout.length).toBeGreaterThanOrEqual(8);
    expect(raw.netExchanges.length).toBeGreaterThanOrEqual(4);
    expect(raw.cutOffLines.length).toBeGreaterThanOrEqual(1);
  });
});
