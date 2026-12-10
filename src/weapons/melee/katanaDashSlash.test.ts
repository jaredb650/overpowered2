import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  BOOST_SLASH_DISTANCE,
  BOOST_SLASH_EXIT,
  BOOST_SLASH_RADIUS,
  BOOST_SLASH_SPEED,
  BOOST_SLASH_TIME,
  DASH_SLASH_DISTANCE,
  DASH_SLASH_LETHAL,
  DASH_SLASH_RADIUS,
  DASH_SLASH_SPEED,
  DASH_SLASH_SPLIT_DELAY,
  DASH_SLASH_TIME,
  dashSlashDamage,
  dashSlashHoldDelay,
  findBoostSlashTargets,
  findDashSlashTargets,
  pointToSegmentDist3D,
  pointToSegmentDistXZ,
  type DashSlashCandidate,
} from './katanaDashSlash';
import { bossHit } from '../data';
import { makeRange } from '../testkit';

describe('katanaDashSlash path-cut & damage rules', () => {
  it('runs 72 m/s for 0.18 s for a 12.96 m path', () => {
    expect(DASH_SLASH_SPEED).toBe(72);
    expect(DASH_SLASH_TIME).toBe(0.18);
    expect(DASH_SLASH_SPEED * DASH_SLASH_TIME).toBeCloseTo(12.96, 5);
    expect(DASH_SLASH_DISTANCE).toBeCloseTo(12.96, 5);
  });

  it('Boost Slash is faster, longer, and wider than regular Dash Slash', () => {
    expect(BOOST_SLASH_SPEED).toBeGreaterThan(DASH_SLASH_SPEED);
    expect(BOOST_SLASH_TIME).toBeGreaterThan(DASH_SLASH_TIME);
    expect(BOOST_SLASH_DISTANCE).toBeCloseTo(BOOST_SLASH_SPEED * BOOST_SLASH_TIME, 5);
    expect(BOOST_SLASH_DISTANCE).toBeGreaterThan(DASH_SLASH_DISTANCE * 1.8);
    expect(BOOST_SLASH_RADIUS).toBeGreaterThan(DASH_SLASH_RADIUS);
    expect(BOOST_SLASH_EXIT).toBeGreaterThanOrEqual(8);
  });

  it('computes exact XZ point-to-segment distances and normalized progression t', () => {
    const mid = pointToSegmentDistXZ(0.8, -3, 0, 0, 0, -6);
    expect(mid.t).toBeCloseTo(0.5, 5);
    expect(mid.dist).toBeCloseTo(0.8, 5);

    const before = pointToSegmentDistXZ(0, 2, 0, 0, 0, -6);
    expect(before.t).toBe(0);
    expect(before.dist).toBeCloseTo(2, 5);

    const after = pointToSegmentDistXZ(0, -8, 0, 0, 0, -6);
    expect(after.t).toBe(1);
    expect(after.dist).toBeCloseTo(2, 5);

    const zero = pointToSegmentDistXZ(1, 0, 0, 0, 0, 0);
    expect(zero.t).toBe(0);
    expect(zero.dist).toBeCloseTo(1, 5);
  });

  it('computes exact 3D point-to-segment distances along sloped and vertical paths', () => {
    const diag = pointToSegmentDist3D(0, 5, -5, 0, 10, 0, 0, 0, -10);
    expect(diag.t).toBeCloseTo(0.5, 5);
    expect(diag.dist).toBeCloseTo(0, 5);

    const vert = pointToSegmentDist3D(1.5, 4, 0, 0, 10, 0, 0, 0, 0);
    expect(vert.t).toBeCloseTo(0.6, 5);
    expect(vert.dist).toBeCloseTo(1.5, 5);
  });

  it('hits a man 1.4 m off the line, skips dead/struck/far/high-ledge targets, and sorts front-to-back', () => {
    const segA = { x: 0, y: 0, z: 0 };
    const segB = { x: 0, y: 0, z: -12.96 };
    const cands: DashSlashCandidate<string>[] = [
      { item: 'farBack', position: { x: 0.4, y: 0, z: -11.5 }, alive: true },
      { item: 'outside', position: { x: DASH_SLASH_RADIUS + 0.15, y: 0, z: -3.0 }, alive: true },
      { item: 'offLine14', position: { x: -1.4, y: 0, z: -2.0 }, alive: true },
      { item: 'dead', position: { x: 0, y: 0, z: -3.0 }, alive: false },
      { item: 'alreadyHit', position: { x: 0.2, y: 0, z: -4.0 }, alive: true },
      { item: 'highLedge', position: { x: 0, y: 4.5, z: -5.0 }, alive: true },
      { item: 'middle', position: { x: 1.4, y: 0.3, z: -6.2 }, alive: true },
    ];
    const struck = new Set<string>(['alreadyHit']);
    const hits = findDashSlashTargets(segA, segB, cands, struck);

    expect(hits.map(h => h.item)).toEqual(['offLine14', 'middle', 'farBack']);
    expect(hits[0]!.t).toBeLessThan(hits[1]!.t);
    expect(hits[1]!.t).toBeLessThan(hits[2]!.t);
  });

  it('Boost Slash 3D targeting cuts wider corridors, downward dives, and upward slashes', () => {
    // 1. Wider horizontal corridor: hits at 2.3 m off-line (regular Dash Slash 1.6 m misses).
    const flatCands: DashSlashCandidate<string>[] = [
      { item: 'wideHit', position: { x: 2.3, y: 0, z: -6 }, alive: true },
      { item: 'tooFar', position: { x: BOOST_SLASH_RADIUS + 0.3, y: 0, z: -6 }, alive: true },
      { item: 'tooHigh', position: { x: 0, y: 8.0, z: -6 }, alive: true },
    ];
    expect(findDashSlashTargets({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: -12 }, flatCands, new Set())).toEqual([]);
    expect(findBoostSlashTargets({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: -12 }, flatCands, new Set()).map(h => h.item)).toEqual(['wideHit']);

    // 2. Midair downward diagonal dive from y=10 down to y=0 at z=-10.
    const diveCands: DashSlashCandidate<string>[] = [
      { item: 'upperMid', position: { x: 0.5, y: 6.0, z: -3.5 }, alive: true },
      { item: 'groundEnd', position: { x: -1.5, y: 0, z: -9.5 }, alive: true },
      { item: 'missedBelow', position: { x: 0, y: 0, z: -1.0 }, alive: true },
    ];
    const diveHits = findBoostSlashTargets({ x: 0, y: 10, z: 0 }, { x: 0, y: 0, z: -10 }, diveCands, new Set());
    expect(diveHits.map(h => h.item)).toEqual(['upperMid', 'groundEnd']);

    // 3. Upward angled slash from ground y=0 up to balcony y=9 at z=-9.
    const upCands: DashSlashCandidate<string>[] = [
      { item: 'balcony', position: { x: 1.0, y: 8.5, z: -8.5 }, alive: true },
      { item: 'groundFar', position: { x: 0, y: 0, z: -8.5 }, alive: true },
    ];
    const upHits = findBoostSlashTargets({ x: 0, y: 0, z: 0 }, { x: 0, y: 9, z: -9 }, upCands, new Set());
    expect(upHits.map(h => h.item)).toEqual(['balcony']);

    // 4. Straight vertical downward dive from y=12 to y=0.
    const vertCands: DashSlashCandidate<string>[] = [
      { item: 'underneath', position: { x: 1.8, y: 0, z: 0 }, alive: true },
    ];
    const vertHits = findBoostSlashTargets({ x: 0, y: 12, z: 0 }, { x: 0, y: 0, z: 0 }, vertCands, new Set());
    expect(vertHits.map(h => h.item)).toEqual(['underneath']);
  });

  it('kills 3 men in a row along a 12 m path', () => {
    const segA = { x: 0, y: 0, z: 0 };
    const segB = { x: 0, y: 0, z: -12.0 };
    const cands: DashSlashCandidate<string>[] = [
      { item: 'man1', position: { x: 0.2, y: 0, z: -2.5 }, alive: true },
      { item: 'man2', position: { x: -1.35, y: 0, z: -6.5 }, alive: true },
      { item: 'man3', position: { x: 1.4, y: 0, z: -11.2 }, alive: true },
    ];
    const hits = findDashSlashTargets(segA, segB, cands, new Set());
    expect(hits.map(h => h.item)).toEqual(['man1', 'man2', 'man3']);
    for (const h of hits) {
      const dmg = dashSlashDamage(false, h.item === 'man2' ? 80 : 0, 75, 1);
      expect(dmg.amount).toBe(DASH_SLASH_LETHAL);
    }
  });

  it('deals lethal damage to both normal and armored soldiers, while bosses take bossHit (900)', () => {
    const normal = dashSlashDamage(false, 0, 75, 1);
    expect(normal.amount).toBe(DASH_SLASH_LETHAL);
    expect(normal.effectiveBossAmount).toBe(DASH_SLASH_LETHAL);

    const armored = dashSlashDamage(false, 80, 75, 1);
    expect(armored.amount).toBe(DASH_SLASH_LETHAL);
    expect(armored.effectiveBossAmount).toBe(DASH_SLASH_LETHAL);

    const boss = dashSlashDamage(true, 0, 75, 1.5);
    expect(boss.bossDamage).toBeUndefined();
    expect(boss.effectiveBossAmount).toBe(bossHit(true, DASH_SLASH_LETHAL));
    expect(boss.effectiveBossAmount).toBe(900);
  });

  it('synchronizes delayed split hold so all enemies cut along the dash split ~0.3 s after dash end', () => {
    const early = dashSlashHoldDelay(0.18);
    const late = dashSlashHoldDelay(0.0);
    expect(early).toBeCloseTo(0.18 + DASH_SLASH_SPLIT_DELAY, 5);
    expect(late).toBeCloseTo(DASH_SLASH_SPLIT_DELAY, 5);
    expect(early - late).toBeCloseTo(0.18, 5);
    // Clamped to gore's [0.14, 0.6] safety ceiling.
    expect(dashSlashHoldDelay(2.0)).toBe(0.6);
  });
});

describe('sheath cut slash line', () => {
  it('runs the same way across the screen as the blade in the draw cut', async () => {
    const { CLEAR, STOP, SLANT, contact, cutPose, planeAxes } = await import('../../enemies/outpost/executions/scenes/katanaDraw');
    const { bladePose } = await import('../viewmodels/katanaKit');
    const { IAI_SWEEP_X, IAI_SWEEP_Y } = await import('./katanaDashSlash');
    // The same contact the first-person draw slash uses (src/weapons/viewmodels/katanaIaido.ts).
    const r = (SLANT * Math.PI) / 180;
    const c = planeAxes(contact(), new THREE.Vector3(Math.sin(r), -Math.cos(r), 0), new THREE.Vector3(0, 0, 1));
    c.P.set(0, -0.08, -1.35);
    const screen = (t: number): [number, number] => {
      const p = cutPose(bladePose(), t, c);
      const tip = p.guard.clone().addScaledVector(p.dir, 0.7);
      return [tip.x / -tip.z, tip.y / -tip.z];
    };
    const [x0, y0] = screen(CLEAR);
    const [x1, y1] = screen(STOP);
    // The blade tip crosses the screen low left to high right; the line must sweep the same way.
    expect(x1 - x0).toBeGreaterThan(0.5);
    expect(y1 - y0).toBeGreaterThan(0.3);
    expect(Math.sign(IAI_SWEEP_X)).toBe(Math.sign(x1 - x0));
    expect(Math.sign(IAI_SWEEP_Y)).toBe(Math.sign(y1 - y0));
    expect(Math.atan2(IAI_SWEEP_Y, IAI_SWEEP_X)).toBeCloseTo(r, 6);
  });
});

describe('Boost Slash vs Dash Slash Melee integration', () => {
  it('uses horizontal Dash Slash without Jump Jet and 3D Boost Slash with Jump Jet equipped', async () => {
    const r = await makeRange();
    const slashes: { kind: string; radius: number }[] = [];
    const kickLunges: { dx: number; dz: number; speed: number; seconds: number }[] = [];
    const boostLunges: { dx: number; dy: number; dz: number; speed: number; seconds: number }[] = [];

    const origFx = r.ctx.fx;
    r.ctx.fx = new Proxy(origFx, {
      get: (t, k) => (k === 'slash'
        ? (_center: THREE.Vector3, _normal: THREE.Vector3, _startDir: THREE.Vector3, _arc: number, radius: number, kind?: string) => {
            slashes.push({ kind: kind ?? 'light', radius });
          }
        : Reflect.get(t, k)),
    });

    const p = r.player as unknown as {
      jumpJet: boolean;
      dashing: boolean;
      position: THREE.Vector3;
      eye: THREE.Vector3;
      forward: THREE.Vector3;
      kickLunge: (dx: number, dz: number, speed: number, seconds: number, exit?: number) => void;
      boostLunge: (dx: number, dy: number, dz: number, speed: number, seconds: number, exit?: number) => void;
    };
    p.kickLunge = (dx, dz, speed, seconds) => {
      kickLunges.push({ dx, dz, speed, seconds });
    };
    p.boostLunge = (dx, dy, dz, speed, seconds) => {
      boostLunges.push({ dx, dy, dz, speed, seconds });
    };

    r.weapons.give('sword');
    r.weapons.switchTo('sword');
    r.run(0.5); // finish equip settle; katana enters sheathed

    const triggerFromSheath = () => {
      r.weapons.katanaSheath.onEquip();
      r.input.simulate('dash', true);
      r.input.simulate('fire', true);
      r.run(1 / 60);
      r.input.simulate('dash', false);
      r.input.simulate('fire', false);
    };

    // 1. Without Jump Jet, aiming downward at 45 deg still runs horizontal Dash Slash.
    p.jumpJet = false;
    p.dashing = false;
    p.position.set(0, 6, 0);
    p.eye.set(0, 7.6, 0);
    p.forward.set(0, -Math.SQRT1_2, -Math.SQRT1_2).normalize();
    r.record.sounds.length = 0;
    slashes.length = kickLunges.length = boostLunges.length = 0;

    triggerFromSheath();
    expect(kickLunges).toHaveLength(1);
    expect(boostLunges).toHaveLength(0);
    expect(kickLunges[0]!.speed).toBe(DASH_SLASH_SPEED);
    expect(kickLunges[0]!.seconds).toBe(DASH_SLASH_TIME);
    expect(r.record.sounds).toContain('katana_dash_slash');
    expect(r.record.sounds).not.toContain('katana_boost_slash');
    expect(slashes.some(s => s.kind === 'heavy')).toBe(true);
    expect(slashes.some(s => s.kind === 'boost')).toBe(false);

    // Finish dash state cleanly before testing Boost Slash.
    r.run(0.5);

    // 2. With Jump Jet equipped, aiming downward at 45 deg fires 3D Boost Slash with bigger crescent & supersonic sound.
    p.jumpJet = true;
    p.dashing = false;
    p.position.set(0, 6, 0);
    p.eye.set(0, 7.6, 0);
    p.forward.set(0, -Math.SQRT1_2, -Math.SQRT1_2).normalize();
    const target = r.enemies.add(2.2, -6, 100000, 0); // 2.2 m off-line on ground below the dive path
    r.record.sounds.length = 0;
    slashes.length = kickLunges.length = boostLunges.length = 0;

    triggerFromSheath();
    expect(boostLunges).toHaveLength(1);
    expect(kickLunges).toHaveLength(0);
    expect(boostLunges[0]!.speed).toBe(BOOST_SLASH_SPEED);
    expect(boostLunges[0]!.seconds).toBe(BOOST_SLASH_TIME);
    expect(boostLunges[0]!.dy).toBeCloseTo(-Math.SQRT1_2, 4);
    expect(boostLunges[0]!.dz).toBeCloseTo(-Math.SQRT1_2, 4);
    expect(r.record.sounds).toContain('katana_boost_slash');
    expect(r.record.sounds).not.toContain('katana_dash_slash');
    expect(slashes.some(s => s.kind === 'boost' && s.radius >= 4)).toBe(true);

    // Simulate player moving down along the 45 deg dive past the off-line target (2.2 m wide) and mid-lunge crescent.
    p.dashing = true;
    for (let i = 1; i <= 15; i++) {
      const f = i / 15;
      p.position.set(0, 6 * (1 - f), -6 * f);
      p.eye.set(0, p.position.y + 1.6, p.position.z);
      r.run(BOOST_SLASH_TIME / 15);
    }
    p.dashing = false;
    r.run(0.05);

    expect(target.hits.length).toBe(1);
    expect(target.hits[0]!.source).toBe('sword_boost_slash');
    expect(target.hits[0]!.amount).toBe(DASH_SLASH_LETHAL);
    // Initial + mid-lunge supersonic boost crescents.
    expect(slashes.filter(s => s.kind === 'boost').length).toBe(2);
  });
});
