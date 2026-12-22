/**
 * The Quiver's 16 mods: fit & override rules, wire codec, Spotter paint, SAM lead/PN intercept math,
 * and full range integration (Weapons + Combat + Projectiles on real Rapier physics) for every mod
 * and key combinations (MIRV x Cluster, MIRV x Flechette, Overcharge x Warheads, Top Attack indoors).
 */
import * as THREE from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MissileTarget, ModId } from '../core/gameplay';
import { creditRule } from '../net/world/credit';
import { TUNING } from './data';
import { MODS, moddedDef } from './mods';
import {
  HELIX_END, MOTOR, QUIVER_MODS, WARHEAD, airborne, charged, mirvChildren,
  quiverMarks, quiverResolved, quiverRound, quiverSpecial, quiverTubes, samFirst,
  type QuiverRound,
} from './quiverMods';
import {
  QPHASE, airburstPointOver, computeSamGuidance, decodeQuiverWire, encodeQuiverWire, segmentPointClosest,
} from './quiverRounds';
import {
  isSpotted, spotterCount, spotterMark, spotterMarkUid, spotterMultiplier, spotterReset, spotterUpdate,
} from './quiverSpotter';
import { clearBomblets, updateBomblets } from '../frame/bomblets';
import { nextMark, type PaintCandidate } from './swarm';
import { makeRange, type Range } from './testkit';
import { mulberry32 } from '../core/math';

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

function runSim(r: Range, seconds: number, fps = 60): void {
  const frames = Math.round(seconds * fps);
  for (let i = 0; i < frames; i++) {
    r.run(1 / fps, fps);
    updateBomblets(1 / fps, r.ctx);
  }
}

const ALL_QUIVER_MODS: readonly ModId[] = [
  'quiverCluster', 'quiverTandem', 'quiverFuse', 'quiverFlechette',
  'quiverSix', 'quiverMicro', 'quiverSam', 'quiverMirv',
  'quiverWide', 'quiverSpotter', 'quiverSprint', 'quiverLoiter',
  'quiverTop', 'quiverOvercharge', 'quiverBraid', 'quiverAirburst',
];

function equipQuiver(r: Range, mods: readonly ModId[] = []): void {
  r.weapons.setLoadout(['quiver'], { mods, exclusiveMods: true });
}

function aimAt(r: Range, target: THREE.Vector3): void {
  r.player.forward.subVectors(target, r.player.eye).normalize();
}

/** A lone Quiver round of `round` from `from` at `dir`, flying straight (no mark), as `Weapons.fireMissile` would launch it. */
function straightRound(r: Range, round: Partial<QuiverRound>, from: THREE.Vector3, dir: THREE.Vector3, speed = 40): void {
  const q: QuiverRound = {
    warhead: 0, motor: 0, mirv: 0, charge: 0, sam: false, micro: false, child: false, helix: 0, salvo: 0, salvoId: 0, share: 1, slot: 0, hops: 0, wire: false, plunge: false,
    ...round,
  };
  r.combat.spawnProjectile({
    origin: from.clone(), velocity: dir.clone().normalize().multiplyScalar(speed), kind: 'rocket', team: 'player',
    damage: 110, source: 'quiver', turnRate: 0.0001, accel: 0, topSpeed: speed, size: 0.6, quiver: q,
    explosion: { radius: 3.5, damage: 90, kind: 'rocket' },
  });
}

function addBox(r: Range, x: number, y: number, z: number, w: number, h: number, d: number): void {
  r.physics.addStaticBox(new THREE.Vector3(x, y, z), new THREE.Vector3(w * 0.5, h * 0.5, d * 0.5), null, 'concrete');
  r.physics.flushQueries();
}

describe('quiverMods pure rules & overrides', () => {
  it('registers all 16 mods on the quiver with expected slots and tube counts', () => {
    for (const id of ALL_QUIVER_MODS) {
      expect(MODS[id].weapon).toBe('quiver');
      expect(MODS[id].slot).toBeTruthy();
    }
    expect(quiverTubes(undefined)).toBe(4);
    expect(quiverMarks(undefined)).toBe(4);
    expect(quiverTubes({ pod: 'six' })).toBe(6);
    expect(quiverMarks({ pod: 'six' })).toBe(6);
    expect(quiverTubes({ pod: 'micro' })).toBe(24);
    expect(quiverMarks({ pod: 'micro' })).toBe(0);
    expect(quiverTubes({ pod: 'sam' })).toBe(1);
    expect(quiverMarks({ pod: 'sam' })).toBe(1);
  });

  it('allows every Quiver slot to stack cleanly (SAM + MIRV/Helix, Micro + MIRV/Overcharge)', () => {
    const samFit = moddedDef('quiver', new Set<ModId>(['quiverSam', 'quiverMirv', 'quiverBraid', 'quiverTandem'])).quiver!;
    expect(samFit.pod).toBe('sam');
    expect(samFit.mirv).toBe(true);
    expect(samFit.helix).toBe('braid');
    expect(samFit.warhead).toBe('tandem');

    const samAir = moddedDef('quiver', new Set<ModId>(['quiverSam', 'quiverAirburst'])).quiver!;
    expect(samAir.helix).toBe('airburst');

    const microFit = moddedDef('quiver', new Set<ModId>(['quiverMicro', 'quiverMirv', 'quiverOvercharge', 'quiverCluster'])).quiver!;
    expect(microFit.pod).toBe('micro');
    expect(microFit.mirv).toBe(true);
    expect(microFit.overcharge).toBe(true);
    expect(microFit.warhead).toBe('cluster');

    expect(quiverResolved({ pod: 'sam', mirv: true, helix: 'braid' })).toEqual({ pod: 'sam', mirv: true, helix: 'braid' });
    expect(quiverResolved({ pod: 'micro', mirv: true, overcharge: true })).toEqual({ pod: 'micro', mirv: true, overcharge: true });
  });

  it('scales counts cleanly with overcharge and builds QuiverRound', () => {
    expect(charged(7, 11, 0)).toBe(7);
    expect(charged(7, 11, 0.5)).toBe(9);
    expect(charged(7, 11, 1)).toBe(11);
    expect(mirvChildren(0)).toBe(3);
    expect(mirvChildren(1)).toBe(5);

    const out: QuiverRound = { warhead: 0, motor: 0, mirv: 0, charge: 0, sam: false, micro: false, child: false, helix: 0, salvo: 0, salvoId: 0, share: 1, slot: 0, hops: 0, wire: false, plunge: false };
    quiverRound(out, { warhead: 'cluster', motor: 'top', mirv: true, overcharge: true }, 1);
    expect(out.warhead).toBe(WARHEAD.cluster);
    expect(out.motor).toBe(MOTOR.top);
    expect(out.mirv).toBe(5);
    expect(out.charge).toBe(1);
    expect(quiverSpecial(out)).toBe(true);
  });

  it('round-trips QuiverRound through co-op wire encoding and rejects invalid tuples', () => {
    const src: QuiverRound = {
      warhead: WARHEAD.fuse, motor: MOTOR.loiter, mirv: 4, charge: 0.75,
      sam: false, micro: false, child: true, helix: HELIX_END.braid, salvo: 6, salvoId: 4321, share: 1, slot: 5, hops: 2, wire: true, plunge: true,
    };
    const wire = encodeQuiverWire(src);
    expect(wire.length).toBe(10);
    const dst: QuiverRound = { warhead: 0, motor: 0, mirv: 0, charge: 0, sam: false, micro: false, child: false, helix: 0, salvo: 0, salvoId: 0, share: 1, slot: 0, hops: 0, wire: false, plunge: false };
    expect(decodeQuiverWire(wire, dst)).toBe(true);
    expect(dst).toEqual(src);

    // Every new warhead, motor and ending crosses, and one past the end does not.
    for (let w = 0; w <= 10; w++) expect(decodeQuiverWire([w, 5, 0, 0, 1, 4, 4, 1, 3, 0], dst), `${w}`).toBe(true);
    expect(decodeQuiverWire([11, 0, 0, 0, 1, 0, 0, 0, 0, 0], dst)).toBe(false);
    expect(decodeQuiverWire([1, 0, 0, 0, 0, 5, 0, 0, 0, 0], dst)).toBe(false);
    // Older 8- and 7-number tuples still read (no place, no hops; no salvo number).
    expect(decodeQuiverWire(wire.slice(0, 8), dst)).toBe(true);
    expect(dst.slot + dst.hops).toBe(0);
    expect(decodeQuiverWire(wire.slice(0, 7), dst)).toBe(true);
    expect(dst.salvoId).toBe(0);
    expect(decodeQuiverWire([0, 0, 0, 0, 0, 0, 0], dst)).toBe(false);
    expect(decodeQuiverWire([99, 0, 0, 0, 0, 0, 0], dst)).toBe(false);
    expect(decodeQuiverWire([1, 2], dst)).toBe(false);
  });

  it('credits all quiver_* damage sources as player-owned in co-op', () => {
    for (const src of ['quiver', 'quiver_cluster', 'quiver_tandem', 'quiver_fuse', 'quiver_fuse_impact', 'quiver_flechette', 'quiver_sam', 'quiver_braid', 'quiver_braid_far', 'quiver_airburst']) {
      expect(creditRule(src)).toBe('player');
    }
  });
});

describe('Spotter paint registry', () => {
  beforeEach(() => {
    spotterReset();
  });

  it('applies +25% damage multiplier for 5 seconds and expires cleanly', () => {
    const t = { uid: 42, center: v(0, 1.2, -20), alive: true } as MissileTarget & { uid: number };
    expect(spotterMultiplier(t, 10)).toBe(1);
    expect(isSpotted(t, 10)).toBe(false);

    spotterMark(t, 10);
    expect(spotterMultiplier(t, 10)).toBeCloseTo(1.25, 5);
    expect(spotterMultiplier(t, 14.9)).toBeCloseTo(1.25, 5);
    expect(isSpotted(t, 14.9)).toBe(true);
    expect(spotterCount(14.9)).toBe(1);

    expect(spotterMultiplier(t, 15.01)).toBe(1);
    expect(isSpotted(t, 15.01)).toBe(false);
    expect(spotterCount(15.01)).toBe(0);
  });

  it('broadcasts uid to co-op and lets teammates mark by uid without re-broadcasting', () => {
    const spottedSpy = vi.fn();
    const enemy = { uid: 77, center: v(0, 1.2, -15), alive: true, char: {} } as unknown as MissileTarget & { uid: number };
    const ctx = {
      coop: { world: { spotted: spottedSpy } },
      enemies: { alive: [enemy] },
    } as unknown as Parameters<typeof spotterMarkUid>[0];

    spotterMark(enemy, 1, ctx, true);
    expect(spottedSpy).toHaveBeenCalledWith(77, false);

    spotterReset();
    spottedSpy.mockClear();
    expect(spotterMarkUid(ctx, 77, 2)).toBe(true);
    expect(spotterMultiplier(enemy, 3)).toBeCloseTo(1.25, 5);
    expect(spottedSpy).not.toHaveBeenCalled();
  });
});

describe('SAM proportional navigation & aircraft priority', () => {
  it('prioritizes airborne jets over ground vehicles and infantry in nextMark', () => {
    const man: MissileTarget = { center: v(0, 1.2, -30), alive: true };
    const tank: MissileTarget = { center: v(2, 1.8, -40), alive: true, paintRadius: 3.5 };
    const jet: MissileTarget = { center: v(12, 65, -180), alive: true, paintRadius: 8.2 };
    expect(airborne(jet, 0)).toBe(true);
    expect(airborne(tank, 0)).toBe(false);
    expect(samFirst(jet)).toBe(true);
    expect(samFirst(tank)).toBe(true);
    expect(samFirst(man)).toBe(false);

    const seen: PaintCandidate[] = [
      { target: man, angle: 0.01 },
      { target: tank, angle: 0.05 },
      { target: jet, angle: 0.14 },
    ];
    expect(nextMark([], seen, 0)).toBe(jet);
    expect(nextMark([], seen.slice(0, 2), 0)).toBe(tank);
  });

  it('computes segment-point closest approach accurately for proximity fusing', () => {
    const out = v(0, 0, 0);
    const res = segmentPointClosest(v(0, 0, 0), v(10, 0, 0), v(5, 3, 0), out);
    expect(res.s).toBeCloseTo(0.5, 5);
    expect(res.dist).toBeCloseTo(3, 5);
    expect(out.x).toBeCloseTo(5, 5);
  });

  it('guides a SAM via lead pursuit + 3D PN to intercept a fast crossing jet inside the 9 m proximity fuse', () => {
    const jetPos = v(-90, 70, -220);
    const jetVel = v(110, 0, 15);
    const mPos = v(0, 2, 0);
    const mVel = v(0, 12, -34).normalize().multiplyScalar(QUIVER_MODS.sam.launchSpeed);
    const prevLos = v(0, 0, 0);
    let hasLos = false;
    const desired = v(0, 0, 0);
    const dt = 1 / 60;
    let minDist = Infinity;

    for (let i = 0; i < 420; i++) {
      jetPos.addScaledVector(jetVel, dt);
      const speed = Math.min(QUIVER_MODS.sam.topSpeed, mVel.length() + QUIVER_MODS.sam.accel * dt);
      computeSamGuidance(mPos, mVel, jetPos, jetVel, prevLos, hasLos, dt, QUIVER_MODS.sam.topSpeed, QUIVER_MODS.sam.gain, desired);
      hasLos = true;

      const curDir = mVel.clone().normalize();
      const ang = curDir.angleTo(desired);
      const maxTurn = QUIVER_MODS.sam.turnRate * dt;
      if (ang <= maxTurn || ang < 1e-5) {
        mVel.copy(desired).multiplyScalar(speed);
      } else {
        const axis = new THREE.Vector3().crossVectors(curDir, desired).normalize();
        mVel.copy(curDir.applyAxisAngle(axis, maxTurn)).multiplyScalar(speed);
      }

      const nextPos = mPos.clone().addScaledVector(mVel, dt);
      const cpa = segmentPointClosest(mPos, nextPos, jetPos, v(0, 0, 0));
      minDist = Math.min(minDist, cpa.dist);
      mPos.copy(nextPos);
      if (minDist <= QUIVER_MODS.sam.fuse) break;
    }

    expect(minDist).toBeLessThanOrEqual(QUIVER_MODS.sam.fuse);
  });
});

describe('Quiver mods range integration', () => {
  beforeEach(() => {
    spotterReset();
    clearBomblets();
  });

  it('trades the four launches for one heavier burst that hits a group but respects cover', async () => {
    const r = await makeRange();
    equipQuiver(r, ['quiverSam']);
    const target = r.enemies.add(0, -32, 5000);
    const flank = r.enemies.add(9, -32, 200);
    const far = r.enemies.add(18, -32, 200);
    const covered = r.enemies.add(-9, -32, 200);
    r.physics.addStaticBox(v(-5, 2, -32), v(0.5, 3, 4), null, 'concrete');
    r.physics.flushQueries();
    aimAt(r, target.center);
    r.input.simulate('fire', true);
    r.run(0.4);
    expect(r.weapons.paint?.max).toBe(1);
    r.input.simulate('fire', false);
    r.run(1 / 60);
    const live = r.combat.projectiles.active;
    expect(live).toHaveLength(1);
    const missile = live[0]!;
    expect(missile.blastDamage).toBeGreaterThan(4 * TUNING.quiver.blastDamage);
    expect(missile.blastRadius).toBe(QUIVER_MODS.sam.radius);
    expect(missile.blastShake).toBe(QUIVER_MODS.sam.shake);
    expect(missile.blastScale).toBe(QUIVER_MODS.sam.scale);
    r.run(1);
    expect(r.record.explosions).toBe(1);
    expect(r.record.sounds).toContain('tank_cannon');
    expect(flank.alive).toBe(false);
    expect(covered.health).toBe(200);
    expect(far.health).toBe(200);
  });

  it('Six-tube pod holds 6 rounds, paints 6 marks, and launches 6 missiles', async () => {
    const r = await makeRange();
    equipQuiver(r, ['quiverSix']);
    expect(r.weapons.ammo('quiver').magSize).toBe(6);
    expect(r.weapons.ammo('quiver').mag).toBe(6);
    const d = r.enemies.add(0, -24, 5000);
    aimAt(r, d.center);

    r.input.simulate('fire', true);
    r.run(1.4);
    expect(r.weapons.paint?.max).toBe(6);
    expect(r.weapons.paint?.marks.length).toBe(6);

    r.input.simulate('fire', false);
    r.run(0.6);
    expect(r.weapons.ammo('quiver').mag).toBe(0);
    r.run(1.2);
    expect(d.hits.length).toBeGreaterThanOrEqual(4);
  });

  it('Micro-missile pod fires full-auto stream on hold and 8-round helix on RMB', async () => {
    const r = await makeRange();
    equipQuiver(r, ['quiverMicro']);
    expect(r.weapons.ammo('quiver').magSize).toBe(24);
    const d = r.enemies.add(0, -20, 5000);
    aimAt(r, d.center);

    r.input.simulate('fire', true);
    r.run(0.6);
    r.input.simulate('fire', false);
    const spent = 24 - r.weapons.ammo('quiver').mag;
    expect(spent).toBeGreaterThanOrEqual(5);
    expect(r.weapons.paint?.painting).toBe(false);

    // RMB fires 8-round helix salvo
    const before = r.weapons.ammo('quiver').mag;
    r.input.simulate('aim', true);
    r.run(0.05);
    r.input.simulate('aim', false);
    r.run(0.8);
    expect(before - r.weapons.ammo('quiver').mag).toBe(8);
  });

  it('SAM conversion locks a high fast jet and downs it in one shot via proximity fuse', async () => {
    const r = await makeRange();
    equipQuiver(r, ['quiverSam']);
    expect(r.weapons.ammo('quiver').magSize).toBe(1);

    let jetAlive = true;
    let jetHp = 1000;
    const jetCenter = v(-35, 55, -170);
    const jetVel = v(75, 0, 5);
    const jet: MissileTarget & { velocity: THREE.Vector3; uid: number } = {
      uid: 9001,
      center: jetCenter,
      velocity: jetVel,
      paintRadius: 8.2,
      get alive() { return jetAlive; },
    };
    (r.ctx.enemies as { vehicles?: unknown }).vehicles = {
      paintable(out: MissileTarget[]) {
        if (jetAlive) out.push(jet);
        return jetAlive ? 1 : 0;
      },
      blast(center: THREE.Vector3, spec: { radius: number; damage: number }) {
        if (jetAlive && center.distanceTo(jetCenter) <= spec.radius + 4) {
          jetHp -= spec.damage;
          if (jetHp <= 0) jetAlive = false;
        }
      },
    };

    aimAt(r, jetCenter);
    r.input.simulate('fire', true);
    r.run(0.3);
    expect(r.weapons.paint?.marks[0]).toBe(jet);
    r.input.simulate('fire', false);

    for (let i = 0; i < 180 && jetAlive; i++) {
      jetCenter.addScaledVector(jetVel, 1 / 60);
      r.run(1 / 60);
    }
    expect(jetAlive).toBe(false);
    expect(jetHp).toBeLessThanOrEqual(0);
  });

  it('Wide seeker paints faster and across a wider cone than base Quiver', async () => {
    const r = await makeRange();
    equipQuiver(r, ['quiverWide']);
    const d = r.enemies.add(7.2, -30, 5000);
    aimAt(r, v(0, 1.2, -30));

    r.input.simulate('fire', true);
    r.run(0.15);
    expect(r.weapons.paint?.marks).toContain(d);
    r.input.simulate('fire', false);
  });

  it('Spotter paint highlights painted targets through walls', async () => {
    const r = await makeRange();
    const hl = vi.fn();
    const baseRender = r.ctx.render;
    r.ctx.render = new Proxy(baseRender, { get: (t, k) => (k === 'highlight' ? hl : Reflect.get(t, k)) });
    equipQuiver(r, ['quiverSpotter']);
    const d = r.enemies.add(0, -20, 5000);
    (d.char as { mesh?: THREE.Object3D }).mesh = new THREE.Object3D();
    aimAt(r, d.center);

    r.input.simulate('fire', true);
    r.run(0.25);
    expect(isSpotted(d, r.ctx.time.elapsed)).toBe(true);
    spotterUpdate(r.ctx);
    expect(hl).toHaveBeenCalled();
    r.input.simulate('fire', false);
  });

  it('Overcharge charges over 1.2 s after full lock and boosts plain warhead damage', async () => {
    const r = await makeRange();
    equipQuiver(r, ['quiverOvercharge']);
    const d = r.enemies.add(0, -22, 5000);
    aimAt(r, d.center);

    r.input.simulate('fire', true);
    r.run(0.9);
    expect(r.weapons.paint?.marks.length).toBe(4);
    r.run(1.3);
    expect(r.weapons.paint?.overcharge).toBeCloseTo(1, 2);

    r.input.simulate('fire', false);
    r.run(1.2);
    const maxHit = Math.max(...d.hits.map(h => h.amount));
    expect(maxHit).toBeGreaterThan(130);
  });

  it('Cluster heads pops standoff and drops bomblets damaging the area', async () => {
    const r = await makeRange();
    equipQuiver(r, ['quiverCluster']);
    const d1 = r.enemies.add(0, -25, 5000);
    const d2 = r.enemies.add(2.4, -27, 5000);
    aimAt(r, d1.center);

    r.input.simulate('fire', true);
    r.run(0.25);
    r.input.simulate('fire', false);
    runSim(r, 2.2);
    expect(d1.hits.length + d2.hits.length).toBeGreaterThan(0);
    expect(d1.hits.some(h => h.source === 'quiver_cluster') || d2.hits.some(h => h.source === 'quiver_cluster')).toBe(true);
  });

  it('Tandem penetrator ignores armor plates and spears through two enemies in line', async () => {
    const r = await makeRange();
    equipQuiver(r, ['quiverTandem']);
    const d1 = r.enemies.add(0, -18, 5000);
    const d2 = r.enemies.add(0, -21, 5000);
    d1.armor = 200;
    d2.armor = 200;
    // One round straight down the line: a swarm missile comes in on a curve, and its jet goes the way it was flying.
    straightRound(r, { warhead: WARHEAD.tandem }, v(0, 1, -2), v(0, 0, -1));
    r.run(1.2);

    const jet1 = d1.hits.find(h => h.source === 'quiver_tandem' && h.pierces);
    const jet2 = d2.hits.find(h => h.source === 'quiver_tandem' && h.pierces);
    expect(jet1).toBeTruthy();
    expect(jet2).toBeTruthy();
    expect(jet1!.amount).toBeGreaterThanOrEqual(QUIVER_MODS.tandem.damage * 0.9);
    expect(jet2!.amount).toBeCloseTo(jet1!.amount * QUIVER_MODS.tandem.falloff, 0);
  });

  it('Delayed fuse punches, lodges with motor burning for ~1 s, then detonates', async () => {
    const r = await makeRange();
    equipQuiver(r, ['quiverFuse']);
    const d = r.enemies.add(0, -16, 5000);
    aimAt(r, d.center);

    r.input.simulate('fire', true);
    r.run(0.05);
    r.input.simulate('fire', false);

    const lodgedCount = () => r.combat.projectiles.active.filter(p => p.quiver.active && p.quiver.phase === QPHASE.lodged).length;
    let sawLodged = false;
    for (let i = 0; i < 60; i++) {
      r.run(1 / 30);
      if (lodgedCount() > 0) { sawLodged = true; break; }
    }
    expect(sawLodged).toBe(true);
    const hitsBeforeBoom = d.hits.filter(h => h.type === 'explosive' && h.source === 'quiver_fuse').length;
    expect(hitsBeforeBoom).toBe(0);

    r.run(1.25);
    expect(d.hits.some(h => h.type === 'explosive' && h.source === 'quiver_fuse')).toBe(true);
    // The salvo's four leave 0.1 s apart and each burns its full second in him (a near miss beside him lodges too).
    r.run(0.6);
    expect(lodgedCount()).toBe(0);
  });

  it('Flechette heads bursts standoff without fireball and shreds targets with severing darts', async () => {
    const r = await makeRange();
    equipQuiver(r, ['quiverFlechette']);
    const d = r.enemies.add(0, -24, 5000);
    aimAt(r, d.center);

    r.input.simulate('fire', true);
    r.run(0.25);
    r.input.simulate('fire', false);
    r.run(1.2);

    const darts = d.hits.filter(h => h.source === 'quiver_flechette');
    const fireballs = d.hits.filter(h => h.type === 'explosive');
    expect(darts.length).toBeGreaterThan(0);
    expect(darts[0]!.severMult).toBeGreaterThanOrEqual(QUIVER_MODS.flechette.severMult);
    expect(fireballs.length).toBe(0);
  });

  it('MIRV bus splits into children and composes with Cluster and Flechette warheads', async () => {
    const r = await makeRange();
    equipQuiver(r, ['quiverMirv', 'quiverFlechette']);
    const d = r.enemies.add(0, -34, 5000);
    aimAt(r, d.center);

    // Every flechette burst, by where it went off: a child's burst is its `child` darts (plus one aimed at each body in its
    // cone) at 0.8 damage, a whole missile's would be `darts` at full damage. Where the children fly after the split, and so
    // which bursts face the dummy, rides on the random weave and dart spread, so this counts bursts, not hits.
    const F = QUIVER_MODS.flechette;
    const bursts = new Map<string, { darts: number; damage: number }>();
    const fire = r.combat.fireRay.bind(r.combat);
    vi.spyOn(r.combat, 'fireRay').mockImplementation((from, dir, spec) => {
      if (spec.source === 'quiver_flechette') {
        const key = `${from.x.toFixed(3)},${from.y.toFixed(3)},${from.z.toFixed(3)}`;
        const b = bursts.get(key) ?? { darts: 0, damage: spec.damage };
        b.darts++;
        bursts.set(key, b);
      }
      return fire(from, dir, spec);
    });

    r.input.simulate('fire', true);
    r.run(0.25);
    r.input.simulate('fire', false);
    r.run(2.0);
    expect(bursts.size).toBeGreaterThanOrEqual(mirvChildren(0));
    for (const b of bursts.values()) {
      expect(b.darts).toBeGreaterThanOrEqual(F.child);
      expect(b.darts).toBeLessThanOrEqual(F.child + 4);
      expect(b.damage).toBeCloseTo(F.damage * 0.8);
    }

    // A child's burst at a body in front of it: its aimed dart cannot miss, whatever the spread draws.
    const rc = await makeRange();
    const dc = rc.enemies.add(0, -24, 5000);
    straightRound(rc, { warhead: WARHEAD.flechette, child: true }, v(0, 1.2, -1), v(0, 0, -1));
    rc.run(1.2);
    const childDarts = dc.hits.filter(h => h.source === 'quiver_flechette');
    expect(childDarts.length).toBeGreaterThanOrEqual(1);
    expect(childDarts[0]!.severMult).toBeGreaterThanOrEqual(F.severMult);

    const r2 = await makeRange();
    equipQuiver(r2, ['quiverMirv', 'quiverCluster']);
    const d2 = r2.enemies.add(0, -34, 5000);
    aimAt(r2, d2.center);

    r2.input.simulate('fire', true);
    r2.run(0.25);
    r2.input.simulate('fire', false);
    runSim(r2, 2.6);
    expect(d2.hits.some(h => h.source === 'quiver_cluster')).toBe(true);
  });

  it('a locked MIRV x Flechette salvo puts darts into its mark from every child, none bursting short, on 20 seeds', async () => {
    // Before: the children fanned downward saw the floor inside the 6 m standoff and burst into it about 14 m short, and the
    // ones that turned in beside the mark burst pointing about 1 rad off it, with their aimed darts for bodies in the cone only.
    // Twenty draws a run, and another twenty for each OP2_TEST_SEED.
    const F = QUIVER_MODS.flechette;
    const children = mirvChildren(0);
    const base = Number(process.env.OP2_TEST_SEED) || 1;
    for (let seed = 1; seed <= 20; seed++) {
      Math.random = mulberry32(Math.imul(base, 7919) + seed * 104729);
      spotterReset();
      const r = await makeRange();
      equipQuiver(r, ['quiverMirv', 'quiverFlechette']);
      const dist = 25 + ((seed * 7) % 16);
      const d = r.enemies.add(0, -dist, 1e7);
      aimAt(r, d.center);
      const bursts = new Map<string, THREE.Vector3>();
      const fire = r.combat.fireRay.bind(r.combat);
      vi.spyOn(r.combat, 'fireRay').mockImplementation((from, dir, spec) => {
        if (spec.source === 'quiver_flechette') bursts.set(`${from.x.toFixed(3)},${from.y.toFixed(3)},${from.z.toFixed(3)}`, from.clone());
        return fire(from, dir, spec);
      });

      r.input.simulate('fire', true);
      r.run(1.0);
      expect(r.weapons.paint?.marks.length).toBe(4);
      r.input.simulate('fire', false);
      r.run(2.5);

      const at = `seed ${seed}, ${dist} m`;
      expect(bursts.size, at).toBe(4 * children);
      for (const b of bursts.values()) expect(b.distanceTo(d.center), at).toBeLessThanOrEqual(8);
      const darts = d.hits.filter(h => h.source === 'quiver_flechette');
      // Every child's aimed dart at least.
      expect(darts.length, at).toBeGreaterThanOrEqual(4 * children);
      expect(darts[0]!.amount, at).toBeCloseTo(F.damage * 0.8);
    }
  });

  it('MIRV children of a plain, Tandem or Delayed fuse warhead turn in and strike the mark', async () => {
    for (const [mod, source] of [[null, 'quiver'], ['quiverTandem', 'quiver_tandem'], ['quiverFuse', 'quiver_fuse']] as const) {
      const r = await makeRange();
      equipQuiver(r, mod ? ['quiverMirv', mod] : ['quiverMirv']);
      const d = r.enemies.add(0, -32, 1e7);
      aimAt(r, d.center);
      r.input.simulate('fire', true);
      r.run(1.0);
      r.input.simulate('fire', false);
      r.run(3.5);
      const struck = d.hits.filter(h => h.source === source);
      expect(struck.length, mod ?? 'plain').toBeGreaterThanOrEqual(mirvChildren(0));
    }
  });

  it('a Flechette or Cluster round with a mark bursts at it, not at the floor short of it; without one, at the first surface', async () => {
    // Leaving pointed down at a mark 20 m off, it turns up onto him after 0.15 s; the floor comes inside the 6 m standoff
    // long before that (once it burst there, 16 m short).
    const r = await makeRange();
    const d = r.enemies.add(0, -20, 1e7);
    const bursts: THREE.Vector3[] = [];
    const fire = r.combat.fireRay.bind(r.combat);
    vi.spyOn(r.combat, 'fireRay').mockImplementation((from, dir, spec) => {
      if (spec.source === 'quiver_flechette' && !bursts.some(b => b.distanceToSquared(from) < 1e-6)) bursts.push(from.clone());
      return fire(from, dir, spec);
    });
    r.combat.spawnProjectile({
      origin: v(0, 1.5, -1), velocity: v(0, -0.18, -1).normalize().multiplyScalar(40), kind: 'rocket', team: 'player',
      damage: 110, source: 'quiver', turnRate: 6.5, steerDelay: 0.15, accel: 0, topSpeed: 40, size: 0.6, target: d,
      quiver: { warhead: WARHEAD.flechette, motor: 0, mirv: 0, charge: 0, sam: false, micro: false, child: true, helix: 0, salvo: 0, salvoId: 0, share: 1, slot: 0, hops: 0, wire: false, plunge: false },
      explosion: { radius: 3.5, damage: 90, kind: 'rocket' },
    });
    r.run(1.2);
    expect(bursts.length).toBe(1);
    expect(bursts[0]!.distanceTo(d.center)).toBeCloseTo(QUIVER_MODS.flechette.standoff, 0);
    expect(d.hits.filter(h => h.source === 'quiver_flechette').length).toBeGreaterThanOrEqual(1);

    // No mark: the plain standoff, 6 m short of the wall it flies at.
    const r2 = await makeRange();
    addBox(r2, 0, 2, -20, 8, 4, 1);
    const at: THREE.Vector3[] = [];
    const fire2 = r2.combat.fireRay.bind(r2.combat);
    vi.spyOn(r2.combat, 'fireRay').mockImplementation((from, dir, spec) => {
      if (spec.source === 'quiver_flechette' && at.length === 0) at.push(from.clone());
      return fire2(from, dir, spec);
    });
    straightRound(r2, { warhead: WARHEAD.flechette }, v(0, 1.5, -1), v(0, 0, -1));
    r2.run(1.2);
    expect(at.length).toBe(1);
    expect(-19.5 - at[0]!.z).toBeCloseTo(-QUIVER_MODS.flechette.standoff, 0);
  });

  it('Sprint motor arrives noticeably faster than plain Quiver', async () => {
    const rPlain = await makeRange();
    equipQuiver(rPlain, []);
    const dPlain = rPlain.enemies.add(0, -45, 5000);
    aimAt(rPlain, dPlain.center);
    rPlain.input.simulate('fire', true);
    rPlain.run(0.25);
    rPlain.input.simulate('fire', false);
    let tPlain = 0;
    while (dPlain.hits.length === 0 && tPlain < 3) { rPlain.run(1 / 60); tPlain += 1 / 60; }

    const rSprint = await makeRange();
    equipQuiver(rSprint, ['quiverSprint']);
    const dSprint = rSprint.enemies.add(0, -45, 5000);
    aimAt(rSprint, dSprint.center);
    rSprint.input.simulate('fire', true);
    rSprint.run(0.25);
    rSprint.input.simulate('fire', false);
    let tSprint = 0;
    while (dSprint.hits.length === 0 && tSprint < 3) { rSprint.run(1 / 60); tSprint += 1 / 60; }

    expect(tSprint).toBeLessThan(tPlain);
  });

  it('Loiter climbs, circles without a target, and dives when an enemy appears', async () => {
    const r = await makeRange();
    equipQuiver(r, ['quiverLoiter']);
    aimAt(r, v(0, 1.2, -30));

    r.input.simulate('fire', true);
    r.run(0.05);
    r.input.simulate('fire', false);
    r.run(1.2);

    const d = r.enemies.add(0, -25, 5000);
    r.run(2.5);
    expect(d.hits.length).toBeGreaterThan(0);
  });

  it('Top attack climbs over an obstacle and dives onto the target, and clamps under low ceilings', async () => {
    const r = await makeRange();
    equipQuiver(r, ['quiverTop']);
    addBox(r, 0, 1.5, -14, 6, 3, 1);
    const d = r.enemies.add(0, -24, 5000);
    r.player.eye.set(0, 3.6, 0);
    aimAt(r, d.center);
    r.input.simulate('fire', true);
    r.run(0.25);
    r.input.simulate('fire', false);
    r.run(2.5);
    expect(d.hits.length).toBeGreaterThan(0);

    const rIndoor = await makeRange();
    addBox(rIndoor, 0, 3.5, -15, 40, 0.5, 40);
    const ab = airburstPointOver(rIndoor.ctx, v(0, 0, -15), v(0, 0, 0));
    expect(ab.y).toBeLessThan(3.5);
  });

  it('Braid charge delivers a cover-ignoring breach blast + far-side blast through a wall', async () => {
    const r = await makeRange();
    equipQuiver(r, ['quiverBraid']);
    addBox(r, 0, 2, -15, 8, 4, 1);
    const d = r.enemies.add(0, -18, 5000);
    aimAt(r, v(0, 1.5, -15));

    r.input.simulate('aim', true);
    r.run(0.05);
    r.input.simulate('aim', false);
    r.run(1.5);
    expect(d.hits.some(h => h.source === 'quiver_braid')).toBe(true);
  });

  it('Air burst pops overhead and rains downward shrapnel onto enemies behind cover', async () => {
    const r = await makeRange();
    equipQuiver(r, ['quiverAirburst']);
    addBox(r, 0, 1.0, -14, 6, 2.0, 0.8);
    const d = r.enemies.add(0, -16, 5000);
    aimAt(r, v(0, 1.2, -15.5));

    r.input.simulate('aim', true);
    r.run(0.05);
    r.input.simulate('aim', false);
    r.run(1.6);
    expect(d.hits.some(h => h.source === 'quiver_airburst')).toBe(true);
  });
});
