/**
 * Dressing behind walls. The world's own geometry is one mesh a material, drawn whole whichever way the player looks. What a
 * map puts in a room here becomes meshes of that room's own, which its scenery draws only while the camera can see in. The
 * dressing gets no baked contact shade, so this is for things that hang or stand behind glass, not things that lie on a floor.
 */
import * as THREE from 'three';
import { Geo, type Mat } from './geo';
import type { Kit } from './kit';

const ROOMS = new WeakMap<Kit, Map<string, Geo>>();

/** The kit with its drawing sent to room `id`, in the frame the kit is in now. Take it again after every push or pop. */
export function inRoom(k: Kit, id: string): Kit {
  let rooms = ROOMS.get(k);
  if (!rooms) ROOMS.set(k, rooms = new Map());
  let geo = rooms.get(id);
  if (!geo) rooms.set(id, geo = new Geo());
  geo.m = k.geo.m;
  return Object.create(k, { geo: { value: geo } }) as Kit;
}

/** Room `id` as meshes. The materials are the world's; the caller owns the geometry. */
export function roomGroup(k: Kit, id: string, material: (mat: Mat) => THREE.Material): THREE.Group {
  const geo = ROOMS.get(k)?.get(id) ?? new Geo(), group = geo.finish(material);
  group.name = `room:${id}`;
  // Under a roof: the moon never reaches it.
  for (const m of group.children) m.castShadow = false;
  geo.clear();
  return group;
}
