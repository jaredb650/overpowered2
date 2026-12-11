/**
 * Sword & Claymore heavy flow mechanics:
 *  1. Perfect-parrying a bullet primes an instant full heavy charge on the next click-and-hold LMB
 *     (consumed on the next move, never primed by ordinary passive block).
 *  2. All fully charged heavy attacks lunge the player forward a bit while preserving faster existing
 *     momentum and stopping cleanly in front of a live enemy directly ahead.
 *  3. End-of-heavy rhythm window (late during any heavy swing through post-swing grace) grants an
 *     instant full heavy charge on a fresh click-and-hold LMB so players can chain charged heavies in rhythm.
 */
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { SwordLoad } from '../../core/gameplay';
import { MOVE } from '../../player/tuning';
import { WEAPONS } from '../data';
import { makeRange, type Dummy, type Range } from '../testkit';
import {
  CLAYMORE,
  FULL_CHARGE_SWING_SPEED,
  HEAVY_CHARGE_LUNGE,
  HEAVY_RHYTHM_GRACE,
  HEAVY_RHYTHM_START,
  KATANA,
  PARRY_INSTANT_CHARGE_SECONDS,
} from './data';

type BladeId = 'sword' | 'greatsword';

interface SwordPriv {
  state: 'idle' | 'swing' | 'load' | 'guard';
  loadCharge: number;
  loadDir: SwordLoad;
  timer: number;
  length: number;
  p: number;
  heavyReleaseCharge: number;
  parryChargeReady: boolean;
  heavyRhythmReady: boolean;
  slashAim: { active: boolean; instantReady?: boolean; tier: string; charge: number };
  releaseHeavy(dir: SwordLoad, charge: number): void;
}

let r: Range;
let soundIds: string[] = [];
let chargeUpdates: number[] = [];

beforeAll(async () => {
  r = await makeRange();
  const origPlay = r.ctx.audio.play.bind(r.ctx.audio);
  r.ctx.audio.play = ((id: string, opts?: Record<string, unknown>) => {
    soundIds.push(id);
    return origPlay(id, opts);
  }) as typeof r.ctx.audio.play;
  const origSetCharge = r.ctx.viewmodel.setCharge.bind(r.ctx.viewmodel);
  r.ctx.viewmodel.setCharge = (v: number) => {
    chargeUpdates.push(v);
    origSetCharge(v);
  };
});

function sword(): SwordPriv {
  return (r.weapons as unknown as { sword: SwordPriv }).sword;
}

function equip(id: BladeId = 'sword'): void {
  r.reset();
  r.player.position.set(0, 0, 0);
  r.player.eye.set(0, 1.6, 0);
  r.player.forward.set(0, 0, -1);
  r.player.yaw = 0;
  r.player.velocity.set(0, 0, 0);
  r.weapons.give(id);
  r.weapons.switchTo(id);
  if (id === 'sword') r.weapons.katanaSheath.state = 'drawn';
  r.run(0.5);
  soundIds.length = 0;
  chargeUpdates.length = 0;
}

function walk(seconds: number, fps = 60): void {
  const frames = Math.round(seconds * fps);
  for (let i = 0; i < frames; i++) {
    r.run(1 / fps, fps);
    const v = r.player.velocity;
    const speed = Math.hypot(v.x, v.z);
    const next = Math.max(0, speed - MOVE.stopDecel / fps);
    if (speed > 0) v.multiplyScalar(next / speed);
    r.player.position.addScaledVector(v, 1 / fps);
    r.player.eye.set(r.player.position.x, 1.6, r.player.position.z);
  }
}

function fireEnemyBullet(shooter: Dummy): void {
  const origin = shooter.center.clone();
  const dir = r.player.eye.clone().sub(origin).normalize();
  r.combat.fireRay(origin, dir, {
    damage: 20,
    source: 'enemy_rifle',
    team: 'enemy',
    tracer: 'enemy',
    shooter,
  });
}

function firePerfectParryBullet(): Dummy {
  const shooter = r.enemies.add(0, -10);
  // Raise guard and click LMB inside guard to open active parry window.
  r.input.simulate('aim', true);
  for (let i = 0; i < 40 && !r.weapons.guarding; i++) r.run(1 / 60);
  expect(r.weapons.guarding).toBe(true);
  r.input.simulate('fire', true);
  r.run(1 / 60);
  r.input.simulate('fire', false);
  expect(r.weapons.parrying).toBe(true);

  fireEnemyBullet(shooter);

  // Release guard cleanly.
  r.input.simulate('aim', false);
  r.run(1 / 60);
  return shooter;
}

function holdPastThreshold(): void {
  r.input.simulate('fire', true);
  for (let i = 0; i < 20 && sword().state !== 'load'; i++) r.run(1 / 60);
}

describe('perfect parry -> instant heavy attack charge', () => {
  beforeEach(() => equip('sword'));

  for (const id of ['sword', 'greatsword'] as const) {
    it(`${id}: perfect-parrying a bullet grants instant full heavy charge on next click-and-hold`, () => {
      equip(id);
      firePerfectParryBullet();

      const m = sword();
      expect(m.parryChargeReady).toBe(true);
      expect(m.slashAim.instantReady).toBe(true);

      soundIds.length = 0;
      chargeUpdates.length = 0;
      holdPastThreshold();

      expect(m.state).toBe('load');
      expect(m.loadCharge).toBe(1);
      expect(m.parryChargeReady).toBe(false);
      expect(chargeUpdates[chargeUpdates.length - 1]).toBe(1);
      expect(soundIds).toContain('katana_heavy_ready');
      expect(soundIds).not.toContain('katana_heavy_charge');

      // Releasing immediately unleashes a fully charged heavy (full speed + full damage).
      const target = r.enemies.add(0, -2.1);
      r.input.simulate('fire', false);
      r.run(1 / 60);
      const baseRow = (id === 'sword' ? KATANA : CLAYMORE).heavies.up;
      expect(m.state).toBe('swing');
      expect(m.heavyReleaseCharge).toBe(1);
      expect(m.length).toBeCloseTo(baseRow.seconds / FULL_CHARGE_SWING_SPEED, 5);

      r.run(0.25);
      expect(target.hits.length).toBe(1);
      expect(target.hits[0]!.amount).toBeCloseTo(WEAPONS[id].damage * baseRow.chargeMaxMult!, 4);
    });
  }

  it('quick-tap RMB perfect parry also primes instant heavy charge', () => {
    const shooter = r.enemies.add(0, -10);
    r.input.simulate('aim', true);
    r.run(1 / 60);
    r.input.simulate('aim', false);
    expect(r.weapons.parrying).toBe(true);

    fireEnemyBullet(shooter);
    expect(sword().parryChargeReady).toBe(true);

    holdPastThreshold();
    expect(sword().state).toBe('load');
    expect(sword().loadCharge).toBe(1);
  });

  it('ordinary passive guard block never primes instant heavy charge', () => {
    const shooter = r.enemies.add(0, -10);
    r.input.simulate('aim', true);
    for (let i = 0; i < 40 && !r.weapons.guarding; i++) r.run(1 / 60);
    // Let any initial quick-parry window close without clicking LMB.
    r.run(0.3);
    expect(r.weapons.guarding).toBe(true);
    expect(r.weapons.parrying).toBe(false);

    fireEnemyBullet(shooter);
    r.input.simulate('aim', false);
    r.run(1 / 60);

    expect(sword().parryChargeReady).toBe(false);
    holdPastThreshold();
    expect(sword().state).toBe('load');
    expect(sword().loadCharge).toBeLessThan(0.15);
  });

  it('a light tap after a perfect parry consumes the next-move prime without forcing a heavy', () => {
    firePerfectParryBullet();
    expect(sword().parryChargeReady).toBe(true);

    // Quick LMB tap (< HOLD_THRESHOLD) fires light slash and consumes the prime.
    r.input.simulate('fire', true);
    r.run(1 / 60);
    r.input.simulate('fire', false);
    r.run(1 / 60);
    expect(sword().state).toBe('swing');
    expect(sword().parryChargeReady).toBe(false);

    // Finish light swing, then hold LMB: should charge normally from 0.
    r.run(0.6);
    holdPastThreshold();
    expect(sword().state).toBe('load');
    expect(sword().loadCharge).toBeLessThan(0.15);
  });

  it('parry instant-charge prime expires cleanly after PARRY_INSTANT_CHARGE_SECONDS', () => {
    firePerfectParryBullet();
    expect(sword().parryChargeReady).toBe(true);
    r.run(PARRY_INSTANT_CHARGE_SECONDS + 0.1);
    expect(sword().parryChargeReady).toBe(false);

    holdPastThreshold();
    expect(sword().state).toBe('load');
    expect(sword().loadCharge).toBeLessThan(0.15);
  });
});

describe('full-charge heavy forward lunge', () => {
  for (const id of ['sword', 'greatsword'] as const) {
    for (const dir of ['up', 'overhead', 'left', 'right', 'thrust'] as SwordLoad[]) {
      it(`${id} ${dir}: full charge lunges forward; partial/uncharged stands still`, () => {
        // Full charge lunges forward.
        equip(id);
        sword().releaseHeavy(dir, 1);
        expect(-r.player.velocity.z).toBeCloseTo(HEAVY_CHARGE_LUNGE.speed, 3);
        walk(0.3);
        const fullTravel = -r.player.position.z;
        expect(fullTravel).toBeGreaterThan(1.4);
        expect(fullTravel).toBeLessThan(3.0);

        // Partial (0.9) and uncharged (0) do not apply the free forward lunge.
        for (const c of [0, 0.9]) {
          equip(id);
          sword().releaseHeavy(dir, c);
          expect(Math.abs(r.player.velocity.z)).toBeLessThan(0.01);
          walk(0.3);
          expect(-r.player.position.z).toBeLessThan(0.05);
        }
      });
    }
  }

  it('stops cleanly in front of a live enemy directly ahead instead of phasing through them', () => {
    equip('sword');
    // Enemy center at z = -2.2, radius ~0.35 -> stopPad (0.85) + 0.35 = 1.2 m clearance -> player stops around z = -1.0.
    const enemy = r.enemies.add(0, -2.2);
    sword().releaseHeavy('left', 1);
    walk(0.3);
    expect(enemy.alive || enemy.hits.length > 0).toBe(true);
    // Player advanced toward the enemy but never passed through their center at z = -2.2.
    expect(-r.player.position.z).toBeGreaterThan(0.5);
    expect(-r.player.position.z).toBeLessThan(1.85);
  });

  it('preserves existing higher forward velocity (never brakes a fast slide)', () => {
    equip('sword');
    r.player.velocity.set(0, 0, -24);
    sword().releaseHeavy('overhead', 1);
    // Immediate velocity stays at 24 m/s (not clamped down to 18).
    expect(-r.player.velocity.z).toBeCloseTo(24, 3);
    // After the lunge timer finishes (without friction here), exit cap keeps >= entry speed (24).
    r.run(HEAVY_CHARGE_LUNGE.seconds + 0.05);
    expect(-r.player.velocity.z).toBeCloseTo(24, 3);
  });
});

describe('end-of-heavy rhythm window -> instant heavy charged attack', () => {
  for (const id of ['sword', 'greatsword'] as const) {
    it(`${id}: clicking and holding late in a heavy swing (p >= HEAVY_RHYTHM_START) grants instant full charge and chains`, () => {
      equip(id);
      const m = sword();
      // Start an uncharged heavyLeft.
      m.releaseHeavy('left', 0);
      expect(m.state).toBe('swing');
      const len = m.length;

      // Advance into the rhythm window (p >= 0.68).
      r.run(len * (HEAVY_RHYTHM_START + 0.04));
      expect(m.state).toBe('swing');
      expect(m.heavyRhythmReady).toBe(true);
      expect(m.slashAim.instantReady).toBe(true);

      // Fresh click-and-hold LMB during the rhythm window -> instant full charge.
      soundIds.length = 0;
      r.input.simulate('right', true);
      holdPastThreshold();
      r.input.simulate('right', false);

      expect(m.state).toBe('load');
      expect(m.loadDir).toBe('right');
      expect(m.loadCharge).toBe(1);
      expect(soundIds).toContain('katana_heavy_ready');
      expect(soundIds).not.toContain('katana_heavy_charge');

      // Release to unleash full-charge heavyRight, then chain AGAIN at its end!
      r.input.simulate('fire', false);
      r.run(1 / 60);
      expect(m.state).toBe('swing');
      expect(m.heavyReleaseCharge).toBe(1);
      const fastLen = m.length;

      r.run(fastLen * (HEAVY_RHYTHM_START + 0.05));
      expect(m.heavyRhythmReady).toBe(true);

      soundIds.length = 0;
      holdPastThreshold();
      expect(m.state).toBe('load');
      expect(m.loadCharge).toBe(1);
      expect(soundIds).toContain('katana_heavy_ready');
    });
  }

  it('heavyThrust also opens the end-of-heavy rhythm window', () => {
    equip('sword');
    const m = sword();
    m.releaseHeavy('thrust', 1);
    const len = m.length;
    r.run(len * (HEAVY_RHYTHM_START + 0.05));
    expect(m.heavyRhythmReady).toBe(true);

    holdPastThreshold();
    expect(m.state).toBe('load');
    expect(m.loadCharge).toBe(1);
  });

  it('post-swing grace window right after heavy completion grants instant full charge', () => {
    equip('sword');
    const m = sword();
    m.releaseHeavy('up', 0);
    // Let the heavy finish naturally.
    r.run(m.length + 0.02);
    expect(m.state).toBe('idle');
    expect(m.heavyRhythmReady).toBe(true);
    expect(m.slashAim.instantReady).toBe(true);

    // Click and hold inside HEAVY_RHYTHM_GRACE -> instant full charge.
    r.run(HEAVY_RHYTHM_GRACE * 0.4);
    expect(m.heavyRhythmReady).toBe(true);
    holdPastThreshold();
    expect(m.state).toBe('load');
    expect(m.loadCharge).toBe(1);
  });

  it('clicking and holding TOO EARLY during a heavy swing (p < HEAVY_RHYTHM_START) charges normally from 0', () => {
    equip('sword');
    const m = sword();
    m.releaseHeavy('overhead', 0);
    const len = m.length;

    // Press LMB at p = 0.30 (well before HEAVY_RHYTHM_START = 0.68).
    r.run(len * 0.30);
    expect(m.heavyRhythmReady).toBe(false);

    soundIds.length = 0;
    r.input.simulate('fire', true);
    // Hold until KATANA_HEAVY_CANCEL (0.62) transitions into load.
    r.run(len * 0.36);

    expect(m.state).toBe('load');
    expect(m.loadCharge).toBeLessThan(0.25);
    expect(soundIds).toContain('katana_heavy_charge');
    expect(soundIds).not.toContain('katana_heavy_ready');
    r.input.simulate('fire', false);
  });

  it('waiting past HEAVY_RHYTHM_GRACE after heavy completion charges normally from 0', () => {
    equip('sword');
    const m = sword();
    m.releaseHeavy('up', 0);
    r.run(m.length + HEAVY_RHYTHM_GRACE + 0.05);
    expect(m.state).toBe('idle');
    expect(m.heavyRhythmReady).toBe(false);

    holdPastThreshold();
    expect(m.state).toBe('load');
    expect(m.loadCharge).toBeLessThan(0.15);
    r.input.simulate('fire', false);
  });

  it('tapping LMB in the rhythm window still fires a light slash, and light swings never open the rhythm window', () => {
    equip('sword');
    const m = sword();
    m.releaseHeavy('up', 0);
    r.run(m.length + 0.02);
    expect(m.heavyRhythmReady).toBe(true);

    // Short tap (< HOLD_THRESHOLD) fires light slash and clears grace.
    r.input.simulate('fire', true);
    r.run(1 / 60);
    r.input.simulate('fire', false);
    r.run(1 / 60);
    expect(m.state).toBe('swing');
    expect(m.heavyRhythmReady).toBe(false);

    // Late in the light swing and right after it ends: never opens heavy rhythm window.
    r.run(m.length * 0.8);
    expect(m.heavyRhythmReady).toBe(false);
    r.run(m.length * 0.3);
    expect(m.state).toBe('idle');
    expect(m.heavyRhythmReady).toBe(false);
  });
});
