/**
 * Katana guard ricochet & explosive / tank-shell deflection tests.
 * Proves statistical rates (50% ricochet, 35% aimed), targeting & safety rules,
 * explosive projectile deflection, tank shell return-to-sender, parry preservation,
 * and riot shield non-regression.
 */
import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Ally } from '../../allies';
import type { MissileTarget, ShotSpec, VehicleTargets } from '../../core/gameplay';
import { SeededRandom } from '../../core/math';
import { SWORD } from '../data';
import { makeRange, type Range } from '../testkit';
import { KATANA_RICOCHET } from './data';
import { pickRicochetTarget, randomAwayDirection, resolveRicochetDirection, tankShellReturnDirection } from './ricochet';

function seedMathRandom(seed: number): () => void {
  const next = new SeededRandom().seed(seed);
  const spy = vi.spyOn(Math, 'random').mockImplementation(next);
  return () => spy.mockRestore();
}

describe('katana guard ricochet & explosive deflection', () => {
  let r: Range;
  let restoreRandom: (() => void) | null = null;

  beforeEach(async () => {
    r = await makeRange();
    r.reset();
    r.weapons.give('sword');
    r.weapons.switchTo('sword');
    r.run(0.5);
  });

  afterEach(() => {
    restoreRandom?.();
    restoreRandom = null;
    vi.restoreAllMocks();
  });

  /** Holds right-click (`aim`) past the opening stab and past `parryWindow` so every shot is an ordinary block. */
  function holdBlock(): void {
    r.input.simulate('aim', true);
    r.run(0.35 + SWORD.windup.parryWindow + 0.15);
    expect(r.weapons.guarding).toBe(true);
  }

  /** Holds right-click (`aim`) until guard opens, then taps left-click (`fire`) to open the parry window. */
  function holdParry(): void {
    r.input.simulate('aim', true);
    for (let i = 0; i < 60 && !r.weapons.guarding; i++) r.run(1 / 60);
    expect(r.weapons.guarding).toBe(true);
    r.input.simulate('fire', true);
    r.run(1 / 60);
    r.input.simulate('fire', false);
    expect(r.weapons.parrying).toBe(true);
  }

  it('ricochets ~50% of blocked bullets and aims ~35% of ricochets at a live enemy (1000 seeded shots)', () => {
    restoreRandom = seedMathRandom(20261206);
    holdBlock();

    // Enemy straight ahead within aimRange (40 m) in clear line of sight.
    const enemy = r.enemies.add(0, -18, 1e7);
    const enemyPos = new THREE.Vector3(0, 1.0, -18);
    const shotDir = new THREE.Vector3(0, 0, 1);
    const shot: ShotSpec = { damage: 10, source: 'enemy_rifle', team: 'enemy', tracer: 'enemy' };

    let ricochets = 0;
    let slices = 0;
    const prevSounds = r.record.sounds.length;

    const total = 1000;
    for (let i = 0; i < total; i++) {
      const beforeTracer = r.record.tracers.length;
      r.combat.fireRay(enemyPos, shotDir, shot);
      // Incoming enemy ray emits 1 ('enemy') tracer; a ricochet emits a second ('heavy') tracer.
      const added = r.record.tracers.length - beforeTracer;
      if (added >= 2) ricochets++;
      else slices++;
    }

    expect(r.player.damage.length).toBe(0);
    expect(ricochets + slices).toBe(total);

    const ricochetRate = ricochets / total;
    expect(ricochetRate).toBeGreaterThanOrEqual(KATANA_RICOCHET.ricochetChance - 0.05);
    expect(ricochetRate).toBeLessThanOrEqual(KATANA_RICOCHET.ricochetChance + 0.05);

    const ricochetHits = enemy.hits.filter(h => h.source === 'sword_ricochet');
    // Aimed ricochets always hit the live enemy ahead; a tiny fraction of random forward rays can also clip them.
    const hitRate = ricochetHits.length / ricochets;
    expect(hitRate).toBeGreaterThanOrEqual(KATANA_RICOCHET.ricochetAimChance - 0.05);
    expect(hitRate).toBeLessThanOrEqual(KATANA_RICOCHET.ricochetAimChance + 0.06);

    // Every ricochet dealt at least minDamage (15) even though incoming damage was 10.
    expect(ricochetHits.every(h => h.amount >= KATANA_RICOCHET.minDamage)).toBe(true);
    // Ricochet sound played from existing audio catalog once per ricochet.
    const ricochetSounds = r.record.sounds.slice(prevSounds).filter(s => s === KATANA_RICOCHET.ricochetSound);
    expect(ricochetSounds.length).toBe(ricochets);
  });

  it('sends random ricochets in the forward hemisphere away from the player and avoids allies', () => {
    restoreRandom = seedMathRandom(9001);
    const from = new THREE.Vector3(0, 1.0, -0.78);
    const forward = new THREE.Vector3(0, 0, -1);
    const out = new THREE.Vector3();

    // Place a live ally directly in front of the player at 8 m.
    const ally: Pick<Ally, 'alive' | 'center'> = {
      center: new THREE.Vector3(0, 1.0, -8),
      alive: true,
    };
    r.ctx.allies = { allies: [ally] } as unknown as typeof r.ctx.allies;

    const toAlly = new THREE.Vector3();
    for (let i = 0; i < 500; i++) {
      randomAwayDirection(r.ctx, from, forward, out);
      // Always in the forward hemisphere away from the player's face.
      expect(out.length()).toBeCloseTo(1, 4);
      expect(out.dot(forward)).toBeGreaterThanOrEqual(KATANA_RICOCHET.minForwardDot - 1e-5);
      // Never passes within allyClearance of the live ally.
      toAlly.subVectors(ally.center, from);
      const proj = toAlly.dot(out);
      if (proj > 0) {
        const perp2 = toAlly.lengthSq() - proj * proj;
        expect(perp2).toBeGreaterThanOrEqual(KATANA_RICOCHET.allyClearance * KATANA_RICOCHET.allyClearance - 1e-3);
      }
    }
  });

  it('prefers front enemies in LOS within 40 m and falls back to random when blocked or out of range', () => {
    restoreRandom = seedMathRandom(42);
    const from = new THREE.Vector3(0, 1.0, -0.78);
    const forward = new THREE.Vector3(0, 0, -1);
    const out = new THREE.Vector3();

    const frontEnemy = r.enemies.add(2, -16, 100);
    const sideEnemy = r.enemies.add(10, 2, 100); // behind forward plane (dot < 0)
    const farEnemy = r.enemies.add(0, -(KATANA_RICOCHET.aimRange + 8), 100);
    const deadEnemy = r.enemies.add(0, -10, 100);
    deadEnemy.alive = false;

    // With both front and side enemies in LOS, always picks frontEnemy.
    for (let i = 0; i < 30; i++) {
      const picked = pickRicochetTarget(r.ctx, from, forward, out);
      expect(picked).toBe(frontEnemy);
      const expected = frontEnemy.center.clone().sub(from).normalize();
      expect(out.dot(expected)).toBeGreaterThan(0.999);
    }

    // Put a wall in front of frontEnemy at z = -8: LOS blocked, so sideEnemy (still in LOS, dot > -0.7) is chosen.
    r.wall(-8, 1);
    const afterWall = pickRicochetTarget(r.ctx, from, forward, out);
    expect(afterWall).toBe(sideEnemy);

    // Kill sideEnemy: farEnemy is beyond aimRange and frontEnemy is behind wall -> null -> resolveRicochetDirection falls back to random.
    sideEnemy.alive = false;
    expect(pickRicochetTarget(r.ctx, from, forward, out)).toBeNull();
    expect(farEnemy.alive).toBe(true);
    const outcome = resolveRicochetDirection(r.ctx, from, forward, out);
    expect(outcome.aimed).toBe(false);
    expect(outcome.target).toBeNull();
    expect(out.dot(forward)).toBeGreaterThanOrEqual(KATANA_RICOCHET.minForwardDot - 1e-5);
  });

  it('click-in-guard parry returns shots straight to their shooter as sword_parry', () => {
    restoreRandom = seedMathRandom(1337);
    const enemy = r.enemies.add(0, -14, 1e5);
    holdParry();

    r.combat.fireRay(new THREE.Vector3(0, 1.0, -14), new THREE.Vector3(0, 0, 1), {
      damage: 20, source: 'enemy_rifle', team: 'enemy', tracer: 'enemy', shooter: enemy,
    });

    expect(r.player.damage.length).toBe(0);
    const parryHits = enemy.hits.filter(h => h.source === 'sword_parry');
    const ricochetHits = enemy.hits.filter(h => h.source === 'sword_ricochet');
    expect(parryHits.length).toBe(1);
    expect(ricochetHits.length).toBe(0);
    expect(parryHits[0]!.amount).toBeCloseTo(20 * SWORD.windup.parryDamage, 1);
  });

  it('always deflects explosive projectiles (rockets, GL rounds, grenades) as live player projectiles', () => {
    restoreRandom = seedMathRandom(777);
    holdBlock();

    // Place a wall 16 m ahead and an enemy in front of it so deflected explosives detonate and hurt enemies.
    r.wall(-16, 1);
    const target = r.enemies.add(0, -14, 1e5);

    // 1. 20 enemy rockets: 100% deflected (never sliced, never explode on player).
    for (let i = 0; i < 20; i++) {
      const beforeSerial = r.combat.projectiles.active.reduce((m, p) => Math.max(m, p.serial), 0);
      r.combat.spawnProjectile({
        origin: new THREE.Vector3(0, 1.0, -3.5),
        velocity: new THREE.Vector3(0, 0, 32),
        kind: 'rocket',
        team: 'enemy',
        damage: 55,
        source: 'enemy_rocket',
        explosion: { radius: 4.5, damage: 55, kind: 'enemy' },
      });
      // Step frame-by-frame until the enemy rocket is intercepted by the katana guard.
      for (let f = 0; f < 30 && r.combat.projectiles.active.some(p => p.team === 'enemy'); f++) {
        r.run(1 / 60);
      }
      const deflected = r.combat.projectiles.active.filter(
        p => p.serial > beforeSerial && p.team === 'player' && p.source === 'sword_ricochet' && p.explosive,
      );
      expect(deflected.length).toBe(1);
      // Verify it flies away from the player in the forward hemisphere.
      expect(deflected[0]!.velocity.clone().normalize().dot(r.player.forward)).toBeGreaterThan(0);
      // Let it fly out and explode if aimed at the wall/target.
      r.run(0.7);
    }

    expect(r.player.damage.length).toBe(0);
    expect(r.record.blasts.length).toBeGreaterThan(0);
    expect(target.hits.some(h => h.source === 'sword_ricochet')).toBe(true);

    // 2. Enemy grenade-launcher shell (gravity > 0, kind: 'shell', explosive): always deflected.
    const blastsBeforeGl = r.record.blasts.length;
    r.combat.spawnProjectile({
      origin: new THREE.Vector3(0, 1.1, -3),
      velocity: new THREE.Vector3(0, 0.5, 25),
      gravity: 12,
      kind: 'shell',
      team: 'enemy',
      damage: 45,
      source: 'enemy_gl',
      explosion: { radius: 4, damage: 45, kind: 'enemy' },
    });
    r.run(0.15);
    expect(r.combat.projectiles.active.some(p => p.team === 'player' && p.source === 'sword_ricochet' && p.explosive)).toBe(true);
    r.run(1.5);
    expect(r.player.damage.length).toBe(0);
    expect(r.record.blasts.length).toBeGreaterThan(blastsBeforeGl);

    // 3. Thrown enemy frag grenade (kind: 'grenade', fuse > 0): always deflected as a live player grenade.
    const blastsBeforeFrag = r.record.blasts.length;
    r.combat.spawnProjectile({
      origin: new THREE.Vector3(0, 1.1, -2.5),
      velocity: new THREE.Vector3(0, 1.5, 18),
      gravity: 14,
      kind: 'grenade',
      team: 'enemy',
      damage: 10,
      fuse: 0.4,
      source: 'enemy_grenade',
      explosion: { radius: 5, damage: 80, kind: 'enemy' },
    });
    r.run(0.18);
    const deflectedGrenade = r.combat.projectiles.active.find(p => p.kind === 'grenade' && p.team === 'player' && p.source === 'sword_ricochet');
    expect(deflectedGrenade).toBeDefined();
    expect(deflectedGrenade!.fuse).toBeGreaterThanOrEqual(KATANA_RICOCHET.minDeflectFuse - 0.25);
    r.run(1.5);
    expect(r.player.damage.length).toBe(0);
    expect(r.record.blasts.length).toBeGreaterThan(blastsBeforeFrag);
  });

  it('always deflects tank shells straight back at the tank that fired them and hits it', () => {
    restoreRandom = seedMathRandom(555);
    holdBlock();

    // Place distracting infantry enemies right in front of the player to prove tank shells ignore the random/enemy roll.
    r.enemies.add(-6, -10, 1e5);
    r.enemies.add(6, -10, 1e5);

    // Place a tank at (5, 0, -24) with a real Rapier hull collider and vehicles.direct hook.
    const tankCenter = new THREE.Vector3(5, 1.2, -24);
    const tankCollider = r.physics.addStaticBox(tankCenter, new THREE.Vector3(2.2, 1.4, 3.2), null, 'metal');
    r.physics.flushQueries();
    const tank: MissileTarget = {
      center: tankCenter.clone(),
      alive: true,
      aimLift: 0.4,
      paintRadius: 3.5,
    };
    const directHits: Array<{ damage: number; kind: string; source: string }> = [];
    (r.ctx.enemies as { vehicles?: VehicleTargets | null }).vehicles = {
      direct: (collider, _point, damage, kind, source) => {
        if (collider === tankCollider) {
          directHits.push({ damage, kind, source });
          return true;
        }
        return false;
      },
      shot: () => false,
      blast: () => 0,
      chopperAt: () => false,
      setFriendly: () => {},
    };

    // Verify tankShellReturnDirection math directly.
    const aimOut = new THREE.Vector3();
    expect(tankShellReturnDirection(new THREE.Vector3(0, 1, -0.78), tank, tankCenter, r.player.forward, aimOut)).toBe(true);
    const expectedDir = tankCenter.clone().add(new THREE.Vector3(0, 0.4, 0)).sub(new THREE.Vector3(0, 1, -0.78)).normalize();
    expect(aimOut.dot(expectedDir)).toBeGreaterThan(0.999);

    // Fire 10 tank_cannon shells from the tank's muzzle toward the guarding player.
    const muzzle = new THREE.Vector3(5, 1.6, -20.5);
    const incomingDir = r.player.eye.clone().sub(muzzle).normalize();

    for (let i = 0; i < 10; i++) {
      r.combat.spawnProjectile({
        origin: muzzle.clone(),
        velocity: incomingDir.clone().multiplyScalar(95),
        kind: 'shell',
        team: 'enemy',
        damage: 60,
        source: 'tank_cannon',
        gravity: 0,
        shooter: tank,
        explosion: { radius: 6, damage: 60, kind: 'enemy' },
      });

      // Step until shell reaches katana guard (~0.23 s).
      r.run(0.24);
      const returned = r.combat.projectiles.active.find(p => p.team === 'player' && p.kind === 'shell');
      expect(returned).toBeDefined();
      expect(returned!.target).toBe(tank);
      expect(returned!.blastKind).toBe('shell');
      expect(returned!.turnRate).toBeGreaterThan(0);

      // Velocity points straight back at the tank.
      const toTank = tankCenter.clone().add(new THREE.Vector3(0, 0.4, 0)).sub(returned!.position).normalize();
      expect(returned!.velocity.clone().normalize().dot(toTank)).toBeGreaterThan(0.99);

      // Let it fly back and hit the tank hull!
      r.run(0.45);
    }

    expect(r.player.damage.length).toBe(0);
    expect(directHits.length).toBe(10);
    expect(directHits.every(h => h.kind === 'shell' && h.source === 'sword_ricochet')).toBe(true);
  });

  it('leaves riot shield rules completely untouched (no bullet ricochets, no explosive deflection)', () => {
    restoreRandom = seedMathRandom(1234);
    r.weapons.give('rivet');
    r.weapons.grantMod('rivetShield');
    expect(r.weapons.fitMod('rivetShield', true)).toBe(true);
    r.weapons.switchTo('rivet');
    r.run(0.5);
    // Raise riot shield via aim.
    r.input.simulate('aim', true);
    r.run(0.3);

    const enemy = r.enemies.add(0, -14, 1e5);
    const from = new THREE.Vector3(0, 1.0, -14);
    const dir = new THREE.Vector3(0, 0, 1);

    // 40 blocked bullets on riot shield: zero ricochet hits on enemy.
    for (let i = 0; i < 40; i++) {
      r.combat.fireRay(from, dir, { damage: 10, source: 'enemy_rifle', team: 'enemy', tracer: 'enemy' });
    }
    expect(enemy.hits.filter(h => h.source === 'sword_ricochet').length).toBe(0);

    // Incoming explosive projectile is NOT deflected by riot shield.
    r.combat.spawnProjectile({
      origin: new THREE.Vector3(0, 1.0, -3),
      velocity: new THREE.Vector3(0, 0, 30),
      kind: 'rocket',
      team: 'enemy',
      damage: 50,
      source: 'enemy_rocket',
      explosion: { radius: 4, damage: 50, kind: 'enemy' },
    });
    r.run(0.2);
    expect(r.combat.projectiles.active.some(p => p.team === 'player' && p.source === 'sword_ricochet')).toBe(false);
  });
});
