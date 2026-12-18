/**
 * The parkour expansion, phase 2: the air assassination on Crouch. Real controller, real Rapier; the enemy and weapon systems
 * are stand-ins that record what the body asks of them. Target choice, the trigger (in the air and off a ledge hang), the
 * homing dive, both finishers and their damage, the short recovery, the dash out of either, a target lost mid-dive, solo-only
 * hit-stop, the off-switch, the co-op claim, and the body layer's rules.
 */
import * as THREE from 'three';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { AirLanding } from '../core/gameplay';
import type { DamageInfo } from '../core/contracts';
import type { Physics } from '../physics/Physics';
import { ClaimValidator, claimClass } from '../net/authority';
import type { HitClaim, Vec } from '../net/worldProtocol';
import { createHeadlessGame, type HeadlessGame } from './testkit/headless';
import { ANIM, MoveAnim, type MoveSource } from './moveAnim';
import { MOVE } from './tuning';

/** Open floor round x = 0; a 0.3 m roof slab at 4 m over x = 40; at x = 80 a 6 m lip with a wall behind it, face at z = FACE. */
const FACE = -10;
const LANE = { open: 0, slab: 40, ledge: 80 } as const;

function build(physics: Physics): void {
  const box = (x: number, y: number, z: number, hx: number, hy: number, hz: number) =>
    physics.addStaticBox(new THREE.Vector3(x, y, z), new THREE.Vector3(hx, hy, hz), null, 'concrete');
  const span = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) =>
    box((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, (x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2);
  box(40, -0.5, 0, 100, 0.5, 60);
  span(LANE.slab - 4, 4, -4, LANE.slab + 4, 4.3, 4);
  span(LANE.ledge - 3, 0, FACE - 6, LANE.ledge + 3, 6, FACE);
  span(LANE.ledge - 2.7, 6, FACE - 5.7, LANE.ledge + 2.7, 9, FACE - 0.3);
}

interface FakeEnemy { uid: number; alive: boolean; isBoss: boolean; health: number; position: THREE.Vector3; center: THREE.Vector3 }
interface Hit { uid: number; amount: number; type: string; source: string; region?: string; force: number; dirY: number; headMul?: number }

let game: HeadlessGame;
const enemies: FakeEnemy[] = [];
const hits: Hit[] = [];
const occupied: number[] = [];
const kills: { kind: string; fall: number; targetUid: number }[] = [];
let slams = 0;
let bigSlams = 0;
let nextUid = 1;
const weapons = { current: 'smg', occupy: (s: number) => { occupied.push(s); } };

const fakeEnemies = {
  query(center: THREE.Vector3, radius: number, out: FakeEnemy[]): number {
    out.length = 0;
    // As the real system: measured to the centre, living men only.
    for (const e of enemies) if (e.alive && e.center.distanceTo(center) <= radius) out.push(e);
    return out.length;
  },
  applyDamage(e: FakeEnemy, d: DamageInfo) {
    hits.push({ uid: e.uid, amount: d.amount, type: d.type, source: d.source, region: d.region, force: d.force, dirY: d.dir.y, headMul: d.headshotMult });
    e.health -= d.amount;
    if (e.health <= 0) e.alive = false;
    return { killed: !e.alive };
  },
};

beforeAll(async () => {
  game = await createHeadlessGame(build);
  (game.ctx as unknown as { weapons: unknown }).weapons = weapons;
  game.ctx.events.on('player:dropkill', e => { kills.push({ kind: e.kind, fall: e.fall, targetUid: e.targetUid }); });
  game.ctx.events.on('player:slam', e => { slams++; if (e.big) bigSlams++; });
});

afterEach(() => {
  game.player.airAssassinateExec = undefined;
  MOVE.airAssassinate = true;
  game.ctx.time.gate = null;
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

function reset(withEnemies = true): void {
  for (const a of keys) game.input.simulate(a, false);
  game.input.consumeLook();
  game.player.reset();
  // Let the hit-stop of the last test run out.
  step(30);
  game.player.reset();
  enemies.length = 0;
  hits.length = 0;
  occupied.length = 0;
  kills.length = 0;
  slams = bigSlams = 0;
  weapons.current = 'smg';
  const ctx = game.ctx as unknown as { enemies?: unknown };
  if (withEnemies) ctx.enemies = fakeEnemies;
  else delete ctx.enemies;
}

function enemy(x: number, y: number, z: number, boss = false): FakeEnemy {
  const e: FakeEnemy = {
    uid: nextUid++, alive: true, isBoss: boss, health: boss ? 5000 : 150,
    position: new THREE.Vector3(x, y, z), center: new THREE.Vector3(x, y + 1, z),
  };
  enemies.push(e);
  return e;
}

/** In the air at (x, y, z), still, looking along -Z, level. */
function airAt(x: number, y: number, z: number): void {
  game.player.teleport(new THREE.Vector3(x, y, z), 0);
}

/** Dives from `height` onto a man standing at the foot of it, with `weapon` out; steps until the dive is over. */
function diveOnto(weapon: string, height = 8, boss = false): FakeEnemy {
  reset();
  weapons.current = weapon;
  const e = enemy(0.6, 0, -0.4, boss);
  airAt(0, height, 0);
  press('slide');
  expect(game.player.dropAssassinating).toBe(true);
  expect(stepUntil(() => !game.player.dropAssassinating, 2)).toBe(true);
  return e;
}

describe('air assassination: who is a target', () => {
  it('takes a living man in the tight cone under the feet, nearest first, and nobody outside it', () => {
    reset();
    const p = game.player;
    const e = enemy(0.8, 0, 0.5);
    airAt(0, 8, 0);
    expect(p.dropAssassinateTarget).toBe(e);
    expect(p.dropAssassinateReady).toBe(true);
    // A nearer man wins.
    const near = enemy(0.2, 0, -0.1);
    expect(p.dropAssassinateTarget).toBe(near);
    // Outside the cone: 3.4 m across from 8 m up (the cone there is 2.4 + 0.06 x 5 = 2.7 m).
    enemies.length = 0;
    enemy(3.4, 0, 0);
    expect(p.dropAssassinateTarget).toBeNull();
    // Even from 18 m the cone stops at 3 m.
    airAt(0, 17.5, 0);
    expect(p.dropAssassinateTarget).toBeNull();
    enemies.length = 0;
    enemy(2.9, 0, 0);
    expect(p.dropAssassinateTarget).not.toBeNull();
  });

  it('refuses a man level with the feet, one too far below, a dead one, and any on the ground or with no enemy system', () => {
    reset();
    const p = game.player;
    const e = enemy(0.5, 0, 0);
    // 1.2 m over his feet: beside him, not over him.
    airAt(0, 1.2, 0);
    expect(p.dropAssassinateTarget).toBeNull();
    airAt(0, MOVE.dropKillMinAbove + 0.1, 0);
    expect(p.dropAssassinateTarget).toBe(e);
    // More than 18 m.
    airAt(0, MOVE.dropKillMaxDrop + 1, 0);
    expect(p.dropAssassinateTarget).toBeNull();
    airAt(0, 8, 0);
    e.alive = false;
    expect(p.dropAssassinateTarget).toBeNull();
    e.alive = true;
    // Standing on the floor: no target, whatever is near.
    p.teleport(new THREE.Vector3(3, 0.05, 0), 0);
    step(6);
    expect(p.grounded).toBe(true);
    expect(p.dropAssassinateTarget).toBeNull();
    // Headless: nothing to ask, no error.
    reset(false);
    airAt(0, 8, 0);
    expect(p.dropAssassinateTarget).toBeNull();
  });

  it('needs a clear drop: a man under a roof slab is no target, the same man in the open is', () => {
    reset();
    const p = game.player;
    enemy(LANE.slab + 0.3, 0, 0.2);
    airAt(LANE.slab, 8, 0);
    expect(p.dropAssassinateTarget).toBeNull();
    // Crouch there is the plain slam onto the roof.
    press('slide');
    expect(p.dropAssassinating).toBe(false);
    expect(p.slamming).toBe(true);
    enemies.length = 0;
    const open = enemy(LANE.open + 0.3, 0, 0.2);
    airAt(LANE.open, 8, 0);
    expect(p.dropAssassinateTarget).toBe(open);
  });
});

describe('air assassination: the trigger', () => {
  it('Crouch over a man dives onto him instead of slamming; over empty floor it is the same slam as ever', () => {
    reset();
    const p = game.player;
    enemy(0.6, 0, -0.4);
    airAt(0, 8, 0);
    press('slide');
    expect(p.dropAssassinating).toBe(true);
    expect(p.slamming).toBe(false);
    expect(p.velocity.y).toBeLessThanOrEqual(-MOVE.dropKillSpeed + 1e-6);
    // Hands off the gun through the dive, refreshed each tick.
    expect(occupied.length).toBeGreaterThan(0);
    expect(occupied.every(s => s > 0)).toBe(true);
    // Space does nothing in the dive: it is committed.
    press('jump');
    expect(p.dropAssassinating).toBe(true);
    expect(stepUntil(() => kills.length > 0, 2)).toBe(true);
    expect(slams).toBe(0);

    // Empty floor, 8 m: the big slam, its fists and its 0.5 s on the floor, untouched.
    reset();
    airAt(0, 8, 0);
    press('slide');
    expect(p.slamming).toBe(true);
    expect(p.dropAssassinating).toBe(false);
    expect(stepUntil(() => slams > 0, 2)).toBe(true);
    expect(bigSlams).toBe(1);
    expect(p.recovering).toBeCloseTo(MOVE.bigSlamRecover, 1);
    expect(kills).toEqual([]);
    // From 3 m: a small slam.
    reset();
    airAt(0, 3, 0);
    press('slide');
    expect(p.slamming).toBe(true);
    expect(stepUntil(() => slams > 0, 2)).toBe(true);
    expect(bigSlams).toBe(0);
  });

  it('homes across onto him, drifting the other way at the press, and arrives within reach of him', () => {
    reset();
    const p = game.player;
    const e = enemy(2.3, 0, -0.8);
    airAt(0, 10, 0);
    p.velocity.set(-6, 0, 2);
    press('slide');
    expect(p.dropAssassinating).toBe(true);
    let closest = Infinity;
    for (let t = 0; t < 2 && kills.length === 0; t += DT) {
      step();
      closest = Math.min(closest, Math.hypot(p.position.x - e.position.x, p.position.z - e.position.z));
    }
    expect(kills).toHaveLength(1);
    expect(closest).toBeLessThanOrEqual(MOVE.dropKillHitDist);
    expect(Math.hypot(p.velocity.x, p.velocity.z)).toBe(0);
  });

  it('a man who runs clear mid-dive leaves a plain landing: no kill, no lock', () => {
    reset();
    const p = game.player;
    const e = enemy(0.6, 0, -0.4);
    airAt(0, 6, 0);
    press('slide');
    step(2);
    expect(p.dropAssassinating).toBe(true);
    e.position.set(12, 0, 0);
    e.center.set(12, 1, 0);
    expect(stepUntil(() => p.grounded, 2)).toBe(true);
    step();
    expect(p.dropAssassinating).toBe(false);
    expect(hits).toEqual([]);
    expect(kills).toEqual([]);
    expect(p.recovering).toBe(0);
    expect(occupied.at(-1)).toBe(0);
  });

  it('a ledge in grab reach ahead still catches Crouch, unless the view is down on the man below', () => {
    for (const pitch of [0, -0.9]) {
      reset();
      const p = game.player;
      enemy(LANE.ledge + 0.2, 0, FACE + 1.1);
      p.teleport(new THREE.Vector3(LANE.ledge, 4.4, FACE + 0.6), 0);
      p.pitch = pitch;
      press('slide');
      if (pitch === 0) {
        expect(p.hanging).toBe(true);
        expect(p.dropAssassinating).toBe(false);
      } else {
        expect(p.hanging).toBe(false);
        expect(p.dropAssassinating).toBe(true);
      }
    }
  });

  it('is off with the switch: Crouch over a man is the slam', () => {
    reset();
    MOVE.airAssassinate = false;
    const p = game.player;
    enemy(0.6, 0, -0.4);
    airAt(0, 8, 0);
    expect(p.dropAssassinateTarget).toBeNull();
    press('slide');
    expect(p.slamming).toBe(true);
    expect(p.dropAssassinating).toBe(false);
  });

  it('with no enemy system Crouch in the air is the slam, with no error', () => {
    reset(false);
    airAt(0, 8, 0);
    press('slide');
    expect(game.player.slamming).toBe(true);
    expect(game.player.dropAssassinating).toBe(false);
  });

  /** Hanging from the 6 m lip, facing it, looking down. */
  function hang(): void {
    const p = game.player;
    p.teleport(new THREE.Vector3(LANE.ledge, 6 - 1.6, FACE + 0.6), 0);
    p.pitch = -0.5;
    game.input.simulate('forward', true);
    expect(stepUntil(() => p.hanging, 1)).toBe(true);
    game.input.simulate('forward', false);
    step(30);
    occupied.length = 0;
  }

  it('Crouch on a ledge with a man under it lets go onto him; with nobody there it is the plain drop', () => {
    reset();
    const p = game.player;
    const e = enemy(LANE.ledge + 0.2, 0, FACE + 1.1);
    hang();
    press('slide');
    expect(p.hanging).toBe(false);
    expect(p.dropAssassinating).toBe(true);
    expect(stepUntil(() => kills.length > 0, 2)).toBe(true);
    expect(kills[0]!.targetUid).toBe(e.uid);
    expect(e.alive).toBe(false);
    expect(p.isPenetrating()).toBe(false);

    reset();
    hang();
    press('slide');
    expect(p.hanging).toBe(false);
    expect(p.dropAssassinating).toBe(false);
    expect(stepUntil(() => p.grounded, 2)).toBe(true);
    expect(kills).toEqual([]);
    expect(hits).toEqual([]);
    expect(p.recovering).toBe(0);
  });
});

describe('air assassination: the finishers', () => {
  it.each([
    { height: 6, gap: 0.6 },
    { height: 1.8, gap: 1.9 },
  ])('takes over a $height m dive across a $gap m gap and delays the slam until contact', ({ height, gap }) => {
    reset();
    const p = game.player;
    const target = enemy(0, 0, -gap);
    const neighbour = enemy(1.8, 0, -gap);
    const landings: AirLanding[] = [];
    p.airAssassinateExec = landing => {
      landings.push(landing);
      p.park(p.position);
      return true;
    };
    airAt(0, height, 0);
    press('slide');
    for (let i = 0; i < 30 && p.dropAssassinating; i++) game.frame(1 / 30);
    expect(p.parked).toBe(true);
    expect(p.position.y).toBeGreaterThan(0.4);
    expect(p.position.y).toBeLessThanOrEqual(MOVE.dropKillHitHeight);
    expect(landings).toHaveLength(1);
    expect(landings[0]).toMatchObject({ enemy: target, kind: 'slam', fall: height });
    expect(hits).toEqual([]);
    expect(kills).toEqual([]);
    target.alive = false;
    landings[0]!.onKill();
    expect(hits.map(hit => hit.uid)).toEqual([neighbour.uid]);
    p.carry(target.position);
    p.unpark(0);
    step(3);
    expect(p.isPenetrating()).toBe(false);
    expect(p.grounded).toBe(true);
  });

  it('a melee weapon out is the blade plunge: a lethal hit to the head, a boss takes 900', () => {
    for (const weapon of ['sword', 'knife', 'crowbar', 'shovel', 'baton']) {
      const e = diveOnto(weapon);
      expect(kills).toEqual([{ kind: 'blade', fall: expect.any(Number), targetUid: e.uid }]);
      expect(game.player.dropKind).toBe('blade');
      expect(hits).toHaveLength(1);
      const h = hits[0]!;
      expect(h.source).toBe('air_assassinate_blade');
      expect(h.amount).toBe(9999);
      expect(h.region).toBe('head');
      // Not doubled as a head hit: a boss's 900 stays 900.
      expect(h.headMul).toBe(1);
      expect(h.type).toBe(weapon === 'sword' || weapon === 'knife' ? 'slash' : 'melee');
      expect(h.force).toBe(MOVE.dropKillBladeForce);
      expect(h.dirY).toBeLessThan(-0.9);
      expect(e.alive).toBe(false);
    }
    const boss = diveOnto('sword', 8, true);
    expect(hits).toHaveLength(1);
    expect(hits[0]!.amount).toBe(900);
    expect(boss.alive).toBe(true);
  });

  it('takes the unarmed grab-and-slam route with bare hands', () => {
    diveOnto('fists');
    expect(game.player.dropKind).toBe('slam');
    expect(hits[0]?.source).toBe('air_assassinate_slam');
  });

  it('a gun out is the grab-and-slam: lethal, a boss takes 900, and the men beside him are shoved, nobody further', () => {
    reset();
    const p = game.player;
    const e = enemy(0.6, 0, -0.4);
    const beside = enemy(2.1, 0, -0.4);
    const edge = enemy(0.6, 0, 3.0);
    const far = enemy(7, 0, 0);
    airAt(0, 8, 0);
    press('slide');
    expect(p.dropKind).toBe('slam');
    expect(stepUntil(() => kills.length > 0, 2)).toBe(true);
    expect(kills[0]!.kind).toBe('slam');
    const kill = hits.find(h => h.uid === e.uid)!;
    expect(kill).toMatchObject({ source: 'air_assassinate_slam', amount: 9999, type: 'crush', region: 'head', force: MOVE.dropKillSlamForce, headMul: 1 });
    expect(kill.dirY).toBe(-1);
    expect(e.alive).toBe(false);
    const near = hits.find(h => h.uid === beside.uid)!;
    const rim = hits.find(h => h.uid === edge.uid)!;
    for (const h of [near, rim]) {
      expect(h.source).toBe('air_assassinate_slam');
      expect(h.amount).toBeGreaterThanOrEqual(MOVE.dropKillShockEdge);
      expect(h.amount).toBeLessThanOrEqual(MOVE.dropKillShockDamage);
      expect(h.force).toBe(MOVE.dropKillShockForce);
      expect(h.dirY).toBeGreaterThan(0);
    }
    expect(near.amount).toBeGreaterThan(rim.amount);
    expect(hits.some(h => h.uid === far.uid)).toBe(false);
    expect(beside.alive && edge.alive).toBe(true);

    const boss = diveOnto('smg', 8, true);
    expect(hits.find(h => h.uid === boss.uid)!.amount).toBe(900);
  });

  it('from over 6 m it ends in the 0.28 s finish, never the big slam\'s 0.5 s, and gives the air moves back', () => {
    diveOnto('smg', 12);
    const p = game.player;
    // Landed on him: the kick's free air kick comes back (read by Kick.ts on `sprung`).
    expect(p.sprung).toBe(true);
    expect(bigSlams + slams).toBe(0);
    expect(kills[0]!.fall).toBeGreaterThan(6);
    expect(p.recovering).toBeGreaterThan(0);
    expect(p.recovering).toBeLessThanOrEqual(MOVE.dropKillRecover);
    expect(occupied.at(-1)).toBeCloseTo(MOVE.dropKillRecover + 0.25, 5);
    expect(p.velocity.x).toBe(0);
    expect(p.velocity.z).toBe(0);
    // Up in 0.28 s of the player's clock (plus the hit-stop's real time), hands back.
    expect(stepUntil(() => p.recovering === 0, 0.6)).toBe(true);
    expect(occupied.at(-1)).toBe(0);
    // The kick's free air kick and the double jump were given back on him.
    stepUntil(() => p.grounded, 1);
    expect(p.isPenetrating()).toBe(false);
  });

  it('freezes the frame in single player only', () => {
    diveOnto('sword');
    step();
    expect(game.ctx.time.scale).toBeLessThan(1);
    reset();
    game.ctx.time.gate = { push() {}, pop() {} };
    weapons.current = 'sword';
    enemy(0.6, 0, -0.4);
    airAt(0, 8, 0);
    press('slide');
    expect(stepUntil(() => kills.length > 0, 2)).toBe(true);
    step();
    expect(game.ctx.time.scale).toBe(1);
  });
});

describe('air assassination: ways out', () => {
  it('Shift dashes out of the dive with the hands back at once, and nothing is hit', () => {
    reset();
    const p = game.player;
    enemy(0.6, 0, -0.4);
    airAt(0, 10, 0);
    press('slide');
    step(5);
    expect(p.dropAssassinating).toBe(true);
    press('dash');
    expect(p.dropAssassinating).toBe(false);
    expect(p.dashing).toBe(true);
    expect(occupied.at(-1)).toBe(0);
    stepUntil(() => p.grounded, 3);
    expect(hits).toEqual([]);
    expect(kills).toEqual([]);
    expect(p.recovering).toBe(0);
  });

  it('Shift gets up out of the finish at once, hands back', () => {
    diveOnto('smg', 8);
    const p = game.player;
    step();
    expect(p.recovering).toBeGreaterThan(0);
    // Pressed inside the hit-stop the dash is buffered, and taken on the first tick the clock gives.
    press('dash');
    expect(stepUntil(() => p.dashing, 0.15)).toBe(true);
    expect(p.recovering).toBe(0);
    expect(occupied.at(-1)).toBe(0);
  });

  it('a man who dies mid-dive leaves a plain fall: no phantom kill, no lock, hands back', () => {
    reset();
    const p = game.player;
    const e = enemy(0.6, 0, -0.4);
    airAt(0, 14, 0);
    press('slide');
    step(6);
    expect(p.dropAssassinating).toBe(true);
    // A teammate's round, a burn: gone before the feet arrive.
    e.alive = false;
    step();
    expect(p.dropAssassinating).toBe(false);
    expect(occupied.at(-1)).toBe(0);
    expect(stepUntil(() => p.grounded, 3)).toBe(true);
    expect(hits).toEqual([]);
    expect(kills).toEqual([]);
    expect(slams).toBe(0);
    expect(p.recovering).toBe(0);
  });

  it('a launch, a death or a teleport mid-dive clears it', () => {
    for (const how of ['launch', 'teleport', 'die'] as const) {
      reset();
      const p = game.player;
      enemy(0.6, 0, -0.4);
      airAt(0, 12, 0);
      press('slide');
      step(3);
      expect(p.dropAssassinating).toBe(true);
      if (how === 'launch') p.launch(new THREE.Vector3(0, 8, 4));
      else if (how === 'teleport') p.teleport(new THREE.Vector3(20, 6, 0), 0);
      else p.takeDamage({ amount: 1000, type: 'true', source: 'test' } as never);
      expect(p.dropAssassinating).toBe(false);
      expect(p.dropAssassinateTarget === null || how === 'launch').toBe(true);
      step(30);
      expect(hits).toEqual([]);
    }
  });
});

describe('air assassination in co-op', () => {
  it('a guest\'s claim of the kill is not cut by the host: the host\'s bossHit makes a boss\'s 900', () => {
    expect(claimClass('air_assassinate_blade', 'slash')).toBe('other');
    expect(claimClass('air_assassinate_slam', 'crush')).toBe('other');
    const eye: Vec = [0, 3, 0];
    const target: Vec = [0.5, 1, 0];
    for (const [source, type] of [['air_assassinate_blade', 'slash'], ['air_assassinate_slam', 'crush']] as const) {
      const claim: HitClaim = { t: 'hit', shot: 0, at: 100, target: 7, weapon: 'smg', origin: eye,
        damage: { amount: 9999, type, source, force: 480, region: 'head', headshotMult: 1, point: [0.5, 1.65, 0], dir: [0, -1, 0] } };
      const v = new ClaimValidator();
      expect(v.check('guest', claim, 120, { eye, target, visible: () => true }).ok).toBe(true);
      expect(claim.damage.amount).toBe(9999);
    }
  });
});

describe('air assassination body layer', () => {
  const D = 1 / 120;
  function source(): MoveSource {
    return {
      alive: true, grounded: false, sliding: false, wallRunning: false, slamming: false, mantling: false, vaulting: false,
      wallSide: 0, pitch: -0.4, yaw: 0, velocity: { x: 0, y: -32, z: 0 }, eye: { y: 6 }, stridePhase: 0,
      mantleProgress: 0, mantleTopY: 0, vaultProgress: 0,
    };
  }
  function hold(a: MoveAnim, s: MoveSource, seconds: number) {
    let roll = 0;
    let off = 0;
    let hand = 0;
    let open = 0;
    let gunPitch = 0;
    for (let t = 0; t < seconds; t += D) {
      a.update(D, s);
      roll = Math.max(roll, Math.abs(a.camRoll));
      off = Math.max(off, Math.abs(a.camX), Math.abs(a.camY));
      hand = Math.max(hand, a.handW);
      open = Math.max(open, a.handOpen);
      gunPitch = Math.min(gunPitch, a.gunPitch);
    }
    return { roll, off, hand, open, gunPitch };
  }

  it('both dives and both finishers: roll and offsets only, in bounds, a pose each, and every channel back to exactly 0', () => {
    ANIM.enabled = true;
    for (const kind of ['blade', 'slam'] as const) {
      const a = new MoveAnim();
      const s = source();
      expect(Object.keys(a).filter(k => k.startsWith('cam')).sort()).toEqual(['camRoll', 'camX', 'camY']);
      s.dropAssassinating = true;
      s.dropKind = kind;
      let r = hold(a, s, 0.4);
      expect(r.roll).toBeGreaterThan(0);
      expect(r.roll).toBeLessThanOrEqual(ANIM.maxRoll);
      expect(r.off).toBeLessThanOrEqual(ANIM.maxOffset);
      expect(r.hand).toBeGreaterThan(0.5);
      // Blade: point down hard. Grab: the gun angled down and aside, the hand open.
      if (kind === 'blade') expect(a.gunPitch).toBeLessThan(-0.6);
      else {
        expect(a.gunPitch).toBeLessThan(-0.3);
        expect(a.gunYaw).toBeGreaterThan(0.1);
        expect(r.open).toBe(1);
      }
      // The finisher, landing the same tick.
      s.dropAssassinating = false;
      s.velocity.y = 0;
      a.landed(40);
      a.dropKilled(kind);
      r = hold(a, s, 0.2);
      expect(r.roll).toBeLessThanOrEqual(ANIM.maxRoll);
      expect(r.off).toBeLessThanOrEqual(ANIM.maxOffset);
      expect(r.gunPitch).toBeLessThan(-0.3);
      s.grounded = true;
      hold(a, s, 1);
      expect(a.idle).toBe(true);
      expect(a.handW).toBe(0);
      expect(a.handOpen).toBe(0);
    }
  });

  it('a dive cut short at any moment still settles to exactly 0', () => {
    for (const kind of ['blade', 'slam'] as const) {
      for (const cut of [0.02, 0.1, 0.25]) {
        const a = new MoveAnim();
        const s = source();
        s.dropAssassinating = true;
        s.dropKind = kind;
        hold(a, s, cut);
        s.dropAssassinating = false;
        const r = hold(a, s, 0.3);
        expect(r.roll).toBeLessThanOrEqual(ANIM.maxRoll);
        s.grounded = true;
        hold(a, s, 1);
        expect(a.idle).toBe(true);
      }
    }
  });
});
