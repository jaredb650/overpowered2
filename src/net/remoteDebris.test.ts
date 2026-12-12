import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import type { LobbyPlayer } from './lobby';
import { INTERPOLATION_MS, type Move } from './pose';
import { RemotePlayer } from './remote';
import { stubGame } from './world/sharedkit';

function teammate() {
  const { ctx } = stubGame();
  const scatter = vi.fn();
  const char = {
    root: new THREE.Group(), mesh: new THREE.Mesh(), release() {},
    anim: { setPosture() {}, setLocomotion() {}, update() {} },
  };
  Object.assign(ctx, {
    characters: { spawn: () => char, arm() {} }, render: { scene: new THREE.Scene() },
    world: { objects: { scatterLoose: scatter } },
  });
  const friend = new RemotePlayer(ctx, { name: 'Ally', slot: 1 } as LobbyPlayer);
  let seq = 0, now = 0;
  function pose(x: number, move: Move = 'sprint', speed = 10, y = 0, vy = 0) {
    now += 50;
    friend.push({ seq: ++seq, position: [x, y, 0], velocity: [speed, vy, 0], yaw: 0, pitch: 0, move, weapon: 'smg' }, now);
    friend.update(now + INTERPOLATION_MS, 0.05);
  }
  function stall() {
    now += 4000;
    friend.update(now, 0.05);
  }
  return { friend, pose, scatter, stall };
}

it('a teammate stirs debris by distance travelled, once per stride or slide interval', () => {
  const { friend, pose, scatter } = teammate();
  for (let i = 0; i <= 8; i++) pose(i * 0.5);
  expect(scatter).toHaveBeenCalledTimes(1);
  expect(scatter).toHaveBeenCalledWith(friend.char.root.position, 0.72, expect.any(Number));
  pose(5, 'slide', 20);
  pose(6, 'slide', 20);
  expect(scatter).toHaveBeenCalledTimes(2);
  expect(scatter).toHaveBeenLastCalledWith(friend.char.root.position, 0.92, 9);
  for (let i = 0; i < 10; i++) pose(6, 'slide', 20);
  pose(30, 'slide', 20);
  friend.inVehicle = true;
  pose(34);
  friend.inVehicle = false;
  friend.downed = true;
  pose(38);
  expect(scatter).toHaveBeenCalledTimes(2);
  friend.dispose();
});

it('only a hard landing kicks debris, and a stale pose cannot leave one pending', () => {
  const { friend, pose, scatter, stall } = teammate();
  pose(0, 'airborne', 0, 1, -5);
  pose(0, 'walk', 0);
  expect(scatter).not.toHaveBeenCalled();
  pose(0, 'airborne', 0, 1, -15);
  pose(0, 'walk', 0);
  pose(0, 'walk', 0);
  expect(scatter).toHaveBeenCalledTimes(1);
  pose(0, 'airborne', 0, 1, -16);
  stall();
  pose(0, 'walk', 0);
  expect(scatter).toHaveBeenCalledTimes(1);
  friend.dispose();
});
