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
  /** 0 is black smoke, 1 is steam. */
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
  const { fire = 0, smoke = 0, rise = 8, pale = 0, cover = 0.5 } = o, n = Math.max(10, Math.min(56, Math.ceil(rise / (smoke * 0.42))));
  // Evenly spaced lives, close enough that each puff overlaps the next: a column, not a string of beads.
  if (smoke > 0) for (let i = 0; i < n; i++) all.push([...at, 0, (i + rng() * 0.6) / n, smoke, rise, pale, cover]);
  if (fire > 0) for (let i = 0; i < 9; i++) all.push([...at, 1, (i + rng() * 0.6) / 9, fire, fire, 0, 1]);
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
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    // Premultiplied: smoke covers what is behind it, a flame only adds light.
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms: { t: { value: 0 } },
    vertexShader: `
      attribute vec4 foot, kind;
      attribute float cover;
      uniform float t;
      varying vec2 at;
      varying vec4 look;
      varying vec3 ink;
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
        v.xy += spin * position.xy * s;
        gl_Position = projectionMatrix * v;
        at = position.xy;
        float fade = smoothstep(.6, 2.6, d) * smoothstep(0., .1, life) * pow(1. - life, flame > .5 ? .7 : 1.15);
        look = vec4(flame, r * 40. + seed * 9., life, cover * fade);
        // Smoke takes the night's blue as it thins, and the fire's colour just over it.
        vec3 smoke = mix(vec3(.012, .013, .017), vec3(.15, .19, .28), pale) + vec3(.02, .026, .036) * life;
        smoke = mix(vec3(.095, .125, .19), smoke, exp(-d * .0075));
        ink = flame > .5 ? mix(vec3(3.4, 1.5, .3), vec3(1.7, .3, .03), smoothstep(.1, .8, life)) : smoke;
      }`,
    fragmentShader: `
      varying vec2 at;
      varying vec4 look;
      varying vec3 ink;
      float h(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 9437.1); }
      float n(vec2 p){ vec2 i = floor(p), f = fract(p); f *= f * (3. - 2. * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + 1.), f.x), f.y); }
      void main(){
        float r = length(at), flame = look.x;
        if(r > 1.) discard;
        vec2 p = at * 1.7 + look.y;
        float w = n(p) * .6 + n(p * 2.3 + 7.) * .28 + n(p * 5.1) * .12;
        float a = flame > .5
          ? smoothstep(.32, .75, (1. - length(at * vec2(1. + .6 * (at.y + 1.), 1.))) * .8 + w * .62 - look.z * .22)
          : smoothstep(.0, .62, (1. - r) * 1.15 - (1. - w) * .62);
        a *= look.w;
        gl_FragColor = vec4(ink * a, flame > .5 ? 0. : a);
      }`,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'plumes';
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  return { mesh, update: time => { material.uniforms.t!.value = time; }, dispose: () => { geometry.dispose(); material.dispose(); } };
}
