/**
 * "Reset destruction" (pause menu and dev panel): the map as it was built, under the run as it is. `World.reset()` does the
 * putting back, as for a new run: whatever a map can lose registers there, through `Objects.resetProps()`. What is here is the
 * part a new run has no need of: the marks on the new walls go, and whoever and whatever would be inside one is moved out.
 */
import * as THREE from 'three';
import { CG, type Ctx } from '../core/contracts';
import type { EnemyManager } from '../enemies/EnemyManager';
import type { Enemy } from '../enemies/Enemy';
import type { AllySystem } from '../allies';
import type { Frame } from '../frame/seat';
import type { World } from './World';

/** Metres to the nearest walkable floor past which a place is shut in (the lift shaft, the inside of a wall). */
const SHUT_IN = 1.3;
/** The Distraint Frame, metres. */
const DOWN = new THREE.Vector3(0, -1, 0);
const FRAME_R = 1.7, FRAME_H = 4.8;

export function restoreMap(ctx: Ctx, world: World): void {
  world.reset();
  ctx.render.decals.clear();
  const enemies = ctx.enemies as unknown as EnemyManager;
  enemies.debris?.clear();
  // What was put back can be felt for only after a step.
  ctx.physics.step(1 / 60);

  const { nav } = world, spot = new THREE.Vector3(), floor = new THREE.Vector3();
  /** Where someone at `feet` has to go, or null when they are fine there. */
  const elsewhere = (feet: THREE.Vector3, inAir = false, radius?: number, height?: number): THREE.Vector3 | null => {
    if (!world.blocked(feet, radius, height)) {
      if (inAir) return null;
      const y = nav.groundHeight(feet.x, feet.y, feet.z);
      floor.copy(feet).setY(Number.isNaN(y) ? feet.y : y);
      if (nav.nearest(floor, SHUT_IN, spot)) return null;
    }
    return world.clearSpot(feet, spot, radius, height) ? spot : null;
  };

  const { player } = ctx;
  if (!player.parked) {
    const to = elsewhere(player.position);
    if (to) (player as unknown as { teleport(at: THREE.Vector3, yaw: number): void }).teleport(to, player.yaw);
  }
  // A wreck that lay in the hole it made is cleared with the hole. One the mission needs stays.
  const vehicles = enemies.vehicles;
  for (const w of [...vehicles?.wrecks ?? []]) if (!w.keep && w.shutIn((at, r, h, own) => world.blocked(at, r, h, own))) vehicles!.discardWreck(w);

  const progression = ctx.progression as unknown as { readonly frame?: Frame; readonly pickups: readonly { position: THREE.Vector3; active: boolean }[] };
  const walker = progression.frame?.walker;
  if (walker && world.blocked(walker.feet, FRAME_R, FRAME_H) && world.clearSpot(walker.feet, spot, FRAME_R, FRAME_H)) walker.moveTo(spot);

  const move = (e: Enemy): void => {
    if (e.carried || ctx.gore.owns?.(e.char)) return;
    const hangs = e.pinned || e.airborne, to = elsewhere(e.position, hangs);
    if (!to) return;
    e.position.copy(to);
    e.groundY = to.y;
    e.groundSampleAt.set(to.x, to.z);
    // One that flies or clings goes on from the air.
    if (e.pinned) e.position.y += 2.5;
  };
  for (const e of enemies.alive) move(e);
  for (const a of (ctx.allies as unknown as AllySystem | undefined)?.allies ?? []) move(a.body);

  ctx.gore.resettle?.(at => {
    floor.copy(at).y += 0.05;
    if (world.blocked(floor, 0.15, 0.5)) return world.clearSpot(at, spot) ? spot : null;
    // It lay on rubble that is no longer there.
    const under = ctx.physics.raycast(floor.setY(at.y + 0.3), DOWN, 80, CG.World);
    return under && under.point.y < at.y - 0.15 ? spot.copy(under.point) : null;
  });
  for (const p of progression.pickups) if (p.active && world.blocked(p.position, 0.25, 0.8) && world.clearSpot(p.position, spot)) p.position.copy(spot);
}
