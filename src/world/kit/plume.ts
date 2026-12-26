/**
 * Smoke, steam and standing flames for a map: soft camera-facing puffs in one instanced draw, however many fires there are.
 * Builders call `plume` in the kit's current frame while they author; the map adds `createPlumes(k)` to its `scenery`.
 */
import * as THREE from 'three';
import { mulberry32 } from '../../core/math';
import type { Kit } from './kit';

export interface PlumeOpts {
  /** Height of the flames at its foot, 0 for none. */
  fire?: number;
  /** Half width of a puff as it leaves, and how far it climbs before it is gone. 0 for no smoke. */
  smoke?: number;
  rise?: number;
  /** 0 is black smoke, 1 is steam at night, more is steam under lamps. */
  pale?: number;
  /** How solid the smoke is at its thickest. */
  cover?: number;
}
type Puff = readonly [x: number, y: number, z: number, flame: number, seed: number, size: number, rise: number, pale: number, cover: number];
const PLUMES = new WeakMap<Kit, Puff[]>();

export function plume(k: Kit, x: number, y: number, z: number, o: PlumeOpts): void {
  let all = PLUMES.get(k);
  if (!all) PLUMES.set(k, all = []);
  const m = k.geo.m, rng = mulberry32(0x5e0 + all.length), at = [0, 4, 8].map(r => m[r]! * x + m[r + 1]! * y + m[r + 2]! * z + m[r + 3]!) as [number, number, number];
  const { fire = 0, smoke = 0, rise = 8, pale = 0 } = o;
  // Steam that lies on a floor covers half the screen from inside it: few puffs, each a little more solid.
  const low = pale > 1, n = low ? 4 : Math.max(10, Math.min(56, Math.ceil(rise / (smoke * 0.42)))), cover = (o.cover ?? 0.5) * (low ? 1.9 : 1);
  // Evenly spaced lives, close enough that each puff overlaps the next: a column, not a string of beads.
  if (smoke > 0) for (let i = 0; i < n; i++) all.push([...at, 0, (i + rng() * 0.6) / n, smoke, rise, pale, cover]);
  if (fire > 0) for (let i = 0; i < 9; i++) all.push([...at, 1, (i + rng() * 0.6) / 9, fire, fire, 0, 1]);
}

/** The steam's curls as a small tiling texture: one read where the smoke's own noise is a dozen hashes. */
function curls(): THREE.DataTexture {
  const N = 64, rng = mulberry32(0x57ea), data = new Uint8Array(N * N);
  const layers = [4, 8, 16].map(cells => ({ cells, v: Array.from({ length: cells * cells }, rng) }));
  for (let i = 0; i < N * N; i++) {
    let w = 0;
    layers.forEach(({ cells, v }, k) => {
      const x = (i % N) / N * cells, y = Math.floor(i / N) / N * cells, xi = Math.floor(x), yi = Math.floor(y);
      const ease = (f: number) => f * f * (3 - 2 * f), fx = ease(x - xi), fy = ease(y - yi);
      const at = (a: number, b: number) => v[(b % cells) * cells + a % cells]!;
      w += [0.6, 0.28, 0.12][k]! * ((at(xi, yi) * (1 - fx) + at(xi + 1, yi) * fx) * (1 - fy) + (at(xi, yi + 1) * (1 - fx) + at(xi + 1, yi + 1) * fx) * fy);
    });
    data[i] = w * 255;
  }
  const map = new THREE.DataTexture(data, N, N, THREE.RedFormat);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.minFilter = map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}

export function createPlumes(k: Kit): { mesh: THREE.Mesh; update: (time: number) => void; dispose: () => void } {
  // Flames are drawn over their own smoke.
  const puffs = [...(PLUMES.get(k) ?? [])].sort((a, b) => a[3] - b[3]);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  geometry.setAttribute('foot', new THREE.InstancedBufferAttribute(Float32Array.from(puffs.flatMap(p => p.slice(0, 4))), 4));
  geometry.setAttribute('kind', new THREE.InstancedBufferAttribute(Float32Array.from(puffs.flatMap(p => p.slice(4, 8))), 4));
  geometry.setAttribute('cover', new THREE.InstancedBufferAttribute(Float32Array.from(puffs.map(p => p[8])), 1));
  geometry.instanceCount = puffs.length;
  const steam = puffs.some(p => p[7] > 1), map = steam ? curls() : null;
  const material = new THREE.ShaderMaterial({
    defines: steam ? { STEAM: '' } : {},
    transparent: true, depthWrite: false,
    // Premultiplied: smoke covers what is behind it, a flame only adds light.
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms: { t: { value: 0 }, curls: { value: map } },
    vertexShader: `
      attribute vec4 foot, kind;
      attribute float cover;
      uniform float t;
      varying vec2 at;
      varying vec4 look;
      varying vec3 ink;
      varying float lift;
      void main(){
        float flame = foot.w, seed = kind.x, size = kind.y, rise = kind.z, pale = kind.w;
        float life = fract(seed + t * mix(1.15 / (4. + rise * .35), 1.05, flame));
        float born = floor(seed + t * mix(1.15 / (4. + rise * .35), 1.05, flame));
        float r = fract(sin((seed + born * .37) * 91.7) * 4375.5), q = fract(r * 57.3);
        vec3 p = foot.xyz;
        vec2 s;
        if(flame > .5){
          p += vec3((r - .5) * size * .5 * (1. - life * .7), size * (.18 + life * .85), (q - .5) * size * .5 * (1. - life * .7));
          p.x -= life * life * size * .3;
          s = size * vec2(.34, .5) * (1. - life * .55);
        } else {
          p.y += life * rise;
          p.x -= pow(life, 1.5) * rise * .42;
          p.xz += vec2(sin(life * 7. + seed * 40.), cos(life * 6. + seed * 23.)) * size * .35 * (.3 + life);
          s = vec2(size * (.8 + 2.9 * life));
        }
        vec4 v = viewMatrix * vec4(p, 1.);
        float d = -v.z, turn = (1. - flame) * (r * 6.28 + life * .9 * (q - .5));
        mat2 spin = mat2(cos(turn), sin(turn), -sin(turn), cos(turn));
        // The rim of a puff of steam is empty.
        float crop = pale > 1. ? .84 : 1.;
        v.xy += spin * position.xy * s * crop;
        gl_Position = projectionMatrix * v;
        at = position.xy * crop;
        // Steam under lamps (over 1) lies on a floor in view: it thins out into it, where a puff would end in a straight cut.
        lift = pale > 1. ? (dot(viewMatrix[1].xyz, v.xyz - viewMatrix[3].xyz) - foot.y) / (size * .7) : 9.;
        float fade = smoothstep(.6, 2.6, d) * smoothstep(0., .1, life) * pow(1. - life, flame > .5 ? .7 : 1.15);
        look = vec4(flame, r * 40. + seed * 9., life, cover * fade);
        // Nothing to see: no pixels.
        if(pale > 1. && look.w < .006) gl_Position = vec4(2., 2., 2., 1.);
        // Smoke takes the night's blue as it thins, and the fire's colour just over it.
        vec3 smoke = mix(vec3(.012, .013, .017), vec3(.15, .19, .28), pale) + vec3(.02, .026, .036) * life;
        smoke = mix(vec3(.095, .125, .19), smoke, exp(-d * .0075));
        // Steam in a lit room (over 1) is as white as its lamps.
        smoke = mix(smoke, vec3(dot(smoke, vec3(.36))) * vec3(.94, 1., 1.02), clamp(pale - 1., 0., 1.) * .85);
        ink = flame > .5 ? mix(vec3(3.4, 1.5, .3), vec3(1.7, .3, .03), smoothstep(.1, .8, life)) : smoke;
      }`,
    fragmentShader: `
      varying vec2 at;
      varying vec4 look;
      varying vec3 ink;
      varying float lift;
      uniform sampler2D curls;
      float h(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 9437.1); }
      float n(vec2 p){ vec2 i = floor(p), f = fract(p); f *= f * (3. - 2. * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + 1.), f.x), f.y); }
      void main(){
        float r = length(at), flame = look.x;
        if(r > 1.) discard;
        vec2 p = at * 1.7 + look.y;
        #ifdef STEAM
        float w = flame < .5 ? texture2D(curls, p * .25).r : n(p) * .6 + n(p * 2.3 + 7.) * .28 + n(p * 5.1) * .12;
        #else
        float w = n(p) * .6 + n(p * 2.3 + 7.) * .28 + n(p * 5.1) * .12;
        #endif
        float a = flame > .5
          ? smoothstep(.32, .75, (1. - length(at * vec2(1. + .6 * (at.y + 1.), 1.))) * .8 + w * .62 - look.z * .22)
          : smoothstep(.0, .62, (1. - r) * 1.15 - (1. - w) * .62);
        a *= look.w * smoothstep(-.05, 1., lift);
        gl_FragColor = vec4(ink * a, flame > .5 ? 0. : a);
      }`,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'plumes';
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  return { mesh, update: time => { material.uniforms.t!.value = time; }, dispose: () => { geometry.dispose(); material.dispose(); map?.dispose(); } };
}
