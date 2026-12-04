import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { BOUNTY } from '../../../../contracts/defense/data';
import { Capture, type Wallet } from '../../capture';
import { captureBountyOf } from '../../airlift';
import type { Outpost } from '../../index';
import { brokenBar, effectiveMoraleState, moraleState, officerCollapseMorale, shakenBar } from '../../morale';
import { RANKS, type Rank } from '../../rank';
import { Soldier } from '../../soldier';
import { composeOvertimeRound } from '../compose';
import { overtimeRound, TROOPS } from '../plan';
import { builderOf, isBuilt, TroopLedger } from '../troops';
import {
  AURA_RADIUS,
  bindMoraleOfficerManager,
  CAPTURE_BOUNTY,
  MoraleOfficerManager,
  registerMoraleOfficer,
  SHAKEN_WITHIN,
  SPEAKS_EVERY,
} from './moraleOfficer';

interface EmittedEvent {
  type: string;
  payload: unknown;
}

interface MockHarness {
  outpost: Outpost;
  manager: MoraleOfficerManager;
  soldiers: Soldier[];
  events: EmittedEvent[];
  relayed: { text: string; speaker: string | null; enemyUid: number | null; at: number }[];
  collapsed: { uid: number; fate: 'surrender' | 'flee' }[];
  setNow(t: number): void;
  setDread(v: number): void;
  addSoldier(opts: { uid: number; x: number; z?: number; morale?: number; rank?: Rank; squadName?: string }): Soldier;
  tickMorale(): void;
}

function makeHarness(): MockHarness {
  let now = 0;
  let dread = 0;
  const soldiers: Soldier[] = [];
  const events: EmittedEvent[] = [];
  const relayed: { text: string; speaker: string | null; enemyUid: number | null; at: number }[] = [];
  const collapsed: { uid: number; fate: 'surrender' | 'flee' }[] = [];

  const mockOutpost = {
    soldiers,
    dread: {
      get value() { return dread; },
    },
    w: {
      get now() { return now; },
      ctx: {
        events: {
          emit(type: string, payload: unknown) {
            events.push({ type, payload });
          },
        },
      },
    },
    comms: {
      relay(text: string, s: Soldier | null, who: string | null) {
        relayed.push({ text, speaker: who, enemyUid: s?.e.uid ?? null, at: now });
        events.push({ type: 'comms:line', payload: { text, speaker: who, enemy: s?.e ?? null } });
      },
    },
    captives: {
      fateOf(): 'surrender' | 'flee' {
        return 'flee';
      },
    },
    playerDistance(): number {
      return 12;
    },
    collapse(s: Soldier, fate: 'surrender' | 'flee') {
      if (!s.fighting || s.holdout || manager.isProtected(s)) return;
      s.fate = fate;
      if (fate === 'surrender') s.surrendered = true;
      collapsed.push({ uid: s.e.uid, fate });
      events.push({ type: 'enemy:broken', payload: { enemy: s.e, fate } });
    },
  } as unknown as Outpost;

  const manager = new MoraleOfficerManager(mockOutpost);
  (mockOutpost as unknown as { moraleOfficers: MoraleOfficerManager }).moraleOfficers = manager;

  const addSoldier: MockHarness['addSoldier'] = ({ uid, x, z = 0, morale = 100, rank = 'regular', squadName = 'Alpha' }) => {
    const s = new Soldier();
    s.e = {
      uid,
      alive: true,
      health: 100,
      maxHealth: 100,
      position: new THREE.Vector3(x, 0, z),
      center: new THREE.Vector3(x, 1, z),
      char: undefined,
    } as unknown as Soldier['e'];
    s.squad = { name: squadName } as unknown as Soldier['squad'];
    s.rank = rank;
    s.rankDef = RANKS[rank];
    s.morale = morale;
    s.baseMorale = Math.max(100, morale);
    s.state = moraleState(morale, dread);
    soldiers.push(s);
    return s;
  };

  const tickMorale = () => {
    for (const s of soldiers) {
      if (!s.e.alive || !s.fighting) continue;
      s.state = manager.moraleStateOf(s, dread);
      // Mirror Prisoners.judge guard: protected soldiers never surrender.
      if (!manager.isProtected(s) && s.state !== 'steady' && s.morale <= brokenBar(dread)) {
        mockOutpost.collapse(s, 'flee');
      }
      if (s.state === 'broken' && s.fighting) {
        mockOutpost.collapse(s, 'flee');
      }
    }
  };

  return {
    outpost: mockOutpost,
    manager,
    soldiers,
    events,
    relayed,
    collapsed,
    setNow(t: number) { now = t; },
    setDread(v: number) { dread = v; },
    addSoldier,
    tickMorale,
  };
}

afterEach(() => {
  bindMoraleOfficerManager(null);
  registerMoraleOfficer();
});

describe('Stage 3B — Morale Officer', () => {
  it('registers with Overtime troops and seats from round 11+ (1 alive, 2 from round 20)', () => {
    expect(isBuilt('moraleOfficer')).toBe(true);
    expect(builderOf('moraleOfficer')).toBeDefined();
    expect(TROOPS.moraleOfficer.from).toBe(11);
    expect(AURA_RADIUS).toBe(14);
    expect(SHAKEN_WITHIN).toBe(1);
    expect(SPEAKS_EVERY).toBe(8);
    expect(CAPTURE_BOUNTY).toBe(900);

    const ledger11 = new TroopLedger();
    const r11 = overtimeRound(11);
    ledger11.begin(r11);
    const w11 = composeOvertimeRound(r11, { seat: sq => ledger11.seat(sq) });
    const seated11 = w11.squads.filter(s => s.troop === 'moraleOfficer').length;
    expect(seated11).toBe(1);

    const ledger20 = new TroopLedger();
    const r20 = overtimeRound(20);
    ledger20.begin(r20);
    const w20 = composeOvertimeRound(r20, { seat: sq => ledger20.seat(sq) });
    const seated20 = w20.squads.filter(s => s.troop === 'moraleOfficer').length;
    expect(seated20).toBeLessThanOrEqual(2);
    expect(seated20).toBeGreaterThanOrEqual(1);
  });

  it('50-trial anti-break proof: 0 breaks or surrenders inside 14 m while officer lives; outside 14 m breaks normally', () => {
    let insideBreaks = 0;
    let insideSurrenders = 0;
    let outsideBreaks = 0;

    for (let trial = 0; trial < 50; trial++) {
      const h = makeHarness();
      h.setDread(100); // maximum dread
      const officer = h.addSoldier({ uid: 1, x: 0, z: 0, morale: 100 });
      // Distribute inside-aura soldiers across 0..14 m (including boundary at 14.0 m)
      const distInside = (trial / 49) * AURA_RADIUS;
      const inside = h.addSoldier({ uid: 2, x: distInside, z: 0, morale: -25 });
      // Soldier just outside 14 m (14.5..24 m)
      const distOutside = AURA_RADIUS + 0.5 + (trial % 10);
      const outside = h.addSoldier({ uid: 3, x: distOutside, z: 0, morale: -25 });

      h.manager.enlist(officer);
      h.manager.update(0.25, 0.25);
      h.tickMorale();

      // Also attempt explicit forced surrender and flee collapse on the protected soldier
      h.outpost.collapse(inside, 'surrender');
      h.outpost.collapse(inside, 'flee');

      if (inside.state === 'broken' || inside.fate === 'flee') insideBreaks++;
      if (inside.surrendered || inside.fate === 'surrender') insideSurrenders++;
      if (outside.state === 'broken' || outside.fate !== 'none') outsideBreaks++;
    }

    expect(insideBreaks).toBe(0);
    expect(insideSurrenders).toBe(0);
    expect(outsideBreaks).toBe(50);
  });

  it('death collapse proof: killing officer drops every man inside 14 m to shaken or worse within 1 s', () => {
    const h = makeHarness();
    h.setDread(10);
    const officer = h.addSoldier({ uid: 10, x: 0, z: 0, morale: 100 });
    const steadyClose = h.addSoldier({ uid: 11, x: 5, z: 0, morale: 100 });
    const edgeClose = h.addSoldier({ uid: 12, x: 13.9, z: 0, morale: 85 });
    const heldPanicked = h.addSoldier({ uid: 13, x: 8, z: 0, morale: 5 });
    const farAway = h.addSoldier({ uid: 14, x: 22, z: 0, morale: 100 });

    h.manager.enlist(officer);
    h.setNow(0.25);
    h.manager.update(0.25, 0.25);
    h.tickMorale();

    // Before death: steadyClose & edgeClose are steady, heldPanicked is clamped to panicked (not broken)
    expect(steadyClose.state).toBe('steady');
    expect(edgeClose.state).toBe('steady');
    expect(heldPanicked.state).toBe('panicked');
    expect(heldPanicked.fate).toBe('none');
    expect(h.events.some(e => e.type === 'overtime:fact' && (e.payload as { fact: string; on: boolean }).fact === 'officerUp' && (e.payload as { on: boolean }).on === true)).toBe(true);

    // Kill the officer at t = 10.0 s
    const killAt = 10.0;
    h.setNow(killAt);
    officer.e.alive = false;
    h.manager.onKilled(officer, killAt);

    // Within <= 1 s (immediately at killAt), every man who was inside 14 m is shaken or worse
    expect(['shaken', 'panicked', 'broken']).toContain(steadyClose.state);
    expect(steadyClose.morale).toBeLessThanOrEqual(shakenBar(10));
    expect(['shaken', 'panicked', 'broken']).toContain(edgeClose.state);
    expect(edgeClose.morale).toBeLessThanOrEqual(shakenBar(10));
    // Man who was being propped up at low morale folds immediately
    expect(heldPanicked.state).toBe('broken');
    expect(heldPanicked.fate).not.toBe('none');
    // Man outside 14 m is unaffected by the officer's collapse
    expect(farAway.state).toBe('steady');
    expect(farAway.morale).toBe(100);

    // Fact officerUp clears and overtime:troop dead event fires
    expect(h.events.some(e => e.type === 'overtime:fact' && (e.payload as { fact: string; on: boolean }).fact === 'officerUp' && (e.payload as { on: boolean }).on === false)).toBe(true);
    expect(h.events.some(e => e.type === 'overtime:troop' && (e.payload as { troop: string; id: number; state: string }).troop === 'moraleOfficer' && (e.payload as { state: string }).state === 'dead')).toBe(true);
  });

  it('capture collapse & payout proof: capturing officer collapses leaners and pays 900 credits', () => {
    const h = makeHarness();
    const officer = h.addSoldier({ uid: 20, x: 0, z: 0, morale: 100, rank: 'regular' });
    const leaning = h.addSoldier({ uid: 21, x: 6, z: 0, morale: 95 });
    const plain = h.addSoldier({ uid: 22, x: 30, z: 0, morale: 95, rank: 'regular' });

    h.manager.enlist(officer);
    h.manager.update(0.25, 0.25);

    expect(officer.bounty).toBe(900);
    expect(captureBountyOf(officer)).toBe(900);
    expect(captureBountyOf(plain)).toBe(BOUNTY.regular);

    // Run real Capture.secure against a wallet
    let balance = 0;
    const wallet: Wallet = {
      earn(amount: number) { balance += amount; },
    };
    const capture = new Capture(officer);
    capture.step(2);
    capture.drone = true;
    expect(capture.hook()).toBe(true);
    const paid = capture.secure(wallet, captureBountyOf(officer));
    expect(paid).toBe(900);
    expect(balance).toBe(900);

    // Securing triggers collapse on leaners and emits captured lifecycle event
    h.setNow(12);
    h.manager.onCaptured(officer, 12);
    expect(['shaken', 'panicked', 'broken']).toContain(leaning.state);
    expect(h.events.some(e => e.type === 'overtime:troop' && (e.payload as { troop: string; id: number; state: string }).id === 20 && (e.payload as { state: string }).state === 'captured')).toBe(true);
  });

  it('second living Morale Officer keeps leaners protected when the first falls', () => {
    const h = makeHarness();
    const off1 = h.addSoldier({ uid: 30, x: 0, z: 0, morale: 100 });
    const off2 = h.addSoldier({ uid: 31, x: 4, z: 0, morale: 100 });
    const trooper = h.addSoldier({ uid: 32, x: 2, z: 0, morale: 90 });

    h.manager.enlist(off1);
    h.manager.enlist(off2);
    h.manager.update(0.25, 0.25);

    off1.e.alive = false;
    h.manager.onKilled(off1, 5);
    expect(h.manager.activeCount).toBe(1);
    expect(trooper.state).toBe('steady');

    off2.e.alive = false;
    h.manager.onKilled(off2, 6);
    expect(h.manager.activeCount).toBe(0);
    expect(['shaken', 'panicked', 'broken']).toContain(trooper.state);
  });

  it('speech cadence proof: speaks regulations at least once every 8 s over a simulated 60 s run, and cuts off on death', () => {
    const h = makeHarness();
    const officer = h.addSoldier({ uid: 40, x: 0, z: 0, morale: 100 });
    h.manager.enlist(officer);

    const dt = 0.25;
    for (let t = dt; t <= 60.0 + 1e-6; t += dt) {
      h.setNow(t);
      h.manager.update(dt, t);
    }

    const times = h.manager.speeches.map(s => s.at);
    expect(times.length).toBeGreaterThanOrEqual(8);
    // First speech within 8 s
    expect(times[0]!).toBeLessThanOrEqual(SPEAKS_EVERY);
    // Every consecutive gap <= 8 s
    for (let i = 1; i < times.length; i++) {
      expect(times[i]! - times[i - 1]!).toBeLessThanOrEqual(SPEAKS_EVERY + 0.001);
    }
    // Tail gap from last speech to 60 s <= 8 s
    expect(60 - times[times.length - 1]!).toBeLessThanOrEqual(SPEAKS_EVERY + 0.001);
    // Visible speech bubble / comms relay emitted for every speech with enemy attached
    expect(h.relayed.length).toBe(times.length);
    expect(h.relayed.every(r => r.enemyUid === 40 && r.text.length > 0)).toBe(true);

    // Killing mid-regulation emits comms:cut
    const lastAt = times[times.length - 1]!;
    h.setNow(lastAt + 0.5);
    officer.e.alive = false;
    h.manager.onKilled(officer, lastAt + 0.5);
    expect(h.events.some(e => e.type === 'comms:cut')).toBe(true);
  });

  it('rounds 1–10 invariance: morale behavior is completely unchanged when no Morale Officer is present', () => {
    const h = makeHarness();
    for (let dread = 0; dread <= 100; dread += 20) {
      h.setDread(dread);
      for (let m = 0; m <= 100; m += 5) {
        expect(effectiveMoraleState(m, dread, false)).toBe(moraleState(m, dread));
        const s = h.addSoldier({ uid: 1000 + dread * 10 + m, x: 0, z: 0, morale: m });
        expect(h.manager.isProtected(s)).toBe(false);
        expect(h.manager.moraleStateOf(s, dread)).toBe(moraleState(m, dread));
      }
    }
    // Verify pure collapse formula always produces shaken or worse
    for (let dread = 0; dread <= 100; dread += 25) {
      for (const m of [100, 80, 60, 40, 20, 5]) {
        const after = officerCollapseMorale(m, dread);
        expect(['shaken', 'panicked', 'broken']).toContain(moraleState(after, dread));
      }
    }
  });

  it('dialogue bank tools/voice/ot-3b-morale-lines.json satisfies all 3 talk layer counts', () => {
    const raw = readFileSync(resolve(process.cwd(), 'tools/voice/ot-3b-morale-lines.json'), 'utf8');
    const data = JSON.parse(raw) as {
      rows: { layer: string; cuttable?: boolean; exchange_id?: string; text: string }[];
    };
    const ownRegs = data.rows.filter(r => r.layer === 'own_regulation' || r.layer === 'own_regulation_cutoff');
    const cutoffs = data.rows.filter(r => r.cuttable === true || r.layer === 'own_regulation_cutoff');
    const squadLines = data.rows.filter(r => r.layer === 'squad_about_him');
    const exchanges = new Set(data.rows.filter(r => r.layer === 'exchange' && r.exchange_id).map(r => r.exchange_id));

    expect(ownRegs.length).toBeGreaterThanOrEqual(25);
    expect(cutoffs.length).toBeGreaterThanOrEqual(1);
    expect(squadLines.length).toBeGreaterThanOrEqual(8);
    expect(exchanges.size).toBeGreaterThanOrEqual(4);
    expect(data.rows.length).toBeGreaterThanOrEqual(40);
  });
});
