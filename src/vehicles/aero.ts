/** Shared skin geometry for live aircraft, parked airframes and detached parts. +Z is forward. */
import * as THREE from 'three';
import type { ModelBuilder } from '../progression/modelkit';
import type { VehicleBuilder } from './drive/textures';

export type SkinBuilder = ModelBuilder | VehicleBuilder;
type Ring = readonly [z: number, width: number, top: number, bottom: number];
type Point = [number, number, number];

/** Superelliptic cross sections allow a round nose to blend into a broad, flat deck.
 * End caps use separate verts so they don't pull the body normals inward. */
export function shell(rings: readonly Ring[], power = 0.78, sides = 24): THREE.BufferGeometry {
  const vertices: number[] = [],
    indices: number[] = [];
  const curve = (x: number) => Math.sign(x) * Math.pow(Math.abs(x), power);
  for (const [z, w, top, bottom] of rings) {
    for (let i = 0; i < sides; i++) {
      const a = (i * Math.PI * 2) / sides;
      vertices.push(w * curve(Math.cos(a)), (top + bottom + (top - bottom) * curve(Math.sin(a))) / 2, z);
    }
  }
  for (let j = 0; j < rings.length - 1; j++) {
    for (let i = 0; i < sides; i++) {
      const a = j * sides + i,
        b = j * sides + ((i + 1) % sides);
      indices.push(a, b, a + sides, b, b + sides, a + sides);
    }
  }
  for (const end of [0, rings.length - 1]) {
    const first = vertices.length / 3;
    vertices.push(...vertices.slice(end * sides * 3, (end + 1) * sides * 3));
    for (let i = 1; i < sides - 1; i++) {
      if (end) indices.push(first, first + i, first + i + 1);
      else indices.push(first, first + i + 1, first + i);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

export function pipe(points: Point[], radius: number, segments = 12): THREE.BufferGeometry {
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p))), segments, radius, 7);
}

type Rib = readonly [span: number, front: number, rear: number, height: number, thickness: number];
type Finish = readonly [skin: string, leading: string, flap: string, tip: string];

/** A tapered airfoil with a rolled leading edge, recessed hinge line and separate paint
 * at the tips. Rotate the whole span about Z for a fin, including its rudder and cap. */
export function foil(b: SkinBuilder, side: number, ribs: readonly Rib[], paint: Finish, cant = 0): void {
  const [skin, edge, flap, tip] = paint;
  const panels = new Map<string, number[]>();
  const profile = [
    [0, 0],
    [0.018, 0.56],
    [0.078, 0.86],
    [0.32, 1],
    [0.737, 0.57],
    [0.75, 0.36],
    [0.763, 0.54],
    [1, 0.08],
  ];
  const sin = Math.sin(cant),
    cos = Math.cos(cant);
  const vertex = ([span, front, rear, height, thickness]: Rib, u: number, v: number): Point => {
    const h = height + thickness * v * 0.5;
    return [side * (span * cos - h * sin), span * sin + h * cos, front + (rear - front) * u];
  };
  function quad(color: string, a: Point, b: Point, c: Point, d: Point, reverse: boolean) {
    let p = panels.get(color);
    if (!p) panels.set(color, (p = []));
    if (reverse) p.push(...a, ...d, ...c, ...a, ...c, ...b);
    else p.push(...a, ...b, ...c, ...a, ...c, ...d);
  }
  // Lay the paired ID flashes directly into the skin, following the curvature on both faces.
  // The line angles toward the tip at the leading edge. No decal planes to flicker at distance.
  const flashes = cant === 0 && ribs.at(-1)![0] > 4.5;
  const stripePanel = ribs.findIndex((r) => r[0] > ribs.at(-1)![0] * 0.7);
  function mix(a: Point, b: Point, f: number): Point {
    return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
  }
  for (let j = 1; j < ribs.length; j++) {
    const a = ribs[j - 1],
      z = ribs[j];
    for (let i = 1; i < profile.length; i++) {
      const [u, v] = profile[i - 1],
        [w, h] = profile[i];
      const color = j === ribs.length - 1 && ribs.length > 2 ? tip : i <= 2 ? edge : i === 7 ? flap : i >= 5 ? '#222c35' : skin;
      for (const sign of [1, -1]) {
        const p = vertex(a, u, v * sign),
          q = vertex(z, u, v * sign),
          r = vertex(z, w, h * sign),
          t = vertex(a, w, h * sign);
        const reverse = side * sign < 0;
        if (flashes && j === stripePanel && i >= 2 && i <= 4) {
          const line = (f: number, u: number) => f - u * 0.26;
          const cuts = [0.57, 0.609, 0.65, 0.764];
          let left = p,
            right = t;
          for (const [n, f] of cuts.entries()) {
            const next = mix(p, q, line(f, u)),
              end = mix(t, r, line(f, w));
            quad([color, edge, skin, flap][n], left, next, end, right, reverse);
            left = next;
            right = end;
          }
          quad(color, left, q, r, right, reverse);
        } else quad(color, p, q, r, t, reverse);
      }
      for (const rib of [a, z]) {
        if (rib !== ribs[0] && rib !== ribs[ribs.length - 1]) continue;
        const p = vertex(rib, u, v),
          q = vertex(rib, w, h),
          r = vertex(rib, w, -h);
        const reverse = (rib === z) === side > 0;
        if (i === 1) {
          // Upper and lower skins share the leading edge.
          const panel = panels.get(color)!;
          if (reverse) panel.push(...p, ...r, ...q);
          else panel.push(...p, ...q, ...r);
        } else quad(color, p, q, r, vertex(rib, u, -v), reverse);
      }
    }
    quad(flap, vertex(a, 1, 0.08), vertex(z, 1, 0.08), vertex(z, 1, -0.08), vertex(a, 1, -0.08), side < 0);
  }
  for (const [color, p] of panels) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    b.solid(g, color);
  }
}

/** A raised gasket and bows following the crown of the glass. */
export function bubble(b: SkinBuilder, rings: Ring[], tint: string, bows: number[], radius = 0.035): void {
  const dark = '#202935';
  b.solid(shell(rings, 1), tint, {}, 'canopy', true);
  for (const i of bows) {
    const [z, w, top, bottom] = rings[i];
    const points: Point[] = [];
    for (let k = 0; k <= 12; k++) {
      const a = (Math.PI * k) / 12;
      points.push([w * Math.cos(a), (top + bottom + (top - bottom) * Math.sin(a)) * 0.5, z]);
    }
    b.solid(pipe(points, radius), dark, {}, 'metal', true);
  }
  for (const s of [-1, 1]) {
    b.solid(
      pipe(
        rings.map(([z, w, t, l]) => [s * w, (t + l) / 2, z]),
        radius * 1.3,
        20,
      ),
      dark,
      {},
      'metal',
      true,
    );
  }
}
