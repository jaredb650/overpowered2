import * as THREE from 'three';
import { COMMON_VERT, OUTPUT_FRAG } from '../gpu/glsl';
import { InstanceRing } from '../gpu/ring';
import { ORDER, type FxUniforms } from './shared';

// The four offsets tile the pane exactly at rest. A triangle repeats its first corner.
// aP/aV carry centre, birth, velocity and life as in ChipLayer. aR carries spin and release delay.
const VERT = /* glsl */ `
attribute vec4 aP, aV, aR, aA, aB, aC, aD;
varying vec4 vEdge;
varying vec4 vFace;
varying vec4 vRim;
${COMMON_VERT}
void main() {
  float age = uTime - aP.w;
  if (age < 0.0 || age >= aV.w) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  float t = max(0.0, age - aR.w);
  float floorY = aA.w;
  vec3 velocity;
  float moved, rest;
  vec3 centre = ballistic(aP.xyz, aV.xyz, -17.0, floorY, 0.23, 0.6, t, velocity, moved, rest);
  float rate = length(aR.xyz);
  vec3 axis = aR.xyz / max(rate, 0.00001);
  vec3 n = rotateAxis(normalize(cross(aB.xyz - aA.xyz, aC.xyz - aA.xyz)), axis, moved * rate);
  vec2 uv = position.xy;
  vec3 corner = mix(mix(aA.xyz, aB.xyz, uv.x), mix(aD.xyz, aC.xyz, uv.x), uv.y);
  // Fade the big faces out on contact, leaving the smaller chips to skip along the ground.
  float fade = (1.0 - smoothstep(0.56, 1.0, age / aV.w)) * (1.0 - smoothstep(0.0, 0.1, t - moved));
  vec3 world = centre + rotateAxis(corner, axis, moved * rate) * (0.42 + 0.58 * fade);
  world.y = max(floorY + 0.004, world.y);
  vec4 view = viewMatrix * vec4(world, 1.0);
  gl_Position = projectionMatrix * view;

  // Screen-space distance to the perimeter only. Never light the diagonal of a quad.
  vEdge = aB.w > 0.5 ? vec4(uv.y, 1.0 - uv.x, uv.x - uv.y, 1.0) : vec4(uv, 1.0 - uv);
  vec3 eye = normalize(centre - cameraPosition);
  float grazing = pow(1.0 - abs(dot(eye, n)), 3.0);
  float sky = reflect(eye, n).y;
  float glint = exp(-abs(sky - 0.47) * 32.0);
  float light = smoothstep(-0.2, 0.55, sky);
  float snap = exp(-abs(age - aR.w) * 38.0);
  float tint = aC.w;
  vec3 col = mix(vec3(0.035, 0.095, 0.12), vec3(0.43, 0.7, 0.86), light);
  col += vec3(0.84, 0.97, 1.0) * (glint * 1.35 + grazing * 0.43);
  vFace = vec4(applyFog(col, -view.z), (0.18 + 0.12 * light + 0.36 * grazing + 0.34 * glint) * fade);
  vec3 edge = vec3(0.54, 0.88, 1.0) * (0.42 + tint * 0.46 + glint + snap * 0.64);
  vRim = vec4(applyFog(edge, -view.z), (0.29 + 0.43 * tint + 0.28 * snap) * fade);
}
`;

const FRAG = /* glsl */ `
varying vec4 vEdge;
varying vec4 vFace;
varying vec4 vRim;
void main() {
  vec4 dist = vEdge / max(fwidth(vEdge), vec4(0.00001));
  float edge = min(min(dist.x, dist.y), min(dist.z, dist.w));
  gl_FragColor = mix(vRim, vFace, smoothstep(0.0, 1.05, edge));
  ${OUTPUT_FRAG}
}
`;

export class GlassLayer {
  readonly ring: InstanceRing;

  constructor(scene: THREE.Scene, uniforms: FxUniforms) {
    const base = new THREE.BufferGeometry();
    base.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0,  1, 0, 0,  1, 1, 0,  0, 1, 0], 3));
    base.setIndex([0, 1, 2, 0, 2, 3]);
    const ring = this.ring = new InstanceRing(base, 1024, ['aP', 'aV', 'aR', 'aA', 'aB', 'aC', 'aD']);
    const material = new THREE.ShaderMaterial({
      uniforms: { ...uniforms }, vertexShader: VERT, fragmentShader: FRAG,
      transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true,
    });
    const mesh = ring.object = new THREE.Mesh(ring.geometry, material);
    mesh.name = 'fx.glass';
    mesh.renderOrder = ORDER.chips;
    mesh.frustumCulled = mesh.visible = mesh.matrixAutoUpdate = false;
    scene.add(mesh);
  }

  add(birth: number, life: number, floor: number, delay: number, centre: THREE.Vector3, velocity: THREE.Vector3,
    spin: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3): void {
    const data = this.ring.data;
    const i = this.ring.alloc(birth + life);
    centre.toArray(data, i);
    data[i + 3] = birth;
    velocity.toArray(data, i + 4);
    data[i + 7] = life;
    spin.toArray(data, i + 8);
    data[i + 11] = delay;
    a.toArray(data, i + 12);
    data[i + 15] = floor;
    b.toArray(data, i + 16);
    data[i + 19] = a === d ? 1 : 0;
    c.toArray(data, i + 20);
    data[i + 23] = Math.random();
    d.toArray(data, i + 24);
  }
}
