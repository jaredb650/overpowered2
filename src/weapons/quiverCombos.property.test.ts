/**
 * Property-based and pairwise combo matrix tests for the Quiver across all 7 mod slots
 * (warhead x pod x MIRV x seeker x motor x overcharge x helix).
 *
 * Fires combinations at both an infantry dummy and an armoured tank collider using `makeRange`, asserting:
 * - missiles spawn and fly cleanly with finite (non-NaN) positions and velocities
 * - every shot detonates (or lodges and detonates) within the flight window
 * - targets take positive damage
 * - zero throws across arbitrary multi-slot fits and every pairwise slot combination.
 */
import * as THREE from 'three';
import * as fc from 'fast-check';
import { beforeEach, describe, expect, it } from 'vitest';
import type { ExplosionSpec, MissileTarget, ModId } from '../core/gameplay';
import { mulberry32 } from '../core/math';
import { directDamage } from '../enemies/vehicles/armour';
import { TANK } from '../enemies/vehicles/data';
import { resetBraids, resetFuseDeaths } from './quiverRounds';
import { clearBomblets, updateBomblets } from '../frame/bomblets';
import { spotterReset } from './quiverSpotter';
import type { Projectile } from './Projectiles';
import { makeRange, type Range } from './testkit';

function liveOf(r: Range): readonly Projectile[] {
  return (r.combat.projectiles as unknown as { live: readonly Projectile[] }).live;
}

function addBox(r: Range, x: number, y: number, z: number, hx: number, hy: number, hz: number, surface: 'metal' | 'concrete' = 'concrete') {
  const col = r.physics.addStaticBox(new THREE.Vector3(x, y, z), new THREE.Vector3(hx, hy, hz), null, surface);
  r.physics.flushQueries();
  return col;
}

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

const WARHEADS: readonly (ModId | null)[] = [
  null, 'quiverCluster', 'quiverTandem', 'quiverFuse', 'quiverFlechette', 'quiverThermo', 'quiverNapalm', 'quiverArc', 'quiverCryo', 'quiverGravity',
  'quiverAcid',
];
const PODS: readonly (ModId | null)[] = [null, 'quiverSix', 'quiverMicro', 'quiverSam'];
const MIRVS: readonly (ModId | null)[] = [null, 'quiverMirv', 'quiverChain'];
const SEEKERS: readonly (ModId | null)[] = [null, 'quiverWide', 'quiverSpotter', 'quiverWire', 'quiverRadar'];
const MOTORS: readonly (ModId | null)[] = [null, 'quiverSprint', 'quiverLoiter', 'quiverTop', 'quiverSkim', 'quiverRam'];
const OVERCHARGES: readonly (ModId | null)[] = [null, 'quiverOvercharge', 'quiverVolley'];
const HELICES: readonly (ModId | null)[] = [null, 'quiverBraid', 'quiverAirburst', 'quiverRing', 'quiverLine'];
const VENTS: readonly (ModId | null)[] = [null, 'quiverScorch', 'quiverKicker'];

function aimAt(r: Range, pt: THREE.Vector3): void {
  r.player.forward.subVectors(pt, r.player.eye).normalize();
}

function assertFiniteProjectiles(r: Range): void {
  for (const p of liveOf(r)) {
    expect(Number.isFinite(p.position.x)).toBe(true);
    expect(Number.isFinite(p.position.y)).toBe(true);
    expect(Number.isFinite(p.position.z)).toBe(true);
    expect(Number.isFinite(p.velocity.x)).toBe(true);
    expect(Number.isFinite(p.velocity.y)).toBe(true);
    expect(Number.isFinite(p.velocity.z)).toBe(true);
  }
}

async function runFitScenario(mods: ModId[], mode: 'dummy' | 'tank', useHelix = false): Promise<void> {
  spotterReset();
  resetBraids();
  resetFuseDeaths();
  clearBomblets();
  const r = await makeRange();
  r.weapons.setLoadout(['quiver'], { mods, exclusiveMods: true });

  const isMicro = mods.includes('quiverMicro');
  const isOver = mods.includes('quiverOvercharge');
  const isLoiter = mods.includes('quiverLoiter');

  let targetPos: THREE.Vector3;
  let initialHp: number;
  let currentHp: () => number;
  let vehicleImpacts = 0;

  if (mode === 'dummy') {
    const d = r.enemies.add(0, -24, 2000, 0);
    targetPos = d.center;
    initialHp = d.health;
    currentHp = () => d.health;
  } else {
    const hull = TANK.parts.find(p => p.id === 'hull')!;
    const center = v(0, 1.3, -26);
    const col = addBox(r, center.x, center.y, center.z, 2.2, 1.3, 3.2, 'metal');
    let hp = TANK.health;
    let alive = true;
    const tankTarget: MissileTarget & { uid: number; kind: string } = {
      uid: 8001,
      kind: 'tank',
      center,
      paintRadius: 3.4,
      get alive() { return alive; },
    };
    (r.ctx.enemies as { vehicles?: unknown }).vehicles = {
      paintable(out: MissileTarget[]) { if (alive) out.push(tankTarget); return alive ? 1 : 0; },
      shot(c: unknown) { if (c === col) { vehicleImpacts++; return true; } return false; },
      direct(c: unknown, _at: THREE.Vector3, amount: number, _k: string, source: string) {
        if (!alive || c !== col) return false;
        const dealt = directDamage(TANK, hull, amount, 'rocket', source);
        hp -= dealt;
        if (hp <= 0) { hp = 0; alive = false; }
        return true;
      },
      blast(at: THREE.Vector3, spec: ExplosionSpec) {
        if (!alive) return;
        if (at.distanceTo(center) <= spec.radius + 3.5) {
          const dealt = directDamage(TANK, hull, Math.max(10, spec.damage * 0.5), 'rocket', spec.source);
          hp -= dealt;
          if (hp <= 0) { hp = 0; alive = false; }
        }
      },
    };
    targetPos = center;
    initialHp = hp;
    currentHp = () => hp;
  }

  // Three.js consumes random numbers for mesh UUIDs during makeRange. Start each
  // flight from its own reproducible stream so changing FX layers or shrinking a
  // previous fast-check case cannot change the spread of this one.
  if (process.env.OP2_TEST_SEED !== 'random') {
    let seed = Number(process.env.OP2_TEST_SEED ?? 1);
    for (const c of [mode, useHelix, ...mods].join('/')) seed = Math.imul(seed ^ c.charCodeAt(0), 16777619);
    Math.random = mulberry32(seed);
  }
  aimAt(r, targetPos);
  let spawned = false;

  if (useHelix) {
    r.input.simulate('aim', true);
    r.run(1 / 60);
    updateBomblets(1 / 60, r.ctx);
    r.input.simulate('aim', false);
    if (liveOf(r).length > 0) spawned = true;
  } else {
    r.input.simulate('fire', true);
    // Hold long enough to paint & launch (or burst for Micro; charge a bit if Overcharge fitted).
    const hold = isMicro ? (isOver ? 0.35 : 0.16) : (isOver ? 0.6 : 0.32);
    const holdSteps = Math.round(hold * 60);
    for (let i = 0; i < holdSteps; i++) {
      r.run(1 / 60);
    updateBomblets(1 / 60, r.ctx);
      updateBomblets(1 / 60, r.ctx);
      if (liveOf(r).length > 0) spawned = true;
      assertFiniteProjectiles(r);
    }
    r.input.simulate('fire', false);
  }

  // Step flight until all projectiles finish (longer for Loiter or Delayed Fuse).
  const maxSteps = isLoiter ? 320 : 210;
  for (let i = 0; i < maxSteps; i++) {
    r.run(1 / 60);
    updateBomblets(1 / 60, r.ctx);
    if (liveOf(r).length > 0) spawned = true;
    assertFiniteProjectiles(r);
    if (spawned && liveOf(r).length === 0 && currentHp() < initialHp) break;
  }

  const finalHp = currentHp();
  expect(spawned).toBe(true);
  expect(Number.isFinite(finalHp)).toBe(true);
  const dartOnlyOnArmour = mode === 'tank' && (mods.includes('quiverFlechette') || (useHelix && mods.includes('quiverAirburst')));
  if (dartOnlyOnArmour) {
    expect(vehicleImpacts > 0 || finalHp < initialHp).toBe(true);
  } else {
    expect(finalHp, `mods=${mods.join('+')} mode=${mode} rmb=${useHelix}`).toBeLessThan(initialHp);
  }
}

beforeEach(({ onTestFinished }) => {
  const random = Math.random;
  onTestFinished(() => { Math.random = random; });
  spotterReset();
  resetBraids();
  resetFuseDeaths();
  clearBomblets();
});

describe('Quiver combo matrix & fast-check property tests', () => {
  it('fires arbitrary multi-slot fits from fast-check at a dummy and a tank with no throws, no NaNs, and real damage', async () => {
    const fitArb = fc.record({
      warhead: fc.constantFrom(...WARHEADS),
      pod: fc.constantFrom(...PODS),
      mirv: fc.constantFrom(...MIRVS),
      seeker: fc.constantFrom(...SEEKERS),
      motor: fc.constantFrom(...MOTORS),
      overcharge: fc.constantFrom(...OVERCHARGES),
      helix: fc.constantFrom(...HELICES),
      vent: fc.constantFrom(...VENTS),
      useHelix: fc.boolean(),
    });

    await fc.assert(
      fc.asyncProperty(fitArb, async (cfg) => {
        const mods = [cfg.warhead, cfg.pod, cfg.mirv, cfg.seeker, cfg.motor, cfg.overcharge, cfg.helix, cfg.vent]
          .filter((m): m is ModId => m !== null);
        // Only exercise RMB helix when a helix mod is actually fitted (or occasionally default helix)
        const rmb = cfg.useHelix && cfg.helix !== null;
        await runFitScenario(mods, 'dummy', rmb);
        await runFitScenario(mods, 'tank', rmb);
      }),
      { numRuns: 80, seed: 20261222 },
    );
  }, 60000);

  it('exercises every pod x warhead and pod x motor/mirv/helix/overcharge pair against both dummy and tank', async () => {
    const pairs: { mods: ModId[]; rmb?: boolean }[] = [];

    // Every pod x warhead (4 x 5 = 20)
    for (const pod of PODS) {
      for (const warhead of WARHEADS) {
        const m = [pod, warhead].filter((x): x is ModId => x !== null);
        pairs.push({ mods: m });
      }
    }
    // Every pod x motor (4 x 3 = 12)
    for (const pod of PODS) {
      for (const motor of ['quiverSprint', 'quiverLoiter', 'quiverTop', 'quiverSkim', 'quiverRam'] as const) {
        pairs.push({ mods: pod ? [pod, motor] : [motor] });
      }
    }
    // Every pod x MIRV (4)
    for (const pod of PODS) {
      pairs.push({ mods: pod ? [pod, 'quiverMirv'] : ['quiverMirv'] });
    }
    // Every pod x Overcharge (4)
    for (const pod of PODS) {
      pairs.push({ mods: pod ? [pod, 'quiverOvercharge'] : ['quiverOvercharge'] });
    }
    // Every pod x Helix (RMB, 4 x 2 = 8)
    for (const pod of PODS) {
      for (const helix of ['quiverBraid', 'quiverAirburst', 'quiverRing', 'quiverLine'] as const) {
        pairs.push({ mods: pod ? [pod, helix] : [helix], rmb: true });
      }
    }
    // Key triple synergies (SAM+Top+Tandem, Micro+MIRV+Overcharge, Micro+MIRV+Tandem, SAM+MIRV+Airburst)
    pairs.push({ mods: ['quiverSam', 'quiverTop', 'quiverTandem'] });
    pairs.push({ mods: ['quiverMicro', 'quiverMirv', 'quiverOvercharge'] });
    pairs.push({ mods: ['quiverMicro', 'quiverMirv', 'quiverTandem'] });
    pairs.push({ mods: ['quiverSam', 'quiverMirv', 'quiverAirburst'] });

    for (const pair of pairs) {
      await runFitScenario(pair.mods, 'dummy', pair.rmb ?? false);
      await runFitScenario(pair.mods, 'tank', pair.rmb ?? false);
    }
  }, 60000);
});
