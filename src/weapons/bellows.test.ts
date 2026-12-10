/**
 * The Bellows (weapon id `autoclave`): its row and what the shop and co-op know of it; the shockwave's cone, damage and
 * push; the draw's take, carry, drop and throw as a state machine, with what it may and may not lift; a friend's Bellows,
 * which hurts nothing; and, on real Rapier ragdolls, gore's side of it: a throw that flies and lands, a directed blast, and
 * a carry that brings a corpse to the hold point.
 */
import * as THREE from 'three';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { lookup } from '../audio/catalog';
import { humanoidRig, HumanoidBone as B } from '../characters/rig';
import { weaponWares } from '../contracts/shop/data';
import { CG, type CorpseHit, type Ctx, type DamageInfo } from '../core/contracts';
import type { EnemyInstance } from '../core/gameplay';
import { FINAL_WAVE } from '../enemies/commander/adaptations';
import { createGoreSystem, GoreTuning, type Gore } from '../gore/index';
import type { Rag } from '../gore/rag';
import { HUMAN_MASS } from '../gore/rigInfo';
import { TestDummy } from '../gore/testDummy';
import { limitsOf } from '../net/authority';
import { Physics } from '../physics/Physics';
import { makeCtx } from '../sandbox/harness';
import { WEAPONS as WEAPON_HUD } from '../ui/data';
import { Bellows, BELLOWS_SOUNDS } from './bellows';
import { BELLOWS, bellowsLifts, WEAPONS } from './data';
import { familyOfSlot } from './families';
import { REMOTE_FX } from './watch';

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const EYE = v(0, 1.6, 0);
const AHEAD = v(0, 0, -1);
const MUZZLE = v(0.2, 1.45, -0.5);
const DT = 1 / 60;

interface Mock extends EnemyInstance {
  def: { mass: number; machine?: boolean };
  /** Gore has it down: set by the stand-in damage model when the draw's hit lands on a body it can lift. */
  down: boolean;
}

function enemy(uid: number, at: [number, number, number], o: Partial<{ hp: number; boss: boolean; mass: number; machine: boolean }> = {}): Mock {
  const center = v(...at);
  return {
    uid, id: 'trooper', char: { root: new THREE.Group() } as unknown as EnemyInstance['char'], position: center.clone(), velocity: v(0, 0, 0),
    center, yaw: 0, health: o.hp ?? 70, maxHealth: o.hp ?? 70, armor: 0, alive: true, score: 100, isBoss: o.boss ?? false, frozen: 0,
    burning: 0, machine: o.machine ?? false, def: { mass: o.mass ?? 0, machine: o.machine }, down: false,
  };
}

/** A stand-in game: enemies that take hits, a gore that records what it was asked, a wall at `wall` metres or none. */
function world(enemies: Mock[], o: { wall?: number | null; onAim?: Mock | null; corpse?: CorpseHit | null; grip?: boolean } = {}) {
  const hits: { e: Mock; d: DamageInfo }[] = [];
  const calls = { knock: 0, punt: 0, cone: 0, carry: 0, fling: [] as { target: unknown; impulse: THREE.Vector3 }[], aloft: [] as number[], breaks: 0, sounds: [] as string[], markers: [] as string[], loops: 0 };
  const state = { wall: o.wall ?? null as number | null, onAim: o.onAim ?? null as Mock | null, corpse: o.corpse ?? null as CorpseHit | null, grip: o.grip ?? true, carryAlive: true };
  const held = v(0, 1, -4);
  const ctx = {
    time: { elapsed: 10, dt: DT },
    enemies: {
      get alive() { return enemies; },
      query(_c: THREE.Vector3, _r: number, out: EnemyInstance[]) {
        out.length = 0;
        for (const e of enemies) out.push(e);
        return out.length;
      },
      raycast: () => (state.onAim ? { enemy: state.onAim, distance: state.onAim.center.distanceTo(EYE), point: state.onAim.center, normal: AHEAD, bone: 2, region: 'chest' } : null),
      applyDamage(e: EnemyInstance, d: DamageInfo) {
        const m = e as Mock;
        hits.push({ e: m, d: { ...d, point: d.point.clone(), dir: d.dir.clone() } });
        m.health -= d.amount;
        if (m.health <= 0) m.alive = false;
        // The damage model's part: the draw's hit takes a body it can lift off its feet.
        else if (d.type === BELLOWS.seizeType && state.grip && bellowsLifts(m)) m.down = true;
        return { dealt: d.amount, killed: !m.alive, headshot: false, severed: [], blocked: false };
      },
    },
    gore: {
      downed: (char: unknown) => (enemies.find(e => e.char === char)?.down ? { center: held, standing: false } : null),
      raycastCorpses: () => state.corpse,
      carry(_t: unknown, pull: (p: THREE.Vector3, vel: THREE.Vector3) => void) {
        if (!state.carryAlive) return null;
        calls.carry++;
        pull(held, v(0, 0, 0));
        return held;
      },
      fling(target: unknown, impulse: THREE.Vector3) {
        // The weapon's own copy of a corpse hit is reused: what it named at the throw is kept.
        calls.fling.push({ target: target && typeof target === 'object' && 'handle' in target ? { ...target } : target, impulse: impulse.clone() });
        return true;
      },
      aloft: (_c: unknown, lie: number) => { calls.aloft.push(lie); },
      punt: () => { calls.punt++; return 2; },
      centerOf: () => false,
    },
    physics: {
      coneImpulse: () => { calls.cone++; return 3; },
      raycastInto(_o: THREE.Vector3, dir: THREE.Vector3, max: number, mask: number, out: { distance: number; point: THREE.Vector3; collider?: unknown }) {
        // The wall stands across the aim; the floor is not asked about here.
        if (state.wall === null || (mask & CG.World) === 0 || dir.y < -0.9 || state.wall > max) return false;
        out.distance = state.wall;
        out.collider = { handle: 7 };
        return true;
      },
    },
    world: { objects: { damageExplosive: (_c: unknown, amount: number) => { calls.breaks++; calls.knock = amount; return false; } } },
    audio: {
      play: (id: string) => { calls.sounds.push(id); },
      layer: (layers: readonly { id: string }[]) => { for (const l of layers) calls.sounds.push(l.id); },
      startLoop: (id: string) => { calls.loops++; calls.sounds.push(id); return { alive: true, setVolume() {}, setPitch() {}, setPosition() {}, stop() {} }; },
    },
    hud: { hitMarker: (kind: string) => { calls.markers.push(kind); } },
    fx: {}, render: {}, camera: {},
  } as unknown as Ctx;
  return { ctx, hits, calls, state, held };
}

/** `frames` frames with the trigger and the right button as given. The trigger is a press: down on the first frame only. */
function run(b: Bellows, frames: number, o: { fire?: boolean; hold?: boolean; wheel?: number } = {}): void {
  for (let i = 0; i < frames; i++) b.update(DT, (o.fire ?? false) && i === 0, o.hold ?? false, i === 0 ? o.wheel ?? 0 : 0, EYE, AHEAD, MUZZLE);
}

describe('the Bellows, as the game knows it', () => {
  const def = WEAPONS.autoclave;

  it('is the old microwave gun\'s id under a new name, on key 7 under the Lance, and takes no ammunition', () => {
    expect(def.name).toBe('BELLOWS');
    expect(WEAPON_HUD.autoclave.name).toBe('Bellows');
    expect(def.slot).toBe(7);
    expect(familyOfSlot(7)).toEqual(['lance', 'autoclave']);
    expect(def.bellows).toBe(true);
    expect(def.magSize).toBe(0);
    expect(def.reserve).toBe(0);
    // No spread: it is not a shotgun, and nothing here is scattered.
    expect(def.spread).toBe(0);
    expect(def.ads).toBeUndefined();
  });

  it('is sold before round 10 of Endless Humans, with a catalogue line that says what it does', () => {
    const ware = weaponWares('outpost').autoclave!;
    expect(ware.wave).toBeLessThan(FINAL_WAVE);
    expect(ware.wave).toBeGreaterThan(0);
    expect(weaponWares('crucible').autoclave!.wave).toBeGreaterThanOrEqual(ware.wave);
    expect(ware.price).toBeGreaterThan(0);
    expect(ware.lore).toMatch(/pressure instrument/);
    expect(ware.lore).not.toMatch(/microwave|boil/i);
  });

  it('makes only sounds the catalogue has', () => {
    for (const l of [...BELLOWS_SOUNDS.punt, ...BELLOWS_SOUNDS.launch]) expect(lookup(l.id), l.id).toBeDefined();
    for (const id of [BELLOWS_SOUNDS.grab, BELLOWS_SOUNDS.drop, BELLOWS_SOUNDS.deny, BELLOWS_SOUNDS.loop]) expect(lookup(id), id).toBeDefined();
  });

  it('is drawn for the other players by a Bellows of their own, and the host checks its hits as a gun\'s', () => {
    expect(REMOTE_FX.autoclave.kind).toBe('bellows');
    const limits = limitsOf('autoclave')!;
    expect(limits.fastest).toBeCloseTo(def.interval);
    expect(limits.damage).toBe(def.damage);
    expect(limits.instakill).toBe(false);
  });

  it('lifts men and nothing heavier: no boss, no machine, nothing as heavy as a Brute', () => {
    expect(bellowsLifts(enemy(1, [0, 1, -5]))).toBe(true);
    expect(bellowsLifts(enemy(2, [0, 1, -5], { mass: 0.35 }))).toBe(true);
    expect(bellowsLifts(enemy(3, [0, 1, -5], { mass: 0.8 }))).toBe(false);
    expect(bellowsLifts(enemy(4, [0, 1, -5], { boss: true }))).toBe(false);
    expect(bellowsLifts(enemy(5, [0, 1, -5], { machine: true }))).toBe(false);
  });
});

describe('the shockwave', () => {
  const def = WEAPONS.autoclave;

  it('hits every living body in its cone once, harder the nearer, and throws it up and away', () => {
    const near = enemy(1, [0, 1.2, -3], { hp: 500 });
    const far = enemy(2, [1, 1.2, -10], { hp: 500 });
    const w = world([near, far]);
    const b = new Bellows(w.ctx);
    run(b, 1, { fire: true });
    expect(b.did.punt).toBe(true);
    expect(w.hits.map(h => h.e.uid).sort()).toEqual([1, 2]);
    const [a, c] = [w.hits.find(h => h.e === near)!.d, w.hits.find(h => h.e === far)!.d];
    for (const d of [a, c]) {
      expect(d.type).toBe(BELLOWS.puntType);
      expect(d.source).toBe('autoclave');
      expect(d.severMult).toBe(0);
      expect(d.dir.length()).toBeCloseTo(1, 5);
      // Away from the muzzle, and up.
      expect(d.dir.z).toBeLessThan(-0.5);
      expect(d.dir.y).toBeGreaterThan(0.2);
    }
    expect(a.amount).toBeGreaterThan(c.amount);
    expect(a.amount).toBeLessThanOrEqual(def.damage);
    expect(c.amount).toBeGreaterThanOrEqual(def.damage * BELLOWS.edgeDamage);
    expect(a.force).toBeGreaterThan(c.force);
    expect(c.force).toBeGreaterThanOrEqual(def.force * BELLOWS.edgeForce);
    expect(w.calls.markers).toEqual(['body']);
  });

  it('kills a Trooper at close range and leaves a heavier man alive', () => {
    const trooper = enemy(1, [0, 1.2, -3], { hp: 70 });
    const brute = enemy(2, [0.5, 1.2, -3], { hp: 260, mass: 0.8 });
    const w = world([trooper, brute]);
    const b = new Bellows(w.ctx);
    run(b, 1, { fire: true });
    expect(trooper.alive).toBe(false);
    expect(brute.alive).toBe(true);
    expect(b.stats.kills).toBe(1);
    expect(w.calls.markers).toEqual(['kill']);
  });

  it('leaves alone what is behind, beside, out of range, or behind a wall; and takes what is at its feet', () => {
    const behind = enemy(1, [0, 1.2, 6]);
    const beside = enemy(2, [8, 1.2, -4]);
    const out = enemy(3, [0, 1.2, -BELLOWS.range - 2]);
    const atFeet = enemy(4, [1.2, 1.2, 0.6]);
    const w = world([behind, beside, out, atFeet]);
    run(new Bellows(w.ctx), 1, { fire: true });
    expect(w.hits.map(h => h.e.uid)).toEqual([4]);
    const walled = world([enemy(5, [0, 1.2, -8])], { wall: 4 });
    run(new Bellows(walled.ctx), 1, { fire: true });
    expect(walled.hits).toHaveLength(0);
  });

  it('throws the dead and the loose with one call each, knocks what its lines meet once each, and waits out its pause', () => {
    const w = world([], { wall: 5 });
    const b = new Bellows(w.ctx);
    run(b, 1, { fire: true });
    expect(w.calls.punt).toBe(1);
    expect(w.calls.cone).toBe(1);
    // Five lines meet the same thing: one knock, of a round's weight.
    expect(w.calls.breaks).toBe(1);
    expect(w.calls.knock).toBe(BELLOWS.breakDamage);
    // Nothing within reach: nothing is knocked.
    const open = world([], { wall: BELLOWS.breakReach + 3 });
    run(new Bellows(open.ctx), 1, { fire: true });
    expect(open.calls.breaks).toBe(0);
    expect(b.stats.thrown).toBe(2);
    expect(b.stats.loose).toBe(3);
    for (const l of BELLOWS_SOUNDS.punt) expect(w.calls.sounds).toContain(l.id);
    // A second pull inside the pause does nothing; after it, it fires again.
    run(b, 1, { fire: true });
    expect(b.stats.punts).toBe(1);
    run(b, Math.ceil(def.interval / DT) + 1);
    run(b, 1, { fire: true });
    expect(b.stats.punts).toBe(2);
  });

  it('multiplies its damage by what perks multiply the gun\'s by', () => {
    const e = enemy(1, [0, 1.2, -3], { hp: 5000 });
    const w = world([e]);
    new Bellows(w.ctx).update(DT, true, false, 0, EYE, AHEAD, MUZZLE, 2);
    const plain = world([enemy(2, [0, 1.2, -3], { hp: 5000 })]);
    new Bellows(plain.ctx).update(DT, true, false, 0, EYE, AHEAD, MUZZLE, 1);
    expect(w.hits[0]!.d.amount).toBeCloseTo(plain.hits[0]!.d.amount * 2, 5);
  });
});

describe('the draw: take, carry, drop, throw', () => {
  it('takes a living body off its feet with its own hit, then carries it by gore, limp and held down', () => {
    const e = enemy(1, [0, 1.2, -6]);
    const w = world([e], { onAim: e });
    const b = new Bellows(w.ctx);
    run(b, 1, { hold: true });
    expect(w.hits).toHaveLength(1);
    expect(w.hits[0]!.d.type).toBe(BELLOWS.seizeType);
    expect(w.hits[0]!.d.amount).toBe(BELLOWS.seizeDamage);
    expect(e.alive).toBe(true);
    expect(b.holding).toBe(true);
    expect(b.heldKind).toBe('enemy');
    expect(b.heldUid).toBe(1);
    expect(b.did.grabbed).toBe(true);
    expect(w.calls.sounds).toContain(BELLOWS_SOUNDS.grab);
    run(b, 10, { hold: true });
    // No second hit: it is carried, every frame, and kept from getting up in the hand.
    expect(w.hits).toHaveLength(1);
    expect(w.calls.carry).toBeGreaterThanOrEqual(10);
    expect(w.calls.aloft.every(lie => lie === BELLOWS.heldLie)).toBe(true);
    expect(b.status).toMatch(/^HOLDING/);
  });

  it('brings a fresh take in to its carrying distance, and the wheel moves it between its least and most', () => {
    const e = enemy(1, [0, 1.2, -9]);
    const w = world([e], { onAim: e });
    const b = new Bellows(w.ctx);
    run(b, 1, { hold: true });
    expect(b.dist).toBeGreaterThan(BELLOWS.holdDist);
    run(b, 90, { hold: true });
    expect(b.dist).toBeCloseTo(BELLOWS.holdDist, 5);
    run(b, 1, { hold: true, wheel: -2 });
    expect(b.dist).toBeCloseTo(BELLOWS.holdDist + 2 * BELLOWS.holdStep, 5);
    run(b, 1, { hold: true, wheel: -100 });
    expect(b.dist).toBe(BELLOWS.holdMax);
    run(b, 1, { hold: true, wheel: 100 });
    expect(b.dist).toBe(BELLOWS.holdMin);
    // The wheel's word stands: it is not reeled back to the default.
    run(b, 30, { hold: true });
    expect(b.dist).toBe(BELLOWS.holdMin);
  });

  it('drops it when the button comes up: it falls where it is and lies a moment', () => {
    const e = enemy(1, [0, 1.2, -6]);
    const w = world([e], { onAim: e });
    const b = new Bellows(w.ctx);
    run(b, 5, { hold: true });
    run(b, 1);
    expect(b.holding).toBe(false);
    expect(b.did.dropped).toBe(true);
    expect(b.stats.drops).toBe(1);
    expect(w.calls.aloft.at(-1)).toBe(BELLOWS.dropLie);
    expect(w.calls.fling).toHaveLength(0);
    expect(e.alive).toBe(true);
  });

  it('throws a living body with a hit of its own along the aim, and will not take another until the button comes up', () => {
    const e = enemy(1, [0, 1.2, -6], { hp: 500 });
    const w = world([e], { onAim: e });
    const b = new Bellows(w.ctx);
    run(b, 5, { hold: true });
    run(b, 1, { hold: true, fire: true });
    expect(b.did.launch).toBe(true);
    expect(b.holding).toBe(false);
    const d = w.hits.at(-1)!.d;
    expect(d.type).toBe(BELLOWS.puntType);
    expect(d.amount).toBe(BELLOWS.launchDamage);
    expect(d.force).toBe(BELLOWS.launchForce);
    expect(d.dir.z).toBeLessThan(-0.9);
    for (const l of BELLOWS_SOUNDS.launch) expect(w.calls.sounds).toContain(l.id);
    // Still holding the button down: nothing is taken, however long.
    run(b, 60, { hold: true });
    expect(b.holding).toBe(false);
    expect(b.stats.grabs).toBe(1);
    run(b, 1);
    run(b, 1, { hold: true });
    expect(b.holding).toBe(true);
  });

  it('cannot lift a boss, a machine or a Brute: it says so, hurts nothing, and waits for the button to come up', () => {
    for (const o of [{ boss: true }, { machine: true }, { mass: 0.8 }]) {
      const e = enemy(1, [0, 1.2, -6], o);
      const w = world([e], { onAim: e });
      const b = new Bellows(w.ctx);
      run(b, 30, { hold: true });
      expect(b.holding).toBe(false);
      expect(w.hits).toHaveLength(0);
      expect(b.stats.denied).toBe(1);
      expect(b.status).toBe('TOO HEAVY TO LIFT');
      expect(w.calls.sounds).toContain(BELLOWS_SOUNDS.deny);
    }
  });

  it('says it has no grip on a body its hit could not take off its feet', () => {
    const e = enemy(1, [0, 1.2, -6]);
    const w = world([e], { onAim: e, grip: false });
    const b = new Bellows(w.ctx);
    run(b, 5, { hold: true });
    expect(b.holding).toBe(false);
    expect(w.hits).toHaveLength(1);
    expect(b.status).toBe('NO GRIP');
  });

  it('takes a corpse by the bone under the crosshair, with no hit, and throws it by gore', () => {
    const corpse: CorpseHit = { distance: 5, point: v(0, 0.3, -5), normal: v(0, 1, 0), handle: { a: 'body' }, bone: B.shinL, region: 'shinL' };
    const w = world([], { corpse });
    const b = new Bellows(w.ctx);
    run(b, 5, { hold: true });
    expect(b.holding).toBe(true);
    expect(b.heldKind).toBe('corpse');
    expect(b.heldUid).toBe(0);
    expect(w.hits).toHaveLength(0);
    run(b, 1, { hold: true, fire: true });
    expect(w.calls.fling).toHaveLength(1);
    expect((w.calls.fling[0]!.target as CorpseHit).handle).toBe(corpse.handle);
    expect((w.calls.fling[0]!.target as CorpseHit).bone).toBe(B.shinL);
    expect(w.calls.fling[0]!.impulse.length()).toBeCloseTo(BELLOWS.launchForce, 3);
    expect(w.calls.fling[0]!.impulse.z).toBeLessThan(-BELLOWS.launchForce * 0.9);
  });

  it('does not take an organ or a sliced half, which have nothing to hold them by', () => {
    const w = world([], { corpse: { distance: 5, point: v(0, 0.3, -5), normal: v(0, 1, 0), handle: {}, bone: -1, region: 'chest' } });
    const b = new Bellows(w.ctx);
    run(b, 5, { hold: true });
    expect(b.holding).toBe(false);
  });

  it('carries on with the same body when it dies in the hand, and lets go when the body is gone', () => {
    const e = enemy(1, [0, 1.2, -6]);
    const w = world([e], { onAim: e });
    const b = new Bellows(w.ctx);
    run(b, 5, { hold: true });
    e.alive = false;
    e.down = false;
    run(b, 3, { hold: true });
    expect(b.holding).toBe(true);
    expect(b.heldKind).toBe('corpse');
    w.state.carryAlive = false;
    run(b, 1, { hold: true });
    expect(b.holding).toBe(false);
    expect(b.did.dropped).toBe(true);
  });

  it('lets go of a body caught too long behind something, and of everything when the gun leaves the hand', () => {
    const e = enemy(1, [0, 1.2, -6]);
    const w = world([e], { onAim: e });
    const b = new Bellows(w.ctx);
    run(b, 2, { hold: true });
    // The body is 20 m from where it is wanted, and stays there.
    w.held.set(0, 1, -30);
    run(b, Math.ceil(BELLOWS.strainSeconds / DT) + 3, { hold: true });
    expect(b.holding).toBe(false);
    w.held.set(0, 1, -4);
    run(b, 1);
    run(b, 3, { hold: true });
    expect(b.holding).toBe(true);
    b.idle(DT);
    expect(b.holding).toBe(false);
    expect(w.calls.aloft.at(-1)).toBe(BELLOWS.dropLie);
  });

  it('holds what it carries short of a wall', () => {
    const e = enemy(1, [0, 1.2, -6]);
    const w = world([e], { onAim: e });
    const b = new Bellows(w.ctx);
    run(b, 1, { hold: true });
    w.state.wall = 3;
    let wanted = 0;
    const carry = (w.ctx.gore as unknown as { carry: (t: unknown, pull: (p: THREE.Vector3, vel: THREE.Vector3) => void) => THREE.Vector3 }).carry;
    (w.ctx.gore as unknown as { carry: typeof carry }).carry = (t, pull) => {
      // Where the spring pulls a body at rest at the eye is the way to the hold point.
      const vel = v(0, 0, 0);
      pull(EYE.clone(), vel);
      wanted = vel.z;
      return carry(t, pull);
    };
    run(b, 1, { hold: true });
    // 3 m of wall less the margin: the pull is toward a point under 3 m out, not 6.
    expect(wanted).toBeLessThan(0);
    expect(-wanted / (BELLOWS.spring * DT)).toBeLessThan(3);
  });
});

describe('a friend\'s Bellows, on this screen', () => {
  it('shows their shockwave and throws this screen\'s dead with it, hurting nothing', () => {
    const e = enemy(1, [0, 1.2, -3]);
    const w = world([e]);
    const b = new Bellows(w.ctx, true);
    b.shown(EYE, AHEAD, MUZZLE, false);
    expect(w.hits).toHaveLength(0);
    expect(w.calls.punt).toBe(1);
    expect(w.calls.cone).toBe(1);
    // The host's own screen breaks the furniture, once.
    expect(w.calls.breaks).toBe(0);
    expect(b.stats.pulses).toBe(1);
  });

  it('carries the enemy they named once it is down here, and never knocks it down itself', () => {
    const e = enemy(7, [0, 1.2, -6]);
    const w = world([e]);
    const b = new Bellows(w.ctx, true);
    b.watch(7, 5);
    b.follow(DT, EYE, AHEAD, MUZZLE);
    // Standing: this screen waits for the host's word that it fell.
    expect(b.holding).toBe(false);
    expect(w.hits).toHaveLength(0);
    e.down = true;
    b.follow(DT, EYE, AHEAD, MUZZLE);
    expect(b.holding).toBe(true);
    expect(b.heldUid).toBe(7);
    expect(b.dist).toBe(5);
    expect(w.hits).toHaveLength(0);
  });

  it('will not carry for them what they could not lift, or what is nowhere near them', () => {
    const heavy = enemy(1, [0, 1.2, -6], { mass: 0.8 });
    heavy.down = true;
    const far = enemy(2, [0, 1.2, -80]);
    far.down = true;
    const w = world([heavy, far]);
    const b = new Bellows(w.ctx, true);
    b.watch(1, 5);
    b.follow(DT, EYE, AHEAD, MUZZLE);
    expect(b.holding).toBe(false);
    b.watch(2, 5);
    b.follow(DT, EYE, AHEAD, MUZZLE);
    expect(b.holding).toBe(false);
  });

  it('lets go when they say so, when their word stops coming, and throws with them', () => {
    const e = enemy(7, [0, 1.2, -6]);
    e.down = true;
    const w = world([e]);
    const b = new Bellows(w.ctx, true);
    b.watch(7, 5);
    b.follow(DT, EYE, AHEAD, MUZZLE);
    expect(b.holding).toBe(true);
    b.unwatch();
    expect(b.holding).toBe(false);
    b.watch(7, 5);
    b.follow(DT, EYE, AHEAD, MUZZLE);
    expect(b.holding).toBe(true);
    // A second without another word from them.
    for (let i = 0; i < 70; i++) b.follow(DT, EYE, AHEAD, MUZZLE);
    expect(b.holding).toBe(false);
    b.watch(7, 5);
    b.follow(DT, EYE, AHEAD, MUZZLE);
    b.shown(EYE, AHEAD, MUZZLE, true);
    expect(b.holding).toBe(false);
    expect(w.calls.fling).toHaveLength(1);
    expect(w.hits).toHaveLength(0);
  });

  it('carries the corpse on their aim when what they carry is dead', () => {
    const corpse: CorpseHit = { distance: 5, point: v(0, 0.3, -5), normal: v(0, 1, 0), handle: { a: 'body' }, bone: B.chest, region: 'chest' };
    const w = world([], { corpse });
    const b = new Bellows(w.ctx, true);
    b.watch(0, 4);
    b.follow(DT, EYE, AHEAD, MUZZLE);
    expect(b.holding).toBe(true);
    expect(b.heldKind).toBe('corpse');
  });
});

describe('gore\'s side of it, on real ragdolls', () => {
  const rig = humanoidRig('test');
  const scene = new THREE.Scene();
  let physics: Physics;
  let ctx: Ctx;
  let gore: Gore;
  const sounds: string[] = [];

  const frame = (): void => {
    ctx.time.tick(DT);
    physics.step(ctx.time.dt);
    gore.update();
  };
  const frames = (n: number): void => { for (let i = 0; i < n; i++) frame(); };
  const chainOf = (c: TestDummy): Rag => (gore as unknown as { owned: Map<TestDummy, { rag: Rag }> }).owned.get(c)!.rag;
  /** A dead body lying at rest at `x`, `z`. */
  const corpse = (x: number, z: number): TestDummy => {
    const c = new TestDummy(rig);
    c.root.position.set(x, 0, z);
    scene.add(c.root);
    c.root.updateMatrixWorld(true);
    gore.ragdoll(c);
    return c;
  };

  beforeAll(async () => {
    physics = await Physics.create();
    ctx = makeCtx({
      physics,
      render: { scene, decals: { add() {}, splat() {}, clear() {} } } as unknown as Ctx['render'],
    });
    ctx.events.on('gore:impact', p => { sounds.push(p.kind); });
    gore = createGoreSystem(ctx);
    gore.init();
    physics.addStaticBox(v(0, -0.5, 0), v(80, 0.5, 80), null, 'concrete');
    physics.flushQueries();
  });

  beforeEach(() => {
    gore.clear();
    sounds.length = 0;
  });

  it('throws a body whole at the speed the push gives its weight, and it flies, lands and is heard landing', () => {
    const c = corpse(0, 0);
    frames(90);
    const rag = chainOf(c);
    const from = rag.center.clone();
    sounds.length = 0;
    const push = v(0, 0.35, -1).normalize().multiplyScalar(1200);
    expect(gore.fling(c, push)).toBe(true);
    // Every part leaves together, at impulse / mass (times the tempo dial's share): the hips exactly, the limbs within what
    // their own throw adds (`MuscleState.kick`).
    const speed = (1200 / Math.max(rag.info.mass, rag.mass)) * rag.throwScale;
    const speedOf = (i: number) => { const vel = rag.parts[i]!.body.linvel(); return Math.hypot(vel.x, vel.y, vel.z); };
    expect(Math.abs(speedOf(0) - speed)).toBeLessThan(0.4);
    for (let i = 0; i < rag.parts.length; i++) expect(Math.abs(speedOf(i) - speed)).toBeLessThan(2.5);
    let top = 0;
    for (let i = 0; i < 240; i++) {
      frame();
      top = Math.max(top, rag.center.y);
    }
    expect(top).toBeGreaterThan(from.y + 0.4);
    expect(from.z - rag.center.z).toBeGreaterThan(4);
    expect(rag.center.y).toBeLessThan(1);
    expect(sounds.length).toBeGreaterThan(0);
  });

  it('caps a throw at its top speed, however hard the push', () => {
    const c = corpse(0, 0);
    frames(60);
    const rag = chainOf(c);
    gore.fling(c, v(0, 0, -1e6));
    const vel = rag.parts[0]!.body.linvel();
    expect(Math.hypot(vel.x, vel.y, vel.z)).toBeCloseTo(GoreTuning.flingMax * rag.throwScale, 1);
    expect(HUMAN_MASS).toBeGreaterThan(50);
  });

  it('throws the dead in the cone and leaves the ones outside it lying', () => {
    const ahead = corpse(0, -4);
    const behind = corpse(0, 5);
    const beside = corpse(9, -3);
    frames(120);
    const at = (c: TestDummy) => chainOf(c).center.clone();
    const was = [ahead, behind, beside].map(at);
    const thrown = gore.punt(EYE, AHEAD, BELLOWS.range, BELLOWS.coneCos, WEAPONS.autoclave.force, BELLOWS.near, BELLOWS.edgeForce, BELLOWS.lift);
    expect(thrown).toBe(1);
    frames(120);
    expect(was[0]!.z - at(ahead).z).toBeGreaterThan(3);
    expect(at(behind).distanceTo(was[1]!)).toBeLessThan(0.3);
    expect(at(beside).distanceTo(was[2]!)).toBeLessThan(0.3);
  });

  it('leaves alone a body `spare` names (a friend\'s kick on the host spares what its own kick tracker follows)', () => {
    const kept = corpse(-0.6, -4);
    const other = corpse(0.6, -4);
    frames(120);
    const at = (c: TestDummy) => chainOf(c).center.clone();
    const was = [kept, other].map(at);
    const asked: unknown[] = [];
    const spare = (char: unknown, handle: unknown): boolean => {
      asked.push(handle);
      return char === kept;
    };
    const thrown = gore.punt(EYE, AHEAD, BELLOWS.range, BELLOWS.coneCos, WEAPONS.autoclave.force, BELLOWS.near, BELLOWS.edgeForce, BELLOWS.lift, undefined, spare);
    expect(asked.length).toBeGreaterThanOrEqual(2);
    expect(thrown).toBe(1);
    frames(120);
    expect(at(kept).distanceTo(was[0]!)).toBeLessThan(0.3);
    expect(was[1]!.z - at(other).z).toBeGreaterThan(2);
  });

  it('carries a corpse by the bone it was taken by to a point in the air, and holds it there', () => {
    const c = corpse(0, -4);
    frames(120);
    const lies = chainOf(c).center;
    const hit = gore.raycastCorpses(v(lies.x, 3, lies.z), v(0, -1, 0), 6);
    expect(hit).not.toBeNull();
    const held: CorpseHit = { ...hit!, point: hit!.point.clone(), normal: hit!.normal.clone() };
    const want = v(1.5, 1.6, -4);
    let lift = 0;
    const pull = (p: THREE.Vector3, vel: THREE.Vector3): void => {
      lift = Math.min(40, Math.max(-12, lift + (want.y - p.y) * 70 * DT));
      vel.x += ((want.x - p.x) * BELLOWS.spring - vel.x * BELLOWS.damping) * DT;
      vel.y += ((want.y - p.y) * BELLOWS.spring - vel.y * BELLOWS.damping + lift) * DT;
      vel.z += ((want.z - p.z) * BELLOWS.spring - vel.z * BELLOWS.damping) * DT;
    };
    let at: THREE.Vector3 | null = null;
    for (let i = 0; i < 150; i++) {
      at = gore.carry(held, pull, BELLOWS.carryShare, BELLOWS.carryFloat);
      expect(at).not.toBeNull();
      frame();
    }
    expect(at!.distanceTo(want)).toBeLessThan(0.35);
    // The rest of it hangs from that bone: off the floor, and within a body's length of it.
    const rag = chainOf(c);
    expect(rag.center.y).toBeGreaterThan(0.5);
    expect(rag.center.distanceTo(want)).toBeLessThan(1.6);
    // Let go, it falls and comes to rest on the floor.
    frames(200);
    expect(rag.center.y).toBeLessThan(0.6);
  });

  it('has nothing to carry or throw once the body is gone', () => {
    const c = corpse(0, -4);
    frames(30);
    const lies = chainOf(c).center;
    const hit = gore.raycastCorpses(v(lies.x, 3, lies.z), v(0, -1, 0), 6)!;
    const held: CorpseHit = { ...hit, point: hit.point.clone(), normal: hit.normal.clone() };
    gore.clear();
    expect(gore.carry(held, () => {})).toBeNull();
    expect(gore.fling(held, v(0, 0, -900))).toBe(false);
    expect(gore.fling(c, v(0, 0, -900))).toBe(false);
    expect(gore.centerOf(c, v(0, 0, 0))).toBe(false);
  });
});
