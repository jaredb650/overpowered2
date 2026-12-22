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
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', `totalEmissiveRadiance = vColor.rgb * vColor.rgb * ${FULL.toFixed(1)};`)
      // Fluid is wet; coals are not.
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nif (vColor.r > vColor.b * 2.) roughnessFactor = .95;');
  };
  m.customProgramCacheKey = () => 'kit-glow';
  return materials.patch(m);
}

interface Film { p: number[]; n: number[]; c: number[]; pool: number[] }
const FILMS = new WeakMap<Kit, Film>();

/** A flat convex patch of film in the kit's current frame, wound to face the way it is seen from. Corners are [x, y, z, cover]. */
export function film(k: Kit, rgb: readonly [number, number, number], corners: readonly (readonly [number, number, number, number])[], blood = false): void {
  // A strip has no size of its own; the sign alone says it is blood.
  sheet(k, rgb, corners, corners.map(() => [0, 0, 0, blood ? -0.001 : 0.001]));
}

/** How far past `r` a pool's quad reaches: the outline's own lobes, and for blood what it threw. */
const REACH = 1.25, THROW = 1.85;

/**
 * A pool on a floor as one quad: the shader draws its outline, so it can be as fine as the light on it. `r` is its half width,
 * `stretch` how much longer it is along local X after `yaw`. Blood drawn out past 1.5 is a smear: heavy where it began, combed
 * out along +X.
 */
export function pool(k: Kit, rgb: readonly [number, number, number], x: number, y: number, z: number, r: number, stretch: number, yaw: number, seed: number, blood: boolean): void {
  const c = Math.cos(yaw), s = Math.sin(yaw), over = blood ? THROW : REACH;
  // Drops fly a set way, however long the smear is.
  const hu = r * (stretch + over - 1), hv = r * over;
  const uv = [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([a, b]) => [a! * hu, b! * hv] as const);
  const packed = Math.floor(seed * 200) + Math.min(0.99, stretch / 8);
  sheet(k, rgb, uv.map(([u, v]) => [x + u * c + v * s, y, z - u * s + v * c, 1] as const), uv.map(([u, v]) => [u, v, packed, blood ? -r : r]));
}

function sheet(k: Kit, rgb: readonly [number, number, number], corners: readonly (readonly [number, number, number, number])[], pools: readonly (readonly number[])[]): void {
  let f = FILMS.get(k);
  if (!f) FILMS.set(k, f = { p: [], n: [], c: [], pool: [] });
  const m = k.geo.m, at = corners.map(([x, y, z]) => [0, 4, 8].map(r => m[r]! * x + m[r + 1]! * y + m[r + 2]! * z + m[r + 3]!));
  const [a, b, c] = at as [number[], number[], number[]];
  const u = b.map((v, i) => v - a[i]!), w = c.map((v, i) => v - a[i]!);
  const n = [u[1]! * w[2]! - u[2]! * w[1]!, u[2]! * w[0]! - u[0]! * w[2]!, u[0]! * w[1]! - u[1]! * w[0]!], l = Math.hypot(...n) || 1;
  for (let i = 1; i + 1 < at.length; i++) for (const q of [0, i, i + 1]) {
    f.p.push(...at[q]!);
    f.n.push(n[0]! / l, n[1]! / l, n[2]! / l);
    f.c.push(rgb[0] * 255, rgb[1] * 255, rgb[2] * 255, corners[q]![3] * 255);
    f.pool.push(...pools[q]!);
  }
}

const FILM_PARS = /* glsl */ `
varying vec3 vFilm;
varying vec2 vPool;
flat varying vec2 vPoolOf;
float filmHash(vec3 p){ return fract(sin(dot(p, vec3(41.3, 289.1, 113.7))) * 9437.1); }
float filmNoise(vec3 p){ vec3 i = floor(p), f = fract(p); f *= f * (3. - 2. * f);
  return mix(mix(mix(filmHash(i), filmHash(i + vec3(1, 0, 0)), f.x), mix(filmHash(i + vec3(0, 1, 0)), filmHash(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(filmHash(i + vec3(0, 0, 1)), filmHash(i + vec3(1, 0, 1)), f.x), mix(filmHash(i + vec3(0, 1, 1)), filmHash(i + 1.), f.x), f.y), f.z); }
// Drops thrown clear of a pool: one to a cell of the floor at most, drawn out along the way it flew. Metres inside its edge.
float filmDrops(vec2 p, vec2 from, float cell, float keep, float seed){
  vec2 id = floor(p / cell);
  vec3 h = vec3(filmHash(vec3(id, seed)), filmHash(vec3(id, seed + 7.)), filmHash(vec3(id, seed + 13.)));
  if (h.x > keep) return -1.;
  vec2 o = (id + .3 + .4 * h.yz) * cell, d = p - o, way = normalize(o - from + 1e-4);
  float size = cell * (.04 + .22 * h.y * h.y * h.y);
  return size - length(vec2(dot(d, way) * .5, dot(d, vec2(-way.y, way.x))));
}`;

/** Sets the film's cover, and for blood `filmDeep` (how thick it lies) and `filmRise` (its height, for the light on its lip). */
const FILM_MAIN = /* glsl */ `
bool filmBlood = vPoolOf.y < 0.;
float filmSize = abs(vPoolOf.y), filmDeep = .35, filmRise = 0.;
float filmWorn = filmNoise(vFilm * 2.3) * .55 + filmNoise(vFilm * 7.1) * .3 + filmNoise(vFilm * 23.) * .15;
float filmFar = length(vViewPosition);
float filmCover = smoothstep(.0, .5, vColor.a - filmWorn * .62);
if (filmSize > .01) {
  float seed = floor(vPoolOf.x), drawn = fract(vPoolOf.x) * 8.;
  vec2 q = vPool / (filmSize * vec2(drawn, 1.));
  float a = atan(q.y, q.x), out_ = length(q), smear = filmBlood ? smoothstep(1.45, 1.9, drawn) : 0.;
  // Fibres along the way it was dragged, fine across and long along.
  float comb = filmNoise(vec3(vPool.x * 1.1, vPool.y * 21., seed)) * .6 + filmNoise(vec3(vPool.x * 2.3, vPool.y * 55., seed + 3.)) * .4;
  float edge = .72 * (1. + .2 * sin(2. * a + seed) + .16 * sin(3. * a + seed * 1.7) + .1 * sin(5. * a + seed * 2.9));
  if (filmBlood) {
    edge += (filmNoise(vFilm * 5.) - .5) * .34 + (filmNoise(vFilm * 19.) - .5) * .1;
    edge += smear * (q.x > 0. ? (comb - .56) * 1.5 * q.x : -.06);
    float inside = (edge - out_) * filmSize;
    float aa = max(fwidth(inside), .0015);
    float body = smoothstep(-aa, aa, inside);
    float deep = smoothstep(0., .05 + filmSize * .2, inside) * (1. - smear * smoothstep(-.3, .75, q.x) * (1.1 - comb));
    // The thin skirt breaks up where the floor stands through it.
    body *= mix(smoothstep(.34, .5, filmNoise(vFilm * 27.) * .6 + filmNoise(vFilm * 61.) * .4 + deep * 1.6), 1., smoothstep(8., 22., filmFar) * .7);
    filmDeep = deep; filmCover = body * mix(.74, .98, deep);
    filmRise = body * (.006 * smoothstep(0., .035, inside) + .0035 * filmNoise(vFilm * 4.3) * deep);
    if (inside < 0.) {
      float past = (out_ - edge) * filmSize;
      vec2 from = vec2(clamp(vPool.x, -1., 1.) * filmSize * (drawn - 1.) * .5, 0.);
      float keep = .75 * (1. - smoothstep(.0, 1.05 * min(filmSize, .9), past));
      float drop = max(filmDrops(vPool, from, .19, keep, seed), filmDrops(vPool + 3.1, from + 3.1, .085, keep * .8, seed + 31.));
      float da = max(fwidth(drop), .001);
      float hit = da < .02 ? smoothstep(-da, da, drop) : 0.;
      if (hit > filmCover) { filmCover = hit * .93; filmDeep = smoothstep(0., .02, drop) * .8; filmRise = .004 * smoothstep(0., .012, drop); }
    }
  } else {
    edge = mix(.72, edge, .5) + (filmNoise(vFilm * 1.7) - .5) * .5 + (filmNoise(vFilm * 6.) - .5) * .2;
    filmCover *= .78 * smoothstep(-.02, .42, edge * 1.35 - out_);
  }
}
diffuseColor.a = filmCover * (1. - smoothstep(28., 72., filmFar));
if (diffuseColor.a < .006) discard;
if (filmBlood) diffuseColor.rgb = vec3(1.); else diffuseColor.rgb *= .55 + .8 * filmWorn;`;

/** The slope of a wet lip, from the height field across neighbouring pixels. Gone by the distance where that would crawl. */
const FILM_NORMAL = /* glsl */ `
if (filmBlood) {
  vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition), r1 = cross(sy, normal), r2 = cross(normal, sx);
  float det = dot(sx, r1);
  vec3 grad = sign(det) * (dFdx(filmRise) * r1 + dFdy(filmRise) * r2) * (1. - smoothstep(6., 16., filmFar));
  normal = normalize(abs(det) * normal - grad);
}`;

/** As the game's own blood takes light (render/decalShader.glsl.ts): brightness from the lamp, hue its own, never pink under a hard one. */
const FILM_LIGHT = /* glsl */ `
#include <lights_fragment_end>
if (filmBlood) {
  float lit = dot(reflectedLight.directDiffuse + reflectedLight.indirectDiffuse, vec3(.2126, .7152, .0722));
  reflectedLight.directDiffuse = vec3(0.);
  reflectedLight.indirectDiffuse = mix(vec3(.09, .0006, .0016), vec3(.024, 0., .0004), filmDeep) * (lit * 2. / (1. + lit * .9));
  reflectedLight.indirectSpecular *= .1;
  // A glint on the deep part, next to none on the thin skirt: a low lamp turns that white from end to end.
  reflectedLight.directSpecular *= mix(.05, 1., filmDeep * filmDeep) / (1. + reflectedLight.directSpecular * 1.3 + lit * .3);
  // The room thrown back in small glints, red with a white heart: broad pale ones read as milk, flat ones as chips. They hang on the mirrored view, so they slide over the
  // pool as the player walks, and go before they are finer than a pixel.
  vec3 back = inverseTransformDirection(reflect(-geometryViewDir, normal), viewMatrix);
  float room = filmNoise(back * vec3(14., 6., 14.) + vFilm * 6.) * .6 + filmNoise(back * vec3(30., 12., 30.) + vFilm * vec3(31., 31., 13.)) * .4;
  room = smoothstep(.6, .9, room);
  float graze = pow(1. - clamp(dot(geometryViewDir, normal), 0., 1.), 3.);
  reflectedLight.directSpecular += mix(vec3(.34, .008, .014), vec3(.95, .8, .82), room * room * room) * room * filmDeep * (1. - smoothstep(5., 14., filmFar)) * (.12 + .7 * graze) * lit / (1. + lit);
} else {
  // Oil and soot are the dark on a floor: a full sheen at a low angle turns them to pale smoke.
  reflectedLight.indirectSpecular *= .35;
  reflectedLight.directSpecular *= .2;
}`;

/** The map's film as one mesh. It takes the lamps like any wet surface, and its edges fade out. The caller owns both parts. */
export function filmMesh(k: Kit, materials: MaterialLibrary): THREE.Mesh {
  const f = FILMS.get(k) ?? { p: [], n: [], c: [], pool: [] }, g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(f.p, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(f.n, 3));
  g.setAttribute('color', new THREE.BufferAttribute(Uint8Array.from(f.c), 4, true));
  g.setAttribute('aPool', new THREE.Float32BufferAttribute(f.pool, 4));
  const m = new THREE.MeshStandardMaterial({
    name: 'kit:film', roughness: 0.6, metalness: 0, vertexColors: true, transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  // Broken up in world space (the mesh sits at the origin): worn through in places, wetter in others. An even film reads as
  // paint, and one as smooth as real liquid throws a lamp back as a white sheet. It is drawn after the haze, so it has to thin
  // out with distance itself.
  m.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aPool;\nvarying vec3 vFilm;\nvarying vec2 vPool;\nflat varying vec2 vPoolOf;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFilm = position; vPool = aPool.xy; vPoolOf = aPool.zw;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FILM_PARS}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${FILM_MAIN}`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = filmBlood ? mix(.4, .16, filmDeep) : mix(.9, .5, filmWorn);')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${FILM_NORMAL}`)
      .replace('#include <lights_fragment_end>', FILM_LIGHT);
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
