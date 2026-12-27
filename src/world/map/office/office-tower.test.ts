/**
 * The Office's tower, its lifts and its climbs, played by the real Player on the map as it is built: the whole way up the outside
 * from the window cleaner's gondola, both lift shafts, the hatches, the drainpipes, the tape, and what each door is made of.
 */
import * as THREE from 'three';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Action, Ctx } from '../../../core/contracts';
import type { Player } from '../../../player/Player';
import { DOWNPIPES } from './climbs';
import { towerY } from './planKit';
import { LIFT2_OPEN, TOWER } from './towerPlan';

type WorldT = import('../../World').World;
type Game = Awaited<ReturnType<typeof import('../../../player/testkit/headless').createHeadlessGame>>;

const DT = 1 / 62.5;
/** Looks: at the south face (-z), along it both ways, and at the north. */
const S = 0, W = Math.PI / 2, E = -Math.PI / 2, N = Math.PI;
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

let game: Game, world: WorldT, p: Player, clock = 0;
const held = new Set<Action>();

const keys = (...want: Action[]): void => {
  for (const k of [...held]) if (!want.includes(k)) { game.input.simulate(k, false); held.delete(k); }
  for (const k of want) if (!held.has(k)) { game.input.simulate(k, true); held.add(k); }
};
const frame = (): void => {
  game.frame(DT);
  world.objects.doors!.update(DT);
  world.objects.tape!.update(DT);
  clock += DT;
};
/** Plays on until `done`, `s` seconds at most. */
const until = (s: number, done: () => boolean, each?: () => void): boolean => {
  for (let k = Math.round(s / DT); k > 0; k--) { each?.(); frame(); if (done()) return true; }
  return false;
};
const wait = (s: number): void => { until(s, () => false); };
/** A press of Space with these keys down, which stay down. */
const leap = (...also: Action[]): void => { keys(...also, 'jump'); wait(0.05); keys(...also); };
const place = (x: number, y: number, z: number, yaw = 0, pitch = 0): void => {
  keys(); p.reset(); p.teleport(V(x, y, z), yaw); p.pitch = pitch;
  for (let k = 0; k < 6; k++) frame();
};
const face = (x: number, z: number, pitch = 0): void => { p.yaw = Math.atan2(-(x - p.position.x), -(z - p.position.z)); p.pitch = pitch; };
const at = () => p.position;
const perched = () => p.state === 'perch';
const where = () => `${p.state} at ${at().toArray().map(v => v.toFixed(2)).join(', ')}`;

beforeAll(async () => {
  vi.stubGlobal('location', { search: '?map=office' });
  const paint: unknown = new Proxy({}, { get: (_, key) => (key === 'measureText' ? () => ({ width: 100 }) : () => undefined), set: () => true });
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => paint, style: {}, width: 0, height: 0 }) });
  const { World } = await import('../../World');
  const { createHeadlessGame } = await import('../../../player/testkit/headless');
  game = await createHeadlessGame(() => {});
  (game.ctx as unknown as { weapons: unknown }).weapons = { occupy: () => {} };
  world = new World(game.ctx);
  (game.ctx as Ctx).world = world;
  await world.build();
  (game.ctx.physics as unknown as { flushQueries(): void }).flushQueries();
  p = game.player;
}, 180000);

beforeEach(() => { world.objects.doors!.reset(); world.objects.tape!.reset(); });

describe('the way up the outside', () => {
  /** Up a pipe, and off the top of it on to the deck beside it, whichever way over the top he came. */
  const up = (yaw: number, y: number): void => {
    p.yaw = yaw; keys('forward');
    expect(until(5, () => p.grounded && at().y > y - 0.05), `up the pipe: ${where()}`).toBe(true);
    if (perched()) {
      keys(); wait(0.25); p.yaw = yaw; p.pitch = 0; keys('forward');
      expect(until(1.5, () => p.grounded && !perched()), `off the pipe's head: ${where()}`).toBe(true);
    }
    keys();
    expect(at().y, where()).toBeCloseTo(y, 1);
  };
  /** Runs off the end of a balcony on to the glass, round the corner of the tower, to the next balcony or the pipe over it. */
  const round = (yaw: number, side: Action, from: number, y: number): void => {
    const s = Math.sign(-Math.sin(yaw));
    keys(); p.yaw = yaw; p.pitch = 0; wait(0.2); keys('forward');
    until(2, () => (at().x - from) * s > 0); leap('forward', side);
    let ran = false;
    expect(until(3.5, () => p.pipeClimbing || (p.grounded && at().z < -6.6), () => { ran ||= p.wallRunning; }), `round the corner: ${where()}`).toBe(true);
    expect(ran).toBe(true);
    expect(at().y, where()).toBeGreaterThan(y - 0.1);
  };
  const pipe = (x: number, z: number): void => {
    if (p.pipeClimbing) return;
    keys(); wait(0.4); face(x, z, 0.5); leap('forward');
    expect(until(1.5, () => p.pipeClimbing), `at the pipe: ${where()}`).toBe(true);
  };

  it('goes from the gondola to the roof without the stairs, the jets or a second jump', () => {
    let doubles = 0;
    const off = game.ctx.events.on('player:jumped', e => { if (e.double) doubles++; });
    place(-16, 13.1, -4.5, S, 0.6);
    const t0 = clock;
    leap('forward');
    expect(until(2, () => p.pipeClimbing), where()).toBe(true);
    up(W, towerY(5));
    round(W, 'right', -19.5, towerY(5));
    pipe(-28.86, -10);
    up(S, towerY(7));
    // In by the window the refurbishment took out, across the floor, and out by the other.
    p.yaw = E; p.pitch = 0; wait(0.2); leap('forward');
    expect(until(2, () => p.grounded && at().x > -27.3), `in by the window: ${where()}`).toBe(true);
    for (const [x, z] of [[-16.9, -12.4], [-16.8, -9], [-14, -8.8]] as const) until(3, () => Math.hypot(at().x - x, at().z - z) < 0.7, () => { face(x, z); keys('forward'); });
    keys(); p.yaw = N; wait(0.12); keys('forward'); until(1, () => at().z > -7.3); leap('forward'); until(1.5, () => at().z > -5.6); keys();
    expect(until(1.5, () => p.grounded && at().z > -5.4), `out by the window: ${where()}`).toBe(true);
    expect(at().y, where()).toBeCloseTo(towerY(7), 1);
    wait(0.3); face(-16, -5.14, 0.5); keys('forward'); until(1, () => at().x < -15.3); leap('forward');
    expect(until(1.5, () => p.pipeClimbing), `at the third pipe: ${where()}`).toBe(true);
    up(W, towerY(9));
    round(E, 'left', -17.1, towerY(9));
    pipe(-3.14, -10);
    up(S, towerY(10));
    // Along under the blind bay, and straight up its rails.
    keys(); wait(0.2); keys('forward'); until(1.5, () => at().z < -14.9); keys(); wait(0.2);
    for (const y of [towerY(10) + 2.45, towerY(10) + 4.65, towerY(10) + 6.85]) {
      p.yaw = W; p.pitch = 0.7; wait(0.25); leap('forward');
      expect(until(2.5, () => p.grounded && at().y > y - 0.1), `rail at ${y.toFixed(1)}: ${where()}`).toBe(true);
      keys();
    }
    p.yaw = W; p.pitch = 0.7; wait(0.25); leap('forward');
    expect(until(2.5, () => p.grounded && at().x < TOWER.x1 - 0.05 && at().y > 57), `the parapet: ${where()}`).toBe(true);
    keys();
    off?.();
    expect(doubles).toBe(0);
    expect(clock - t0).toBeLessThan(35);
  }, 60000);

  it('forgives the wall runs: the look a little off, the jump early or late, started near the wall or out on the balcony', () => {
    const missed: string[] = [];
    for (const [n, yaw, side, x0, line] of [[5, W, 'right', -17.4, -19.5], [9, E, 'left', -19.5, -17.2]] as const) {
      const s = Math.sign(line - x0);
      for (const turn of [4, 8, 15]) for (const early of [-0.5, -0.2, 0.2]) for (const out of [0, 0.25]) {
        place(x0, towerY(n), -5.14 + out, yaw); p.yaw = yaw + (side === 'right' ? -1 : 1) * turn * Math.PI / 180;
        keys('forward'); until(1, () => (at().x - (line + early * s)) * s > 0); leap('forward', side);
        const made = until(3.5, () => p.pipeClimbing || p.hanging || (p.grounded && at().z < -6.4) || at().y < towerY(n) - 4) && at().y > towerY(n) - 2.5;
        if (!made) missed.push(`floor ${n}, ${turn} degrees, ${early} m, ${out} m out: ${where()}`);
      }
    }
    expect(missed.length, missed.join('\n')).toBeLessThanOrEqual(1);
  }, 60000);

  it('has a ledge under both wall runs, for whoever will not run them, that goes round the corner to the same balcony', () => {
    for (const [x, n, side, turned] of [[-19.3, 5, 'left', E], [-15.9, 9, 'right', W]] as const) {
      const s = side === 'left' ? -1 : 1;
      place(x, towerY(n) + 0.05, -4.83, 0, 0.1);
      keys(side); until(1, () => (at().x - x) * s > 0.9 || !p.grounded); keys('forward'); until(1.5, () => p.hanging);
      keys(side);
      expect(until(12, () => at().z < -5.95, () => { if (Math.abs(at().x - (s < 0 ? -28.9 : -3.1)) < 0.4 && at().z < -4.9) p.yaw = turned; }), where()).toBe(true);
      wait(0.6); p.yaw = 0; p.pitch = 0.1; keys(); wait(0.1); leap('forward');
      expect(until(2, () => p.grounded && Math.abs(at().y - towerY(n)) < 0.1), where()).toBe(true);
    }
  }, 60000);

  it('and every drainpipe on the office and the car park is a way up to its roof', () => {
    for (const [x, z, nx, nz] of DOWNPIPES) {
      place(x + nx * 1.6, 0.05, z + nz * 1.6, Math.atan2(nx, nz), 0.6);
      leap('forward');
      let piped = false;
      expect(until(9, () => p.grounded && at().y > 8.7, () => { piped ||= p.pipeClimbing; }), `${x}, ${z}: ${where()}`).toBe(true);
      expect(piped).toBe(true);
    }
  }, 60000);
});

describe('the lifts', () => {
  const doors = () => world.objects.doors!;
  const hatch = (x: number) => doors().doors.find(d => d.make === 'hatch' && Math.abs(d.center.x - x) < 1)!;
  const CARS = [[4, 0], [-16, 4.4]] as const;

  it('are shut behind tape at the bottom and stand open behind it above, and running through it snaps it', () => {
    const lifts = doors().doors.filter(d => d.make === 'lift');
    // The office's three floors; the tower's lobby, its eleven floors, of which every third stands open, and its roof.
    expect(lifts.length).toBe(3 + 13);
    const office = lifts.filter(d => d.center.x > 0).sort((a, b) => a.center.y - b.center.y);
    expect(office.map(d => d.initial)).toEqual([0, 1, 1]);
    expect(lifts.filter(d => d.center.x < 0 && d.initial === 1).length).toBe(LIFT2_OPEN.length + 1);
    const tape = world.objects.tape!;
    expect(tape.strands.every(s => !s.torn)).toBe(true);
    place(office[1]!.center.x, 4.45, office[1]!.center.z + 2.4, S);
    keys('forward'); until(1, () => at().z < office[1]!.center.z - 0.3); keys();
    const torn = tape.strands.filter(s => s.torn);
    expect(torn.length).toBeGreaterThan(0);
    for (const s of torn) expect(s.home.a.distanceTo(office[1]!.center)).toBeLessThan(2.5);
  });

  it('open their doors with E, and only then is there a way into the car', () => {
    const d = doors().doors.filter(o => o.make === 'lift' && o.center.x > 0).sort((a, b) => a.center.y - b.center.y)[0]!;
    const walkIn = () => { place(d.center.x, 0.05, d.center.z + 2, S); keys('forward'); until(1.2, () => at().z < d.center.z - 0.8); keys(); return at().z < d.center.z - 0.5; };
    expect(walkIn()).toBe(false);
    doors().hostRequest(d.id, 0, d.center, p.position, 1, 'use'); wait(1.6);
    expect(walkIn(), where()).toBe(true);
  });

  it('have a hatch in the ceiling: shut it stops him, thrown open with E or shot open he climbs out on the roof of the car', () => {
    for (const [x, y] of CARS) {
      const climb = () => { place(x, y + 0.05, -15.4, S, 0.5); leap('forward'); return until(2.5, () => at().y > y + 2.5 && p.grounded); };
      expect(climb(), 'through a shut hatch').toBe(false);
      place(x, y + 0.05, -15.4, S, 0.5);
      doors().hostRequest(hatch(x).id, 0, hatch(x).center, p.position, 1, 'use'); wait(1.5);
      expect(hatch(x).leaves[0]!.angle).toBeGreaterThan(2);
      expect(climb(), `after E: ${where()}`).toBe(true);
      doors().reset();
      place(x, y + 0.05, -15.4, S, 0.5);
      const l = hatch(x).leaves[0]!, spot = V(l.door.width * 0.6, l.door.height / 2, 0).applyQuaternion(l.rotation).add(l.pivot);
      for (let k = 0; k < 14 && l.angle < 0.5; k++) { doors().hit(l.collider, 30, 'rifle', spot); wait(0.08); }
      wait(1.5);
      expect(l.angle > 2 || l.count < l.live.length * 0.7, 'shot open').toBe(true);
      expect(climb(), `after the shooting: ${where()}`).toBe(true);
    }
  }, 30000);

  it('lead up the shaft from wall to wall: the small one to the roof, the tall one with somewhere to stop on the way', () => {
    const chimney = (x: number, y: number, to: number, stops: number[]): number => {
      place(x, y, -15.2, E, 0.35);
      const t0 = clock;
      keys('forward'); wait(0.1); leap('forward');
      while (at().y < to && clock - t0 < 40) {
        if (!until(1.2, () => p.climbing || p.hanging || p.grounded || at().y > to)) break;
        if (p.hanging || p.grounded) stops.push(at().y);
        until(1.2, () => !p.climbing || at().y > to);
        leap('forward');
      }
      return at().y;
    };
    expect(chimney(4, 2.66, 9, [])).toBeGreaterThan(9);
    expect(chimney(-16, 7.06, 57.2, [])).toBeGreaterThan(57.2);
    // Facing the doors' side, every floor's sill is a hold: let go of everything there and he stays.
    for (const n of [2, 5, 8]) {
      const y = towerY(n);
      place(-16, y - 2.2, -15.3, N, 0.4); leap('forward');
      expect(until(2, () => p.hanging || (p.grounded && at().y > y - 0.4)), `floor ${n}: ${where()}`).toBe(true);
      keys(); wait(1);
      expect(at().y, `floor ${n}: ${where()}`).toBeGreaterThan(y - 2.6);
    }
  }, 60000);
});

describe('the doors', () => {
  it('to the street and the roofs are steel or glass, and so are the stores and the stairs; the rooms keep their timber', () => {
    const all = world.objects.doors!.doors;
    const outside = all.filter(d => d.exterior);
    expect(outside.length).toBeGreaterThan(4);
    for (const d of outside) expect(d.make, `the way out at ${d.center.toArray().map(v => v.toFixed(1))}`).not.toBe('wood');
    const front = outside.filter(d => d.make === 'glass');
    expect(front.length).toBeGreaterThan(0);
    // The pair beside the front doors.
    expect(outside.some(d => d.make === 'steel' && d.center.distanceTo(front[0]!.center) < 9)).toBe(true);
    const count = (m: string) => all.filter(d => d.make === m).length;
    expect(count('wood')).toBeGreaterThan(10);
    expect(count('steel')).toBeGreaterThan(12);
    expect(count('hatch')).toBe(2);
  });

  it('of toughened glass craze twice and go at the third hit, one panel at a time; steel dents before it holes', () => {
    const all = world.objects.doors!, shoot = (l: ReturnType<typeof leaf>, n: number) => { const spot = V(0.6, 1.4, 0).applyQuaternion(l.rotation).add(l.pivot); for (let k = 0; k < n; k++) { all.hit(l.collider, 25, 'smg', spot); wait(0.05); } };
    const leaf = (make: string, i: number) => all.doors.find(d => d.make === make)!.leaves[i]!;
    const [pane, other] = [leaf('glass', 0), leaf('glass', 1)];
    shoot(pane, 2);
    expect(pane.glazed).toBe(true);
    expect(pane.crazes.length).toBe(2);
    shoot(pane, 2);
    expect(pane.glazed).toBe(false);
    expect(other.glazed).toBe(true);
    const steel = leaf('steel', 0);
    shoot(steel, 2);
    expect(steel.dents.length).toBeGreaterThan(0);
    expect(steel.whole).toBe(true);
    shoot(steel, 6);
    expect(steel.whole).toBe(false);
  });
});

