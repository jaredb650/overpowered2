/**
 * The katana's flurry held on the blade (owner, 2026-12-06): each of stabs 1 to 5 is the owner's chop alone and pushes
 * nothing, the man stays where the first stab met him, a body a stab kills is carried on the blade to the last stab's pull-out,
 * and the last stab is the chop with the one pull-out after it. And no katana move sets off the kicks' impact burst.
 */
import * as THREE from 'three';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CATALOG } from '../../audio/catalog';
import type { Ctx } from '../../core/contracts';
import type { MeleeFx } from '../../core/gameplay';
import { makeRange, type Dummy, type Range } from '../testkit';
import { KATANA } from './data';
import { SINK } from './Melee';
import { FLURRY_SINK, STAB_SINK, flurrySinkDepth } from './stabSink';
import { FLURRY_STABS } from '../viewmodels/models/swordClip';

let r: Range;
const FPS = 120;
const N = KATANA.flurryStabs;

const told = { swings: [] as string[], sinks: [] as { t: number; m: number }[] };
let carry: ((target: unknown, pull: (p: THREE.Vector3, v: THREE.Vector3) => void, share?: number, float?: number) => THREE.Vector3 | null) | null = null;
let heard: { id: string; t: number }[];
let fx: { k: string; t: number; radius?: number }[];
let play: unknown;

beforeAll(async () => {
  r = await makeRange();
  const vm = r.ctx.viewmodel as unknown as Record<string, unknown>;
  vm.swing = (move: string) => told.swings.push(move);
  vm.setSink = (m: number) => told.sinks.push({ t: r.ctx.time.elapsed, m });
  const gore = r.ctx.gore;
  r.ctx.gore = new Proxy(gore, {
    get: (t, k) => (k === 'raycastCharacter'
      ? (_c: unknown, eye: THREE.Vector3, dir: THREE.Vector3) => ({ point: eye.clone().addScaledVector(dir, 2), region: 'chest', bone: 0 })
      : k === 'carry' && carry ? carry : Reflect.get(t, k)),
  }) as Ctx['gore'];
  const real = r.ctx.fx;
  r.ctx.fx = new Proxy(real, {
    get: (t, k) => {
      if (k === 'thrust') return (_at: THREE.Vector3, _dir: THREE.Vector3, radius: number) => fx.push({ k, radius, t: r.ctx.time.elapsed });
      if (k === 'bloodStab') return () => fx.push({ k, t: r.ctx.time.elapsed });
      if (k === 'kickBurst') return () => { fx.push({ k: 'kickBurst', t: r.ctx.time.elapsed }); return true; };
      if (k === 'dashStreaks') return () => { fx.push({ k: 'dashStreaks', t: r.ctx.time.elapsed }); };
      if (k === 'ring') return () => { fx.push({ k: 'ring', t: r.ctx.time.elapsed }); };
      return Reflect.get(t, k);
    },
  }) as Ctx['fx'];
});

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
  told.swings.length = told.sinks.length = 0;
  heard = [];
  fx = [];
  const audio = r.ctx.audio as unknown as Record<string, unknown>;
  play = audio.play;
  audio.play = (id: string) => { heard.push({ id, t: r.ctx.time.elapsed }); };
});

afterEach(() => {
  (r.ctx.audio as unknown as Record<string, unknown>).play = play;
  carry = null;
});

function press(action: 'fire' | 'aim', seconds: number): void {
  if (action === 'aim') r.input.simulate('back', true);
  r.input.simulate('fire', true);
  r.run(1 / FPS, FPS);
  r.input.simulate('fire', false);
  r.run(1 / FPS, FPS);
  if (action === 'aim') r.input.simulate('back', false);
  for (let i = 0; i < seconds * FPS; i++) r.run(1 / FPS, FPS);
}

/**
 * Slash, stab, then the flurry's stab on `d`, `health` set just before it (the slash and the stab have had their go). Answers
 * the time the flurry started.
 */
function flurry(d: Dummy, health: number, ready?: () => void): number {
  press('fire', 0.3);
  // The opening stab over (0.4 s), still inside the chain's 0.7 s: the flurry starts on the release tap, nothing of the stab left.
  press('aim', 0.5);
  d.health = d.maxHealth = health;
  d.alive = true;
  d.hits.length = 0;
  heard.length = 0;
  fx.length = 0;
  told.sinks.length = 0;
  ready?.();
  const start = r.ctx.time.elapsed;
  press('aim', 0.9);
  expect(told.swings.at(-1)).toBe('flurry');
  return start;
}

const ahead = (surface: number): Dummy => r.enemies.add(0, -(surface + 0.35));
const CONTACT = /^katana_(flurry_hit|stab_in_out|stab_out|stab_rip)/;

describe('the flurry\'s sound', () => {
  it('stabs 1 to 5 are the owner\'s chop alone, the last the chop and the one pull-out after it', () => {
    const d = ahead(1.2);
    flurry(d, 1e9);
    expect(d.hits.filter(h => h.source === 'sword_flurry')).toHaveLength(N);
    const ids = heard.filter(h => CONTACT.test(h.id)).map(h => h.id);
    expect(ids).toEqual([...Array(N - 1).fill('katana_flurry_hit'), 'katana_stab_in_out']);
    // The six chops in order, each at its own stab.
    const t = heard.filter(h => CONTACT.test(h.id)).map(h => h.t);
    for (let i = 1; i < t.length; i++) expect(t[i]! - t[i - 1]!).toBeGreaterThan(0.05);
  });

  it('a chop alone is the owner\'s chop and no pull-out, cut where the next stab lands; the single stab keeps its pair', () => {
    for (const id of ['katana_flurry_hit', 'katana_flurry_hit_kill']) {
      const layers = CATALOG.get(id)!.layers!;
      expect(layers.map(l => l.id)).toEqual(['katana_stab_hit']);
      expect(layers[0]!.delay ?? 0).toBe(0);
      expect(layers[0]!.duration).toBeGreaterThan(0.09);
      expect(layers[0]!.duration).toBeLessThan(0.116);
    }
    expect(CATALOG.get('katana_stab_in_out')!.layers!.map(l => l.id)).toEqual(['katana_stab_hit', 'katana_stab_rip']);
  });

  it('a body killed on stab 2 is held: stabs 3 to 5 chop into it, the last is the kill\'s chop and its pull-out', () => {
    carry = (_t, pull) => { const p = new THREE.Vector3(0, 1.3, -1.6); pull(p, new THREE.Vector3()); return p; };
    const d = ahead(1.2);
    const row = KATANA.moves.flurry.swing;
    flurry(d, 75 * row.mult * 1.5);
    expect(d.alive).toBe(false);
    const ids = heard.filter(h => CONTACT.test(h.id)).map(h => h.id);
    expect(ids).toEqual(['katana_flurry_hit', 'katana_flurry_hit_kill', 'katana_flurry_hit_kill', 'katana_flurry_hit_kill', 'katana_flurry_hit_kill', 'katana_stab_in_out_kill']);
  });

  it('teammates are told the same sounds (melee:fx `sound`), one a stab', () => {
    const said: string[] = [];
    const off = r.ctx.events.on('melee:fx', (e: MeleeFx) => { if (e.kind === 'sound' && CONTACT.test(e.look)) said.push(e.look); });
    (r.ctx as unknown as { coop?: unknown }).coop = {};
    try {
      flurry(ahead(1.2), 1e9, () => { said.length = 0; });
    } finally {
      (r.ctx as unknown as { coop?: unknown }).coop = undefined;
      off();
    }
    expect(said).toEqual([...Array(N - 1).fill('katana_flurry_hit'), 'katana_stab_in_out']);
  });
});

describe('no push-back during the flurry', () => {
  it('stabs 1 to 5 push nothing; the last lets a living man go along the blade, the line its hole is bored on', () => {
    const d = ahead(1.2);
    flurry(d, 1e9);
    const stabs = d.hits.filter(h => h.source === 'sword_flurry');
    expect(stabs).toHaveLength(N);
    for (const h of stabs.slice(0, -1)) expect(h.force).toBeLessThan(0.01);
    const last = stabs.at(-1)!;
    expect(last.force).toBe(FLURRY_SINK.release);
    // Away from the player (who looks down -z), along the blade like every stab: turned round, it bored his hole into the air.
    expect(last.dir.z).toBeLessThan(-0.5);
  });

  it('a last stab that kills pushes nothing either: the pull-out throws the body', () => {
    carry = (_t, pull) => { const p = new THREE.Vector3(0, 1.3, -1.6); pull(p, new THREE.Vector3()); return p; };
    const d = ahead(1.2);
    flurry(d, 75 * KATANA.moves.flurry.swing.mult * (N - 0.5));
    const stabs = d.hits.filter(h => h.source === 'sword_flurry');
    expect(stabs).toHaveLength(N);
    expect(d.alive).toBe(false);
    for (const h of stabs) expect(h.force).toBeLessThan(0.01);
    expect(KATANA.moves.flurry.swing.fling).toBeUndefined();
  });
});

describe('held on the blade through the flurry', () => {
  type Call = { share: number; v: THREE.Vector3; t: number };
  let calls: Call[];
  let chest: THREE.Vector3;
  beforeEach(() => {
    calls = [];
    chest = new THREE.Vector3(0, 1.3, -1.6);
    carry = (_t, pull, share = 0) => {
      const v = new THREE.Vector3();
      pull(chest, v);
      calls.push({ share, v: v.clone(), t: r.ctx.time.elapsed });
      chest.addScaledVector(v, 1 / FPS);
      return chest;
    };
  });

  it('each stab sinks the blade a short way in and out with the hands, the last SINK\'s', () => {
    flurry(ahead(1.2), 1e9);
    expect(fx.filter(f => f.k === 'bloodStab')).toHaveLength(2 * N);
    expect(fx.filter(f => f.k === 'thrust')).toHaveLength(N);
    // Five short sinks to FLURRY_SINK.hit and back to 0, then the last stab's deeper one.
    const m = told.sinks.map(s => s.m);
    let peaks = 0;
    let up = false;
    for (const x of m) {
      if (!up && x > 0.15) { peaks++; up = true; }
      if (x < 0.01) up = false;
    }
    expect(peaks).toBe(N);
    // Sampled a frame at a time: near SINK.hit, never past it.
    expect(Math.max(...m)).toBeGreaterThan(SINK.hit - 0.03);
    expect(Math.max(...m)).toBeLessThanOrEqual(SINK.hit + 1e-9);
    expect(m.at(-1)).toBe(0);
  });

  it('a body killed on stab 2 is carried to the last stab\'s pull-out, then thrown off toward the player and down, once', () => {
    const d = ahead(1.2);
    const start = flurry(d, 75 * KATANA.moves.flurry.swing.mult * 1.5);
    expect(d.alive).toBe(false);
    expect(calls.length).toBeGreaterThan(20);
    const thrown = calls.filter(c => c.share === 1);
    expect(thrown).toHaveLength(1);
    expect(calls.at(-1)).toBe(thrown[0]);
    const row = KATANA.moves.flurry.swing;
    // At the last stab's pull-out, 0.9 of the move, not the stab hold's 0.5 s cap.
    expect(thrown[0]!.t - start).toBeGreaterThanOrEqual(SINK.pull.flurry * row.seconds);
    expect(thrown[0]!.t - start).toBeLessThan(row.seconds + 3 / FPS);
    expect(thrown[0]!.v.z).toBeCloseTo(STAB_SINK.held.back, 6);
    expect(thrown[0]!.v.y).toBeCloseTo(-STAB_SINK.held.down, 6);
    // Until then it stayed where the blade had it.
    expect(Math.max(...calls.slice(1, -1).map(c => c.v.length()))).toBeLessThan(0.5);
    // The deeper kill sink in the held body.
    expect(Math.max(...told.sinks.map(s => s.m))).toBeGreaterThan(SINK.kill - 0.03);
    expect(Math.max(...told.sinks.map(s => s.m))).toBeLessThanOrEqual(SINK.kill + 1e-9);
  });

  it('teammates hold it for the rest of the move (melee:fx `hold` with its seconds) and see it let go (`pull`)', () => {
    const kinds: { kind: string; x: number }[] = [];
    let held: { a: THREE.Vector3; b: THREE.Vector3 } | null = null;
    const off = r.ctx.events.on('melee:fx', (e: MeleeFx) => {
      if (e.kind === 'hold') held = { a: e.a.clone(), b: e.b.clone() };
      if (e.kind === 'hold' || e.kind === 'pull') kinds.push({ kind: e.kind, x: e.x });
    });
    (r.ctx as unknown as { coop?: unknown }).coop = {};
    const d = ahead(1.2);
    try {
      flurry(d, 75 * KATANA.moves.flurry.swing.mult * 1.5, () => { kinds.length = 0; });
    } finally {
      (r.ctx as unknown as { coop?: unknown }).coop = undefined;
      off();
    }
    expect(kinds.map(k => k.kind)).toEqual(['hold', 'pull']);
    // Told at his chest, along the line from the eye through it: a teammate's ray down it meets the body.
    expect(held!.a.distanceTo(d.center)).toBeLessThan(1e-6);
    expect(held!.b.dot(d.center.clone().sub(r.player.eye).normalize())).toBeCloseTo(1, 6);
    expect(kinds[0]!.x).toBeGreaterThan(STAB_SINK.held.cap);
    expect(kinds[0]!.x).toBeLessThanOrEqual(FLURRY_SINK.cap);
  });

  it('a living man is not carried: the pull-out only lets him go', () => {
    flurry(ahead(1.2), 1e9);
    expect(calls).toHaveLength(0);
  });

  it('the short sink: in over the thrust, held through the stick, out as the hands cross back', () => {
    const F = FLURRY_STABS;
    const j = 2;
    expect(flurrySinkDepth(0.2, j, F.out[j]! - F.thrust)).toBe(0);
    expect(flurrySinkDepth(0.2, j, F.out[j]!)).toBeCloseTo(0.2, 9);
    expect(flurrySinkDepth(0.2, j, F.out[j]! + F.stick)).toBeCloseTo(0.2, 9);
    expect(flurrySinkDepth(0.2, j, F.out[j + 1]! - F.thrust)).toBe(0);
    // The last stab is SINK's, not this.
    expect(flurrySinkDepth(0.2, N - 1, F.out[N - 1]!)).toBe(0);
    expect(F.out).toHaveLength(N);
  });
});

describe('no katana move sets off the kicks\' impact burst', () => {
  /** Inputs that spell each move (combo.ts), as melee.test.ts does. */
  const MOVES: Record<string, string> = { slashes: 'sss', stab: 't', cleave: 'sst', tornado: 'ssst', wave: 'tts', flurry: 'stt' };
  for (const [name, inputs] of Object.entries(MOVES)) {
    for (const health of [1e9, 30]) {
      it(`${name} on ${health > 1e6 ? 'a man it does not kill' : 'a man it kills'}`, () => {
        carry = (_t, pull) => { const p = new THREE.Vector3(0, 1.3, -1.6); pull(p, new THREE.Vector3()); return p; };
        const bursts: unknown[] = [];
        const off = r.ctx.events.on('melee:fx', (e: MeleeFx) => { if (e.kind === 'kickBurst') bursts.push(e); });
        (r.ctx as unknown as { coop?: unknown }).coop = {};
        try {
          ahead(1.2).health = health;
          r.enemies.add(1.5, -1.5).health = health;
          r.enemies.add(0, 1.6).health = health;
          for (const k of inputs) press(k === 's' ? 'fire' : 'aim', 0.3);
          for (let i = 0; i < FPS; i++) r.run(1 / FPS, FPS);
        } finally {
          (r.ctx as unknown as { coop?: unknown }).coop = undefined;
          off();
        }
        expect(fx.filter(f => f.k === 'kickBurst')).toHaveLength(0);
        expect(bursts).toHaveLength(0);
        if (name === 'stab' || name === 'flurry') {
          expect(fx.filter(f => f.k === 'thrust')).toHaveLength(name === 'flurry' ? N + 1 : 1);
          expect(fx.filter(f => f.k === 'ring' || f.k === 'dashStreaks')).toHaveLength(0);
        }
      });
    }
  }

  it('draws a small pulse on a miss and a smaller one per flurry jab, without blood', () => {
    press('fire', 0.3);
    press('aim', 0.5);
    press('aim', 0.9);
    expect(told.swings.at(-1)).toBe('flurry');
    expect(fx.map(f => f.k)).toEqual(Array(N + 1).fill('thrust'));
    expect(fx[0]!.radius).toBeLessThan(0.3);
    for (const jab of fx.slice(1)) {
      expect(jab.radius).toBeGreaterThan(0);
      expect(jab.radius).toBeLessThan(fx[0]!.radius!);
    }
  });
});

describe('the crosshair off him', () => {
  it('a flurry whose crosshair misses the body still holds the kill and pulls out of it; only the sink is not drawn', () => {
    const calls: number[] = [];
    carry = (_t, pull, share = 0) => { const p = new THREE.Vector3(0, 1.3, -1.6); pull(p, new THREE.Vector3()); calls.push(share); return p; };
    const gore = r.ctx.gore;
    r.ctx.gore = new Proxy(gore, { get: (t, k) => (k === 'raycastCharacter' ? () => null : Reflect.get(t, k)) }) as Ctx['gore'];
    try {
      const d = ahead(1.2);
      flurry(d, 75 * KATANA.moves.flurry.swing.mult * 1.5);
      expect(d.alive).toBe(false);
      expect(calls.filter(x => x === 1)).toHaveLength(1);
      expect(heard.filter(h => CONTACT.test(h.id)).map(h => h.id).at(-1)).toBe('katana_stab_in_out_kill');
      expect(told.sinks.filter(x => x.m > 0)).toHaveLength(0);
    } finally {
      r.ctx.gore = gore;
    }
  });
});

describe('every stab pokes its own hole (owner, 2026-12-06: "I noticed only 1 hole spawned")', () => {
  const apart = (pts: THREE.Vector3[]) => {
    let least = Infinity;
    for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) least = Math.min(least, pts[i]!.distanceTo(pts[j]!));
    return least;
  };

  it('the six stabs go into a living man at six places, at least 6 cm apart, each hit with its own point and line', () => {
    const d = ahead(1.2);
    flurry(d, 1e9);
    const stabs = d.hits.filter(h => h.source === 'sword_flurry');
    expect(stabs).toHaveLength(N);
    expect(apart(stabs.map(h => h.point))).toBeGreaterThan(0.055);
    // Every one a trunk hit along the blade, away from the player: the line its hole is bored along.
    for (const h of stabs) expect(h.dir.z).toBeLessThan(-0.5);
  });

  it('a body killed on stab 2 takes stabs 3 to 6 on the blade as hits on the dead, each its own place, told to teammates', () => {
    const corpse: { point: THREE.Vector3; dir: THREE.Vector3; source: string; severMult?: number; force: number }[] = [];
    const told: THREE.Vector3[] = [];
    carry = (_t, pull) => { const p = new THREE.Vector3(0, 1.3, -1.6); pull(p, new THREE.Vector3()); return p; };
    const gore = r.ctx.gore;
    r.ctx.gore = new Proxy(gore, {
      get: (t, k) => (k === 'raycastCorpses'
        ? (o: THREE.Vector3, dir: THREE.Vector3) => ({ distance: 1.6, point: o.clone().addScaledVector(dir, 1.6), normal: dir.clone().negate(), handle: 'body', bone: 2, region: 'chest' })
        : k === 'damageCorpse'
          ? (_h: unknown, dmg: { point: THREE.Vector3; dir: THREE.Vector3; source: string; severMult?: number; force: number }) => { corpse.push({ ...dmg, point: dmg.point.clone(), dir: dmg.dir.clone() }); }
          : Reflect.get(t, k)),
    }) as Ctx['gore'];
    const off = r.ctx.events.on('melee:fx', (e: MeleeFx) => { if (e.kind === 'stab') told.push(e.a.clone()); });
    (r.ctx as unknown as { coop?: unknown }).coop = {};
    try {
      const d = ahead(1.2);
      flurry(d, 75 * KATANA.moves.flurry.swing.mult * 1.5, () => { told.length = 0; corpse.length = 0; });
      expect(d.alive).toBe(false);
      expect(d.hits.filter(h => h.source === 'sword_flurry')).toHaveLength(2);
      expect(corpse).toHaveLength(N - 2);
      expect(told).toHaveLength(N - 2);
      for (const c of corpse) {
        expect(c.source).toBe('sword_flurry');
        // Nothing cut off the held body, and no push off the blade.
        expect(c.severMult).toBe(0);
        expect(c.force).toBeLessThan(0.01);
      }
      expect(apart(corpse.map(c => c.point))).toBeGreaterThan(0.055);
    } finally {
      r.ctx.gore = gore;
      (r.ctx as unknown as { coop?: unknown }).coop = undefined;
      off();
    }
  });

  it('a flurry whose lines cross a side-on arm bores both the arm and the torso and tells teammates', () => {
    const d = ahead(1.0);
    // Position the dummy's humanoid rig at d.position, turned side-on (left arm facing the player at +Z).
    const rig = d.char.rig;
    const root = new THREE.Group();
    root.position.copy(d.position);
    root.rotation.y = -Math.PI / 2;
    for (let i = 0; i < rig.bones.length; i++) {
      const def = rig.bones[i]!;
      const b = d.char.bones[i]!;
      b.position.set(def.offset[0], def.offset[1], def.offset[2]);
      b.rotation.set(0, 0, 0);
      if (def.parent < 0) root.add(b);
      else d.char.bones[def.parent]!.add(b);
    }
    // Hang the left arm down across the side of the chest facing the player.
    d.char.bones[5]!.rotation.set(0, 0, -0.35);
    d.char.bones[6]!.rotation.set(0, 0, -0.15);
    root.updateMatrixWorld(true);

    const extraWounds: { bone: number; source: string; dir: THREE.Vector3 }[] = [];
    const toldStabs: { bone: number; uid?: number }[] = [];
    const gore = r.ctx.gore;
    r.ctx.gore = new Proxy(gore, {
      get: (t, k) => (k === 'wound'
        ? (_c: unknown, dmg: { bone?: number; source: string; dir: THREE.Vector3 }) => {
          extraWounds.push({ bone: dmg.bone ?? -1, source: dmg.source, dir: dmg.dir.clone() });
          return false;
        }
        : Reflect.get(t, k)),
    }) as Ctx['gore'];
    const off = r.ctx.events.on('melee:fx', (e: MeleeFx) => {
      if (e.kind === 'stab') toldStabs.push({ bone: Math.round(e.y), uid: e.uid });
    });
    (r.ctx as unknown as { coop?: unknown }).coop = {};
    try {
      flurry(d, 1e9, () => { extraWounds.length = 0; toldStabs.length = 0; });
      expect(d.hits.filter(h => h.source === 'sword_flurry')).toHaveLength(N);
      expect(extraWounds.length).toBeGreaterThan(0);
      for (const w of extraWounds) {
        expect(w.source).toBe('sword_flurry');
        expect([5, 6, 8, 9]).toContain(w.bone);
        expect(w.dir.z).toBeLessThan(-0.5);
      }
      expect(toldStabs).toHaveLength(extraWounds.length);
      for (const s of toldStabs) {
        expect(s.uid).toBe(d.uid);
        expect([5, 6, 8, 9]).toContain(s.bone);
      }
    } finally {
      r.ctx.gore = gore;
      (r.ctx as unknown as { coop?: unknown }).coop = undefined;
      off();
    }
  });

  it('a single stab that hits a forearm with the torso behind it bores both; an arm off to the side bores only 1', () => {
    const d = ahead(1.0);
    const rig = d.char.rig;
    const root = new THREE.Group();
    root.position.copy(d.position);
    for (let i = 0; i < rig.bones.length; i++) {
      const def = rig.bones[i]!;
      const b = d.char.bones[i]!;
      b.position.set(def.offset[0], def.offset[1], def.offset[2]);
      b.rotation.set(0, 0, 0);
      if (def.parent < 0) root.add(b);
      else d.char.bones[def.parent]!.add(b);
    }
    root.updateMatrixWorld(true);
    const chestPos = new THREE.Vector3().setFromMatrixPosition(d.char.bones[2]!.matrixWorld);
    const extraWounds: { bone: number; source: string }[] = [];
    const gore = r.ctx.gore;
    r.ctx.gore = new Proxy(gore, {
      get: (t, k) => (k === 'raycastCharacter'
        ? () => ({ distance: 1.0, point: new THREE.Vector3(chestPos.x, chestPos.y, chestPos.z + 0.25), normal: new THREE.Vector3(0, 0, 1), bone: 6, region: 'forearmL' })
        : k === 'wound'
          ? (_c: unknown, dmg: { bone?: number; source: string }) => { extraWounds.push({ bone: dmg.bone ?? -1, source: dmg.source }); return false; }
          : Reflect.get(t, k)),
    }) as Ctx['gore'];
    try {
      r.player.eye.set(0, chestPos.y, 0);
      r.player.forward.set(0, 0, -1);
      d.health = d.maxHealth = 1e9;
      d.hits.length = 0;
      press('aim', 0.5);
      expect(d.hits.filter(h => h.source === 'sword_stab')).toHaveLength(1);
      expect(extraWounds).toHaveLength(1);
      expect(extraWounds[0]!.source).toBe('sword_stab');
      expect([0, 1, 2]).toContain(extraWounds[0]!.bone);
    } finally {
      r.ctx.gore = gore;
    }
  });
});
