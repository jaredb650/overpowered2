/**
 * The parkour expansion, phase 1: ledge hang with the automatic peek, shimmy, outside corners, the dyne, crouch-height
 * window entry, pipes and narrow columns, the enemy springboard, the body layer for all of them and the co-op pose. Real
 * controller, real Rapier, on a course whose window is the Office's: a 0.6 m outer wall with its pane down the middle.
 */
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Physics } from '../physics/Physics';
import { decodePose, encodePose, MOVES } from '../net/pose';
import { createHeadlessGame, type HeadlessGame } from './testkit/headless';
import { ANIM, MoveAnim, type MoveSource } from './moveAnim';
import { MOVE } from './tuning';

/** Every lane runs down -Z toward a face at z = FACE, facing +Z. */
const FACE = -10;
/** The Office's outer wall and its upper-floor window: sill and head heights, wall thickness, pane in the middle. */
const T_OUT = 0.6;
const SILL = 5.3;
const HEAD = 7.8;
/** A window with a header only 1.3 m over the sill: crouch height gets in, standing does not. */
const LOW_HEAD = 6.6;
const LANE = {
  window: 0, low: 20, open: 40, ledge: 60, stack: 80, runwall: 100,
  pipe3: 200, pipe6: 210, pipe8: 220, wide: 230, noclimb: 240, crate: 250, kick: 280, deck: 300, ribs: 320, stop: 335, strapped: -30,
} as const;

const colliders: Record<string, RAPIER.Collider> = {};

function build(physics: Physics): void {
  const box = (x: number, y: number, z: number, hx: number, hy: number, hz: number) =>
    physics.addStaticBox(new THREE.Vector3(x, y, z), new THREE.Vector3(hx, hy, hz), null, 'concrete');
  const span = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) =>
    box((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, (x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2);
  box(150, -0.5, -20, 200, 0.5, 60);

  // An Office window: the wall to the sill, jambs, the header, the pane 4 cm thick in the middle of the 0.6 m wall, and the
  // upstairs floor at 4.4 behind it.
  const windowWall = (x: number, head: number, name: string) => {
    span(x - 4, 0, FACE - T_OUT, x + 4, SILL, FACE);
    span(x - 4, SILL, FACE - T_OUT, x - 1.5, 9.8, FACE);
    span(x + 1.5, SILL, FACE - T_OUT, x + 4, 9.8, FACE);
    span(x - 1.5, head, FACE - T_OUT, x + 1.5, 9.8, FACE);
    colliders[name] = span(x - 1.47, SILL + 0.02, FACE - T_OUT / 2 - 0.02, x + 1.47, head - 0.02, FACE - T_OUT / 2 + 0.02);
    span(x - 4, 0, FACE - 8, x + 4, 4.4, FACE - T_OUT);
  };
  windowWall(LANE.window, HEAD, 'pane');
  windowWall(LANE.low, LOW_HEAD, 'lowPane');

  // A 4 m block, open on top and deep: an ordinary ledge.
  span(LANE.open - 4, 0, FACE - 8, LANE.open + 4, 4, FACE);

  // A block with a narrow lip all round at 6 m and a wall behind it: a ledge that can be hung from but not climbed. A
  // pillar flush with the front breaks the lip at x = -1.8..-1.2; the right-hand corner at x = +3 can be wrapped round.
  span(LANE.ledge - 3, 0, FACE - 6, LANE.ledge + 3, 6, FACE);
  span(LANE.ledge - 2.7, 6, FACE - 5.7, LANE.ledge + 2.7, 9, FACE - 0.3);
  span(LANE.ledge - 1.8, 6, FACE - 0.3, LANE.ledge - 1.2, 9, FACE);

  // Stacked lips: one at 4 m on the face, the next at 6 m 0.3 m further back, a wall behind each.
  span(LANE.stack - 3, 0, FACE - 6, LANE.stack + 3, 4, FACE);
  span(LANE.stack - 3, 4, FACE - 6, LANE.stack + 3, 6, FACE - 0.3);
  span(LANE.stack - 3, 6, FACE - 6, LANE.stack + 3, 9, FACE - 0.6);

  // A long wall to run on, its face at x = runwall - 1 facing +X, with a 0.3 m lip at 3.2 m and a wall behind it.
  span(LANE.runwall - 2, 0, -60, LANE.runwall - 1, 3.2, 5);
  span(LANE.runwall - 2, 3.2, -60, LANE.runwall - 1.3, 8, 5);

  // Columns, 6 m tall, centred at z = -10: 0.3, 0.6 and 0.8 m square, a 1.6 m wide wall, a 0.6 m "no climb", a 1.2 m crate.
  const column = (x: number, w: number, h = 6, d = w) => span(x - w / 2, 0, -10 - d / 2, x + w / 2, h, -10 + d / 2);
  column(LANE.pipe3, 0.3);
  column(LANE.pipe6, 0.6);
  column(LANE.pipe8, 0.8);
  column(LANE.wide, 1.6, 6, 0.6);
  physics.markNoClimb(column(LANE.noclimb, 0.6));
  column(LANE.crate, 0.6, 1.2);
  // A post 2.2 m from a long wall to its right, for the kick into a wall run.
  column(LANE.kick, 0.3);
  span(LANE.kick + 2.2, 0, -60, LANE.kick + 3, 6, 5);
  // A 3.7 m post 0.35 m in front of a 4 m deck.
  span(LANE.deck - 4, 0, FACE - 6, LANE.deck + 4, 4, FACE);
  span(LANE.deck - 0.15, 0, FACE + 0.35, LANE.deck + 0.15, 3.7, FACE + 0.65);

  // An office front to run along, on the left: columns 0.7 m wide every 4 m stand 0.2 m proud of the glass between them.
  span(LANE.ribs - 2, 0, -60, LANE.ribs - 1, 9, 5);
  for (let z = 2; z > -60; z -= 4) span(LANE.ribs - 1, 0, z - 0.35, LANE.ribs - 0.8, 9, z + 0.35);
  // A plain wall with a louvred screen standing out across it.
  span(LANE.stop - 2, 0, -60, LANE.stop - 1, 9, 5);
  physics.markRunStop(span(LANE.stop - 1, 0, -20.06, LANE.stop + 0.6, 6, -19.94));
  // A drainpipe strapped to a thick wall, 0.3 m off it.
  span(LANE.strapped - 4, 0, FACE - 2, LANE.strapped + 4, 9, FACE);
  span(LANE.strapped - 0.08, 0, FACE + 0.22, LANE.strapped + 0.08, 9.2, FACE + 0.38);
}

let game: HeadlessGame;
const occupied: number[] = [];
const seen = { mantles: 0, jumps: 0, doubles: 0, springs: 0, walls: 0, slams: 0, landings: [] as number[] };

interface FakeEnemy { uid: number; alive: boolean; position: THREE.Vector3; center: THREE.Vector3 }
const enemies: FakeEnemy[] = [];
const fakeEnemies = {
  query(center: THREE.Vector3, radius: number, out: FakeEnemy[]): number {
    out.length = 0;
    for (const e of enemies) if (e.position.distanceTo(center) <= radius) out.push(e);
    return out.length;
  },
};

beforeAll(async () => {
  game = await createHeadlessGame(build);
  // The weapon system is not in the headless game: a stand-in records what the body asks of the hands.
  (game.ctx as unknown as { weapons: unknown }).weapons = { occupy: (s: number) => { occupied.push(s); } };
  game.ctx.events.on('player:mantle', () => { seen.mantles++; });
  game.ctx.events.on('player:slam', () => { seen.slams++; });
  game.ctx.events.on('player:landed', e => { seen.landings.push(e.impact); });
  game.ctx.events.on('player:jumped', e => {
    seen.jumps++;
    if (e.double) seen.doubles++;
    if (e.spring) seen.springs++;
    if (e.wall) seen.walls++;
  });
});

const DT = 1 / 120;
const step = (n = 1) => { for (let i = 0; i < n; i++) game.frame(DT); };
const stepUntil = (test: () => boolean, seconds = 3) => {
  for (let t = 0; t < seconds && !test(); t += DT) step();
  return test();
};
const press = (a: 'jump' | 'dash' | 'slide') => {
  game.input.simulate(a, true);
  step();
  game.input.simulate(a, false);
};
const keys = ['forward', 'back', 'left', 'right', 'jump', 'dash', 'slide'] as const;
const release = () => { for (const a of keys) game.input.simulate(a, false); };

function reset(): void {
  release();
  game.input.consumeLook();
  game.player.reset();
  occupied.length = 0;
  seen.mantles = seen.jumps = seen.doubles = seen.springs = seen.walls = seen.slams = 0;
  seen.landings.length = 0;
  enemies.length = 0;
  delete (game.ctx as unknown as { enemies?: unknown }).enemies;
}

/** Stands on the floor at (x, z), looking along `yaw`. */
function stand(x: number, z: number, yaw = 0, y = 0): void {
  reset();
  game.player.teleport(new THREE.Vector3(x, y + 0.05, z), yaw);
  step(6);
  occupied.length = 0;
}

/** In the air in front of the face at z = FACE, the lip at `top` 1.6 m over the feet, W held into it until it is caught. */
function hangOn(x: number, top: number, pitch = -0.5, faceZ = FACE): void {
  reset();
  game.player.teleport(new THREE.Vector3(x, top - 1.6, faceZ + 0.6), 0);
  game.player.pitch = pitch;
  game.input.simulate('forward', true);
  expect(stepUntil(() => game.player.hanging, 1)).toBe(true);
  game.input.simulate('forward', false);
  step(60);
  occupied.length = 0;
}

describe('ledge hang at an Office window', () => {
  it('catches the sill of an intact window instead of falling, the eye under the lip and the gun out', () => {
    hangOn(LANE.window, SILL);
    const p = game.player;
    expect(p.state).toBe('hang');
    expect(p.hangTopY).toBeGreaterThan(SILL - 0.01);
    expect(p.hangTopY).toBeLessThan(SILL + 0.05);
    // Looking down, ducked: the eye 0.2 m under the lip, in cover.
    expect(p.eye.y).toBeCloseTo(p.hangTopY - MOVE.hangEyeBelow, 1);
    expect(Math.abs(p.eye.y - (p.hangTopY - MOVE.hangEyeBelow))).toBeLessThan(0.03);
    expect(p.velocity.length()).toBe(0);
    // Held for a second it does not slide: nothing falls.
    const y = p.position.y;
    step(120);
    expect(p.hanging).toBe(true);
    expect(Math.abs(p.position.y - y)).toBeLessThan(1e-6);
    // Just outside the face, never in it.
    expect(p.position.z - FACE).toBeGreaterThan(MOVE.radius);
    expect(p.position.z - FACE).toBeLessThan(MOVE.radius + 0.05);
    expect(p.isPenetrating()).toBe(false);
    expect(occupied.filter(s => s > 0)).toEqual([]);
  });

  it('peeks up by itself aimed at the window, the eye clear of the sill, and ducks looking down or turned away', () => {
    hangOn(LANE.window, SILL);
    const p = game.player;
    const low = p.eye.y;
    p.pitch = 0;
    expect(stepUntil(() => p.eye.y > p.hangTopY + 0.25, 0.5)).toBe(true);
    expect(p.peeking).toBe(true);
    step(60);
    expect(p.eye.y).toBeCloseTo(p.hangTopY - MOVE.hangEyeBelow + MOVE.hangPeekRise, 2);
    // A shot from the eye along the look goes over the sill: the first thing it meets is the pane, not the wall.
    const hit = game.ctx.physics.raycast(p.eye, p.forward, 5);
    expect(hit?.collider?.handle).toBe(colliders.pane!.handle);
    // Looking down ducks again.
    p.pitch = -0.5;
    expect(stepUntil(() => Math.abs(p.eye.y - low) < 0.01, 0.6)).toBe(true);
    expect(p.peeking).toBe(false);
    // Aimed up again and then turned right round to the street: ducked, still hanging, the gun never taken.
    p.pitch = 0.1;
    step(40);
    expect(p.peeking).toBe(true);
    const yaw = p.yaw;
    game.input.simulateLook(-Math.PI / p.sensitivity, 0);
    step();
    expect(p.yaw - yaw).toBeCloseTo(Math.PI, 3);
    expect(stepUntil(() => Math.abs(p.eye.y - low) < 0.01, 0.6)).toBe(true);
    expect(p.hanging).toBe(true);
    expect(p.position.z - FACE).toBeGreaterThan(MOVE.radius);
    expect(occupied.filter(s => s > 0)).toEqual([]);
  });

  it('climbs in with W the moment the pane is gone, standing through a full window', () => {
    hangOn(LANE.window, SILL);
    const p = game.player;
    game.input.simulate('forward', true);
    step(30);
    expect(p.hanging).toBe(true);
    expect(seen.mantles).toBe(0);
    game.ctx.physics.world.removeCollider(colliders.pane!, false);
    (game.ctx.physics as unknown as Physics).flushQueries();
    expect(stepUntil(() => p.mantling, 0.2)).toBe(true);
    expect(stepUntil(() => p.position.z < FACE - T_OUT - 0.3, 2)).toBe(true);
    expect(p.isPenetrating()).toBe(false);
    expect(stepUntil(() => p.grounded, 1)).toBe(true);
    expect(p.position.y).toBeCloseTo(4.4, 1);
  });

  it('climbs in crouched under a low header once its pane is gone, and stays crouched until clear of it', () => {
    hangOn(LANE.low, SILL);
    const p = game.player;
    expect(p.hanging).toBe(true);
    game.ctx.physics.world.removeCollider(colliders.lowPane!, false);
    (game.ctx.physics as unknown as Physics).flushQueries();
    game.input.simulate('forward', true);
    expect(stepUntil(() => p.mantling, 0.2)).toBe(true);
    expect(p.crouched).toBe(true);
    let inside = false;
    for (let t = 0; t < 2 && !inside; t += DT) {
      step();
      expect(p.isPenetrating()).toBe(false);
      // Under the header the body is crouched, every tick.
      if (p.position.z < FACE + MOVE.radius && p.position.z > FACE - T_OUT - MOVE.radius) expect(p.crouched).toBe(true);
      inside = p.position.z < FACE - T_OUT - MOVE.radius - 0.1;
    }
    expect(inside).toBe(true);
  });
});

describe('ledges in general', () => {
  it('an open ledge is still a mantle with W, and a hang with Crouch pressed', () => {
    reset();
    const p = game.player;
    p.teleport(new THREE.Vector3(LANE.open, 4 - 1.7, FACE + 0.6), 0);
    game.input.simulate('forward', true);
    expect(stepUntil(() => p.mantling, 0.5)).toBe(true);
    expect(p.hanging).toBe(false);
    expect(seen.mantles).toBe(1);

    reset();
    p.teleport(new THREE.Vector3(LANE.open, 4 - 1.7, FACE + 0.6), 0);
    step();
    press('slide');
    expect(p.hanging).toBe(true);
    expect(seen.slams).toBe(0);
    expect(p.hangTopY).toBeCloseTo(4, 1);
    // And from that perch W climbs out, because the top is open.
    game.input.simulate('forward', true);
    expect(stepUntil(() => p.mantling, 0.2)).toBe(true);
  });

  it('draws the body to a deliberate grip and stays put while forward and crouch are held', () => {
    reset();
    const p = game.player;
    p.teleport(new THREE.Vector3(LANE.open, 2.3, FACE + 1.02), 0);
    game.input.simulate('forward', true);
    game.input.simulate('slide', true);
    for (let i = 0; i < 45; i++) {
      const z = p.position.z;
      step();
      expect(p.hanging).toBe(true);
      expect(Math.abs(p.position.z - z)).toBeLessThanOrEqual(MOVE.hangSettleSpeed * DT + 1e-6);
      expect(p.isPenetrating()).toBe(false);
    }
    game.input.simulate('slide', false);
    expect(stepUntil(() => p.mantling, 0.15)).toBe(true);
  });

  it('shimmies with A and D, stops at the end of the lip, and wraps round an outside corner', () => {
    hangOn(LANE.ledge, 6);
    const p = game.player;
    expect(p.hanging).toBe(true);
    // Left, into the pillar that breaks the lip: it stops short and holds on.
    game.input.simulate('left', true);
    step(120);
    game.input.simulate('left', false);
    expect(p.hanging).toBe(true);
    expect(p.position.x).toBeLessThan(LANE.ledge - 0.6);
    expect(p.position.x).toBeGreaterThan(LANE.ledge - 1.2 + MOVE.radius * 0.5);
    // Speed along the lip.
    const x0 = p.position.x;
    game.input.simulate('right', true);
    step(30);
    expect((p.position.x - x0) / 0.25).toBeGreaterThan(MOVE.hangShimmySpeed * 0.85);
    // Right round the corner at x = +3: the face hung from turns to face +X, and the view goes round with it.
    expect(stepUntil(() => p.hangNormal.x > 0.9, 3)).toBe(true);
    step(40);
    game.input.simulate('right', false);
    expect(p.hanging).toBe(true);
    expect(p.position.x).toBeGreaterThan(LANE.ledge + 3 + MOVE.radius);
    expect(p.isPenetrating()).toBe(false);
    expect(Math.abs(Math.sin(p.yaw) - 1)).toBeLessThan(0.05);
  });

  it('leaps sideways along the face with Space and a key along the ledge, fast enough to run the wall', () => {
    hangOn(LANE.ledge, 6);
    const p = game.player;
    game.input.simulate('right', true);
    press('jump');
    expect(p.hanging).toBe(false);
    expect(p.speed).toBeGreaterThanOrEqual(9);
    expect(p.speed).toBeGreaterThan(MOVE.wallRunMinSpeed);
    expect(p.velocity.x).toBeGreaterThan(9);
    expect(seen.doubles).toBe(0);
  });

  it('kicks off backwards in the look direction when turned away', () => {
    hangOn(LANE.ledge, 6, 0);
    const p = game.player;
    p.yaw = Math.PI;
    step(2);
    press('jump');
    expect(p.hanging).toBe(false);
    expect(p.velocity.z).toBeGreaterThan(MOVE.hangKickOut * 0.9);
    expect(p.velocity.y).toBeGreaterThan(MOVE.hangKickUp * 0.9);
    // The same ledge is not caught again on the way past.
    step(20);
    expect(p.hanging).toBe(false);
  });

  it('dynes straight up to the next lip and catches it without waiting out the cooldown, double jump untouched', () => {
    hangOn(LANE.stack, 4, 0.7);
    const p = game.player;
    expect(p.hangTopY).toBeCloseTo(4, 1);
    press('jump');
    expect(p.hanging).toBe(false);
    expect(p.velocity.y).toBeGreaterThan(10);
    expect(stepUntil(() => p.hanging, MOVE.hangCooldown)).toBe(true);
    expect(p.hangTopY).toBeCloseTo(6, 1);
    expect(seen.doubles).toBe(0);
    // The double jump is still there to spend: kick off backwards and press again in the air.
    p.yaw = Math.PI;
    step(2);
    press('jump');
    expect(p.hanging).toBe(false);
    step(10);
    press('jump');
    expect(seen.doubles).toBe(1);
  });

  it('a wall run past a narrow lip runs on: it is not caught as a hang', () => {
    stand(LANE.runwall - 0.1, 0);
    const p = game.player;
    game.input.simulate('forward', true);
    step(30);
    p.yaw += 0.3;
    step(6);
    press('jump');
    let ran = false;
    for (let t = 0; t < 1.2; t += DT) {
      step();
      ran ||= p.wallRunning;
      expect(p.hanging).toBe(false);
    }
    expect(ran).toBe(true);
  });

  /** Runs down a wall on the left, `off` from it, the look `turn` radians to it, and jumps with A held at `z`. */
  function runAlong(x: number, off: number, turn: number, z: number): void {
    stand(x - 1 + 0.45 + off, 2);
    game.input.simulate('forward', true);
    game.player.yaw = turn;
    stepUntil(() => game.player.position.z < z, 2);
    game.input.simulate('left', true);
    press('jump');
  }

  it('a wall with columns standing out of it is one wall: the run starts and carries on past them, never thrown off by an edge', () => {
    const p = game.player;
    for (const off of [0.03, 0.22, 0.4]) for (const turn of [0, 0.1, 0.25]) for (const z of [-0.4, -1.2, -2, -2.8, -3.6]) {
      runAlong(LANE.ribs, off, turn, z);
      const how = `${off} m off, look ${turn}, jump at ${z}`;
      let ran = false;
      expect(stepUntil(() => { expect(p.velocity.x, how).toBeLessThan(2.5); ran ||= p.wallRunning; return ran; }, 0.8), how).toBe(true);
      const from = p.position.z;
      step(70);
      expect(p.wallRunning, how).toBe(true);
      expect(from - p.position.z, how).toBeGreaterThan(6.5);
      expect(p.isPenetrating()).toBe(false);
    }
  });

  it('a screen across the wall ends the run: down beside it, not round on to it', () => {
    const p = game.player;
    runAlong(LANE.stop, 0.1, 0.1, -6);
    expect(stepUntil(() => p.wallRunning, 0.8)).toBe(true);
    expect(stepUntil(() => p.grounded, 3)).toBe(true);
    expect(p.position.z).toBeGreaterThan(-20);
    expect(p.position.z).toBeLessThan(-14);
  });
});

describe('pipes and narrow columns', () => {
  /** Jumps at the column centred at (x, -10) from 1.3 m in front, W held. */
  function jumpAt(x: number): void {
    stand(x, -10 + 1.3);
    game.input.simulate('forward', true);
    step(2);
    press('jump');
  }

  it('finds 0.3, 0.6 and 0.8 m columns by themselves, and not a wall, a "no climb" column or a crate', () => {
    for (const x of [LANE.pipe3, LANE.pipe6, LANE.pipe8]) {
      jumpAt(x);
      expect(stepUntil(() => game.player.pipeClimbing, 1)).toBe(true);
      expect(game.player.state).toBe('pipe');
    }
    for (const x of [LANE.wide, LANE.noclimb, LANE.crate]) {
      jumpAt(x);
      let piped = false;
      for (let t = 0; t < 1; t += DT) {
        step();
        piped ||= game.player.pipeClimbing;
      }
      expect(piped).toBe(false);
    }
  });

  it('knows a pipe strapped to a wall for a pipe, and goes up it to its top', () => {
    stand(LANE.strapped, FACE + 1.7);
    game.input.simulate('forward', true);
    step(2);
    press('jump');
    expect(stepUntil(() => game.player.pipeClimbing, 1)).toBe(true);
    expect(stepUntil(() => game.player.position.y > 8.9, 4)).toBe(true);
  });

  it('climbs with W, both hands on it; holds still with the gun out; slides with S and fast with Crouch to the ground', () => {
    jumpAt(LANE.pipe3);
    const p = game.player;
    expect(stepUntil(() => p.pipeClimbing, 1)).toBe(true);
    step(5);
    occupied.length = 0;
    let y = p.position.y;
    step(30);
    expect((p.position.y - y) / 0.25).toBeCloseTo(MOVE.pipeClimbSpeed, 0);
    expect(occupied.some(s => s > 0)).toBe(true);
    // Let go of W: the body holds where it is and the hands go back to the gun.
    game.input.simulate('forward', false);
    step(2);
    expect(occupied.at(-1)).toBe(0);
    y = p.position.y;
    step(36);
    expect(Math.abs(p.position.y - y)).toBeLessThan(1e-6);
    expect(p.pipeClimbing).toBe(true);
    // S slides down.
    game.input.simulate('back', true);
    y = p.position.y;
    step(24);
    game.input.simulate('back', false);
    expect((y - p.position.y) / 0.2).toBeCloseTo(MOVE.pipeSlideSpeed, 0);
    // Crouch: the fireman's slide, off at the bottom standing, with no slam and no hard landing.
    game.input.simulate('slide', true);
    step(6);
    expect(-p.velocity.y).toBeCloseTo(MOVE.pipeFastSlide, 0);
    expect(stepUntil(() => p.grounded, 1)).toBe(true);
    game.input.simulate('slide', false);
    expect(p.pipeClimbing).toBe(false);
    expect(seen.slams).toBe(0);
    expect(Math.max(0, ...seen.landings)).toBeLessThan(3);
  });

  it('goes round it with A and D, and climbs over onto the top of a pole with nothing beyond it', () => {
    jumpAt(LANE.pipe8);
    const p = game.player;
    expect(stepUntil(() => p.pipeClimbing, 1)).toBe(true);
    game.input.simulate('forward', false);
    step(2);
    const angle = () => Math.atan2(p.position.z + 10, p.position.x - LANE.pipe8);
    const a0 = angle();
    game.input.simulate('right', true);
    let far = 0;
    let near = Infinity;
    for (let i = 0; i < 60; i++) {
      step();
      const d = Math.hypot(p.position.z + 10, p.position.x - LANE.pipe8);
      far = Math.max(far, d);
      near = Math.min(near, d);
      expect(p.isPenetrating()).toBe(false);
    }
    game.input.simulate('right', false);
    expect(Math.abs(THREE.MathUtils.euclideanModulo(angle() - a0 + Math.PI, Math.PI * 2) - Math.PI)).toBeGreaterThan(1.1);
    expect(near).toBeGreaterThan(0.4 + MOVE.radius - 0.01);
    expect(far).toBeLessThan(Math.SQRT2 * 0.4 + MOVE.radius + 0.05);
    // Up to the top of the 6 m column, and over onto it: only a ceiling stops that.
    game.input.simulate('forward', true);
    step(240);
    expect(p.perching).toBe(true);
    expect(p.position.y).toBeCloseTo(6.02, 1);
    expect(Math.hypot(p.position.x - LANE.pipe8, p.position.z + 10)).toBeLessThan(0.05);
  });

  it('completes an uninterrupted orbit without reversing at the far side', () => {
    jumpAt(LANE.pipe8);
    const p = game.player;
    expect(stepUntil(() => p.pipeClimbing, 1)).toBe(true);
    game.input.simulate('forward', false);
    game.input.simulate('right', true);
    const start = p.pipeNormal.clone();
    let total = 0;
    const yaw = p.yaw;
    while (total < 2 * Math.PI) {
      const a = p.pipeNormal.clone();
      step();
      const b = p.pipeNormal;
      const turn = Math.atan2(a.z * b.x - a.x * b.z, a.dot(b));
      expect(turn).toBeGreaterThan(0);
      total += turn;
      expect(p.isPenetrating()).toBe(false);
    }
    expect(start.dot(p.pipeNormal)).toBeGreaterThan(0.99);
    // The way round picks up into a spin, and the view goes round with the body: the post stays where it was in it.
    expect(p.pipeTurn).toBeCloseTo(-MOVE.pipeSpinMax, 5);
    expect(Math.abs(Math.abs(p.yaw - yaw) - total)).toBeLessThan(0.01);
  });

  it('climbs over onto a deck at the top of a post, looking at it', () => {
    stand(LANE.deck, FACE + 0.5 + 1.3);
    const p = game.player;
    game.input.simulate('forward', true);
    step(2);
    press('jump');
    expect(stepUntil(() => p.pipeClimbing, 1)).toBe(true);
    expect(stepUntil(() => p.mantling, 2)).toBe(true);
    expect(stepUntil(() => p.grounded, 1.5)).toBe(true);
    expect(p.position.y).toBeCloseTo(4, 1);
    expect(p.position.z).toBeLessThan(FACE);
    expect(p.isPenetrating()).toBe(false);
  });

  it('kicks off in the look direction at wall-run speed, without the double jump, and runs the wall it reaches', () => {
    stand(LANE.kick, -10 - 1.3, Math.PI);
    const p = game.player;
    game.input.simulate('forward', true);
    step(2);
    press('jump');
    expect(stepUntil(() => p.pipeClimbing, 1)).toBe(true);
    step(36);
    // Look down the wall, angled a little at it.
    p.yaw = -Math.PI / 6;
    step(2);
    press('jump');
    expect(p.pipeClimbing).toBe(false);
    expect(p.speed).toBeGreaterThanOrEqual(10);
    expect(p.velocity.y).toBeGreaterThan(8);
    expect(seen.doubles).toBe(0);
    expect(stepUntil(() => p.wallRunning, 1)).toBe(true);
  });
});

describe('enemy springboard', () => {
  function enemyAt(uid: number, x: number, z: number, y = 0): FakeEnemy {
    const e = { uid, alive: true, position: new THREE.Vector3(x, y, z), center: new THREE.Vector3(x, y + 1.1, z) };
    enemies.push(e);
    return e;
  }
  const withEnemies = () => { (game.ctx as unknown as { enemies: unknown }).enemies = fakeEnemies; };

  it('a press in the air near a man goes up over him, keeping the double jump; the same man waits out his cooldown', () => {
    reset();
    withEnemies();
    const p = game.player;
    p.teleport(new THREE.Vector3(0, 1.2, 30), 0);
    enemyAt(1, 0, 29);
    step();
    press('jump');
    expect(seen.springs).toBe(1);
    expect(p.velocity.y).toBeGreaterThan(MOVE.springUp - 0.5);
    expect(p.speed).toBeGreaterThanOrEqual(MOVE.springMinSpeed - 1e-6);
    // The kick reads this to give back its free air kick; it lasts until the next update.
    expect(p.sprung).toBe(true);
    step();
    expect(p.sprung).toBe(false);
    // Straight back over the same man: no second spring, the press is the double jump it kept.
    p.velocity.set(0, 0, 0);
    p.teleport(new THREE.Vector3(0, 1.2, 30), 0, true);
    step();
    press('jump');
    expect(seen.springs).toBe(1);
    expect(seen.doubles).toBe(1);
  });

  it('chains across a crowd, one man after another', () => {
    reset();
    withEnemies();
    const p = game.player;
    enemyAt(1, 0, 29);
    enemyAt(2, 0, 21.5);
    p.teleport(new THREE.Vector3(0, 1.2, 30), 0);
    step();
    press('jump');
    expect(seen.springs).toBe(1);
    expect(stepUntil(() => p.velocity.y < 0 && p.position.y < 2, 1.5)).toBe(true);
    expect(Math.abs(p.position.z - 21.5)).toBeLessThan(MOVE.springReach);
    press('jump');
    expect(seen.springs).toBe(2);
    expect(seen.doubles).toBe(0);
  });

  it('on the ground only a fresh press running at a man springs; a dead man or one beside the run does not', () => {
    stand(0, 30);
    withEnemies();
    const p = game.player;
    const e = enemyAt(1, 0, 28.8);
    game.input.simulate('forward', true);
    step(4);
    press('jump');
    expect(seen.springs).toBe(1);
    expect(p.velocity.y).toBeGreaterThan(MOVE.springUp - 0.5);
    stand(0, 30);
    withEnemies();
    enemies.push(e);
    e.alive = false;
    game.input.simulate('forward', true);
    step(4);
    press('jump');
    expect(seen.springs).toBe(0);
    stand(0, 30);
    withEnemies();
    enemyAt(3, 1.3, 30.4);
    game.input.simulate('forward', true);
    step(4);
    press('jump');
    expect(seen.springs).toBe(0);
  });

  it('does nothing and throws nothing with no enemy system', () => {
    stand(0, 30);
    expect(() => press('jump')).not.toThrow();
    expect(seen.springs).toBe(0);
    expect(seen.jumps).toBe(1);
  });
});

describe('body layer for the new moves', () => {
  function source(): MoveSource {
    return {
      alive: true, grounded: false, sliding: false, wallRunning: false, slamming: false, mantling: false, vaulting: false,
      wallSide: 0, pitch: 0, yaw: 0, velocity: { x: 0, y: 0, z: 0 }, eye: { y: 5 }, stridePhase: 0,
      mantleProgress: 0, mantleTopY: 0, vaultProgress: 0,
      hanging: false, peekAmount: 0, hangNormal: { x: 0, z: 1 }, hangShimmy: 0, pipeClimbing: false, pipeVy: 0, pipeNormal: { x: 0, z: 1 },
    };
  }
  const keysOf = (a: MoveAnim) => Object.keys(a).filter(k => k.startsWith('cam')).sort();

  function holds(a: MoveAnim, s: MoveSource, seconds: number, each?: (t: number) => void): { roll: number; off: number; hand: number } {
    let roll = 0;
    let off = 0;
    let hand = 0;
    for (let t = 0; t < seconds; t += DT) {
      each?.(t);
      a.update(DT, s);
      roll = Math.max(roll, Math.abs(a.camRoll));
      off = Math.max(off, Math.abs(a.camX), Math.abs(a.camY));
      hand = Math.max(hand, a.handW);
    }
    return { roll, off, hand };
  }

  it('hang, peek, shimmy, pipe pulls and holds, and the springboard: roll and offsets only, in bounds, and all back to 0', () => {
    ANIM.enabled = true;
    const a = new MoveAnim();
    const s = source();
    expect(keysOf(a)).toEqual(['camRoll', 'camX', 'camY']);
    s.hanging = true;
    let r = holds(a, s, 0.5);
    expect(r.hand).toBeGreaterThan(0.5);
    r = holds(a, s, 0.6, t => { s.peekAmount = Math.min(1, t * 4); s.hangShimmy = 3.2; });
    expect(r.roll).toBeGreaterThan(0);
    expect(r.roll).toBeLessThanOrEqual(ANIM.maxRoll);
    expect(r.off).toBeLessThanOrEqual(ANIM.maxOffset);
    s.hanging = false;
    s.hangShimmy = 0;
    s.peekAmount = 0;
    s.pipeClimbing = true;
    s.pipeVy = 5;
    r = holds(a, s, 0.6);
    expect(r.roll).toBeGreaterThan(0);
    expect(r.roll).toBeLessThanOrEqual(ANIM.maxRoll);
    // Pulling: the gun put away, down out of the view.
    expect(a.gunY).toBeLessThan(-0.2);
    s.pipeVy = 0;
    holds(a, s, 0.4);
    // Holding on: the gun is back out.
    expect(a.gunY).toBeGreaterThan(-0.05);
    s.pipeClimbing = false;
    a.jumped('spring');
    r = holds(a, s, 0.3);
    expect(r.off).toBeLessThanOrEqual(ANIM.maxOffset);
    s.grounded = true;
    holds(a, s, 1);
    expect(a.idle).toBe(true);
    expect(a.handW).toBe(0);
  });

  it('turned with the ledge or the pipe on the right, the gun goes to the left hand and the right hand holds on', () => {
    for (const which of ['hang', 'pipe'] as const) {
      const a = new MoveAnim();
      const s = source();
      // Facing -X: the face (normal +Z) is to the right.
      s.yaw = Math.PI / 2;
      if (which === 'hang') s.hanging = true;
      else s.pipeClimbing = true;
      holds(a, s, 0.3);
      expect(a.handSide).toBe(1);
      expect(a.swap).toBe(1);
      expect(a.handW).toBeGreaterThan(0.5);
      s.hanging = s.pipeClimbing = false;
      s.grounded = true;
      holds(a, s, 1);
      expect(a.idle).toBe(true);
      expect(a.handSide).toBe(-1);
    }
  });
});

describe('co-op pose', () => {
  it('adds hang, peek, pipe, roll and perch at the end, every older move keeping its number', () => {
    expect(MOVES.slice(0, 11)).toEqual(['walk', 'sprint', 'crouch', 'slide', 'airborne', 'wallrun', 'downed', 'mantle', 'wallrunR', 'revive', 'jet']);
    expect(MOVES.slice(11)).toEqual(['hang', 'peek', 'pipe', 'roll', 'perch']);
    for (const move of ['hang', 'peek', 'pipe', 'roll', 'perch'] as const) {
      const pose = { seq: 7, position: [1, 5.2, -3] as [number, number, number], velocity: [0, 0, 0] as [number, number, number], yaw: 0.5, pitch: 0.1, move, weapon: 'smg' };
      const back = decodePose(encodePose(pose, 2));
      expect(back?.pose.move).toBe(move);
      expect(back?.slot).toBe(2);
      expect(new Uint8Array(encodePose(pose, 2))[2]).toBe(MOVES.indexOf(move));
    }
  });
});
