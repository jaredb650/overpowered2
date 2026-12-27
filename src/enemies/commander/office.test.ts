/**
 * The Commander on the Office (2026-12-27): a map that marks no gates and has a ceiling on every floor. Until then his mortar was never
 * put down there, its four men stood where they came in, and whoever comes in "by the furthest gate" had none.
 */
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { Ctx, PlayerSystem, SpawnPoint } from '../../core/contracts';
import { noop } from '../../core/stubs';
import { makeCtx } from '../../sandbox/harness';
import type { AiWorld } from '../aiWorld';
import { PlayerSense } from '../aiWorld';
import type { EnemyManager } from '../EnemyManager';
import type { Outpost } from '../outpost';
import { defaultDoctrine } from '../outpost/doctrine';
import type { Soldier } from '../outpost/soldier';
import { Commander } from './index';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const spawn = (x: number, z: number, kind: SpawnPoint['kind']): SpawnPoint => ({ position: V(x, 0.1, z), zone: 'yard', kind });

/** A Commander on a flat map, roofed where |x| < 20, with the player at `x`. */
function make(points: SpawnPoint[], roofed = true) {
  const ctx = makeCtx({}) as Ctx & Record<string, unknown>;
  const roofAt = (p: THREE.Vector3) => (Math.abs(p.x) < 20 ? { point: V(p.x, 4, p.z), distance: 3.5 } : null);
  Object.assign(ctx, {
    render: { scene: new THREE.Scene(), materials: { patch: (m: THREE.Material) => m, world: () => new THREE.MeshBasicMaterial() }, highlight: vi.fn(), lights: { flash: vi.fn() }, decals: { add: vi.fn() } },
    physics: { ...noop<object>('physics'), raycast: vi.fn((p: THREE.Vector3, d: THREE.Vector3) => (d.y > 0.5 ? roofAt(p) : null)), radialListeners: new Set() },
    world: { zoneAt: () => null, zones: [], nav: { nearest: (p: THREE.Vector3, _r: number, out: THREE.Vector3) => (out.copy(p), true) }, spawnPoints: points },
    progression: { pickups: [] },
  });
  const sense = new PlayerSense();
  sense.alive = true;
  const w = { ctx, player: sense, now: 0, director: { clearLine: () => true }, telegraphs: { acquireLaser: vi.fn(() => 1), releaseLaser: vi.fn(), aimLaser: vi.fn(), zone: vi.fn() }, enemies: {} } as unknown as AiWorld;
  const squads: { directed: boolean; members: Soldier[]; arrived: number }[] = [];
  const o = {
    crowd: null, soldiers: [], squads, doors: [], hostile: 1, doctrine: defaultDoctrine(), noise: vi.fn(), comms: { relay: vi.fn(), say: vi.fn() },
    waves: { phase: 'spawning', nextWaveIn: 0 }, cover: { spots: [] }, routes: { setClosed: vi.fn() }, focus: () => {}, order: vi.fn(), shunAhead: vi.fn(),
    playerDistance: (at: THREE.Vector3) => sense.position.distanceTo(at), seenByAny: () => false, quarryOf: () => null,
  } as unknown as Outpost;
  const c = new Commander(w, o, {} as EnemyManager);
  c.init();
  c.reset();
  c.roofed = roofed;
  vi.spyOn(c.props, 'fit').mockImplementation(() => undefined as never);
  vi.spyOn(c.devices, 'tube').mockImplementation(() => ({}) as never);
  const stand = (x: number, z = 0) => { sense.position.set(x, 0, z); sense.eye.set(x, 1.6, z); sense.chest.set(x, 1, z); };
  const man = (at: THREE.Vector3): Soldier => {
    const s = {
      fighting: true, state: 'steady', role: 'rifle', task: 'hold', hasOrder: false, sees: false, squad: null,
      e: { id: 'trooper', dist: 30, alive: true, uid: 1, position: at.clone(), center: at.clone(), attacks: ['gun'], thinkAt: 5, behaviourUntil: 5, quarry: null as PlayerSystem | null },
    } as unknown as Soldier;
    return s;
  };
  /** The mortar's crew and its spotter come in as the wave loop brings them. */
  const bringMortar = () => {
    const plans = [{ jobs: ['mortar', 'mortar'], members: ['trooper', 'trooper'] }, { jobs: ['spotter', 'guard'], members: ['trooper', 'trooper'] }] as const;
    c.units.setPlans([...plans]);
    return plans.map((_, i) => {
      const squad = { directed: false, members: [] as Soldier[], arrived: 0 };
      squads.push(squad);
      c.units.onSquadFormed(i);
      for (let k = 0; k < 2; k++) {
        const s = man(V(50, 0, 10 + k));
        s.squad = squad as never;
        squad.members.push(s);
        squad.arrived++;
        c.units.onSpawn(s);
      }
      return squad;
    });
  };
  const run = (seconds: number) => {
    for (let t = 0; t < seconds; t += 0.2) {
      (w as { now: number }).now += 0.2;
      c.units.update();
    }
  };
  return { c, w, o, sense, stand, bringMortar, run };
}

const OFFICE = [spawn(-60, 10, 'ground'), spawn(60, -30, 'ground'), spawn(5, -33, 'ground'), spawn(0, 40, 'air')];

describe('the way in on a map with no gates', () => {
  it('is where its men walk in, the furthest of them, and never a flyer\'s', () => {
    const g = make(OFFICE);
    vi.spyOn(Math, 'random').mockReturnValue(0);
    g.stand(40);
    const at = V(0, 0, 0);
    expect(g.c.farGate(at)).toBe(true);
    expect(at.x).toBeLessThan(-40);
    vi.restoreAllMocks();
  });

  it('is still a gate where there are gates', () => {
    const g = make([...OFFICE, spawn(30, 0, 'gate')], false);
    g.stand(28);
    const at = V(0, 0, 0);
    expect(g.c.farGate(at)).toBe(true);
    expect(at.x).toBeCloseTo(30 * 0.86);
  });
});

describe('the mortar under a roof', () => {
  it('stands in the open, never under a ceiling', () => {
    const g = make(OFFICE);
    for (const x of [-60, -30, 0, 30, 60]) {
      g.stand(x);
      g.c.mortars.chooseSite();
      expect(g.c.mortars.siteReady).toBe(true);
      expect(Math.abs(g.c.mortars.site.x)).toBeGreaterThan(20);
    }
  });

  it('nobody under a roof is shelled, whoever asks; in the open he is, once a man is at the tube', () => {
    const g = make(OFFICE);
    g.stand(0);
    g.c.mortars.chooseSite();
    const [crew] = g.bringMortar();
    for (const u of g.c.units.list) if (u.kind === 'mortar') u.arrived = true;
    expect(g.c.mortars.call(V(0, 0, 0), 'mortar', 4)).toBe(false);
    for (const u of g.c.units.list) u.arrived = false;
    expect(g.c.mortars.call(V(40, 0, 0), 'mortar', 4)).toBe(false);
    for (const u of g.c.units.list) if (u.s === crew!.members[0]) u.arrived = true;
    expect(g.c.mortars.call(V(40, 0, 0), 'mortar', 4)).toBe(true);
  });

  it('no shell of a salvo beside the building lands inside it', () => {
    const g = make(OFFICE);
    g.stand(20.5);
    g.c.mortars.chooseSite();
    g.bringMortar();
    for (const u of g.c.units.list) u.arrived = true;
    const booms: number[] = [];
    vi.spyOn(g.c, 'boom').mockImplementation(at => void booms.push(at.x));
    for (let k = 0; k < 8; k++) {
      g.c.mortars.stage = 'idle';
      g.c.mortars.call(V(20.5, 0, 0), 'mortar', 6);
      for (let t = 0; t < 14; t += 0.1) {
        (g.w as { now: number }).now += 0.1;
        g.c.mortars.update(0.1);
      }
    }
    expect(booms.length).toBeGreaterThan(30);
    expect(Math.min(...booms)).toBeGreaterThanOrEqual(20);
  });

  it('a map with no roofs is as it was: called on anyone, with the crew still walking', () => {
    const g = make([spawn(40, 0, 'gate')], false);
    g.stand(0);
    g.c.mortars.chooseSite();
    g.bringMortar();
    expect(g.c.mortars.call(V(0, 0, 0), 'mortar', 4)).toBe(true);
    g.run(30);
    expect(g.o.squads.every(q => q.directed)).toBe(true);
  });
});

describe('the mortar\'s men while everybody is inside', () => {
  it('are an ordinary squad with their guns, and go to work when somebody has been out a while', () => {
    const g = make(OFFICE);
    g.stand(0);
    g.c.mortars.chooseSite();
    const [crew, watch] = g.bringMortar();
    g.run(1);
    expect([crew!.directed, watch!.directed]).toEqual([false, false]);
    expect(watch!.members[0]!.e.attacks.length).toBeGreaterThan(0);

    // A step outside and back is nothing.
    g.stand(40);
    g.run(1);
    g.stand(0);
    g.run(5);
    expect(crew!.directed).toBe(false);

    g.stand(40);
    g.run(5);
    expect([crew!.directed, watch!.directed]).toEqual([true, true]);
    expect(watch!.members[0]!.e.attacks).toEqual([]);

    g.stand(0);
    g.run(8);
    expect([crew!.directed, watch!.directed]).toEqual([false, false]);
    expect(watch!.members[0]!.e.attacks.length).toBeGreaterThan(0);
  });

  it('are not called out of a fight at arm\'s length, nor is a squad that took in somebody else\'s man', () => {
    const g = make(OFFICE);
    g.stand(0);
    g.c.mortars.chooseSite();
    const [crew, watch] = g.bringMortar();
    g.run(1);
    crew!.members[0]!.e.dist = 6;
    watch!.members.push({ ...watch!.members[0]!, squad: watch } as unknown as Soldier);
    g.stand(40);
    g.run(10);
    expect([crew!.directed, watch!.directed]).toEqual([false, false]);
    crew!.members[0]!.e.dist = 30;
    g.run(1);
    expect(crew!.directed).toBe(true);
  });
});

describe('a man on his way to his post', () => {
  it('who gets nowhere is sent round, and a spotter to somewhere else', () => {
    const g = make(OFFICE);
    g.stand(40);
    g.c.mortars.chooseSite();
    g.bringMortar();
    const spotter = g.c.units.first('spotter')!;
    spotter.placed = true;
    spotter.post.set(80, 0, 40);
    g.run(4);
    expect(g.o.shunAhead).not.toHaveBeenCalled();
    g.run(3);
    expect(g.o.shunAhead).toHaveBeenCalled();
    expect(spotter.placed).toBe(false);
  });
});
