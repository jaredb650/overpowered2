import * as THREE from 'three';
import { PLATE_CRACK, crackFinishEnabled } from './plateStress';
import { DevFlags } from '../core/devflags';
import { characterDetail, lampCeiling } from './material';

/** Same paint grain as the baked suit, in plate space so it follows the bone and instanced props.
 * uv.x is the exposure of a rolled edge to abrasion (zero on plain faces and debris). */
export function plateFinish(shader: THREE.WebGLProgramParametersWithUniforms): void {
  shader.uniforms.tPlateDetail = { value: characterDetail() };
  if (DevFlags.plateWear && DevFlags.armourMarks) {
    shader.fragmentShader = shader.fragmentShader.replace('#include <aomap_fragment>', `#include <aomap_fragment>\n${lampCeiling('3.5')}`);
  }
  const cracks = crackFinishEnabled();
  const varying = cracks ? '\nvarying float vPlateLoad;' : '';
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec4 vPlate;' + varying)
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPlate = vec4(position, uv.x);' + (cracks ? '\nvPlateLoad = max(0.0, -uv.y - 2.0);' : ''));
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying vec4 vPlate;\nuniform sampler2D tPlateDetail;' + varying)
    .replace('#include <color_fragment>', /* glsl */ `
#include <color_fragment>
vec2 plateUV = vPlate.xy + vPlate.z * vec2(0.73, -0.82);
vec4 grain = texture2D(tPlateDetail, plateUV * 2.7);
vec4 mottle = texture2D(tPlateDetail, plateUV * vec2(0.58, 0.32));
float scuff = 1.0 - smoothstep(0.09, 0.36, grain.b);
float wear = smoothstep(0.78, 0.95, grain.a * 0.55 + mottle.r * 0.45 + vPlate.w * 0.39);
diffuseColor.rgb *= 1.0 + (mottle.a - 0.5) * 0.65 + (grain.r - 0.5) * 0.35;
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.25, 0.26, 0.28), wear * 0.63 + scuff * 0.046);
${cracks ? PLATE_CRACK : ''}
`)
    .replace('#include <roughnessmap_fragment>', /* glsl */ `
#include <roughnessmap_fragment>
roughnessFactor += (grain.a - 0.5) * 0.21 + (mottle.r - 0.5) * 0.23 - wear * 0.16;
`)
    .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor += 0.38 * wear;');
}

export function paintedPlate(): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true, metalness: 0.3, roughness: 0.54, side: THREE.DoubleSide,
  });
  material.onBeforeCompile = plateFinish;
  return material;
}
