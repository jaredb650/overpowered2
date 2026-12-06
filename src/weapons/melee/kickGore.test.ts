/**
 * The flying kick's kill gore (owner, 2026-12-06): the roll, its weights, and its place on the co-op wire (`kg` on a `kill`,
 * net/world/hits.ts). The damage model's use of it is in enemies/kicks.test.ts.
 */
import { describe, expect, it } from 'vitest';
import { decodeTree, encodeTree } from '../../net/tree';
import { WORDS } from '../../net/world/pack';
import { kickThrowSpeed } from '../../enemies/damage';
import {
  FLYING_KILL_SOURCES, KICK_GORE_KINDS, KICK_GORE_LIMBS, kickGoreRoll, limbsOf, packKickGore, rollKickGore, unpackKickGore, type KickGore,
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

  it('a kill event with its `kg` crosses the packed tree exactly, and an old kill without it reads as none', () => {
    const room = new Uint8Array(4096);
    const kill = { t: 'kill', uid: 41, id: 'trooper', at: [1, 0, -3], yaw: 0.5, gib: false, by: 0, head: false, k: 1024, kg: packKickGore({ kind: 'mix', limbs: 4 }), d: [3, 2, 0, 0, 0, -127, 650, 3000, 0, 'flyingKnee', 0] };
    const end = encodeTree(kill, room, 0, room.length, WORDS);
    expect(end).toBeGreaterThan(0);
    const back = decodeTree(room.slice(0, end), WORDS) as typeof kill;
    expect(back).toEqual(kill);
    expect(unpackKickGore(back.kg)).toEqual({ kind: 'mix', limbs: 4 });
    const { kg: _gone, ...old } = kill;
    expect(unpackKickGore((old as { kg?: number }).kg)).toBeNull();
  });
});

describe('the flying knee throws comically hard (owner, 2026-12-06)', () => {
  it('a trooper leaves at 40 to 45 m/s, 1.6 times or more any other kick at any speed', () => {
    const knee = kickThrowSpeed('flyingKnee', KICK_BASE_FORCE.flyingKnee!);
    expect(knee).toBeGreaterThanOrEqual(40);
    expect(knee).toBeLessThanOrEqual(45);
    for (const [source, base] of Object.entries(KICK_BASE_FORCE)) {
      if (source === 'flyingKnee') continue;
      const most = kickThrowSpeed(source, base * KICK_RULES.speedScale.max);
      expect(knee, source).toBeGreaterThanOrEqual(1.6 * most);
    }
  });
});
