/** Detail on the existing instanced fragments. The buffers also supply the
 * physics box, so keep each of their six extrema exactly where it was. */
import * as THREE from 'three';
import { smoothstep } from '../core/math';

function refit(g: THREE.BufferGeometry, original: THREE.Box3): void {
  const p = g.getAttribute('position');
  const v = new THREE.Vector3(), size = original.getSize(new THREE.Vector3());
  g.computeBoundingBox();
  for (let i = 0; i < p.count; i++) {
    g.boundingBox!.getParameter(v.fromBufferAttribute(p, i), v);
    v.multiply(size).add(original.min);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  g.computeBoundingBox();
  if (g.boundingSphere) g.computeBoundingSphere();
}

/** Distance from the centre of a bundle and how far each strand pulls out
 * of the torn face. Adjacent long strands form lips, short ones are clefts. */
const strands = [
  [0.97, 0.71], [0.87, 0.86], [0.47, 0.44], [1.16, 1.24], [0.92, 0.95],
  [0.53, 0.45], [0.96, 0.66], [0.89, 0.57], [1.19, 0.94], [0.70, 0.53],
  [1.22, 0.98], [1.13, 1.11], [0.57, 0.44], [0.68, 0.63], [0.74, 0.73],
] as const;

/** Reuse the old 92 vertices and 180 triangles. Six sections curl into the
 * opening, with a dark inset on either end. The coil runs along local Z. */
export function tearFragment(g: THREE.BufferGeometry): void {
  g.computeBoundingBox();
  const original = g.boundingBox!.clone();
  const pos = g.getAttribute('position'), color = g.getAttribute('color'), indices = g.getIndex()!;
  const n = strands.length, back = n * 6, front = back + 1;
  if (pos.count !== front + 1 || indices.count !== n * 36) return; // Keep the source mesh if its topology changes.
  const dark = new THREE.Color(0x3b040c), raw = new THREE.Color(0xb3323c), seam = new THREE.Color(0xd88072);
  const c = new THREE.Color();
  let index = 0;
  const tri = (a: number, b: number, d: number) => {
    indices.array[index++] = a;
    indices.array[index++] = b;
    indices.array[index++] = d;
  };
  for (let j = 0; j < n; j++) {
    const [width, reach] = strands[j]!;
    const a = j * 2 * Math.PI / n;
    const ridge = smoothstep(0.5, 1.12, width);
    const section = (row: number, radius: number, z: number, value: number) => {
      const i = row * n + j;
      // The thicker belly bends away from the free end.
      const angle = a + 0.24 * z;
      pos.setXYZ(i, radius * Math.cos(angle) + 0.22 * z, radius * Math.sin(angle) + 0.25 * z * z, z);
      c.copy(dark).lerp(raw, value);
      if (j === 4 || j === 10) c.lerp(seam, row === 4 ? 0.66 : row === 3 ? 0.31 : 0.04);
      color.setXYZ(i, c.r, c.g, c.b);
      const k = row * n + (j + 1) % n;
      if (row === 0) tri(back, k, i);
      else {
        tri(i - n, k - n, i);
        tri(i, k - n, k);
      }
      if (row === 5) tri(front, i, k);
    };
    section(0, 0.38 + width * 0.31, -0.85 - 0.16 * Math.sin(3 * a), 0.32 + 0.37 * ridge);
    section(1, 0.64 + width * 0.38, -0.58, 0.19 + 0.56 * ridge);
    section(2, 0.26 + width * 0.75, -0.16, 0.07 + 0.47 * ridge);
    section(3, 0.18 + width * 0.62, 0.19, 0.05 + 0.62 * ridge);
    section(4, width * 0.79, reach, 0.10 + 0.86 * ridge);
    section(5, width * 0.47, reach * 0.81, 0.05 + 0.15 * ridge);
  }
  pos.setXYZ(back, -0.15, 0.14, -0.61);
  pos.setXYZ(front, 0.09, 0.04, 0.24);
  for (const i of [back, front]) color.setXYZ(i, dark.r, dark.g, dark.b);
  refit(g, original);
}

/** Break up the straight outer edge, especially when several shards leave
 * together facing the same way. Warp both walls and the rim as one. */
export function bendShard(g: THREE.BufferGeometry): void {
  const original = g.boundingBox!.clone();
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const end = smoothstep(0.53, 1.26, Math.abs(y));
    p.setXYZ(i, x * (1 - 0.27 * end) + 0.13 * y * y + 0.08 * y, y, z + 0.04 * Math.sin(3.6 * y));
  }
  refit(g, original);
}

/** Streaks follow the length of the piece. Give each slot its own pattern
 * and filter the fine fibres out as they approach a pixel in width. */
export function fragmentSurface(material: THREE.MeshPhysicalMaterial, bone: boolean): void {
  const prior = material.onBeforeCompile;
  material.roughness = bone ? 0.53 : 0.42;
  material.clearcoat = bone ? 0.16 : 0.36;
  material.clearcoatRoughness = 0.32;
  material.customProgramCacheKey = () => bone ? 'op2:shard' : 'op2:fragment';
  material.onBeforeCompile = (shader, renderer) => {
    prior.call(material, shader, renderer);
    const common = '#include <common>\nvarying vec4 vFragment;';
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', common)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vFragment = vec4(${bone ? 'position.xzy' : 'position'}, float(gl_InstanceID) * 2.39);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', common)
      // Color and roughness corrections come before cookable's dry/char blends.
      .replace('#include <color_fragment>', /* glsl */ `
        #include <color_fragment>
        vec3 fp = vFragment.xyz;
        float phase = vFragment.w;
        float curl = sin(dot(fp, vec3(3.7, -2.8, 2.5)) + phase);
        float fold = dot(fp, vec3(7.3, 5.7, -1.8)) + 1.2 * curl + phase;
        float grain = sin(fold * 3.57 + 1.83 * sin(fp.y * 12.0 + fp.z * 2.7 + phase));
        float fine = sin(3.2 * fold + 2.7 * grain + 19.0 * fp.x);
        float detail = 1.0 - smoothstep(0.028, 0.14, length(fwidth(fp)));
        float valley = smoothstep(-0.28, 0.84, sin(fold) + 0.26 * grain * detail);
        float fibre = (0.24 * grain + 0.13 * fine) * detail;
        diffuseColor.rgb *= (1.0 + fibre) * mix(vec3(1.04), vec3(0.51, 0.24, 0.37), valley);
        ${bone ? `
          float stain = abs(fp.z) + 0.27 * curl + 0.14 * grain * detail;
          diffuseColor.rgb *= mix(vec3(0.87, 0.73, 0.59), vec3(0.25, 0.024, 0.034), smoothstep(0.18, 0.90, stain));
        ` : ''}
      `)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor -= 0.12 * valley + 0.18 * fibre;`)
      .replace('#include <normal_fragment_maps>', /* glsl */ `
        #include <normal_fragment_maps>
        float relief = 0.00034 * grain + 0.00012 * fine;
        vec3 rx = cross(dFdy(-vViewPosition), normal), ry = cross(normal, dFdx(-vViewPosition));
        float det = dot(dFdx(-vViewPosition), rx);
        vec3 slope = dFdx(relief) * rx + dFdy(relief) * ry;
        normal = normalize(normal - detail * sign(det) * slope / max(abs(det), 1e-8));
      `)
      .replace('#include <clearcoat_normal_fragment_maps>', `#include <clearcoat_normal_fragment_maps>
        #ifdef USE_CLEARCOAT
          clearcoatNormal = normal;
        #endif`);
  };
}
