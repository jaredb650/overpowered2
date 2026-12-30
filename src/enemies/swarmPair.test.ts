/** Snipers in pairs outside the round modes: who a mission's or a Crucible squad becomes, and the swarm's own small team. */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { MISSIONS } from '../campaign/missions';
import type { EnemyId } from '../core/gameplay';
import { VARIANT_IDS } from '../characters/variants/looks';
import type { AiWorld } from './aiWorld';
import { sniperShot } from './attacks';
import type { Enemy } from './Enemy';
import { SNIPER_MISSIONS, type EnemyManager } from './EnemyManager';
import { withSpotters } from './outpost/variants/roster';
import { escort, spotterNear, SwarmPairs } from './swarmPair';

describe('withSpotters', () => {
  it('puts a trooper right behind every sniper', () => {
    expect(withSpotters(['sniper'])).toEqual(['sniper', 'trooper']);
    expect(withSpotters(['sniper', 'sniper'])).toEqual(['sniper', 'trooper', 'sniper', 'trooper']);
    // One of their own while they have one, so the squad is no bigger; and only one more man when they have none.
    expect(withSpotters(['trooper', 'gunner', 'sniper', 'trooper'])).toEqual(['trooper', 'gunner', 'sniper', 'trooper']);
    expect(withSpotters(['trooper', 'sniper'])).toEqual(['sniper', 'trooper']);
    expect(withSpotters(['sniper', 'rocketeer', 'gunner'])).toEqual(['rocketeer', 'gunner', 'sniper', 'trooper']);
  });

  it('leaves a squad with no sniper as it is', () => {
    const squad: EnemyId[] = ['trooper', 'gunner'];
    expect(withSpotters(squad)).toBe(squad);
  });

  it('every mission that fields a sniper waits for his models', () => {
    for (const [id, mission] of Object.entries(MISSIONS)) {
      if (JSON.stringify(mission).match(/"men":\[[^\]]*"sniper"/)) expect(SNIPER_MISSIONS.has(id), id).toBe(true);
    }
  });
});

const man = (id: EnemyId, x: number, z: number): Enemy => ({
  id, uid: ++uid, alive: true, downed: false, position: new THREE.Vector3(x, 0, z), velocity: new THREE.Vector3(), moveTarget: new THREE.Vector3(), center: new THREE.Vector3(x, 1, z),
  aimPoint: new THREE.Vector3(), maim: { legs: 2, arms: 2, gunArm: true }, side: 1, dist: 40, mode: 'flow', variantCode: 0, variantLook: 0, laser: -1, attackPhase: 'idle', shotsFired: 9, pressure: 0,
  airborne: false, behaviour: null, pace: 1, face: 'move', attackClock: 0, attackWindup: 2, attackStage: 0, char: { muzzle: null, bones: [] }, def: { muzzleBone: 0, muzzleForward: 0.5 }, yaw: 0,
} as unknown as Enemy);
let uid = 0;

function team() {
  const alive: Enemy[] = [];
  const ctx = { characters: {} } as unknown;
  const m = { alive, get aiWorld() { return { ctx }; } } as unknown as EnemyManager;
  const pairs = new SwarmPairs(m);
  const w = {
    now: 0, enemies: { alive, pairs }, player: { position: new THREE.Vector3(0, 0, 60), chest: new THREE.Vector3(0, 1, 60) },
    ctx: { world: { nav: { nearest: (p: THREE.Vector3, _r: number, out: THREE.Vector3) => { out.copy(p); return true; }, pathDistance: (p: THREE.Vector3) => Math.hypot(p.x, 60 - p.z) } } },
    director: { clearLine: () => true },
  } as unknown as AiWorld;
  const s = man('sniper', 0, 0), g = man('trooper', 8, 0);
  s.mode = 'hold';
  alive.push(s, g);
  pairs.join(s, g, () => 0.9);
  return { alive, pairs, w, s, g };
}

describe('the pairs of The Crucible', () => {
  it('walks the Spotter to his sniper and stops him there', () => {
    const { w, s, g } = team();
    expect(escort.score(g, w)).toBeGreaterThan(1.4);
    escort.think!(g, w);
    expect(g.mode).toBe('point');
    expect(g.moveTarget.distanceTo(s.position)).toBeLessThan(2);
    g.position.copy(g.moveTarget);
    escort.think!(g, w);
    expect(g.mode).toBe('hold');
  });

  it('walks in along the same road, and never stops on it in front of his sniper', () => {
    const { w, s, g } = team();
    s.mode = 'flow';
    g.position.set(0, 0, 4);
    escort.think!(g, w);
    expect(g.mode).toBe('flow');
    expect(g.pace).toBeLessThan(1);
    g.position.set(0, 0, -5);
    escort.think!(g, w);
    expect(g.pace).toBeGreaterThan(1);
  });

  it('stands between the sniper and a player who is close', () => {
    const { w, s, g } = team();
    w.player.position.set(0, 0, 10);
    escort.think!(g, w);
    expect(g.moveTarget.z).toBeGreaterThan(s.position.z + 1);
  });

  it('keeps the sniper from leaping away while his Spotter lives, and lets each be himself when the other is dead', () => {
    const { w, s, g, pairs } = team();
    const leap = s.behaviours.find(b => b.name === 'relocate')!;
    expect(leap.score(s, w)).toBe(0);
    g.alive = false;
    expect(leap.score(s, w)).toBeGreaterThan(0);
    g.alive = true;
    s.alive = false;
    expect(escort.score(g, w)).toBe(0);
    // The same body, somebody else in it.
    s.alive = true;
    s.uid = ++uid;
    expect(pairs.chargeOf(g)).toBeNull();
  });

  it('has the beam up only just before the shot with a Spotter near, and all the time without', () => {
    const { w, s, g } = team();
    let lit = 0;
    Object.assign(w, {
      telegraphs: { acquireLaser: () => { lit++; return 3; }, releaseLaser() {}, setLaserStrength() {}, aimLaser() {} },
    });
    (w.ctx as unknown as { audio: unknown }).audio = { play() {}, startLoop: () => null };
    const shot = sniperShot({ name: 'snipe', range: [1, 100], damage: 1, windup: 2, lock: 0.3, cooldown: [1, 2], hidden: { until: 0.5, by: spotterNear } });
    s.char = { bones: [new THREE.Object3D()], muzzle: new THREE.Object3D() } as unknown as Enemy['char'];
    g.variantCode = VARIANT_IDS.indexOf('sniperSpotter') + 1;
    g.position.set(1.5, 0, 0);
    const at = (t: number): void => { s.attackClock = t; shot.windupTick!(s, w, 0.02); };
    shot.begin(s, w);
    at(1.2);
    expect(lit).toBe(0);
    at(1.55);
    expect(lit).toBe(1);
    s.laser = -1;
    g.alive = false;
    shot.begin(s, w);
    expect(lit).toBe(2);
  });
});
