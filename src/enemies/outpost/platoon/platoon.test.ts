import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { EventBus } from '../../../core/events';
import type { Ctx, DamageInfo, GameEvents, PhysicsSystem, RayHit } from '../../../core/contracts';
import type { World } from '../../../world/World';
import { Enemy } from '../../Enemy';
import { CoverMap } from '../cover';
import { Outpost } from '../index';
import { TACTICS, type ChatterFact } from '../overtime/plan';
import { enlist, Soldier } from '../soldier';
import { OutpostSquad, type Door } from '../squad';
import { deduplicateDoors, HabitTracker, ORDER_LEAD_S, OrderBook, PlatoonController, RoomGraph } from './index';
import { HOLD_S } from './orders';

function makeDoor(x: number, z: number, dx = 1, dz = 0, w = 1.6): Door {
  return { x, z, dx, dz, w };
}

function makePhysics(alwaysClear = true): PhysicsSystem {
  return {
    raycastInto: (_o: THREE.Vector3, _d: THREE.Vector3, _m: number, _mask: number, _out: RayHit) => !alwaysClear,
  } as unknown as PhysicsSystem;
}

function makeWorldStub(): World {
  const zones = [
    { id: 'roomA', name: 'Office Room', bounds: new THREE.Box3(new THREE.Vector3(-5, 0, -5), new THREE.Vector3(5, 1.8, 5)) },
    { id: 'hall', name: 'Main Hall', bounds: new THREE.Box3(new THREE.Vector3(5, 0, -10), new THREE.Vector3(18, 1.8, 10)) },
    { id: 'ring-yard', name: 'Yard', bounds: new THREE.Box3(new THREE.Vector3(-25, 0, -25), new THREE.Vector3(-5, 1.8, 25)) },
  ];
  return {
    zones,
    nav: {
      nearest: (p: THREE.Vector3, _r: number, out: THREE.Vector3) => {
        out.copy(p);
        return true;
      },
    },
  } as unknown as World;
}

function makeSoldier(uid: number, x: number, z: number, squad: OutpostSquad, role: Soldier['role'] = 'rifle'): Soldier {
  const e = new Enemy();
  e.uid = uid;
  e.id = 'trooper';
  e.alive = true;
  e.health = e.maxHealth = 100;
  e.position.set(x, 0, z);
  e.center.set(x, 1, z);
  const s = new Soldier();
  s.e = e;
  s.role = role;
  s.rank = 'regular';
  s.morale = s.baseMorale = 100;
  enlist(e, s);
  squad.join(s);
  return s;
}

describe('RoomGraph & deduplicateDoors', () => {
  it('deduplicates co-located doors within 1.2 m while keeping distinct doorways', () => {
    const doors = [
      makeDoor(5, 0),
      makeDoor(5.4, 0.3), // duplicate within 1.2 m
      makeDoor(-5, 0),
      makeDoor(0, 5, 0, 1),
    ];
    const deduped = deduplicateDoors(doors);
    expect(deduped).toHaveLength(3);
    expect(deduped.map(d => d.index)).toEqual([0, 2, 3]);
  });

  it('precomputes indoor rooms, outdoor zones, outward exit normals, and room lookups', () => {
    const graph = new RoomGraph();
    const physics = makePhysics(true);
    const cover = new CoverMap(physics);
    const doors = [makeDoor(5, 0, 1, 0), makeDoor(-5, 0, 1, 0)];
    graph.build(makeWorldStub(), doors, cover, physics);

    expect(graph.built).toBe(true);
    const rA = graph.roomAt(new THREE.Vector3(0, 0.5, 0));
    expect(rA?.id).toBe('roomA');
    expect(rA?.isIndoorRoom).toBe(true);
    expect(rA?.exits).toHaveLength(2);

    // Outward normals must point away from roomA center (0, 0)
    const eastExit = rA!.exits.find(ex => ex.door.x > 0)!;
    const westExit = rA!.exits.find(ex => ex.door.x < 0)!;
    expect(eastExit.outX).toBeGreaterThan(0.5);
    expect(westExit.outX).toBeLessThan(-0.5);
    expect(graph.exitFor('roomA', eastExit.index)).toBe(eastExit);

    const yard = graph.roomAt(new THREE.Vector3(-15, 0.5, 0));
    expect(yard?.id).toBe('ring-yard');
    expect(yard?.isIndoorRoom).toBe(false);
    expect(yard?.exits).toHaveLength(0);
  });
});

describe('HabitTracker', () => {
  const dmg = (over: Partial<DamageInfo>): DamageInfo => ({
    amount: 30,
    type: 'bullet',
    point: new THREE.Vector3(),
    dir: new THREE.Vector3(0, 0, 1),
    force: 0,
    source: 'autocannon',
    ...over,
  });

  it('emits wallShooting immediately on the 3rd throughWall hit within 60 s', () => {
    const facts: Array<{ fact: ChatterFact; on: boolean }> = [];
    const emitter = { emitFact: (fact: ChatterFact, on: boolean) => facts.push({ fact, on }) };
    const tracker = new HabitTracker();

    tracker.onDamage(dmg({ throughWall: true }), 18, 10, emitter);
    tracker.onDamage(dmg({ throughWall: true }), 18, 25, emitter);
    expect(tracker.has('wallShooting')).toBe(false);
    expect(facts).toHaveLength(0);

    // 3rd hit within 60 s triggers immediately
    tracker.onDamage(dmg({ throughWall: true }), 18, 40, emitter);
    expect(tracker.has('wallShooting')).toBe(true);
    expect(tracker.wallShiftAt).toBe(40);
    expect(facts).toEqual([{ fact: 'wallShooting', on: true }]);
  });

  it('ignores stale throughWall hits older than TACTICS.wallWindow (60 s)', () => {
    const facts: Array<{ fact: ChatterFact; on: boolean }> = [];
    const emitter = { emitFact: (fact: ChatterFact, on: boolean) => facts.push({ fact, on }) };
    const tracker = new HabitTracker();

    tracker.onDamage(dmg({ throughWall: true }), 18, 1, emitter);
    tracker.onDamage(dmg({ throughWall: true }), 18, 2, emitter);
    // 70 s later the first two hits are outside the 60 s window
    tracker.onDamage(dmg({ throughWall: true }), 18, 75, emitter);
    expect(tracker.has('wallShooting')).toBe(false);
  });

  it('detects swordRush, flamethrower, sonar shift window, camping, and long/close range', () => {
    const facts: Array<{ fact: ChatterFact; on: boolean }> = [];
    const emitter = { emitFact: (fact: ChatterFact, on: boolean) => facts.push({ fact, on }) };
    const tracker = new HabitTracker();

    tracker.onDamage(dmg({ type: 'slash', source: 'sword' }), 2.5, 5, emitter);
    expect(tracker.has('swordRush')).toBe(true);
    expect(facts.some(f => f.fact === 'swordRush' && f.on)).toBe(true);

    tracker.onDamage(dmg({ type: 'fire', source: 'kiln' }), 8, 6, emitter);
    expect(tracker.has('flamethrower')).toBe(true);
    expect(facts.some(f => f.fact === 'playerFlamer' && f.on)).toBe(true);

    tracker.onSonarPing(new THREE.Vector3(1, 0, 2), 10, emitter);
    expect(tracker.has('sonar')).toBe(true);
    expect(tracker.sonarShiftActive(12)).toBe(true);
    expect(tracker.sonarShiftActive(10 + TACTICS.sonarShiftWithin + 0.5)).toBe(false);

    const graph = new RoomGraph();
    graph.build(makeWorldStub(), [makeDoor(5, 0)], new CoverMap(makePhysics(true)), makePhysics(true));
    const room = graph.roomAt(new THREE.Vector3(0, 0.5, 0));
    tracker.tick(20, new THREE.Vector3(0, 0, 0), room, graph, 8, 0.2, 'harrow', false, true, emitter);
    expect(tracker.has('camping')).toBe(true);
    expect(facts.some(f => f.fact === 'campSpot' && f.on)).toBe(true);
  });
});

describe('OrderBook', () => {
  it('enforces the 1.0 s order lead time before activating and validates named places honestly', () => {
    const events = new EventBus<GameEvents>();
    const emitted: Array<{ squad: string; task: string; place?: string | null; by: string }> = [];
    events.on('overtime:order', ev => emitted.push(ev));

    const ctx = { events } as unknown as Ctx;
    const graph = new RoomGraph();
    graph.build(makeWorldStub(), [makeDoor(5, 0)], new CoverMap(makePhysics(true)), makePhysics(true));

    const fakeOutpost = { w: { now: 10 }, cover: new CoverMap(makePhysics(true)) } as unknown as Outpost;
    const squad = new OutpostSquad(1, 'Alpha', fakeOutpost);
    makeSoldier(101, 10, 0, squad);
    makeSoldier(102, 11, 0, squad);

    const book = new OrderBook();
    const ok = book.issue(
      {
        squad,
        task: 'block',
        scheme: 'herd',
        anchor: new THREE.Vector3(11.5, 0, 0),
        place: 'Main Hall',
        exitIndex: 0,
        roomId: 'roomA',
      },
      'leader',
      10,
      graph,
      ctx,
    );

    expect(ok).toBe(true);
    const ord = book.get(squad.id);
    expect(ord).not.toBeNull();
    expect(ord!.movesAt).toBeGreaterThanOrEqual(10 + ORDER_LEAD_S);
    expect(emitted).toHaveLength(1);
    expect(emitted[0]!.by).toBe('leader');
    expect(emitted[0]!.place).toBe('Main Hall');

    // Must NOT activate before movesAt (1.0 s lead)
    expect(book.activeFor(squad.id, 10.5)).toBeNull();
    expect(book.activeFor(squad.id, 10.99)).toBeNull();
    expect(book.activeFor(squad.id, 10 + ORDER_LEAD_S)).toBe(ord);

    // An order stands: the same squad is not given another of the same kind two seconds later...
    const again = { squad, task: 'block', scheme: 'herd', anchor: new THREE.Vector3(60, 0, 60), place: 'Yard', exitIndex: 1, roomId: 'roomA' } as const;
    expect(book.issue(again, 'leader', 12, graph, ctx)).toBe(false);
    expect(book.get(squad.id)).toBe(ord);
    // ...unless he is somewhere else by now.
    expect(book.isRedundant({ ...again, roomId: 'roomB' }, 12)).toBe(false);

    // Distant/unrelated place name must NEVER be announced dishonestly (replaced by honest anchor zone or null)
    const ok2 = book.issue(
      {
        squad,
        task: 'block',
        scheme: 'herd',
        anchor: new THREE.Vector3(60, 0, 60),
        place: 'Yard',
        exitIndex: 1,
        roomId: 'roomA',
      },
      'leader',
      10 + HOLD_S,
      graph,
      ctx,
    );
    expect(ok2).toBe(true);
    const ord2 = book.get(squad.id);
    expect(ord2!.place).toBeNull();
    expect(emitted[1]!.place).toBeNull();
  });
});

describe('PlatoonController — Overtime gating, leader succession, and < 0.3 ms think budget', () => {
  function buildHarness(overtimeActive: boolean) {
    const events = new EventBus<GameEvents>();
    const orders: Array<{ at: number; by: string; squad: string; task: string }> = [];
    const facts: Array<{ at: number; fact: ChatterFact; on: boolean }> = [];
    const schemes: Array<{ at: number; scheme: string; on: boolean }> = [];

    const world = makeWorldStub();
    const physics = makePhysics(true);
    const cover = new CoverMap(physics);
    const doors = [makeDoor(5, 0, 1, 0), makeDoor(-5, 0, 1, 0)];

    const playerPos = new THREE.Vector3(0, 0, 0);
    const w = {
      now: 0,
      player: {
        position: playerPos,
        eye: new THREE.Vector3(0, 1.6, 0),
        forward: new THREE.Vector3(1, 0, 0),
      },
      ctx: {
        events,
        world,
        physics,
        weapons: { current: 'harrow' },
      },
    };

    events.on('overtime:order', ev => orders.push({ at: w.now, by: ev.by, squad: ev.squad, task: ev.task }));
    events.on('overtime:fact', ev => facts.push({ at: w.now, fact: ev.fact, on: ev.on }));
    events.on('overtime:scheme', ev => schemes.push({ at: w.now, scheme: ev.scheme, on: ev.on }));

    const soldiers: Soldier[] = [];
    const squads: OutpostSquad[] = [];
    const o = Object.create(Outpost.prototype) as Outpost & Record<string, unknown>;
    Object.assign(o, {
      w,
      cover,
      doors,
      soldiers,
      squads,
      stealthMode: false,
      waves: { overtime: overtimeActive, wave: overtimeActive ? 11 : 10 },
      intel: { at: 0, position: playerPos.clone() },
      hoses: { n: 0 },
      smoke: vi.fn(),
    });
    Object.defineProperty(o, 'track', { value: { speed: 1.5 }, configurable: true });
    Object.defineProperty(o, 'stillFor', { value: 0, configurable: true });
    const platoon = new PlatoonController(o);
    (o as unknown as { platoon: PlatoonController }).platoon = platoon;
    platoon.buildMap();

    const alpha = new OutpostSquad(1, 'Alpha', o);
    const bravo = new OutpostSquad(2, 'Bravo', o);
    squads.push(alpha, bravo);

    const a1 = makeSoldier(1, 8, 0, alpha, 'rifle');
    const a2 = makeSoldier(2, 9, 1, alpha, 'rifle');
    const a3 = makeSoldier(3, 9, -1, alpha, 'rifle');
    alpha.leader = a1;
    const b1 = makeSoldier(4, -8, 0, bravo, 'rifle');
    const b2 = makeSoldier(5, -9, 1, bravo, 'rifle');
    const b3 = makeSoldier(6, -9, -1, bravo, 'rifle');
    bravo.leader = b1;
    soldiers.push(a1, a2, a3, b1, b2, b3);

    return { o, w, platoon, alpha, bravo, a1, a2, b1, orders, facts, schemes };
  }

  it('stays completely inactive during Rounds 1–10 (overtimeActive = false)', () => {
    const h = buildHarness(false);
    for (let t = 0; t <= 12; t += 0.5) {
      h.w.now = t;
      h.platoon.update();
    }
    expect(h.platoon.ticks).toBe(0);
    expect(h.platoon.leader).toBeNull();
    expect(h.orders).toHaveLength(0);
    expect(h.facts).toHaveLength(0);
    expect(h.schemes).toHaveLength(0);
  });

  it('assigns leader + radioman, enforces 20 s silence on leader death, then promotes sergeant under 0.3 ms/tick', () => {
    const h = buildHarness(true);

    // Tick at t = 0..4 s: platoon leader issues orders
    for (let t = 0; t <= 4; t += 0.5) {
      h.w.now = t;
      h.platoon.update();
    }
    expect(h.platoon.leader).toBe(h.a1);
    expect(h.platoon.radioman).toBe(h.a2);
    expect(h.platoon.ticks).toBeGreaterThanOrEqual(2);
    expect(h.platoon.meanThinkMs).toBeLessThan(TACTICS.thinkBudgetMs);
    expect(h.orders.length).toBeGreaterThan(0);
    expect(h.orders.every(o => o.by === 'leader')).toBe(true);

    // Kill the platoon leader at t = 5.0 s
    h.w.now = 5.0;
    h.a1.e.alive = false;
    h.platoon.onSoldierRemoved(h.a1);
    expect(h.platoon.leader).toBeNull();
    expect(h.platoon.leaderDownAt).toBe(5.0);
    expect(h.facts.some(f => f.fact === 'platoonLeaderDown' && f.on)).toBe(true);

    const ordersBeforeDeath = h.orders.length;

    // Advance through the ENTIRE 20 s leaderless window (5.5..24.5 s): ZERO orders permitted!
    for (let t = 5.5; t <= 24.5; t += 0.5) {
      h.w.now = t;
      h.platoon.update();
    }
    expect(h.orders.length).toBe(ordersBeforeDeath);
    expect(h.platoon.leader).toBeNull();

    // Past 25.0 s (5.0 + TACTICS.leaderlessFor): surviving sergeant takes command and issues orders as 'sergeant'
    for (let t = 25.0; t <= 30.0; t += 0.5) {
      h.w.now = t;
      h.platoon.update();
    }
    expect(h.platoon.leader).toBe(h.b1);
    expect(h.platoon.sergeantInCommand).toBe(true);
    expect(h.facts.some(f => f.fact === 'platoonLeaderDown' && !f.on)).toBe(true);
    const sergeantOrders = h.orders.slice(ordersBeforeDeath);
    expect(sergeantOrders.length).toBeGreaterThan(0);
    expect(sergeantOrders.every(o => o.by === 'sergeant')).toBe(true);
    expect(h.platoon.meanThinkMs).toBeLessThan(TACTICS.thinkBudgetMs);
  });

  it('Stage 2N & 4A/4B hooks: switches quarry to a living co-op guest when host is dead and accepts boss herd/door hooks', () => {
    const h = buildHarness(true);
    const guestPos = new THREE.Vector3(42, 0, -18);
    const guestFwd = new THREE.Vector3(0, 0, 1);
    const hostPlayer = { position: h.w.player.position, forward: h.w.player.forward, alive: false };
    const guestPlayer = { position: guestPos, forward: guestFwd, alive: true };
    (h.o as unknown as { crowd: { players: () => Array<{ player: typeof hostPlayer }> } }).crowd = {
      players: () => [{ player: hostPlayer }, { player: guestPlayer }],
    };

    expect(h.platoon.activeQuarry().position).toBe(guestPos);

    // Boss hooks (Stage 4A herdTarget & Stage 4B doorCoordinator) run cleanly with zero throws
    h.platoon.requestHerdTo(new THREE.Vector3(10, 0, 10), 20);
    h.platoon.requestHoldDoors(20);
    for (let t = 0; t <= 4; t += 0.5) {
      h.w.now = t;
      h.platoon.update();
    }
    expect(h.orders.length).toBeGreaterThan(0);
    expect(h.platoon.meanThinkMs).toBeLessThan(TACTICS.thinkBudgetMs);
  });
});
