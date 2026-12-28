/**
 * What a cloaked man looks like: hardly anything. His body is drawn as a thin bend of light at its edges, fainter still when he does not
 * move, and what he carries is not drawn at all. He throws no shadow. Off, everything goes back exactly as it was.
 */
import * as THREE from 'three';
import type { CharacterInstance } from '../../core/contracts';

const VERTEX = /* glsl */`
#include <common>
#include <skinning_pars_vertex>
varying vec3 vN; varying vec3 vV; varying vec3 vW;
void main() {
  #include <beginnormal_vertex>
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <defaultnormal_vertex>
  #include <begin_vertex>
  #include <skinning_vertex>
  #include <project_vertex>
  vN = normalize(transformedNormal);
  vV = normalize(-mvPosition.xyz);
  vW = (modelMatrix * vec4(transformed, 1.0)).xyz;
}`;
const FRAGMENT = /* glsl */`
uniform float time; uniform float strength;
varying vec3 vN; varying vec3 vV; varying vec3 vW;
void main() {
  float rim = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.2);
  float ripple = 0.5 + 0.5 * sin(vW.y * 34.0 + sin(vW.x * 9.0 + time * 2.1) * 2.0 - time * 6.0);
  float a = strength * (0.05 + rim * (0.42 + 0.3 * ripple));
  gl_FragColor = vec4(vec3(0.62, 0.78, 0.9) * (0.55 + 0.6 * ripple), a);
}`;

const time = { value: 0 };
const make = (strength: number): THREE.ShaderMaterial => new THREE.ShaderMaterial({
  vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms: { time, strength: { value: strength } }, transparent: true, depthWrite: false,
});
let moving: THREE.ShaderMaterial | null = null;
let still: THREE.ShaderMaterial | null = null;
export const cloakMaterial = (isStill: boolean): THREE.Material => (isStill ? (still ??= make(0.15)) : (moving ??= make(0.62)));
/** Once a frame, from whoever runs the cloaks. */
export function cloakClock(seconds: number): void {
  time.value = seconds;
}

/** What was drawn before the cloak went up, by body: his shadow, and what hung on him. */
const under = new WeakMap<object, { shadow: boolean; hidden: THREE.Object3D[] }>();

/** The body's own mesh in the cloak (`Character.cloak`), and everything he wears and carries out of the picture. */
export function putCloak(char: CharacterInstance, on: boolean, isStill = false): void {
  const body = char as CharacterInstance & { cloak?: THREE.Material | null };
  const was = under.get(char);
  if (on) {
    body.cloak = cloakMaterial(isStill);
    if (was) return;
    const hidden: THREE.Object3D[] = [];
    char.root.traverse(o => {
      const m = o as THREE.Mesh;
      if ((!m.isMesh && !(o as THREE.Sprite).isSprite) || m === char.mesh || !o.visible) return;
      hidden.push(o);
      o.visible = false;
    });
    under.set(char, { shadow: char.mesh.castShadow, hidden });
    char.mesh.castShadow = false;
  } else {
    body.cloak = null;
    if (!was) return;
    for (const o of was.hidden) o.visible = true;
    char.mesh.castShadow = was.shadow;
    under.delete(char);
  }
}
export const isCloaked = (char: CharacterInstance): boolean => under.has(char);
