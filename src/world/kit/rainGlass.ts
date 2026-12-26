import type * as THREE from 'three';

/** Drops and their trails on panes that stand under the open sky. Night rain only (`World.material`); a pane that breaks takes them with it. */
export function rainOnGlass(material: THREE.MeshStandardMaterial): void {
  const hook = material.onBeforeCompile, key = material.customProgramCacheKey;
  material.onBeforeCompile = function (this: unknown, shader, renderer) {
    hook.call(material, shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `{
      vec2 opWet = vec2(abs(opWN.x) > 0.5 ? opWP.z : opWP.x, opWP.y), opPix = fwidth(opWet);
      float opRainy = smoothstep(0.08, 0.3, texture(opVol0, (opWP - opVolOrigin) * opVolInvSize).a) * step(abs(opWN.y), 0.5);
      for (float i = 0.0; i < 2.0; i++) {
        vec2 g = opWet * (i < 0.5 ? vec2(34.0, 21.0) : vec2(13.0, 1.7)), c = floor(g), f = fract(g) - 0.5;
        float h = fract(sin(dot(c, vec2(41.3, 289.1)) + i * 7.0) * 9437.1), q = fract(h * 57.3);
        f.x += (q - 0.5) * 0.5;
        // Beads, then trails that thin out upwards from a heavier drop.
        float d = i < 0.5 ? length(f) - 0.08 - 0.24 * q : max(abs(f.x) - 0.05 * (0.5 - f.y), abs(f.y) - 0.45);
        float ink = (1.0 - smoothstep(-0.02, 0.08, d)) * step(i < 0.5 ? 0.62 : 0.8, h) * opRainy * (1.0 - smoothstep(0.02, 0.07, max(opPix.x, opPix.y)));
        outgoingLight += vec3(0.3, 0.36, 0.42) * ink * (0.35 + 0.65 * smoothstep(-0.3, 0.3, f.y));
        diffuseColor.a = max(diffuseColor.a, ink * 0.5);
      }
    }
    #include <opaque_fragment>`);
  };
  material.customProgramCacheKey = () => `${key.call(material)}:rain`;
}
