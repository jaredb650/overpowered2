import { expect, it } from 'vitest';
import * as THREE from 'three';
import { Geo } from './geo';
import type { Kit } from './kit';
import { inRoom, roomGroup } from './rooms';

it('a room takes the kit\'s frame and keeps its triangles out of the world', () => {
  const k = { geo: new Geo() } as unknown as Kit;
  k.geo.push(10, 2, -5, 0);
  inRoom(k, 'a').geo.use('rubber').tri(0, 0, 0, 1, 0, 0, 0, 1, 0);
  k.geo.pop();
  expect(k.geo.triangles()).toBe(0);
  const mat = new THREE.MeshBasicMaterial(), [mesh] = roomGroup(k, 'a', () => mat).children as THREE.Mesh[];
  expect([...mesh!.geometry.getAttribute('position').array.slice(0, 3)]).toEqual([10, 2, -5]);
  expect(roomGroup(k, 'empty', () => mat).children).toHaveLength(0);
});
