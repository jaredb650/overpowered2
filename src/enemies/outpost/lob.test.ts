/**
 * A soldier's grenade leaves his hand as a grenade and nothing else (owner, 2026-12-04): no bang is booked at his aim point
 * beside it, so the only bang is the grenade's own, where it goes off (Projectiles.explode -> `flashbang:bang`). Thrown or
 * dropped, it carries who released it, so a return can name him (`grenade:returned` `thrower`).
 */
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { Enemy } from '../Enemy';
import type { AiWorld } from '../aiWorld';
import type { Soldier } from './soldier';
import { enlist } from './soldier';
import { dropGrenade, soldierAttacks } from './weapons';

function soldier(kind: 'flash' | 'frag') {
  const outpost = {
    track: { velocity: new THREE.Vector3() },
    comms: { say: vi.fn(() => 0), talk: { thrown: vi.fn(() => 7) } },
    flashbang: vi.fn(),
  };
  const e = {
    uid: 31, center: new THREE.Vector3(10, 1.2, 0), position: new THREE.Vector3(10, 0, 0), yaw: 0, damageMul: 1,
    maim: { gunArm: true, arms: 2 },
    char: { muzzle: { getWorldPosition: (out: THREE.Vector3) => out.set(10, 1.5, 0) }, anim: { play: vi.fn() }, bones: [] },
    def: { muzzleBone: 0, muzzleForward: 0 },
  } as unknown as Enemy;
  const s = { squad: { outpost }, throwAt: new THREE.Vector3(0, 0.1, 0), sees: false, rankDef: { cook: 1 }, throwKind: kind,
    throwCalled: true, flashes: 1, grenades: 1 } as unknown as Soldier;
  enlist(e, s);
  const spawnProjectile = vi.fn();
  const w = { ctx: { combat: { spawnProjectile }, audio: { play: vi.fn() } }, now: 0 } as unknown as AiWorld;
  return { e, s, w, outpost, spawnProjectile };
}

describe('A soldier\'s grenade', () => {
  it('a flashbang books no bang at his aim point: the grenade is the only one, and it knows who threw it', () => {
    const { e, w, outpost, spawnProjectile } = soldier('flash');
    soldierAttacks('trooper').find(a => a.name === 'grenade')!.fire(e, w, 0);
    expect(outpost.flashbang).not.toHaveBeenCalled();
    expect(spawnProjectile).toHaveBeenCalledOnce();
    expect(spawnProjectile.mock.calls[0]![0]).toMatchObject({ kind: 'grenade', source: 'flashbang', team: 'enemy', thrower: 31 });
  });

  it('a frag thrown carries its thrower', () => {
    const { e, w, spawnProjectile } = soldier('frag');
    soldierAttacks('trooper').find(a => a.name === 'grenade')!.fire(e, w, 0);
    expect(spawnProjectile.mock.calls[0]![0]).toMatchObject({ source: 'frag', thrower: 31 });
  });

  it('a grenade he drops (falling, fleeing, a fake surrender) carries him too', () => {
    const { e, w, spawnProjectile } = soldier('frag');
    dropGrenade(e, w);
    expect(spawnProjectile.mock.calls[0]![0]).toMatchObject({ kind: 'grenade', source: 'frag', thrower: 31 });
  });
});
