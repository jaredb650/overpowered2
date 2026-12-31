/**
 * A falling bomb on its way through a building. One meant for a floor with a roof over it breaks a hole in everything that
 * can break between the two and goes off on its floor. Whatever cannot break, or is too thick, it goes off on.
 */
import * as THREE from 'three';
import type { Ctx, RayHit } from '../core/contracts';
import type { Bore, ExplosionSpec } from '../core/gameplay';
import { wallExit } from './penetration';

/** Metres of one thing a bomb gets through, how far over its floor it stops doing so, and half the width of the hole of a blast of 4 m. */
export const BORE = { thick: 3, above: 1.2, hole: 0.9 } as const;

const UP = new THREE.Vector3(0, 1, 0);
const _exit = new THREE.Vector3();
const _at = new THREE.Vector3();
const _hole: ExplosionSpec = { radius: 0, damage: 0, kind: 'shell', source: '', team: 'player', selfDamage: 0, playerPush: 0, mirrored: true };

/**
 * `hit` is in the way of a bomb travelling along `dir`. True when it went through: the hole is made, and `out` is where the
 * bomb comes out underneath. `cosmetic`: this is another player's bomb, and the hole is their game's to make.
 */
export function boreThrough(ctx: Ctx, bore: Bore, hit: RayHit, dir: THREE.Vector3, source: string, cosmetic: boolean, out: THREE.Vector3): boolean {
  if (!hit.collider || hit.point.y < bore.floor + BORE.above || !ctx.world.objects?.givesWayTo?.(hit.collider, source)) return false;
  // Before the hole is made: there may be nothing left to measure after it.
  if (wallExit(ctx.physics, hit.point, dir, BORE.thick, _exit, undefined, BORE.thick) < 0) return false;
  const { audio, combat, fx } = ctx;
  const size = bore.radius / 4;
  _hole.radius = bore.radius;
  _hole.damage = bore.damage;
  _hole.scale = 0.7 * size;
  _hole.source = source;
  _hole.cosmetic = cosmetic;
  _at.copy(hit.point).addScaledVector(hit.normal, 0.05);
  if (!cosmetic) ctx.world.objects.bore?.(hit.collider, hit.point, BORE.hole * size, bore.damage * 3, source);
  combat.explode(_at, _hole);
  fx.dust(_at, UP, 2 * size);
  fx.smoke(_at, 0x9a9184, 1.6 * size, 1.6);
  // What it pushed out of the ceiling, for whoever stands below.
  fx.impact(_exit, dir, hit.surface, 1.6 * size);
  audio.play('concrete_crumble', { position: _at, volume: 0.9, pitch: 0.8, pitchJitter: 0.1 });
  out.copy(_exit).addScaledVector(dir, 0.05);
  return true;
}
