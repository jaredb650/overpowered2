import { describe, expect, it } from 'vitest';
import {
  DASH_SLASH_HEAVY_MULT,
  DASH_SLASH_LETHAL,
  DASH_SLASH_RADIUS,
  DASH_SLASH_SPLIT_DELAY,
  dashSlashDamage,
  dashSlashHoldDelay,
  findDashSlashTargets,
  pointToSegmentDistXZ,
  type DashSlashCandidate,
} from './katanaDashSlash';

describe('katanaDashSlash path-cut & damage rules', () => {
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

  it('selects alive unstruck enemies within 1.2 m of the dash path, sorted front-to-back', () => {
    const segA = { x: 0, y: 0, z: 0 };
    const segB = { x: 0, y: 0, z: -6.5 };
    const cands: DashSlashCandidate<string>[] = [
      { item: 'farBack', position: { x: 0.4, y: 0, z: -5.5 }, alive: true },
      { item: 'outside', position: { x: DASH_SLASH_RADIUS + 0.15, y: 0, z: -3.0 }, alive: true },
      { item: 'nearFront', position: { x: -1.1, y: 0, z: -1.2 }, alive: true },
      { item: 'dead', position: { x: 0, y: 0, z: -2.0 }, alive: false },
      { item: 'alreadyHit', position: { x: 0.2, y: 0, z: -2.5 }, alive: true },
      { item: 'highLedge', position: { x: 0, y: 4.5, z: -3.0 }, alive: true },
      { item: 'middle', position: { x: 0.9, y: 0.3, z: -3.2 }, alive: true },
    ];
    const struck = new Set<string>(['alreadyHit']);
    const hits = findDashSlashTargets(segA, segB, cands, struck);

    expect(hits.map(h => h.item)).toEqual(['nearFront', 'middle', 'farBack']);
    expect(hits[0]!.t).toBeLessThan(hits[1]!.t);
    expect(hits[1]!.t).toBeLessThan(hits[2]!.t);
  });

  it('deals lethal damage to normal soldiers and heavy bossHit damage to armored men and bosses', () => {
    const normal = dashSlashDamage(false, 0, 75, 1);
    expect(normal.amount).toBe(DASH_SLASH_LETHAL);

    const armored = dashSlashDamage(false, 50, 75, 1);
    expect(armored.amount).toBeCloseTo(75 * DASH_SLASH_HEAVY_MULT, 4);
    expect(armored.amount).toBeLessThan(DASH_SLASH_LETHAL);

    const boss = dashSlashDamage(true, 0, 75, 1.5);
    expect(boss.bossDamage).toBeCloseTo(75 * DASH_SLASH_HEAVY_MULT * 1.5, 4);
    expect(boss.effectiveBossAmount).toBeCloseTo(boss.bossDamage, 4);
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
    const THREE = await import('three');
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
