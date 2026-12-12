/**
 * The Mattock slug's wave as a blast (owner, 2026-12-04: "have the pressure wave do damage ... limbs fly off and they receive
 * blast-type damage"): the falloff by distance from the path, a wall between the path and a man sparing him, limbs off near
 * the path on a grenade's rings, the cut for plates and bosses, and a guest's strike checked by the host as a blast's claim.
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { mulberry32 } from '../core/math';
import type { Ctx, DamageInfo } from '../core/contracts';
import type { EnemyInstance } from '../core/gameplay';
import { BLAST, OUTCOME_COUNT, OUTCOMES, rollBlast, type BlastRoll } from '../enemies/blast';
import { ClaimValidator, claimClass } from '../net/authority';
import { claimedDamage, type HitClaim } from '../net/world/claims';
import { packDamage } from '../net/world/wire';
import { bossHit } from './data';
import { SLUG, SLUG_BLAST, WAVE_KIND, slugReach, waveDamage, waveForce } from './mattock';
import { slugWave } from './mattockFire';

interface Struck { e: EnemyInstance; amount: number; force: number; reach: number; kind: string; id: number; dir: THREE.Vector3 }

function man(x: number, z: number, opts: { boss?: boolean; armor?: number } = {}): EnemyInstance {
  const position = new THREE.Vector3(x, 0, z);
  return {
    alive: true, isBoss: opts.boss ?? false, armor: opts.armor ?? 0, machine: false,
    position, center: new THREE.Vector3(x, 1.1, z),
  } as unknown as EnemyInstance;
}

/** A world of `men`, and walls as planes x = `wallX` (a slab from y 0 to 3) the rays may cross. */
function world(men: EnemyInstance[], wallX?: number) {
  const struck: Struck[] = [];
  const moved: EnemyInstance[] = [];
  let ids = 0;
  const c = {
    enemies: {
      knockdown(e: EnemyInstance) { moved.push(e); return true; },
      afflict(e: EnemyInstance) { moved.push(e); },
      query: (_at: THREE.Vector3, _r: number, out: EnemyInstance[]) => {
        out.length = 0;
        out.push(...men);
        return men.length;
      },
    },
    physics: {
      raycast: (from: THREE.Vector3, dir: THREE.Vector3, dist: number) => {
        if (wallX === undefined || Math.abs(dir.x) < 1e-6) return null;
        const t = (wallX - from.x) / dir.x;
        if (t <= 0 || t >= dist) return null;
        const y = from.y + dir.y * t;
        return y >= 0 && y <= 3 ? { distance: t } : null;
      },
    },
    combat: {
      blastId: () => ++ids,
      waveStrike(e: EnemyInstance, dir: THREE.Vector3, amount: number, force: number, kind: string, reach: number, id: number) {
        struck.push({ e, amount, force, reach, kind, id, dir: dir.clone() });
        return { killed: false, severed: [] };
      },
    },
  } as unknown as Ctx;
  return { c, struck, moved };
}

// The slug fired from the origin down -z at chest height, stopped 20 m out.
const FROM = new THREE.Vector3(0, 1.5, 0);
const TO = new THREE.Vector3(0, 1.5, -20);
const DIR = new THREE.Vector3(0, 0, -1);

describe('the slug\'s wave as a blast', () => {
  it('falls off with distance from the path: kill range to 1 m, heavy to 1.6 m, light to 2.2 m, nothing past', () => {
    expect(waveDamage(0.3)).toBe(0); // skewered: the round itself dealt with him
    expect(waveDamage(0.6)).toBe(SLUG_BLAST.near);
    expect(waveDamage(1)).toBe(SLUG_BLAST.near);
    expect(waveDamage(1.3)).toBeCloseTo((SLUG_BLAST.near + SLUG_BLAST.mid) / 2, 6);
    expect(waveDamage(SLUG.flat)).toBeCloseTo(SLUG_BLAST.mid, 6);
    expect(waveDamage(SLUG.wave)).toBeCloseTo(SLUG_BLAST.far, 6);
    expect(waveDamage(2.3)).toBe(0);
    // Past a Trooper's 70 up close, a third of that at the edge.
    expect(SLUG_BLAST.near).toBeGreaterThan(70 * 1.5);
    expect(SLUG_BLAST.far).toBeLessThan(70 * 0.5);
    for (let d = 0.5; d < 2.2; d += 0.1) expect(waveDamage(d + 0.1)).toBeLessThanOrEqual(waveDamage(d));
    // The ring that maims out to 1.6 m, the ring that throws to 2.2 m, no fireball.
    const [fireball, maim] = BLAST.rings[WAVE_KIND];
    expect(slugReach(SLUG.skewered)).toBeGreaterThan(fireball);
    expect(slugReach(SLUG.flat)).toBeCloseTo(maim, 6);
    expect(slugReach(SLUG.wave)).toBeCloseTo(1, 6);
    expect(waveForce(0.5)).toBeGreaterThan(waveForce(2));

    const men = [man(0.8, -5), man(-1.3, -8), man(2, -12), man(3, -14), man(0.2, -10), man(1, 4), man(1, -25)];
    const { c, struck } = world(men);
    expect(slugWave(c, FROM, TO, DIR, [], 'shooter')).toBe(3);
    const by = (e: EnemyInstance) => struck.find(s => s.e === e);
    expect(by(men[0]!)!.amount).toBe(SLUG_BLAST.near);
    expect(by(men[1]!)!.amount).toBeCloseTo(waveDamage(1.3), 6);
    expect(by(men[2]!)!.amount).toBeCloseTo(waveDamage(2), 6);
    // Past the wave, skewered, behind the shooter and past where it stopped: none.
    for (const e of men.slice(3)) expect(by(e), `${e.position.x},${e.position.z}`).toBeUndefined();
    // One blast a shot, rolled as a grenade, pushed out from the line (and a little down it and up).
    expect(new Set(struck.map(s => s.id)).size).toBe(1);
    expect(struck.every(s => s.kind === WAVE_KIND)).toBe(true);
    expect(by(men[0]!)!.dir.x).toBeGreaterThan(0.5);
    expect(by(men[1]!)!.dir.x).toBeLessThan(-0.5);
    expect(by(men[0]!)!.dir.z).toBeLessThan(0);
    expect(by(men[0]!)!.dir.y).toBeGreaterThan(0);
  });

  it('never goes through cover: a wall between the path and a man spares him', () => {
    const near = man(1, -6), behind = man(-1.4, -6);
    const { c, struck } = world([near, behind], -0.6);
    expect(slugWave(c, FROM, TO, DIR, [], 'shooter')).toBe(1);
    expect(struck[0]!.e).toBe(near);
  });

  it('uses the same cover and height checks for motion and damage, even beyond the end', () => {
    const { c, moved, struck } = world([man(-1, -6), man(0.8, -6)], -0.6);
    slugWave(c, FROM, TO, DIR, [], 'watcher');
    expect(struck).toHaveLength(0);
    expect(moved).toHaveLength(1);
    slugWave(c, FROM.clone().setY(7), TO.clone().setY(7), DIR, [], 'shooter');
    expect(moved).toHaveLength(1);
    expect(struck).toHaveLength(0);
    const wall = world([man(6, 0)], 5);
    slugWave(wall.c, FROM, new THREE.Vector3(5, 1.5, 0), new THREE.Vector3(1, 0, 0), [], 'shooter');
    expect(wall.moved).toHaveLength(0);
  });

  it('handles a vertical dive, skips a zero-length shot and leaves guest knockdowns to the host', () => {
    const { c, moved, struck } = world([man(1, 0)]);
    Object.assign(c, { coop: { world: {}, hosting: false } });
    const up = new THREE.Vector3(0, 8, 0), down = new THREE.Vector3(0, -1, 0);
    slugWave(c, up, up, down, [], 'shooter');
    slugWave(c, up, down, down, [], 'shooter');
    expect(struck).toHaveLength(1);
    expect(moved).toHaveLength(0);
  });

  it('cuts it for plates and bosses', () => {
    const plated = man(0.8, -5, { armor: 50 }), boss = man(-0.8, -9, { boss: true });
    const { c, struck } = world([plated, boss]);
    slugWave(c, FROM, TO, DIR, [], 'shooter');
    expect(struck.find(s => s.e === plated)!.amount).toBeCloseTo(SLUG_BLAST.near * SLUG_BLAST.armoured, 6);
    // A boss takes half and no instakill: far under bossHit's 900 cap on any one hit.
    expect(struck.find(s => s.e === boss)!.amount).toBeCloseTo(SLUG_BLAST.near * SLUG_BLAST.boss, 6);
    expect(SLUG_BLAST.near * SLUG_BLAST.boss).toBeLessThan(900);
  });

  it('takes limbs near the path most of the time and kills most there; past 1.6 m never kills', () => {
    const rng = mulberry32(7);
    const seen = new Uint8Array(OUTCOME_COUNT);
    const out: BlastRoll = { outcome: 'thrown', amount: 0, fatal: false };
    const limbs = (o: BlastRoll['outcome']) => {
      const r = OUTCOMES[o];
      return (r.arms ?? 0) + (r.legs ?? 0) + (r.any ?? 0) > 0 || o === 'waist' || o === 'head';
    };
    const tally = (d: number, trials = 2000) => {
      let dead = 0, cut = 0, two = 0;
      for (let i = 0; i < trials; i++) {
        seen.fill(0);
        const r = rollBlast({ health: 70, maxHealth: 70, machine: false, fireproof: false }, WAVE_KIND, slugReach(d), waveDamage(d), seen, out, rng);
        if (r.fatal) dead++;
        if (limbs(r.outcome)) cut++;
        const rule = OUTCOMES[r.outcome];
        if ((rule.arms ?? 0) + (rule.legs ?? 0) + (rule.any ?? 0) >= 2) two++;
      }
      return { dead: dead / trials, cut: cut / trials, two: two / trials };
    };
    const close = tally(0.7);
    expect(close.cut).toBeGreaterThan(0.6);
    expect(close.dead).toBeGreaterThan(0.6);
    expect(close.two).toBeGreaterThan(0.15);
    const edge = tally(1.5);
    expect(edge.cut).toBeGreaterThan(0.3);
    const outer = tally(2);
    expect(outer.dead).toBe(0);
  });

  it('a guest\'s wave strike survives wire packing, passes host authority as a blast claim, and keeps reach/blastKind/explosionId', () => {
    expect(claimClass('mattock', 'explosive')).toBe('blast');
    expect(claimClass('mattock', 'bullet')).toBe('gun');

    const validator = new ClaimValidator();
    const now = 10_000;
    const distances = [0.7, 1.3, 1.9];
    for (let i = 0; i < distances.length; i++) {
      const d = distances[i]!;
      const info: DamageInfo = {
        amount: waveDamage(d),
        type: 'explosive',
        point: new THREE.Vector3(d, 1.1, -10 - i),
        dir: new THREE.Vector3(1, SLUG_BLAST.lift, -SLUG_BLAST.along).normalize(),
        force: waveForce(d),
        source: 'mattock',
        severMult: 1.5,
        reach: slugReach(d),
        blastKind: WAVE_KIND,
        explosionId: 42,
        claim: i + 1,
      };
      const claim: HitClaim = {
        t: 'hit',
        shot: 7,
        at: now,
        target: 100 + i,
        weapon: 'mattock',
        origin: [0, 1.62, 0],
        damage: packDamage(info),
      };
      // Blast claims need no prior acceptFire and pass even without a direct sight line from the player's eye.
      const verdict = validator.check('guest-1', claim, now, {
        eye: [0, 1.62, 0],
        target: [d, 1.1, -10 - i],
        size: 1.85,
        speed: 0,
        ping: 80,
        visible: () => false,
      });
      expect(verdict, `wave hit at ${d} m`).toEqual({ ok: true, kind: 'blast' });
      const unpacked = claimedDamage(claim.damage);
      expect(unpacked).not.toBeNull();
      expect(unpacked!.type).toBe('explosive');
      expect(unpacked!.source).toBe('mattock');
      expect(unpacked!.amount).toBeCloseTo(waveDamage(d), 6);
      expect(unpacked!.force).toBeCloseTo(waveForce(d), 6);
      expect(unpacked!.severMult).toBe(1.5);
      expect(unpacked!.reach).toBeCloseTo(slugReach(d), 6);
      expect(unpacked!.blastKind).toBe(WAVE_KIND);
      expect(unpacked!.explosionId).toBe(42);
      expect(unpacked!.claim).toBe(i + 1);
    }
    expect(validator.clamped).toBe(0);
    // Host-side bossHit preserves the wave's boss-scaled amount (well below the 900 instakill boss cap).
    expect(bossHit(true, waveDamage(0.7) * SLUG_BLAST.boss)).toBeCloseTo(SLUG_BLAST.near * SLUG_BLAST.boss, 6);
  });
});
