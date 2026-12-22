/** Headless controls for both parts of the surface-to-shaft route. Only the
 * start is teleported. All intermediate turns, climbs and landings use Player. */
import * as THREE from 'three';
import { expect } from 'vitest';
import { Doors } from '../../../campaign/doors';
import type { Mission, Vec3, Zone } from '../../../campaign/types';
import { CG } from '../../../core/contracts';
import type { HeadlessGame } from '../../../player/testkit/headless';

export const inside = (zone: Zone, p: THREE.Vector3) =>
  new THREE.Box3(new THREE.Vector3(...zone.min), new THREE.Vector3(...zone.max)).containsPoint(p);

export function startAt(game: HeadlessGame, at: Vec3, yaw = 0): void {
  game.input.simulate('forward', false);
  game.input.simulate('jump', false);
  game.player.reset();
  game.player.teleport(new THREE.Vector3(...at).add(new THREE.Vector3(0, 0.1, 0)), yaw);
  for (let i = 0; i < 8; i++) game.frame(1 / 60);
}

export function walkTo(game: HeadlessGame, x: number, z: number): void {
  const { input, player } = game;
  const p = player.position;
  input.simulate('forward', true);
  const distance = () => Math.hypot(p.x - x, p.z - z);
  for (let i = 0; i < 540 && distance() > 1; i++) {
    player.yaw = Math.atan2(p.x - x, p.z - z);
    game.frame(1 / 60);
  }
  input.simulate('forward', false);
  for (let i = 0; i < 36; i++) game.frame(1 / 60);
  expect(distance(), `towards ${x},${z} reached ${p.toArray()}`).toBeLessThan(1.1);
}

export function checkDoors(game: HeadlessGame, mission: Mission): void {
  const { ctx } = game;
  const material = new THREE.MeshStandardMaterial();
  Object.assign(ctx.render, { scene: new THREE.Scene(), materials: { world: () => material } });
  Object.assign(ctx, { enemies: {} });
  const doors = new Doors(ctx);
  for (const [id, def] of Object.entries(mission.doors)) {
    if (id === 'deconOuter') continue; // welded shut
    const through = new THREE.Vector3(-Math.sin(def.yaw), 0, -Math.cos(def.yaw));
    const across = new THREE.Vector3(Math.cos(def.yaw), 0, -Math.sin(def.yaw));
    for (const open of [0, 1]) {
      doors.set(id, def, open, 0, () => {});
      ctx.physics.step(1 / 60);
      for (const offset of [-0.34, 0, 0.34]) {
        const from = new THREE.Vector3(...def.at).addScaledVector(across, def.width * offset).addScaledVector(through, -1.3);
        from.y += 0.96;
        const hit = ctx.physics.sweepCapsule(from, 0.45, 0.45, through.clone().multiplyScalar(2.6), CG.World | CG.Barrier);
        expect(Boolean(hit), `${id} at ${offset}, open ${open}`).toBe(!open);
      }
    }
  }
}
