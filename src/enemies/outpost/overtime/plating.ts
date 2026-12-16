import * as THREE from 'three';
import type { ModelBuilder, Placement } from '../../../progression/modelkit';

/** A stamped panel drawn in the XY plane. Keep the mounting surface at z=0. */
export function panel(
  b: ModelBuilder,
  edge: readonly (readonly [number, number])[],
  depth: number,
  bevel: number,
  colour: number,
  placement: Placement = {},
): void {
  const face = new THREE.Shape();
  face.moveTo(...edge[0]!);
  for (let i = 1; i < edge.length; i++) face.lineTo(...edge[i]!);
  face.closePath();
  const geo = new THREE.ExtrudeGeometry(face, {
    depth,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelSegments: 1,
    steps: 1,
  });
  b.solid(geo, colour, placement);
}

/** Tapered, elliptical cross-sections. Each station is [height, half width, half depth, forward offset]. */
export function shell(
  b: ModelBuilder,
  stations: readonly (readonly [number, number, number, number])[],
  colour: number,
  placement: Placement = {},
  sides = 16,
): void {
  const vertices: number[] = [],
    triangles: number[] = [];
  for (const [j, [y, rx, rz, z]] of stations.entries()) {
    for (let i = 0; i < sides; i++) {
      const a = (i + 0.5) * ((Math.PI * 2) / sides);
      vertices.push(rx * Math.sin(a), y, z + rz * Math.cos(a));
      if (j === 0) continue;
      const lo = (j - 1) * sides,
        a0 = lo + i,
        a1 = lo + ((i + 1) % sides);
      triangles.push(a0, a1, a0 + sides, a1, a1 + sides, a0 + sides);
    }
  }
  const top = (stations.length - 1) * sides;
  for (let i = 1; i < sides - 1; i++) triangles.push(0, i + 1, i, top, top + i, top + i + 1);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geo.setIndex(triangles);
  b.solid(geo, colour, placement);
}
