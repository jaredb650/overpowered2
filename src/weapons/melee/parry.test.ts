/**
 * Katana click-in-guard parry tests.
 * Covers: click-in-guard trigger (replacing old right-click auto-parry), multi-bullet / multi-shooter aimbot return,
 * post-window return to ordinary block, anti-mash whiff cooldown vs zero cooldown on success, 0.25 s projectile
 * lookahead homing return, dead-shooter fallback chain, headshot chance & LOS fallback, and once-per-click feel/audio.
 */
import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { InstinctExec, ShotSpec } from '../../core/gameplay';
import { SeededRandom } from '../../core/math';
import { SWORD } from '../data';
import { makeRange, type Range } from '../testkit';
import { KATANA_PARRY } from './data';

function seedMathRandom(seed: number): () => void {
  const next = new SeededRandom().seed(seed);
  const spy = vi.spyOn(Math, 'random').mockImplementation(next);
  return () => spy.mockRestore();
}

interface SoundCall {
  id: string;
  pitch?: number;
  pitchJitter?: number;
}

describe('katana click-in-guard parry', () => {
  let r: Range;
  let restoreRandom: (() => void) | null = null;
  let soundCalls: SoundCall[] = [];
  let deflectCalls = 0;
  let chromaticCalls = 0;
  let freezeCalls = 0;

  beforeEach(async () => {
    r = await makeRange();
    r.reset();

    soundCalls = [];
    deflectCalls = 0;
    chromaticCalls = 0;
    freezeCalls = 0;

    // Spy on audio play (preserving testkit's record.sounds), viewmodel.deflect, post.chromatic, and time.freeze.
    const origPlay = r.ctx.audio.play.bind(r.ctx.audio);
    r.ctx.audio.play = ((id: string, opts?: { pitch?: number; pitchJitter?: number }) => {
      soundCalls.push({ id, pitch: opts?.pitch, pitchJitter: opts?.pitchJitter });
      return origPlay(id, opts);
    }) as typeof r.ctx.audio.play;

    r.ctx.viewmodel.deflect = () => {
      deflectCalls++;
    };

    const origRender = r.ctx.render;
    const postSpy = new Proxy(origRender.post, {
      get(target, key) {
        if (key === 'chromatic') {
          return (...args: Parameters<typeof target.chromatic>) => {
            chromaticCalls++;
            return target.chromatic?.(...args);
          };
        }
        return Reflect.get(target, key);
      },
    });
    r.ctx.render = new Proxy(origRender, {
      get(target, key) {
        if (key === 'post') return postSpy;
        return Reflect.get(target, key);
      },
    });

    const origHitStop = r.ctx.time.hitStop.bind(r.ctx.time);
    r.ctx.time.hitStop = ((seconds: number, scale?: number) => {
      freezeCalls++;
      return origHitStop(seconds, scale);
    }) as typeof r.ctx.time.hitStop;

    r.weapons.give('sword');
    r.weapons.switchTo('sword');
    r.weapons.katanaSheath.state = 'drawn';
    r.run(0.5);
  });

  afterEach(() => {
    r.weapons.instinctExec = null;
    restoreRandom?.();
    restoreRandom = null;
    vi.restoreAllMocks();
  });

  /** Holds right click until guard opens without ever clicking left mouse. */
  function raiseGuardOnly(): void {
    r.input.simulate('aim', true);
    for (let i = 0; i < 60 && !r.weapons.guarding; i++) r.run(1 / 60);
    expect(r.weapons.guarding).toBe(true);
  }

  /** Taps left click once while keeping right click held. */
  function tapParryClick(): void {
    r.input.simulate('fire', true);
    r.run(1 / 60);
    r.input.simulate('fire', false);
  }

  function clearCounters(): void {
    soundCalls.length = 0;
    deflectCalls = 0;
    chromaticCalls = 0;
    freezeCalls = 0;
  }

  it('right-click-only guard never parries anymore, and left click without guard still swings', () => {
    restoreRandom = seedMathRandom(101);

    // 1. Left click without guard swings normally and hits an enemy ahead.
    const close = r.enemies.add(0, -1.8, 1000);
    r.tap('fire');
    r.run(0.35);
    expect(close.hits.some(h => h.source === 'sword')).toBe(true);
    close.alive = false;

    // 2. Raising guard via right click alone is ALWAYS an ordinary block, even on the very first frame guard opens.
    const shooter = r.enemies.add(0, -16, 10000);
    raiseGuardOnly();
    expect(r.weapons.parrying).toBe(false);
    expect(r.weapons.guard(new THREE.Vector3(0, 0, 1))).toBe('block');

    clearCounters();
    for (let i = 0; i < 12; i++) {
      r.combat.fireRay(new THREE.Vector3(0, 1.0, -16), new THREE.Vector3(0, 0, 1), {
        damage: 12, source: 'enemy_rifle', team: 'enemy', tracer: 'enemy', shooter,
      });
    }
    expect(r.player.damage.length).toBe(0);
    expect(shooter.hits.filter(h => h.source === 'sword_parry').length).toBe(0);
    expect(soundCalls.filter(s => s.id === KATANA_PARRY.sound).length).toBe(0);
  });

  it('one click in guard parries 3 shots from 3 separate shooters inside the window, each back to its own shooter, with feel & sound once', () => {
    restoreRandom = seedMathRandom(2026);
    raiseGuardOnly();

    // 3 shooters spread across the forward cone while player stares straight down -Z.
    const left = r.enemies.add(-7, -14, 1e5);
    const center = r.enemies.add(0, -18, 1e5);
    const right = r.enemies.add(8, -13, 1e5);

    clearCounters();
    tapParryClick();
    expect(r.weapons.guarding).toBe(true);
    expect(r.weapons.parrying).toBe(true);
    expect(deflectCalls).toBeGreaterThanOrEqual(1);

    // Fire 3 shots from the 3 shooters during the 0.2 s parry window (2 hitscan + 1 projectile bullet).
    const fireFrom = (shooter: typeof left, dmg: number) => {
      const from = shooter.center.clone();
      const dir = r.player.eye.clone().sub(from).normalize();
      r.combat.fireRay(from, dir, {
        damage: dmg, source: 'enemy_rifle', team: 'enemy', tracer: 'enemy', shooter,
      });
    };

    fireFrom(left, 10);
    r.run(0.05);
    fireFrom(center, 22);
    r.run(0.04);
    // 3rd shot arrives as a fast enemy bullet projectile inside the window.
    const rightOrigin = right.center.clone();
    const rightDir = r.player.eye.clone().sub(rightOrigin).normalize();
    r.combat.spawnProjectile({
      origin: rightOrigin.clone().addScaledVector(rightDir, 12),
      velocity: rightDir.clone().multiplyScalar(80),
      kind: 'bullet',
      team: 'enemy',
      damage: 18,
      source: 'enemy_mg',
      shooter: right,
    });
    r.run(0.06);

    // Player took zero damage and guard stayed up while right click remained held.
    expect(r.player.damage.length).toBe(0);
    expect(r.weapons.guarding).toBe(true);

    // Every shooter got hit by its OWN returned sword_parry bullet!
    const leftParry = left.hits.filter(h => h.source === 'sword_parry');
    const centerParry = center.hits.filter(h => h.source === 'sword_parry');
    const rightParry = right.hits.filter(h => h.source === 'sword_parry');
    expect(leftParry.length).toBe(1);
    expect(centerParry.length).toBe(1);
    expect(rightParry.length).toBe(1);

    // Damage = max(incoming, 15) * parryDamage (3) (note: hits record base damage; Dummies.applyDamage applies headshotMult).
    expect(leftParry[0]!.amount).toBeCloseTo(KATANA_PARRY.minDamage * SWORD.windup.parryDamage, 3);
    expect(centerParry[0]!.amount).toBeCloseTo(22 * SWORD.windup.parryDamage, 3);
    expect(rightParry[0]!.amount).toBeCloseTo(18 * SWORD.windup.parryDamage, 3);

    // Heavy tracer emitted for each returned bullet.
    const heavyTracers = r.record.tracers.filter(t => t.kind === 'heavy');
    expect(heavyTracers.length).toBe(3);

    // Feel & owner's perfect parry sound fired ONCE for the click, not 3 times.
    const parrySounds = soundCalls.filter(s => s.id === KATANA_PARRY.sound);
    expect(parrySounds.length).toBe(1);
    expect(parrySounds[0]!.pitch).toBeGreaterThanOrEqual(KATANA_PARRY.pitchMin);
    expect(parrySounds[0]!.pitch).toBeLessThanOrEqual(KATANA_PARRY.pitchMax);
    expect(parrySounds[0]!.pitchJitter).toBe(0);
    expect(chromaticCalls).toBe(1);
    expect(freezeCalls).toBe(1);
  });

  it('shot arriving after the parry window closes is an ordinary block (no sword_parry), while guard stays up', () => {
    restoreRandom = seedMathRandom(303);
    const shooter = r.enemies.add(0, -15, 1e5);
    raiseGuardOnly();

    tapParryClick();
    expect(r.weapons.parrying).toBe(true);

    // Advance past the 0.2 s parry window.
    r.run(KATANA_PARRY.parryWindow + 0.05);
    expect(r.weapons.guarding).toBe(true);
    expect(r.weapons.parrying).toBe(false);

    clearCounters();
    r.combat.fireRay(new THREE.Vector3(0, 1.0, -15), new THREE.Vector3(0, 0, 1), {
      damage: 14, source: 'enemy_rifle', team: 'enemy', tracer: 'enemy', shooter,
    });
    expect(r.player.damage.length).toBe(0);
    expect(shooter.hits.filter(h => h.source === 'sword_parry').length).toBe(0);
    expect(soundCalls.filter(s => s.id === KATANA_PARRY.sound).length).toBe(0);
  });

  it('whiff puts parry on 0.4 s cooldown (no sound), while a successful parry has no cooldown', () => {
    restoreRandom = seedMathRandom(404);
    const shooter = r.enemies.add(0, -16, 1e5);
    const shot: ShotSpec = { damage: 15, source: 'enemy_rifle', team: 'enemy', tracer: 'enemy', shooter };
    raiseGuardOnly();

    // 1. Whiff click: nothing arrives during the 0.2 s window.
    clearCounters();
    tapParryClick();
    expect(deflectCalls).toBe(1);
    r.run(KATANA_PARRY.parryWindow + 0.02);
    expect(r.weapons.parrying).toBe(false);
    expect(soundCalls.filter(s => s.id === KATANA_PARRY.sound).length).toBe(0);

    // Click during the 0.4 s whiff cooldown: snap animation plays, but parry window does NOT open.
    clearCounters();
    r.run(0.15);
    tapParryClick();
    expect(deflectCalls).toBe(1);
    expect(r.weapons.parrying).toBe(false);

    r.combat.fireRay(new THREE.Vector3(0, 1.0, -16), new THREE.Vector3(0, 0, 1), shot);
    expect(r.player.damage.length).toBe(0);
    expect(shooter.hits.filter(h => h.source === 'sword_parry').length).toBe(0);
    expect(soundCalls.filter(s => s.id === KATANA_PARRY.sound).length).toBe(0);

    // Wait out the remainder of the 0.4 s cooldown -> next click opens parry window and parries!
    r.run(KATANA_PARRY.whiffCooldown);
    tapParryClick();
    expect(r.weapons.parrying).toBe(true);
    r.combat.fireRay(new THREE.Vector3(0, 1.0, -16), new THREE.Vector3(0, 0, 1), shot);
    expect(shooter.hits.filter(h => h.source === 'sword_parry').length).toBe(1);

    // 2. Successful parry has NO cooldown: as soon as the window closes (after parry hit-stop), an immediate follow-up click works.
    r.run(KATANA_PARRY.parryWindow + 0.12);
    expect(r.weapons.parrying).toBe(false);
    tapParryClick();
    expect(r.weapons.parrying).toBe(true);
    r.combat.fireRay(new THREE.Vector3(0, 1.0, -16), new THREE.Vector3(0, 0, 1), shot);
    expect(shooter.hits.filter(h => h.source === 'sword_parry').length).toBe(2);
  });

  it('projectile within 0.25 s lookahead at click time is parried immediately as a homing projectile back to its shooter', () => {
    restoreRandom = seedMathRandom(505);
    raiseGuardOnly();

    const leftShooter = r.enemies.add(-6, -15, 1e5);
    const rightShooter = r.enemies.add(6, -15, 1e5);
    const farShooter = r.enemies.add(0, -30, 1e5);

    // Spawn 2 enemy rockets ~5 m out at 32 m/s (ETA ~0.16 s <= 0.25 s lookahead) from 2 separate shooters.
    const spawnRocket = (shooter: typeof leftShooter, distFromPlayer: number) => {
      const from = shooter.center.clone();
      const dir = r.player.eye.clone().sub(from).normalize();
      const pos = r.player.eye.clone().addScaledVector(dir, -distFromPlayer);
      r.combat.spawnProjectile({
        origin: pos,
        velocity: dir.clone().multiplyScalar(32),
        kind: 'rocket',
        team: 'enemy',
        damage: 55,
        source: 'enemy_rocket',
        shooter,
        explosion: { radius: 4.5, damage: 55, kind: 'enemy' },
      });
    };

    spawnRocket(leftShooter, 5.0);   // ETA ~0.156 s -> caught by 0.25 s lookahead
    spawnRocket(rightShooter, 5.5);  // ETA ~0.172 s -> caught by 0.25 s lookahead
    spawnRocket(farShooter, 15.0);   // ETA ~0.469 s -> too far for 0.25 s lookahead

    clearCounters();
    tapParryClick();

    // Immediately on the click frame, the 2 near rockets are parried & homing on their own shooters; the far one is untouched.
    const playerRockets = r.combat.projectiles.active.filter(p => p.team === 'player' && p.source === 'sword_parry');
    const enemyRockets = r.combat.projectiles.active.filter(p => p.team === 'enemy');
    expect(playerRockets.length).toBe(2);
    expect(enemyRockets.length).toBe(1);
    expect(playerRockets.map(p => p.target)).toContain(leftShooter);
    expect(playerRockets.map(p => p.target)).toContain(rightShooter);
    expect(playerRockets.every(p => p.turnRate === KATANA_PARRY.homingTurnRate)).toBe(true);

    // Sound played ONCE for both lookahead rockets.
    expect(soundCalls.filter(s => s.id === KATANA_PARRY.sound).length).toBe(1);

    // Step forward so both returned homing rockets fly back and hit their respective shooters.
    r.run(0.75);
    expect(r.player.damage.length).toBe(0);
    expect(leftShooter.hits.some(h => h.source === 'sword_parry')).toBe(true);
    expect(rightShooter.hits.some(h => h.source === 'sword_parry')).toBe(true);
  });

  it('falls back to nearest live enemy in front within 40 m when shooter is dead, else along the crosshair', () => {
    restoreRandom = seedMathRandom(606);
    raiseGuardOnly();

    const deadShooter = r.enemies.add(-8, -12, 100);
    deadShooter.alive = false;
    const nearFront = r.enemies.add(4, -14, 1e5);
    const furtherFront = r.enemies.add(-3, -26, 1e5);

    // 1. Dead shooter -> falls back to nearest live enemy in front within 40 m (nearFront).
    tapParryClick();
    r.combat.fireRay(new THREE.Vector3(-8, 1.2, -12), new THREE.Vector3(8, -0.2, 12).normalize(), {
      damage: 16, source: 'enemy_rifle', team: 'enemy', tracer: 'enemy', shooter: deadShooter,
    });
    expect(nearFront.hits.filter(h => h.source === 'sword_parry').length).toBe(1);
    expect(furtherFront.hits.filter(h => h.source === 'sword_parry').length).toBe(0);

    // 2. No live enemies in front within 40 m -> falls back straight along crosshair (-Z), hitting a far enemy at 55 m.
    nearFront.alive = false;
    furtherFront.alive = false;
    const farCrosshair = r.enemies.add(0, -55, 1e5);
    r.run(KATANA_PARRY.parryWindow + 0.02);

    tapParryClick();
    r.combat.fireRay(new THREE.Vector3(-8, 1.2, -12), new THREE.Vector3(8, -0.2, 12).normalize(), {
      damage: 16, source: 'enemy_rifle', team: 'enemy', tracer: 'enemy', shooter: deadShooter,
    });
    expect(farCrosshair.hits.filter(h => h.source === 'sword_parry').length).toBe(1);
  });

  it('rolls headshots at ~parryHeadChance (25%) with 2x damage and falls back between chest and head on partial cover', () => {
    restoreRandom = seedMathRandom(707);
    raiseGuardOnly();

    const shooter = r.enemies.add(0, -16, 1e8);
    tapParryClick();
    const total = 200;
    for (let i = 0; i < total; i++) {
      r.combat.fireRay(new THREE.Vector3(0, 1.0, -16), new THREE.Vector3(0, 0, 1), {
        damage: 10, source: 'enemy_rifle', team: 'enemy', tracer: 'enemy', shooter,
      });
    }
    const parryHits = shooter.hits.filter(h => h.source === 'sword_parry');
    expect(parryHits.length).toBe(total);
    const headshots = parryHits.filter(h => h.region === 'head').length;
    const rate = headshots / total;
    expect(rate).toBeGreaterThanOrEqual(KATANA_PARRY.parryHeadChance - 0.08);
    expect(rate).toBeLessThanOrEqual(KATANA_PARRY.parryHeadChance + 0.08);
    expect(parryHits.every(h => h.headshotMult === 2)).toBe(true);

    // Partial cover: low wall (top y = 1.12) blocks cut->chest (y ~1.03 at z=-8) while cut->head (y ~1.22) stays clear.
    r.physics.addStaticBox(new THREE.Vector3(0, 0.56, -8), new THREE.Vector3(6, 0.56, 0.4), null, 'concrete');
    r.physics.flushQueries();
    const before = shooter.hits.length;
    for (let i = 0; i < 10; i++) {
      r.combat.fireRay(new THREE.Vector3(0, 1.6, -16), new THREE.Vector3(0, -0.6, 16).normalize(), {
        damage: 15, source: 'enemy_rifle', team: 'enemy', tracer: 'enemy', shooter,
      });
    }
    const afterHits = shooter.hits.slice(before).filter(h => h.source === 'sword_parry');
    expect(afterHits.length).toBe(10);
    expect(afterHits.every(h => h.region === 'head')).toBe(true);
  });

  it('randomizes katana_perfect_parry pitch widely across [0.6, 1.6] on every successful click', () => {
    restoreRandom = seedMathRandom(808);
    const shooter = r.enemies.add(0, -16, 1e7);
    const shot: ShotSpec = { damage: 15, source: 'enemy_rifle', team: 'enemy', tracer: 'enemy', shooter };
    raiseGuardOnly();

    const pitches: number[] = [];
    for (let i = 0; i < 30; i++) {
      clearCounters();
      tapParryClick();
      r.combat.fireRay(new THREE.Vector3(0, 1.0, -16), new THREE.Vector3(0, 0, 1), shot);
      const played = soundCalls.filter(s => s.id === KATANA_PARRY.sound);
      expect(played.length).toBe(1);
      expect(played[0]!.pitchJitter).toBe(0);
      pitches.push(played[0]!.pitch!);
      // Wait for window + parry hit-stop to finish (successful parry has no cooldown).
      r.run(KATANA_PARRY.parryWindow + 0.12);
    }

    const minP = Math.min(...pitches);
    const maxP = Math.max(...pitches);
    expect(minP).toBeGreaterThanOrEqual(KATANA_PARRY.pitchMin);
    expect(maxP).toBeLessThanOrEqual(KATANA_PARRY.pitchMax);
    expect(minP).toBeLessThan(0.85);
    expect(maxP).toBeGreaterThan(1.35);
  });

  it('priority rule: incoming projectile within 0.25 s lookahead parries first and suppresses highlighted Instinct execution', () => {
    restoreRandom = seedMathRandom(901);
    let instinctTriggered = 0;
    const instinct: InstinctExec = {
      active: true,
      hasTarget: true,
      homing: false,
      trigger: () => {
        instinctTriggered++;
        return true;
      },
    };
    r.weapons.instinctExec = instinct;
    raiseGuardOnly();

    const shooter = r.enemies.add(0, -16, 1e5);
    const from = shooter.center.clone();
    const dir = r.player.eye.clone().sub(from).normalize();
    // Spawn rocket ~4.8 m out at 32 m/s (ETA 0.15 s <= 0.25 s lookahead).
    r.combat.spawnProjectile({
      origin: r.player.eye.clone().addScaledVector(dir, -4.8),
      velocity: dir.clone().multiplyScalar(32),
      kind: 'rocket',
      team: 'enemy',
      damage: 50,
      source: 'enemy_rocket',
      shooter,
      explosion: { radius: 4.5, damage: 50, kind: 'enemy' },
    });

    clearCounters();
    tapParryClick();

    // Lookahead parried the rocket -> parry wins, Instinct execution is NOT triggered.
    expect(instinctTriggered).toBe(0);
    expect(r.weapons.parrying).toBe(true);
    expect(r.combat.projectiles.active.filter(p => p.team === 'player' && p.source === 'sword_parry').length).toBe(1);
    expect(soundCalls.filter(s => s.id === KATANA_PARRY.sound).length).toBe(1);

    // Follow-up shot arriving inside the remaining 0.2 s parry window is also parried cleanly.
    r.combat.fireRay(new THREE.Vector3(0, 1.0, -16), new THREE.Vector3(0, 0, 1), {
      damage: 18, source: 'enemy_rifle', team: 'enemy', tracer: 'enemy', shooter,
    });
    expect(shooter.hits.filter(h => h.source === 'sword_parry').length).toBe(1);
  });

  it('priority rule: with no projectile in 0.25 s lookahead, highlighted Instinct target executes immediately without opening parry or whiff cooldown', () => {
    restoreRandom = seedMathRandom(902);
    let instinctTriggered = 0;
    let hasTarget = true;
    r.weapons.instinctExec = {
      get active() { return true; },
      get hasTarget() { return hasTarget; },
      get homing() { return false; },
      trigger: () => {
        instinctTriggered++;
        return true;
      },
    };
    raiseGuardOnly();

    // Spawn a rocket TOO FAR for the 0.25 s lookahead (~16 m out at 32 m/s => ETA 0.50 s > 0.25 s).
    const shooter = r.enemies.add(0, -24, 1e5);
    const from = shooter.center.clone();
    const dir = r.player.eye.clone().sub(from).normalize();
    r.combat.spawnProjectile({
      origin: r.player.eye.clone().addScaledVector(dir, -16),
      velocity: dir.clone().multiplyScalar(32),
      kind: 'rocket',
      team: 'enemy',
      damage: 45,
      source: 'enemy_rocket',
      shooter,
      explosion: { radius: 4, damage: 45, kind: 'enemy' },
    });

    clearCounters();
    tapParryClick();

    // Lookahead parried 0 -> Instinct target executes now; parry window NOT opened, no snap deflect, no parry sound.
    expect(instinctTriggered).toBe(1);
    expect(r.weapons.parrying).toBe(false);
    expect(deflectCalls).toBe(0);
    expect(soundCalls.filter(s => s.id === KATANA_PARRY.sound).length).toBe(0);

    // No whiff cooldown was incurred: once Instinct has no target, an immediate follow-up click opens parry right away.
    hasTarget = false;
    r.run(0.05);
    tapParryClick();
    expect(r.weapons.parrying).toBe(true);
  });

  it('priority rule: with no lookahead shot and no highlighted Instinct target, keeps the 0.2 s parry window open (and whiffs to 0.4 s cooldown)', () => {
    restoreRandom = seedMathRandom(903);
    let instinctTriggered = 0;
    r.weapons.instinctExec = {
      active: true,
      hasTarget: false,
      homing: false,
      trigger: () => {
        instinctTriggered++;
        return true;
      },
    };
    raiseGuardOnly();

    // 1. Click with nothing in lookahead and no Instinct target -> opens 0.2 s parry window and parries a shot arriving in it.
    const shooter = r.enemies.add(0, -16, 1e5);
    clearCounters();
    tapParryClick();
    expect(instinctTriggered).toBe(0);
    expect(r.weapons.parrying).toBe(true);
    expect(deflectCalls).toBe(1);

    r.combat.fireRay(new THREE.Vector3(0, 1.0, -16), new THREE.Vector3(0, 0, 1), {
      damage: 16, source: 'enemy_rifle', team: 'enemy', tracer: 'enemy', shooter,
    });
    expect(shooter.hits.filter(h => h.source === 'sword_parry').length).toBe(1);

    // 2. After window closes, clicking again with nothing arriving whiffs into 0.4 s cooldown.
    r.run(KATANA_PARRY.parryWindow + 0.12);
    expect(r.weapons.parrying).toBe(false);
    tapParryClick();
    expect(r.weapons.parrying).toBe(true);
    r.run(KATANA_PARRY.parryWindow + 0.02);
    expect(r.weapons.parrying).toBe(false);

    // Locked out during 0.4 s whiff cooldown.
    r.run(0.15);
    tapParryClick();
    expect(r.weapons.parrying).toBe(false);
  });

  it('sheathed katana: first click draws instead of guarding/parrying, and parry only works once drawn', () => {
    restoreRandom = seedMathRandom(904);
    // Re-equip the katana fresh so it starts sheathed (katana-iai rule).
    r.weapons.switchTo('smg');
    r.run(0.3);
    r.weapons.switchTo('sword');
    r.run(0.5);

    expect(r.weapons.katanaDrawn).toBe(false);
    expect(r.weapons.katanaSheath.state).toBe('sheathed');
    expect(r.weapons.guarding).toBe(false);
    expect(r.weapons.parrying).toBe(false);
    expect(r.weapons.guard(new THREE.Vector3(0, 0, 1))).toBe('none');

    // Lookahead must not parry while sheathed.
    const shooter = r.enemies.add(0, -15, 1e5);
    const from = shooter.center.clone();
    const dir = r.player.eye.clone().sub(from).normalize();
    r.combat.spawnProjectile({
      origin: r.player.eye.clone().addScaledVector(dir, -4.5),
      velocity: dir.clone().multiplyScalar(32),
      kind: 'rocket',
      team: 'enemy',
      damage: 40,
      source: 'enemy_rocket',
      shooter,
      explosion: { radius: 4, damage: 40, kind: 'enemy' },
    });
    expect(r.combat.parryLookahead(KATANA_PARRY.parryLookahead, false)).toBe(0);
    r.combat.projectiles.clear();

    // First click while sheathed draws the katana (does not enter guard or parry).
    r.input.simulate('fire', true);
    r.run(1 / 60);
    r.input.simulate('fire', false);
    expect(r.weapons.katanaSheath.state).toBe('drawing');
    expect(r.weapons.katanaDrawn).toBe(false);
    expect(r.weapons.guarding).toBe(false);
    expect(r.weapons.parrying).toBe(false);

    // Holding RMB + tapping LMB during the draw slash still does not guard or parry.
    r.input.simulate('aim', true);
    r.input.simulate('fire', true);
    r.run(0.05);
    r.input.simulate('fire', false);
    expect(r.weapons.guarding).toBe(false);
    expect(r.weapons.parrying).toBe(false);

    // Once the draw slash finishes (0.28 s), the katana is drawn and holding RMB raises guard, then LMB parries.
    r.run(0.35);
    expect(r.weapons.katanaDrawn).toBe(true);
    expect(r.weapons.guarding).toBe(true);
    expect(r.weapons.parrying).toBe(false);

    tapParryClick();
    expect(r.weapons.parrying).toBe(true);
    r.combat.fireRay(new THREE.Vector3(0, 1.0, -15), new THREE.Vector3(0, 0, 1), {
      damage: 20, source: 'enemy_rifle', team: 'enemy', tracer: 'enemy', shooter,
    });
    expect(shooter.hits.filter(h => h.source === 'sword_parry').length).toBe(1);
  });
});
