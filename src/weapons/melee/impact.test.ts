/**
 * The katana's blow lands as its blade arrives (docs/proposals/katana-animation.md, decision 1): the row's `impact` share of
 * the swing, handed to the viewmodel, and the camera, the contact and the hidden blade at that moment, not on the click. The
 * numbers here are the plan's (0.28, 0.23, 0.29, the stab 0.31), set for these tests only: the real rows are tuned elsewhere.
 */
import * as THREE from 'three';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { MeleeSwing } from './data';
import { KATANA, MELEE } from './data';
import { SINK, sinkDepth } from './Melee';
import { STAB_SINK } from './stabSink';
import { makeRange, type Range } from '../testkit';
import type { Ctx } from '../../core/contracts';

let r: Range;
const FPS = 120;

/** What the viewmodel and the camera were told, frame by frame. */
const told = { swings: [] as [string, number, number][], contacts: [] as string[], sinks: [] as number[], kicks: [] as number[] };
let ray: boolean;
const targets: (THREE.Object3D | null)[] = [];
/** gore.carry while a test sets it (a stab kill's hold), else the stub's. */
let carry: ((target: unknown, pull: (p: THREE.Vector3, v: THREE.Vector3) => void, share?: number, float?: number) => THREE.Vector3 | null) | null = null;

beforeAll(async () => {
  r = await makeRange();
  const vm = r.ctx.viewmodel as unknown as Record<string, unknown>;
  vm.swing = (move: string, seconds: number, impact = 0) => told.swings.push([move, seconds, impact]);
  vm.contact = (kind: string) => told.contacts.push(kind);
  vm.setSink = (m: number) => told.sinks.push(m);
  vm.setStabBody = (body: THREE.Object3D | null) => targets.push(body);
  (r.ctx.camera as unknown as Record<string, unknown>).kick = () => told.kicks.push(r.ctx.time.elapsed);
  const gore = r.ctx.gore;
  r.ctx.gore = new Proxy(gore, {
    get: (t, k) => (k === 'raycastCharacter'
      ? (_c: unknown, eye: THREE.Vector3, dir: THREE.Vector3) => (ray ? { distance: 2, point: eye.clone().addScaledVector(dir, 2), region: 'chest', bone: 0 } : null)
      : k === 'carry' && carry ? carry : Reflect.get(t, k)),
  }) as Ctx['gore'];
});

const saved = new Map<MeleeSwing, number | undefined>();
function setImpact(row: MeleeSwing, impact: number): void {
  if (!saved.has(row)) saved.set(row, row.impact);
  (row as { impact?: number }).impact = impact;
}

beforeEach(() => {
  r.reset();
  r.player.position.set(0, 0, 0);
  r.player.eye.set(0, 1.6, 0);
  r.player.forward.set(0, 0, -1);
  r.player.velocity.set(0, 0, 0);
  r.weapons.give('sword');
  r.weapons.switchTo('sword');
  r.weapons.katanaSheath.state = 'drawn';
  r.run(0.5);
  told.swings.length = told.contacts.length = told.sinks.length = told.kicks.length = 0;
  targets.length = 0;
  ray = true;
  const chain = MELEE.sword.chain;
  [0.28, 0.23, 0.29].forEach((x, i) => setImpact(chain[i]!, x));
  setImpact(KATANA.stabs[0]!, 0.31);
});

afterEach(() => {
  for (const [row, impact] of saved) (row as { impact?: number }).impact = impact;
  saved.clear();
});

/**
 * Taps slash (`fire`) or light stab (`back` + `fire`) and runs frame by frame until the body is struck: seconds of swing
 * before the blow, counted from the end of the release frame the swing began on (its clock starts there).
 */
function untilStruck(hits: unknown[], action: 'fire' | 'aim' = 'fire', most = 0.5): number {
  if (action === 'aim') r.input.simulate('back', true);
  r.input.simulate('fire', true);
  r.run(1 / FPS, FPS);
  r.input.simulate('fire', false);
  let t = 0;
  for (let i = 0; i < most * FPS && hits.length === 0; i++) {
    r.run(1 / FPS, FPS);
    if (i === 0 && action === 'aim') r.input.simulate('back', false);
    if (i > 0) t += 1 / FPS;
  }
  if (action === 'aim') r.input.simulate('back', false);
  return hits.length ? t : Infinity;
}

/** Loads and releases a heavy long-reach thrust (`S` + hold LMB >= HOLD_THRESHOLD) until the body is struck. */
function untilHeavyThrust(hits: unknown[], most = 0.8): number {
  r.input.simulate('back', true);
  r.input.simulate('fire', true);
  for (let i = 0; i < Math.ceil(0.2 * FPS); i++) r.run(1 / FPS, FPS);
  r.input.simulate('fire', false);
  let t = 0;
  for (let i = 0; i < most * FPS && hits.length === 0; i++) {
    r.run(1 / FPS, FPS);
    if (i === 0) r.input.simulate('back', false);
    if (i > 0) t += 1 / FPS;
  }
  r.input.simulate('back', false);
  return hits.length ? t : Infinity;
}

describe('the katana blow lands as the blade arrives', () => {
  it('passes each row\'s impact to the viewmodel and strikes at that share of the swing', () => {
    const d = r.enemies.add(0, -(1.8 + 0.35));
    const t = untilStruck(d.hits);
    const row = MELEE.sword.chain[0]!;
    expect(told.swings[0]).toEqual([row.move, row.seconds, 0.28]);
    // The blow lands on the first frame at or past 0.28 of the swing's 0.25 s.
    expect(t).toBeGreaterThanOrEqual(0.28 * row.seconds);
    expect(t).toBeLessThanOrEqual(0.28 * row.seconds + 1 / FPS + 1e-9);
  });

  it('a stab lands at its own share', () => {
    const d = r.enemies.add(0, -(2.4 + 0.35));
    const t = untilStruck(d.hits, 'aim');
    expect(told.swings[0]![0]).toBe('stab1');
    expect(told.swings[0]![2]).toBe(0.31);
    expect(t).toBeGreaterThanOrEqual(0.31 * KATANA.stabs[0]!.seconds);
    expect(t).toBeLessThanOrEqual(0.31 * KATANA.stabs[0]!.seconds + 1 / FPS + 1e-9);
  });

  it('with 0 it lands on the release frame, as it always did', () => {
    setImpact(MELEE.sword.chain[0]!, 0);
    const d = r.enemies.add(0, -(1.8 + 0.35));
    r.input.simulate('fire', true);
    r.run(1 / FPS, FPS);
    r.input.simulate('fire', false);
    r.run(1 / FPS, FPS);
    expect(d.hits.length).toBe(1);
    expect(told.swings[0]![2]).toBe(0);
  });

  it('the camera kicks and the blade is told of the contact when the blow lands, once a swing', () => {
    const d = r.enemies.add(0, -(1.8 + 0.35));
    const start = r.ctx.time.elapsed;
    const t = untilStruck(d.hits);
    // Three kicks: the swing's lean against the cut when the swing starts (it has one), then the blade meeting the body
    // (KATANA.hitShake's jolt) and the blow's kick, both on the frame it lands.
    expect(MELEE.sword.chain[0]!.lean).toBeDefined();
    expect(told.kicks).toHaveLength(3);
    expect(told.kicks[2]).toBe(told.kicks[1]);
    expect(told.kicks[0]! - start).toBeCloseTo(2 / FPS, 6);
    // The blow's on its frame (the release frame plus `t`), not the swing start's.
    expect(told.kicks[1]! - start).toBeCloseTo(t + 2 / FPS, 6);
    expect(told.kicks[1]! - start).toBeGreaterThan(3 / FPS);
    r.run(0.3, FPS);
    expect(told.contacts).toEqual(['flesh']);
  });

  it('a wall within reach is a hard contact', () => {
    r.wall(-1.5, 0.3, 'concrete', 40, 2);
    r.player.position.set(40, 0, 0);
    r.player.eye.set(40, 1.6, 0);
    r.input.simulate('fire', true);
    r.run(1 / FPS, FPS);
    r.input.simulate('fire', false);
    r.run(0.3, FPS);
    expect(told.contacts).toEqual(['hard']);
  });
});

describe('the blade hidden in a body', () => {
  it('goes in over SINK.rise, holds, and comes out by the end', () => {
    expect(sinkDepth(0.3, 0.08, 0.07, 0.19, 0.26)).toBe(0);
    expect(sinkDepth(0.3, 0.08, 0.08 + SINK.rise / 2, 0.19, 0.26)).toBeCloseTo(0.15, 6);
    expect(sinkDepth(0.3, 0.08, 0.15, 0.19, 0.26)).toBeCloseTo(0.3, 6);
    expect(sinkDepth(0.3, 0.08, 0.225, 0.19, 0.26)).toBeCloseTo(0.15, 6);
    expect(sinkDepth(0.3, 0.08, 0.26, 0.19, 0.26)).toBe(0);
    expect(sinkDepth(0, 0.08, 0.15, 0.19, 0.26)).toBe(0);
  });

  it.each(['sword', 'greatsword', 'knife'] as const)('%s hides the point on contact, drives deeper, and withdraws', id => {
    r.weapons.give(id);
    r.weapons.switchTo(id);
    r.weapons.katanaSheath.state = 'drawn';
    r.run(0.55, FPS);
    const d = r.enemies.add(0, -1.55, 5000);
    const body = new THREE.Group();
    Object.assign(d.char, { root: body });
    if (id === 'knife') {
      r.input.simulate('aim', true);
      r.run(1 / FPS, FPS);
      r.input.simulate('aim', false);
      for (let i = 0; !d.hits.length && i < 20; i++) r.run(1 / FPS, FPS);
    } else untilStruck(d.hits, 'aim');
    expect(d.hits).toHaveLength(1);
    expect(targets.at(-1)).toBe(body);
    const first = told.sinks.at(-1)!;
    expect(first).toBeGreaterThan(0);
    r.run(0.7, FPS);
    expect(Math.max(...told.sinks)).toBeGreaterThan(first);
    expect(Math.max(...told.sinks)).toBeGreaterThan(id === 'knife' ? 0.12 : 0.5);
    expect(told.sinks.at(-1)).toBe(0);
    expect(targets.at(-1)).toBeNull();
  });

  it('a heavy thrust into a living body runs its authored blade depth in, then pulls it all back out by the end of the move', () => {
    const d = r.enemies.add(0, -(2.6 + 0.35));
    const body = new THREE.Group();
    Object.assign(d.char, { root: body });
    untilHeavyThrust(d.hits);
    r.run(0.7, FPS);
    expect(targets).toContain(body);
    expect(targets.at(-1)).toBeNull();
    // driveSink dedupes deltas < 1e-4 m, so the final tick onto the plateau may sit within 1e-4 of sinkHit/sinkKill.
    expect(Math.max(...told.sinks)).toBeCloseTo(KATANA.heavies.thrust.sinkHit!, 3);
    expect(told.sinks.at(-1)).toBe(0);
  });

  it('a heavy thrust that kills runs deeper in, and the guard and some steel stay in view', () => {
    const d = r.enemies.add(0, -(2.6 + 0.35), 10);
    untilHeavyThrust(d.hits);
    r.run(0.7, FPS);
    expect(Math.max(...told.sinks)).toBeCloseTo(KATANA.heavies.thrust.sinkKill!, 3);
    expect(KATANA.heavies.thrust.sinkKill!).toBeLessThan(0.86 - 0.1);
  });

  it('the pull-out: blood out of the wound back along the blade, the blade bloodier, once; its tear came with the chop at the contact', () => {
    const jets: [THREE.Vector3, THREE.Vector3][] = [];
    const heard: string[] = [];
    const coated: number[] = [];
    const fx = r.ctx.fx;
    const audio = r.ctx.audio as unknown as Record<string, unknown>;
    const vm = r.ctx.viewmodel as unknown as Record<string, unknown>;
    const play = audio.play, spatter = vm.spatter;
    const bloodJet = (at: THREE.Vector3, dir: THREE.Vector3) => jets.push([at.clone(), dir.clone()]);
    const spurts: THREE.Vector3[] = [];
    r.ctx.fx = new Proxy(fx, { get: (t, k) => {
      if (k === 'bloodStab') return (at: THREE.Vector3) => spurts.push(at.clone());
      return k === 'bloodJet' ? bloodJet : Reflect.get(t, k);
    } });
    audio.play = (id: string) => { heard.push(id); };
    vm.spatter = (_at: THREE.Vector3, amount: number, blade: boolean) => { if (blade) coated.push(amount); };
    try {
      const d = r.enemies.add(0, -(2.4 + 0.35));
      const start = r.ctx.time.elapsed + 1 / FPS; // swing begins on the release frame
      untilStruck(d.hits, 'aim');
      expect(spurts).toHaveLength(1);
      let pulledAt = -1;
      for (let i = 0; i < 0.5 * FPS; i++) {
        r.run(1 / FPS, FPS);
        if (pulledAt < 0 && jets.length > 0) pulledAt = r.ctx.time.elapsed - start;
      }
      // The chop and the rip after it, once, as one sound at the contact; never the rip alone at the pull-out.
      expect(heard.filter(id => id === 'katana_stab_in_out')).toHaveLength(1);
      expect(heard).not.toContain('katana_stab_rip');
      // At the hold's end of the move, not at the contact.
      const holdShare = KATANA.stabs[0]!.sinkHold ?? STAB_SINK.hold;
      expect(pulledAt).toBeGreaterThanOrEqual(holdShare * KATANA.stabs[0]!.seconds);
      expect(pulledAt).toBeLessThan(holdShare * KATANA.stabs[0]!.seconds + 4 / FPS);
      // The pull-out's jet (the last), back toward the player: against the view.
      expect(spurts).toHaveLength(2);
      const [at, dir] = jets.at(-1)!;
      expect(spurts[1]).toEqual(at);
      expect(dir.dot(r.player.forward)).toBeCloseTo(-1, 6);
      expect(coated).toContain(STAB_SINK.blade.hit);
    } finally {
      r.ctx.fx = fx; audio.play = play; vm.spatter = spatter;
    }
  });

  it('the energy blade\'s cauterized stab goes in as deep and comes out dry and silent', () => {
    const heard: string[] = [];
    const audio = r.ctx.audio as unknown as Record<string, unknown>;
    const play = audio.play;
    audio.play = (id: string) => { heard.push(id); };
    r.weapons.grantMod('swordEnergy');
    r.weapons.fitMod('swordEnergy', true);
    try {
      const d = r.enemies.add(0, -(2.6 + 0.35));
      untilHeavyThrust(d.hits);
      r.run(0.7, FPS);
      expect(Math.max(...told.sinks)).toBeGreaterThanOrEqual(STAB_SINK.hit - 1e-6);
      expect(heard).toContain('katana_energy_sear');
      expect(heard.filter(id => id.startsWith('katana_stab_in_out') || id === 'katana_stab_rip')).toHaveLength(0);
    } finally {
      audio.play = play;
      r.weapons.fitMod('swordEnergy', false);
    }
  });

  it('hides nothing when the blade\'s line on screen misses the body', () => {
    ray = false;
    const d = r.enemies.add(0, -(2.4 + 0.35));
    untilStruck(d.hits, 'aim');
    r.run(0.5, FPS);
    expect(d.hits.length).toBe(1);
    expect(told.sinks.filter(m => m > 0)).toHaveLength(0);
  });

  it('a slash hides nothing', () => {
    const d = r.enemies.add(0, -(1.8 + 0.35));
    untilStruck(d.hits);
    r.run(0.5, FPS);
    expect(told.sinks.filter(m => m > 0)).toHaveLength(0);
  });
});

describe('a stab kill keeps the body on the blade until the pull-out (STAB_SINK.held)', () => {
  type Call = { target: unknown; share: number; v: THREE.Vector3; t: number };
  let calls: Call[];
  let chest: THREE.Vector3;
  let heard: { id: string; t: number }[];
  let play: unknown;
  const audio = () => r.ctx.audio as unknown as Record<string, unknown>;
  beforeEach(() => {
    calls = [];
    heard = [];
    chest = new THREE.Vector3(0, 1.3, -2.95);
    carry = (target, pull, share = 0) => {
      const v = new THREE.Vector3();
      pull(chest, v);
      calls.push({ target, share, v: v.clone(), t: r.ctx.time.elapsed });
      chest.addScaledVector(v, 1 / FPS);
      return chest;
    };
    play = audio().play;
    audio().play = (id: string) => { heard.push({ id, t: r.ctx.time.elapsed }); };
  });
  afterEach(() => {
    carry = null;
    audio().play = play;
    r.player.alive = true;
  });

  it('held from the kill, thrown off toward the player and down on the frame of the pull-out, then left alone', () => {
    const d = r.enemies.add(0, -(2.4 + 0.35), 10);
    untilStruck(d.hits, 'aim');
    expect(d.alive).toBe(false);
    r.run(0.5, FPS);
    expect(calls.length).toBeGreaterThan(5);
    expect(calls.every(c => c.target === d.char)).toBe(true);
    const thrown = calls.filter(c => c.share === 1);
    expect(thrown).toHaveLength(1);
    expect(calls.at(-1)).toBe(thrown[0]);
    // Toward the player (who looks down -z), and falling.
    expect(thrown[0]!.v.z).toBeGreaterThan(1);
    expect(thrown[0]!.v.y).toBeLessThan(0);
    // The kill's chop and rip were heard at the contact, once, before the throw; nothing more at the pull-out.
    const pair = heard.filter(h => h.id === 'katana_stab_in_out_kill');
    expect(pair).toHaveLength(1);
    expect(pair[0]!.t).toBeLessThan(thrown[0]!.t);
    expect(heard.map(h => h.id)).not.toContain('katana_stab_rip');
    // Until then it stayed where the blade had it.
    expect(Math.max(...calls.slice(1, -1).map(c => c.v.length()))).toBeLessThan(0.5);
  });

  it('a stab that does not kill holds nothing', () => {
    const d = r.enemies.add(0, -(2.4 + 0.35));
    untilStruck(d.hits, 'aim');
    r.run(0.5, FPS);
    expect(calls).toHaveLength(0);
  });

  it('the energy blade\'s kill leaves no body to hold', () => {
    r.weapons.grantMod('swordEnergy');
    r.weapons.fitMod('swordEnergy', true);
    try {
      const d = r.enemies.add(0, -(2.4 + 0.35), 10);
      untilStruck(d.hits, 'aim');
      r.run(0.5, FPS);
      expect(calls).toHaveLength(0);
      expect(heard.map(h => h.id).filter(id => id.startsWith('katana_stab_in_out') || id === 'katana_stab_rip')).toHaveLength(0);
    } finally {
      r.weapons.fitMod('swordEnergy', false);
    }
  });

  it('let go, nothing thrown, when the player dies holding it', () => {
    const d = r.enemies.add(0, -(2.4 + 0.35), 10);
    untilStruck(d.hits, 'aim');
    r.run(2 / FPS, FPS);
    const held = calls.length;
    expect(held).toBeGreaterThan(0);
    r.player.alive = false;
    r.run(0.5, FPS);
    expect(calls.length).toBeLessThanOrEqual(held + 1);
    expect(calls.some(c => c.share === 1)).toBe(false);
  });

  it('let go, nothing thrown, when the player puts the blade away', () => {
    r.weapons.give('smg');
    const d = r.enemies.add(0, -(2.4 + 0.35), 10);
    untilStruck(d.hits, 'aim');
    r.run(2 / FPS, FPS);
    const held = calls.length;
    expect(held).toBeGreaterThan(0);
    r.weapons.switchTo('smg');
    r.run(0.5, FPS);
    expect(calls.length).toBeLessThanOrEqual(held + 1);
    expect(calls.some(c => c.share === 1)).toBe(false);
  });
});

describe('the stab\'s blade goes in and out with the hands, not the clock', () => {
  it('a drag after the contact holds the pull-out back to the frame the hands get there', () => {
    const vm = r.ctx.viewmodel as unknown as Record<string, unknown>;
    const swing = vm.swing;
    const a = { swing: null as string | null, swingP: 0 };
    let seconds = 1;
    vm.a = a;
    vm.swing = (move: string, s: number, impact = 0) => {
      told.swings.push([move, s, impact]);
      a.swing = move;
      a.swingP = 0;
      seconds = s;
    };
    let jets = 0;
    const fx = r.ctx.fx;
    r.ctx.fx = new Proxy(fx, { get: (t, k) => (k === 'bloodJet' ? () => { jets++; } : Reflect.get(t, k)) });
    try {
      const d = r.enemies.add(0, -(2.4 + 0.35));
      r.input.simulate('back', true);
      r.input.simulate('fire', true);
      r.run(1 / FPS, FPS);
      r.input.simulate('fire', false);
      /** What the hands showed on each frame (the rig runs after the weapons), and whether the pull-out's jet came on it. */
      const drawn: { p: number; tear: boolean }[] = [];
      let dragged = 0;
      for (let i = 0; i < 0.6 * FPS; i++) {
        const before = jets;
        r.run(1 / FPS, FPS);
        if (i === 0) r.input.simulate('back', false);
        // The rig: half speed for 0.08 s once the blade is in, as a drag (the hands fall behind the clock).
        const drag = told.contacts.length > 0 && dragged < 0.08 * FPS;
        if (drag) dragged++;
        if (a.swing) a.swingP += (drag ? 0.5 : 1) / (seconds * FPS);
        drawn.push({ p: a.swingP, tear: jets > before });
      }
      expect(d.hits.length).toBe(1);
      const at = drawn.findIndex(f => f.tear);
      expect(at).toBeGreaterThan(0);
      const holdShare = KATANA.stabs[0]!.sinkHold ?? STAB_SINK.hold;
      // The tear on the frame the hands reach the pull-out share, not before; the clock alone would have it far sooner.
      expect(drawn[at]!.p).toBeGreaterThanOrEqual(holdShare - 1e-9);
      expect(drawn[at - 1]!.p).toBeLessThan(holdShare);
      expect(at / FPS).toBeGreaterThan(holdShare * KATANA.stabs[0]!.seconds + 3 / FPS);
    } finally {
      r.input.simulate('back', false);
      vm.swing = swing;
      delete vm.a;
      r.ctx.fx = fx;
    }
  });
});
