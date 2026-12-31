/**
 * Comprehensive tests for Quiver fixes and full mod-matrix combos:
 * 1. SAM + Top attack (ground targets at 20/45/90 m, moving tank, low ceiling fallback, aircraft keeps PN + prox).
 * 2. Tandem penetrator reliability & armoured vehicle one-shot (all tank parts, shares for MIRV/Micro/Nano,
 *    overcharged wall + roof-gunner piercing, flush-wall enemy hit, boss cap, co-op host claim validation).
 * 3. Micro pod ("swarm") + MIRV nano rockets easter egg (split counts, damage budget, cute pop audio/FX, pool cap, wire).
 * 4. Unlocked combos: Micro + Overcharge, SAM + MIRV multi-target, SAM + Braid, SAM + Airburst flak (LMB & RMB),
 *    SAM + Loiter CAP, SAM + Wide, SAM + Delayed Fuse aircraft lodging, Cluster + Top circular, Flechette + Top downward.
 */
import * as THREE from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ExplosionSpec, MissileTarget, ModId, ProjectileSpec } from '../core/gameplay';
import { directDamage, TANDEM_ARMOUR_MOST } from '../enemies/vehicles/armour';
import { CHOPPER, HUMVEE, TANK, TRUCK } from '../enemies/vehicles/data';
import { ClaimValidator } from '../net/authority';
import type { VehicleClaim } from '../net/worldProtocol';
import {
  HELIX_END, MOTOR, QUIVER_MODS, WARHEAD, isNanoRound, type QuiverRound,
} from './quiverMods';
import {
  QPHASE, decodeQuiverWire, encodeQuiverWire, resetBraids, resetFuseDeaths,
} from './quiverRounds';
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

function equip(r: Range, mods: readonly ModId[]): void {
  r.weapons.setLoadout(['quiver'], { mods, exclusiveMods: true });
}

function aimAt(r: Range, pt: THREE.Vector3): void {
  r.player.forward.subVectors(pt, r.player.eye).normalize();
}

function stepSim(r: Range, seconds: number, fps = 60): void {
  const frames = Math.max(1, Math.round(seconds * fps));
  for (let i = 0; i < frames; i++) {
    r.run(1 / fps, fps);
    updateBomblets(1 / fps, r.ctx);
  }
}

function round(over: Partial<QuiverRound> = {}): QuiverRound {
  return {
    warhead: 0, motor: 0, mirv: 0, charge: 0, sam: false, micro: false, child: false,
    helix: 0, salvo: 0, salvoId: 0, share: 1, slot: 0, hops: 0, wire: false, plunge: false, ...over,
  };
}

interface TankRig {
  target: MissileTarget & { uid: number; kind: string; velocity: THREE.Vector3 };
  collider: unknown;
  hp: number;
  alive: boolean;
  directCalls: { source: string; amount: number; dealt: number }[];
  blastCalls: { source: string; damage: number }[];
}

/** Places a real Rapier box collider representing a 1000 HP armoured tank and wires `ctx.enemies.vehicles`. */
function placeTank(
  r: Range,
  center: THREE.Vector3,
  partId: 'hull' | 'turret' | 'trackLeft' | 'engine' = 'hull',
  vel = v(0, 0, 0),
): TankRig {
  const part = TANK.parts.find(p => p.id === partId)!;
  const col = addBox(r, center.x, center.y, center.z, 2.2, 1.3, 3.2, 'metal');
  const rig: TankRig = {
    hp: TANK.health,
    alive: true,
    collider: col,
    directCalls: [],
    blastCalls: [],
    target: {
      uid: 7001,
      kind: 'tank',
      center: center.clone(),
      velocity: vel.clone(),
      paintRadius: 3.4,
      get alive() { return rig.alive; },
    },
  };
  (r.ctx.enemies as { vehicles?: unknown }).vehicles = {
    paintable(out: MissileTarget[]) {
      if (rig.alive) out.push(rig.target);
      return rig.alive ? 1 : 0;
    },
    shot() { return false; },
    direct(collider: unknown, _at: THREE.Vector3, amount: number, _kind: string, source: string) {
      if (!rig.alive || collider !== col) return false;
      const dealt = directDamage(TANK, part, amount, 'rocket', source);
      rig.directCalls.push({ source, amount, dealt });
      rig.hp -= dealt;
      if (rig.hp <= 0) { rig.hp = 0; rig.alive = false; }
      return true;
    },
    blast(at: THREE.Vector3, spec: ExplosionSpec) {
      if (!rig.alive) return;
      if (at.distanceTo(rig.target.center) <= spec.radius + 3.5) {
        rig.blastCalls.push({ source: spec.source, damage: spec.damage });
        const dealt = directDamage(TANK, part, spec.damage * 0.5, 'rocket', spec.source);
        rig.hp -= dealt;
        if (rig.hp <= 0) { rig.hp = 0; rig.alive = false; }
      }
    },
  };
  return rig;
}

beforeEach(() => {
  spotterReset();
  resetBraids();
  resetFuseDeaths();
  clearBomblets();
});

// ---------------------------------------------------------------------------------------------
// 1. SAM + Top attack
// ---------------------------------------------------------------------------------------------

describe('SAM + Top attack', () => {
  for (const dist of [20, 45, 90]) {
    it(`climbs, tips over, and strikes a ground tank from above at ${dist} m`, async () => {
      const r = await makeRange();
      equip(r, ['quiverSam', 'quiverTop']);
      const tankPos = v(0, 1.3, -dist);
      const tank = placeTank(r, tankPos);

      aimAt(r, tankPos);
      r.input.simulate('fire', true);
      r.run(0.35);
      expect(r.weapons.paint?.marks[0]).toBe(tank.target);
      r.input.simulate('fire', false);

      let maxY = 0;
      let sawClimb = false;
      let sawDive = false;
      let steepestVy = 0;
      for (let i = 0; i < 300 && tank.alive; i++) {
        r.run(1 / 60);
        const live = liveOf(r);
        for (const p of live) {
          if (p.quiver.active && p.quiver.round.sam) {
            if (p.position.y > maxY) maxY = p.position.y;
            if (p.quiver.phase === QPHASE.climb) sawClimb = true;
            if (p.quiver.phase === QPHASE.dive) {
              sawDive = true;
              if (p.velocity.y < steepestVy) steepestVy = p.velocity.y;
            }
          }
        }
      }
      expect(sawClimb).toBe(true);
      expect(sawDive).toBe(true);
      expect(maxY).toBeGreaterThan(dist <= 20 ? 8 : 14);
      expect(steepestVy).toBeLessThan(-15);
      expect(tank.hp).toBeLessThan(TANK.health);
    });
  }

  it('tracks and hits a moving ground tank during top-attack dive', async () => {
    const r = await makeRange();
    equip(r, ['quiverSam', 'quiverTop']);
    const tank = placeTank(r, v(-10, 1.3, -55), 'turret', v(8, 0, 0));

    aimAt(r, tank.target.center);
    r.input.simulate('fire', true);
    r.run(0.35);
    r.input.simulate('fire', false);

    let hit = false;
    for (let i = 0; i < 240; i++) {
      tank.target.center.addScaledVector(tank.target.velocity, 1 / 60);
      r.run(1 / 60);
      if (tank.hp < TANK.health) { hit = true; break; }
    }
    expect(hit).toBe(true);
  });

  it('respects low ceilings and falls back to direct flight indoors', async () => {
    const r = await makeRange();
    equip(r, ['quiverSam', 'quiverTop']);
    // Ceiling 5 m overhead (< QUIVER_MODS.top.least + clearance = 7 m)
    addBox(r, 0, 5.2, -20, 40, 0.5, 50, 'concrete');
    const tank = placeTank(r, v(0, 1.3, -30));

    aimAt(r, tank.target.center);
    r.input.simulate('fire', true);
    r.run(0.35);
    r.input.simulate('fire', false);
    r.run(1 / 60);

    const p = liveOf(r)[0]!;
    expect(p).toBeDefined();
    expect(p.quiver.phase).toBe(QPHASE.normal);
  });

  it('keeps lead pursuit and proximity fuse against flying jets (no top attack on aircraft)', async () => {
    const r = await makeRange();
    equip(r, ['quiverSam', 'quiverTop']);

    let jetAlive = true;
    let jetHp = 1000;
    const jetCenter = v(-30, 55, -160);
    const jetVel = v(70, 0, 0);
    const jet: MissileTarget & { velocity: THREE.Vector3; uid: number; kind: string } = {
      uid: 9100,
      kind: 'jet',
      center: jetCenter,
      velocity: jetVel,
      paintRadius: 8,
      get alive() { return jetAlive; },
    };
    (r.ctx.enemies as { vehicles?: unknown }).vehicles = {
      paintable(out: MissileTarget[]) { if (jetAlive) out.push(jet); return jetAlive ? 1 : 0; },
      shot() { return false; },
      blast(at: THREE.Vector3, spec: ExplosionSpec) {
        if (jetAlive && at.distanceTo(jetCenter) <= spec.radius + 4) {
          jetHp -= spec.damage;
          if (jetHp <= 0) jetAlive = false;
        }
      },
    };

    aimAt(r, jetCenter);
    r.input.simulate('fire', true);
    r.run(0.35);
    r.input.simulate('fire', false);
    r.run(1 / 60);

    const p = liveOf(r)[0]!;
    expect(p).toBeDefined();
    expect(p.quiver.phase).toBe(QPHASE.normal);

    for (let i = 0; i < 180 && jetAlive; i++) {
      jetCenter.addScaledVector(jetVel, 1 / 60);
      r.run(1 / 60);
    }
    expect(jetAlive).toBe(false);
  });
});

// ---------------------------------------------------------------------------------------------
// 2. Tandem penetrator reliability & one-shotting armoured vehicles
// ---------------------------------------------------------------------------------------------

describe('Tandem penetrator reliability & armoured vehicle one-shot', () => {
  it('one-shots a 1000 HP Tank on every part (hull, turret, tracks, engine) plus Chopper/Humvee/Truck', () => {
    const T = QUIVER_MODS.tandem;
    for (const part of TANK.parts) {
      expect(directDamage(TANK, part, T.damage * T.vehicle, 'rocket', 'quiver_tandem')).toBeGreaterThanOrEqual(TANK.health);
    }
    expect(directDamage(CHOPPER, CHOPPER.parts[0]!, T.damage * T.vehicle, 'rocket', 'quiver_tandem')).toBeGreaterThanOrEqual(CHOPPER.health);
    expect(directDamage(HUMVEE, HUMVEE.parts[0]!, T.damage * T.vehicle, 'rocket', 'quiver_tandem')).toBeGreaterThanOrEqual(HUMVEE.health);
    expect(directDamage(TRUCK, TRUCK.parts[0]!, T.damage * T.vehicle, 'rocket', 'quiver_tandem')).toBeGreaterThanOrEqual(TRUCK.health);
  });

  it('scales MIRV child (2-shot), Micro (4-shot), and Nano (8-shot) tandem shares cleanly on a 1000 HP tank', () => {
    const T = QUIVER_MODS.tandem;
    const hull = TANK.parts.find(p => p.id === 'hull')!;
    const childDmg = directDamage(TANK, hull, T.damage * T.vehicle * T.child, 'rocket', 'quiver_tandem');
    const microDmg = directDamage(TANK, hull, T.damage * T.vehicle * T.microVehicle, 'rocket', 'quiver_tandem');
    const nanoDmg = directDamage(TANK, hull, T.damage * T.vehicle * T.nanoVehicle, 'rocket', 'quiver_tandem');
    expect(Math.ceil(TANK.health / childDmg)).toBe(2);
    expect(Math.ceil(TANK.health / microDmg)).toBe(4);
    expect(Math.ceil(TANK.health / nanoDmg)).toBe(8);
  });

  it('destroys a 1000 HP tank in a single full-size Quiver Tandem hit in range simulation', async () => {
    const r = await makeRange();
    equip(r, ['quiverTandem']);
    const tank = placeTank(r, v(0, 1.3, -24), 'trackLeft');

    aimAt(r, tank.target.center);
    r.input.simulate('fire', true);
    r.run(0.35);
    r.input.simulate('fire', false);
    r.run(1.5);

    expect(tank.alive).toBe(false);
    expect(tank.hp).toBe(0);
    expect(tank.directCalls.some(c => c.source === 'quiver_tandem' && c.dealt >= TANK.health)).toBe(true);
  });

  it('hands a boss or site that takes vehicle hits as they come (Rival Frame, Old Mother) the plain jet, not the armour-raised one', async () => {
    // The missiles wander, and one in three times one of the four went by the box: what is asked here is what a jet is worth.
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const r = await makeRange();
    equip(r, ['quiverTandem']);
    const col = addBox(r, 0, 1.3, -24, 2.2, 1.3, 3.2, 'metal');
    const amounts: number[] = [];
    (r.ctx.enemies as { vehicles?: unknown }).vehicles = {
      paintable() { return 0; },
      shot() { return false; },
      direct(c: unknown, _at: THREE.Vector3, amount: number, _k: string, source: string) {
        if (c !== col) return false;
        if (source === 'quiver_tandem') amounts.push(amount);
        return true;
      },
      blast() { return 0; },
    };
    aimAt(r, v(0, 1.3, -24));
    r.input.simulate('fire', true);
    r.run(1 / 60);
    r.input.simulate('fire', false);
    r.run(1.5);
    const T = QUIVER_MODS.tandem;
    // A tap fires all four tubes: one jet each, each the plain amount.
    expect(amounts.length).toBe(4);
    for (const a of amounts) expect(a).toBeCloseTo(T.damage * T.vehicle, 6);
  });

  it('pierces a thin cover wall when overcharged and still one-shots the tank behind it', async () => {
    const r = await makeRange();
    equip(r, ['quiverTandem', 'quiverOvercharge']);
    // 0.8 m thick wall at z = -14, tank behind it at z = -19
    addBox(r, 0, 1.5, -14, 6, 3, 0.4, 'concrete');
    const tank = placeTank(r, v(0, 1.3, -19), 'hull');

    r.combat.spawnProjectile({
      origin: v(0, 1.5, -10),
      velocity: v(0, 0, -45),
      kind: 'rocket',
      team: 'player',
      damage: 110,
      source: 'quiver',
      turnRate: 0.0001,
      accel: 0,
      topSpeed: 45,
      size: 0.6,
      quiver: round({ warhead: WARHEAD.tandem, charge: 1 }),
      explosion: { radius: 3.5, damage: 90, kind: 'rocket' },
    });
    r.run(0.5);
    expect(tank.alive).toBe(false);
  });

  it('hits a soldier standing flush against a solid wall without losing struckEnemy damage', async () => {
    const r = await makeRange();
    addBox(r, 0, 2, -16, 8, 4, 2, 'concrete');
    const d = r.enemies.add(0, -13.7, 200, 0);

    r.combat.spawnProjectile({
      origin: v(0, 1.2, -10),
      velocity: v(0, 0, -45),
      kind: 'rocket',
      team: 'player',
      damage: 110,
      source: 'quiver',
      turnRate: 0.0001,
      accel: 0,
      topSpeed: 45,
      size: 0.6,
      quiver: round({ warhead: WARHEAD.tandem }),
      explosion: { radius: 3.5, damage: 90, kind: 'rocket' },
    });
    r.run(0.4);
    expect(d.health).toBeLessThan(200);
    expect(d.alive).toBe(false);
  });

  it('respects bossHit cap on bosses (does not one-shot a 4000 HP boss)', async () => {
    const r = await makeRange();
    const boss = r.enemies.add(0, -18, 4000, 0); boss.isBoss = true;

    r.combat.spawnProjectile({
      origin: v(0, 1.2, -10),
      velocity: v(0, 0, -45),
      kind: 'rocket',
      team: 'player',
      damage: 110,
      source: 'quiver',
      turnRate: 0.0001,
      accel: 0,
      topSpeed: 45,
      size: 0.6,
      quiver: round({ warhead: WARHEAD.tandem }),
      explosion: { radius: 3.5, damage: 90, kind: 'rocket' },
    });
    r.run(0.5);
    expect(boss.alive).toBe(true);
    expect(boss.health).toBeLessThan(4000);
    expect(boss.health).toBeGreaterThan(3000);
  });

  it('validates guest quiver_tandem VehicleClaim on host and one-shots a tank in co-op', () => {
    const validator = new ClaimValidator();
    const hull = TANK.parts.find(p => p.id === 'hull')!;
    const guestClaim: VehicleClaim = {
      t: 'vhit',
      at: 500,
      id: 1,
      part: 'hull',
      point: [0, 1.3, -24],
      amount: QUIVER_MODS.tandem.damage * QUIVER_MODS.tandem.vehicle,
      kind: 'rocket',
      source: 'quiver_tandem',
    };
    expect(validator.vehicle('guest-1', guestClaim, 520)).toBe(true);
    expect(guestClaim.amount).toBe(QUIVER_MODS.tandem.damage * QUIVER_MODS.tandem.vehicle);
    expect(directDamage(TANK, hull, guestClaim.amount, 'rocket', guestClaim.source)).toBeGreaterThanOrEqual(TANK.health);

    // Forged absurd amount still clamped cleanly to TANDEM_ARMOUR_MOST
    const forged: VehicleClaim = { ...guestClaim, at: 550, amount: 999999 };
    expect(validator.vehicle('guest-1', forged, 560)).toBe(true);
    expect(forged.amount).toBe(TANDEM_ARMOUR_MOST);
  });
});

// ---------------------------------------------------------------------------------------------
// 3. Micro pod ("swarm") + MIRV nano rockets easter egg
// ---------------------------------------------------------------------------------------------

describe('Micro pod + MIRV nano rockets easter egg', () => {
  it('splits into 3 tiny nano rockets (4 when overcharged) with cute high-pitched sparkling pops', async () => {
    const r = await makeRange();
    equip(r, ['quiverMicro', 'quiverMirv']);
    const d = r.enemies.add(0, -24, 600, 0);

    const audioPlays: { id: string; pitch?: number }[] = [];
    const rings: { color: string; radius: number }[] = [];
    (r.ctx as { audio: unknown }).audio = {
      play(id: string, opts?: { pitch?: number }) { audioPlays.push({ id, pitch: opts?.pitch }); },
    };
    const baseFx = r.ctx.fx;
    (r.ctx as { fx: unknown }).fx = new Proxy(baseFx, {
      get(target, prop) {
        if (prop === 'ring') return (_at: THREE.Vector3, _dir: THREE.Vector3, color: string, radius: number) => { rings.push({ color, radius }); };
        return Reflect.get(target, prop);
      },
    });

    aimAt(r, d.center);
    r.input.simulate('fire', true);
    r.run(0.05);
    r.input.simulate('fire', false);

    let maxNanos = 0;
    let nanoSize = 1;
    for (let i = 0; i < 180; i++) {
      r.run(1 / 60);
      const nanos = liveOf(r).filter(p => p.quiver.active && isNanoRound(p.quiver.round));
      if (nanos.length > maxNanos) {
        maxNanos = nanos.length;
        nanoSize = nanos[0]!.size;
      }
    }

    expect(maxNanos).toBe(QUIVER_MODS.mirv.nanoChildren);
    expect(nanoSize).toBeCloseTo(QUIVER_MODS.mirv.nanoSize, 2);
    expect(d.health).toBeLessThan(600);
    expect(audioPlays.some(a => a.id === 'hellfirebullet_explode' && (a.pitch ?? 0) >= 1.7)).toBe(true);
    expect(rings.some(rg => rg.color === '#ffe680' && rg.radius < 2)).toBe(true);
  });

  it('respects maxNano pool cap without throwing or overflowing', async () => {
    const r = await makeRange();
    const M = QUIVER_MODS.mirv;
    // Pre-fill exactly maxNano active nano projectiles in the pool.
    for (let i = 0; i < M.maxNano; i++) {
      r.combat.spawnProjectile({
        origin: v(0, 20 + (i % 5), -50 - i * 0.2),
        velocity: v(0, 0, -2),
        kind: 'rocket',
        team: 'player',
        damage: 10,
        source: 'quiver',
        lifetime: 5,
        size: M.nanoSize,
        quiver: round({ micro: true, child: true }),
      });
    }
    const beforeCount = liveOf(r).filter(p => p.quiver.active && isNanoRound(p.quiver.round)).length;
    expect(beforeCount).toBe(M.maxNano);

    // Spawn a Micro + MIRV bus right at split distance: it must NOT split over the cap.
    const d = r.enemies.add(0, -14, 200, 0);
    r.combat.spawnProjectile({
      origin: v(0, 1.5, -5),
      velocity: v(0, 0, -35),
      kind: 'rocket',
      team: 'player',
      damage: 42,
      source: 'quiver',
      target: d,
      turnRate: 2.4,
      accel: 0,
      topSpeed: 35,
      size: 0.34,
      quiver: round({ micro: true, mirv: 3 }),
      explosion: { radius: 2, damage: 38, kind: 'rocket' },
    });
    r.run(0.4);
    const afterNanos = liveOf(r).filter(p => p.quiver.active && isNanoRound(p.quiver.round)).length;
    expect(afterNanos).toBeLessThanOrEqual(M.maxNano);
    expect(d.health).toBeLessThan(200);
  });

  it('round-trips nano (micro+child) and mini-SAM (sam+child) rounds through the 8-number co-op wire tuple', () => {
    const nanoSrc = round({ micro: true, child: true, warhead: WARHEAD.tandem, charge: 0.8 });
    const nanoDst = round();
    expect(decodeQuiverWire(encodeQuiverWire(nanoSrc), nanoDst)).toBe(true);
    expect(isNanoRound(nanoDst)).toBe(true);
    expect(nanoDst.warhead).toBe(WARHEAD.tandem);

    const miniSamSrc = round({ sam: true, child: true, helix: HELIX_END.airburst });
    const miniSamDst = round();
    expect(decodeQuiverWire(encodeQuiverWire(miniSamSrc), miniSamDst)).toBe(true);
    expect(miniSamDst.sam).toBe(true);
    expect(miniSamDst.child).toBe(true);
    expect(miniSamDst.helix).toBe(HELIX_END.airburst);
  });
});

// ---------------------------------------------------------------------------------------------
// 4. Every unlocked combo across all slots
// ---------------------------------------------------------------------------------------------

describe('Unlocked Quiver combos', () => {
  it('Micro + Overcharge ramps charge over 1.2 s while holding fire and fires heated rounds', async () => {
    const r = await makeRange();
    equip(r, ['quiverMicro', 'quiverOvercharge']);
    const d = r.enemies.add(0, -25, 2000, 0);
    aimAt(r, d.center);

    r.input.simulate('fire', true);
    let maxCharge = 0;
    let sawHellfire = false;
    for (let i = 0; i < 95; i++) {
      r.run(1 / 60);
      for (const p of liveOf(r)) {
        if (p.quiver.active && p.quiver.round.micro) {
          if (p.quiver.round.charge > maxCharge) maxCharge = p.quiver.round.charge;
          if (p.trail === 'hellfire') sawHellfire = true;
        }
      }
    }
    r.input.simulate('fire', false);
    expect(maxCharge).toBeGreaterThan(0.8);
    expect(sawHellfire).toBe(true);
  });

  it('SAM + MIRV splits into mini-SAM interceptors distributed across multiple targets', async () => {
    const r = await makeRange();
    equip(r, ['quiverSam', 'quiverMirv']);

    const t1 = r.enemies.add(-4, -50, 500, 0);
    const t2 = r.enemies.add(0, -52, 500, 0);
    const t3 = r.enemies.add(4, -50, 500, 0);

    aimAt(r, t2.center);
    r.input.simulate('fire', true);
    r.run(0.35);
    r.input.simulate('fire', false);

    let miniSams = 0;
    const assigned = new Set<MissileTarget | null>();
    for (let i = 0; i < 150; i++) {
      r.run(1 / 60);
      const kids = liveOf(r).filter(p => p.quiver.active && p.quiver.round.sam && p.quiver.round.child);
      if (kids.length > miniSams) {
        miniSams = kids.length;
        for (const k of kids) assigned.add(k.target);
      }
    }
    expect(miniSams).toBeGreaterThanOrEqual(3);
    expect(assigned.size).toBeGreaterThanOrEqual(2);
    expect(t1.health + t2.health + t3.health).toBeLessThan(1500);
  });

  it('SAM + Braid fires a single heavy breaching shot on RMB that blasts through a wall', async () => {
    const r = await makeRange();
    equip(r, ['quiverSam', 'quiverBraid']);
    addBox(r, 0, 2, -16, 8, 4, 0.8, 'concrete');
    const behind = r.enemies.add(0, -18.5, 400, 0);

    aimAt(r, v(0, 1.5, -16));
    r.input.simulate('aim', true);
    r.run(1 / 60);
    r.input.simulate('aim', false);

    const p = liveOf(r)[0]!;
    expect(p).toBeDefined();
    expect(p.quiver.round.sam).toBe(true);
    expect(p.quiver.round.helix).toBe(HELIX_END.braid);
    expect(p.quiver.round.share).toBe(4);

    r.run(1.0);
    expect(behind.health).toBeLessThan(400);
  });

  it('SAM + Airburst fires flak shrapnel vs aircraft on LMB and heavy overhead flak on RMB', async () => {
    const r = await makeRange();
    equip(r, ['quiverSam', 'quiverAirburst']);

    // LMB vs jet -> flak proximity kill with quiver_sam_flak blast
    let jetAlive = true;
    let jetHp = 1000;
    const jetCenter = v(0, 45, -110);
    const jet: MissileTarget & { velocity: THREE.Vector3; uid: number; kind: string } = {
      uid: 9200, kind: 'jet', center: jetCenter, velocity: v(30, 0, 0), paintRadius: 8,
      get alive() { return jetAlive; },
    };
    const blastSources: string[] = [];
    (r.ctx.enemies as { vehicles?: unknown }).vehicles = {
      paintable(out: MissileTarget[]) { if (jetAlive) out.push(jet); return jetAlive ? 1 : 0; },
      shot() { return false; },
      blast(at: THREE.Vector3, spec: ExplosionSpec) {
        blastSources.push(spec.source);
        if (jetAlive && at.distanceTo(jetCenter) <= spec.radius + 4) {
          jetHp -= spec.damage;
          if (jetHp <= 0) jetAlive = false;
        }
      },
    };

    aimAt(r, jetCenter);
    r.input.simulate('fire', true);
    r.run(0.35);
    r.input.simulate('fire', false);
    for (let i = 0; i < 150 && jetAlive; i++) {
      jetCenter.addScaledVector(jet.velocity, 1 / 60);
      r.run(1 / 60);
    }
    expect(jetAlive).toBe(false);
    expect(blastSources).toContain('quiver_sam_flak');

    // RMB overhead flak against ground enemy behind low cover
    r.weapons.setLoadout(['quiver'], { mods: ['quiverSam', 'quiverAirburst'], exclusiveMods: true });
    addBox(r, 0, 0.9, -15, 6, 1.8, 0.6, 'concrete');
    const sheltered = r.enemies.add(0, -17.5, 300, 0);
    aimAt(r, v(0, 1.0, -17.5));
    r.input.simulate('aim', true);
    r.run(1 / 60);
    r.input.simulate('aim', false);
    r.run(1.2);
    expect(sheltered.health).toBeLessThan(300);
  });

  it('SAM + Loiter climbs into a high CAP orbit and intercepts an aircraft that enters range', async () => {
    const r = await makeRange();
    equip(r, ['quiverSam', 'quiverLoiter']);

    let jetAlive = false;
    let jetHp = 1000;
    const jetCenter = v(40, 55, -80);
    const jetVel = v(-20, 0, 0);
    const jet: MissileTarget & { velocity: THREE.Vector3; uid: number; kind: string } = {
      uid: 9300, kind: 'jet', center: jetCenter, velocity: jetVel, paintRadius: 8,
      get alive() { return jetAlive; },
    };
    (r.ctx.enemies as { vehicles?: unknown }).vehicles = {
      paintable(out: MissileTarget[]) { if (jetAlive) out.push(jet); return jetAlive ? 1 : 0; },
      shot() { return false; },
      blast(at: THREE.Vector3, spec: ExplosionSpec) {
        if (jetAlive && at.distanceTo(jetCenter) <= spec.radius + 4) {
          jetHp -= spec.damage;
          if (jetHp <= 0) jetAlive = false;
        }
      },
    };

    // Dumb-fire forward: climbs into CAP circle
    aimAt(r, v(0, 4, -30));
    r.input.simulate('fire', true);
    r.run(0.05);
    r.input.simulate('fire', false);

    let sawCircle = false;
    for (let i = 0; i < 150; i++) {
      r.run(1 / 60);
      const p = liveOf(r)[0];
      if (p?.quiver.phase === QPHASE.circle) { sawCircle = true; break; }
    }
    expect(sawCircle).toBe(true);

    // Now jet enters airspace: SAM CAP breaks orbit and intercepts it!
    jetAlive = true;
    for (let i = 0; i < 240 && jetAlive; i++) {
      jetCenter.addScaledVector(jetVel, 1 / 60);
      r.run(1 / 60);
    }
    expect(jetAlive).toBe(false);
  });

  it('SAM + Delayed Fuse lodges onto a flying aircraft, burns, and destroys it', async () => {
    const r = await makeRange();
    equip(r, ['quiverSam', 'quiverFuse']);

    let jetAlive = true;
    let jetHp = 1000;
    const jetCenter = v(0, 40, -75);
    const jetVel = v(25, 0, 0);
    const jet: MissileTarget & { velocity: THREE.Vector3; uid: number; kind: string } = {
      uid: 9400, kind: 'jet', center: jetCenter, velocity: jetVel, paintRadius: 8,
      get alive() { return jetAlive; },
    };
    (r.ctx.enemies as { vehicles?: unknown }).vehicles = {
      paintable(out: MissileTarget[]) { if (jetAlive) out.push(jet); return jetAlive ? 1 : 0; },
      shot() { return false; },
      blast(at: THREE.Vector3, spec: ExplosionSpec) {
        if (jetAlive && at.distanceTo(jetCenter) <= spec.radius + 4) {
          jetHp -= spec.damage;
          if (jetHp <= 0) jetAlive = false;
        }
      },
    };

    aimAt(r, jetCenter);
    r.input.simulate('fire', true);
    r.run(0.35);
    r.input.simulate('fire', false);

    let sawLodgedOnAir = false;
    for (let i = 0; i < 240 && jetAlive; i++) {
      jetCenter.addScaledVector(jetVel, 1 / 60);
      r.run(1 / 60);
      for (const p of liveOf(r)) {
        if (p.quiver.phase === QPHASE.lodged && p.quiver.lodgeAir) sawLodgedOnAir = true;
      }
    }
    expect(sawLodgedOnAir).toBe(true);
    expect(jetAlive).toBe(false);
  });

  it('Cluster + Top attack opens a circular overhead carpet and Flechette + Top attack rains darts straight down', async () => {
    // Cluster + Top attack
    const r1 = await makeRange();
    equip(r1, ['quiverCluster', 'quiverTop']);
    const d1 = r1.enemies.add(0, -28, 400, 0);
    aimAt(r1, d1.center);
    r1.input.simulate('fire', true);
    r1.run(0.35);
    r1.input.simulate('fire', false);
    stepSim(r1, 2.5);
    expect(d1.health).toBeLessThan(400);

    // Flechette + Top attack
    const r2 = await makeRange();
    equip(r2, ['quiverFlechette', 'quiverTop']);
    const d2 = r2.enemies.add(0, -28, 400, 0);
    const rayDirs: THREE.Vector3[] = [];
    const origFireRay = r2.combat.fireRay.bind(r2.combat);
    r2.combat.fireRay = ((from: THREE.Vector3, dir: THREE.Vector3, spec: Parameters<typeof origFireRay>[2]) => {
      if (spec.source === 'quiver_flechette') rayDirs.push(dir.clone());
      return origFireRay(from, dir, spec);
    }) as typeof r2.combat.fireRay;

    aimAt(r2, d2.center);
    r2.input.simulate('fire', true);
    r2.run(0.35);
    r2.input.simulate('fire', false);
    r2.run(2.5);

    expect(rayDirs.length).toBeGreaterThan(10);
    const avgY = rayDirs.reduce((s, d) => s + d.y, 0) / rayDirs.length;
    expect(avgY).toBeLessThan(-0.5);
    expect(d2.health).toBeLessThan(400);
  });

  it('SAM + Wide locks targets across a wider 0.45 rad cone than base SAM', async () => {
    const r = await makeRange();
    equip(r, ['quiverSam', 'quiverWide']);
    // Target ~0.36 rad off center (outside base SAM 0.25 rad, inside Wide SAM 0.45 rad)
    const jetCenter = v(38, 12, -100);
    const jet: MissileTarget & { uid: number; kind: string } = {
      uid: 9500, kind: 'jet', center: jetCenter, paintRadius: 6, alive: true,
    };
    (r.ctx.enemies as { vehicles?: unknown }).vehicles = {
      paintable(out: MissileTarget[]) { out.push(jet); return 1; },
    };

    aimAt(r, v(0, 12, -100));
    r.input.simulate('fire', true);
    r.run(0.3);
    r.input.simulate('fire', false);
    expect(r.weapons.paint?.marks[0]).toBe(jet);
  });
});
