import * as THREE from 'three';
import type { EliteId } from './ids';
import { SHELL, shellSlots, type ShellSlot } from './shell';
import type { ElitePiece } from './geometry';

export interface ShellPiece extends ElitePiece {
  offset: [number, number, number];
  size: [number, number, number];
}

const cache = new WeakMap<Uint8Array, Map<ShellSlot, ShellPiece>>();

/** Inverse of tools/bake/eliteShell. Share each solid across the pool, centred on its own
 * pivot so a detached guard spins about itself. No skinned triangles remain underneath. */
export function readShell(data: Uint8Array, id: EliteId, bind: THREE.Vector3[], scale: number) {
  const cached = cache.get(data);
  if (cached) return cached;
  const out = new Map<ShellSlot, ShellPiece>();
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let cursor = 0;
  const u16 = () => { const n = view.getUint16(cursor, true); cursor += 2; return n; };
  const coord = () => { const n = view.getInt16(cursor, true); cursor += 2; return n * scale / 10000; };
  const color = new THREE.Color();
  for (const slot of shellSlots(id)) {
    const n = u16(), count = u16(), lights = u16();
    const pos = new Float32Array(n * 3), normal = new Float32Array(n * 3), rgb = new Float32Array(n * 3);
    for (let v = 0; v < n * 3; v += 3) {
      for (let k = v; k < v + 3; k++) pos[k] = coord();
      for (let k = v; k < v + 3; k++) normal[k] = view.getInt8(cursor++) / 127;
      color.setRGB(data[cursor++]! / 255, data[cursor++]! / 255, data[cursor++]! / 255, THREE.SRGBColorSpace).toArray(rgb, v);
    }
    const solid = new THREE.BufferGeometry();
    solid.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    solid.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
    solid.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
    solid.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    solid.setIndex(new THREE.BufferAttribute(new Uint16Array(data.buffer, data.byteOffset + cursor, count), 1));
    cursor += count * 2;
    solid.computeBoundingBox();
    const center = solid.boundingBox!.getCenter(new THREE.Vector3());
    const size = solid.boundingBox!.getSize(new THREE.Vector3()).toArray();
    solid.center();
    const points: THREE.Vector3[] = [];
    for (let i = 0; i < lights; i += 9) {
      const c = new THREE.Vector3(coord(), coord(), coord()).sub(center);
      const x = new THREE.Vector3(coord(), coord(), coord()), y = new THREE.Vector3(coord(), coord(), coord());
      for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]] as const) {
        points.push(c.clone().addScaledVector(x, a).addScaledVector(y, b));
      }
    }
    const glow = lights ? new THREE.BufferGeometry().setFromPoints(points) : null;
    out.set(slot, { solid, glow, size, offset: center.sub(bind[SHELL[slot][0]]!).toArray() });
  }
  if (cursor !== data.length) throw new Error('Unexpected armor data for ' + id);
  cache.set(data, out);
  return out;
}
