/** Object-locked folds and wet highlights on the existing spill geometry.
 * A free piece uses its local position. A bending strand uses a continuous
 * cylindrical coordinate so neither its seam nor its motion slides the film. */
import type { MeshPhysicalMaterial } from 'three';
import { DryTuning, FleshClock } from './cooked';
import { Gore4 } from '../core/gore4';
import { deformOrgan } from './organInertia';

export function membrane(material: MeshPhysicalMaterial, tube: boolean): void {
  const prior = material.onBeforeCompile;
  material.customProgramCacheKey = () => tube ? 'op2:membrane:tube' : 'op2:membrane:loose';
  material.onBeforeCompile = (shader, renderer) => {
    prior.call(material, shader, renderer);
    const varying = 'varying vec3 vMembrane;';
    const attr = tube ? 'attribute vec4 aFold;' : '';
    const coord = tube ? 'aFold.xyz' : 'position * 1.32 + vec3(0.0, float(gl_InstanceID) * 1.69, 0.0)';
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + varying + '\n' + attr)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n vMembrane = ' + coord + ';');
    if (!tube) shader.vertexShader = deformOrgan(shader.vertexShader);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + varying)
      .replace('#include <color_fragment>', /* glsl */ `
        #include <color_fragment>
        vec3 mp = vMembrane;
        // Make fine ridges disappear gracefully when the piece is only
        // a handful of pixels wide. The broad stain remains at a distance.
        float mFilter = 1.0 - smoothstep(0.045, 0.26, length(fwidth(mp)));
        float mFold = dot(mp, vec3(4.5, 2.3, -3.1)) + 0.83 * sin(dot(mp, vec3(2.7, 3.4, 4.1)));
        float mGrain = sin(dot(mp, vec3(13.0, 8.7, -10.1)) + 1.74 * sin(mFold));
        float mSide = dot(mp, vec3(0.76, 0.15, 0.82)) + 0.19 * sin(mFold) + 0.056 * mGrain;
        float mBand = 1.0 - smoothstep(0.06, 0.85, abs(mSide));
        float mFork = abs(sin(mFold * 1.3 + mGrain * 0.62 + mp.z * 3.4));
        float mVessel = (1.0 - smoothstep(0.014, 0.083, abs(mSide))) * mFilter;
        mVessel = max(mVessel, (1.0 - smoothstep(0.025, 0.18, mFork)) * mBand * mFilter * (0.58 + 0.27 * mGrain));
        float mPucker = sin(mFold * 3.0 + mGrain * 0.73) * 0.5 + 0.5;
        float mWet = mBand * 0.61 + 0.27 * mPucker * mFilter;
        diffuseColor.rgb *= mix(vec3(0.91, 0.81, 0.72), vec3(0.47, 0.10, 0.18), mWet);
        diffuseColor.rgb *= mix(vec3(1.0), vec3(0.48, 0.09, 0.16), mVessel);
        diffuseColor.rgb *= 1.0 + (0.16 * mGrain - 0.07 * mPucker) * mFilter;
      `)
      // Insert before the cooked/dry blend. A charred instance stays matt.
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = mix(0.34, 0.14, mWet);')
      .replace('#include <normal_fragment_maps>', /* glsl */ `
        #include <normal_fragment_maps>
        float mHeight = (0.00052 * mVessel + 0.0004 * mPucker + 0.00015 * mGrain) * mFilter;
        vec3 mX = dFdx(-vViewPosition), mY = dFdy(-vViewPosition);
        vec3 mR = cross(mY, normal), mS = cross(normal, mX);
        float mD = dot(mX, mR);
        vec3 mDelta = sign(mD) * (dFdx(mHeight) * mR + dFdy(mHeight) * mS);
        normal = normalize(normal - mDelta / max(0.00000001, abs(mD)));
      `)
      .replace('#include <clearcoat_normal_fragment_maps>', /* glsl */ `
        #include <clearcoat_normal_fragment_maps>
        #ifdef USE_CLEARCOAT
          clearcoatNormal = normalize(mix(clearcoatNormal, normal, 0.72));
        #endif
      `);
    if (tube && Gore4.aging) {
      shader.uniforms.uFleshNow = FleshClock;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying float vWetTime;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWetTime = aFold.w;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vWetTime;\nuniform float uFleshNow;')
        .replace('#include <color_fragment>', `#include <color_fragment>
          float mDry = smoothstep(${DryTuning.from.toFixed(1)}, ${(DryTuning.from + DryTuning.over).toFixed(1)}, uFleshNow - vWetTime);
          diffuseColor.rgb *= mix(vec3(1.0), vec3(0.49, 0.29, 0.28), mDry);
        `)
        .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
          material.roughness = mix(material.roughness, 0.58, mDry);
          #ifdef USE_CLEARCOAT
            material.clearcoat *= 1.0 - 0.85 * mDry;
          #endif
        `)
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= 1.0 - 0.74 * mDry;');
    }
  };
}
