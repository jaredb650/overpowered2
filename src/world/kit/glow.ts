/**
 * Two layers the shared world materials have no room for. `glow`: light with a strength per vertex (the shared emissives
 * ignore vertex tint), for fluid that is bright low down and dim at the top, coals and a cooling pour. `film`: wet dirt with a
 * soft edge, for blood, grease and runs down a wall. Whatever a kit writes in each becomes one mesh and one draw call, which
 * the map adds to its `scenery`.
 */
import * as THREE from 'three';
import type { MaterialLibrary } from '../../core/contracts';
import { type Bucket, Geo } from './geo';
import type { Kit } from './kit';

/** Radiance of a vertex at full. The shared emissives run at 9 to 12, a surface that only reads as lit at under 0.5. */
const FULL = 4;
/** Eight bits a channel, squared in the shader: that puts the steps where the eye needs them, near black. */
const level = (v: number): number => Math.sqrt(Math.min(1, v / FULL));

const GLOWS = new WeakMap<Kit, Geo>();

/** The kit's glowing geometry in its current frame, with its radiance set. Call it again after every push or pop. */
export function glow(k: Kit, r: number, g = r, b = r): Geo {
  let out = GLOWS.get(k);
  if (!out) GLOWS.set(k, out = new Geo());
  out.m = k.geo.m;
  return out.use('screen').tint(level(r), level(g), level(b));
}

export const glowBuckets = (k: Kit): Bucket[] => [...(GLOWS.get(k)?.buckets.values() ?? [])];

/** Buckets as one geometry. `recolour` may rewrite a vertex's colour: 0 to 255 a channel, on the glow's own scale. */
export function merged(buckets: readonly Bucket[], recolour?: (b: Bucket, vertex: number) => readonly [number, number, number] | null): THREE.BufferGeometry {
  const nv = buckets.reduce((n, b) => n + b.nv, 0), ni = buckets.reduce((n, b) => n + b.ni, 0);
  const p = new Float32Array(nv * 3), n = new Float32Array(nv * 3), c = new Uint8Array(nv * 4), idx = new Uint32Array(ni);
  let v = 0, i = 0;
  for (const b of buckets) {
    p.set(b.p.subarray(0, b.nv * 3), v * 3);
    n.set(b.n.subarray(0, b.nv * 3), v * 3);
    c.set(b.c.subarray(0, b.nv * 4), v * 4);
    if (recolour) for (let q = 0; q < b.nv; q++) { const to = recolour(b, q); if (to) c.set(to, (v + q) * 4); }
    for (let q = 0; q < b.ni; q++) idx[i + q] = b.idx[q]! + v;
    v += b.nv; i += b.ni;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(p, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(n, 3));
  g.setAttribute('color', new THREE.BufferAttribute(c, 4, true));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeBoundingSphere();
  return g;
}

/** Black and wet under its glow, lit and fogged like the rest of the map. The caller owns it. */
export function glowMaterial(materials: MaterialLibrary): THREE.Material {
  const m = new THREE.MeshStandardMaterial({ name: 'kit:glow', color: 0x0a0a0a, roughness: 0.16, metalness: 0, vertexColors: true });
  m.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', `totalEmissiveRadiance = vColor.rgb * vColor.rgb * ${FULL.toFixed(1)};`);
  };
  m.customProgramCacheKey = () => 'kit-glow';
  return materials.patch(m);
}

interface Film { p: number[]; n: number[]; c: number[] }
const FILMS = new WeakMap<Kit, Film>();

/** A flat convex patch of film in the kit's current frame, wound to face the way it is seen from. Corners are [x, y, z, cover]. */
export function film(k: Kit, rgb: readonly [number, number, number], corners: readonly (readonly [number, number, number, number])[]): void {
  let f = FILMS.get(k);
  if (!f) FILMS.set(k, f = { p: [], n: [], c: [] });
  const m = k.geo.m, at = corners.map(([x, y, z]) => [0, 4, 8].map(r => m[r]! * x + m[r + 1]! * y + m[r + 2]! * z + m[r + 3]!));
  const [a, b, c] = at as [number[], number[], number[]];
  const u = b.map((v, i) => v - a[i]!), w = c.map((v, i) => v - a[i]!);
  const n = [u[1]! * w[2]! - u[2]! * w[1]!, u[2]! * w[0]! - u[0]! * w[2]!, u[0]! * w[1]! - u[1]! * w[0]!], l = Math.hypot(...n) || 1;
  for (let i = 1; i + 1 < at.length; i++) for (const q of [0, i, i + 1]) {
    f.p.push(...at[q]!);
    f.n.push(n[0]! / l, n[1]! / l, n[2]! / l);
    f.c.push(rgb[0] * 255, rgb[1] * 255, rgb[2] * 255, corners[q]![3] * 255);
  }
}

/** The map's film as one mesh. It takes the lamps like any wet surface, and its edges fade out. The caller owns both parts. */
export function filmMesh(k: Kit, materials: MaterialLibrary): THREE.Mesh {
  const f = FILMS.get(k) ?? { p: [], n: [], c: [] }, g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(f.p, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(f.n, 3));
  g.setAttribute('color', new THREE.BufferAttribute(Uint8Array.from(f.c), 4, true));
  const m = new THREE.MeshStandardMaterial({
    name: 'kit:film', roughness: 0.6, metalness: 0, vertexColors: true, transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  // Broken up in world space (the mesh sits at the origin): worn through in places, wetter in others. An even film reads as
  // paint, and one as smooth as real liquid throws a lamp back as a white sheet. It is drawn after the haze, so it has to thin
  // out with distance itself.
  m.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vFilm;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvFilm = position;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vFilm;
      float filmHash(vec3 p){ return fract(sin(dot(p, vec3(41.3, 289.1, 113.7))) * 9437.1); }
      float filmNoise(vec3 p){ vec3 i = floor(p), f = fract(p); f *= f * (3. - 2. * f);
        return mix(mix(mix(filmHash(i), filmHash(i + vec3(1, 0, 0)), f.x), mix(filmHash(i + vec3(0, 1, 0)), filmHash(i + vec3(1, 1, 0)), f.x), f.y),
          mix(mix(filmHash(i + vec3(0, 0, 1)), filmHash(i + vec3(1, 0, 1)), f.x), mix(filmHash(i + vec3(0, 1, 1)), filmHash(i + 1.), f.x), f.y), f.z); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      float filmWorn = filmNoise(vFilm * 2.3) * .55 + filmNoise(vFilm * 7.1) * .3 + filmNoise(vFilm * 23.) * .15;
      diffuseColor.a *= smoothstep(.0, .5, vColor.a - filmWorn * .62) * (1. - smoothstep(28., 72., length(vViewPosition)));
      diffuseColor.rgb *= .55 + .8 * filmWorn;`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(.9, .5, filmWorn);');
  };
  m.customProgramCacheKey = () => 'kit-film';
  const mesh = new THREE.Mesh(g, materials.patch(m));
  mesh.name = 'film';
  return mesh;
}

export function glowMesh(k: Kit, material: THREE.Material): THREE.Mesh {
  const mesh = new THREE.Mesh(merged(glowBuckets(k)), material);
  mesh.name = 'glow';
  return mesh;
}
