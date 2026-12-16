/**
 * Fear of the flamethrower through the real code: the Outpost's own morale tick (`tickMorale` -> `faceHose` -> `killHimNow`), its
 * `order`, the squad's fall-back bar and the surrender judge's signs, on a stand-in Outpost (the real prototype, the world stubbed)
 * with a player holding the Kiln. Nothing here sets `fireLevel` by hand: the tick reads the player's weapon.
 */
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { EventBus } from '../../core/events';
import type { GameEvents } from '../../core/contracts';
import { Enemy } from '../Enemy';
import { Outpost } from './index';
import { Dread, moraleState } from './morale';
import { Prisoners } from './prisoners';
import { enlist, Soldier } from './soldier';
import { OutpostSquad } from './squad';
import { FIRE, Hoses, KEEP, fireFloor } from './fireFear';
import { personalityOf } from './chatter/personality';

vi.mock('./chatter/outcomes', async original => ({ ...(await original<object>()), tickOutcomes: vi.fn(), breaking: vi.fn(() => false) }));
vi.mock('../attacks', async original => ({ ...(await original<object>()), say: vi.fn(), shout: vi.fn() }));

type Fake = Outpost & Record<string, unknown>;

function body(uid: number, x: number, z: number): Enemy {
  const e = new Enemy();
  e.uid = uid;
  e.id = 'trooper';
  e.alive = true;
  e.health = e.maxHealth = 100;
  e.position.set(x, 0, z);
  e.center.set(x, 1, z);
  return e;
}

/** Four men of one squad at `dist` metres from the player (on the x axis), all seeing him; the player holds `weapon`. */
function world(weapon: string, mods: string[] = [], dist = 10) {
  const events = new EventBus<GameEvents>();
  const playerAt = new THREE.Vector3(0, 0, 0);
  const w = {
    now: 0,
    player: { position: playerAt, mount: 'foot', airborne: false, heavyArmor: false },
    ctx: { events, weapons: { current: weapon, fitted: new Set(mods) }, player: { position: playerAt }, world: { nav: { nearest: () => true } } },
  };
  const soldiers: Soldier[] = [];
  const o = Object.create(Outpost.prototype) as Fake;
  Object.assign(o, {
    w, soldiers, squads: [] as OutpostSquad[], dread: new Dread(), hoses: new Hoses(), crowd: null, stealthMode: false, squadPlanning: false,
    fireStats: { sightMorale: 0, keptBack: 0, backedOff: 0, rushes: 0, caught: 0 },
    alight: [], pyres: [], wasAlight: new Set<number>(), nowAlight: new Set<number>(), moraleAt: 0,
    captives: { judge: vi.fn(), fateOf: () => 'flee' }, comms: { say: vi.fn(() => -1), talk: undefined }, offers: { tick: vi.fn() },
    collapse: vi.fn(),
  });
  const q = new OutpostSquad(1, 'Alpha', o);
  (o.squads as OutpostSquad[]).push(q);
  for (let i = 0; i < 4; i++) {
    const s = new Soldier();
    s.e = body(100 + i, dist, i * 1.5);
    s.role = 'rifle';
    s.rank = 'regular';
    enlist(s.e, s);
    q.join(s);
    s.morale = s.baseMorale = 100;
    s.sees = true;
    s.e.hasLos = true;
    soldiers.push(s);
  }
  q.leader = soldiers[0]!;
  q.strength = 4;
  // The rush itself is the squad planner's (it needs the map); whether and when the leader orders it is what is tested here.
  vi.spyOn(q, 'fireRush').mockReturnValue(false);
  // A frightened man: neither the leader nor the Veteran.
  const scared = soldiers.find(s => s !== q.leader && personalityOf(s.voice) !== 'veteran')!;
  const tick = (seconds: number) => {
    for (let t = 0; t < seconds; t += 0.25) {
      w.now += 0.25;
      (o as unknown as { tickMorale(now: number): void }).tickMorale(w.now);
    }
  };
  return { w, o, q, soldiers, scared, tick, playerAt, events };
}

describe('the flamethrower, through the real morale tick', () => {
  it('requires actual detection before close proximity or fire frightens a guard', () => {
    const { scared, tick } = world('kiln', [], 4);
    scared.sees = false;
    scared.e.dist = 4;
    expect(scared.e.hasLos).toBe(true);
    tick(1);
    expect(scared.morale).toBe(100);
    expect(scared.fireLevel).toBe(0);
    scared.sees = true;
    tick(1);
    expect(scared.morale).toBeLessThan(100);
    expect(scared.fireLevel).toBe(1);
  });

  it('makes only the break decision on the tick a man breaks', () => {
    const { o, scared, tick } = world('harrow');
    const fate = vi.spyOn(o.captives, 'fateOf');
    scared.morale = 0;
    tick(0.25);
    expect(scared.state).toBe('broken');
    expect(o.captives.judge).not.toHaveBeenCalledWith(scared, 0.25);
    expect(fate).toHaveBeenCalledExactlyOnceWith(scared, 0.25);
    expect(o.collapse).toHaveBeenCalledExactlyOnceWith(scared, 'flee');
  });

  it('costs a man who sees it morale; a rifle costs nothing', () => {
    const fire = world('kiln');
    const rifle = world('harrow');
    fire.tick(4);
    rifle.tick(4);
    expect(fire.scared.fireLevel).toBe(1);
    expect(fire.scared.morale).toBeLessThan(90);
    expect(rifle.scared.morale).toBe(100);
    expect(rifle.scared.fireLevel).toBe(0);
    // Thermite costs more, the leader less.
    const hot = world('kiln', ['kilnThermite']);
    hot.tick(4);
    expect(hot.scared.fireLevel).toBe(2);
    expect(hot.scared.morale).toBeLessThan(fire.scared.morale);
    expect(fire.q.leader!.morale).toBeGreaterThan(fire.scared.morale);
  });

  it('never breaks a man by the sight alone, whatever the Dread', () => {
    for (const dread of [0, 60, 100]) {
      const f = world('kiln', ['kilnThermite'], 6);
      f.o.dread.value = dread;
      f.tick(90);
      for (const s of f.soldiers) {
        expect(s.state, `dread ${dread}, morale ${s.morale}`).not.toBe('broken');
        expect(moraleState(s.morale, dread)).not.toBe('broken');
      }
      expect(f.scared.morale).toBeCloseTo(fireFloor(2, dread), 0);
      expect(f.o.collapse).not.toHaveBeenCalled();
    }
  });

  it('stops his squad\'s orders at the hose\'s line, and backs him out of its reach', () => {
    const f = world('kiln', [], 10);
    f.tick(1);
    const order = (dest: THREE.Vector3, planning: boolean) => {
      (f.o as unknown as { squadPlanning: boolean }).squadPlanning = planning;
      f.o.order(f.scared, dest, null, 2, 0);
      (f.o as unknown as { squadPlanning: boolean }).squadPlanning = false;
    };
    order(new THREE.Vector3(3, 0, 0), true);
    expect(Math.hypot(f.scared.dest.x, f.scared.dest.z)).toBeCloseTo(KEEP, 0);
    expect(f.o.fireStats.keptBack).toBe(1);
    // The leader goes where he is told.
    f.o.order(f.q.leader!, new THREE.Vector3(3, 0, 0), null, 2, 0);
    expect(f.q.leader!.dest.x).toBe(3);
    // A man inside the reach with no order backs out to the line.
    f.scared.e.position.set(6, 0, 0);
    f.scared.hasOrder = false;
    f.scared.task = 'hold';
    f.tick(1);
    expect(f.o.fireStats.backedOff).toBeGreaterThan(0);
    expect(Math.hypot(f.scared.dest.x, f.scared.dest.z)).toBeGreaterThanOrEqual(KEEP - 0.01);
  });

  it('never stops an objective: an alarm run, a stealth or mission order, is carried out to the panel', () => {
    const f = world('kiln', ['kilnThermite'], 10);
    f.tick(1);
    const panel = new THREE.Vector3(1, 0, 0);
    // Stealth's alarm run (index.ts updateStealth): given outside the squad's planning.
    f.o.order(f.scared, panel, null, 2, 0);
    expect(f.scared.dest.distanceTo(panel)).toBe(0);
    // He runs; for a minute of fear ticks his order is not taken back.
    f.scared.task = 'move';
    f.scared.e.position.set(5, 0, 0);
    f.tick(60);
    expect(f.scared.dest.distanceTo(panel)).toBe(0);
    // In stealth mode even his squad's own orders go where they are sent.
    (f.o as unknown as { stealthMode: boolean }).stealthMode = true;
    (f.o as unknown as { squadPlanning: boolean }).squadPlanning = true;
    f.o.order(f.scared, panel, null, 2, 0);
    expect(f.scared.dest.distanceTo(panel)).toBe(0);
  });

  it('moves the fall-back and surrender bars while the squad faces it', () => {
    const fire = world('kiln');
    const rifle = world('harrow');
    fire.tick(0.25);
    rifle.tick(0.25);
    // The same nerve: 50, under the fire bar (45 + 12) and over the plain one (45).
    for (const f of [fire, rifle]) for (const s of f.soldiers) s.morale = 50;
    const fallBack = (q: OutpostSquad) => (q as unknown as { shouldFallBack(): boolean }).shouldFallBack();
    expect(fallBack(fire.q)).toBe(true);
    expect(fallBack(rifle.q)).toBe(false);
    const judge = (f: ReturnType<typeof world>) => {
      Object.defineProperty(f.o, 'hostile', { value: 4 });
      Object.assign(f.o, { peakHostile: 4 });
      return Object.assign(Object.create(Prisoners.prototype), { o: f.o, freed: 0 }) as { signs(s: Soldier): number; willingness(s: Soldier): number };
    };
    expect(judge(fire).signs(fire.scared)).toBe(judge(rifle).signs(rifle.scared) + 1);
    expect(judge(fire).willingness(fire.scared) - judge(rifle).willingness(rifle.scared)).toBeCloseTo(FIRE.gives);
  });

  it('has the leader order "Kill him now!" once, then wait out the cooldown', () => {
    const f = world('kiln', [], 12);
    const rush = vi.spyOn(f.q, 'fireRush').mockReturnValue(true);
    const ordered: unknown[] = [];
    f.events.on('squad:fireRush' as never, ((e: unknown) => ordered.push(e)) as never);
    const roll = vi.spyOn(Math, 'random').mockReturnValue(0);
    try {
      f.tick(1);
      expect(rush).toHaveBeenCalledTimes(1);
      f.tick(FIRE.rushGap - 2);
      expect(rush).toHaveBeenCalledTimes(1);
      f.tick(3);
      expect(rush).toHaveBeenCalledTimes(2);
    } finally {
      roll.mockRestore();
    }
    expect(ordered).toHaveLength(2);
    expect(f.o.fireStats.rushes).toBe(2);
  });
});
