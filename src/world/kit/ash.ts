/** Ash coming down and embers going up, in a box that travels with the camera: one draw call however far the player walks. */
import * as THREE from 'three';
import { mulberry32 } from '../../core/math';

const BOX = new THREE.Vector3(44, 20, 44);

export function createAsh(flakes: number, embers: number): { points: THREE.Points; update: (time: number) => void; dispose: () => void } {
  const n = flakes + embers, rng = mulberry32(0xa5a5);
  const at = new Float32Array(n * 3), kind = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    at.set([rng() * BOX.x, rng() * BOX.y, rng() * BOX.z], i * 3);
    kind.set([i < flakes ? 0 : 1, rng()], i * 2);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(at, 3));
  geometry.setAttribute('kind', new THREE.BufferAttribute(kind, 2));
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    // Premultiplied: ash covers what is behind it, an ember only adds light.
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms: { t: { value: 0 }, box: { value: BOX } },
    vertexShader: `
      attribute vec2 kind;
      uniform float t;
      uniform vec3 box;
      varying vec4 ink;
      void main(){
        float e = kind.x, s = kind.y;
        vec3 p = position + vec3(-1.1 - s*.7, mix(-.45 - s*.35, .9 + s*1.3, e), .4) * t;
        p.x += sin(t*(.6+s) + s*40.)*(.35+.4*e);
        p.z += cos(t*(.5+s*.8) + s*70.)*(.35+.3*e);
        vec3 half_ = box*.5;
        p = mod(p - cameraPosition + half_, box) - half_;
        float d = length(p);
        float fade = smoothstep(1.2, 3., d) * (1. - smoothstep(.36, .49, max(abs(p.x)/box.x, max(abs(p.y)/box.y, abs(p.z)/box.z))));
        vec4 v = viewMatrix * vec4(p + cameraPosition, 1.);
        gl_Position = projectionMatrix * v;
        gl_PointSize = clamp(projectionMatrix[1][1] * mix(34., 24., e) * (.6 + s*.8) / max(.1, -v.z), 1., 14.);
        ink = e > .5 ? vec4(vec3(2.6, .8, .16) * fade * (.45 + s*.55), 0.) : vec4(vec3(.2, .22, .26), 1.) * fade * .42;
      }`,
    fragmentShader: `
      varying vec4 ink;
      void main(){
        float r = length(gl_PointCoord - .5) * 2.;
        gl_FragColor = ink * (1. - smoothstep(.45, 1., r));
      }`,
  });
  const points = new THREE.Points(geometry, material);
  points.name = 'ash';
  points.frustumCulled = false;
  return { points, update: time => { material.uniforms.t!.value = time; }, dispose: () => { geometry.dispose(); material.dispose(); } };
}
