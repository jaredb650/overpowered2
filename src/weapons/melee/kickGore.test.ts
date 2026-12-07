/**
 * The flying kick's kill gore (owner, 2026-12-06): the roll, its weights, and its place on the co-op wire (`kg` on a `kill`,
 * net/world/hits.ts). The damage model's use of it is in enemies/kicks.test.ts.
 */
import { describe, expect, it } from 'vitest';
import { decodeTree, encodeTree } from '../../net/tree';
import { WORDS } from '../../net/world/pack';
import { kickThrowSpeed } from '../../enemies/damage';
import {
  FLYING_KILL_SOURCES, KICK_GORE_KINDS, KICK_GORE_LIMBS, kickGoreRoll, limbsOf, packKickGore, packKickWire,
  packSplatGore, rollKickGore, rollSplatGore, splatSpeedOfForce, unpackKickGore, unpackKickWire, unpackSplatFromWire,
  unpackSplatGore, wallSplatterSize, type KickGore, type KickSplatGore, type SplatBodyState,
} from './kickGore';
import { KICK_BASE_FORCE, KICK_RULES } from './kickData';

const bits = (n: number): number => { let c = 0; for (let b = n; b; b &= b - 1) c++; return c; };

describe('rollKickGore', () => {
  it('every flying source always rolls one outcome; a ground kick, a bowl and a splat roll none', () => {
    for (const source of FLYING_KILL_SOURCES) {
      for (let uid = 1; uid < 200; uid++) {
        const g = rollKickGore(source, kickGoreRoll(uid))!;
        expect(KICK_GORE_KINDS).toContain(g.kind);
        if (g.kind === 'limbs') expect([1, 2]).toContain(bits(g.limbs));
        else if (g.kind === 'mix') expect(bits(g.limbs)).toBe(1);
        else expect(g.limbs).toBe(0);
      }
    }
    for (const source of ['kick', 'roundhouse', 'legSweep', 'slideTackle', 'kickKnee', 'kickLedge', 'stomp', 'wallSplat', 'bodyBowl', 'smg']) {
      expect(rollKickGore(source, kickGoreRoll(7))).toBeNull();
    }
  });

  it('the same uid rolls the same on every screen', () => {
    for (let uid = 1; uid < 50; uid++) expect(rollKickGore('diveKick', kickGoreRoll(uid))).toEqual(rollKickGore('diveKick', kickGoreRoll(uid)));
  });

  it('weights: about 35 / 25 / 25 / 15; the knee and the dive favour chest and head, the side kick and the boost the limbs', () => {
    const share = (source: string): Record<string, number> => {
      const n: Record<string, number> = { limbs: 0, head: 0, chest: 0, mix: 0 };
      for (let uid = 1; uid <= 4000; uid++) n[rollKickGore(source, kickGoreRoll(uid))!.kind]! += 1 / 4000;
      return n;
    };
    const base = share('tornado');
    expect(base.limbs).toBeCloseTo(0.35, 1);
    expect(base.head).toBeCloseTo(0.25, 1);
    expect(base.chest).toBeCloseTo(0.25, 1);
    expect(base.mix).toBeCloseTo(0.15, 1);
    for (const s of ['flyingKnee', 'diveKick']) {
      const n = share(s);
      expect(n.chest + n.head).toBeGreaterThan(base.chest + base.head + 0.15);
    }
    for (const s of ['sideKick', 'kickBoost']) expect(share(s).limbs).toBeGreaterThan(base.limbs + 0.1);
  });
});

describe('wall splat splatter size and speed-scaled extra damage', () => {
  const wholeBody: SplatBodyState = { hasHead: true, limbs: 0b1111, preferredLimb: -1, canSplit: true };

  it('wall splatter size is ~1.0 m at 10 m/s, ~2.5 m at 40+ m/s, and rises monotonically with speed', () => {
    expect(wallSplatterSize(10)).toBeCloseTo(1.0, 2);
    expect(wallSplatterSize(40)).toBeCloseTo(2.5, 2);
    expect(wallSplatterSize(60)).toBeCloseTo(2.5, 2);
    let prev = wallSplatterSize(5);
    for (const v of [10, 15, 20, 28, 35, 40]) {
      const cur = wallSplatterSize(v);
      expect(cur).toBeGreaterThan(prev);
      prev = cur;
    }
    expect(splatSpeedOfForce(185)).toBeCloseTo(18.5, 5);
  });

  it('v < 12 m/s produces splatter only (no head burst, no limbs, no split)', () => {
    for (const v of [0, 6, 10, 11.99]) {
      for (let uid = 1; uid <= 50; uid++) {
        expect(rollSplatGore(v, wholeBody, kickGoreRoll(uid))).toEqual({ head: false, limbs: 0, split: false });
      }
    }
  });

  it('12 <= v < 28 m/s produces exactly one extra wound: ~45% head burst else 1 limb, prefers wall-side limb, never bursts missing head', () => {
    let heads = 0;
    const N = 4000;
    const withSide: SplatBodyState = { hasHead: true, limbs: 0b1111, preferredLimb: 2 /* legL */, canSplit: true };
    for (let uid = 1; uid <= N; uid++) {
      const o = rollSplatGore(20, withSide, kickGoreRoll(uid));
      expect(o.split).toBe(false);
      if (o.head) {
        expect(o.limbs).toBe(0);
        heads++;
      } else {
        expect(bits(o.limbs)).toBe(1);
        expect(o.limbs).toBe(1 << 2);
      }
    }
    expect(heads / N).toBeCloseTo(0.45, 1);

    const headless: SplatBodyState = { hasHead: false, limbs: 0b1010, preferredLimb: 3, canSplit: true };
    for (let uid = 1; uid <= 200; uid++) {
      const o = rollSplatGore(18, headless, kickGoreRoll(uid));
      expect(o.head).toBe(false);
      expect(o.split).toBe(false);
      expect(o.limbs).toBe(1 << 3);
    }

    const stripped: SplatBodyState = { hasHead: false, limbs: 0, preferredLimb: -1, canSplit: true };
    expect(rollSplatGore(20, stripped, kickGoreRoll(5))).toEqual({ head: false, limbs: 0, split: false });
  });

  it('v >= 28 m/s bursts a remaining head, plus 1–2 limbs or ~15% split in half (never both)', () => {
    let splits = 0;
    let oneLimb = 0;
    let twoLimbs = 0;
    const N = 4000;
    for (let uid = 1; uid <= N; uid++) {
      const o = rollSplatGore(43, wholeBody, kickGoreRoll(uid));
      expect(o.head).toBe(true);
      if (o.split) {
        expect(o.limbs).toBe(0);
        splits++;
      } else {
        const c = bits(o.limbs);
        expect([1, 2]).toContain(c);
        if (c === 1) oneLimb++;
        else twoLimbs++;
      }
    }
    expect(splits / N).toBeCloseTo(0.15, 1);
    expect(oneLimb).toBeGreaterThan(500);
    expect(twoLimbs).toBeGreaterThan(500);

    // Head already gone: never head burst; canSplit false: never split.
    const noHeadNoSplit: SplatBodyState = { hasHead: false, limbs: 0b0011, preferredLimb: 1, canSplit: false };
    for (let uid = 1; uid <= 200; uid++) {
      const o = rollSplatGore(35, noHeadNoSplit, kickGoreRoll(uid));
      expect(o.head).toBe(false);
      expect(o.split).toBe(false);
      expect([1, 2]).toContain(bits(o.limbs));
      expect(o.limbs & ~0b0011).toBe(0);
    }
  });
});

describe('the kick gore on the co-op wire', () => {
  it('packs every outcome into a small whole number and back', () => {
    expect(packKickGore(null)).toBe(0);
    expect(unpackKickGore(0)).toBeNull();
    expect(unpackKickGore(undefined)).toBeNull();
    for (const kind of KICK_GORE_KINDS) {
      for (let mask = 0; mask < 1 << KICK_GORE_LIMBS.length; mask++) {
        const g: KickGore = { kind, limbs: mask };
        const wire = packKickGore(g);
        expect(Number.isInteger(wire)).toBe(true);
        expect(wire).toBeGreaterThan(0);
        expect(wire).toBeLessThan(128);
        const back = unpackKickGore(wire);
        const valid = (kind === 'limbs' || kind === 'mix') === (mask !== 0);
        expect(back).toEqual(valid ? g : null);
      }
    }
    expect(limbsOf(packKickGore({ kind: 'limbs', limbs: 0b1010 }) >> 3)).toEqual(['armR', 'legR']);
  });

  it('refuses junk', () => {
    for (const junk of [-1, 0.5, 128, 1e9, 'x', null, {}, [3], 8 /* kind 0 with limbs */, 5 /* kind 5 */, 1 /* limbs without a limb */, 2 | 8 /* head with a limb */]) {
      expect(unpackKickGore(junk)).toBeNull();
    }
  });

  it('packs and unpacks wall splat outcomes cleanly and rejects invalid bitmasks', () => {
    const cases: KickSplatGore[] = [
      { head: false, limbs: 0, split: false },
      { head: true, limbs: 0, split: false },
      { head: false, limbs: 0b0100, split: false },
      { head: true, limbs: 0b1010, split: false },
      { head: false, limbs: 0, split: true },
      { head: true, limbs: 0, split: true },
    ];
    for (const s of cases) {
      const packed = packSplatGore(s);
      expect(unpackSplatGore(packed)).toEqual(s);
      const wire = packKickWire(null, s);
      const both = unpackKickWire(wire);
      expect(both?.kill).toBeNull();
      expect(both?.splat).toEqual(packed === 0 ? null : s);
      expect(unpackSplatFromWire(wire)).toEqual(s);
    }
    // Combined kill + splat wire round-trip
    const kill: KickGore = { kind: 'mix', limbs: 0b0010 };
    const splat: KickSplatGore = { head: true, limbs: 0b0100, split: false };
    const combined = packKickWire(kill, splat);
    expect(unpackKickWire(combined)).toEqual({ kill, splat });

    // Reject junk: split + limbs, >2 limbs, out-of-range
    for (const bad of [-1, 0.5, 64, 32 | 2 /* split + limb */, 0b1110 /* 3 limbs */, 'bad', null]) {
      expect(unpackSplatGore(bad)).toBeNull();
    }
  });

  it('a kill event with its `kg` and a `ksplat` event cross the packed tree exactly', () => {
    const room = new Uint8Array(4096);
    const kill = { t: 'kill', uid: 41, id: 'trooper', at: [1, 0, -3], yaw: 0.5, gib: false, by: 0, head: false, k: 1024, kg: packKickGore({ kind: 'mix', limbs: 4 }), d: [3, 2, 0, 0, 0, -127, 650, 3000, 0, 'flyingKnee', 0] };
    const end = encodeTree(kill, room, 0, room.length, WORDS);
    expect(end).toBeGreaterThan(0);
    const back = decodeTree(room.slice(0, end), WORDS) as typeof kill;
    expect(back).toEqual(kill);
    expect(unpackKickGore(back.kg)).toEqual({ kind: 'mix', limbs: 4 });
    const { kg: _gone, ...old } = kill;
    expect(unpackKickGore((old as { kg?: number }).kg)).toBeNull();

    // Lethal wallSplat kill carrying splat outcome in `kg`
    const splatOut: KickSplatGore = { head: true, limbs: 0b0101, split: false };
    const wallKill = { ...kill, kg: packKickWire(null, splatOut) };
    const wEnd = encodeTree(wallKill, room, 0, room.length, WORDS);
    expect(wEnd).toBeGreaterThan(0);
    const wBack = decodeTree(room.slice(0, wEnd), WORDS) as typeof wallKill;
    expect(wBack).toEqual(wallKill);
    expect(unpackSplatFromWire(wBack.kg)).toEqual(splatOut);

    // Kick-killed corpse wall splat (`ksplat`) message
    const ksplat = { t: 'ksplat', uid: 41, at: [0.5, 1.2, -6], n: 131328, v: 430, kg: packSplatGore({ head: true, limbs: 0, split: true }) };
    const sEnd = encodeTree(ksplat, room, 0, room.length, WORDS);
    expect(sEnd).toBeGreaterThan(0);
    const sBack = decodeTree(room.slice(0, sEnd), WORDS) as typeof ksplat;
    expect(sBack).toEqual(ksplat);
    expect(unpackSplatGore(sBack.kg)).toEqual({ head: true, limbs: 0, split: true });
  });
});

describe('the flying knee throws comically hard (owner, 2026-12-06)', () => {
  it('a trooper leaves at 145 to 155 m/s (150 ± 5 m/s), 1.6 times or more any other kick at any speed', () => {
    const knee = kickThrowSpeed('flyingKnee', KICK_BASE_FORCE.flyingKnee!);
    expect(knee).toBeGreaterThanOrEqual(145);
    expect(knee).toBeLessThanOrEqual(155);
    for (const [source, base] of Object.entries(KICK_BASE_FORCE)) {
      if (source === 'flyingKnee') continue;
      const most = kickThrowSpeed(source, base * KICK_RULES.speedScale.max);
      expect(knee, source).toBeGreaterThanOrEqual(1.6 * most);
    }
  });
});
